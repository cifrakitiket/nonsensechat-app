const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  ipcMain,
  nativeImage,
  session,
  desktopCapturer,
  screen,
  shell,
  clipboard,
  dialog
} = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const readline = require('readline');
const { spawn } = require('child_process');
const { DesktopAutoUpdater } = require('./updater');

// Prevent async broken-pipe (write EOF / EPIPE) stream errors in Windows GUI builds
try { process.stdout?.on?.('error', () => {}); } catch (_) {}
try { process.stderr?.on?.('error', () => {}); } catch (_) {}
process.on('uncaughtException', (err) => {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '');
  if (code === 'EPIPE' || code === 'EOF' || /write (?:EOF|EPIPE)/i.test(msg)) {
    return;
  }
  try {
    const logDir = app.isReady() ? app.getPath('userData') : require('os').tmpdir();
    fs.appendFileSync(path.join(logDir, 'main-error.log'), `[${new Date().toISOString()}] ${err?.stack || msg}\n`);
  } catch (_) {}
});

// Set Application User Model ID for Windows Notifications
if (process.platform === 'win32') {
  try {
    app.setAppUserModelId(process.execPath);
  } catch (_) {
    app.setAppUserModelId('com.nonsensechat.desktop');
  }
}

// Single Instance Lock
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  process.exit(0);
}

// Chromium Hardware GPU Acceleration (stable Direct3D hardware raster & canvas without zero-copy/nv12 swapchain glitches)
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-accelerated-2d-canvas');
app.commandLine.appendSwitch('enable-accelerated-video-decode');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-features', 'AudioServiceOutOfProcess');
app.commandLine.appendSwitch('disable-background-timer-throttling');

// Register custom URL schemes (nonsense:// & nonsensechat://)
for (const scheme of ['nonsense', 'nonsensechat']) {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(scheme, process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient(scheme);
  }
}

let mainWindow = null;
let tray = null;
let serverInstance = null;
let isQuitting = false;
let notificationMuted = false;
let systemDndBusy = false;
let autoDndOnFullscreen = true;
let firstMinimizeShown = false;
let currentTheme = 'dark';
let screenProtectionEnabled = false;
let pinLocked = false;
let darkTaskbar = true;
let currentUnreadCount = 0;
let lastTrayKey = '';
let autoUpdater = null;
let refreshTrayMenu = null;
let toastWindow = null;
let activeToasts = [];
let toastTimerInterval = null;
let toastReplyActive = false;
let toastHovered = false;
let toastConfig = { customOverlay: true, position: 'bottom-right' };
let pendingNotificationOpen = null;

const PORT = 8787;
const HOST = '127.0.0.1';

const TOAST_THEMES = {
  dark: { bg: '#17212b', hover: '#1d2936', fg: '#f5f5f5', sub: '#8b9eb0', accent: '#6ab3f3', input: '#242f3d' },
  midnight: { bg: '#181820', hover: '#22222e', fg: '#f4f4f8', sub: '#8e8ea4', accent: '#a78bfa', input: '#23232f' },
  'coffee-dark': { bg: '#1f1610', hover: '#281c15', fg: '#f8eee6', sub: '#a68c79', accent: '#e09f5a', input: '#2c1f17' },
  moss: { bg: '#122019', hover: '#192b22', fg: '#edf7f1', sub: '#7ea892', accent: '#4ade80', input: '#1c2f25' }
};

// Themes synchronized with Telegram Desktop Minimalist UI
const THEME_CONFIG = {
  dark: {
    overlayColor: '#0e1621',
    symbolColor: '#7f91a4',
    bgColor: '#0e1621',
    borderColor: '#101921',
    isDark: true
  },
  midnight: {
    overlayColor: '#0c0c10',
    symbolColor: '#8e8ea4',
    bgColor: '#0f0f14',
    borderColor: '#111118',
    isDark: true
  },
  'coffee-dark': {
    overlayColor: '#110c08',
    symbolColor: '#a68c79',
    bgColor: '#140e0a',
    borderColor: '#120c08',
    isDark: true
  },
  moss: {
    overlayColor: '#09110d',
    symbolColor: '#7ea892',
    bgColor: '#0b1410',
    borderColor: '#0a120e',
    isDark: true
  }
};

