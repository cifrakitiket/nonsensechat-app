const { contextBridge, ipcRenderer } = require('electron');

const desktopBridge = {
  isDesktop: true,
  platform: process.platform,

  // Theme sync (Electron titleBarOverlay + C++ DWM Windows chrome)
  setTheme: (themeName) => ipcRenderer.send('theme-changed', themeName),
  getTheme: () => ipcRenderer.invoke('get-current-theme'),

  // Notifications & Taskbar Badge
  notify: (data) => ipcRenderer.send('show-notification', data),
  setToastConfig: (cfg) => ipcRenderer.send('set-toast-config', cfg),
  onQuickReply: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('quick-reply-from-toast', fn);
    return () => ipcRenderer.removeListener('quick-reply-from-toast', fn);
  },
  setUnread: (count) => ipcRenderer.send('set-unread-count', Number(count) || 0),
  flashFrame: (flag) => ipcRenderer.send('flash-window', Boolean(flag)),
  isFocused: () => ipcRenderer.invoke('is-window-focused'),

  // Window Controls
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
  hideToTray: () => ipcRenderer.send('window-hide'),
  isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  getAutoStart: () => ipcRenderer.invoke('get-autostart'),
  setAutoStart: (enabled) => ipcRenderer.invoke('set-autostart', enabled),
  setAutoDnd: (enabled) => ipcRenderer.invoke('set-auto-dnd', enabled),

  onMaximizeChange: (cb) => {
    const fn = (_e, val) => cb(val);
    ipcRenderer.on('window-maximize-changed', fn);
    return () => ipcRenderer.removeListener('window-maximize-changed', fn);
  },

  // Deep Links & Notifications
  onOpenChat: (cb) => {
    const fn = (_e, chatId) => cb(chatId);
    ipcRenderer.on('open-chat', fn);
    return () => ipcRenderer.removeListener('open-chat', fn);
  },
  onDeepLink: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('deep-link', fn);
    return () => ipcRenderer.removeListener('deep-link', fn);
  },
  onShortcut: (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on('desktop-shortcut', fn);
    return () => ipcRenderer.removeListener('desktop-shortcut', fn);
  },

  // C++17 Native Win32 APIs
  getNativeStatus: () => ipcRenderer.invoke('native-status'),
  setScreenProtection: (enabled) => ipcRenderer.invoke('set-screen-protection', enabled),
  setPinLocked: (locked) => ipcRenderer.send('set-pin-locked', Boolean(locked)),
  setHotkey: (opts) => ipcRenderer.invoke('set-hotkey', opts),
  setAfkThreshold: (seconds) => ipcRenderer.invoke('set-afk-threshold', seconds),
  onGlobalHotkey: (cb) => {
    const fn = (_e, ev) => cb(ev);
    ipcRenderer.on('global-hotkey', fn);
    return () => ipcRenderer.removeListener('global-hotkey', fn);
  },
  onIdleChange: (cb) => {
    const fn = (_e, ev) => cb(ev);
    ipcRenderer.on('idle-changed', fn);
    return () => ipcRenderer.removeListener('idle-changed', fn);
  },
  onDndChange: (cb) => {
    const fn = (_e, ev) => cb(ev);
    ipcRenderer.on('dnd-changed', fn);
    return () => ipcRenderer.removeListener('dnd-changed', fn);
  },
  onSessionChange: (cb) => {
    const fn = (_e, ev) => cb(ev);
    ipcRenderer.on('os-session-change', fn);
    return () => ipcRenderer.removeListener('os-session-change', fn);
  },
  onPowerChange: (cb) => {
    const fn = (_e, ev) => cb(ev);
    ipcRenderer.on('os-power-change', fn);
    return () => ipcRenderer.removeListener('os-power-change', fn);
  },

  // Python 3.14 Engine (SQLite FTS5, Pillow Media, AES-256-GCM Export/Import)
  cacheChats: (chats) => ipcRenderer.invoke('py-cache-chats', chats),
  cacheMessages: (chatId, messages) => ipcRenderer.invoke('py-cache-messages', { chatId, messages }),
  searchCachedMessages: (query, chatId = '', limit = 40) =>
    ipcRenderer.invoke('py-search-messages', { query, chatId, limit }),
  getCachedMessages: (chatId, limit = 100) =>
    ipcRenderer.invoke('py-get-cached-messages', { chatId, limit }),
  clearLocalCache: () => ipcRenderer.invoke('py-clear-cache'),
  pruneCache: (opts = {}) => ipcRenderer.invoke('py-cache-prune', opts),
  optimizeImage: (source, kind = 'photo') => ipcRenderer.invoke('py-optimize-image', { source, kind }),
  captureScreenshot: (hideFirst = true) => ipcRenderer.invoke('capture-screenshot', hideFirst),
  exportChat: (opts) => ipcRenderer.invoke('export-chat', opts),
  importEncryptedChat: (password) => ipcRenderer.invoke('import-encrypted-chat', password),

  // Auto-Updater (Telegram Desktop Style)
  getUpdateState: () => ipcRenderer.invoke('updater-get-state'),
  checkForUpdates: (silent = false) => ipcRenderer.invoke('updater-check', Boolean(silent)),
  downloadUpdate: () => ipcRenderer.invoke('updater-download'),
  installUpdate: () => ipcRenderer.invoke('updater-install'),
  setAutoUpdate: (enabled) => ipcRenderer.invoke('updater-set-auto', Boolean(enabled)),
  onUpdateState: (cb) => {
    const fn = (_e, state) => cb(state);
    ipcRenderer.on('update-state', fn);
    return () => ipcRenderer.removeListener('update-state', fn);
  },

  // Screen Share, Clipboard, File Save, External Links
  getScreenSources: (types = ['screen', 'window']) => ipcRenderer.invoke('get-desktop-sources', types),
  saveFileDialog: (opts) => ipcRenderer.invoke('save-file-dialog', opts),
  copyImageDataUrl: (dataUrl) => ipcRenderer.invoke('copy-image-data-url', dataUrl),
  copyText: (text) => ipcRenderer.send('copy-text', text),
  openExternal: (url) => ipcRenderer.send('open-external', url)
};

contextBridge.exposeInMainWorld('Desktop', desktopBridge);
contextBridge.exposeInMainWorld('NonsenseDesktop', desktopBridge);
contextBridge.exposeInMainWorld('electronAPI', desktopBridge);
