import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  Download,
  EyeOff,
  FolderPlus,
  MailOpen,
  Pin,
  Search,
  Shield,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { ChatItem, FolderFilterKey, UserProfile } from '@/types';
import { formatChatListTime, stripMarkdownPreview } from '@/utils/formatters';
import { FramedAvatar, SpecialBadges } from './AvatarView';
import { StoriesBar } from './StoriesBar';
import { createLongPressHandlers, SmartAnchorRect, SmartContextMenu, toAnchorRect } from './SmartContextMenu';
import { desktopBridge } from '@/services/desktopBridge';
import { ref, get, remove, update } from 'firebase/database';
import { rtdb } from '@/services/firebase';

interface ChatListPaneProps {
  activeFolder: FolderFilterKey;
  onSelectFolder: (f: FolderFilterKey) => void;
  onOpenNewChatModal: () => void;
  onOpenUserProfile: (user: UserProfile) => void;
  externalCreateStory?: boolean;
  onCloseExternalCreateStory?: () => void;
  fullWidth?: boolean;
}

const EN_TO_RU_MAP: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ',
  a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э',
  z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю', '`': 'е',
};
const RU_TO_EN_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(EN_TO_RU_MAP).map(([k, v]) => [v, k])
);

function smartLayoutVariants(q: string): string[] {
  const low = q.toLowerCase().replace(/ё/g, 'е');
  const toRu = Array.from(low).map((ch) => EN_TO_RU_MAP[ch] || ch).join('');
  const toEn = Array.from(low).map((ch) => RU_TO_EN_MAP[ch] || ch).join('');
  return Array.from(new Set([low, toRu, toEn]));
}

export const ChatListPane: React.FC<ChatListPaneProps> = ({
  activeFolder,
  onSelectFolder,
  onOpenNewChatModal,
  onOpenUserProfile,
  externalCreateStory = false,
  onCloseExternalCreateStory,
  fullWidth = false,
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
    isOnlineConnected,
    unreadMentionsMap,
    showToast,
  } = useApp();

  const [paneWidth, setPaneWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('nc_chat_pane_width') || 0);
    return saved >= 260 && saved <= 480 ? saved : 300;
  });
  const [search, setSearch] = useState('');
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ chat: ChatItem; x: number; y: number; anchorRect?: SmartAnchorRect } | null>(null);
  const [folderPickerChat, setFolderPickerChat] = useState<{ chat: ChatItem; x: number; y: number } | null>(null);
  const draggingRef = useRef(false);

  const onStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    const startX = e.clientX;
    const startW = paneWidth;
    let latestW = startW;
    const onMove = (mv: MouseEvent) => {
      if (!draggingRef.current) return;
      latestW = Math.max(260, Math.min(480, startW + (mv.clientX - startX)));
      setPaneWidth(latestW);
    };
    const onUp = () => {
      draggingRef.current = false;
      localStorage.setItem('nc_chat_pane_width', String(latestW));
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

  // Unlock hidden vault seamlessly when user types vaultPasscode in search
  React.useEffect(() => {
    if (hiddenVaultChatIds.length > 0 && search.trim() === vaultPasscode) {
      setVaultUnlocked((v) => !v);
      setSearch('');
    }
  }, [search, vaultPasscode, hiddenVaultChatIds.length]);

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
        if (activeFolder === 'saved' && c.type !== 'saved' && !c.id.startsWith('fav_')) return false;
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

      if (q) {
        const { title } = getChatDisplay(c);
        const tLow = title.toLowerCase().replace(/ё/g, 'е');
        const lm = String(c.lastMsg || '').toLowerCase().replace(/ё/g, 'е');
        const variants = smartLayoutVariants(q);
        if (!variants.some((v) => tLow.includes(v) || lm.includes(v))) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const aPin = pinnedChatIds.includes(a.id) ? 1 : 0;
      const bPin = pinnedChatIds.includes(b.id) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return (b.lastMsgAt || 0) - (a.lastMsgAt || 0);
    });
  }, [chats, activeFolder, archivedChatIds, hiddenVaultChatIds, vaultUnlocked, customFolders, search, pinnedChatIds, usersMap, me?.uid]);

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
        password = window.prompt('Пароль AES-256-GCM (.ncvault):') || '';
        if (!password) return;
      }
      const res = await desktopBridge.exportChat({ chatName: title, messages: list, format, password });
      if (!res?.canceled) showToast('Экспорт завершён', `${title}`, 'success');
    } catch (e: any) {
      showToast('Ошибка экспорта', e?.message || '', 'error');
    }
  };

  return (
    <div
      style={{
        width: fullWidth ? '100%' : paneWidth,
        flex: fullWidth ? 1 : undefined,
        minWidth: fullWidth ? 0 : 260,
        maxWidth: fullWidth ? 'none' : 480,
        background: appTheme.glass,
        borderRight: fullWidth ? 'none' : `1px solid ${appTheme.border}`,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
      }}
    >
      {/* Minimal Telegram Desktop Search Bar */}
      <div style={{ padding: '10px 10px 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
        {activeFolder === 'archive' && (
          <button
            type="button"
            onClick={() => onSelectFolder('all')}
            className="tg-icon-btn"
            style={{ color: appTheme.textSub, width: 32, height: 32 }}
            title="Назад"
          >
            <ArrowLeft size={16} />
          </button>
        )}
        <div
          style={{
            flex: 1, display: 'flex', alignItems: 'center', gap: 7,
            background: appTheme.glassInput, borderRadius: 999, padding: '6px 12px', height: 34,
          }}
        >
          <Search size={14} color={appTheme.textSub} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={activeFolder === 'archive' ? 'Поиск в архиве' : 'Поиск'}
            style={{ flex: 1, background: 'transparent', border: 'none', color: appTheme.text, fontSize: 13 }}
          />
          {search ? (
            <button type="button" onClick={() => setSearch('')} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', display: 'flex' }}>
              <X size={13} />
            </button>
          ) : (
            <span style={{ fontSize: 10, color: appTheme.textSub, opacity: 0.65, fontWeight: 600 }}>Ctrl+K</span>
          )}
        </div>
        <button
          type="button"
          onClick={onOpenNewChatModal}
          className="tg-icon-btn"
          title="Написать / Создать"
          style={{ color: appTheme.textSub }}
        >
          <SquarePen size={17} />
        </button>
      </div>

      {!isOnlineConnected && (
        <div style={{ padding: '4px 12px', background: 'rgba(251, 191, 36, 0.14)', borderBottom: `1px solid ${appTheme.border}`, color: '#fbbf24', fontSize: 11.5, fontWeight: 600, textAlign: 'center' }}>
          ⏳ Ожидание сети · офлайн-кэш активен
        </div>
      )}

      {/* Stories Strip (shows cleanly ONLY when stories exist) */}
      <StoriesBar
        externalOpenCreate={externalCreateStory}
        onCloseExternalCreate={onCloseExternalCreateStory}
      />

      {/* Incoming Friend Requests Compact Bar */}
      {incomingRequests.length > 0 && (
        <div style={{ padding: '6px 12px', borderBottom: `1px solid ${appTheme.border}`, background: 'rgba(106,179,243,0.08)' }}>
          {incomingRequests.slice(0, 2).map((req) => (
            <div key={req.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, margin: '3px 0' }}>
              <span style={{ color: appTheme.text, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Заявка от @{usersMap[req.from]?.nick || req.fromNick || 'Пользователя'}
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  onClick={async () => { const c = await acceptFriendRequest(req); if (c) setActiveChatId(c.id); }}
                  style={{ border: 'none', borderRadius: 6, background: appTheme.accent, color: '#0e1621', padding: '2px 7px', cursor: 'pointer' }}
                >
                  <Check size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => declineFriendRequest(req.id)}
                  style={{ border: 'none', borderRadius: 6, background: 'rgba(255,255,255,0.08)', color: appTheme.textSub, padding: '2px 7px', cursor: 'pointer' }}
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Dialogs List */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 6px' }}>
        {/* Clean Archive Row inside "All" when archived chats exist */}
        {activeFolder === 'all' && !search && archivedChatIds.length > 0 && (
          <div
            onClick={() => onSelectFolder('archive')}
            className="tg-list-row"
            style={{
              display: 'flex', alignItems: 'center', gap: 11, padding: '8px 8px',
              borderRadius: 10, cursor: 'pointer', marginBottom: 2,
            }}
          >
            <div
              style={{
                width: 46, height: 46, borderRadius: '50%', background: 'rgba(127, 145, 164, 0.25)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: appTheme.text,
              }}
            >
              <Archive size={20} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: appTheme.text, fontSize: 13.5, fontWeight: 600 }}>Архив</div>
              <div style={{ color: appTheme.textSub, fontSize: 12.5 }}>Скрытых чатов: {archivedChatIds.length}</div>
            </div>
          </div>
        )}

        {filteredChats.map((c) => {
          const { isSaved, isAiHub, partner, title, ava } = getChatDisplay(c);
          const active = c.id === activeChatId;
          const isPinned = pinnedChatIds.includes(c.id);
          const isMuted = mutedChatIds.includes(c.id);
          const unread = c.unread || (markedUnreadIds.includes(c.id) ? 1 : 0);
          const draft = drafts[c.id];
          const preview = draft
            ? stripMarkdownPreview(draft)
            : stripMarkdownPreview(String(c.lastMsg || '')).replace(/\[ce:[^\]]+\]/g, '🎨').trim() || '';

          return (
            <div
              key={c.id}
              onClick={() => setActiveChatId(c.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtxMenu({ chat: c, x: e.clientX, y: e.clientY, anchorRect: toAnchorRect(e.currentTarget) });
              }}
              {...createLongPressHandlers((cx, cy, host) => {
                setCtxMenu({ chat: c, x: cx, y: cy, anchorRect: toAnchorRect(host) });
              })}
              className={!active ? 'tg-list-row' : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 11,
                padding: '8px 8px',
                borderRadius: 10,
                cursor: 'pointer',
                background: active ? appTheme.activeRow : ctxMenu?.chat.id === c.id ? 'rgba(106,179,243,0.12)' : 'transparent',
                marginBottom: 1,
              }}
            >
              <FramedAvatar
                uri={ava}
                name={isSaved ? 'Избранное' : isAiHub ? 'AI' : title}
                size={46}
                frameId={partner?.steamFrame || 'none'}
                online={!!partner?.online}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                    <span style={{ color: appTheme.text, fontSize: 13.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {title}
                    </span>
                    {partner && <SpecialBadges user={partner} />}
                    {isMuted && <BellOff size={12} color={appTheme.textSub} style={{ opacity: 0.7 }} />}
                  </div>
                  <span style={{ color: active ? 'rgba(255,255,255,0.75)' : appTheme.textSub, fontSize: 11.5, flexShrink: 0 }}>
                    {formatChatListTime(c.lastMsgAt)}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 3 }}>
                  <div
                    style={{
                      fontSize: 13,
                      color: draft ? '#ef4444' : active ? 'rgba(255,255,255,0.85)' : appTheme.textSub,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}
                  >
                    {draft && <span style={{ marginRight: 4 }}>Черновик:</span>}
                    {preview}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    {isPinned && !unread && !(unreadMentionsMap[c.id] > 0) && (
                      <Pin size={12} color={active ? '#fff' : appTheme.textSub} style={{ opacity: 0.75 }} />
                    )}
                    {(unreadMentionsMap[c.id] || 0) > 0 && (
                      <span
                        title="Вас упомянули (@)"
                        style={{
                          minWidth: 19, height: 19, padding: '0 5px', borderRadius: 999,
                          background: active ? '#fff' : appTheme.accent,
                          color: '#0e1621', fontSize: 11, fontWeight: 800,
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        }}
                      >
                        @
                      </span>
                    )}
                    {unread > 0 && (
                      <span
                        style={{
                          minWidth: 19, height: 19, padding: '0 6px', borderRadius: 999,
                          background: isMuted ? 'rgba(127, 145, 164, 0.45)' : active ? '#fff' : appTheme.accent,
                          color: isMuted ? '#fff' : '#0e1621', fontSize: 11, fontWeight: 700,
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

        {globalUserHits.length > 0 && (
          <div style={{ marginTop: 8, padding: '4px 6px' }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: appTheme.accent, marginBottom: 4 }}>Глобальный поиск</div>
            {globalUserHits.map((u) => (
              <div
                key={u.uid}
                onClick={async () => { const c = await openOrCreateDm(u.uid); if (c) { setActiveChatId(c.id); setSearch(''); } }}
                onContextMenu={(e) => { e.preventDefault(); onOpenUserProfile(u); }}
                className="tg-list-row"
                style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 8px', borderRadius: 10, cursor: 'pointer' }}
              >
                <FramedAvatar uri={u.avatar} name={u.nick} size={36} frameId={u.steamFrame} online={u.online} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ color: appTheme.text, fontSize: 13, fontWeight: 600 }}>@{u.nick}</span>
                    <SpecialBadges user={u} />
                  </div>
                  <div style={{ color: appTheme.textSub, fontSize: 11.5 }}>{u.bio || 'Написать'}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Resizable Handle */}
      <div
        onMouseDown={onStartResize}
        style={{ position: 'absolute', top: 0, right: -2, width: 5, bottom: 0, cursor: 'col-resize', zIndex: 10 }}
      />

      {/* Compact Non-Dimming Telegram Context Menu */}
      <SmartContextMenu
        open={!!ctxMenu}
        x={ctxMenu?.x || 0}
        y={ctxMenu?.y || 0}
        anchorRect={ctxMenu?.anchorRect}
        placement="row"
        width={220}
        background={appTheme.glassStrong}
        onClose={() => setCtxMenu(null)}
      >
        {ctxMenu && (
          <>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { togglePinChat(ctxMenu.chat.id); setCtxMenu(null); }}>
              <Pin size={15} /> {pinnedChatIds.includes(ctxMenu.chat.id) ? 'Открепить' : 'Закрепить'}
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { toggleMuteChat(ctxMenu.chat.id); setCtxMenu(null); }}>
              {mutedChatIds.includes(ctxMenu.chat.id) ? <Bell size={15} /> : <BellOff size={15} />}
              {mutedChatIds.includes(ctxMenu.chat.id) ? 'Включить звук' : 'Без звука'}
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { toggleArchiveChat(ctxMenu.chat.id); setCtxMenu(null); }}>
              <Archive size={15} /> {archivedChatIds.includes(ctxMenu.chat.id) ? 'Из архива' : 'В архив'}
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { toggleMarkUnread(ctxMenu.chat.id); setCtxMenu(null); }}>
              <MailOpen size={15} /> Непрочитанным
            </button>
            {customFolders.length > 0 && (
              <button
                type="button"
                className="tg-ctx-row"
                style={{ color: appTheme.text }}
                onClick={() => {
                  const target = ctxMenu;
                  setCtxMenu(null);
                  setFolderPickerChat({ chat: target.chat, x: target.x, y: target.y });
                }}
              >
                <FolderPlus size={15} /> В папку...
              </button>
            )}
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { toggleVaultChat(ctxMenu.chat.id); setCtxMenu(null); }}>
              <EyeOff size={15} /> {hiddenVaultChatIds.includes(ctxMenu.chat.id) ? 'Показать' : 'Скрыть в Сейф'}
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { const ch = ctxMenu.chat; setCtxMenu(null); handleExportChatCtx(ch, 'html'); }}>
              <Download size={15} /> Экспорт истории
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.accent }} onClick={() => { const ch = ctxMenu.chat; setCtxMenu(null); handleExportChatCtx(ch, 'ncvault'); }}>
              <Shield size={15} /> Экспорт AES-256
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
                }}
              >
                <Trash2 size={15} /> {ctxMenu.chat.type === 'dm' ? 'Удалить чат' : 'Покинуть'}
              </button>
            )}
          </>
        )}
      </SmartContextMenu>

      {/* Folder Picker Mini Menu */}
      <SmartContextMenu
        open={!!folderPickerChat}
        x={folderPickerChat?.x || 0}
        y={folderPickerChat?.y || 0}
        placement="row"
        width={215}
        background={appTheme.glassStrong}
        onClose={() => setFolderPickerChat(null)}
      >
        {folderPickerChat &&
          customFolders.map((cf) => {
            const inc = cf.chatIds.includes(folderPickerChat.chat.id);
            return (
              <button
                type="button"
                key={cf.id}
                className="tg-ctx-row"
                style={{ color: inc ? appTheme.accent : appTheme.text }}
                onClick={() => toggleChatInFolder(cf.id, folderPickerChat.chat.id)}
              >
                <span>{cf.icon || '📁'}</span>
                <span style={{ flex: 1 }}>{cf.name}</span>
                {inc && <Check size={14} />}
              </button>
            );
          })}
      </SmartContextMenu>
    </div>
  );
};
