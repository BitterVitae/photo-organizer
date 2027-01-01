// 서로 독립인 검사라 동시에 돌린다. 하나라도 실패하면 그 출력을 보여 주고 실패로 끝낸다.
import { spawn } from 'node:child_process';

const STEPS = [
  ['의존 방향', 'pnpm -s check:boundaries'], ['타입', 'pnpm -s typecheck'], ['테스트', 'pnpm -s test'],
  ['화면 타입', 'pnpm -s --filter @photo-organizer/ui check'], ['웹 빌드', 'pnpm -s --filter @photo-organizer/ui build'],
  ['Electron 빌드', 'pnpm -s --filter @photo-organizer/desktop build'],
];
const results = await Promise.all(STEPS.map(([name, command]) => new Promise((done) => {
  let out = '';
  const p = spawn(command, { shell: true });
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => { console.log(`${code === 0 ? '통과' : '실패'}  ${name}`); done({ name, code, out }); });
})));
const failed = results.filter((r) => r.code !== 0);
for (const r of failed) console.error(`\n===== ${r.name}\n${r.out}`);
process.exitCode = failed.length ? 1 : 0;