function getResourceDir(name) {
  const candidates = [
    path.join(__dirname, name),
    path.join(__dirname, '..', name),
    process.resourcesPath ? path.join(process.resourcesPath, name) : '',
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', name) : ''
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return path.join(__dirname, name);
}

const publicDir = getResourceDir('public');
const serverDir = getResourceDir('server');
const nativeDir = getResourceDir('native');
const sidecarDir = getResourceDir('sidecar');
const dataDir = app.isPackaged
  ? path.join(app.getPath('userData'), 'data')
  : path.join(__dirname, '..', 'data');

const iconIcoPath = path.join(publicDir, 'icon.ico');
const iconPngPath = path.join(publicDir, 'logo.png');
const appIconPath = fs.existsSync(iconIcoPath) ? iconIcoPath : iconPngPath;
const stateFilePath = path.join(app.getPath('userData'), 'window-state.json');

// ---------------------------------------------------------------------------
// Generic Line-Delimited JSON-RPC Sidecar Client (for C++17 & Python 3.14)
// ---------------------------------------------------------------------------
class JsonSidecarClient {
  constructor(name, executable, args, options = {}) {
    this.name = name;
    this.executable = executable;
    this.args = args;
    this.options = options;
    this.proc = null;
    this.rl = null;
    this.nextId = 1;
    this.pending = new Map();
    this.readyMeta = null;
    this.lastError = null;
    this._closed = false;
    this.onEvent = options.onEvent || (() => {});
  }

  start() {
    if (this._closed || isQuitting) return false;
    if (this.proc) return true;
    try {
      this.proc = spawn(this.executable, this.args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, ...(this.options.env || {}) }
      });

      this.proc.on('error', (err) => {
        this.lastError = err.message;
        try { console.warn(`[Sidecar:${this.name}] spawn error:`, err.message); } catch (_) {}
        this._rejectAll(err);
        this.proc = null;
      });

      if (this.proc.stdin) {
        this.proc.stdin.on('error', (err) => {
          this.lastError = err?.message || 'stdin write error';
        });
      }

      if (this.proc.stdout) {
        this.proc.stdout.on('error', () => {});
      }

      if (this.proc.stderr) {
        this.proc.stderr.on('error', () => {});
        this.proc.stderr.on('data', (chunk) => {
          const msg = chunk.toString('utf8').trim();
          if (msg) try { console.warn(`[Sidecar:${this.name} stderr]`, msg); } catch (_) {}
        });
      }

      this.proc.on('exit', (code) => {
        try { console.log(`[Sidecar:${this.name}] exited with code ${code}`); } catch (_) {}
        this._rejectAll(new Error(`${this.name} exited (${code})`));
        this.proc = null;
      });

      this.rl = readline.createInterface({ input: this.proc.stdout });
      this.rl.on('error', () => {});
      this.rl.on('line', (line) => {
        const clean = line.trim();
        if (!clean) return;
        let parsed = null;
        try {
          parsed = JSON.parse(clean);
        } catch (_) {
          return;
        }
        if (parsed.id && this.pending.has(String(parsed.id))) {
          const entry = this.pending.get(String(parsed.id));
          this.pending.delete(String(parsed.id));
          clearTimeout(entry.timer);
          if (parsed.ok) entry.resolve(parsed.result || {});
          else entry.reject(new Error(parsed.error || `${this.name} RPC failed`));
        } else if (parsed.event) {
          if (parsed.event === 'ready') this.readyMeta = parsed;
          this.onEvent(parsed);
        }
      });
      return true;
    } catch (err) {
      this.lastError = err.message;
      return false;
    }
  }

  _rejectAll(err) {
    for (const [, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  call(method, params = {}, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      if (
        !this.proc ||
        this.proc.killed ||
        !this.proc.stdin ||
        this.proc.stdin.destroyed ||
        this.proc.stdin.writableEnded ||
        !this.proc.stdin.writable
      ) {
        if (!this.start()) {
          return reject(new Error(`${this.name} unavailable: ${this.lastError || 'not started'}`));
        }
      }
      if (!this.proc?.stdin || this.proc.stdin.destroyed || this.proc.stdin.writableEnded || !this.proc.stdin.writable) {
        return reject(new Error(`${this.name} stdin not writable`));
      }
      const id = String(this.nextId++);
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`${this.name}.${method} timeout`));
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ id, method, ...params, params }) + '\n';
      try {
        this.proc.stdin.write(payload, 'utf8', (writeErr) => {
          if (writeErr && this.pending.has(id)) {
            const entry = this.pending.get(id);
            this.pending.delete(id);
            clearTimeout(entry.timer);
            entry.reject(writeErr);
          }
        });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  stop() {
    this._closed = true;
    const p = this.proc;
    this.proc = null;
    try { this.rl?.close(); } catch (_) {}
    this.rl = null;
    this._rejectAll(new Error(`${this.name} stopped`));
    if (!p) return;
    try {
      if (p.stdin && p.stdin.writable && !p.stdin.destroyed && !p.stdin.writableEnded) {
        p.stdin.end(JSON.stringify({ id: 'bye', method: 'quit', params: {} }) + '\n', 'utf8', () => {});
      }
    } catch (_) {}
    setTimeout(() => {
      try { if (!p.killed) p.kill(); } catch (_) {}
    }, 250);
  }
}

let cppNative = null;
let pyEngine = null;

function resolvePythonExe() {
  const candidates = [
    process.env.NC_PYTHON_EXE,
    'D:\\python\\python.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python314', 'python.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python313', 'python.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python312', 'python.exe'),
    'python'
  ].filter(Boolean);
  for (const p of candidates) {
    if (p === 'python' || fs.existsSync(p)) return p;
  }
  return 'python';
}

function startMultiLanguageSidecars() {
  // 1. Start C++17 Win32 Native Helper
  const cppExe = path.join(nativeDir, 'nc_win32.exe');
  if (fs.existsSync(cppExe)) {
    cppNative = new JsonSidecarClient('CppWin32', cppExe, [], {
      onEvent: (ev) => {
        if (ev.event === 'ready') {
          if (typeof ev.darkTaskbar === 'boolean') darkTaskbar = ev.darkTaskbar;
          updateTrayIconVisual();
        } else if (ev.event === 'hotkey' && ev.action === 'toggle_window') {
          toggleMainWindowFromHotkey();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('global-hotkey', ev);
          }
        } else if (ev.event === 'idle') {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('idle-changed', ev);
          }
        } else if (ev.event === 'dnd') {
          systemDndBusy = Boolean(ev.busy);
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('dnd-changed', ev);
          }
        } else if (ev.event === 'session') {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('os-session-change', ev);
          }
        } else if (ev.event === 'power') {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('os-power-change', ev);
          }
          if (ev.state === 'resume') {
            syncCppWindowChrome();
            autoUpdater?.checkForUpdates(true).catch(() => {});
          }
        } else if (ev.event === 'taskbar_theme') {
          darkTaskbar = Boolean(ev.darkTaskbar);
          updateTrayIconVisual();
        }
      }
    });
    cppNative.start();
  } else {
    console.warn('[Desktop] C++ helper not found at:', cppExe);
  }

  // 2. Start Python 3.14 Cache / Crypto / Media Engine
  const pyScript = path.join(sidecarDir, 'nc_engine.py');
  if (fs.existsSync(pyScript)) {
    const pyExe = resolvePythonExe();
    pyEngine = new JsonSidecarClient('PythonEngine', pyExe, ['-u', pyScript], {
      env: {
        NC_DATA_DIR: path.join(app.getPath('userData'), 'data'),
        PYTHONIOENCODING: 'utf-8'
      }
    });
    pyEngine.start();
  } else {
    console.warn('[Desktop] Python engine not found at:', pyScript);
  }
}

function getWindowHwndDecimal(win) {
  if (!win || win.isDestroyed()) return '0';
  try {
    const buf = win.getNativeWindowHandle();
    if (buf.length >= 8) return buf.readBigUInt64LE(0).toString();
    if (buf.length >= 4) return String(buf.readUInt32LE(0));
  } catch (_) {}
  return '0';
}

