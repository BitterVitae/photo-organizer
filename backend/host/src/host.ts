import { setTimeout as sleep } from 'node:timers/promises';
import { ALBUMS_ONLY_ADDED, describeAlbums, describeBlocked, describeChanged, describeChecked, describeConfirmed, describeConfirming, describeLater, describeOpenPlans, describePlan, describeStaleAlbums, describeUnsure, describeUnverified, isCommandName, isOpenPlan, isSureEvent, NOTHING_TO_SYNC, PHOTOS_UNCHANGED, PARSERS, QUICK_SYNC_LABEL, QUICK_SYNC_NOTES, QUICK_SYNC_OFF, QUICK_SYNC_ON, SCHEDULE_FAILED, PHOTO_ID, type CommandName, type Commands, type EventInfo, type JobState, type PlanSummary, type Reply, type ScheduleInfo, type Strategies } from '@photo-organizer/api';
import { classify, extractMetadata, forgetLostFiles, ruleClassifier, runPlan, type AlbumWriter, type OriginalExporter } from '@photo-organizer/engine';
import { LIMITS, SCHEDULE, SYNC } from '@photo-organizer/foundation';
import { albumItemKey, cleanSnapshots, PhotosLibrarySource, readThumbnail, resolveCaptureDate } from '@photo-organizer/library';
import { countAlbums, Events, photoExists, readAlbums, readOverview, readPhotos, requireApproval, Schedules, Store, SyncPlans, yearCategoryLayout } from '@photo-organizer/store';
import type { Confirm } from './confirm.ts';
import { withLock } from './lock.ts';
import type { AppPaths } from './paths.ts';

/** 웹·Electron·CLI 가 함께 쓰는 기본 전략. 바꿀 때는 여기만 고친다. */
export const DEFAULT_STRATEGIES: Strategies = { classifier: ruleClassifier, layout: yearCategoryLayout };

export type HostOptions = { paths: AppPaths; confirm: Confirm; exporter: OriginalExporter; albums: AlbumWriter; /** 정하지 않은 전략은 기본값을 쓴다. */ strategies?: Partial<Strategies>; /** 사람이 누르는 Mac 앱 창에서만 켠다. 웹과 CLI 는 다른 프로그램도 부를 수 있어 늘 확인 창을 거친다. */ quickSync?: boolean; /** 시험에서만 줄인다. */ albumSettleMs?: number };
type Handlers = { [N in CommandName]: (args: Commands[N]['args']) => Commands[N]['result'] | Promise<Commands[N]['result']> };
type Report = (p: { done: number; failed: number; total: number }) => void;
type AlbumOutcome = { ok: boolean; message: string; /** 넣은 사진(albumItemKey) */ added: string[] };

/** 기능의 유일한 입구. Electron IPC, 웹 게이트웨이, CLI 가 모두 이것을 부른다. */
export class Host {
  readonly #paths: AppPaths;
  readonly #confirm: Confirm;
  readonly #exporter: OriginalExporter;
  readonly #albums: AlbumWriter;
  readonly #albumSettleMs: number;
  readonly #quickSync: boolean;
  readonly #strategies: Strategies;
  readonly #store: Store;
  readonly #plans: SyncPlans;
  readonly #events: Events;
  readonly #schedules: Schedules;
  #timer: NodeJS.Timeout | undefined;
  #job: JobState = { kind: 'idle', done: 0, total: 0, failed: 0, finished: 0, last: null };
  #running: Promise<void> = Promise.resolve();

  constructor({ paths, confirm, exporter, albums, strategies, quickSync = false, albumSettleMs = SYNC.albumSettleMs }: HostOptions) {
    this.#quickSync = quickSync; this.#strategies = { ...DEFAULT_STRATEGIES, ...strategies };
    this.#paths = paths; this.#confirm = confirm; this.#exporter = exporter; this.#albums = albums; this.#albumSettleMs = albumSettleMs;
    cleanSnapshots();
    this.#store = new Store(paths.databaseFile);
    this.#plans = new SyncPlans(this.#store);
    this.#events = new Events(this.#store, this.#strategies.layout);
    this.#schedules = new Schedules(this.#store);
  }

