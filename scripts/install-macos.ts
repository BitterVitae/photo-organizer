// Photo Organizer.app 을 만들어 /Applications 에 설치한다.
//   pnpm install:mac                설치(시작프로그램 등록은 지금 상태 그대로)
//   pnpm install:mac --login-item   로그인할 때 창 없이 시작하게 등록(시스템 설정의 로그인 항목에 앱 이름과 아이콘으로 보인다)
//   pnpm install:mac --dock         Dock 에 늘 보이게 고정
//   pnpm install:mac --uninstall    앱과 등록을 지운다. 사진·DB(~/Pictures/PhotoOrganizer)는 그대로 둔다
//   pnpm package:mac                설치 파일(release/*.dmg)만 만든다. 이 Mac 에 설치된 앱은 건드리지 않는다.
//                                   안에는 앱, 응용 프로그램 폴더 바로가기, 삭제 항목(앱에게 지우라고 시킨다)이 들어 있다
import { setLanguage, systemLanguage, t } from '../shared/foundation/src/i18n.ts';
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';
import { APP_ID, APP_NAME, LOGIN_ITEM_ARGS, UNINSTALL_ARG } from '../shared/foundation/src/defaults.ts';

setLanguage(systemLanguage());

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), desktop = join(root, 'frontend/desktop');
const target = `/Applications/${APP_NAME}.app`, agent = join(homedir(), 'Library/LaunchAgents', `${APP_ID}.plist`);
const domain = `gui/${process.getuid!()}`;
const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
const run = (command: string, args: string[], cwd = root) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const quiet = (command: string, args: string[]) => { try { return run(command, args).trim(); } catch { return ''; } };

const args = process.argv.slice(2), unknown = args.find((a) => !['--login-item', '--dock', '--uninstall', '--dmg'].includes(a));
if (unknown) throw new Error(t`모르는 옵션입니다: ${unknown}`);
if (process.platform !== 'darwin') throw new Error(t`macOS 에서만 설치할 수 있습니다.`);
/** 설치 파일만 만들 때는 설치된 앱과 등록을 보지도 건드리지도 않는다. */
const dmg = args.includes('--dmg');
// 사진을 옮기는 중일 수 있어 강제로 끄지 않는다.
if (!dmg && quiet('pgrep', ['-f', `${target}/Contents/MacOS/`])) throw new Error(t`${APP_NAME} 가 실행 중입니다. ⌘Q 로 끝낸 뒤 다시 실행하세요.`);
if (!dmg && existsSync(target) && quiet('defaults', ['read', `${target}/Contents/Info`, 'CFBundleIdentifier']) !== APP_ID) throw new Error(t`${target} 은(는) 이 프로그램이 설치한 앱이 아니어서 건드리지 않습니다.`);

// 예전 설치는 LaunchAgent 파일로 등록했다. 남아 있으면 내리고, 로그인 항목 등록으로 바꾼다.
const legacy = existsSync(agent);
if (legacy && !dmg) quiet('launchctl', ['bootout', `${domain}/${APP_ID}`]);
const registered = dmg ? false : legacy || quiet('osascript', ['-e', 'tell application "System Events" to get the name of every login item']).split(', ').includes(APP_NAME);
const binary = `${target}/Contents/MacOS/${APP_NAME}`;
if (dmg) await withApp(image);
else if (args.includes('--uninstall')) {
  if (existsSync(binary)) quiet(binary, [LOGIN_ITEM_ARGS.off]);
  rmSync(agent, { force: true }); rmSync(target, { recursive: true, force: true });
  console.log(t`앱과 시작프로그램 등록을 지웠습니다. 사진과 DB 는 그대로 있습니다.`);
} else await withApp(install);

