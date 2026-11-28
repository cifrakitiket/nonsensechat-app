const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ToastBridge', {
  onUpdate: (cb) => {
    const fn = (_e, data) => cb(data);
    ipcRenderer.on('toast-state', fn);
    return () => ipcRenderer.removeListener('toast-state', fn);
  },
  clickToast: (id, chatId, msgId) => ipcRenderer.send('toast-click', { id, chatId, msgId }),
  dismissToast: (id) => ipcRenderer.send('toast-dismiss', id),
  dismissAll: () => ipcRenderer.send('toast-dismiss-all'),
  sendQuickReply: (id, chatId, text) => ipcRenderer.send('toast-quick-reply', { id, chatId, text }),
  setReplyMode: (active) => ipcRenderer.send('toast-reply-focus', Boolean(active)),
  setHovered: (hovered) => ipcRenderer.send('toast-hover', Boolean(hovered)),
});
