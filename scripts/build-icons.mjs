// 앱 아이콘 만들기: `pnpm icons`(Electron 으로 실행). 원본은 frontend/desktop/build/icon.svg 하나다.
import { setLanguage, systemLanguage, t } from '../shared/foundation/src/i18n.ts';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

setLanguage(systemLanguage());

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), build = join(root, 'frontend/desktop/build');
const url = `data:image/svg+xml;base64,${readFileSync(join(build, 'icon.svg')).toString('base64')}`;
/** iconutil 이 요구하는 크기. 각각 1배와 2배를 만든다. */
const SIZES = [16, 32, 128, 256, 512];

async function start() {
  const window = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await window.loadURL('data:text/html,<meta charset="utf-8">');
  const render = async (size) => Buffer.from((await window.webContents.executeJavaScript(`new Promise((done, fail) => {
    const image = new Image();
    image.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${size}; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(image, 0, 0, ${size}, ${size}); done(c.toDataURL('image/png')); };
    image.onerror = fail; image.src = ${JSON.stringify(url)};
  })`)).split(',')[1], 'base64');
  writeFileSync(join(build, 'icon.png'), await render(1024));
  const temp = mkdtempSync(join(tmpdir(), 'photo-icon-')), set = join(temp, 'icon.iconset');
  mkdirSync(set);
  for (const size of SIZES) {
    writeFileSync(join(set, `icon_${size}x${size}.png`), await render(size));
    writeFileSync(join(set, `icon_${size}x${size}@2x.png`), await render(size * 2));
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', join(build, 'icon.icns')]);
  rmSync(temp, { recursive: true, force: true });
  copyFileSync(join(build, 'icon.svg'), join(root, 'frontend/ui/web/favicon.svg'));
  console.log(t`아이콘을 frontend/desktop/build 에 만들었습니다.`);
}
app.whenReady().then(start).then(() => app.quit(), (e) => { console.error(e); app.exit(1); });