/** 앱 묶음을 만들어 `use` 에 넘긴다. 만든 것은 끝나면 지운다. */
async function withApp(use: (made: string, version: string, temp: string) => void): Promise<void> {
  const temp = mkdtempSync(join(tmpdir(), 'photo-organizer-app-'));
  try {
    console.log(t`앱을 만드는 중입니다.`);
    run('pnpm', ['-s', '--filter', '@photo-organizer/desktop', 'build']);
    const { version } = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8')) as { version: string };
    const app = join(temp, 'app');
    mkdirSync(app);
    cpSync(join(desktop, 'out'), join(app, 'out'), { recursive: true });
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'photo-organizer', productName: APP_NAME, version, type: 'module', main: './out/main/index.js' }));
    // 묶이지 않는 패키지는 exiftool 뿐이다. pnpm 은 그 의존성을 같은 node_modules 에 링크로 둔다.
    const modules = dirname(realpathSync(join(desktop, 'node_modules/exiftool-vendored')));
    cpSync(modules, join(app, 'node_modules'), { recursive: true, dereference: true });
    const electron = JSON.parse(readFileSync(join(desktop, 'node_modules/electron/package.json'), 'utf8')) as { version: string };
    const [out] = await packager({
      dir: app, out: join(temp, 'out'), name: APP_NAME, appBundleId: APP_ID, appVersion: version, electronVersion: electron.version,
      platform: 'darwin', arch: process.arch === 'arm64' ? 'arm64' : 'x64', icon: join(desktop, 'build/icon.icns'), asar: false, prune: false, quiet: true,
      extendInfo: {
        NSPhotoLibraryUsageDescription: t`사진을 날짜와 장소로 분류하려고 보관함을 읽습니다.`,
        NSAppleEventsUsageDescription: t`승인한 앨범을 사진 앱에 만들고 iCloud 원본을 받습니다.`,
      },
    });
    const made = join(out!, `${APP_NAME}.app`);
    // Apple Silicon 은 서명이 없으면 실행되지 않는다. 이 Mac 에서만 쓰므로 인증서 없는 서명으로 충분하다.
    run('codesign', ['--force', '--deep', '--sign', '-', made]);
    run('codesign', ['--verify', '--deep', made]);
    use(made, version, temp);
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

function install(made: string, version: string): void {
  rmSync(target, { recursive: true, force: true });
  run('ditto', [made, target]);
  quiet(LSREGISTER, ['-f', target]);
  console.log(t`설치했습니다: ${target} (${version})`);
  if (registered || args.includes('--login-item')) register();
  if (args.includes('--dock')) pin();
}

/** 설치 파일: 앱, 응용 프로그램 폴더 바로가기, 삭제 항목. 삭제는 설치된 앱이 스스로 묻고 처리한다. */
function image(made: string, version: string, temp: string): void {
  const stage = join(temp, 'image');
  mkdirSync(stage);
  run('ditto', [made, join(stage, `${APP_NAME}.app`)]);
  symlinkSync('/Applications', join(stage, 'Applications'));
  const remover = join(stage, `${t`${APP_NAME} 앱 지우기`}.command`);
  writeFileSync(remover, `#!/bin/sh\nexec "${binary}" ${UNINSTALL_ARG}\n`);
  chmodSync(remover, 0o755);
  const release = join(root, 'release');
  mkdirSync(release, { recursive: true });
  const file = join(release, `${APP_NAME}-${version}-${process.arch}.dmg`);
  run('hdiutil', ['create', '-volname', APP_NAME, '-srcfolder', stage, '-ov', '-format', 'UDZO', file]);
  console.log(t`설치 파일을 만들었습니다: ${file}`);
}

/** 이미 있으면 그대로 둔다. Dock 은 다시 시작해야 바뀐 목록을 읽는다. */
function pin(): void {
  const url = `file://${encodeURI(target)}/`;
  if (!quiet('defaults', ['read', 'com.apple.dock', 'persistent-apps']).includes(`"${url}"`)) {
    run('defaults', ['write', 'com.apple.dock', 'persistent-apps', '-array-add',
      `<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>${url}</string><key>_CFURLStringType</key><integer>15</integer></dict></dict><key>tile-type</key><string>file-tile</string></dict>`]);
    run('killall', ['Dock']);
  }
  console.log(t`Dock 에 고정했습니다.`);
}

/** 등록은 설치한 앱이 스스로 한다. 다시 설치하면 서명이 바뀌므로 그때마다 다시 올린다. */
function register(): void {
  rmSync(agent, { force: true });
  run(binary, [LOGIN_ITEM_ARGS.on]);
  console.log(t`시작프로그램에 등록했습니다. 로그인하면 창 없이 시작하고, Dock 아이콘을 누르면 창이 열립니다.`);
}
