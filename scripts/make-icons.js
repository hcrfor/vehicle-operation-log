// 실행: npx electron scripts/make-icons.js  — icon.svg → PNG 아이콘 생성
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'public', 'icons', 'icon.svg'), 'utf8');
const targets = [
  [512, path.join(root, 'build', 'icon.png')],
  [512, path.join(root, 'public', 'icons', 'icon-512.png')],
  [192, path.join(root, 'public', 'icons', 'icon-192.png')],
];

app.whenReady().then(async () => {
  const size = 512;
  const win = new BrowserWindow({ width: size, height: size, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}"></body></html>`;
  await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await new Promise((r) => setTimeout(r, 500));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  for (const [s, out] of targets) {
    fs.writeFileSync(out, img.resize({ width: s, height: s, quality: 'best' }).toPNG());
    console.log('wrote', out);
  }
  win.destroy();
  app.quit();
});