async function syncScreenProtectionAll() {
  if (!cppNative || process.platform !== 'win32') return { protected: false };
  const protectFlag = Boolean(screenProtectionEnabled || pinLocked);
  let mainRes = { protected: false };
  if (mainWindow && !mainWindow.isDestroyed()) {
    const hwndMain = Number(getWindowHwndDecimal(mainWindow));
    if (hwndMain) {
      mainRes = await cppNative.call('set_screen_protection', { hwnd: hwndMain, enabled: protectFlag }).catch(() => ({ protected: false }));
    }
  }
  if (toastWindow && !toastWindow.isDestroyed()) {
    const hwndToast = Number(getWindowHwndDecimal(toastWindow));
    if (hwndToast) {
      await cppNative.call('set_screen_protection', { hwnd: hwndToast, enabled: protectFlag }).catch(() => {});
    }
  }
  return mainRes;
}

function syncCppWindowChrome() {
  if (!cppNative || !mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32') return;
  const hwnd = getWindowHwndDecimal(mainWindow);
  if (!hwnd || hwnd === '0') return;
  const cfg = THEME_CONFIG[currentTheme] || THEME_CONFIG.dark;
  cppNative.call('apply_dwm', { hwnd: Number(hwnd), dark: cfg.isDark, borderColor: cfg.borderColor }).catch(() => {});
  if (screenProtectionEnabled || pinLocked) {
    syncScreenProtectionAll();
  }
}

function clampWindowsToDisplays() {
  const displays = screen.getAllDisplays();
  if (!displays || displays.length === 0) return;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMaximized()) {
    try {
      const b = mainWindow.getBounds();
      const onScreen = displays.some((d) => {
        const wa = d.workArea;
        return b.x + 80 > wa.x && b.x < wa.x + wa.width - 80 && b.y + 40 > wa.y && b.y < wa.y + wa.height - 40;
      });
      if (!onScreen) {
        const wa = screen.getPrimaryDisplay().workArea;
        const w = Math.min(b.width, wa.width);
        const h = Math.min(b.height, wa.height);
        mainWindow.setBounds({
          x: Math.round(wa.x + (wa.width - w) / 2),
          y: Math.round(wa.y + (wa.height - h) / 2),
          width: w,
          height: h
        });
      }
    } catch (_) {}
  }
  if (toastWindow && !toastWindow.isDestroyed() && toastWindow.isVisible()) {
    syncToastOverlay();
  }
}

function toggleMainWindowFromHotkey() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

function loadWindowState() {
  const defaultState = { width: 1320, height: 860, isMaximized: false, theme: 'dark' };
  try {
    if (fs.existsSync(stateFilePath)) {
      const data = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
      if (data.x !== undefined && data.y !== undefined) {
        const visible = screen.getAllDisplays().some((display) => {
          const { x, y, width, height } = display.bounds;
          return data.x >= x && data.x <= x + width && data.y >= y && data.y <= y + height;
        });
        if (!visible) {
          delete data.x;
          delete data.y;
        }
      }
      return { ...defaultState, ...data };
    }
  } catch (_) {}
  return defaultState;
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const isMax = mainWindow.isMaximized();
    const bounds = mainWindow.getNormalBounds ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    const state = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized: isMax,
      theme: currentTheme
    };
    fs.writeFileSync(stateFilePath, JSON.stringify(state, null, 2), 'utf8');
  } catch (_) {}
}

function startBackend() {
  try {
    const backendPath = path.join(serverDir, 'local-backend.js');
    if (fs.existsSync(backendPath)) {
      const { createLocalBackend } = require(backendPath);
      serverInstance = createLocalBackend({ publicDir, dataDir });
      serverInstance.listen(PORT, HOST, () => {
        console.log(`[NonsenseDesktop] Local server ready at http://${HOST}:${PORT}`);
      });
      serverInstance.on('error', (err) => {
        if (err.code !== 'EADDRINUSE') {
          console.error('[NonsenseDesktop] Backend error:', err);
        }
      });
    }
  } catch (err) {
    console.error('[NonsenseDesktop] Failed to start backend:', err);
  }
}

function setupPermissions() {
  const ses = session.defaultSession;
  try {
    ses.setSpellCheckerLanguages(['ru-RU', 'en-US']);
  } catch (_) {}

  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = ['media', 'notifications', 'display-capture', 'clipboard-read', 'clipboard-sanitized-write'];
    callback(allowed.includes(permission) || permission.startsWith('media:'));
  });
  ses.setPermissionCheckHandler(() => true);

  ses.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
      if (sources.length > 0) callback({ video: sources[0] });
      else callback({});
    }).catch(() => callback({}));
  });
}

function handleDeepLink(urlStr) {
  if (!urlStr || (!urlStr.startsWith('nonsense://') && !urlStr.startsWith('nonsensechat://'))) return;
  try {
    const clean = urlStr.replace(/^nonsensechat:\/\//i, '').replace(/^nonsense:\/\//i, '');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('deep-link', clean);
      const chatMatch = clean.match(/(?:chat|open)\/([a-zA-Z0-9_\-]+)/);
      if (chatMatch && chatMatch[1]) {
        mainWindow.webContents.send('open-chat', chatMatch[1]);
      }
    }
  } catch (e) {
    console.error('[NonsenseDesktop] Deep link error:', e);
  }
}

