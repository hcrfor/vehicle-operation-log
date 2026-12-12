const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');

// 웹 주소를 직접 열어 항상 최신 화면을 사용 (다시 설치할 필요 없음)
// 인터넷이 안 되면 프로그램에 들어 있는 화면(public/)으로 대신 엽니다.
const APP_URL = process.env.VOL_APP_URL || 'https://vehicle-operation-log.vercel.app/';
const LOCAL_INDEX = path.join(__dirname, '..', 'public', 'index.html');

if (!app.requestSingleInstanceLock()) app.quit();

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 380,
    minHeight: 600,
    backgroundColor: '#14171c',
    title: '차량 운행기록부',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(null);

  // PC 프로그램 표시 (관리자 로그인 버튼은 PC 프로그램에서만 보임)
  const ua = `${win.webContents.getUserAgent()} VehicleOperationLogDesktop/${app.getVersion()}`;
  win.webContents.setUserAgent(ua);

  let fellBack = false;
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || fellBack || code === -3 /* 취소 */) return;
    if (String(url).startsWith('http')) { fellBack = true; win.loadFile(LOCAL_INDEX); }
  });

  // 앱 주소 밖의 링크는 기본 브라우저로
  const origin = new URL(APP_URL).origin;
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:') || url.startsWith(origin)) return;
    e.preventDefault();
    shell.openExternal(url);
  });

  win.loadURL(APP_URL);
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
