import { CachedSearchHit, DesktopScreenSource, DesktopUpdateState, NativeDesktopStatus, OptimizeImageResult } from '@/types';

function getApi(): any {
  return (window as any).Desktop || (window as any).NonsenseDesktop || null;
}

export const desktopBridge = {
  isDesktop(): boolean {
    return !!getApi()?.isDesktop;
  },
  setTheme(theme: string) {
    getApi()?.setTheme?.(theme);
  },
  notify(title: string, body: string, chatId?: string, silent = false, avatar = '', isTest = false, msgId = '') {
    const api = getApi();
    if (api?.notify) {
      api.notify({ title, body, chatId, msgId, silent, avatar, isTest });
    } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && !silent) {
      new Notification(title, { body });
    }
  },
  setToastConfig(cfg: { customOverlay?: boolean; position?: 'bottom-right' | 'top-right' }) {
    getApi()?.setToastConfig?.(cfg);
  },
  onQuickReply(cb: (ev: { chatId: string; text: string }) => void): () => void {
    return getApi()?.onQuickReply?.(cb) || (() => {});
  },
  async isFocused(): Promise<boolean> {
    try {
      return (await getApi()?.isFocused?.()) ?? document.hasFocus();
    } catch {
      return document.hasFocus();
    }
  },
  setUnread(count: number) {
    getApi()?.setUnread?.(count);
  },
  flashFrame(flag: boolean) {
    getApi()?.flashFrame?.(flag);
  },
  minimize() {
    getApi()?.minimize?.();
  },
  maximize() {
    getApi()?.maximize?.();
  },
  close() {
    getApi()?.close?.();
  },
  hideToTray() {
    getApi()?.hideToTray?.();
  },
  async isMaximized(): Promise<boolean> {
    return (await getApi()?.isMaximized?.()) || false;
  },
  async getAutoStart(): Promise<boolean> {
    return (await getApi()?.getAutoStart?.()) || false;
  },
  async setAutoStart(enabled: boolean): Promise<boolean> {
    return (await getApi()?.setAutoStart?.(enabled)) || false;
  },
  async setAutoDnd(enabled: boolean): Promise<boolean> {
    return (await getApi()?.setAutoDnd?.(enabled)) || false;
  },
  async getNativeStatus(): Promise<NativeDesktopStatus | null> {
    try {
      return (await getApi()?.getNativeStatus?.()) || null;
    } catch {
      return null;
    }
  },
  async setScreenProtection(enabled: boolean): Promise<{ protected: boolean; mode?: string }> {
    try {
      const res = await getApi()?.setScreenProtection?.(enabled);
      return { protected: !!res?.protected, mode: res?.mode };
    } catch {
      return { protected: false };
    }
  },
  setPinLocked(locked: boolean) {
    getApi()?.setPinLocked?.(Boolean(locked));
  },
  async setHotkey(opts: { mods: number; vk: number; label: string }): Promise<{ registered?: boolean; error?: string }> {
    try {
      return (await getApi()?.setHotkey?.(opts)) || { registered: false };
    } catch (e: any) {
      return { registered: false, error: e?.message };
    }
  },
  onSessionChange(cb: (ev: { locked: boolean; reason?: number }) => void): () => void {
    return getApi()?.onSessionChange?.(cb) || (() => {});
  },
  onPowerChange(cb: (ev: { state: 'suspend' | 'resume' }) => void): () => void {
    return getApi()?.onPowerChange?.(cb) || (() => {});
  },
  async pruneCache(opts: { maxMessages?: number; maxMediaBytes?: number } = {}) {
    try {
      return (await getApi()?.pruneCache?.(opts)) || { deletedMessages: 0, evictedMediaFiles: 0 };
    } catch {
      return { deletedMessages: 0, evictedMediaFiles: 0 };
    }
  },
  async setAfkThreshold(seconds: number) {
    try {
      return await getApi()?.setAfkThreshold?.(seconds);
    } catch {
      return null;
    }
  },
  async getScreenSources(types: Array<'screen' | 'window'> = ['screen', 'window']): Promise<DesktopScreenSource[]> {
    try {
      return (await getApi()?.getScreenSources?.(types)) || [];
    } catch {
      return [];
    }
  },
  async cacheChats(chats: any[]) {
    try {
      await getApi()?.cacheChats?.(chats.slice(0, 150));
    } catch {}
  },
  async cacheMessages(chatId: string, messages: any[]) {
    try {
      await getApi()?.cacheMessages?.(chatId, messages.slice(-250));
    } catch {}
  },
  async searchCachedMessages(query: string, chatId = '', limit = 40): Promise<CachedSearchHit[]> {
    try {
      const res = await getApi()?.searchCachedMessages?.(query, chatId, limit);
      return res?.hits || [];
    } catch {
      return [];
    }
  },
  async clearLocalCache() {
    try {
      return await getApi()?.clearLocalCache?.();
    } catch {
      return { cleared: false };
    }
  },
  async optimizeImage(source: string, kind: 'photo' | 'sticker' | 'custom_emoji' | 'story' | 'avatar' = 'photo'): Promise<string> {
    const res = await this.optimizeImageMeta(source, kind);
    return res.dataUrl;
  },
  async optimizeImageMeta(source: string, kind: 'photo' | 'sticker' | 'custom_emoji' | 'story' | 'avatar' = 'photo'): Promise<OptimizeImageResult> {
    const api = getApi();
    if (api?.optimizeImage) {
      try {
        const res = await api.optimizeImage(source, kind);
        if (res?.dataUrl) return res;
      } catch {}
    }
    return { dataUrl: source };
  },
  async captureScreenshot(hideFirst = true): Promise<{ dataUrl: string; fileName: string } | null> {
    const api = getApi();
    if (!api?.captureScreenshot) return null;
    return await api.captureScreenshot(hideFirst);
  },
  async exportChat(opts: { chatName: string; messages: any[]; format: 'html' | 'json' | 'ncvault'; password?: string }) {
    const api = getApi();
    if (api?.exportChat) {
      return await api.exportChat(opts);
    }
    const blob = new Blob([JSON.stringify(opts.messages, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${opts.chatName || 'chat'}.json`;
    a.click();
    return { count: opts.messages.length, format: 'json' };
  },
  async importEncryptedChat(password: string) {
    const api = getApi();
    if (!api?.importEncryptedChat) throw new Error('Доступно только в ПК-приложении');
    return await api.importEncryptedChat(password);
  },
  async saveFile(opts: { dataUrl?: string; url?: string; fileName: string }) {
    const api = getApi();
    if (api?.saveFileDialog) {
      return await api.saveFileDialog(opts);
    }
    const a = document.createElement('a');
    a.href = opts.dataUrl || opts.url || '';
    a.download = opts.fileName;
    a.click();
    return { saved: true };
  },
  async copyImageDataUrl(dataUrl: string): Promise<boolean> {
    const api = getApi();
    if (api?.copyImageDataUrl) return await api.copyImageDataUrl(dataUrl);
    return false;
  },
  copyText(text: string) {
    const api = getApi();
    if (api?.copyText) api.copyText(text);
    else navigator.clipboard?.writeText?.(text).catch(() => {});
  },
  openExternal(url: string) {
    const api = getApi();
    if (api?.openExternal) api.openExternal(url);
    else window.open(url, '_blank', 'noopener');
  },
  onOpenChat(cb: (payload: string | { chatId?: string; msgId?: string }) => void): () => void {
    return getApi()?.onOpenChat?.(cb) || (() => {});
  },
  onShortcut(cb: (ev: { action: string }) => void): () => void {
    return getApi()?.onShortcut?.(cb) || (() => {});
  },
  onIdleChange(cb: (ev: { idleSec: number; isAfk: boolean }) => void): () => void {
    return getApi()?.onIdleChange?.(cb) || (() => {});
  },
  onDndChange(cb: (ev: { busy: boolean; state: number }) => void): () => void {
    return getApi()?.onDndChange?.(cb) || (() => {});
  },
  async getUpdateState(): Promise<DesktopUpdateState | null> {
    try {
      return (await getApi()?.getUpdateState?.()) || null;
    } catch {
      return null;
    }
  },
  async checkForUpdates(silent = false): Promise<DesktopUpdateState | null> {
    try {
      return (await getApi()?.checkForUpdates?.(silent)) || null;
    } catch {
      return null;
    }
  },
  async downloadUpdate(): Promise<DesktopUpdateState | null> {
    return await getApi()?.downloadUpdate?.();
  },
  async installUpdate(): Promise<{ restarting?: boolean } | null> {
    return await getApi()?.installUpdate?.();
  },
  async setAutoUpdate(enabled: boolean): Promise<DesktopUpdateState | null> {
    try {
      return (await getApi()?.setAutoUpdate?.(enabled)) || null;
    } catch {
      return null;
    }
  },
  onUpdateState(cb: (state: DesktopUpdateState) => void): () => void {
    return getApi()?.onUpdateState?.(cb) || (() => {});
  },
};