function createWindow() {
  const windowState = loadWindowState();
  currentTheme = THEME_CONFIG[windowState.theme] ? windowState.theme : 'dark';
  const themeCfg = THEME_CONFIG[currentTheme];

  let icon = null;
  if (fs.existsSync(appIconPath)) {
    icon = nativeImage.createFromPath(appIconPath);
  }

  mainWindow = new BrowserWindow({
    width: windowState.width || 1320,
    height: windowState.height || 860,
    x: windowState.x,
    y: windowState.y,
    minWidth: 880,
    minHeight: 580,
    title: 'NonsenseChat Desktop',
    icon: icon || undefined,
    backgroundColor: themeCfg.bgColor,
    autoHideMenuBar: true,
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: themeCfg.overlayColor,
      symbolColor: themeCfg.symbolColor,
      height: 30
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
      backgroundThrottling: false,
      spellcheck: true
    }
  });

  Menu.setApplicationMenu(null);
  if (windowState.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedLocal = `http://${HOST}:${PORT}`;
    const allowedDev = 'http://localhost:5173';
    if (!url.startsWith(allowedLocal) && !url.startsWith(`http://localhost:${PORT}`) && !url.startsWith(allowedDev)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  // Native Telegram Desktop right-click spellcheck & text menu for inputs/selection
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const menuTemplate = [];
    if (params.misspelledWord && params.dictionarySuggestions?.length) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 4)) {
        menuTemplate.push({
          label: suggestion,
          click: () => mainWindow.webContents.replaceMisspelling(suggestion)
        });
      }
      menuTemplate.push({ type: 'separator' });
    }
    if (params.isEditable) {
      menuTemplate.push(
        { label: 'Отменить', role: 'undo' },
        { label: 'Повторить', role: 'redo' },
        { type: 'separator' },
        { label: 'Вырезать', role: 'cut' },
        { label: 'Копировать', role: 'copy' },
        { label: 'Вставить', role: 'paste' },
        { label: 'Выделить всё', role: 'selectAll' }
      );
    } else if (params.selectionText?.trim()) {
      menuTemplate.push(
        { label: 'Копировать', role: 'copy' },
        {
          label: 'Искать в Google',
          click: () => shell.openExternal(`https://www.google.com/search?q=${encodeURIComponent(params.selectionText.trim())}`)
        }
      );
    }
    if (params.linkURL) {
      if (menuTemplate.length > 0) menuTemplate.push({ type: 'separator' });
      menuTemplate.push(
        { label: 'Открыть ссылку в браузере', click: () => shell.openExternal(params.linkURL) },
        { label: 'Копировать адрес ссылки', click: () => clipboard.writeText(params.linkURL) }
      );
    }
    if (params.hasImageContents && params.srcURL) {
      if (menuTemplate.length > 0) menuTemplate.push({ type: 'separator' });
      menuTemplate.push(
        { label: 'Копировать изображение', click: () => mainWindow.webContents.copyImageAt(params.x, params.y) }
      );
    }
    if (menuTemplate.length > 0) {
      Menu.buildFromTemplate(menuTemplate).popup({ window: mainWindow, x: params.x, y: params.y });
    }
  });

  // Load React Telegram Desktop UI (or dev Vite server if specified)
  const devUrl = process.env.NC_DEV_URL;
  const reactBuiltHtml = path.join(publicDir, 'react-app', 'index.html');
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else if (fs.existsSync(reactBuiltHtml)) {
    mainWindow.loadURL(`http://${HOST}:${PORT}/react-app/`);
  } else {
    mainWindow.loadURL(`http://${HOST}:${PORT}/`);
  }

  mainWindow.once('ready-to-show', () => {
    const startHidden = process.argv.includes('--hidden');
    if (!startHidden) {
      mainWindow.show();
      mainWindow.focus();
    }
    syncCppWindowChrome();
    const startLink = process.argv.find((arg) => arg.startsWith('nonsense://') || arg.startsWith('nonsensechat://'));
    if (startLink) handleDeepLink(startLink);
    if (pendingNotificationOpen) {
      const target = pendingNotificationOpen;
      pendingNotificationOpen = null;
      openTargetFromNotification(target.chatId, target.msgId);
    }
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    try {
      const logDir = app.getPath('userData');
      fs.appendFileSync(path.join(logDir, 'main-error.log'), `[${new Date().toISOString()}] render-process-gone: ${JSON.stringify(details)}\n`);
    } catch (_) {}
    if (details && details.reason !== 'clean-exit' && mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => {
        try { mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.reloadIgnoringCache(); } catch (_) {}
      }, 250);
    }
  });

  mainWindow.on('focus', () => {
    if (mainWindow) mainWindow.flashFrame(false);
  });
  mainWindow.on('resize', saveWindowState);
  mainWindow.on('move', saveWindowState);
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window-maximize-changed', true);
    saveWindowState();
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window-maximize-changed', false);
    saveWindowState();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      saveWindowState();
      mainWindow.hide();
      if (!firstMinimizeShown && tray && Notification.isSupported()) {
        firstMinimizeShown = true;
        try {
          new Notification({
            title: 'NonsenseChat свёрнут в трей',
            body: 'Мессенджер работает в фоне. Горячая клавиша: Ctrl+Alt+N.',
            icon: fs.existsSync(iconPngPath) ? iconPngPath : undefined,
            silent: true
          }).show();
        } catch (_) {}
      }
      return false;
    }
    saveWindowState();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (toastTimerInterval) {
      clearInterval(toastTimerInterval);
      toastTimerInterval = null;
    }
    if (toastWindow && !toastWindow.isDestroyed()) {
      try { toastWindow.destroy(); } catch (_) {}
      toastWindow = null;
    }
  });

  // Telegram Desktop Keyboard Shortcuts
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();

    if (input.key === 'F11') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F12' || (input.control && input.shift && key === 'i')) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    } else if (input.key === 'F5' || (input.control && key === 'r')) {
      mainWindow.webContents.reload();
      event.preventDefault();
    } else if (input.control && (input.key === '=' || input.key === '+')) {
      mainWindow.webContents.setZoomFactor(Math.min(mainWindow.webContents.getZoomFactor() + 0.1, 2.0));
      event.preventDefault();
    } else if (input.control && input.key === '-') {
      mainWindow.webContents.setZoomFactor(Math.max(mainWindow.webContents.getZoomFactor() - 0.1, 0.7));
      event.preventDefault();
    } else if (input.control && key === '0') {
      mainWindow.webContents.setZoomFactor(1.0);
      event.preventDefault();
    } else if (input.control && key === 'k') {
      mainWindow.webContents.send('desktop-shortcut', { action: 'global-search' });
      event.preventDefault();
    } else if (input.control && key === 'w') {
      mainWindow.hide();
      event.preventDefault();
    } else if (input.control && key === 'q') {
      isQuitting = true;
      app.quit();
      event.preventDefault();
    }
  });
}

function buildTrayIconImage(darkBg, unreadCount) {
  const fill = darkBg ? '#5eb5f7' : '#2481cc';
  const badge =
    unreadCount > 0
      ? `<circle cx="24" cy="24" r="7.5" fill="#ef4444" stroke="${darkBg ? '#111827' : '#ffffff'}" stroke-width="2"/>` +
        (unreadCount <= 99
          ? `<text x="24" y="27.2" font-size="${unreadCount > 9 ? 8.2 : 9.8}" font-family="Segoe UI, sans-serif" font-weight="800" fill="#ffffff" text-anchor="middle">${unreadCount}</text>`
          : '')
      : '';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">` +
    `<circle cx="16" cy="16" r="14" fill="${fill}"/>` +
    `<path d="M9.5 16.2l11.8-4.7c.6-.2 1.1.3.9.9l-2 9.4c-.1.6-.8.9-1.3.5l-3.4-2.5-1.7 1.6c-.2.2-.5.1-.5-.2v-2.7l6.2-5.4-7.6 4.7-2.4-.8c-.6-.2-.6-.6 0-.8z" fill="#ffffff"/>` +
    `${badge}</svg>`;
  try {
    const img = nativeImage.createFromBuffer(Buffer.from(svg));
    if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
  } catch (_) {}
  if (fs.existsSync(iconPngPath)) return nativeImage.createFromPath(iconPngPath).resize({ width: 16, height: 16 });
  if (fs.existsSync(iconIcoPath)) return nativeImage.createFromPath(iconIcoPath).resize({ width: 16, height: 16 });
  return null;
}

