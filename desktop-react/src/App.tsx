import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from '@/context/AppContext';
import { TitleBar } from '@/components/TitleBar';
import { FolderRail } from '@/components/FolderRail';
import { ChatListPane } from '@/components/ChatListPane';
import { ChatWorkspace } from '@/components/ChatWorkspace';
import { RightInfoDrawer, RightDrawerMode } from '@/components/RightInfoDrawer';
import { AuthScreen } from '@/components/AuthScreen';
import { CallsHistoryPane, WebRTCCallOverlay } from '@/components/CallsAndVoiceOverlay';
import { GroupCallOverlay } from '@/components/GroupCallOverlay';
import { DesktopUpdateModal } from '@/components/DesktopUpdateModal';
import {
  CustomFolderModal,
  GlobalSearchModal,
  MediaLightbox,
  NewChatModal,
  PinLockOverlay,
  PirozhkiStoreModal,
  SettingsAndEngineModal,
  UserProfileModal,
} from '@/components/ModalsHost';
import { CustomFolder, FolderFilterKey, MessageItem, UserProfile } from '@/types';
import { desktopBridge } from '@/services/desktopBridge';

const DesktopShell: React.FC = () => {
  const { authUser, loadingAuth, appTheme, chats, archivedChatIds, customFolders, activeChatId, setActiveChatId, pendingJumpTarget, navigateToMessage, isLockedByPin, usersMap, me, toastState, dialogState, dismissDialog } = useApp();

  const [activeFolder, setActiveFolder] = useState<FolderFilterKey>('all');
  const [activeNavSection, setActiveNavSection] = useState<'chats' | 'calls'>('chats');
  const [rightDrawerMode, setRightDrawerMode] = useState<RightDrawerMode>(null);
  const [commentPost, setCommentPost] = useState<MessageItem | null>(null);
  const [activeMessages, setActiveMessages] = useState<MessageItem[]>([]);
  const [winWidth, setWinWidth] = useState<number>(() => (typeof window !== 'undefined' ? window.innerWidth : 1320));

  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [showNewChat, setShowNewChat] = useState(false);
  const [showStore, setShowStore] = useState(false);
  const [showCreateStory, setShowCreateStory] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'profile' | 'pc' | 'ai' | 'privacy' | null>(null);
  const [profileTarget, setProfileTarget] = useState<UserProfile | null>(null);
  const [folderModal, setFolderModal] = useState<{ open: boolean; edit?: CustomFolder | null }>({ open: false, edit: null });
  const [lightboxUrl, setLightboxUrl] = useState('');

  // Adaptive 3-column breakpoints matching tdesktop window.style & window_adaptive.cpp
  const isOneColumn = winWidth < 740;
  const isThreeColumn = winWidth >= 1060;

  useEffect(() => {
    const onResize = () => setWinWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Ensure clicking a notification / jump target switches away from Calls or overlays straight into the target chat
  useEffect(() => {
    if (!pendingJumpTarget || isLockedByPin) return;
    setActiveNavSection('chats');
    setShowGlobalSearch(false);
    setShowNewChat(false);
    setShowStore(false);
    setShowCreateStory(false);
    setSettingsTab(null);
    setProfileTarget(null);
    setLightboxUrl('');
    if (rightDrawerMode === 'comments') setRightDrawerMode(null);
  }, [pendingJumpTarget, isLockedByPin]);

  useEffect(() => {
    const offShortcut = desktopBridge.onShortcut((ev) => {
      if (ev.action === 'global-search') setShowGlobalSearch(true);
    });
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLInputElement | HTMLTextAreaElement | null;
      const hasTextSelection =
        (el?.tagName === 'TEXTAREA' || el?.tagName === 'INPUT') &&
        typeof el.selectionStart === 'number' &&
        typeof el.selectionEnd === 'number' &&
        el.selectionEnd > el.selectionStart;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK' && !hasTextSelection) {
        e.preventDefault();
        setShowGlobalSearch((v) => !v);
      } else if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        const folderKeys: FolderFilterKey[] = ['all', 'dm', 'group', 'channel', ...customFolders.map((f) => f.id)];
        const curIdx = folderKeys.indexOf(activeFolder);
        const dir = e.shiftKey ? -1 : 1;
        const nextIdx = (curIdx + dir + folderKeys.length) % folderKeys.length;
        setActiveNavSection('chats');
        setActiveFolder(folderKeys[nextIdx]);
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const visibleChats = chats.filter((c) => !archivedChatIds.includes(c.id));
        if (visibleChats.length === 0) return;
        const curIdx = visibleChats.findIndex((c) => c.id === activeChatId);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = curIdx === -1 ? 0 : (curIdx + delta + visibleChats.length) % visibleChats.length;
        setActiveChatId(visibleChats[nextIdx].id);
      } else if (e.key === 'Escape') {
        if (lightboxUrl) setLightboxUrl('');
        else if (showGlobalSearch) setShowGlobalSearch(false);
        else if (settingsTab) setSettingsTab(null);
        else if (showNewChat) setShowNewChat(false);
        else if (showStore) setShowStore(false);
        else if (rightDrawerMode) setRightDrawerMode(null);
        else if (isOneColumn && activeChatId) setActiveChatId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      offShortcut();
      window.removeEventListener('keydown', onKey);
    };
  }, [chats, archivedChatIds, customFolders, activeFolder, activeChatId, lightboxUrl, showGlobalSearch, settingsTab, showNewChat, showStore, rightDrawerMode, isOneColumn]);

  const activeChat = chats.find((c) => c.id === activeChatId) || null;
  const activePartnerUid =
    activeChat && activeChat.type === 'dm' && me ? (activeChat.members || []).find((m) => m !== me.uid) : undefined;
  const activePartner = activePartnerUid ? usersMap[activePartnerUid] : undefined;

  return (
    <div
      className="nc-shell"
      style={{
        background: appTheme.canvas,
        color: appTheme.text,
        ['--tg-hover' as any]: appTheme.hoverBg,
      }}
    >
      <TitleBar
        onOpenSearch={() => setShowGlobalSearch(true)}
        onOpenSettings={() => setSettingsTab('pc')}
      />

      {loadingAuth ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13.5, color: appTheme.textSub }}>
          Подключение...
        </div>
      ) : !authUser ? (
        <AuthScreen />
      ) : (
        <div className="nc-workspace-row">
          <FolderRail
            activeFolder={activeFolder}
            onSelectFolder={setActiveFolder}
            activeNavSection={activeNavSection}
            onSelectNavSection={setActiveNavSection}
            onOpenStore={() => setShowStore(true)}
            onOpenSettings={(tab) => setSettingsTab(tab || 'profile')}
            onOpenNewChat={() => setShowNewChat(true)}
            onOpenCreateFolder={(edit) => setFolderModal({ open: true, edit: edit || null })}
            onOpenCreateStory={() => setShowCreateStory(true)}
          />

          {activeNavSection === 'calls' ? (
            <CallsHistoryPane />
          ) : (
            <>
              {(!isOneColumn || !activeChatId) && (
                <ChatListPane
                  activeFolder={activeFolder}
                  onSelectFolder={setActiveFolder}
                  onOpenNewChatModal={() => setShowNewChat(true)}
                  onOpenUserProfile={(u) => setProfileTarget(u)}
                  externalCreateStory={showCreateStory}
                  onCloseExternalCreateStory={() => setShowCreateStory(false)}
                  fullWidth={isOneColumn}
                />
              )}

              {(!isOneColumn || !!activeChatId) && (
                <ChatWorkspace
                  chat={activeChat}
                  onOpenUserProfile={(u) => setProfileTarget(u)}
                  rightDrawerMode={rightDrawerMode}
                  onChangeRightDrawer={(mode, post) => {
                    setRightDrawerMode(mode);
                    if (post !== undefined) setCommentPost(post);
                  }}
                  onOpenLightbox={setLightboxUrl}
                  onMessagesChange={setActiveMessages}
                  onOpenAiSettings={() => setSettingsTab('ai')}
                  showBackButton={isOneColumn && !!activeChatId}
                  onBack={() => setActiveChatId(null)}
                />
              )}

              <RightInfoDrawer
                mode={rightDrawerMode}
                chat={activeChat}
                partner={activePartner}
                messages={activeMessages}
                commentPost={commentPost}
                onClose={() => setRightDrawerMode(null)}
                onOpenLightbox={setLightboxUrl}
                onOpenUserProfile={(u) => setProfileTarget(u)}
                overlay={!isThreeColumn}
              />
            </>
          )}
        </div>
      )}

      <WebRTCCallOverlay />
      <GroupCallOverlay />
      <DesktopUpdateModal />
      <GlobalSearchModal visible={showGlobalSearch} onClose={() => setShowGlobalSearch(false)} />
      <NewChatModal visible={showNewChat} onClose={() => setShowNewChat(false)} />
      <PirozhkiStoreModal visible={showStore} onClose={() => setShowStore(false)} />
      <SettingsAndEngineModal visible={!!settingsTab} initialTab={settingsTab || 'profile'} onClose={() => setSettingsTab(null)} />
      <UserProfileModal user={profileTarget} onClose={() => setProfileTarget(null)} />
      <CustomFolderModal visible={folderModal.open} editFolder={folderModal.edit} onClose={() => setFolderModal({ open: false, edit: null })} />
      <MediaLightbox url={lightboxUrl} onClose={() => setLightboxUrl('')} />
      <PinLockOverlay />

      {toastState && (
        <div
          onClick={() => {
            if (toastState.chatId) navigateToMessage(toastState.chatId, toastState.msgId);
          }}
          style={{
            position: 'fixed', top: 42, right: 18, zIndex: 1800, maxWidth: 320,
            background: appTheme.glassStrong,
            border: `1px solid ${toastState.type === 'error' ? '#ef4444' : toastState.type === 'success' ? appTheme.accent : appTheme.border}`,
            borderRadius: 12, padding: '9px 13px', boxShadow: '0 8px 28px rgba(0,0,0,0.42)',
            cursor: toastState.chatId ? 'pointer' : 'default',
          }}
        >
          <div style={{ color: appTheme.text, fontWeight: 600, fontSize: 13 }}>{toastState.title}</div>
          {toastState.body && <div style={{ color: appTheme.textSub, fontSize: 12, marginTop: 2 }}>{toastState.body}</div>}
        </div>
      )}

      {dialogState && (
        <div onClick={dismissDialog} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 390, maxWidth: '90vw', background: appTheme.glassStrong, borderRadius: 14, padding: 18, border: `1px solid ${appTheme.border}` }}>
            <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 15, marginBottom: 8 }}>{dialogState.title}</div>
            {dialogState.message && <div style={{ color: appTheme.textSub, fontSize: 13, whiteSpace: 'pre-wrap', maxHeight: 300, overflowY: 'auto', marginBottom: 14 }}>{dialogState.message}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              {(dialogState.buttons || []).map((b, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => { b.onPress?.(); dismissDialog(); }}
                  style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: b.style === 'destructive' ? '#ef4444' : appTheme.accent, color: b.style === 'destructive' ? '#fff' : '#0e1621', fontWeight: 700, cursor: 'pointer' }}
                >
                  {b.text}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <DesktopShell />
  </AppProvider>
);
export default App;
