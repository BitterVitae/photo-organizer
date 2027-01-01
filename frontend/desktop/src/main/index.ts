import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PhotosAppAlbums, PhotosAppExporter } from '@photo-organizer/engine';
import { APP_NAME, BACKGROUND_ARG, ENV, IPC, UI } from '@photo-organizer/foundation';
import { confirmWithMacDialog, Host, resolvePaths } from '@photo-organizer/host';
import { app, BrowserWindow, dialog, ipcMain, Notification, type IpcMainInvokeEvent } from 'electron';

const here = dirname(fileURLToPath(import.meta.url));
const page = join(here, '../renderer/index.html');
const paths = resolvePaths();
app.setName(APP_NAME);
// 시험용 데이터 폴더로 띄우면 Electron 저장소도 따로 둔다.
if (process.env[ENV.dataDir]) app.setPath('userData', join(paths.dataDir, '.electron'));

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start).catch((e: Error) => {
  dialog.showErrorBox(`${APP_NAME} 를 시작할 수 없습니다`, e.message);
  app.exit(1);
});

function start(): void {
  const host = new Host({ paths, confirm: confirmWithMacDialog, quickSync: true, exporter: new PhotosAppExporter(paths.library), albums: new PhotosAppAlbums(paths.library) });
  const trusted = (e: IpcMainInvokeEvent) => e.senderFrame !== null && e.senderFrame.parent === null && e.senderFrame.url.split(/[?#]/)[0] === pathToFileURL(page).href;
  ipcMain.handle(IPC.call, (e, name: unknown, args: unknown) => trusted(e) ? host.handle(name, args) : { ok: false, message: '허용되지 않은 화면입니다.' });
  ipcMain.handle(IPC.thumbnail, (e, id: unknown) => trusted(e) ? host.thumbnail(id) : null);

  const open = () => {
    const window = new BrowserWindow({
      width: UI.width, height: UI.height, minWidth: UI.minWidth, minHeight: UI.minHeight, title: APP_NAME,
      backgroundColor: UI.background, titleBarStyle: 'hiddenInset', trafficLightPosition: UI.trafficLights,
      webPreferences: { preload: join(here, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    window.webContents.on('will-navigate', (e) => e.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void window.loadFile(page);
  };
  // 개발 실행은 Electron 기본 아이콘이라 바꿔 준다. 설치한 앱에는 이 파일이 없고 번들 아이콘을 쓴다.
  const icon = join(here, '../../build/icon.png');
  if (existsSync(icon)) app.dock?.setIcon(icon);
  if (!process.argv.includes(BACKGROUND_ARG)) open();
  const show = () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { w.restore(); w.focus(); } else open(); };
  app.on('second-instance', show);
  host.watchSchedules((body) => {
    const notice = new Notification({ title: APP_NAME, body });
    notice.on('click', show);
    notice.show();
  });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) open(); });
  // macOS 관례대로 창을 닫아도 작업은 이어진다. 앱을 끝내면 중단되고, 다음에 이어서 할 수 있다.
  app.on('window-all-closed', () => undefined);
}