function updateTrayIconVisual() {
  if (!tray) return;
  const bucket = currentUnreadCount > 99 ? '99+' : String(currentUnreadCount);
  const key = `${darkTaskbar ? '1' : '0'}:${bucket}`;
  if (key === lastTrayKey) return;
  lastTrayKey = key;
  const nextIcon = buildTrayIconImage(darkTaskbar, currentUnreadCount);
  if (nextIcon) tray.setImage(nextIcon);
}

function createTray() {
  const icon = buildTrayIconImage(darkTaskbar, currentUnreadCount);
  if (!icon) return;

  tray = new Tray(icon);
  tray.setToolTip('NonsenseChat Desktop');

  const updateTrayMenu = () => {
    const isAutoStart = app.getLoginItemSettings().openAtLogin;
    const updState = autoUpdater ? autoUpdater.getPublicState() : null;
    const updateMenuItem =
      updState && updState.status === 'downloaded'
        ? {
            label: `Обновить до v${updState.availableVersion} (Перезапуск)`,
            click: () => {
              try { autoUpdater?.installAndRestart(); } catch (_) {}
            }
          }
        : {
            label: 'Проверить обновления...',
            click: () => {
              if (mainWindow && !mainWindow.isDestroyed()) {
                if (mainWindow.isMinimized()) mainWindow.restore();
                mainWindow.show();
                mainWindow.focus();
              }
              autoUpdater?.checkForUpdates(false).catch(() => {});
            }
          };

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Открыть NonsenseChat (Ctrl+Alt+N)',
        click: () => {
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
        }
      },
      { label: 'Свернуть в трей', click: () => mainWindow?.hide() },
      { type: 'separator' },
      updateMenuItem,
      { type: 'separator' },
      {
        label: 'Без звука уведомлений',
        type: 'checkbox',
        checked: notificationMuted,
        click: (item) => { notificationMuted = item.checked; }
      },
      {
        label: 'Умный «Не беспокоить» в играх',
        type: 'checkbox',
        checked: autoDndOnFullscreen,
        click: (item) => { autoDndOnFullscreen = item.checked; }
      },
      {
        label: 'Запускать при старте Windows',
        type: 'checkbox',
        checked: isAutoStart,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] });
        }
      },
      {
        label: 'Очистить кэш и перезагрузить',
        click: () => {
          session.defaultSession.clearCache().then(() => mainWindow?.reload());
        }
      },
      { label: 'Перезагрузить интерфейс', click: () => mainWindow?.reload() },
      { type: 'separator' },
      {
        label: 'Выйти из NonsenseChat',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ]);
    tray.setContextMenu(contextMenu);
  };

  refreshTrayMenu = updateTrayMenu;
  updateTrayMenu();
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible() && !mainWindow.isMinimized()) mainWindow.focus();
    else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  tray.on('double-click', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

// ---------------------------------------------------------------------------
// IPC Handlers: Window, Notifications, C++ Win32, Python Cache/Crypto/Pillow
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Custom Screen-Overlay Telegram Notifications
// ---------------------------------------------------------------------------

function getToastThemePalette() {
  return TOAST_THEMES[currentTheme] || TOAST_THEMES.dark;
}

function ensureToastWindow() {
  if (toastWindow && !toastWindow.isDestroyed()) return toastWindow;
  toastWindow = new BrowserWindow({
    width: 356,
    height: 110,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    show: false,
    focusable: false,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'toast-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
      backgroundThrottling: false
    }
  });
  toastWindow.setAlwaysOnTop(true, 'screen-saver');
  toastWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  toastWindow.loadFile(path.join(publicDir, 'tg-toast.html'));
  toastWindow.webContents.on('did-finish-load', () => {
    syncToastOverlay();
    if (screenProtectionEnabled || pinLocked) syncScreenProtectionAll();
  });
  toastWindow.on('closed', () => {
    toastWindow = null;
  });
  if (screenProtectionEnabled || pinLocked) syncScreenProtectionAll();
  return toastWindow;
}

function syncToastOverlay() {
  if (!toastWindow || toastWindow.isDestroyed()) return;
  if (activeToasts.length === 0) {
    toastReplyActive = false;
    toastHovered = false;
    try { toastWindow.setFocusable(false); } catch (_) {}
    if (toastWindow.isVisible()) toastWindow.hide();
    if (toastTimerInterval) {
      clearInterval(toastTimerInterval);
      toastTimerInterval = null;
    }
    return;
  }

  const width = 356;
  const height = Math.max(
    90,
    activeToasts.length * 80 +
      Math.max(0, activeToasts.length - 1) * 8 +
      (activeToasts.length > 1 ? 30 : 0) +
      (toastReplyActive ? 50 : 0) +
      14
  );

  try {
    const wa = screen.getPrimaryDisplay().workArea;
    const x = wa.x + wa.width - width - 12;
    const y =
      toastConfig.position === 'top-right'
        ? wa.y + 12
        : wa.y + wa.height - height - 12;
    toastWindow.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
    toastWindow.setAlwaysOnTop(true, 'screen-saver');
    if (!toastWindow.isVisible()) {
      toastWindow.showInactive();
    }
  } catch (_) {}

  try {
    toastWindow.webContents.send('toast-state', {
      toasts: activeToasts.map((t) => ({
        id: t.id,
        title: t.title,
        body: t.body,
        chatId: t.chatId || '',
        avatar: t.avatar || ''
      })),
      theme: getToastThemePalette()
    });
  } catch (_) {}
}

