import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { ALBUMS_ONLY_ADDED, describeAlbums, describeBlocked, describeChanged, describeChecked, describeConfirmed, describeConfirming, describeLater, describeOpenPlans, describePlan, describeStaleAlbums, describeUnsure, describeUnverified, isCommandName, isOpenPlan, type LanguageSetting, isSureEvent, NOTHING_TO_SYNC, PHOTOS_UNCHANGED, PARSERS, QUICK_SYNC_LABEL, QUICK_SYNC_NOTES, QUICK_SYNC_ONLY_MAC, QUICK_SYNC_OFF, QUICK_SYNC_ON, DEFAULT_SCHEDULE, JOB_NAMES, JOBS, PROFILES, SCHEDULE_FAILED, SCHEDULE_SYNCED, StopError, PHOTO_ID, type CommandName, type Commands, type EventInfo, type JobState, type PlanSummary, type Reply, type ScheduleInfo, type Strategies } from '@photo-organizer/api';
import { correctTimes, classify, isPhotosAppLibrary, readContents, refreshContents, conditionHints, previewGrouping, extractMetadata, forgetLostFiles, runPlan, type AlbumWriter, type OriginalExporter } from '@photo-organizer/engine';
import { CATEGORIES, baseCategory, EMOJI, LANGUAGES, language, LIMITS, MAC_SETTINGS, SCHEDULE, setLanguage, SYNC, t, themeKey, THEMES, type Language, type Theme } from '@photo-organizer/foundation';
import { albumItemKey, cleanSnapshots, PhotosLibrarySource, readPreview, readThumbnail, resolveCaptureDate } from '@photo-organizer/library';
import { addCustom, markContent, checkNaming, isNamingLost, deleteCustom, countAlbums, Events, originalPath, photoExists, readAlbums, readCategories, readNaming, readOverview, readPhotos, requireApproval, Schedules, Store, SyncPlans, type Outcome, type ScheduledRun } from '@photo-organizer/store';
import type { Confirm } from './confirm.ts';
import { withLock } from './lock.ts';
import { backupDatabase, checkHealth, cleanTemporary, isLowDisk } from './maintenance.ts';
import type { AppPaths } from './paths.ts';
import { isLost, previewLayout, readChoice, readOptions, strategiesOf } from './strategies.ts';

export type HostOptions = { paths: AppPaths; confirm: Confirm; exporter: OriginalExporter; albums: AlbumWriter; /** 주면 화면에서 고른 것보다 먼저 쓴다. */ strategies?: Partial<Strategies>; /** 사람이 누르는 Mac 앱 창에서만 켠다. 웹과 CLI 는 다른 프로그램도 부를 수 있어 늘 확인 창을 거친다. */ quickSync?: boolean; /** 언어를 고르지 않았을 때 쓸 Mac 의 언어 */ language?: Language; /** 시험에서만 바꾼다. */ openUrl?: (url: string) => Promise<void>; /** 시험에서만 줄인다. */ albumSettleMs?: number };
type Handlers = { [N in CommandName]: (args: Commands[N]['args']) => Commands[N]['result'] | Promise<Commands[N]['result']> };
/** 정한 시간이 지나 멈췄다. 한 일은 남아 있어 다음 차례에 이어서 한다. */
class TimeoutError extends Error {}
type Report = (p: { done: number; failed: number; total: number }) => void;
type AlbumOutcome = { ok: boolean; message: string; /** 넣은 사진(albumItemKey) */ added: string[] };

const openOnMac = async (url: string): Promise<void> => { await promisify(execFile)('open', [url]).catch(() => { throw new Error(t`설정을 열지 못했습니다. 시스템 설정을 직접 열어 주세요.`); }); };
/** 기능의 유일한 입구. Electron IPC, 웹 게이트웨이, CLI 가 모두 이것을 부른다. */
export class Host {
  readonly #paths: AppPaths;
  readonly #confirm: Confirm;
  readonly #exporter: OriginalExporter;
  readonly #albums: AlbumWriter;
  readonly #albumSettleMs: number;
  readonly #quickSync: boolean;
  readonly #openUrl: (url: string) => Promise<void>;
  readonly #fixed: Partial<Strategies>;
  readonly #systemLanguage: Language;
  readonly #store: Store;
  readonly #plans: SyncPlans;
  readonly #events: Events;
  readonly #schedules: Schedules;
  #timer: NodeJS.Timeout | undefined;
  #onBattery: (() => boolean) | undefined;
  /** 예약 실행이 멈춰야 하는 때. 사람이 누른 작업에는 없다. */
  #deadline = Infinity;
  /** 예약 실행 한 번에서 처리한 수. 단계가 바뀔 때마다 더한다. */
  #tally = { done: 0, failed: 0 };
  #job: JobState = { kind: 'idle', done: 0, total: 0, failed: 0, finished: 0, last: null };
  #running: Promise<void> = Promise.resolve();

