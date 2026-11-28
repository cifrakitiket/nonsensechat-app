import React, { useState } from 'react';
import {
  Archive,
  ArrowDownCircle,
  Bookmark,
  CheckCheck,
  ChevronDown,
  Cpu,
  Edit3,
  FolderPlus,
  Megaphone,
  Menu,
  MessageCircle,
  Moon,
  Phone,
  RefreshCw,
  Settings,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { FramedAvatar } from './AvatarView';
import { AppThemeKey, CustomFolder, FolderFilterKey } from '@/types';
import { LIQUID_THEMES } from '@/theme/liquidGlass';
import { SmartContextMenu } from './SmartContextMenu';

interface FolderRailProps {
  activeFolder: FolderFilterKey;
  onSelectFolder: (folder: FolderFilterKey) => void;
  activeNavSection: 'chats' | 'calls';
  onSelectNavSection: (sec: 'chats' | 'calls') => void;
  onOpenStore: () => void;
  onOpenSettings: (tab?: 'profile' | 'pc' | 'ai' | 'privacy') => void;
  onOpenNewChat: () => void;
  onOpenCreateFolder: (editFolder?: CustomFolder) => void;
  onOpenCreateStory: () => void;
}

const THEME_KEYS: AppThemeKey[] = ['dark', 'midnight', 'coffee-dark', 'moss'];

export const FolderRail: React.FC<FolderRailProps> = ({
  activeFolder,
  onSelectFolder,
  activeNavSection,
  onSelectNavSection,
  onOpenStore,
  onOpenSettings,
  onOpenNewChat,
  onOpenCreateFolder,
  onOpenCreateStory,
}) => {
  const {
    me,
    chats,
    appTheme,
    appThemeKey,
    setAppTheme,
    archivedChatIds,
    markedUnreadIds,
    customFolders,
    deleteCustomFolder,
    markAllChatsRead,
    savedAccounts,
    switchSavedAccount,
    setActiveChatId,
    openAiHubChat,
    showToast,
    updateState,
    openUpdateModal,
    checkForUpdates,
    installUpdate,
  } = useApp();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountsExpanded, setAccountsExpanded] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ folder?: CustomFolder; x: number; y: number } | null>(null);

  const countUnreadFor = (filterFn: (c: any) => boolean) =>
    chats.reduce((sum, c) => {
      if (!filterFn(c)) return sum;
      const u = c.unread || (markedUnreadIds.includes(c.id) ? 1 : 0);
      return sum + u;
    }, 0);

  const folders: Array<{ id: FolderFilterKey; label: string; icon: React.ReactNode; unread: number }> = [
    {
      id: 'all',
      label: 'Все',
      icon: <MessageCircle size={20} />,
      unread: countUnreadFor((c) => !archivedChatIds.includes(c.id)),
    },
    {
      id: 'dm',
      label: 'Личные',
      icon: <User size={20} />,
      unread: countUnreadFor((c) => c.type === 'dm' && !archivedChatIds.includes(c.id)),
    },
    {
      id: 'group',
      label: 'Группы',
      icon: <Users size={20} />,
      unread: countUnreadFor((c) => c.type === 'group' && !archivedChatIds.includes(c.id)),
    },
    {
      id: 'channel',
      label: 'Каналы',
      icon: <Megaphone size={20} />,
      unread: countUnreadFor((c) => c.type === 'channel' && !archivedChatIds.includes(c.id)),
    },
  ];

  const cycleTheme = () => {
    const idx = THEME_KEYS.indexOf(appThemeKey);
    const next = THEME_KEYS[(idx + 1) % THEME_KEYS.length];
    setAppTheme(next);
  };

  return (
    <>
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        style={{
          width: 66,
          minWidth: 66,
          background: appTheme.rail,
          borderRight: `1px solid ${appTheme.border}`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          paddingTop: 8,
          paddingBottom: 8,
          gap: 2,
        }}
      >
        {/* Top Hamburger Menu Icon (Classic Telegram Desktop) */}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          title="Меню"
          className="tg-icon-btn"
          style={{ width: 44, height: 44, color: appTheme.textSub, marginBottom: 6 }}
        >
          <Menu size={21} />
        </button>

        {/* Clean Folders List */}
        <div style={{ flex: 1, width: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          {folders.map((f) => {
            const active = activeNavSection === 'chats' && activeFolder === f.id;
            return (
              <button
                type="button"
                key={f.id}
                onClick={() => {
                  onSelectNavSection('chats');
                  onSelectFolder(f.id);
                }}
                className="tg-list-row"
                style={{
                  width: 58,
                  padding: '8px 2px',
                  borderRadius: 10,
                  border: 'none',
                  background: active ? 'rgba(106, 179, 243, 0.14)' : 'transparent',
                  color: active ? appTheme.accent : appTheme.textSub,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  position: 'relative',
                }}
              >
                {f.icon}
                <span style={{ fontSize: 10, fontWeight: active ? 600 : 500, maxWidth: 54, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {f.label}
                </span>
                {f.unread > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: 5,
                      right: 8,
                      minWidth: 16,
                      height: 16,
                      padding: '0 4px',
                      borderRadius: 999,
                      background: appTheme.accent,
                      color: '#0e1621',
                      fontSize: 9.5,
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {f.unread > 99 ? '99+' : f.unread}
                  </span>
                )}
              </button>
            );
          })}

          {customFolders.map((cf) => {
            const active = activeNavSection === 'chats' && activeFolder === cf.id;
            const unread = countUnreadFor((c) => cf.chatIds.includes(c.id));
            return (
              <button
                type="button"
                key={cf.id}
                onClick={() => {
                  onSelectNavSection('chats');
                  onSelectFolder(cf.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCtxMenu({ folder: cf, x: e.clientX, y: e.clientY });
                }}
                className="tg-list-row"
                style={{
                  width: 58,
                  padding: '8px 2px',
                  borderRadius: 10,
                  border: 'none',
                  background: active ? 'rgba(106, 179, 243, 0.14)' : 'transparent',
                  color: active ? appTheme.accent : appTheme.textSub,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  position: 'relative',
                }}
              >
                <span style={{ fontSize: 18, lineHeight: '20px' }}>{cf.icon || '📁'}</span>
                <span style={{ fontSize: 10, fontWeight: active ? 600 : 500, maxWidth: 54, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {cf.name}
                </span>
                {unread > 0 && (
                  <span
                    style={{
                      position: 'absolute', top: 5, right: 8, minWidth: 16, height: 16, padding: '0 4px',
                      borderRadius: 999, background: appTheme.accent, color: '#0e1621', fontSize: 9.5, fontWeight: 800,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >
                    {unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Classic Telegram Desktop Bottom Update Pill */}
        {updateState.status === 'downloaded' && (
          <button
            type="button"
            onClick={() => openUpdateModal()}
            title={`Доступно обновление v${updateState.availableVersion}`}
            style={{
              width: 58,
              padding: '8px 2px',
              borderRadius: 10,
              border: 'none',
              background: appTheme.accent,
              color: '#0e1621',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 3,
              marginTop: 4,
              boxShadow: '0 4px 14px rgba(106,179,243,0.35)',
            }}
          >
            <RefreshCw size={18} />
            <span style={{ fontSize: 9.5, fontWeight: 800 }}>Обновить</span>
          </button>
        )}
        {updateState.status === 'available' && (
          <button
            type="button"
            onClick={() => openUpdateModal()}
            title={`Доступно обновление v${updateState.availableVersion}`}
            style={{
              width: 58,
              padding: '8px 2px',
              borderRadius: 10,
              border: `1px solid ${appTheme.accent}66`,
              background: appTheme.accentSoft,
              color: appTheme.accent,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 3,
              marginTop: 4,
            }}
          >
            <ArrowDownCircle size={17} />
            <span style={{ fontSize: 9.5, fontWeight: 700 }}>v{updateState.availableVersion}</span>
          </button>
        )}
        {updateState.status === 'downloading' && (
          <div
            onClick={() => openUpdateModal()}
            title={`Загрузка обновления v${updateState.availableVersion}: ${updateState.progress}%`}
            style={{
              width: 58,
              padding: '7px 2px',
              borderRadius: 10,
              background: 'rgba(106,179,243,0.14)',
              color: appTheme.accent,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 3,
              marginTop: 4,
            }}
          >
            <ArrowDownCircle size={17} />
            <span style={{ fontSize: 9.5, fontWeight: 700 }}>{updateState.progress}%</span>
          </div>
        )}
      </div>

      {/* Classic Telegram Desktop Slide Navigation Drawer */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.42)', zIndex: 1300, display: 'flex' }}
        >
          <div
            className="tg-drawer-panel"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 268,
              height: '100%',
              background: appTheme.glass,
              borderRight: `1px solid ${appTheme.border}`,
              display: 'flex',
              flexDirection: 'column',
              paddingTop: 30,
            }}
          >
            {/* Profile Top Header inside Drawer */}
            <div style={{ padding: '16px 16px 12px', borderBottom: `1px solid ${appTheme.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <FramedAvatar uri={me?.avatar} name={me?.nick || 'U'} size={50} frameId={me?.steamFrame || 'none'} />
                <button
                  type="button"
                  onClick={cycleTheme}
                  title={`Тема: ${LIQUID_THEMES[appThemeKey].label}`}
                  className="tg-icon-btn"
                  style={{ color: appTheme.textSub }}
                >
                  <Moon size={18} />
                </button>
              </div>
              <div
                onClick={() => setAccountsExpanded((v) => !v)}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
              >
                <div>
                  <div style={{ color: appTheme.text, fontSize: 14, fontWeight: 700 }}>{me?.nick}</div>
                  <div style={{ color: appTheme.textSub, fontSize: 12 }}>{me?.email}</div>
                </div>
                <ChevronDown size={16} color={appTheme.textSub} style={{ transform: accountsExpanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
              </div>

              {accountsExpanded && (
                <div style={{ marginTop: 10, paddingTop: 8, borderTop: `1px solid rgba(255,255,255,0.06)`, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {savedAccounts.map((acc) => (
                    <button
                      type="button"
                      key={acc.uid}
                      onClick={() => {
                        if (acc.uid !== me?.uid) switchSavedAccount(acc).catch((e) => showToast('Ошибка', e?.message, 'error'));
                        setDrawerOpen(false);
                      }}
                      className="tg-ctx-row"
                      style={{ color: acc.uid === me?.uid ? appTheme.accent : appTheme.text }}
                    >
                      <FramedAvatar uri={acc.avatar} name={acc.nick} size={24} />
                      <span style={{ flex: 1 }}>@{acc.nick}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Clean Single-Line Telegram Drawer Actions */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '8px 8px' }}>
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setDrawerOpen(false); onOpenNewChat(); }}>
                <Users size={17} color={appTheme.textSub} /> Создать чат / группу
              </button>
              <button
                type="button"
                className="tg-ctx-row"
                style={{ color: appTheme.text }}
                onClick={() => {
                  setDrawerOpen(false);
                  const fav = chats.find((c) => c.type === 'saved' || c.id.startsWith('fav_'));
                  if (fav) {
                    onSelectNavSection('chats');
                    onSelectFolder('all');
                    setActiveChatId(fav.id);
                  } else {
                    onSelectFolder('saved');
                  }
                }}
              >
                <Bookmark size={17} color={appTheme.textSub} /> Избранное
              </button>
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setDrawerOpen(false); onSelectNavSection('calls'); }}>
                <Phone size={17} color={appTheme.textSub} /> Звонки
              </button>
              <button
                type="button"
                className="tg-ctx-row"
                style={{ color: appTheme.text }}
                onClick={async () => {
                  setDrawerOpen(false);
                  const c = await openAiHubChat();
                  if (c) {
                    onSelectNavSection('chats');
                    onSelectFolder('all');
                    setActiveChatId(c.id);
                  }
                }}
              >
                <Sparkles size={17} color={appTheme.textSub} /> ИИ Хаб
              </button>
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setDrawerOpen(false); onOpenCreateStory(); }}>
                <User size={17} color={appTheme.textSub} /> Выложить историю
              </button>
              <button
                type="button"
                className="tg-ctx-row"
                style={{ color: appTheme.text }}
                onClick={() => { setDrawerOpen(false); onOpenStore(); }}
              >
                <ShoppingBag size={17} color="#fbbf24" />
                <span style={{ flex: 1 }}>Лавка Пирожков</span>
                <span style={{ color: '#fbbf24', fontSize: 12, fontWeight: 700 }}>{me?.pirozhki ?? 0} 🥟</span>
              </button>
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setDrawerOpen(false); onOpenCreateFolder(); }}>
                <FolderPlus size={17} color={appTheme.textSub} /> Добавить папку
              </button>
              {archivedChatIds.length > 0 && (
                <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setDrawerOpen(false); onSelectNavSection('chats'); onSelectFolder('archive'); }}>
                  <Archive size={17} color={appTheme.textSub} /> Архив ({archivedChatIds.length})
                </button>
              )}
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setDrawerOpen(false); onOpenSettings('profile'); }}>
                <Settings size={17} color={appTheme.textSub} /> Настройки
              </button>
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setDrawerOpen(false); onOpenSettings('pc'); }}>
                <Cpu size={17} color={appTheme.textSub} /> Параметры ПК (C++ / Python)
              </button>
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.textSub }} onClick={() => { markAllChatsRead(); setDrawerOpen(false); showToast('Все чаты прочитаны', undefined, 'info'); }}>
                <CheckCheck size={17} color={appTheme.textSub} /> Прочитать всё
              </button>
            </div>

            {updateState.status === 'downloaded' && (
              <div style={{ padding: '0 10px 6px' }}>
                <button
                  type="button"
                  onClick={() => { setDrawerOpen(false); installUpdate(); }}
                  style={{
                    width: '100%', padding: '9px 12px', borderRadius: 10, border: 'none',
                    background: appTheme.accent, color: '#0e1621', fontWeight: 800, fontSize: 12.5,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  }}
                >
                  <RefreshCw size={14} /> Обновить до v{updateState.availableVersion}
                </button>
              </div>
            )}

            <div style={{ padding: '10px 16px', fontSize: 11.5, color: appTheme.textSub, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span>NonsenseChat · v{updateState.currentVersion}</span>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  if (updateState.status === 'downloaded' || updateState.status === 'available' || updateState.status === 'downloading') openUpdateModal();
                  else checkForUpdates(false);
                }}
                style={{ background: 'transparent', border: 'none', color: appTheme.accent, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', padding: 0 }}
              >
                {updateState.status === 'checking'
                  ? 'Проверка...'
                  : updateState.status === 'downloading'
                  ? `Загр. ${updateState.progress}%`
                  : updateState.status === 'downloaded'
                  ? 'Установить'
                  : 'Обновить'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Folder Rail Context Menu */}
      <SmartContextMenu
        open={!!ctxMenu}
        x={ctxMenu?.x || 0}
        y={ctxMenu?.y || 0}
        placement="row"
        width={210}
        background={appTheme.glassStrong}
        onClose={() => setCtxMenu(null)}
      >
        {ctxMenu && (
          <>
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={() => { setCtxMenu(null); onOpenCreateFolder(); }}
            >
              <FolderPlus size={15} /> Создать папку
            </button>
            {ctxMenu.folder && (
              <>
                <button
                  type="button"
                  className="tg-ctx-row"
                  style={{ color: appTheme.text }}
                  onClick={() => {
                    const fld = ctxMenu.folder!;
                    setCtxMenu(null);
                    onOpenCreateFolder(fld);
                  }}
                >
                  <Edit3 size={15} /> Изменить папку
                </button>
                <button
                  type="button"
                  className="tg-ctx-row"
                  style={{ color: '#ef4444' }}
                  onClick={() => {
                    const fld = ctxMenu.folder!;
                    setCtxMenu(null);
                    deleteCustomFolder(fld.id);
                    if (activeFolder === fld.id) onSelectFolder('all');
                  }}
                >
                  <Trash2 size={15} /> Удалить папку
                </button>
              </>
            )}
          </>
        )}
      </SmartContextMenu>
    </>
  );
};
