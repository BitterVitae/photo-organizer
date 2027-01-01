import { existsSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PhotosAppAlbums, PhotosAppExporter } from '@photo-organizer/engine';
import { APP_ID, APP_NAME, BACKGROUND_ARG, ENV, IPC, LOGIN_ITEM_ARGS, UI, UNINSTALL_ARG, languageOf, setLanguage, t } from '@photo-organizer/foundation';
import { confirmWithMacDialog, Host, resolvePaths } from '@photo-organizer/host';
import { app, BrowserWindow, dialog, ipcMain, Notification, powerMonitor, shell, type IpcMainInvokeEvent } from 'electron';

const here = dirname(fileURLToPath(import.meta.url));
const page = join(here, '../renderer/index.html');
/** 앱 묶음의 언어가 아니라 Mac 에서 고른 첫 번째 언어 */
const macLanguage = languageOf(app.getPreferredSystemLanguages()[0]);
setLanguage(macLanguage);
const paths = resolvePaths();
app.setName(APP_NAME);
// 시험용 데이터 폴더로 띄우면 Electron 저장소도 따로 둔다.
if (process.env[ENV.dataDir]) app.setPath('userData', join(paths.dataDir, '.electron'));

// 로그인 항목 등록은 앱 자신만 할 수 있다(시스템 설정의 로그인 항목에 앱 이름과 아이콘으로 보인다). 등록만 하고 끝낸다.
const loginItem = process.argv.includes(LOGIN_ITEM_ARGS.on) ? true : process.argv.includes(LOGIN_ITEM_ARGS.off) ? false : undefined;
if (loginItem !== undefined) {
  app.dock?.hide();
  void app.whenReady().then(() => { app.setLoginItemSettings({ openAtLogin: loginItem }); app.exit(0); });
} else if (process.argv.includes(UNINSTALL_ARG)) void app.whenReady().then(uninstall).finally(() => app.exit(0));
else if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start).catch((e: Error) => {
  dialog.showErrorBox(t`${APP_NAME} 를 시작할 수 없습니다`, e.message);
  app.exit(1);
});

/**
 * 앱 지우기(설치 파일의 삭제 항목). 묻고 나서 로그인 항목을 내리고 앱 묶음을 휴지통으로 옮긴다.
 * 사진과 DB 는 건드리지 않는다. 사진을 옮기는 중일 수 있어, 앱이 떠 있으면 끝내라고만 알린다.
 */
async function uninstall(): Promise<void> {
  if (!app.requestSingleInstanceLock()) {
    dialog.showErrorBox(APP_NAME, t`${APP_NAME} 가 실행 중입니다. ⌘Q 로 끝낸 뒤 다시 실행하세요.`);
    return;
  }
  const { response } = await dialog.showMessageBox({
    type: 'warning', buttons: [t`취소`, t`삭제`], defaultId: 0, cancelId: 0,
    message: t`${APP_NAME} 를 이 Mac 에서 지울까요?`,
    detail: t`앱과 로그인 항목을 지웁니다. 사진과 DB(${paths.dataDir})는 그대로 둡니다.`,
  });
  if (response !== 1) return;
  app.setLoginItemSettings({ openAtLogin: false });
  // 예전 설치가 남긴 시작프로그램 파일
  rmSync(join(homedir(), 'Library/LaunchAgents', `${APP_ID}.plist`), { force: true });
  // 실행 파일은 <앱>.app/Contents/MacOS 안에 있다. 설치한 앱일 때만 옮긴다(개발 실행은 Electron 자체다).
  const bundle = join(dirname(process.execPath), '../..');
  if (app.isPackaged && bundle.endsWith('.app')) await shell.trashItem(bundle);
}

function start(): void {
  const host = new Host({ paths, language: macLanguage, confirm: confirmWithMacDialog, quickSync: true, exporter: new PhotosAppExporter(paths.library), albums: new PhotosAppAlbums(paths.library) });
  const trusted = (e: IpcMainInvokeEvent) => e.senderFrame !== null && e.senderFrame.parent === null && e.senderFrame.url.split(/[?#]/)[0] === pathToFileURL(page).href;
  ipcMain.handle(IPC.call, (e, name: unknown, args: unknown) => trusted(e) ? host.handle(name, args) : { ok: false, message: t`허용되지 않은 화면입니다.` });
  ipcMain.handle(IPC.thumbnail, (e, id: unknown) => trusted(e) ? host.thumbnail(id) : null);
  ipcMain.handle(IPC.preview, (e, id: unknown) => trusted(e) ? host.preview(id) : null);

  const open = () => {
    const window = new BrowserWindow({
      width: UI.width, height: UI.height, minWidth: UI.minWidth, minHeight: UI.minHeight, title: APP_NAME,
      backgroundColor: UI.background, titleBarStyle: 'hiddenInset', trafficLightPosition: UI.trafficLights,
      webPreferences: { preload: join(here, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    // 언어를 바꾸면 화면이 스스로 다시 연다. 다른 곳으로는 가지 못한다.
    window.webContents.on('will-navigate', (e) => { if (e.url !== window.webContents.getURL()) e.preventDefault(); });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void window.loadFile(page);
  };
  // 개발 실행은 Electron 기본 아이콘이라 바꿔 준다. 설치한 앱에는 이 파일이 없고 번들 아이콘을 쓴다.
  const icon = join(here, '../../build/icon.png');
  if (existsSync(icon)) app.dock?.setIcon(icon);
  // 로그인 항목으로 뜬 것은 인자를 받지 못한다. 로그인할 때 떴는지로 창 없이 시작할지 정한다.
  if (!process.argv.includes(BACKGROUND_ARG) && !app.getLoginItemSettings().wasOpenedAtLogin) open();
  const show = () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { w.restore(); w.focus(); } else open(); };
  app.on('second-instance', show);
  host.watchSchedules((body) => {
    const notice = new Notification({ title: APP_NAME, body });
    notice.on('click', show);
    notice.show();
  }, () => powerMonitor.isOnBatteryPower());
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) open(); });
  // macOS 관례대로 창을 닫아도 작업은 이어진다. 앱을 끝내면 중단되고, 다음에 이어서 할 수 있다.
  app.on('window-all-closed', () => undefined);
}
