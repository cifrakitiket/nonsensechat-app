import React, { useState } from 'react';
import {
  Archive,
  Bookmark,
  FolderPlus,
  Megaphone,
  MessageCircle,
  Phone,
  Settings,
  ShoppingBag,
  Trash2,
  User,
  Users,
  Edit3,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { FramedAvatar } from './AvatarView';
import { CustomFolder, FolderFilterKey } from '@/types';

interface FolderRailProps {
  activeFolder: FolderFilterKey;
  onSelectFolder: (folder: FolderFilterKey) => void;
  activeNavSection: 'chats' | 'calls';
  onSelectNavSection: (sec: 'chats' | 'calls') => void;
  onOpenStore: () => void;
  onOpenSettings: () => void;
  onOpenAccounts: () => void;
  onOpenCreateFolder: (editFolder?: CustomFolder) => void;
}

export const FolderRail: React.FC<FolderRailProps> = ({
  activeFolder,
  onSelectFolder,
  activeNavSection,
  onSelectNavSection,
  onOpenStore,
  onOpenSettings,
  onOpenAccounts,
  onOpenCreateFolder,
}) => {
  const {
    me,
    chats,
    appTheme,
    archivedChatIds,
    markedUnreadIds,
    customFolders,
    deleteCustomFolder,
    showToast,
  } = useApp();

  const [ctxMenu, setCtxMenu] = useState<{ folder: CustomFolder; x: number; y: number } | null>(null);

  const countUnreadFor = (filterFn: (c: any) => boolean) =>
    chats.reduce((sum, c) => {
      if (!filterFn(c)) return sum;
      const u = c.unread || (markedUnreadIds.includes(c.id) ? 1 : 0);
      return sum + u;
    }, 0);

  const builtinFolders: Array<{ id: FolderFilterKey; label: string; icon: React.ReactNode; unread: number }> = [
    {
      id: 'all',
      label: 'Все чаты',
      icon: <MessageCircle size={19} />,
      unread: countUnreadFor((c) => !archivedChatIds.includes(c.id)),
    },
    {
      id: 'dm',
      label: 'Личные',
      icon: <User size={19} />,
      unread: countUnreadFor((c) => c.type === 'dm' && !archivedChatIds.includes(c.id)),
    },
    {
      id: 'group',
      label: 'Группы',
      icon: <Users size={19} />,
      unread: countUnreadFor((c) => c.type === 'group' && !archivedChatIds.includes(c.id)),
    },
    {
      id: 'channel',
      label: 'Каналы',
      icon: <Megaphone size={19} />,
      unread: countUnreadFor((c) => c.type === 'channel' && !archivedChatIds.includes(c.id)),
    },
    {
      id: 'saved',
      label: 'Избранное',
      icon: <Bookmark size={19} />,
      unread: 0,
    },
    {
      id: 'archive',
      label: 'Архив',
      icon: <Archive size={19} />,
      unread: countUnreadFor((c) => archivedChatIds.includes(c.id)),
    },
  ];

  return (
    <div
      style={{
        width: 72,
        minWidth: 72,
        background: appTheme.rail,
        borderRight: `1px solid ${appTheme.border}`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '10px 4px',
        gap: 6,
      }}
    >
      {/* Profile & Account Switcher */}
      <button
        type="button"
        onClick={onOpenAccounts}
        title={`${me?.nick || 'Профиль'} · Аккаунты и профиль`}
        style={{ background: 'transparent', border: 'none', padding: 4, cursor: 'pointer', marginBottom: 4 }}
      >
        <FramedAvatar
          uri={me?.avatar}
          name={me?.nick || 'U'}
          size={40}
          frameId={me?.steamFrame || 'none'}
          online={true}
        />
      </button>

      {/* Scrollable Folders Rail */}
      <div style={{ flex: 1, width: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
        {builtinFolders.map((f) => {
          const active = activeNavSection === 'chats' && activeFolder === f.id;
          return (
            <button
              type="button"
              key={f.id}
              onClick={() => {
                onSelectNavSection('chats');
                onSelectFolder(f.id);
              }}
              style={{
                width: 62,
                padding: '7px 4px',
                borderRadius: 12,
                border: 'none',
                background: active ? appTheme.accentSoft : 'transparent',
                color: active ? appTheme.accent : appTheme.textSub,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
                position: 'relative',
              }}
            >
              {f.icon}
              <span style={{ fontSize: 10, fontWeight: active ? 700 : 600, maxWidth: 58, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {f.label}
              </span>
              {f.unread > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 7,
                    minWidth: 16,
                    height: 16,
                    padding: '0 4px',
                    borderRadius: 999,
                    background: appTheme.accent,
                    color: '#000',
                    fontSize: 9.5,
                    fontWeight: 900,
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
                setCtxMenu({ folder: cf, x: e.clientX, y: e.clientY });
              }}
              title="ЛКМ — открыть папку, ПКМ — настроить / удалить"
              style={{
                width: 62,
                padding: '7px 4px',
                borderRadius: 12,
                border: 'none',
                background: active ? appTheme.accentSoft : 'transparent',
                color: active ? appTheme.accent : appTheme.textSub,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
                position: 'relative',
              }}
            >
              <span style={{ fontSize: 17, lineHeight: '19px' }}>{cf.icon || '📁'}</span>
              <span style={{ fontSize: 10, fontWeight: active ? 700 : 600, maxWidth: 58, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {cf.name}
              </span>
              {unread > 0 && (
                <span
                  style={{
                    position: 'absolute', top: 4, right: 7, minWidth: 16, height: 16, padding: '0 4px',
                    borderRadius: 999, background: appTheme.accent, color: '#000', fontSize: 9.5, fontWeight: 900,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {unread}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onOpenCreateFolder()}
          title="Создать свою папку чатов"
          style={{
            width: 62,
            padding: '7px 4px',
            borderRadius: 12,
            border: `1px dashed ${appTheme.border}`,
            background: 'transparent',
            color: appTheme.textSub,
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
            marginTop: 2,
          }}
        >
          <FolderPlus size={16} />
          <span style={{ fontSize: 9.5, fontWeight: 600 }}>Папка</span>
        </button>
      </div>

      {/* Bottom Desktop Action Buttons */}
      <div style={{ width: '100%', borderTop: `1px solid ${appTheme.border}`, paddingTop: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
        <button
          type="button"
          onClick={() => onSelectNavSection('calls')}
          style={{
            width: 62, padding: '6px 4px', borderRadius: 11, border: 'none',
            background: activeNavSection === 'calls' ? appTheme.accentSoft : 'transparent',
            color: activeNavSection === 'calls' ? appTheme.accent : appTheme.textSub,
            cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
          }}
        >
          <Phone size={18} />
          <span style={{ fontSize: 10, fontWeight: 600 }}>Звонки</span>
        </button>
        <button
          type="button"
          onClick={onOpenStore}
          style={{
            width: 62, padding: '6px 4px', borderRadius: 11, border: 'none', background: 'transparent',
            color: '#fbbf24', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
          }}
        >
          <ShoppingBag size={18} />
          <span style={{ fontSize: 10, fontWeight: 700 }}>{me?.pirozhki ?? 0} 🥟</span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          style={{
            width: 62, padding: '6px 4px', borderRadius: 11, border: 'none', background: 'transparent',
            color: appTheme.textSub, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
          }}
        >
          <Settings size={18} />
          <span style={{ fontSize: 10, fontWeight: 600 }}>Настр.</span>
        </button>
      </div>

      {/* Compact Non-Dimming Custom Folder Context Menu */}
      {ctxMenu && (
        <div className="tg-ctx-backdrop" onClick={() => setCtxMenu(null)}>
          <div
            className="tg-ctx-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              left: Math.min(window.innerWidth - 250, ctxMenu.x),
              top: Math.min(window.innerHeight - 130, ctxMenu.y),
              background: appTheme.glassStrong,
            }}
          >
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={() => {
                const fld = ctxMenu.folder;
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
                const fld = ctxMenu.folder;
                setCtxMenu(null);
                deleteCustomFolder(fld.id);
                if (activeFolder === fld.id) onSelectFolder('all');
                showToast('Папка удалена', fld.name, 'info');
              }}
            >
              <Trash2 size={15} /> Удалить папку
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
