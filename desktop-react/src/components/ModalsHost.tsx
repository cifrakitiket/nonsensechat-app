import React, { useEffect, useState } from 'react';
import { onValue, push, ref, remove, set } from 'firebase/database';
import {
  Check,
  Copy,
  Cpu,
  Download,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  UserPlus,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { rtdb } from '@/services/firebase';
import { useApp } from '@/context/AppContext';
import {
  CREATOR_UID,
  PIROZHKI_PACKS,
  PREFIX_SOUND_PRESETS,
  PREFIX_STYLES,
  PRESET_PREFIXES,
  PROFILE_FRAMES_CATALOG,
  PROFILE_THEMES_CATALOG,
} from '@/constants/catalogs';
import { CHAT_WALLPAPERS, LIQUID_THEMES } from '@/theme/liquidGlass';
import {
  AiProviderKey,
  AppThemeKey,
  CachedSearchHit,
  CustomFolder,
  NativeDesktopStatus,
  UserProfile,
} from '@/types';
import { FramedAvatar, PrefixBadge, SpecialBadges } from './AvatarView';
import { desktopBridge } from '@/services/desktopBridge';
import { soundEngine } from '@/services/soundEngine';
import { fileToDataUrl, formatTime } from '@/utils/formatters';

const QS_EN_RU: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ',
  a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э',
  z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю', '`': 'е',
};
const QS_RU_EN: Record<string, string> = Object.fromEntries(
  Object.entries(QS_EN_RU).map(([k, v]) => [v, k])
);

function qsScore(haystack: string, needleRaw: string): number {
  const n0 = needleRaw.trim().toLowerCase().replace(/ё/g, 'е');
  if (!n0) return 1;
  const h = haystack.toLowerCase().replace(/ё/g, 'е');
  if (!h) return 0;
  const nRu = Array.from(n0).map((c) => QS_EN_RU[c] || c).join('');
  const nEn = Array.from(n0).map((c) => QS_RU_EN[c] || c).join('');
  const variants = Array.from(new Set([n0, nRu, nEn]));

  let best = 0;
  for (const ndl of variants) {
    if (h === ndl) return 1000;
    if (h.startsWith(ndl)) best = Math.max(best, 860);
    else {
      const idx = h.indexOf(ndl);
      if (idx >= 0) best = Math.max(best, 600 - Math.min(80, idx));
      else if (ndl.length >= 2 && ndl.length <= h.length) {
        let ni = 0;
        for (let hi = 0; hi < h.length && ni < ndl.length; hi++) {
          if (h[hi] === ndl[ni]) ni++;
        }
        if (ni === ndl.length) best = Math.max(best, 220);
      }
    }
  }
  return best;
}

export const GlobalSearchModal: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const { me, chats, usersMap, unreadMentionsMap, hiddenVaultChatIds, setActiveChatId, navigateToMessage, openOrCreateDm, appTheme } = useApp();
  const [q, setQ] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [ftsHits, setFtsHits] = useState<CachedSearchHit[]>([]);

  useEffect(() => {
    if (visible) {
      setQ('');
      setActiveIdx(0);
    }
  }, [visible]);

  useEffect(() => {
    setActiveIdx(0);
    if (!visible) return;
    if (!q.trim()) {
      setFtsHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      const hits = await desktopBridge.searchCachedMessages(q.trim(), '', 24);
      setFtsHits(hits);
    }, 120);
    return () => clearTimeout(timer);
  }, [q, visible]);

  if (!visible) return null;

  const lower = q.trim().replace(/^@+/, '');
  const visibleChats = chats.filter((c) => !hiddenVaultChatIds.includes(c.id));

  const chatHits = lower
    ? visibleChats
        .map((c) => {
          const pid = c.type === 'dm' && me ? (c.members || []).find((m) => m !== me.uid) : undefined;
          const nm = c.type === 'saved' ? 'Избранное' : c.type === 'ai_hub' ? 'ИИ Хаб' : (pid ? usersMap[pid]?.nick : c.name) || 'Чат';
          const score = Math.max(qsScore(nm, lower), Math.round(qsScore(String(c.lastMsg || ''), lower) * 0.65));
          return { chat: c, name: nm, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map((x) => x.chat)
    : [...visibleChats]
        .sort(
          (a, b) =>
            ((unreadMentionsMap[b.id] || 0) - (unreadMentionsMap[a.id] || 0)) ||
            ((b.unread || 0) - (a.unread || 0)) ||
            ((b.lastMsgAt || 0) - (a.lastMsgAt || 0))
        )
        .slice(0, 8);

  const userHits = lower.length >= 2
    ? Object.values(usersMap)
        .filter((u) => u.uid !== me?.uid)
        .map((u) => ({ user: u, score: qsScore(u.nick, lower) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map((x) => x.user)
    : [];

  const navActions: Array<() => void> = [
    ...chatHits.map((c) => () => {
      setActiveChatId(c.id);
      onClose();
    }),
    ...userHits.map((u) => async () => {
      const c = await openOrCreateDm(u.uid);
      if (c) setActiveChatId(c.id);
      onClose();
    }),
    ...ftsHits.map((h) => () => {
      navigateToMessage(h.chatId, h.id);
      onClose();
    }),
  ];
  const safeIdx = navActions.length > 0 ? Math.min(activeIdx, navActions.length - 1) : 0;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.52)', zIndex: 1300, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 68 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 548, maxWidth: '92vw', maxHeight: '76vh', background: appTheme.glassStrong, borderRadius: 18, border: `1px solid ${appTheme.border}`, padding: 14, backdropFilter: 'blur(24px)', display: 'flex', flexDirection: 'column', gap: 10, boxShadow: '0 22px 60px rgba(0,0,0,0.55)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', borderRadius: 12, background: appTheme.glassInput, border: `1px solid ${appTheme.border}` }}>
          <Search size={16} color={appTheme.accent} />
          <input
            type="text"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && navActions.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i + 1) % navActions.length);
              } else if (e.key === 'ArrowUp' && navActions.length > 0) {
                e.preventDefault();
                setActiveIdx((i) => (i - 1 + navActions.length) % navActions.length);
              } else if (e.key === 'Enter' && navActions[safeIdx]) {
                e.preventDefault();
                navActions[safeIdx]();
              }
            }}
            placeholder="Быстрый переход (Ctrl+K) — чаты, @юзеры, сообщения (авто-раскладка EN↔RU)..."
            style={{ flex: 1, background: 'transparent', border: 'none', color: appTheme.text, fontSize: 13.5 }}
          />
          <span style={{ fontSize: 10.5, color: appTheme.textSub, opacity: 0.7 }}>↑↓ Enter</span>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}><X size={16} /></button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {chatHits.length > 0 && (
            <>
              <div style={{ color: appTheme.accent, fontSize: 11, fontWeight: 700, padding: '0 4px' }}>
                {lower ? 'ЧАТЫ' : 'НЕДАВНИЕ И НЕПРОЧИТАННЫЕ'}
              </div>
              {chatHits.map((c, idx) => {
                const pid = c.type === 'dm' && me ? (c.members || []).find((m) => m !== me.uid) : undefined;
                const partner = pid ? usersMap[pid] : undefined;
                const nm = c.type === 'saved' ? '🔖 Избранное' : c.type === 'ai_hub' ? '🤖 ИИ Хаб' : (partner?.nick || c.name) || 'Чат';
                const ava = c.type === 'saved' ? me?.avatar : partner?.avatar || c.avatar;
                const isSelected = idx === safeIdx;
                const mentions = unreadMentionsMap[c.id] || 0;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => { setActiveChatId(c.id); onClose(); }}
                    style={{
                      padding: '7px 10px',
                      borderRadius: 10,
                      border: 'none',
                      background: isSelected ? 'rgba(106,179,243,0.2)' : 'rgba(255,255,255,0.04)',
                      color: appTheme.text,
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <FramedAvatar uri={ava} name={nm} size={32} online={partner?.online} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {nm}
                      </div>
                      <div style={{ color: appTheme.textSub, fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {String(c.lastMsg || 'Открыть чат').slice(0, 68)}
                      </div>
                    </div>
                    {mentions > 0 && (
                      <span style={{ padding: '1px 6px', borderRadius: 999, background: appTheme.accent, color: '#0e1621', fontSize: 11, fontWeight: 800 }}>
                        @
                      </span>
                    )}
                    {(c.unread || 0) > 0 && (
                      <span style={{ padding: '1px 7px', borderRadius: 999, background: appTheme.accent, color: '#0e1621', fontSize: 11, fontWeight: 800 }}>
                        {c.unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </>
          )}

          {userHits.length > 0 && (
            <>
              <div style={{ color: appTheme.accent, fontSize: 11, fontWeight: 700, marginTop: 4, padding: '0 4px' }}>ПОЛЬЗОВАТЕЛИ</div>
              {userHits.map((u, uIdx) => {
                const flatIdx = chatHits.length + uIdx;
                const isSelected = flatIdx === safeIdx;
                return (
                  <button
                    key={u.uid}
                    type="button"
                    onMouseEnter={() => setActiveIdx(flatIdx)}
                    onClick={async () => { const c = await openOrCreateDm(u.uid); if (c) setActiveChatId(c.id); onClose(); }}
                    style={{
                      padding: '7px 10px', borderRadius: 10, border: 'none',
                      background: isSelected ? 'rgba(106,179,243,0.2)' : 'rgba(255,255,255,0.04)',
                      color: appTheme.text, textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8,
                    }}
                  >
                    <FramedAvatar uri={u.avatar} name={u.nick} size={28} online={u.online} />
                    <span style={{ fontWeight: 600, fontSize: 13 }}>@{u.nick}</span>
                  </button>
                );
              })}
            </>
          )}

          {ftsHits.length > 0 && (
            <>
              <div style={{ color: '#34d399', fontSize: 11, fontWeight: 700, marginTop: 4, padding: '0 4px' }}>СООБЩЕНИЯ (SQLite FTS5)</div>
              {ftsHits.map((h, fIdx) => {
                const flatIdx = chatHits.length + userHits.length + fIdx;
                const isSelected = flatIdx === safeIdx;
                return (
                  <button
                    key={`${h.chatId}_${h.id}`}
                    type="button"
                    onMouseEnter={() => setActiveIdx(flatIdx)}
                    onClick={() => { navigateToMessage(h.chatId, h.id); onClose(); }}
                    style={{
                      padding: '8px 10px', borderRadius: 10, border: 'none',
                      background: isSelected ? 'rgba(16,185,129,0.22)' : 'rgba(16,185,129,0.08)',
                      color: appTheme.text, textAlign: 'left', cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontSize: 11.5, color: appTheme.accent, fontWeight: 700 }}>{h.chatName || h.chatId} · {h.author} · {formatTime(h.atMs)}</div>
                    <div style={{ fontSize: 12.5, marginTop: 2 }}>{h.text}</div>
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const NewChatModal: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const { appTheme, addFriendByNick, createGroupOrChannel, joinChatByInvite, setActiveChatId, showToast } = useApp();
  const [tab, setTab] = useState<'dm' | 'group' | 'channel' | 'invite'>('dm');
  const [input1, setInput1] = useState('');
  const [input2, setInput2] = useState('');

  if (!visible) return null;

  const handleGo = async () => {
    try {
      if (tab === 'dm') {
        const c = await addFriendByNick(input1);
        if (c) setActiveChatId(c.id);
      } else if (tab === 'group' || tab === 'channel') {
        const c = await createGroupOrChannel(tab, input1, input2);
        if (c) setActiveChatId(c.id);
      } else {
        const res = await joinChatByInvite(input1);
        if (res.chat) setActiveChatId(res.chat.id);
        showToast(res.pending ? 'Заявка отправлена' : 'Вы вступили!', undefined, 'success');
      }
      setInput1('');
      setInput2('');
      onClose();
    } catch (e: any) {
      showToast('Ошибка', e?.message || '', 'error');
    }
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 400, background: appTheme.glassStrong, borderRadius: 20, border: `1px solid ${appTheme.border}`, padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
          <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 15 }}>Создать / Найти</span>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}><X size={18} /></button>
        </div>
        <div style={{ display: 'flex', gap: 5, marginBottom: 12 }}>
          {[
            { k: 'dm', l: 'Найти @ник' },
            { k: 'group', l: 'Группа' },
            { k: 'channel', l: 'Канал' },
            { k: 'invite', l: 'По ссылке' },
          ].map((t) => (
            <button key={t.k} type="button" onClick={() => setTab(t.k as any)} style={{ flex: 1, padding: '6px', borderRadius: 9, border: 'none', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', background: tab === t.k ? appTheme.accent : 'rgba(255,255,255,0.06)', color: tab === t.k ? '#000' : appTheme.text }}>
              {t.l}
            </button>
          ))}
        </div>
        <input
          type="text"
          autoFocus
          placeholder={tab === 'dm' ? '@username или UID собеседника' : tab === 'invite' ? 'Ссылка https://.../join/... или код' : 'Название...'}
          value={input1}
          onChange={(e) => setInput1(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleGo(); }}
          style={{ width: '100%', padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, marginBottom: 8 }}
        />
        {(tab === 'group' || tab === 'channel') && (
          <input type="text" placeholder="Описание (необязательно)" value={input2} onChange={(e) => setInput2(e.target.value)} style={{ width: '100%', padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, marginBottom: 10 }} />
        )}
        <button type="button" onClick={handleGo} style={{ width: '100%', padding: 10, borderRadius: 11, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}>
          Продолжить
        </button>
      </div>
    </div>
  );
};

export const CustomFolderModal: React.FC<{
  visible: boolean;
  editFolder?: CustomFolder | null;
  onClose: () => void;
}> = ({ visible, editFolder, onClose }) => {
  const { chats, usersMap, me, appTheme, createCustomFolder, updateCustomFolder } = useApp();
  const [name, setName] = useState(editFolder?.name || '');
  const [icon, setIcon] = useState(editFolder?.icon || '📁');
  const [selected, setSelected] = useState<string[]>(editFolder?.chatIds || []);

  useEffect(() => {
    setName(editFolder?.name || '');
    setIcon(editFolder?.icon || '📁');
    setSelected(editFolder?.chatIds || []);
  }, [editFolder, visible]);

  if (!visible) return null;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 410, maxHeight: '78vh', background: appTheme.glassStrong, borderRadius: 20, border: `1px solid ${appTheme.border}`, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ color: appTheme.text, fontWeight: 800, fontSize: 15 }}>{editFolder ? 'Изменить папку' : 'Новая папка чатов'}</div>
        <div style={{ display: 'flex', gap: 6 }}>
          {['📁', '🔥', '💼', '🎮', '❤️', '⭐', '🤖'].map((ic) => (
            <button key={ic} type="button" onClick={() => setIcon(ic)} style={{ padding: '5px 8px', borderRadius: 8, border: 'none', fontSize: 16, cursor: 'pointer', background: icon === ic ? appTheme.accentSoft : 'rgba(255,255,255,0.06)' }}>{ic}</button>
          ))}
        </div>
        <input type="text" placeholder="Название папки..." value={name} onChange={(e) => setName(e.target.value)} style={{ padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {chats.map((c) => {
            const pid = c.type === 'dm' && me ? (c.members || []).find((m) => m !== me.uid) : undefined;
            const nm = c.type === 'saved' ? 'Избранное' : (pid ? usersMap[pid]?.nick : c.name) || 'Чат';
            const checked = selected.includes(c.id);
            return (
              <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 9, background: 'rgba(255,255,255,0.04)', color: appTheme.text, cursor: 'pointer', fontSize: 13 }}>
                <input type="checkbox" checked={checked} onChange={() => setSelected((p) => (checked ? p.filter((x) => x !== c.id) : [...p, c.id]))} />
                <span>{nm}</span>
              </label>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => {
            if (!name.trim()) return;
            if (editFolder) updateCustomFolder(editFolder.id, { name: name.trim(), icon, chatIds: selected });
            else createCustomFolder(name, icon, selected);
            onClose();
          }}
          style={{ padding: 10, borderRadius: 11, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}
        >
          Сохранить папку
        </button>
      </div>
    </div>
  );
};

export const PirozhkiStoreModal: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const {
    me,
    usersMap,
    appTheme,
    lastWheelSpinAt,
    claimDailyWheelBonus,
    grantSelfPirozhki,
    grantPirozhkiToUser,
    buyPrefix,
    removeMyPrefix,
    buyThemeOrFrame,
    equipThemeAndFrame,
    giftPirozhki,
    showToast,
  } = useApp();

  const [tab, setTab] = useState<'buy' | 'custom' | 'prefixes' | 'gift'>('buy');
  const [prefixTxt, setPrefixTxt] = useState('');
  const [prefixStyle, setPrefixStyle] = useState('gold');
  const [soundPresetId, setSoundPresetId] = useState('coin');
  const [giftUid, setGiftUid] = useState('');
  const [giftAmt, setGiftAmt] = useState('50');
  const [creatorGrantAmt, setCreatorGrantAmt] = useState('500');
  const [creatorTargetUid, setCreatorTargetUid] = useState('');

  if (!visible || !me) return null;

  const isCreator = me.uid === CREATOR_UID;
  const canSpin = Date.now() - lastWheelSpinAt >= 24 * 60 * 60 * 1000;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 640, maxWidth: '94vw', maxHeight: '86vh', background: appTheme.glassStrong, borderRadius: 22, border: `1px solid ${appTheme.border}`, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ color: appTheme.text, fontWeight: 800, fontSize: 17 }}>🥟 Лавка Пирожков · Баланс: {me.pirozhki ?? 0} 🥟</div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}><X size={18} /></button>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          {[
            { k: 'buy', l: 'Пополнить & Рулетка' },
            { k: 'custom', l: 'Темы & Рамки' },
            { k: 'prefixes', l: 'Префиксы & Звуки' },
            { k: 'gift', l: 'Подарить' },
          ].map((t) => (
            <button key={t.k} type="button" onClick={() => setTab(t.k as any)} style={{ flex: 1, padding: '8px', borderRadius: 10, border: 'none', fontWeight: 700, fontSize: 12, cursor: 'pointer', background: tab === t.k ? appTheme.accent : 'rgba(255,255,255,0.06)', color: tab === t.k ? '#000' : appTheme.text }}>
              {t.l}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'buy' && (
            <>
              <div style={{ padding: 14, borderRadius: 14, background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ color: '#fbbf24', fontWeight: 800 }}>🎡 Колесо Фортуны (раз в 24ч)</div>
                  <div style={{ color: appTheme.textSub, fontSize: 12 }}>Выиграй от 10 до 100 пирожков бесплатно!</div>
                </div>
                <button
                  type="button"
                  disabled={!canSpin}
                  onClick={async () => {
                    const prizes = [10, 15, 25, 35, 50, 75, 100];
                    const won = prizes[Math.floor(Math.random() * prizes.length)];
                    try {
                      await claimDailyWheelBonus(won);
                      showToast(`🎉 Выигрыш: +${won} пирожков!`, undefined, 'success');
                    } catch (e: any) { showToast('Колесо', e?.message || '', 'error'); }
                  }}
                  style={{ padding: '8px 16px', borderRadius: 10, border: 'none', background: canSpin ? '#fbbf24' : 'rgba(255,255,255,0.1)', color: canSpin ? '#000' : appTheme.textSub, fontWeight: 800, cursor: 'pointer' }}
                >
                  {canSpin ? 'Крутить!' : 'Завтра'}
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {PIROZHKI_PACKS.map((pk) => (
                  <button
                    key={pk.count}
                    type="button"
                    onClick={async () => {
                      const resp = await fetch('https://nonsensechat-web-5vve.vercel.app/api/create-payment', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ amount: pk.priceRub, pirozhki: pk.count, uid: me.uid, email: me.email || '', returnUrl: 'https://nonsensechat.ru/', description: `Покупка ${pk.count} пирожков (PC Desktop)` }),
                      });
                      const data = await resp.json().catch(() => null);
                      if (data?.confirmationUrl) desktopBridge.openExternal(data.confirmationUrl);
                      else showToast('Платёжный шлюз недоступен', undefined, 'error');
                    }}
                    style={{ padding: 12, borderRadius: 12, border: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.05)', color: appTheme.text, cursor: 'pointer' }}
                  >
                    <div style={{ fontWeight: 800, fontSize: 16 }}>🥟 {pk.count}</div>
                    <div style={{ color: '#fbbf24', fontSize: 12, fontWeight: 700, marginTop: 4 }}>{pk.priceRub} ₽</div>
                  </button>
                ))}
              </div>

              {isCreator && (
                <div style={{ padding: 12, borderRadius: 12, background: 'rgba(139,92,246,0.14)', border: '1px solid rgba(139,92,246,0.4)' }}>
                  <div style={{ color: '#c4b5fd', fontWeight: 800, fontSize: 13, marginBottom: 8 }}>⚡ Панель Создателя (Выдача пирожков)</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input type="text" placeholder="UID получателя (пусто = себе)" value={creatorTargetUid} onChange={(e) => setCreatorTargetUid(e.target.value)} style={{ flex: 1, padding: '6px 9px', borderRadius: 8, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12 }} />
                    <input type="number" value={creatorGrantAmt} onChange={(e) => setCreatorGrantAmt(e.target.value)} style={{ width: 90, padding: '6px 9px', borderRadius: 8, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12 }} />
                    <button type="button" onClick={async () => { const amt = Number(creatorGrantAmt) || 100; if (creatorTargetUid.trim()) await grantPirozhkiToUser(creatorTargetUid, amt); else await grantSelfPirozhki(amt); showToast('Начислено ⚡', `${amt} 🥟`, 'success'); }} style={{ padding: '0 12px', borderRadius: 8, border: 'none', background: '#8b5cf6', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Выдать</button>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'custom' && (
            <>
              <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13 }}>🎨 Темы профиля (Steam-витрина)</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {PROFILE_THEMES_CATALOG.map((th) => {
                  const unlocked = (me.unlockedThemes || []).includes(th.id);
                  const active = me.steamTheme === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={async () => {
                        try {
                          if (unlocked) await equipThemeAndFrame(th.id, me.steamFrame || 'none');
                          else await buyThemeOrFrame(th.id, me.steamFrame || 'none', th.cost);
                          showToast('Тема применена', th.name, 'success');
                        } catch (e: any) { showToast('Ошибка', e?.message || '', 'error'); }
                      }}
                      style={{ padding: 10, borderRadius: 12, border: `1.5px solid ${active ? th.accent : th.border}`, background: th.bg, color: '#fff', cursor: 'pointer', textAlign: 'left' }}
                    >
                      <div style={{ fontWeight: 800, fontSize: 12.5 }}>{th.name}</div>
                      <div style={{ fontSize: 11, color: th.accent, marginTop: 4 }}>{active ? '✓ Надето' : unlocked ? 'Надеть' : `${th.cost} 🥟`}</div>
                    </button>
                  );
                })}
              </div>

              <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13, marginTop: 6 }}>🖼️ Анимированные рамки аватара</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {PROFILE_FRAMES_CATALOG.map((fr) => {
                  const unlocked = (me.unlockedFrames || []).includes(fr.id);
                  const active = me.steamFrame === fr.id;
                  return (
                    <button
                      key={fr.id}
                      type="button"
                      onClick={async () => {
                        try {
                          if (unlocked) await equipThemeAndFrame(me.steamTheme || 'classic', fr.id);
                          else await buyThemeOrFrame(me.steamTheme || 'classic', fr.id, fr.cost);
                          showToast('Рамка применена', fr.name, 'success');
                        } catch (e: any) { showToast('Ошибка', e?.message || '', 'error'); }
                      }}
                      style={{ padding: 10, borderRadius: 12, border: `1.5px solid ${active ? fr.borderColor : appTheme.border}`, background: 'rgba(255,255,255,0.04)', color: appTheme.text, cursor: 'pointer', textAlign: 'left' }}
                    >
                      <div style={{ fontWeight: 800, fontSize: 12.5 }}>{fr.name}</div>
                      <div style={{ fontSize: 11, color: '#fbbf24', marginTop: 4 }}>{active ? '✓ Надето' : unlocked ? 'Надеть' : `${fr.cost} 🥟`}</div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {tab === 'prefixes' && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {PRESET_PREFIXES.map((p) => (
                  <button
                    key={p.text}
                    type="button"
                    onClick={async () => {
                      try { await buyPrefix(p.text, p.style, p.cost, `preset:${soundPresetId}`, soundPresetId); showToast('Префикс куплен!', p.text, 'success'); }
                      catch (e: any) { showToast('Ошибка', e?.message || '', 'error'); }
                    }}
                    style={{ padding: '6px 10px', borderRadius: 10, border: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.05)', color: appTheme.text, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}
                  >
                    {p.text} ({p.cost} 🥟)
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <input type="text" placeholder="Свой префикс (120 🥟)..." value={prefixTxt} onChange={(e) => setPrefixTxt(e.target.value)} style={{ flex: 1, padding: '8px 10px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
                <select value={prefixStyle} onChange={(e) => setPrefixStyle(e.target.value)} style={{ padding: '0 8px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }}>
                  {Object.entries(PREFIX_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
                <button type="button" onClick={async () => { if (!prefixTxt.trim()) return; try { await buyPrefix(prefixTxt, prefixStyle, 120, `preset:${soundPresetId}`, soundPresetId); showToast('Кастомный префикс установлен!', undefined, 'success'); } catch (e: any) { showToast('Ошибка', e?.message || '', 'error'); } }} style={{ padding: '0 14px', borderRadius: 10, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}>Купить</button>
              </div>
              <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 12.5, marginTop: 6 }}>🔊 Звук при клике на ваш префикс (проверка через Web Audio):</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                {PREFIX_SOUND_PRESETS.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => { setSoundPresetId(sp.id); soundEngine.playPrefixSound(`preset:${sp.id}`); }}
                    style={{ padding: 7, borderRadius: 9, border: `1px solid ${soundPresetId === sp.id ? appTheme.accent : appTheme.border}`, background: soundPresetId === sp.id ? appTheme.accentSoft : 'transparent', color: appTheme.text, cursor: 'pointer', fontSize: 11.5, fontWeight: 700 }}
                  >
                    {sp.icon} {sp.name}
                  </button>
                ))}
              </div>
              {me.prefix && (
                <button type="button" onClick={removeMyPrefix} style={{ alignSelf: 'flex-start', padding: '5px 12px', borderRadius: 8, border: 'none', background: 'rgba(239,68,68,0.18)', color: '#f87171', fontSize: 12, cursor: 'pointer' }}>
                  Снять текущий префикс
                </button>
              )}
            </>
          )}

          {tab === 'gift' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <select value={giftUid} onChange={(e) => setGiftUid(e.target.value)} style={{ padding: 9, borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }}>
                <option value="">Выберите получателя...</option>
                {Object.values(usersMap).filter((u) => u.uid !== me.uid).map((u) => (
                  <option key={u.uid} value={u.uid}>@{u.nick}</option>
                ))}
              </select>
              <input type="number" min={1} value={giftAmt} onChange={(e) => setGiftAmt(e.target.value)} placeholder="Количество 🥟" style={{ padding: 9, borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
              <button
                type="button"
                onClick={async () => {
                  try { await giftPirozhki(giftUid, Number(giftAmt) || 10); showToast('Пирожки подарены 🥟', undefined, 'success'); }
                  catch (e: any) { showToast('Ошибка', e?.message || '', 'error'); }
                }}
                style={{ padding: 10, borderRadius: 10, border: 'none', background: '#fbbf24', color: '#000', fontWeight: 800, cursor: 'pointer' }}
              >
                Отправить подарок
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const SettingsAndEngineModal: React.FC<{ visible: boolean; initialTab?: 'profile' | 'pc' | 'ai' | 'privacy'; onClose: () => void }> = ({
  visible,
  initialTab = 'profile',
  onClose,
}) => {
  const {
    me,
    appTheme,
    appThemeKey,
    setAppTheme,
    chatWallpaper,
    setChatWallpaper,
    chatFontSize,
    setChatFontSize,
    enterToSend,
    setEnterToSend,
    screenProtection,
    setScreenProtection,
    pinCode,
    setPinCode,
    vaultPasscode,
    setVaultPasscode,
    aiSettings,
    setAiSettings,
    quickTemplates,
    saveQuickTemplate,
    deleteQuickTemplate,
    updateMyProfile,
    savedAccounts,
    switchSavedAccount,
    logout,
    showToast,
    showDialog,
    customToastEnabled,
    setCustomToastEnabled,
    toastPosition,
    setToastPosition,
    sendTestNotification,
    updateState,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    setAutoDownloadUpdates,
  } = useApp();

  const [tab, setTab] = useState<'profile' | 'pc' | 'ai' | 'privacy'>(initialTab);
  const [nick, setNick] = useState(me?.nick || '');
  const [bio, setBio] = useState(me?.bio || '');
  const [nativeStatus, setNativeStatus] = useState<NativeDesktopStatus | null>(null);
  const [autoStart, setAutoStart] = useState(false);
  const [tplCmd, setTplCmd] = useState('');
  const [tplTxt, setTplTxt] = useState('');
  const [newPin, setNewPin] = useState(pinCode);

  useEffect(() => { setTab(initialTab); }, [initialTab]);
  useEffect(() => { if (me) { setNick(me.nick); setBio(me.bio || ''); } }, [me?.uid]);

  useEffect(() => {
    if (!visible) return;
    desktopBridge.getNativeStatus().then(setNativeStatus);
    desktopBridge.getAutoStart().then(setAutoStart);
  }, [visible, screenProtection]);

  if (!visible || !me) return null;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.62)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 690, maxWidth: '94vw', maxHeight: '88vh', background: appTheme.glassStrong, borderRadius: 22, border: `1px solid ${appTheme.border}`, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 16 }}>⚙️ Настройки NonsenseChat Desktop</span>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}><X size={18} /></button>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          {[
            { k: 'profile', l: 'Профиль и Оформление' },
            { k: 'pc', l: 'ПК Движок (C++ / Python)' },
            { k: 'ai', l: '🤖 ИИ Хаб & Шаблоны' },
            { k: 'privacy', l: '🔒 Безопасность & Аккаунты' },
          ].map((t) => (
            <button key={t.k} type="button" onClick={() => setTab(t.k as any)} style={{ flex: 1, padding: '8px', borderRadius: 10, border: 'none', fontWeight: 700, fontSize: 12, cursor: 'pointer', background: tab === t.k ? appTheme.accent : 'rgba(255,255,255,0.06)', color: tab === t.k ? '#000' : appTheme.text }}>
              {t.l}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'profile' && (
            <>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <label style={{ cursor: 'pointer' }} title="Сменить аватар">
                  <FramedAvatar uri={me.avatar} name={me.nick} size={62} frameId={me.steamFrame} />
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const d = await fileToDataUrl(f); const opt = await desktopBridge.optimizeImage(d, 'avatar'); await updateMyProfile({ avatar: opt }); showToast('Аватар обновлён', undefined, 'success'); } }} />
                </label>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <input type="text" value={nick} onChange={(e) => setNick(e.target.value)} placeholder="Юзернейм" style={{ padding: '7px 10px', borderRadius: 9, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
                  <input type="text" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="О себе..." style={{ padding: '7px 10px', borderRadius: 9, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
                </div>
                <button type="button" onClick={async () => { try { await updateMyProfile({ nick, bio }); showToast('Профиль сохранён', undefined, 'success'); } catch (e: any) { showToast('Ошибка', e?.message || '', 'error'); } }} style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}>
                  Сохранить
                </button>
              </div>

              <div style={{ fontWeight: 700, color: appTheme.text, fontSize: 13 }}>Тема интерфейса (синхронизируется с DWM Windows 11):</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                {(Object.keys(LIQUID_THEMES) as AppThemeKey[]).map((k) => (
                  <button key={k} type="button" onClick={() => setAppTheme(k)} style={{ padding: 10, borderRadius: 12, border: `1.5px solid ${appThemeKey === k ? LIQUID_THEMES[k].accent : appTheme.border}`, background: LIQUID_THEMES[k].canvas, color: LIQUID_THEMES[k].text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                    {LIQUID_THEMES[k].label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <div style={{ color: appTheme.textSub, fontSize: 12, marginBottom: 4 }}>Обои переписки:</div>
                  <select value={chatWallpaper} onChange={(e) => setChatWallpaper(e.target.value as any)} style={{ width: '100%', padding: 8, borderRadius: 9, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }}>
                    {CHAT_WALLPAPERS.map((wp) => <option key={wp.key} value={wp.key}>{wp.label}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ color: appTheme.textSub, fontSize: 12, marginBottom: 4 }}>Размер шрифта сообщений: {chatFontSize}px</div>
                  <input type="range" min={12} max={20} value={chatFontSize} onChange={(e) => setChatFontSize(Number(e.target.value))} style={{ width: '100%' }} />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: 10, background: 'rgba(255,255,255,0.04)', color: appTheme.text, fontSize: 13 }}>
                <span>Отправка по Enter (выкл — по Ctrl+Enter)</span>
                <input type="checkbox" checked={enterToSend} onChange={(e) => setEnterToSend(e.target.checked)} />
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 10, background: 'rgba(255,255,255,0.04)' }}>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: appTheme.text, fontSize: 13 }}>
                  <span>🔔 Кастомные уведомления в стиле Telegram поверх всех окон</span>
                  <input type="checkbox" checked={customToastEnabled} onChange={(e) => setCustomToastEnabled(e.target.checked)} />
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {customToastEnabled && (
                    <select
                      value={toastPosition}
                      onChange={(e) => setToastPosition(e.target.value as 'bottom-right' | 'top-right')}
                      style={{ flex: 1, padding: '6px 9px', borderRadius: 8, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12 }}
                    >
                      <option value="bottom-right">Позиция: Снизу справа</option>
                      <option value="top-right">Позиция: Сверху справа</option>
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={sendTestNotification}
                    style={{ marginLeft: customToastEnabled ? 0 : 'auto', padding: '6px 12px', borderRadius: 8, border: `1px solid ${appTheme.border}`, background: appTheme.accentSoft, color: appTheme.accent, fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                  >
                    Проверить уведомление 🔔
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'pc' && (
            <>
              <div style={{ padding: 12, borderRadius: 14, background: 'rgba(96,165,250,0.09)', border: `1px solid ${appTheme.border}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ color: appTheme.accent, fontWeight: 800, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Cpu size={15} /> Многоязычная архитектура Windows ПК
                </div>
                <div style={{ fontSize: 12, color: appTheme.text }}>
                  • <strong>TypeScript / React 18</strong> — 3-колонный UI + WebRTC звонки + Canvas фоторедактор
                </div>
                <div style={{ fontSize: 12, color: appTheme.text }}>
                  • <strong>Node.js {nativeStatus?.nodeVersion || 'v26'} / Electron {nativeStatus?.electronVersion || '33'}</strong> — Трей, Action Center, Выбор экрана, Файлы
                </div>
                <div style={{ fontSize: 12, color: nativeStatus?.gpu?.gpu_compositing === 'enabled' ? '#34d399' : '#fbbf24' }}>
                  • <strong>GPU-ускорение (Direct3D 11 ANGLE)</strong>: Compositing={nativeStatus?.gpu?.gpu_compositing || 'unknown'}, Raster={nativeStatus?.gpu?.rasterization || 'unknown'}, 2D Canvas={nativeStatus?.gpu?.canvas_oop_rasterization || nativeStatus?.gpu?.['2d_canvas'] || 'unknown'}
                </div>
                <div style={{ fontSize: 12, color: nativeStatus?.cpp?.engine ? '#34d399' : '#f87171' }}>
                  • <strong>C++17 Win32 (nc_win32.exe)</strong>: {nativeStatus?.cpp?.engine ? `Активен (PID ${nativeStatus.cpp.pid}, WinBuild ${nativeStatus.cpp.winBuild || '-'}, FocusAssist=${nativeStatus.cpp.focusAssist ?? 0}, DWM=${String(nativeStatus.cpp.dwmApi)}, ScreenGuard=${String(nativeStatus.cpp.captureProtectionApi)}, ${nativeStatus.cpp.hotkey || 'Ctrl+Alt+N'})` : nativeStatus?.cpp?.error || 'Не запущен'}
                </div>
                <div style={{ fontSize: 12, color: nativeStatus?.python?.engine ? '#34d399' : '#f87171' }}>
                  • <strong>Python 3.14 Engine (nc_engine.py)</strong>: {nativeStatus?.python?.engine ? `Активен (Кэш: ${nativeStatus.python.cachedChats} чатов / ${nativeStatus.python.cachedMessages} сообщ., FTS5 + Pillow + AES-256)` : nativeStatus?.python?.error || 'Не запущен'}
                </div>
              </div>

              <div style={{ padding: 12, borderRadius: 14, background: 'rgba(106,179,243,0.08)', border: `1px solid ${appTheme.border}`, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <RefreshCw size={14} color={appTheme.accent} /> Автообновления NonsenseChat Desktop · v{updateState.currentVersion}
                    </div>
                    <div style={{ color: updateState.status === 'error' ? '#f87171' : appTheme.textSub, fontSize: 11.5, marginTop: 2 }}>
                      {updateState.status === 'checking' && 'Проверяем наличие новой версии...'}
                      {updateState.status === 'downloading' &&
                        `Скачивание v${updateState.availableVersion}: ${updateState.progress}% (${(updateState.downloadedBytes / 1048576).toFixed(1)} МБ${updateState.totalBytes ? ` / ${(updateState.totalBytes / 1048576).toFixed(1)} МБ` : ''})`}
                      {updateState.status === 'downloaded' && `Версия v${updateState.availableVersion} загружена и готова к установке`}
                      {updateState.status === 'available' && `Доступна новая версия v${updateState.availableVersion}`}
                      {updateState.status === 'up-to-date' && 'Установлена самая свежая версия'}
                      {updateState.status === 'idle' && 'Источник: VK Cloud S3 · автопроверка каждые 2 часа'}
                      {updateState.status === 'error' && (updateState.error || 'Не удалось проверить обновление')}
                    </div>
                  </div>
                  {updateState.status === 'downloaded' ? (
                    <button
                      type="button"
                      onClick={() => installUpdate()}
                      style={{ padding: '7px 12px', borderRadius: 9, border: 'none', background: appTheme.accent, color: '#0e1621', fontWeight: 800, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' }}
                    >
                      Перезапустить и обновить
                    </button>
                  ) : updateState.status === 'available' ? (
                    <button
                      type="button"
                      onClick={() => downloadUpdate()}
                      style={{ padding: '7px 12px', borderRadius: 9, border: 'none', background: appTheme.accent, color: '#0e1621', fontWeight: 800, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' }}
                    >
                      Скачать
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={updateState.status === 'checking' || updateState.status === 'downloading'}
                      onClick={() => checkForUpdates(false)}
                      style={{ padding: '7px 12px', borderRadius: 9, border: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.06)', color: appTheme.text, fontWeight: 700, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', opacity: updateState.status === 'checking' || updateState.status === 'downloading' ? 0.6 : 1 }}
                    >
                      Проверить
                    </button>
                  )}
                </div>

                {updateState.status === 'downloading' && (
                  <div style={{ width: '100%', height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.max(4, updateState.progress)}%`, height: '100%', background: appTheme.accent, transition: 'width 0.15s ease' }} />
                  </div>
                )}

                {updateState.notes && (updateState.status === 'available' || updateState.status === 'downloading' || updateState.status === 'downloaded') && (
                  <div style={{ fontSize: 11.5, color: appTheme.textSub, background: 'rgba(0,0,0,0.2)', borderRadius: 8, padding: '6px 9px', maxHeight: 72, overflowY: 'auto', whiteSpace: 'pre-wrap' }}>
                    {updateState.notes}
                  </div>
                )}

                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, color: appTheme.text, cursor: 'pointer' }}>
                  <span>Автоматически скачивать обновления в фоне</span>
                  <input type="checkbox" checked={updateState.autoDownload} onChange={(e) => setAutoDownloadUpdates(e.target.checked)} />
                </label>
              </div>

              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 10, background: 'rgba(255,255,255,0.04)', color: appTheme.text, fontSize: 13 }}>
                <span>🛡️ Защита окна от захвата/скриншотов (C++ SetWindowDisplayAffinity)</span>
                <input type="checkbox" checked={screenProtection} onChange={(e) => setScreenProtection(e.target.checked)} />
              </label>

              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 10, background: 'rgba(255,255,255,0.04)', color: appTheme.text, fontSize: 13 }}>
                <span>🚀 Запускать NonsenseChat свернутым при старте Windows</span>
                <input type="checkbox" checked={autoStart} onChange={async (e) => setAutoStart(await desktopBridge.setAutoStart(e.target.checked))} />
              </label>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 10, borderRadius: 10, background: 'rgba(255,255,255,0.04)' }}>
                <span style={{ color: appTheme.text, fontSize: 13 }}>⌨️ Глобальный хоткей показа/скрытия окна</span>
                <select
                  value={nativeStatus?.cpp?.hotkey || 'Ctrl+Alt+N'}
                  onChange={async (e) => {
                    const map: Record<string, { mods: number; vk: number; label: string }> = {
                      'Ctrl+Alt+N': { mods: 3, vk: 78, label: 'Ctrl+Alt+N' },
                      'Ctrl+Alt+M': { mods: 3, vk: 77, label: 'Ctrl+Alt+M' },
                      'Ctrl+Alt+Shift+K': { mods: 7, vk: 75, label: 'Ctrl+Alt+Shift+K' },
                    };
                    const cfg = map[e.target.value];
                    if (!cfg) return;
                    const res = await desktopBridge.setHotkey(cfg);
                    if (res?.registered) {
                      setNativeStatus(await desktopBridge.getNativeStatus());
                      showToast('Хоткей обновлён', cfg.label, 'success');
                    } else {
                      showToast('Хоткей занят', res?.error || 'Комбинация используется другой программой', 'error');
                    }
                  }}
                  style={{ padding: '5px 9px', borderRadius: 8, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12 }}
                >
                  <option value="Ctrl+Alt+N">Ctrl + Alt + N</option>
                  <option value="Ctrl+Alt+M">Ctrl + Alt + M</option>
                  <option value="Ctrl+Alt+Shift+K">Ctrl + Alt + Shift + K</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={async () => {
                    const pwd = window.prompt('Введите пароль расшифровки .ncvault:');
                    if (!pwd) return;
                    try {
                      const data = await desktopBridge.importEncryptedChat(pwd);
                      if (!data?.canceled) {
                        showDialog({
                          title: `🔓 ${data.chatName || 'Архив'} (${data.messages?.length || 0} сообщ.)`,
                          message: (data.messages || []).slice(-12).map((m: any) => `${m.author}: ${m.text}`).join('\n') || 'Пусто',
                        });
                      }
                    } catch (e: any) { showToast('Ошибка расшифровки', e?.message || '', 'error'); }
                  }}
                  style={{ flex: 1, padding: 9, borderRadius: 10, border: `1px solid ${appTheme.border}`, background: 'rgba(96,165,250,0.14)', color: appTheme.accent, fontWeight: 700, cursor: 'pointer', fontSize: 12.5 }}
                >
                  🔓 Расшифровать .ncvault архив (Python AES-256)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const pr = await desktopBridge.pruneCache();
                    setNativeStatus(await desktopBridge.getNativeStatus());
                    showToast('LRU-очистка выполнена', `Удалено сообщений: ${pr.deletedMessages}, медиа: ${pr.evictedMediaFiles}`, 'success');
                  }}
                  style={{ padding: '9px 12px', borderRadius: 10, border: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.06)', color: appTheme.text, fontWeight: 700, cursor: 'pointer', fontSize: 12.5 }}
                >
                  LRU-сжатие
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await desktopBridge.clearLocalCache();
                    setNativeStatus(await desktopBridge.getNativeStatus());
                    showToast('Кэш SQLite очищен', undefined, 'success');
                  }}
                  style={{ padding: '9px 14px', borderRadius: 10, border: 'none', background: 'rgba(239,68,68,0.18)', color: '#f87171', fontWeight: 700, cursor: 'pointer', fontSize: 12.5 }}
                >
                  Очистить кэш DB
                </button>
              </div>
            </>
          )}

          {tab === 'ai' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <select value={aiSettings.activeProvider} onChange={(e) => setAiSettings({ ...aiSettings, activeProvider: e.target.value as AiProviderKey })} style={{ padding: 8, borderRadius: 9, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }}>
                  <option value="gemini">Gemini</option>
                  <option value="openai">OpenAI ChatGPT</option>
                  <option value="claude">Anthropic Claude</option>
                  <option value="deepseek">DeepSeek</option>
                  <option value="grok">xAI Grok</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="custom">Custom / Local Ollama</option>
                </select>
                <input type="text" placeholder="API-ключ активного провайдера" value={(aiSettings as any)[`${aiSettings.activeProvider}Key`] || ''} onChange={(e) => setAiSettings({ ...aiSettings, [`${aiSettings.activeProvider}Key`]: e.target.value })} style={{ padding: 8, borderRadius: 9, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
              </div>
              <textarea rows={2} value={aiSettings.systemPrompt} onChange={(e) => setAiSettings({ ...aiSettings, systemPrompt: e.target.value })} placeholder="Системный промпт ИИ..." style={{ padding: 8, borderRadius: 9, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12 }} />

              <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13 }}>⚡ Быстрые шаблоны (/команда в поле ввода):</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <input type="text" placeholder="команда" value={tplCmd} onChange={(e) => setTplCmd(e.target.value)} style={{ width: 120, padding: '6px 9px', borderRadius: 8, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
                <input type="text" placeholder="Текст подстановки..." value={tplTxt} onChange={(e) => setTplTxt(e.target.value)} style={{ flex: 1, padding: '6px 9px', borderRadius: 8, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
                <button type="button" onClick={() => { saveQuickTemplate(tplCmd, tplTxt); setTplCmd(''); setTplTxt(''); }} style={{ padding: '0 12px', borderRadius: 8, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}>+</button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {quickTemplates.map((t) => (
                  <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.04)', fontSize: 12, color: appTheme.text }}>
                    <span><strong>/{t.cmd}</strong> — {t.text}</span>
                    <button type="button" onClick={() => deleteQuickTemplate(t.id)} style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer' }}><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'privacy' && (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="password" placeholder="PIN-код блокировки приложения (пусто = выкл)" value={newPin} onChange={(e) => setNewPin(e.target.value)} style={{ flex: 1, padding: 9, borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
                <button type="button" onClick={() => { setPinCode(newPin.trim()); showToast(newPin.trim() ? 'PIN установлен 🔒' : 'PIN отключён', undefined, 'success'); }} style={{ padding: '9px 14px', borderRadius: 10, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}>
                  Сохранить PIN
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ color: appTheme.textSub, fontSize: 12.5 }}>Код Секретного сейфа:</span>
                <input type="text" value={vaultPasscode} onChange={(e) => setVaultPasscode(e.target.value)} style={{ width: 120, padding: '6px 10px', borderRadius: 8, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
              </div>

              <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13 }}>👥 Сохранённые аккаунты (быстрое переключение):</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {savedAccounts.map((acc) => (
                  <div key={acc.uid} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', borderRadius: 10, background: 'rgba(255,255,255,0.04)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FramedAvatar uri={acc.avatar} name={acc.nick} size={32} />
                      <div>
                        <div style={{ color: appTheme.text, fontSize: 13, fontWeight: 700 }}>@{acc.nick}</div>
                        <div style={{ color: appTheme.textSub, fontSize: 11 }}>{acc.email}</div>
                      </div>
                    </div>
                    {acc.uid === me.uid ? (
                      <span style={{ color: '#34d399', fontSize: 11.5, fontWeight: 700 }}>Текущий</span>
                    ) : (
                      <button type="button" onClick={() => switchSavedAccount(acc).catch((e) => showToast('Ошибка', e?.message, 'error'))} style={{ padding: '5px 10px', borderRadius: 8, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 700, cursor: 'pointer', fontSize: 11.5 }}>Переключиться</button>
                    )}
                  </div>
                ))}
              </div>

              <button type="button" onClick={() => { onClose(); logout(); }} style={{ marginTop: 6, padding: 10, borderRadius: 10, border: 'none', background: 'rgba(239,68,68,0.2)', color: '#f87171', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <LogOut size={15} /> Выйти из аккаунта
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const UserProfileModal: React.FC<{ user: UserProfile | null; onClose: () => void }> = ({ user, onClose }) => {
  const { me, appTheme, openOrCreateDm, setActiveChatId, startCall, showToast } = useApp();
  const [comments, setComments] = useState<any[]>([]);
  const [cmt, setCmt] = useState('');

  useEffect(() => {
    if (!user?.uid) return;
    return onValue(ref(rtdb, `users/${user.uid}/steam_comments`), (snap) => {
      const val = snap.val() || {};
      setComments(Object.keys(val).map((k) => ({ id: k, ...val[k] })).sort((a, b) => (b.at || 0) - (a.at || 0)));
    });
  }, [user?.uid]);

  if (!user) return null;
  const th = PROFILE_THEMES_CATALOG.find((t) => t.id === user.steamTheme) || PROFILE_THEMES_CATALOG[0];

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 1320, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 420, maxHeight: '84vh', background: th.card, borderRadius: 22, border: `1.5px solid ${th.border}`, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <FramedAvatar uri={user.avatar} name={user.nick} size={64} frameId={user.steamFrame} online={user.online} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: '#fff', fontWeight: 800, fontSize: 17 }}>@{user.nick}</span>
                <SpecialBadges user={user} large />
              </div>
              {user.prefix && <div style={{ marginTop: 4 }}><PrefixBadge text={user.prefix} styleKey={user.prefixStyle} soundUrl={user.prefixSound} /></div>}
              {user.bio && <div style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12, marginTop: 6 }}>{user.bio}</div>}
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={18} /></button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={async () => { const c = await openOrCreateDm(user.uid); if (c) setActiveChatId(c.id); onClose(); }}
            style={{ flex: 1, padding: 9, borderRadius: 10, border: 'none', background: th.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}
          >
            Написать
          </button>
          <button
            type="button"
            onClick={() => { onClose(); startCall({ uid: user.uid, nick: user.nick, avatar: user.avatar, isVideo: false }); }}
            style={{ flex: 1, padding: 9, borderRadius: 10, border: `1px solid ${th.border}`, background: 'rgba(255,255,255,0.08)', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
          >
            Позвонить
          </button>
        </div>

        <div style={{ borderTop: `1px solid ${th.border}`, paddingTop: 10, flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', gap: 8 }}>
          <div style={{ color: th.accent, fontWeight: 800, fontSize: 12.5 }}>💬 Отзывы на стене профиля ({comments.length})</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input type="text" placeholder="Оставить комментарий на стене..." value={cmt} onChange={(e) => setCmt(e.target.value)} style={{ flex: 1, padding: '7px 10px', borderRadius: 9, background: 'rgba(0,0,0,0.35)', border: `1px solid ${th.border}`, color: '#fff', fontSize: 12 }} />
            <button type="button" onClick={async () => { if (!me || !cmt.trim()) return; await set(push(ref(rtdb, `users/${user.uid}/steam_comments`)), { uid: me.uid, author: me.nick, text: cmt.trim(), at: Date.now() }); setCmt(''); showToast('Комментарий добавлен', undefined, 'success'); }} style={{ padding: '0 12px', borderRadius: 9, border: 'none', background: th.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}>+</button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {comments.map((cm) => (
              <div key={cm.id} style={{ padding: '7px 10px', borderRadius: 10, background: 'rgba(0,0,0,0.28)', fontSize: 12.5, color: '#f1f5f9' }}>
                <strong style={{ color: th.accent }}>@{cm.author}:</strong> {cm.text}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const MediaLightbox: React.FC<{ url: string; onClose: () => void }> = ({ url, onClose }) => {
  const { showToast } = useApp();
  const [zoom, setZoom] = useState(1);

  if (!url) return null;

  return (
    <div
      onClick={onClose}
      onWheel={(e) => setZoom((z) => Math.max(0.5, Math.min(4, z + (e.deltaY < 0 ? 0.2 : -0.2))))}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.9)', zIndex: 1450, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ position: 'fixed', top: 44, right: 24, display: 'flex', gap: 8 }}>
        <button type="button" onClick={() => setZoom((z) => Math.min(4, z + 0.4))} style={{ padding: 8, borderRadius: 10, border: 'none', background: 'rgba(255,255,255,0.14)', color: '#fff', cursor: 'pointer' }}><ZoomIn size={17} /></button>
        <button type="button" onClick={() => setZoom((z) => Math.max(0.5, z - 0.4))} style={{ padding: 8, borderRadius: 10, border: 'none', background: 'rgba(255,255,255,0.14)', color: '#fff', cursor: 'pointer' }}><ZoomOut size={17} /></button>
        <button type="button" onClick={async () => { const ok = await desktopBridge.copyImageDataUrl(url); showToast(ok ? 'Картинка скопирована в буфер' : 'Не удалось скопировать', undefined, 'info'); }} style={{ padding: 8, borderRadius: 10, border: 'none', background: 'rgba(255,255,255,0.14)', color: '#fff', cursor: 'pointer' }}><Copy size={17} /></button>
        <button type="button" onClick={() => desktopBridge.saveFile({ dataUrl: url.startsWith('data:') ? url : undefined, url: url.startsWith('http') ? url : undefined, fileName: `image_${Date.now()}.jpg` })} style={{ padding: 8, borderRadius: 10, border: 'none', background: 'rgba(255,255,255,0.14)', color: '#fff', cursor: 'pointer' }}><Download size={17} /></button>
        <button type="button" onClick={onClose} style={{ padding: 8, borderRadius: 10, border: 'none', background: '#ef4444', color: '#fff', cursor: 'pointer' }}><X size={17} /></button>
      </div>
      <img src={url} alt="" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '88vw', maxHeight: '84vh', transform: `scale(${zoom})`, transition: 'transform 0.12s', borderRadius: 8 }} />
    </div>
  );
};

export const PinLockOverlay: React.FC = () => {
  const { isLockedByPin, unlockWithPin, appTheme, showToast } = useApp();
  const [val, setVal] = useState('');
  if (!isLockedByPin) return null;

  return (
    <div style={{ position: 'fixed', inset: 0, background: appTheme.canvas, zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 320, background: appTheme.glassStrong, borderRadius: 22, padding: 24, border: `1px solid ${appTheme.border}`, textAlign: 'center' }}>
        <Lock size={34} color={appTheme.accent} style={{ margin: '0 auto 10px' }} />
        <div style={{ color: appTheme.text, fontWeight: 800, fontSize: 16, marginBottom: 12 }}>NonsenseChat заблокирован</div>
        <input
          type="password"
          autoFocus
          placeholder="Введите PIN-код..."
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (!unlockWithPin(val)) showToast('Неверный PIN-код', undefined, 'error');
              else setVal('');
            }
          }}
          style={{ width: '100%', padding: 10, borderRadius: 11, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, textAlign: 'center', fontSize: 16, marginBottom: 12 }}
        />
        <button
          type="button"
          onClick={() => {
            if (!unlockWithPin(val)) showToast('Неверный PIN-код', undefined, 'error');
            else setVal('');
          }}
          style={{ width: '100%', padding: 10, borderRadius: 11, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}
        >
          Разблокировать
        </button>
      </div>
    </div>
  );
};