function startToastTicker() {
  if (toastTimerInterval) return;
  let lastTick = Date.now();
  toastTimerInterval = setInterval(() => {
    const now = Date.now();
    const dt = now - lastTick;
    lastTick = now;
    if (toastHovered || toastReplyActive) return;
    let changed = false;
    const next = [];
    for (const item of activeToasts) {
      item.remainingMs -= dt;
      if (item.remainingMs > 0) next.push(item);
      else changed = true;
    }
    if (changed) {
      activeToasts = next;
      syncToastOverlay();
    }
  }, 250);
}

function pushCustomToast({ title, body, chatId, msgId, avatar }) {
  ensureToastWindow();
  const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const entry = {
    id,
    title: String(title || 'NonsenseChat'),
    body: String(body || 'Новое сообщение'),
    chatId: chatId ? String(chatId) : '',
    msgId: msgId ? String(msgId) : '',
    avatar: avatar ? String(avatar) : '',
    remainingMs: 5500
  };
  if (toastConfig.position === 'top-right') {
    activeToasts = [entry, ...activeToasts].slice(0, 3);
  } else {
    activeToasts = [...activeToasts, entry].slice(-3);
  }
  startToastTicker();
  syncToastOverlay();
}

ipcMain.on('theme-changed', (_event, themeName) => {
  if (!THEME_CONFIG[themeName]) return;
  currentTheme = themeName;
  const cfg = THEME_CONFIG[themeName];
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setTitleBarOverlay({
        color: cfg.overlayColor,
        symbolColor: cfg.symbolColor,
        height: 30
      });
      mainWindow.setBackgroundColor(cfg.bgColor);
      syncCppWindowChrome();
    } catch (_) {}
  }
  syncToastOverlay();
  saveWindowState();
});

ipcMain.handle('get-current-theme', () => currentTheme);

ipcMain.handle('get-desktop-sources', async (_event, types) => {
  try {
    const sources = await desktopCapturer.getSources({
      types: types || ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 }
    });
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      thumbnail: s.thumbnail ? s.thumbnail.toDataURL() : null
    }));
  } catch (e) {
    return [];
  }
});

ipcMain.on('set-toast-config', (_event, cfg) => {
  if (!cfg || typeof cfg !== 'object') return;
  if (typeof cfg.customOverlay === 'boolean') toastConfig.customOverlay = cfg.customOverlay;
  if (cfg.position === 'top-right' || cfg.position === 'bottom-right') toastConfig.position = cfg.position;
  syncToastOverlay();
});

function openTargetFromNotification(chatId, msgId) {
  const cleanChatId = chatId ? String(chatId) : '';
  const cleanMsgId = msgId ? String(msgId) : '';
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (cleanChatId) pendingNotificationOpen = { chatId: cleanChatId, msgId: cleanMsgId };
    if (typeof createWindow === 'function') createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  try { mainWindow.moveTop(); } catch (_) {}
  mainWindow.focus();
  mainWindow.flashFrame(false);
  if (!cleanChatId) return;
  if (mainWindow.webContents.isLoadingMainFrame()) {
    pendingNotificationOpen = { chatId: cleanChatId, msgId: cleanMsgId };
  } else {
    mainWindow.webContents.send('open-chat', { chatId: cleanChatId, msgId: cleanMsgId });
  }
}

ipcMain.on('toast-click', (_event, data) => {
  const id = data && data.id;
  const chatId = data && data.chatId;
  const msgId = data && data.msgId;
  if (id) activeToasts = activeToasts.filter((t) => t.id !== id);
  toastReplyActive = false;
  syncToastOverlay();
  openTargetFromNotification(chatId, msgId);
});

ipcMain.on('toast-dismiss', (_event, id) => {
  activeToasts = activeToasts.filter((t) => t.id !== id);
  if (activeToasts.length === 0) toastReplyActive = false;
  syncToastOverlay();
});

ipcMain.on('toast-dismiss-all', () => {
  activeToasts = [];
  toastReplyActive = false;
  syncToastOverlay();
});

ipcMain.on('toast-quick-reply', (_event, data) => {
  const id = data && data.id;
  const chatId = data && data.chatId;
  const text = data && typeof data.text === 'string' ? data.text.trim() : '';
  if (id) activeToasts = activeToasts.filter((t) => t.id !== id);
  toastReplyActive = false;
  if (toastWindow && !toastWindow.isDestroyed()) {
    try { toastWindow.setFocusable(false); } catch (_) {}
  }
  syncToastOverlay();
  if (chatId && text && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('quick-reply-from-toast', { chatId, text });
  }
});

ipcMain.on('toast-reply-focus', (_event, active) => {
  toastReplyActive = Boolean(active);
  if (toastWindow && !toastWindow.isDestroyed()) {
    try {
      if (toastReplyActive) {
        toastWindow.setFocusable(true);
        toastWindow.focus();
      } else {
        toastWindow.setFocusable(false);
      }
    } catch (_) {}
  }
  syncToastOverlay();
});

ipcMain.on('toast-hover', (_event, hovered) => {
  toastHovered = Boolean(hovered);
});

ipcMain.on('show-notification', (_event, data) => {
  const isTest = typeof data === 'object' && Boolean(data.isTest);
  if (!isTest && notificationMuted) return;
  if (!isTest && autoDndOnFullscreen && systemDndBusy) return;

  const title = pinLocked && !isTest ? 'NonsenseChat' : typeof data === 'string' ? data : (data.title || 'NonsenseChat');
  const body = pinLocked && !isTest ? 'Новое сообщение (скрыто)' : typeof data === 'object' ? (data.body || '') : '';
  const chatId = pinLocked && !isTest ? null : typeof data === 'object' ? data.chatId : null;
  const msgId = pinLocked && !isTest ? null : typeof data === 'object' ? (data.msgId || '') : '';
  const avatar = pinLocked && !isTest ? '' : typeof data === 'object' ? (data.avatar || '') : '';
  const silent = typeof data === 'object' ? Boolean(data.silent) : false;
  const icon = fs.existsSync(iconPngPath) ? iconPngPath : undefined;

  if (toastConfig.customOverlay) {
    try {
      pushCustomToast({ title, body, chatId, msgId, avatar });
      if (!isTest && mainWindow && (!mainWindow.isFocused() || mainWindow.isMinimized())) {
        mainWindow.flashFrame(true);
      }
    } catch (_) {}
    return;
  }

  if (!Notification.isSupported()) return;
  try {
    const notification = new Notification({ title, body, icon, silent });
    notification.on('click', () => {
      openTargetFromNotification(chatId, msgId);
    });
    notification.show();
    if (!isTest && mainWindow && (!mainWindow.isFocused() || mainWindow.isMinimized())) {
      mainWindow.flashFrame(true);
    }
  } catch (_) {}
});