  readonly #handlers: Handlers = {
    getOverview: () => readOverview(this.#store),
    listAlbums: () => readAlbums(this.#store),
    listPhotos: (args) => readPhotos(this.#store, args),
    listPlans: () => this.#plans.list(),
    getJob: () => this.#job,
    collect: () => this.#start('collect', async (report) => (await this.#collect(report)).message),
    analyze: () => this.#start('analyze', async () => this.#analyze()),
    getClassification: () => this.#events.classification(),
    listEvents: ({ category }) => this.#events.list(category),
    setEventStatus: ({ eventIds, status }) => { this.#idleOnly(); this.#events.setStatus(eventIds, status); return null; },
    editEvent: ({ eventId, ...change }) => { this.#idleOnly(); this.#events.edit(eventId, change); return null; },
    mergeEvents: ({ eventIds }) => { this.#idleOnly(); return this.#events.merge(eventIds); },
    splitEvent: ({ eventId, photoIds }) => { this.#idleOnly(); return this.#events.split(eventId, photoIds); },
    movePhotos: ({ photoIds, eventId }) => { this.#idleOnly(); this.#events.move(photoIds, eventId); return null; },
    exportAlbums: () => {
      const wanted = this.#events.newAlbums(), stale = this.#events.staleAlbums();
      if (wanted.size === 0) throw new Error('새로 만들 앨범이 없습니다. 사건을 먼저 확정하세요.');
      return this.#start('confirm', async (report) => {
        await this.#approveAlbums('사진 앱에 앨범을 만들까요?', wanted, [], stale);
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
        if (this.#job.kind === 'idle') this.#job = { ...this.#job, last: { ok: true, message: QUICK_SYNC_OFF } };
        return null;
      }
      if (!this.#quickSync) throw new Error('확인 창 생략은 Mac 앱에서만 켤 수 있습니다.');
      return this.#start('confirm', async () => {
        requireApproval(await this.#confirm({ question: `'${QUICK_SYNC_LABEL}' 을(를) 켤까요?`, details: [...QUICK_SYNC_NOTES, '', ALBUMS_ONLY_ADDED] }));
        this.#store.setSetting('quickSync', true);
        return QUICK_SYNC_ON;
      });
    },
    syncNew: () => this.#start('collect', (report) => this.#syncNew(report)),
    listSchedules: () => this.#schedules.list(),
    saveSchedule: ({ scheduleId, rule }) => { this.#schedules.save(scheduleId, rule); return null; },
    setScheduleOn: ({ scheduleId, on }) => { this.#schedules.setOn(scheduleId, on); return null; },
    deleteSchedule: ({ scheduleId }) => { this.#schedules.remove(scheduleId); return null; },
    addCategory: ({ name }) => this.#events.addCategory(name),
    createPlan: ({ limit }) => this.#plans.propose(this.#paths.originalsDir, limit),
    requestApproval: ({ planId }) => {
      const plan = this.#plans.get(planId);
      if (plan.status !== 'proposed') throw new Error(`계획 ${planId} 은(는) 승인할 수 있는 상태가 아닙니다.`);
      return this.#start('confirm', async (report) => { await this.#approvePlan(plan); return this.#sync(planId, report); });
    },
    resumePlan: ({ planId }) => {
      if (this.#plans.get(planId).status !== 'approved') throw new Error(`계획 ${planId} 은(는) 승인되지 않아 실행할 수 없습니다.`);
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
    if (!isCommandName(name)) return { ok: false, message: '알 수 없는 명령입니다.' };
    const parsed = PARSERS[name].safeParse(args ?? {});
    if (!parsed.success) return { ok: false, message: '명령의 값이 올바르지 않습니다.' };
    try { return { ok: true, value: await (this.#handlers[name] as (a: unknown) => unknown)(parsed.data) }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  async thumbnail(photoId: unknown): Promise<Uint8Array<ArrayBuffer> | null> {
    if (typeof photoId !== 'string' || !PHOTO_ID.test(photoId) || !photoExists(this.#store, photoId)) return null;
    return readThumbnail(this.#paths.library, photoId);
  }

  get job(): JobState { return this.#job; }
  /** 진행 중인 작업이 끝날 때까지 기다린다. 실패해도 던지지 않고 job.last 에 남긴다. */
  idle(): Promise<void> { return this.#running; }
  async close(): Promise<void> { clearInterval(this.#timer); await this.#running; this.#store.close(); }

  /** 예약을 지켜본다. 계속 켜져 있는 Mac 앱만 부른다. notify 에는 사람이 알아야 할 결과만 준다. */
  watchSchedules(notify: (message: string) => void): void {
    clearInterval(this.#timer);
    const tick = () => void this.runDueSchedule(notify).catch(() => notify(SCHEDULE_FAILED));
    this.#timer = setInterval(tick, SCHEDULE.tickMs);
    tick();
  }
  /** 때가 된 예약을 하나 돌린다. 다른 작업이 진행 중이면 예약을 넘기지 않고 다음 번에 다시 본다. */
  async runDueSchedule(notify: (message: string) => void, now = new Date()): Promise<void> {
    if (this.#job.kind !== 'idle' || !await withLock(this.#paths.lockFile, async () => true).catch(() => false)) return;
    if (this.#job.kind !== 'idle') return; // 잠금을 보는 사이에 사람이 누른 작업이 먼저다.
    if (!this.#schedules.isDue(now)) return;
    let due: ScheduleInfo | null = null, news = false;
    this.#start('collect', async (report) => {
      // 잠금 안에서 맡아야 그 사이 다른 프로그램이 작업을 시작해도 예약이 그냥 넘어가지 않는다.
      due = this.#schedules.claim(now);
      if (!due) return NOTHING_TO_SYNC;
      if (due.action === 'sync') return this.#syncNew(report, false);
      const r = await this.#check(report);
      news = r.news;
      return r.message;
    });
    await this.#running;
    const last = this.#job.last!, ran = due as ScheduleInfo | null;
    if (!ran) return;
    this.#schedules.finished(ran.scheduleId, last);
    if (!last.ok) notify(SCHEDULE_FAILED); else if (news) notify(last.message);
  }
  /** 읽고 묶기만 한다. 앨범과 폴더는 바꾸지 않는다. */
  async #check(report: Report): Promise<{ message: string; news: boolean }> {
    const { added } = await this.#collect(report);
    this.#phase('analyze');
    this.#analyze();
    const candidates = this.#events.list().filter((e) => e.status === 'candidate' && e.count > 0), sure = candidates.filter(isSureEvent).length;
    return { message: describeChecked(added, sure, candidates.length - sure), news: added > 0 };
  }

  #idleOnly(): void { if (this.#job.kind !== 'idle') throw new Error('이미 진행 중인 작업이 있습니다.'); }

  #start(kind: JobState['kind'], work: (report: Report) => Promise<string>): null {
    this.#idleOnly();
    this.#job = { ...this.#job, kind, done: 0, total: 0, failed: 0, last: null };
    const report: Report = (p) => { this.#job = { ...this.#job, ...p }; };
    this.#running = withLock(this.#paths.lockFile, () => work(report)).then(
      (message) => { this.#job = { ...this.#job, kind: 'idle', finished: this.#job.finished + 1, last: { ok: true, message } }; },
      (e: Error) => { this.#job = { ...this.#job, kind: 'idle', finished: this.#job.finished + 1, last: { ok: false, message: e.message } }; });
    return null;
  }

  #phase(kind: JobState['kind']): void { this.#job = { ...this.#job, kind, done: 0, total: 0, failed: 0 }; }

  async #approveAlbums(question: string, wanted: Map<string, string[]>, confirming: EventInfo[], stale: number): Promise<void> {
    this.#phase('confirm');
    requireApproval(await this.#confirm({ question, details: [
      ...(confirming.length ? [describeConfirming(confirming)] : []), ...(wanted.size ? [describeAlbums(countAlbums(wanted))] : []),
      ...(stale ? [describeStaleAlbums(stale)] : []), '', ALBUMS_ONLY_ADDED] }));
  }
  async #approvePlan(plan: PlanSummary): Promise<void> {
    this.#plans.approve(plan.planId, await this.#askPlan(plan));
  }
  #askPlan(plan: PlanSummary): Promise<string> {
    this.#phase('confirm');
    return this.#confirm({ question: `동기화 계획 ${plan.planId} 을(를) 실행할까요?`, details: [...describePlan(plan), '', PHOTOS_UNCHANGED] });
  }
  /** 도중에 꺼도 바로 따르도록 생략하기 직전마다 다시 읽는다. */
  #quick(): boolean { return this.#quickSync && this.#store.setting('quickSync'); }

  /** 읽기 → 묶기 → 앨범(승인) → 폴더(승인). 확인 창 생략을 켰으면 더하기만 하는 승인은 묻지 않는다. 예약으로 돌 때(byPerson 이 false)는 생략을 켰어도 늘 묻는다. 어느 승인이든 거절하면 거기서 멈춘다. 폴더 계획은 앨범을 만든 뒤라야 정해져서 승인을 따로 받는다. */
  async #syncNew(report: Report, byPerson = true): Promise<string> {
    const skip = () => byPerson && this.#quick();
    const notes: string[] = [];
    let ok = true;
    await this.#collect(report);
    this.#phase('analyze');
    this.#analyze();
    const candidates = this.#events.list().filter((e) => e.status === 'candidate' && e.count > 0), sure = candidates.filter(isSureEvent);
    // 창에 이름을 보여 줄 수 있는 만큼만 확정한다. 창을 생략하면 나눌 이유가 없다.
    const quick = skip(), shown = quick ? sure : sure.slice(0, LIMITS.approvalTitles), { wanted, stale } = this.#events.previewAlbums(shown.map((e) => e.eventId));
    // 어차피 넣지 못할 앨범은 누를 때마다 승인을 묻지 않는다.
    const blocked = this.#events.blockedAlbums(wanted);
    for (const path of blocked) wanted.delete(path);
    if (shown.length || wanted.size) {
      if (!quick) await this.#approveAlbums('새 사진을 사진 앱 앨범에 넣을까요?', wanted, shown, stale);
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
      try { if (skip() && plan.planId === made?.planId && plan.removeCount === 0) this.#plans.approveUnseen(plan.planId); else await this.#approvePlan(plan); } catch (e) {
        // 방금 만든 계획만 취소한다. 전부터 있던 것은 사용자가 만든 것일 수 있다.
        if (made) this.#plans.cancel(made.planId);
        throw new Error([...notes, `폴더 동기화: ${(e as Error).message}`].join(' '));
      }
      try { notes.push(await this.#sync(plan.planId, report)); } catch (e) { ok = false; notes.push((e as Error).message); }
    }
    const open = this.#plans.list().filter(isOpenPlan).length;
    if (!made && !waiting.length && !open) notes.push(NOTHING_TO_SYNC);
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
    throw new Error(`${message} 사진 앱이 아직 저장하는 중이라 관리 폴더는 맞추지 않았습니다. 잠시 뒤 다시 동기화하세요.`);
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
    const note = library.albums ? '' : ' 사진 앱에 연도 폴더가 없어 앨범 구성은 이전 것을 유지했습니다.';
    return { message: `사진 ${r.seen}개 확인. 추가 ${r.added}, 변경 ${r.changed}, 사라짐 ${r.missing}. ${meta}${note}`, added: r.added };
  }

  #analyze(): string {
    const { classifier } = this.#strategies;
    try { const r = classify(this.#events, classifier); return `사진 ${r.photos}개를 사건 후보 ${r.events}개로 묶었습니다.`; }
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
        if (!r.albumId) throw new Error(`사진 앱에서 사진을 하나도 찾지 못해 멈췄습니다(${done}장까지 넣음). 사진 앱이 기본 보관함을 열고 있는지 확인하세요.`);
        const lost = new Set(r.missing);
        const albumId = r.albumId, put = batch.filter((id) => !lost.has(id));
        this.#events.albumAdded(path, albumId, put);
        added.push(...put.map((id) => albumItemKey(albumId, id)));
        missing += lost.size; done += batch.length - lost.size;
        report({ done, failed: missing, total });
      }
    }
    const notes = [
      dropped && `그사이 분류나 상태가 바뀐 ${dropped}장은 넣지 않았습니다.`,
      missing && `사진 앱에서 찾지 못한 ${missing}장은 넣지 못했습니다.`,
describeBlocked(taken),
    ].filter(Boolean);
    const message = [`사진 앱 앨범에 사진 ${done}장을 넣었습니다.`, ...notes].join(' ');
    return { ok: !missing && !taken.length, message, added };
  }

  async #metadata(report: Report): Promise<string> {
    this.#store.retryErrors();
    const total = this.#store.pendingCount();
    const r = await extractMetadata(this.#store, (p) => report({ ...p, total }));
    return `메타데이터 완료 ${r.done}, 실패 ${r.failed}.`;
  }

  async #sync(planId: number, report: Report): Promise<string> {
    this.#phase('sync');
    await this.#scan(); // 계획을 만든 뒤 가리거나 지운 사진을 복사하지 않도록 지금 상태를 먼저 읽는다.
    const r = await runPlan(this.#plans, planId, this.#paths, this.#exporter, (p, total) => report({ done: p.done, failed: p.failed, total }));
    const summary = `동기화 완료 ${r.done}, 실패 ${r.failed}.`;
    if (r.stopped) throw new Error(`${summary} 연달아 실패해서 멈췄습니다. 사진 앱 권한과 네트워크를 확인한 뒤 이어서 실행하세요.`);
    const meta = await this.#metadata(report);
    if (r.failed) throw new Error(`${summary} 동기화 화면의 실패 이유를 확인한 뒤 이어서 실행하세요. ${meta}`);
    return `${summary} ${meta}`;
  }
}
