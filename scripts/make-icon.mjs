// Draws the app icon (assets/icon.png, 1024 × 1024) with Chromium, so it
// needs no image tools: a dark rounded square with a purple glow and edge,
// and a ">_" prompt.
//
//   npm run icon

import { BrowserWindow, app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'assets', 'icon.png');
const font = path.join(root, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2');

const html = `<!doctype html><html><head><style>
@font-face { font-family: Mono; src: url('file://${font}'); font-weight: 700; }
html, body { margin: 0; width: 1024px; height: 1024px; background: transparent; overflow: hidden; }
/* macOS icon grid: an 824px rounded square centered on the canvas. */
.halo, .tile { position: absolute; left: 100px; top: 100px; width: 824px; height: 824px; border-radius: 186px; }
.halo {
  /* A purple glow all round the tile. */
  background: radial-gradient(closest-side, #a78bfa, #8f86ff 70%, #6d5df0);
  filter: blur(34px); opacity: 0.95;
}
.tile {
  box-sizing: border-box; overflow: hidden;
  background:
    radial-gradient(110% 75% at 0% 105%, rgba(143, 134, 255, 0.34), transparent 62%),
    radial-gradient(85% 65% at 100% 105%, rgba(167, 139, 250, 0.24), transparent 60%),
    linear-gradient(180deg, #161c38, #0b1020 45%);
  box-shadow: inset 0 0 90px -10px rgba(167, 139, 250, 0.75);
}
.tile::after {
  content: ''; position: absolute; inset: 0; border-radius: inherit; padding: 9px;
  background: linear-gradient(118deg, #efe9ff, #c4b5fd 30%, #a78bfa 60%, #8f86ff 85%, #b3acff);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
}
.prompt {
  position: absolute; left: 0; right: 0; top: 0; bottom: 0;
  display: flex; align-items: center; justify-content: center; gap: 6px;
  font: 700 330px/1 Mono, monospace; letter-spacing: -0.06em; color: #eef1ff;
  text-shadow: 0 0 28px rgba(167, 139, 250, 0.95), 0 0 70px rgba(143, 134, 255, 0.7);
  padding-bottom: 20px;
}
</style></head><body>
<div class="halo"></div><div class="tile"><div class="prompt">&gt;_</div></div>
</body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1024, height: 1024, show: false, frame: false, transparent: true, useContentSize: true,
    webPreferences: { offscreen: true, deviceScaleFactor: 1 },
  });
  const file = path.join(app.getPath('temp'), 'neoterm-icon.html');
  fs.writeFileSync(file, html);
  await win.loadFile(file);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 300)))');
  const image = (await win.webContents.capturePage()).resize({ width: 1024, height: 1024 });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, image.toPNG());
  console.log(`wrote ${path.relative(root, out)}`);
  app.quit();
});
