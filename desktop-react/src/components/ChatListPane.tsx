import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  BellOff,
  Check,
  Download,
  EyeOff,
  FolderPlus,
  Lock,
  MailOpen,
  Pin,
  Plus,
  Search,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { ChatItem, FolderFilterKey, UserProfile } from '@/types';
import { formatChatListTime } from '@/utils/formatters';
import { FramedAvatar, PrefixBadge, SpecialBadges } from './AvatarView';
import { StoriesBar } from './StoriesBar';
import { desktopBridge } from '@/services/desktopBridge';
import { ref, get, remove, update } from 'firebase/database';
import { rtdb } from '@/services/firebase';

interface ChatListPaneProps {
  activeFolder: FolderFilterKey;
  onOpenNewChatModal: () => void;
  onOpenUserProfile: (user: UserProfile) => void;
}

export const ChatListPane: React.FC<ChatListPaneProps> = ({
  activeFolder,
  onOpenNewChatModal,
  onOpenUserProfile,
}) => {
  const {
    me,
    chats,
    usersMap,
    activeChatId,
    setActiveChatId,
    incomingRequests,
    acceptFriendRequest,
    declineFriendRequest,
    openOrCreateDm,
    openAiHubChat,
    appTheme,
    pinnedChatIds,
    mutedChatIds,
    archivedChatIds,
    markedUnreadIds,
    hiddenVaultChatIds,
    vaultPasscode,
    drafts,
    customFolders,
    togglePinChat,
    toggleMuteChat,
    toggleArchiveChat,
    toggleMarkUnread,
    toggleVaultChat,
    toggleChatInFolder,
    markAllChatsRead,
    showToast,
  } = useApp();

  const [paneWidth, setPaneWidth] = useState(320);
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [storiesCollapsed, setStoriesCollapsed] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [vaultPrompt, setVaultPrompt] = useState(false);
  const [vaultInput, setVaultInput] = useState('');

  const [ctxMenu, setCtxMenu] = useState<{ chat: ChatItem; x: number; y: number } | null>(null);
  const [folderPickerChat, setFolderPickerChat] = useState<ChatItem | null>(null);
  const draggingRef = useRef(false);

  const onStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    const startX = e.clientX;
    const startW = paneWidth;
    const onMove = (mv: MouseEvent) => {
      if (!draggingRef.current) return;
      setPaneWidth(Math.max(255, Math.min(450, startW + (mv.clientX - startX))));
    };
    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const resolvePartner = (c: ChatItem): UserProfile | undefined => {
    if (c.type !== 'dm' || !me) return undefined;
    const pid = (c.members || []).find((m) => m !== me.uid);
    return pid ? usersMap[pid] : undefined;
  };

  const getChatDisplay = (c: ChatItem) => {
    const isSaved = c.type === 'saved' || c.id.startsWith('fav_');
    const isAiHub = c.type === 'ai_hub' || c.id.startsWith('aihub_');
    const partner = resolvePartner(c);
    const title = isSaved ? 'Избранное' : isAiHub ? '🤖 ИИ Хаб' : partner?.nick || c.name || 'Чат';
    const ava = isSaved ? me?.avatar : partner?.avatar || c.avatar;
    return { isSaved, isAiHub, partner, title, ava };
  };

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = chats.filter((c) => {
      const isHidden = hiddenVaultChatIds.includes(c.id);
      if (isHidden && !vaultUnlocked) return false;
      const isArch = archivedChatIds.includes(c.id);
      if (activeFolder === 'archive') {
        if (!isArch) return false;
      } else {
        if (isArch) return false;
        if (activeFolder === 'dm' && c.type !== 'dm') return false;
        if (activeFolder === 'group' && c.type !== 'group') return false;
        if (activeFolder === 'channel' && c.type !== 'channel') return false;
        if (activeFolder === 'saved' && c.type !== 'saved' && !c.id.startsWith('fav_') && c.type !== 'ai_hub' && !c.id.startsWith('aihub_')) return false;
        if (
          activeFolder !== 'all' &&
          activeFolder !== 'dm' &&
          activeFolder !== 'group' &&
          activeFolder !== 'channel' &&
          activeFolder !== 'saved'
        ) {
          const cf = customFolders.find((f) => f.id === activeFolder);
          if (cf && !cf.chatIds.includes(c.id)) return false;
        }
      }

      if (unreadOnly) {
        const u = c.unread || (markedUnreadIds.includes(c.id) ? 1 : 0);
        if (u <= 0) return false;
      }

      if (q) {
        const { title } = getChatDisplay(c);
        const lm = String(c.lastMsg || '').toLowerCase();
        if (!title.toLowerCase().includes(q) && !lm.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const aAi = a.type === 'ai_hub' || a.id.startsWith('aihub_') ? 2 : a.type === 'saved' || a.id.startsWith('fav_') ? 1 : 0;
      const bAi = b.type === 'ai_hub' || b.id.startsWith('aihub_') ? 2 : b.type === 'saved' || b.id.startsWith('fav_') ? 1 : 0;
      if (aAi !== bAi) return bAi - aAi;
      const aPin = pinnedChatIds.includes(a.id) ? 1 : 0;
      const bPin = pinnedChatIds.includes(b.id) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return (b.lastMsgAt || 0) - (a.lastMsgAt || 0);
    });
  }, [chats, activeFolder, archivedChatIds, hiddenVaultChatIds, vaultUnlocked, customFolders, unreadOnly, search, pinnedChatIds, markedUnreadIds, usersMap, me?.uid]);

  // Global user hits ONLY when user actively types a search query
  const globalUserHits = useMemo(() => {
    const q = search.trim().replace(/^@+/, '').toLowerCase();
    if (q.length < 2) return [];
    return Object.values(usersMap)
      .filter((u) => u.uid !== me?.uid && (u.nick.toLowerCase().includes(q) || u.uid.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [search, usersMap, me?.uid]);

  const handleExportChatCtx = async (c: ChatItem, format: 'html' | 'json' | 'ncvault') => {
    const { title } = getChatDisplay(c);
    try {
      const snap = await get(ref(rtdb, `messages/${c.id}`));
      const val = snap.val() || {};
      const list = Object.keys(val).map((k) => ({ id: k, ...val[k] })).sort((a, b) => (a.at || 0) - (b.at || 0));
      let password = '';
      if (format === 'ncvault') {
        password = window.prompt('Введите пароль шифрования AES-256-GCM (.ncvault):') || '';
        if (!password) return;
      }
      const res = await desktopBridge.exportChat({ chatName: title, messages: list, format, password });
      if (!res?.canceled) {
        showToast('Экспорт завершён 📦', `${title}: ${res.count ?? list.length} сообщ. (${format.toUpperCase()})`, 'success');
      }
    } catch (e: any) {
      showToast('Ошибка экспорта', e?.message || 'Не удалось экспортировать чат', 'error');
    }
  };

  return (
    <div
      style={{
        width: paneWidth,
        minWidth: 255,
        maxWidth: 450,
        background: appTheme.glass,
        borderRight: `1px solid ${appTheme.border}`,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
      }}
    >
      {/* Top Search + New Chat Header */}
      <div style={{ padding: '10px 10px 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
        <div
          style={{
            flex: 1, display: 'flex', alignItems: 'center', gap: 6,
            background: appTheme.glassInput, border: `1px solid ${appTheme.border}`,
            borderRadius: 999, padding: '6px 11px',
          }}
        >
          <Search size={14} color={appTheme.textSub} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск чатов или @ника..."
            style={{ flex: 1, background: 'transparent', border: 'none', color: appTheme.text, fontSize: 12.5 }}
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', display: 'flex' }}>
              <X size={13} />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setUnreadOnly((v) => !v)}
          title="Только непрочитанные"
          style={{
            width: 32, height: 32, borderRadius: '50%', border: `1px solid ${unreadOnly ? appTheme.accent : appTheme.border}`,
            background: unreadOnly ? appTheme.accentSoft : 'transparent', color: unreadOnly ? appTheme.accent : appTheme.textSub,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <MailOpen size={14} />
        </button>
        {hiddenVaultChatIds.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (vaultUnlocked) setVaultUnlocked(false);
              else setVaultPrompt(true);
            }}
            title={vaultUnlocked ? 'Закрыть Сейф' : 'Открыть Секретный Сейф'}
            style={{
              width: 32, height: 32, borderRadius: '50%', border: `1px solid ${vaultUnlocked ? '#fbbf24' : appTheme.border}`,
              background: vaultUnlocked ? 'rgba(245,158,11,0.18)' : 'transparent',
              color: vaultUnlocked ? '#fbbf24' : appTheme.textSub,
              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <Lock size={14} />
          </button>
        )}
        <button
          type="button"
          onClick={onOpenNewChatModal}
          title="Новый чат / Группа / Канал / Инвайт"
          style={{
            width: 32, height: 32, borderRadius: '50%', border: 'none',
            background: appTheme.accent, color: '#000', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Plus size={16} />
        </button>
      </div>

      {/* Collapsible Stories */}
      <StoriesBar collapsed={storiesCollapsed} onToggleCollapse={() => setStoriesCollapsed((v) => !v)} />

      {/* Incoming Friend Requests Compact Bar */}
      {incomingRequests.length > 0 && (
        <div style={{ padding: '6px 10px', borderBottom: `1px solid ${appTheme.border}`, background: 'rgba(96,165,250,0.08)' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: appTheme.accent, marginBottom: 4 }}>
            Заявки в друзья ({incomingRequests.length})
          </div>
          {incomingRequests.slice(0, 2).map((req) => (
            <div key={req.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 4 }}>
              <span style={{ color: appTheme.text, fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                @{usersMap[req.from]?.nick || req.fromNick || 'Пользователь'}
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  onClick={async () => {
                    const c = await acceptFriendRequest(req);
                    if (c) setActiveChatId(c.id);
                  }}
                  style={{ border: 'none', borderRadius: 7, background: '#22c55e', color: '#000', padding: '2px 7px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  <Check size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => declineFriendRequest(req.id)}
                  style={{ border: 'none', borderRadius: 7, background: 'rgba(239,68,68,0.22)', color: '#f87171', padding: '2px 7px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* AI Hub Quick Entry if not created yet */}
      {!search && activeFolder === 'all' && !chats.some((c) => c.type === 'ai_hub' || c.id.startsWith('aihub_')) && (
        <button
          type="button"
          onClick={async () => {
            const c = await openAiHubChat();
            if (c) setActiveChatId(c.id);
          }}
          style={{
            margin: '6px 8px 2px', padding: '8px 10px', borderRadius: 12,
            background: appTheme.accentSoft, border: `1px solid ${appTheme.border}`,
            color: appTheme.text, fontSize: 12, fontWeight: 700, cursor: 'pointer', textAlign: 'left',
          }}
        >
          🤖 Открыть чат с ИИ Хабом (Gemini, GPT, Claude, DeepSeek)
        </button>
      )}

      {/* Chat Items Scrollable List */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '6px 6px' }}>
        {filteredChats.map((c) => {
          const { isSaved, isAiHub, partner, title, ava } = getChatDisplay(c);
          const active = c.id === activeChatId;
          const isPinned = pinnedChatIds.includes(c.id);
          const isMuted = mutedChatIds.includes(c.id);
          const unread = c.unread || (markedUnreadIds.includes(c.id) ? 1 : 0);
          const draft = drafts[c.id];
          const preview = draft
            ? draft
            : String(c.lastMsg || '').replace(/<[^>]+>/g, '').replace(/\[ce:[^\]]+\]/g, '🎨').trim() || 'Нет сообщений';

          return (
            <div
              key={c.id}
              onClick={() => setActiveChatId(c.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtxMenu({ chat: c, x: e.clientX, y: e.clientY });
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 9px',
                borderRadius: 12,
                cursor: 'pointer',
                background: active ? appTheme.accentSoft : 'transparent',
                border: active ? `1px solid ${appTheme.accent}44` : '1px solid transparent',
                marginBottom: 2,
                transition: 'background 0.12s',
              }}
            >
              <FramedAvatar
                uri={ava}
                name={isSaved ? 'Избранное' : isAiHub ? 'AI' : title}
                size={44}
                frameId={partner?.steamFrame || 'none'}
                online={!!partner?.online}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                    <span style={{ color: appTheme.text, fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {title}
                    </span>
                    {partner && <SpecialBadges user={partner} />}
                    {partner?.prefix && <PrefixBadge text={partner.prefix} styleKey={partner.prefixStyle} soundUrl={partner.prefixSound} />}
                    {isMuted && <BellOff size={12} color={appTheme.textSub} />}
                  </div>
                  <span style={{ color: appTheme.textSub, fontSize: 10.5, flexShrink: 0 }}>
                    {formatChatListTime(c.lastMsgAt)}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 2 }}>
                  <div style={{ fontSize: 12, color: draft ? '#f87171' : appTheme.textSub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {draft && <strong style={{ marginRight: 4 }}>Черновик:</strong>}
                    {preview}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    {isPinned && <Pin size={12} color={appTheme.textSub} />}
                    {unread > 0 && (
                      <span
                        style={{
                          minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
                          background: isMuted ? 'rgba(148,163,184,0.4)' : appTheme.accent,
                          color: isMuted ? '#fff' : '#000', fontSize: 10.5, fontWeight: 800,
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        }}
                      >
                        {unread}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {/* Global Search Results for @username when searching */}
        {globalUserHits.length > 0 && (
          <div style={{ marginTop: 10, padding: '4px 6px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: appTheme.accent, textTransform: 'uppercase', marginBottom: 4 }}>
              Глобальный поиск пользователей
            </div>
            {globalUserHits.map((u) => (
              <div
                key={u.uid}
                onClick={async () => {
                  const c = await openOrCreateDm(u.uid);
                  if (c) {
                    setActiveChatId(c.id);
                    setSearch('');
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onOpenUserProfile(u);
                }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px',
                  borderRadius: 10, cursor: 'pointer',
                }}
              >
                <FramedAvatar uri={u.avatar} name={u.nick} size={32} frameId={u.steamFrame} online={u.online} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700 }}>@{u.nick}</span>
                    <SpecialBadges user={u} />
                  </div>
                  <div style={{ color: appTheme.textSub, fontSize: 11 }}>{u.bio || 'Написать сообщение'}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {filteredChats.length === 0 && globalUserHits.length === 0 && (
          <div style={{ textAlign: 'center', padding: 28, color: appTheme.textSub, fontSize: 12.5 }}>
            В этой папке пока пусто
          </div>
        )}
      </div>

      {/* Footer helper: Mark All Read */}
      <div style={{ padding: '6px 10px', borderTop: `1px solid ${appTheme.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, color: appTheme.textSub }}>Чатов: {filteredChats.length}</span>
        <button
          type="button"
          onClick={markAllChatsRead}
          style={{ background: 'transparent', border: 'none', color: appTheme.accent, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
        >
          Прочитать всё ✓
        </button>
      </div>

      {/* Resizable Right Divider */}
      <div
        onMouseDown={onStartResize}
        title="Потяните, чтобы изменить ширину панели чатов"
        style={{
          position: 'absolute', top: 0, right: -2, width: 5, bottom: 0,
          cursor: 'col-resize', zIndex: 10,
        }}
      />

      {/* Unified Compact Telegram Context Menu (NO backdrop dim, NO preview) */}
      {ctxMenu && (
        <div className="tg-ctx-backdrop" onClick={() => setCtxMenu(null)}>
          <div
            className="tg-ctx-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              left: Math.min(window.innerWidth - 250, ctxMenu.x),
              top: Math.min(window.innerHeight - 360, ctxMenu.y),
              background: appTheme.glassStrong,
            }}
          >
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={() => { togglePinChat(ctxMenu.chat.id); setCtxMenu(null); }}
            >
              <Pin size={15} /> {pinnedChatIds.includes(ctxMenu.chat.id) ? 'Открепить' : 'Закрепить'}
            </button>
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={() => { toggleMuteChat(ctxMenu.chat.id); setCtxMenu(null); }}
            >
              {mutedChatIds.includes(ctxMenu.chat.id) ? <Bell size={15} /> : <BellOff size={15} />}
              {mutedChatIds.includes(ctxMenu.chat.id) ? 'Включить звук' : 'Без звука'}
            </button>
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={() => { toggleArchiveChat(ctxMenu.chat.id); setCtxMenu(null); }}
            >
              <Archive size={15} /> {archivedChatIds.includes(ctxMenu.chat.id) ? 'Из архива' : 'В архив'}
            </button>
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={() => { toggleMarkUnread(ctxMenu.chat.id); setCtxMenu(null); }}
            >
              <MailOpen size={15} /> Непрочитанным
            </button>
            {customFolders.length > 0 && (
              <button
                type="button"
                className="tg-ctx-row"
                style={{ color: appTheme.text }}
                onClick={() => { setFolderPickerChat(ctxMenu.chat); setCtxMenu(null); }}
              >
                <FolderPlus size={15} /> В папку...
              </button>
            )}
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={() => { toggleVaultChat(ctxMenu.chat.id); setCtxMenu(null); }}
            >
              <EyeOff size={15} /> {hiddenVaultChatIds.includes(ctxMenu.chat.id) ? 'Убрать из Сейфа' : 'Скрыть в Сейф'}
            </button>
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={() => { const ch = ctxMenu.chat; setCtxMenu(null); handleExportChatCtx(ch, 'html'); }}
            >
              <Download size={15} /> Экспорт в HTML
            </button>
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.accent }}
              onClick={() => { const ch = ctxMenu.chat; setCtxMenu(null); handleExportChatCtx(ch, 'ncvault'); }}
            >
              <Shield size={15} /> Экспорт AES-256 (.ncvault)
            </button>
            {ctxMenu.chat.type !== 'saved' && !ctxMenu.chat.id.startsWith('fav_') && !ctxMenu.chat.id.startsWith('aihub_') && (
              <button
                type="button"
                className="tg-ctx-row"
                style={{ color: '#ef4444' }}
                onClick={async () => {
                  const ch = ctxMenu.chat;
                  setCtxMenu(null);
                  if (!me?.uid) return;
                  if (ch.type === 'dm') {
                    await remove(ref(rtdb, `chats/${ch.id}`));
                    await remove(ref(rtdb, `messages/${ch.id}`));
                  } else {
                    const nextMembers = (ch.members || []).filter((u) => u !== me.uid);
                    await update(ref(rtdb, `chats/${ch.id}`), { members: nextMembers });
                  }
                  if (activeChatId === ch.id) setActiveChatId(null);
                  showToast('Чат удалён / вы вышли', undefined, 'info');
                }}
              >
                <Trash2 size={15} /> {ctxMenu.chat.type === 'dm' ? 'Удалить чат' : 'Покинуть'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Folder Picker Mini Dialog */}
      {folderPickerChat && (
        <div className="tg-ctx-backdrop" onClick={() => setFolderPickerChat(null)}>
          <div
            className="tg-ctx-card"
            onClick={(e) => e.stopPropagation()}
            style={{ left: '50%', top: '40%', transform: 'translate(-50%, -50%)', background: appTheme.glassStrong, padding: 10 }}
          >
            <div style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700, marginBottom: 6, paddingLeft: 6 }}>
              Папки для чата
            </div>
            {customFolders.map((cf) => {
              const inc = cf.chatIds.includes(folderPickerChat.id);
              return (
                <button
                  type="button"
                  key={cf.id}
                  className="tg-ctx-row"
                  style={{ color: inc ? appTheme.accent : appTheme.text }}
                  onClick={() => toggleChatInFolder(cf.id, folderPickerChat.id)}
                >
                  <span>{cf.icon || '📁'}</span>
                  <span style={{ flex: 1 }}>{cf.name}</span>
                  {inc && <Check size={14} />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Vault Passcode Modal */}
      {vaultPrompt && (
        <div
          onClick={() => setVaultPrompt(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: 320, background: appTheme.glassStrong, borderRadius: 18, padding: 18, border: `1px solid ${appTheme.border}` }}
          >
            <div style={{ color: appTheme.text, fontWeight: 800, fontSize: 14, marginBottom: 8 }}>🔐 Секретный сейф</div>
            <input
              type="password"
              autoFocus
              placeholder="Код сейфа (по умолч. 7777)"
              value={vaultInput}
              onChange={(e) => setVaultInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (vaultInput === vaultPasscode) {
                    setVaultUnlocked(true);
                    setVaultPrompt(false);
                    setVaultInput('');
                  } else showToast('Неверный код сейфа', undefined, 'error');
                }
              }}
              style={{ width: '100%', padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, marginBottom: 10 }}
            />
            <button
              type="button"
              onClick={() => {
                if (vaultInput === vaultPasscode) {
                  setVaultUnlocked(true);
                  setVaultPrompt(false);
                  setVaultInput('');
                } else showToast('Неверный код сейфа', undefined, 'error');
              }}
              style={{ width: '100%', padding: 9, borderRadius: 10, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}
            >
              Открыть
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