  constructor({ paths, confirm, exporter, albums, strategies = {}, language = 'ko', quickSync = false, openUrl = openOnMac, albumSettleMs = SYNC.albumSettleMs }: HostOptions) {
    this.#openUrl = openUrl; this.#quickSync = quickSync; this.#fixed = strategies; this.#systemLanguage = language;
    this.#paths = paths; this.#confirm = confirm; this.#exporter = exporter; this.#albums = albums; this.#albumSettleMs = albumSettleMs;
    cleanSnapshots();
    this.#store = new Store(paths.databaseFile);
    this.#useLanguage();
    this.#plans = new SyncPlans(this.#store);
    this.#events = new Events(this.#store, this.#strategies().layout);
    this.#schedules = new Schedules(this.#store);
  }

  /** 화면에서 고른 전략. 다른 프로그램에서 바꿨을 수 있어 쓸 때마다 읽는다. */
  #strategies(): Strategies { return { ...strategiesOf(this.#store, readChoice(this.#store)), ...this.#fixed }; }
  #needChoice(): void { if (isLost(this.#store)) throw new Error(t`저장된 정리 방식을 읽을 수 없습니다. 환경설정에서 다시 고르세요.`); if (isNamingLost(this.#store)) throw new Error(t`저장된 이름을 읽을 수 없습니다. 환경설정의 '이름 꾸미기' 에서 다시 저장하세요.`); }
  #languageSetting(): LanguageSetting { const saved = this.#store.text('language'); return saved !== null && Object.hasOwn(LANGUAGES, saved) ? saved as Language : 'system'; }
  /** 다른 프로그램에서 바꾼 언어, 이름, 정리 방식을 읽는다. 그러지 않으면 옛 이름이나 구성으로 앨범을 또 만든다. */
  #refresh(): void { this.#useLanguage(); this.#events.readNaming(); this.#events.layout = this.#strategies().layout; }
  #useLanguage(): void { const setting = this.#languageSetting(); setLanguage(setting === 'system' ? this.#systemLanguage : setting); }

