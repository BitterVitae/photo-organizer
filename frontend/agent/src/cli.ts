import { mkdir } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { describeFailures, describePlan, describeProgress, describeUnverified, NOTHING_TO_SYNC, PLAN_STATUS_LABELS, type CommandName, type Commands, type Overview, type PlanSummary } from '@photo-organizer/api';
import { PhotosAppAlbums, PhotosAppExporter } from '@photo-organizer/engine';
import { ENV, GATEWAY, SYNC, setLanguage, t, themeName } from '@photo-organizer/foundation';
import { confirmWithMacDialog, Host, loadOrCreateToken, macLanguage, resolvePaths, startGateway, type Confirm } from '@photo-organizer/host';

const language = macLanguage();
setLanguage(language);
const paths = resolvePaths();
const line = (p: PlanSummary) => t`계획 ${p.planId} [${t(PLAN_STATUS_LABELS[p.status])}] ${[...describePlan(p), describeProgress(p)].join(' | ')}${describeFailures(p).map((f) => t`\n  실패 이유: ${f}`).join('')}`;

const confirmInTerminal: Confirm = async ({ question, details }) => {
  if (!process.stdin.isTTY) throw new Error(t`승인은 사용자가 터미널에서 직접 해야 합니다.`);
  console.log([question, '', ...details, '', t`관리 폴더: ${paths.dataDir}`].join('\n'));
  // 내용을 보기 전에 미리 친 글자는 승인으로 보지 않고 버린다.
  const drop = () => undefined;
  process.stdin.on('data', drop); await sleep(SYNC.typedAheadMs); process.stdin.off('data', drop);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const word = t`승인`, typed = await rl.question(t`실행하려면 '${word}' 을 입력하세요: `).finally(() => rl.close());
  return typed.trim() === word ? SYNC.approvalWord : '';
};

const [name = '', arg] = process.argv.slice(2);
const web = name === 'web';
const host = new Host({ paths, language, exporter: new PhotosAppExporter(paths.library), albums: new PhotosAppAlbums(paths.library), confirm: web ? confirmWithMacDialog : confirmInTerminal });

async function call<N extends CommandName>(command: N, args: Commands[N]['args']): Promise<Commands[N]['result']> {
  const reply = await host.handle(command, args);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value as Commands[N]['result'];
}
function positive(label: string): number {
  const n = Number(arg);
  if (!Number.isInteger(n) || n < 1) throw new Error(t`${label} 은(는) 1 이상의 정수여야 합니다.`);
  return n;
}
async function finish(): Promise<void> {
  const timer = setInterval(() => { if (host.job.kind !== 'confirm' && host.job.total) console.log(`  ${host.job.done + host.job.failed}/${host.job.total}`); }, 5000);
  await host.idle().finally(() => clearInterval(timer));
  if (host.job.last?.ok === false) throw new Error(host.job.last.message);
  console.log(host.job.last?.message ?? '');
}

const commands: Record<string, () => Promise<void>> = {
  async web() {
    await mkdir(paths.databaseDir, { recursive: true, mode: 0o700 });
    const token = await loadOrCreateToken(paths.tokenFile);
    const staticDir = fileURLToPath(new URL('../../ui/dist', import.meta.url));
    const gateway = await startGateway(host, { token, staticDir, port: Number(process.env[ENV.port] ?? GATEWAY.port) });
    console.log(t`브라우저에서 여세요(이 Mac 에서만 열립니다):\n${gateway.url}/#${GATEWAY.tokenParam}=${token}\n끝내려면 Ctrl+C`);
    await new Promise<void>((stop) => { process.once('SIGINT', stop); process.once('SIGTERM', stop); });
    if (host.job.kind !== 'idle') console.log(t`진행 중인 작업을 멈춥니다. 다음에 이어서 할 수 있습니다.`);
    await gateway.close();
    process.exit(0);
  },
  async collect() { await call('collect', {}); await finish(); },
  async analyze() { await call('analyze', {}); await finish(); await commands.categories!(); },
  async sync() { await call('syncNew', {}); await finish(); },
  async albums() { await call('exportAlbums', {}); await finish(); },
  async categories() {
    const c = await call('getClassification', {});
    console.log(t`[사건]`); for (const x of c.categories) console.log(t`  ${x.name}: 사건 ${x.events}, 사진 ${x.photos}`);
    console.log(t`[사진 내용]`); for (const x of c.themes) console.log(`  ${themeName(x.theme)}: ${x.photos}`);
    console.log(t`사건에 넣지 않은 사진: ${c.unassigned}`);
  },
  async status() {
    const o: Overview = await call('getOverview', {});
    for (const g of o.groups) { console.log(`\n[${g.name}]`); for (const r of g.rows) console.log(`  ${r.label}: ${r.count}`); }
  },
  async plan() {
    const p = await call('createPlan', arg === undefined ? {} : { limit: positive(t`개수`) });
    const warning = describeUnverified((await call('getOverview', {})).unverified);
    if (warning) console.log(warning);
    console.log(p ? t`${line(p)}\n아직 아무것도 받지 않았습니다. 승인: pnpm cli plan-approve ${p.planId}` : t(NOTHING_TO_SYNC));
  },
  async plans() { for (const p of await call('listPlans', {})) console.log(line(p)); },
  async 'plan-approve'() { await call('requestApproval', { planId: positive(t`계획 번호`) }); await finish(); },
  async 'plan-run'() { await call('resumePlan', { planId: positive(t`계획 번호`) }); await finish(); },
  async 'plan-cancel'() { await call('cancelPlan', { planId: positive(t`계획 번호`) }); console.log(t`취소했습니다. 이미 받은 파일은 그대로 있습니다.`); },
};
const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
try {
  if (!command) throw new Error(t`사용법: pnpm cli <${Object.keys(commands).join('|')}>`);
  await command();
} catch (e) { console.error(t`오류: ${(e as Error).message}`); process.exitCode = 1; }
finally { await host.close(); }