ipcMain.handle('is-window-focused', () => {
  return mainWindow ? (mainWindow.isFocused() && !mainWindow.isMinimized() && mainWindow.isVisible()) : false;
});

ipcMain.on('flash-window', (_event, flag) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.flashFrame(Boolean(flag));
    const hwnd = Number(getWindowHwndDecimal(mainWindow));
    if (hwnd && cppNative) cppNative.call('flash_window', { hwnd, flash: Boolean(flag), count: 3 }).catch(() => {});
  }
});

ipcMain.on('set-unread-count', (_event, count) => {
  const n = Number(count) || 0;
  currentUnreadCount = n;
  updateTrayIconVisual();
  if (tray) {
    tray.setToolTip(n > 0 ? `NonsenseChat (${n} непрочитанных)` : 'NonsenseChat Desktop');
  }
  if (mainWindow && process.platform === 'win32') {
    if (n > 0) {
      try {
        const text = n > 99 ? '99+' : String(n);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#ef4444" stroke="#ffffff" stroke-width="2"/><text x="16" y="21" font-size="${text.length > 2 ? 11 : 14}" font-family="Segoe UI, sans-serif" font-weight="bold" fill="#ffffff" text-anchor="middle">${text}</text></svg>`;
        mainWindow.setOverlayIcon(nativeImage.createFromBuffer(Buffer.from(svg)), `${n} непрочитанных`);
      } catch (_) {
        mainWindow.setOverlayIcon(null, '');
      }
    } else {
      mainWindow.setOverlayIcon(null, '');
    }
  }
});

ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window-close', () => mainWindow?.close());
ipcMain.on('window-hide', () => mainWindow?.hide());
ipcMain.handle('window-is-maximized', () => (mainWindow ? mainWindow.isMaximized() : false));

ipcMain.handle('get-autostart', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('set-autostart', (_e, enabled) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled), args: ['--hidden'] });
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('set-auto-dnd', (_e, enabled) => {
  autoDndOnFullscreen = Boolean(enabled);
  return autoDndOnFullscreen;
});

ipcMain.handle('updater-get-state', () => {
  return autoUpdater ? autoUpdater.getPublicState() : null;
});

ipcMain.handle('updater-check', async (_e, silent) => {
  if (!autoUpdater) return null;
  return await autoUpdater.checkForUpdates(Boolean(silent));
});

ipcMain.handle('updater-download', async () => {
  if (!autoUpdater) return null;
  return await autoUpdater.downloadUpdate();
});

ipcMain.handle('updater-install', () => {
  if (!autoUpdater) return { restarting: false };
  return autoUpdater.installAndRestart();
});

ipcMain.handle('updater-set-auto', (_e, enabled) => {
  if (!autoUpdater) return null;
  return autoUpdater.setAutoDownload(Boolean(enabled));
});

// C++17 Win32 Calls
ipcMain.handle('native-status', async () => {
  const cpp = cppNative ? await cppNative.call('status').catch((e) => ({ error: e.message })) : { error: 'not running' };
  const py = pyEngine ? await pyEngine.call('status').catch((e) => ({ error: e.message })) : { error: 'not running' };
  let gpu = null;
  try { gpu = app.getGPUFeatureStatus(); } catch (_) {}
  return {
    nodeVersion: process.version,
    electronVersion: process.versions.electron,
    chromiumVersion: process.versions.chrome,
    gpu,
    cpp,
    python: py,
    screenProtectionEnabled,
    systemDndBusy,
    autoDndOnFullscreen
  };
});

ipcMain.handle('set-screen-protection', async (_e, enabled) => {
  screenProtectionEnabled = Boolean(enabled);
  return await syncScreenProtectionAll();
});

ipcMain.on('set-pin-locked', (_e, locked) => {
  pinLocked = Boolean(locked);
  syncScreenProtectionAll();
});

ipcMain.handle('set-hotkey', async (_e, opts) => {
  if (!cppNative) return { registered: false, error: 'C++ helper unavailable' };
  return await cppNative.call('set_hotkey', opts || {}).catch((err) => ({ registered: false, error: err.message }));
});

ipcMain.handle('set-afk-threshold', async (_e, seconds) => {
  if (!cppNative) return { afkThresholdSec: seconds };
  return await cppNative.call('set_afk_threshold', { seconds: Number(seconds) || 300 }).catch(() => ({}));
});

// Python 3.14 Engine Calls (SQLite FTS5, Pillow, AES-256-GCM Export)
ipcMain.handle('py-cache-chats', async (_e, chats) => {
  if (!pyEngine) return { synced: 0 };
  return await pyEngine.call('cache_chats', { chats }).catch(() => ({ synced: 0 }));
});

ipcMain.handle('py-cache-messages', async (_e, payload) => {
  if (!pyEngine) return { synced: 0 };
  return await pyEngine.call('cache_messages', payload).catch(() => ({ synced: 0 }));
});

ipcMain.handle('py-search-messages', async (_e, payload) => {
  if (!pyEngine) return { hits: [] };
  return await pyEngine.call('search_messages', payload).catch(() => ({ hits: [] }));
});

ipcMain.handle('py-get-cached-messages', async (_e, payload) => {
  if (!pyEngine) return { messages: [] };
  return await pyEngine.call('get_cached_messages', payload).catch(() => ({ messages: [] }));
});

ipcMain.handle('py-clear-cache', async () => {
  if (!pyEngine) return { cleared: false };
  return await pyEngine.call('clear_cache', {}).catch(() => ({ cleared: false }));
});

ipcMain.handle('py-cache-prune', async (_e, opts) => {
  if (!pyEngine) return { deletedMessages: 0, evictedMediaFiles: 0 };
  return await pyEngine.call('cache_prune', opts || {}).catch(() => ({ deletedMessages: 0, evictedMediaFiles: 0 }));
});

ipcMain.handle('py-optimize-image', async (_e, payload) => {
  if (!pyEngine) throw new Error('Python Pillow unavailable');
  return await pyEngine.call('optimize_image', payload, 20000);
});