  readonly #handlers: Handlers = {
    checkSetup: async () => {
      const disk = await statfs(this.#paths.databaseDir);
      return { ...(await new PhotosLibrarySource(this.#paths.library).inspect()), macApp: this.#quickSync, albums: isPhotosAppLibrary(this.#paths.library), lowDisk: isLowDisk(disk) };
    },
    openMacSetting: async ({ setting }) => { await this.#openUrl(MAC_SETTINGS[setting]); return null; },
    getOverview: () => readOverview(this.#store),
    listAlbums: () => readAlbums(this.#store),
    listPhotos: (args) => readPhotos(this.#store, args),
    listPlans: () => this.#plans.list(),
    getJob: () => this.#job,
    collect: () => this.#start('collect', async (report) => (await this.#collect(report)).message),
    analyze: () => this.#start('analyze', async () => { await correctTimes(this.#store); return this.#analyze(); }),
    getClassification: () => this.#events.classification(),
    listEvents: ({ category }) => this.#events.list(category),
    setEventStatus: ({ eventIds, status }) => { this.#idleOnly(); this.#events.setStatus(eventIds, status); return null; },
    editEvent: ({ eventId, ...change }) => { this.#idleOnly(); this.#events.edit(eventId, change); return null; },
    mergeEvents: ({ eventIds }) => { this.#idleOnly(); return this.#events.merge(eventIds); },
    splitEvent: ({ eventId, photoIds }) => { this.#idleOnly(); return this.#events.split(eventId, photoIds); },
    movePhotos: ({ photoIds, eventId }) => { this.#idleOnly(); this.#events.move(photoIds, eventId); return null; },
    exportAlbums: () => {
      this.#needChoice();
      const wanted = this.#events.newAlbums(), stale = this.#events.staleAlbums();
      if (wanted.size === 0) throw new Error(t`새로 만들 앨범이 없습니다. 사건을 먼저 확정하세요.`);
      return this.#start('confirm', async (report) => {
        await this.#approveAlbums(t`사진 앱에 앨범을 만들까요?`, wanted, [], stale);
        const r = await this.#exportAlbums(wanted, report);
        if (!r.ok) throw new Error(r.message);
        return r.message;
      });
    },
    getQuickSync: () => ({ available: this.#quickSync, on: this.#store.setting('quickSync') }),
    setQuickSync: ({ on }) => {
      // 끄는 것은 작업 중에도 되고, 남은 단계부터 다시 묻는다.
      if (!on) {
        this.#store.setSetting('quickSync', false);
        if (this.#job.kind === 'idle') this.#job = { ...this.#job, last: { ok: true, message: t(QUICK_SYNC_OFF) } };
        return null;
      }
      if (!this.#quickSync) throw new Error(t(QUICK_SYNC_ONLY_MAC));
      return this.#start('confirm', async () => {
        requireApproval(await this.#confirm({ question: t`'${t(QUICK_SYNC_LABEL)}' 을(를) 켤까요?`, details: [...QUICK_SYNC_NOTES.map((n) => t(n)), '', t(ALBUMS_ONLY_ADDED)] }));
        this.#store.setSetting('quickSync', true);
        return t(QUICK_SYNC_ON);
      });
    },
    syncNew: () => this.#start('collect', async (report) => { await this.#collect(report); return this.#syncCollected(report); }),
    listSchedules: () => this.#schedules.list(),
    saveSchedule: ({ scheduleId, rule }) => { this.#schedules.save(scheduleId, rule, !this.#quickSync); return null; },
    setScheduleOn: ({ scheduleId, on }) => { this.#schedules.setOn(scheduleId, on, !this.#quickSync); return null; },
    deleteSchedule: ({ scheduleId }) => { this.#schedules.remove(scheduleId); return null; },
    runSchedule: ({ scheduleId }) => { this.#schedules.get(scheduleId); return this.#startRun(() => this.#schedules.begin(scheduleId), () => {}); },
    addProfile: ({ profile }) => ({ added: this.#schedules.addMissing(PROFILES[profile].jobs.map(([job, cron]) => ({ ...DEFAULT_SCHEDULE, job, cron })), !this.#quickSync) }),
    listRuns: () => this.#schedules.runs(),
    getScheduler: () => ({ paused: this.#store.setting('schedulesPaused'), heavyOnBattery: this.#store.setting('heavyOnBattery'), onBattery: this.#onBattery?.() ?? null }),
    setScheduler: ({ paused, heavyOnBattery }) => {
      if (paused !== undefined) this.#store.setSetting('schedulesPaused', paused);
      if (heavyOnBattery !== undefined) this.#store.setSetting('heavyOnBattery', heavyOnBattery);
      return null;
    },
    getStrategies: () => { const { version } = this.#strategies().classifier; return { ...readOptions(this.#store), regroupable: this.#events.regroupable().length, outdated: this.#events.outdated(version), version }; },
    setStrategies: ({ regroup = false, ...choice }) => {
      const next = strategiesOf(this.#store, choice), before = readChoice(this.#store);
      return this.#start('confirm', async () => {
        // 읽을 수 없던 구성에서 돌아올 때도 앨범이 달라질 수 있다.
        const lost = isLost(this.#store);
        if (lost || choice.layout !== before.layout) {
          const change = this.#events.layoutChange(next.layout, lost);
          if (change) requireApproval(await this.#confirm({ question: t`앨범과 폴더 구성을 바꿀까요?`, details: [
            t`다음 동기화 때: ${describeAlbums(countAlbums(change.more))}`, ...(change.stale ? [describeStaleAlbums(change.stale)] : []), '', t(ALBUMS_ONLY_ADDED)] }));
        }
        const reopen = regroup ? this.#events.regroupable() : [];
        if (regroup) {
          const name = readOptions(this.#store).classifiers.find((x) => x.id === choice.classifier)?.name ?? '';
          requireApproval(await this.#confirm({ question: t`확정한 사건도 다시 묶을까요?`, details: [t`확정한 사건 ${reopen.length}개를 '${name}' 방식으로 다시 묶습니다. 직접 고치거나 보류한 사건은 그대로 둡니다.`,
            t`다시 묶은 사건은 확인 전이 되고, 확정하면 새 앨범이 생깁니다. 이전 앨범은 사진 앱에 그대로 남습니다.`, ...(this.#store.setting('quickSync') ? [t`확인 창 생략을 켜 두어서, 확실한 사건은 다음 동기화 때 묻지 않고 확정되고 앨범이 생깁니다.`] : []), '', t`먼저 DB 를 백업합니다.`] }));
          await backupDatabase(this.#store, this.#paths);
        }
        // 확인 창이 떠 있는 동안 다른 프로그램에서 지웠을 수 있다.
        this.#store.transaction(() => { strategiesOf(this.#store, choice); this.#store.setText('classifier', choice.classifier); this.#store.setText('layout', choice.layout); });
        this.#events.layout = this.#strategies().layout;
        if (regroup || (choice.classifier !== before.classifier && this.#events.classification().analyzedAt)) { this.#phase('analyze'); await correctTimes(this.#store); this.#analyze(reopen); }
        return t`정리 방식을 바꿨습니다. 다음 동기화부터 적용됩니다.`;
      });
    },
    addStrategy: ({ strategy }) => addCustom(this.#store, strategy),
    deleteStrategy: ({ id }) => { deleteCustom(this.#store, id); return null; },
    previewLayout: ({ rule }) => previewLayout(rule),
    previewGrouping: ({ rule }) => previewGrouping(this.#events, rule),
    getConditionHints: () => conditionHints(this.#events),
    getLanguage: () => ({ setting: this.#languageSetting(), language: language() }),
    // 이름의 언어도 바뀌면 후보를 다시 묶어야 하므로 작업과 겹치지 않게 한다.
    setLanguage: async ({ to }) => {
      this.#idleOnly();
      await withLock(this.#paths.lockFile, async () => {
        this.#store.setText('language', to); this.#refresh();
        this.#job = { ...this.#job, last: null }; // 지난 결과는 이전 언어로 쓰여 있다.
        if (this.#events.renameTo(language()) && this.#events.classification().analyzedAt && !isLost(this.#store)) this.#analyze();
      });
      return null;
    },
    getNames: () => {
      const saved = readNaming(this.#store), item = (key: string, base: string, theme: boolean) => ({ key, theme, base, name: saved && Object.hasOwn(saved.names, key) ? saved.names[key]! : null, emoji: EMOJI[key] ?? null, added: !theme && !Object.hasOwn(CATEGORIES, key) });
      return { lost: isNamingLost(this.#store), items: [...readCategories(this.#store).map((x) => item(x.code, baseCategory(x.code, x.name), false)), ...(Object.keys(THEMES) as Theme[]).map((x) => item(themeKey(x), t(THEMES[x]), true))], inAlbums: saved?.inAlbums ?? false };
    },
    getContents: () => readContents(this.#events),
    setContents: ({ albums, labels }) => this.#start('confirm', async () => {
      const save = () => { this.#store.setText('contentAlbums', JSON.stringify([...new Set(albums)])); this.#store.setText('contentLabels', JSON.stringify(labels)); refreshContents(this.#events); };
      const change = this.#events.contentsChange(save);
      if (change) requireApproval(await this.#confirm({ question: t`내용별 앨범을 바꿀까요?`, details: [
        t`다음 동기화 때: ${describeAlbums(countAlbums(change.more))}`, ...(change.stale ? [describeStaleAlbums(change.stale)] : []), '', t(ALBUMS_ONLY_ADDED)] }));
      this.#store.transaction(save);
      return t`내용별 앨범과 기준을 바꿨습니다. 다음 동기화부터 적용됩니다.`;
    }),
    markContent: (mark) => { this.#idleOnly(); if (!photoExists(this.#store, mark.photoId)) throw new Error(t`사진을 찾을 수 없습니다.`); return markContent(this.#store, mark); },
    setNames: ({ names, inAlbums }) => this.#start('confirm', async () => {
      const next = () => checkNaming(this.#store, { names: { ...readNaming(this.#store)?.names, ...names }, inAlbums });
      const change = this.#events.namesChange(next(), isNamingLost(this.#store));
      if (change) requireApproval(await this.#confirm({ question: t`앨범과 폴더 이름을 바꿀까요?`, details: [
        t`다음 동기화 때: ${describeAlbums(countAlbums(change.more))}`, ...(change.stale ? [describeStaleAlbums(change.stale)] : []), '', t(ALBUMS_ONLY_ADDED)] }));
      // 확인 창이 떠 있는 동안 카테고리가 늘었을 수 있어 다시 본다.
      this.#store.transaction(() => this.#store.setText('names', JSON.stringify(next())));
      this.#events.readNaming();
      return t`이름을 바꿨습니다.`;
    }),
    addCategory: ({ name }) => { this.#idleOnly(); return this.#events.addCategory(name); },
    deleteCategory: ({ code }) => { this.#idleOnly(); this.#events.deleteCategory(code); return null; },
    createPlan: ({ limit }) => this.#plans.propose(this.#paths.originalsDir, limit),
    requestApproval: ({ planId }) => {
      const plan = this.#plans.get(planId);
      if (plan.status !== 'proposed') throw new Error(t`계획 ${planId} 은(는) 승인할 수 있는 상태가 아닙니다.`);
      return this.#start('confirm', async (report) => { await this.#approvePlan(plan); return this.#sync(planId, report); });
    },
    resumePlan: ({ planId }) => {
      if (this.#plans.get(planId).status !== 'approved') throw new Error(t`계획 ${planId} 은(는) 승인되지 않아 실행할 수 없습니다.`);
      return this.#start('sync', async (report) => {
        if (this.#plans.isUnseen(planId) && !this.#quick()) this.#plans.approveSeen(planId, await this.#askPlan(this.#plans.get(planId)));
        return this.#sync(planId, report);
      });
    },
    // 다른 프로그램이 실행 중인 계획을 취소하면 파일은 계속 바뀌므로 잠금을 잡고 바꾼다.
    cancelPlan: async ({ planId }) => {
      this.#idleOnly();
      await withLock(this.#paths.lockFile, async () => this.#plans.cancel(planId));
      return null;
    },
  };

  async handle(name: unknown, args: unknown): Promise<Reply<unknown>> {
    this.#refresh();
    if (!isCommandName(name)) return { ok: false, message: t`알 수 없는 명령입니다.` };
    // 괄호를 지나치게 깊게 겹치면 검사하다가 오류가 난다.
    const parsed = (() => { try { return PARSERS[name].safeParse(args ?? {}); } catch { return null; } })();
    if (!parsed?.success) return { ok: false, message: t`명령의 값이 올바르지 않습니다.` };
    try { return { ok: true, value: await (this.#handlers[name] as (a: unknown) => unknown)(parsed.data) }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  async thumbnail(photoId: unknown): Promise<Uint8Array<ArrayBuffer> | null> {
    if (typeof photoId !== 'string' || !PHOTO_ID.test(photoId) || !photoExists(this.#store, photoId)) return null;
    return readThumbnail(this.#paths.library, photoId);
  }

  async preview(photoId: unknown): Promise<Uint8Array<ArrayBuffer> | null> {
    if (typeof photoId !== 'string' || !PHOTO_ID.test(photoId) || !photoExists(this.#store, photoId)) return null;
    return readPreview(this.#paths.library, photoId, originalPath(this.#store, photoId));
  }

  get job(): JobState { return this.#job; }
  /** 진행 중인 작업이 끝날 때까지 기다린다. 실패해도 던지지 않고 job.last 에 남긴다. */
  idle(): Promise<void> { return this.#running; }
  async close(): Promise<void> { clearInterval(this.#timer); await this.#running; this.#store.close(); }

  /** 예약을 지켜본다. 계속 켜져 있는 Mac 앱만 부른다. notify 에는 사람이 알아야 할 결과만 준다. */
  watchSchedules(notify: (message: string) => void, onBattery: () => boolean = () => false): void {
    clearInterval(this.#timer);
    this.#onBattery = onBattery;
    const tick = () => void this.runDueSchedule(notify).catch(() => notify(t(SCHEDULE_FAILED)));
    this.#timer = setInterval(tick, SCHEDULE.tickMs);
    tick();
  }
  /** 때가 된 예약을 하나 돌린다. 다른 작업이 진행 중이면 예약을 넘기지 않고 다음 번에 다시 본다. */
  async runDueSchedule(notify: (message: string) => void, now = new Date()): Promise<void> {
    if (this.#store.setting('schedulesPaused')) return;
    if (this.#job.kind !== 'idle' || !await withLock(this.#paths.lockFile, async () => true).catch(() => false)) return;
    if (this.#job.kind !== 'idle') return; // 잠금을 보는 사이에 사람이 누른 작업이 먼저다.
    const wait = this.#onBattery?.() && !this.#store.setting('heavyOnBattery') ? JOB_NAMES.filter((j) => JOBS[j].heavy) : [];
    if (!this.#schedules.isDue(now, wait)) return;
    this.#refresh();
    // 잠금 안에서 맡아야 그 사이 다른 프로그램이 작업을 시작해도 예약이 그냥 넘어가지 않는다.
    this.#startRun(() => this.#schedules.claim(now, wait), notify);
    await this.#running;
  }
  /** 결과를 이력에 남긴다. 곧 다시 할 실패와 바로 전과 같은 실패는 알리지 않는다. */
  #startRun(claim: () => ScheduledRun | null, notify: (message: string) => void): null {
    return this.#start('collect', async (report) => {
      const run = claim();
      if (!run) return t(NOTHING_TO_SYNC);
      const { timeoutMinutes } = JOBS[run.schedule.job];
      this.#tally = { done: 0, failed: 0 };
      this.#deadline = timeoutMinutes === null ? Infinity : Date.now() + timeoutMinutes * 60_000;
      const record = (o: Pick<Outcome, 'status' | 'message' | 'retry'>) => {
        this.#phase(this.#job.kind);
        return this.#schedules.finished(run, { ...o, processed: this.#tally.done, failed: this.#tally.failed });
      };
      try {
        const { message, news } = await this.#runJob(run.schedule, report);
        record({ status: 'success', message, retry: false });
        if (news) notify(news);
        return message;
      } catch (e) {
        const { retrying, repeated } = record({ status: e instanceof TimeoutError ? 'timeout' : 'failed', message: (e as Error).message, retry: !(e instanceof StopError) });
        if (!retrying && !repeated) notify(t(SCHEDULE_FAILED));
        throw e;
      } finally { this.#deadline = Infinity; }
    });
  }
  /** news 는 사람에게 알릴 말이다. 잠금 화면에 보일 수 있어 이름과 장소는 넣지 않는다. */
  async #runJob({ job, asks }: ScheduleInfo, report: Report): Promise<{ message: string; news?: string | null }> {
    switch (job) {
      case 'collect': return { message: (await this.#collect(report)).message };
      case 'group': this.#phase('analyze'); await correctTimes(this.#store); return { message: this.#analyze() };
      case 'check': { const r = await this.#check(report); return { message: r.message, news: r.news ? r.message : null }; }
      case 'sync': {
        await this.#collect(report);
        let news: string | null = null;
        // 읽은 뒤의 실패는 확인 창을 다시 띄우거나 이미 승인한 계획을 남기므로 처음부터 다시 하지 않는다.
        try { return { message: await this.#syncCollected(report, { asks, onUnseen: () => { news = t(SCHEDULE_SYNCED); } }), news }; }
        catch (e) { throw new StopError((e as Error).message); }
      }
      case 'copy': return { message: await this.#copyApproved(report, asks) };
      case 'report': { this.#phase('maintain'); const message = this.#report(); return { message, news: message }; }
      case 'health': this.#phase('maintain'); return { message: await checkHealth(this.#store, this.#paths) };
      case 'backup': this.#phase('maintain'); return { message: await backupDatabase(this.#store, this.#paths) };
      case 'cleanup': this.#phase('maintain'); return { message: await cleanTemporary(this.#paths) };
    }
  }
  /** 사람이 보고 승인한 계획만 잇는다. 확인 창 생략으로 승인된 것은 지금도 생략할 수 있을 때만 잇는다. */
  async #copyApproved(report: Report, asks: boolean): Promise<string> {
    const notes: string[] = [], errors: Error[] = [];
    for (const { planId } of this.#plans.list().filter((p) => p.status === 'approved')) {
      if (this.#plans.isUnseen(planId) && (asks || !this.#quick())) continue;
      try { notes.push(await this.#sync(planId, report)); }
      catch (e) { if (e instanceof TimeoutError) throw e; errors.push(e as Error); }
    }
    const message = [...notes, ...errors.map((e) => e.message)].join(' ');
    if (errors.length) throw errors.some((e) => e instanceof StopError) ? new StopError(message) : new Error(message);
    return message || t`이어서 복사할 승인된 계획이 없습니다.`;
  }
  #report(): string {
    this.#needChoice();
    const candidates = this.#events.list().filter((e) => e.status === 'candidate' && e.count > 0), sure = candidates.filter(isSureEvent);
    const { albums, photos } = countAlbums(this.#events.previewAlbums(sure.map((e) => e.eventId)).wanted), runs = this.#schedules.countRuns(new Date(Date.now() - 86_400_000));
    return [t`다음 동기화 때 앨범 ${albums}개에 사진 ${photos}장을 넣습니다.`, t`확정할 수 있는 사건 ${sure.length}개, 직접 확인할 사건 ${candidates.length - sure.length}개.`,
      t`지난 하루 예약 실행 ${runs.total}번, 실패 ${runs.failed}번.`, describeUnverified(readOverview(this.#store).unverified), describeOpenPlans(this.#plans.list().filter(isOpenPlan).length)].filter(Boolean).join(' ');
  }
  /** 읽고 묶기만 한다. 앨범과 폴더는 바꾸지 않는다. */
  async #check(report: Report): Promise<{ message: string; news: boolean }> {
    const { added } = await this.#collect(report);
    this.#phase('analyze');
    this.#analyze();
    const candidates = this.#events.list().filter((e) => e.status === 'candidate' && e.count > 0), sure = candidates.filter(isSureEvent).length;
    return { message: describeChecked(added, sure, candidates.length - sure), news: added > 0 };
  }

  #idleOnly(): void { if (this.#job.kind !== 'idle') throw new Error(t`이미 진행 중인 작업이 있습니다.`); }

  #start(kind: JobState['kind'], work: (report: Report) => Promise<string>): null {
    this.#idleOnly();
    this.#job = { ...this.#job, kind, done: 0, total: 0, failed: 0, last: null };
    const report: Report = (p) => {
      this.#job = { ...this.#job, ...p };
      if (Date.now() > this.#deadline) throw new TimeoutError(t`정한 시간이 지나 멈췄습니다. 다음 차례에 이어서 합니다.`);
    };
    this.#running = withLock(this.#paths.lockFile, () => { this.#refresh(); return work(report); }).then(
      (message) => { this.#job = { ...this.#job, kind: 'idle', finished: this.#job.finished + 1, last: { ok: true, message } }; },
      (e: Error) => { this.#job = { ...this.#job, kind: 'idle', finished: this.#job.finished + 1, last: { ok: false, message: e.message } }; });
    return null;
  }

  #phase(kind: JobState['kind']): void {
    this.#tally.done += this.#job.done; this.#tally.failed += this.#job.failed;
    this.#job = { ...this.#job, kind, done: 0, total: 0, failed: 0 };
  }

  async #approveAlbums(question: string, wanted: Map<string, string[]>, confirming: EventInfo[], stale: number): Promise<void> {
    this.#phase('confirm');
    requireApproval(await this.#confirm({ question, details: [
      ...(confirming.length ? [describeConfirming(confirming)] : []), ...(wanted.size ? [describeAlbums(countAlbums(wanted))] : []),
      ...(stale ? [describeStaleAlbums(stale)] : []), '', t(ALBUMS_ONLY_ADDED)] }));
  }
  async #approvePlan(plan: PlanSummary): Promise<void> {
    this.#plans.approve(plan.planId, await this.#askPlan(plan));
  }
  #askPlan(plan: PlanSummary): Promise<string> {
    this.#phase('confirm');
    return this.#confirm({ question: t`동기화 계획 ${plan.planId} 을(를) 실행할까요?`, details: [...describePlan(plan), '', t(PHOTOS_UNCHANGED)] });
  }
  /** 도중에 꺼도 바로 따르도록 생략하기 직전마다 다시 읽는다. */
  #quick(): boolean { return this.#quickSync && this.#store.setting('quickSync'); }

  /** 읽은 뒤에 부른다. 묶기 → 앨범(승인) → 폴더(승인). 확인 창 생략을 켰으면 더하기만 하는 승인은 묻지 않는다. asks 면 생략을 켰어도 늘 묻고, 묻지 않고 바꿀 때는 onUnseen 으로 알린다. 어느 승인이든 거절하면 거기서 멈춘다. 폴더 계획은 앨범을 만든 뒤라야 정해져서 승인을 따로 받는다. */
  async #syncCollected(report: Report, { asks = false, onUnseen = () => {} }: { asks?: boolean; onUnseen?: () => void } = {}): Promise<string> {
    const skip = () => !asks && this.#quick();
    const notes: string[] = [];
    let ok = true;
    this.#phase('analyze');
    this.#analyze();
    const candidates = this.#events.list().filter((e) => e.status === 'candidate' && e.count > 0), sure = candidates.filter(isSureEvent);
    // 창에 이름을 보여 줄 수 있는 만큼만 확정한다. 창을 생략하면 나눌 이유가 없다.
    const quick = skip(), shown = quick ? sure : sure.slice(0, LIMITS.approvalTitles), { wanted, stale } = this.#events.previewAlbums(shown.map((e) => e.eventId));
    // 어차피 넣지 못할 앨범은 누를 때마다 승인을 묻지 않는다.
    const blocked = this.#events.blockedAlbums(wanted);
    for (const path of blocked) wanted.delete(path);
    if (shown.length || wanted.size) {
      if (quick) onUnseen(); else await this.#approveAlbums(t`새 사진을 사진 앱 앨범에 넣을까요?`, wanted, shown, stale);
      const confirmed = this.#events.confirmShown(shown);
      notes.push(...[quick && describeConfirmed(confirmed), describeChanged(shown.length - confirmed), quick && stale && describeStaleAlbums(stale)].filter((n) => typeof n === 'string'));
      if (wanted.size) {
        const r = await this.#exportAlbums(wanted, report);
        ok = r.ok; notes.push(r.message);
        if (r.added.length) await this.#albumsSaved(r);
      }
    }
    // 승인 창이 뜬 채 프로그램이 꺼지면 계획이 남는다. 그 사진은 새 계획에 들어가지 않으므로 남은 계획부터 다시 묻는다.
    const waiting = this.#plans.list().filter((p) => p.status === 'proposed'), made = this.#plans.propose(this.#paths.originalsDir);
    for (const plan of made ? [...waiting, made] : waiting) {
      // 전부터 남은 계획과 폴더에서 빼는 계획은 생략을 켰어도 묻는다.
      try { if (skip() && plan.planId === made?.planId && plan.removeCount === 0) { this.#plans.approveUnseen(plan.planId); onUnseen(); } else await this.#approvePlan(plan); } catch (e) {
        // 방금 만든 계획만 취소한다. 전부터 있던 것은 사용자가 만든 것일 수 있다.
        if (made) this.#plans.cancel(made.planId);
        throw new Error([...notes, t`폴더 동기화: ${(e as Error).message}`].join(' '));
      }
      try { notes.push(await this.#sync(plan.planId, report)); } catch (e) { ok = false; notes.push((e as Error).message); }
    }
    const open = this.#plans.list().filter(isOpenPlan).length;
    if (!made && !waiting.length && !open) notes.push(t(NOTHING_TO_SYNC));
    const message = [...notes, describeBlocked(blocked), describeLater(sure.length - shown.length), describeUnsure(candidates.length - sure.length),
      describeUnverified(readOverview(this.#store).unverified), describeOpenPlans(open)].filter(Boolean).join(' ');
    if (!ok) throw new Error(message);
    return message;
  }

  /** 사진 앱이 저장하기 전에는 새 앨범이 폴더 계획에 들어가지 않는다. 넣은 사진이 보관함에 보일 때까지 기다린 뒤 반영한다. */
  async #albumsSaved({ message, added }: AlbumOutcome): Promise<void> {
    for (let i = 0; i < SYNC.albumSettleTries; i++) {
      if (i) await sleep(this.#albumSettleMs);
      const library = await this.#read();
      if (!added.every((key) => library.albumItems.has(key))) continue;
      this.#phase('collect');
      await this.#apply(library);
      return;
    }
    throw new Error(t`${message} 사진 앱이 아직 저장하는 중이라 관리 폴더는 맞추지 않았습니다. 잠시 뒤 다시 동기화하세요.`);
  }

  #read() { return new PhotosLibrarySource(this.#paths.library).read(); }
  async #scan() { return this.#apply(await this.#read()); }
  async #apply(library: Awaited<ReturnType<PhotosLibrarySource['read']>>) {
    const r = this.#store.applyScan(library, (a) => resolveCaptureDate(a.capturedAtMs, a.tzOffsetSeconds));
    await forgetLostFiles(this.#store, this.#paths.albumsDir);
    return { library, r };
  }

  async #collect(report: Report): Promise<{ message: string; added: number }> {
    const { library, r } = await this.#scan();
    const meta = await this.#metadata(report);
    const note = library.albums ? '' : t` 사진 앱에 연도 폴더가 없어 앨범 구성은 이전 것을 유지했습니다.`;
    return { message: t`사진 ${r.seen}개 확인. 추가 ${r.added}, 변경 ${r.changed}, 사라짐 ${r.missing}. ${meta}${note}`, added: r.added };
  }

  #analyze(regroup: readonly string[] = []): string {
    this.#needChoice();
    const { classifier, layout } = this.#strategies();
    this.#events.layout = layout;
    try { const r = classify(this.#events, classifier, regroup); return t`사진 ${r.photos}개를 사건 후보 ${r.events}개로 묶었습니다.`; }
    catch (e) { this.#events.logFailure((e as Error).message, classifier.version); throw e; }
  }

  /** 승인한 목록 가운데 지금도 유효한 것만 넣는다. 묶음마다 기록하므로 중단해도 이어서 할 수 있다. */
  async #exportAlbums(approved: Map<string, string[]>, report: Report): Promise<AlbumOutcome> {
    this.#phase('albums');
    await this.#scan();
    const { photos: total } = countAlbums(approved), taken: string[] = [], added: string[] = [];
    let done = 0, missing = 0, dropped = 0;
    for (const [path, ids] of approved) {
      for (let i = 0; i < ids.length; i += SYNC.albumBatch) {
        // 넣는 동안 다른 창에서 확정을 풀거나 고칠 수 있어 묶음마다 다시 본다.
        const part = ids.slice(i, i + SYNC.albumBatch), valid = new Set(this.#events.newAlbums().get(path)), batch = part.filter((id) => valid.has(id));
        dropped += part.length - batch.length;
        if (batch.length === 0) continue;
        const r = await this.#albums.add({ path: path.split('/').map((name) => name.replaceAll(':', '/')), albumId: this.#events.appAlbumId(path), photoIds: batch });
        if (r.taken) { taken.push(path); break; }
        if (!r.albumId) throw new Error(t`사진 앱에서 사진을 하나도 찾지 못해 멈췄습니다(${done}장까지 넣음). 사진 앱이 기본 보관함을 열고 있는지 확인하세요.`);
        const lost = new Set(r.missing);
        const albumId = r.albumId, put = batch.filter((id) => !lost.has(id));
        this.#events.albumAdded(path, albumId, put);
        added.push(...put.map((id) => albumItemKey(albumId, id)));
        missing += lost.size; done += batch.length - lost.size;
        report({ done, failed: missing, total });
      }
    }
    const notes = [
      dropped && t`그사이 분류나 상태가 바뀐 ${dropped}장은 넣지 않았습니다.`,
      missing && t`사진 앱에서 찾지 못한 ${missing}장은 넣지 못했습니다.`,
describeBlocked(taken),
    ].filter(Boolean);
    const message = [t`사진 앱 앨범에 사진 ${done}장을 넣었습니다.`, ...notes].join(' ');
    return { ok: !missing && !taken.length, message, added };
  }

  async #metadata(report: Report): Promise<string> {
    this.#store.retryErrors();
    const total = this.#store.pendingCount();
    const r = await extractMetadata(this.#store, (p) => report({ ...p, total }));
    return t`메타데이터 완료 ${r.done}, 실패 ${r.failed}.`;
  }

  async #sync(planId: number, report: Report): Promise<string> {
    this.#phase('sync');
    await this.#scan(); // 계획을 만든 뒤 가리거나 지운 사진을 복사하지 않도록 지금 상태를 먼저 읽는다.
    const r = await runPlan(this.#plans, planId, this.#paths, this.#exporter, (p, total) => report({ done: p.done, failed: p.failed, total }));
    const summary = t`동기화 완료 ${r.done}, 실패 ${r.failed}.`;
    if (r.stopped) throw new Error(t`${summary} 연달아 실패해서 멈췄습니다. 사진 앱 권한과 네트워크를 확인한 뒤 이어서 실행하세요.`);
    this.#phase('sync'); // 메타데이터를 읽은 수가 복사한 수를 덮지 않게 한다.
    const meta = await this.#metadata(report);
    if (r.failed) throw new Error(t`${summary} 동기화 화면의 실패 이유를 확인한 뒤 이어서 실행하세요. ${meta}`);
    return `${summary} ${meta}`;
  }
}