ipcMain.handle('capture-screenshot', async (_e, hideFirst) => {
  const wasVisible = mainWindow ? mainWindow.isVisible() : false;
  if (hideFirst && mainWindow && wasVisible) {
    mainWindow.hide();
    await new Promise((r) => setTimeout(r, 240));
  }
  try {
    if (pyEngine) {
      return await pyEngine.call('capture_screenshot', {}, 15000);
    }
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1600, height: 900 } });
    if (sources[0]?.thumbnail) {
      return {
        dataUrl: sources[0].thumbnail.toDataURL(),
        fileName: `screenshot_${Date.now()}.png`
      };
    }
    throw new Error('Не удалось сделать скриншот');
  } finally {
    if (hideFirst && mainWindow && wasVisible) {
      mainWindow.show();
      mainWindow.focus();
    }
  }
});

ipcMain.handle('export-chat', async (_e, { chatName, messages, format, password }) => {
  const ext = format === 'json' ? 'json' : format === 'ncvault' ? 'ncvault' : 'html';
  const safeName = String(chatName || 'chat').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 48);
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Экспорт истории чата — NonsenseChat',
    defaultPath: path.join(app.getPath('downloads'), `${safeName}.${ext}`),
    filters: [
      ext === 'ncvault'
        ? { name: 'NonsenseChat Encrypted Vault (AES-256-GCM)', extensions: ['ncvault'] }
        : ext === 'json'
        ? { name: 'JSON Archive', extensions: ['json'] }
        : { name: 'Telegram-Style HTML Archive', extensions: ['html'] }
    ]
  });
  if (res.canceled || !res.filePath) return { canceled: true };

  if (pyEngine) {
    const out = await pyEngine.call('export_chat', {
      outPath: res.filePath,
      chatName,
      messages,
      format: ext,
      password: password || ''
    }, 30000);
    shell.showItemInFolder(res.filePath);
    return out;
  }

  fs.writeFileSync(res.filePath, JSON.stringify({ chatName, messages }, null, 2), 'utf8');
  shell.showItemInFolder(res.filePath);
  return { outPath: res.filePath, count: (messages || []).length, format: 'json' };
});

ipcMain.handle('import-encrypted-chat', async (_e, password) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Открыть зашифрованный архив (.ncvault)',
    filters: [{ name: 'NonsenseChat Vault', extensions: ['ncvault'] }],
    properties: ['openFile']
  });
  if (res.canceled || !res.filePaths?.[0]) return { canceled: true };
  if (!pyEngine) throw new Error('Python AES-256-GCM engine unavailable');
  return await pyEngine.call('import_encrypted_chat', { inPath: res.filePaths[0], password }, 20000);
});

// Native Save File Dialog & Clipboard Helpers
ipcMain.handle('save-file-dialog', async (_e, { dataUrl, url, fileName }) => {
  const cleanName = String(fileName || 'download.bin').replace(/[\\/:*?"<>|]+/g, '_');
  const dlg = await dialog.showSaveDialog(mainWindow, {
    title: 'Сохранить файл',
    defaultPath: path.join(app.getPath('downloads'), cleanName)
  });
  if (dlg.canceled || !dlg.filePath) return { canceled: true };

  if (dataUrl && dataUrl.startsWith('data:')) {
    const commaIdx = dataUrl.indexOf(',');
    const buf = Buffer.from(dataUrl.slice(commaIdx + 1), 'base64');
    fs.writeFileSync(dlg.filePath, buf);
    shell.showItemInFolder(dlg.filePath);
    return { saved: true, path: dlg.filePath };
  }

  if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
    await new Promise((resolve, reject) => {
      const client = url.startsWith('https://') ? https : http;
      client.get(url, (resp) => {
        if (resp.statusCode && resp.statusCode >= 400) return reject(new Error(`HTTP ${resp.statusCode}`));
        const ws = fs.createWriteStream(dlg.filePath);
        resp.pipe(ws);
        ws.on('finish', () => { ws.close(); resolve(); });
        ws.on('error', reject);
      }).on('error', reject);
    });
    shell.showItemInFolder(dlg.filePath);
    return { saved: true, path: dlg.filePath };
  }
  throw new Error('No downloadable content');
});

ipcMain.handle('copy-image-data-url', (_e, dataUrl) => {
  try {
    const img = nativeImage.createFromDataURL(dataUrl);
    if (!img.isEmpty()) {
      clipboard.writeImage(img);
      return true;
    }
  } catch (_) {}
  return false;
});

ipcMain.on('copy-text', (_e, text) => {
  if (typeof text === 'string') clipboard.writeText(text);
});

ipcMain.on('open-external', (_e, url) => {
  if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
    shell.openExternal(url);
  }
});

app.on('second-instance', (_event, argv) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    const link = argv.find((a) => a.startsWith('nonsense://') || a.startsWith('nonsensechat://'));
    if (link) handleDeepLink(link);
  }
});

app.whenReady().then(() => {
  setupPermissions();
  startBackend();
  startMultiLanguageSidecars();

  autoUpdater = new DesktopAutoUpdater({
    app,
    onStateChange: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-state', state);
      }
      refreshTrayMenu?.();
    },
    onNotify: ({ title, body }) => {
      if (toastConfig.customOverlay) {
        try { pushCustomToast({ title, body, chatId: '', avatar: '' }); } catch (_) {}
      } else if (Notification.isSupported()) {
        try { new Notification({ title, body, icon: fs.existsSync(iconPngPath) ? iconPngPath : undefined }).show(); } catch (_) {}
      }
    },
    onBeforeQuitForInstall: () => {
      isQuitting = true;
    }
  });

  setTimeout(() => {
    createWindow();
    createTray();
    setTimeout(() => ensureToastWindow(), 600);
    setTimeout(() => pyEngine?.call('cache_prune', {}).catch(() => {}), 15000);
    autoUpdater.startBackgroundLoop();
  }, 250);

  screen.on('display-removed', clampWindowsToDisplays);
  screen.on('display-metrics-changed', clampWindowsToDisplays);

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  saveWindowState();
  autoUpdater?.stop();
  if (toastTimerInterval) {
    clearInterval(toastTimerInterval);
    toastTimerInterval = null;
  }
  if (toastWindow && !toastWindow.isDestroyed()) {
    try { toastWindow.destroy(); } catch (_) {}
    toastWindow = null;
  }
  cppNative?.stop();
  pyEngine?.stop();
  if (serverInstance) {
    try { serverInstance.close(); } catch (_) {}
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
