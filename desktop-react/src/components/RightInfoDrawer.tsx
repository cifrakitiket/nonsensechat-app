import React, { useEffect, useMemo, useState } from 'react';
import { onValue, push, ref, remove, set, update } from 'firebase/database';
import { Copy, Link2, Send, Shield, Users, X, Zap } from 'lucide-react';
import { rtdb } from '@/services/firebase';
import { useApp } from '@/context/AppContext';
import { ChatItem, MessageItem, UserProfile } from '@/types';
import { FramedAvatar, PrefixBadge, SpecialBadges } from './AvatarView';
import { formatLastSeen, formatTime, toArray } from '@/utils/formatters';
import { desktopBridge } from '@/services/desktopBridge';

export type RightDrawerMode = 'info' | 'admin' | 'comments' | null;

interface RightInfoDrawerProps {
  mode: RightDrawerMode;
  chat: ChatItem | null;
  partner?: UserProfile;
  messages: MessageItem[];
  commentPost: MessageItem | null;
  onClose: () => void;
  onOpenLightbox: (url: string) => void;
  onOpenUserProfile: (u: UserProfile) => void;
  overlay?: boolean;
}

export const RightInfoDrawer: React.FC<RightInfoDrawerProps> = ({
  mode,
  chat,
  partner,
  messages,
  commentPost,
  onClose,
  onOpenLightbox,
  onOpenUserProfile,
  overlay = false,
}) => {
  const {
    me,
    usersMap,
    appTheme,
    personalNotes,
    setPersonalNote,
    toggleBlockUser,
    boostChannelWithPirozhki,
    showToast,
  } = useApp();

  const [mediaTab, setMediaTab] = useState<'media' | 'files' | 'audio' | 'links'>('media');
  const [noteDraft, setNoteDraft] = useState('');
  const [comments, setComments] = useState<any[]>([]);
  const [commentText, setCommentText] = useState('');
  const [newTopicName, setNewTopicName] = useState('');

  useEffect(() => {
    if (partner?.uid) setNoteDraft(personalNotes[partner.uid] || '');
  }, [partner?.uid, personalNotes]);

  useEffect(() => {
    if (mode !== 'comments' || !chat?.id || !commentPost?.id) return;
    const cRef = ref(rtdb, `messages/${chat.id}/${commentPost.id}/comments`);
    return onValue(cRef, (snap) => {
      const val = snap.val() || {};
      const list = Object.keys(val).map((k) => ({ id: k, ...val[k] })).sort((a, b) => (a.at || 0) - (b.at || 0));
      setComments(list);
    });
  }, [mode, chat?.id, commentPost?.id]);

  const shared = useMemo(() => {
    const media = messages.filter(
      (m) =>
        ((m.type === 'photo' || m.type === 'image' || m.type === 'gif') && m.photoUrl) ||
        ((m.type === 'video_note' || m.type === 'round' || m.type === 'circle') && m.coverUrl)
    );
    const files = messages.filter((m) => m.type === 'file' && m.fileUrl);
    const audio = messages.filter((m) => (m.type === 'voice' || m.type === 'music') && (m.audioUrl || m.voiceUrl));
    const links: Array<{ id: string; url: string; at: number }> = [];
    messages.forEach((m) => {
      const matches = String(m.text || '').match(/https?:\/\/[^\s<>"']+/gi) || [];
      matches.forEach((url) => links.push({ id: `${m.id}_${url}`, url, at: m._atMs || m.at || 0 }));
    });
    return { media, files, audio, links };
  }, [messages]);

  if (!mode || !chat) return null;

  const isGroupOrChannel = chat.type === 'group' || chat.type === 'channel';
  const admins = toArray<string>(chat.admins);
  const isOwner = chat.owner === me?.uid;
  const isAdmin = isOwner || admins.includes(me?.uid || '');

  const handleSendComment = async () => {
    if (!me || !chat?.id || !commentPost?.id || !commentText.trim()) return;
    await set(push(ref(rtdb, `messages/${chat.id}/${commentPost.id}/comments`)), {
      uid: me.uid,
      author: me.nick,
      avatar: me.avatar || '',
      text: commentText.trim(),
      at: Date.now(),
    });
    setCommentText('');
  };

  const handleCreateInvite = async () => {
    if (!me || !chat?.id) return;
    const code = Math.random().toString(36).slice(2, 10);
    const payload = { code, chatId: chat.id, creatorUid: me.uid, createdAt: Date.now(), usedCount: 0, maxUses: 0, requireApproval: false };
    await set(ref(rtdb, `chat_invites/${code}`), payload);
    await set(ref(rtdb, `chats/${chat.id}/invites/${code}`), payload);
    const link = `https://nonsensechat.ru/join/${code}`;
    desktopBridge.copyText(link);
    showToast('Ссылка создана и скопирована', link, 'success');
  };

  return (
    <div
      style={{
        width: overlay ? 320 : 300,
        minWidth: overlay ? 300 : 292,
        background: overlay ? appTheme.glassStrong : appTheme.glass,
        borderLeft: `1px solid ${appTheme.border}`,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        ...(overlay
          ? {
              position: 'absolute' as const,
              top: 0,
              right: 0,
              bottom: 0,
              zIndex: 420,
              boxShadow: '-10px 0 32px rgba(0,0,0,0.48)',
              backdropFilter: 'blur(20px)',
            }
          : {}),
      }}
    >
      <div style={{ padding: '12px 14px', borderBottom: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 14 }}>
          {mode === 'comments' ? '💬 Комментарии' : mode === 'admin' ? '🛡️ Управление чатом' : 'Информация'}
        </span>
        <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
          <X size={18} />
        </button>
      </div>

      {mode === 'comments' && commentPost ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: 12, borderBottom: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.03)', fontSize: 12.5, color: appTheme.text }}>
            <div style={{ color: appTheme.accent, fontWeight: 700, marginBottom: 4 }}>Пост канала</div>
            {commentPost.text || 'Медиа-пост'}
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {comments.map((cm) => (
              <div key={cm.id} style={{ padding: '8px 10px', borderRadius: 12, background: 'rgba(255,255,255,0.05)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: appTheme.accent, fontWeight: 700 }}>
                  <span>@{cm.author}</span>
                  <span style={{ color: appTheme.textSub }}>{formatTime(cm.at)}</span>
                </div>
                <div style={{ color: appTheme.text, fontSize: 13, marginTop: 3 }}>{cm.text}</div>
              </div>
            ))}
          </div>
          <div style={{ padding: 10, borderTop: `1px solid ${appTheme.border}`, display: 'flex', gap: 6 }}>
            <input
              type="text"
              placeholder="Написать комментарий..."
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSendComment(); }}
              style={{ flex: 1, padding: '8px 10px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12.5 }}
            />
            <button type="button" onClick={handleSendComment} style={{ border: 'none', borderRadius: 10, background: appTheme.accent, color: '#000', padding: '0 12px', cursor: 'pointer' }}>
              <Send size={14} />
            </button>
          </div>
        </div>
      ) : mode === 'admin' && isGroupOrChannel ? (
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12.5, color: appTheme.textSub }}>{chat.desc || 'Настройки группы/канала'}</div>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleCreateInvite}
                style={{ padding: 9, borderRadius: 11, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              >
                <Link2 size={14} /> Создать инвайт-ссылку
              </button>

              <div style={{ padding: 10, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: `1px solid ${appTheme.border}` }}>
                <div style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>🐢 Медленный режим</div>
                <div style={{ display: 'flex', gap: 5 }}>
                  {[0, 5, 15, 60].map((sec) => (
                    <button
                      type="button"
                      key={sec}
                      onClick={() => update(ref(rtdb, `chats/${chat.id}`), { slowModeSec: sec })}
                      style={{
                        flex: 1, padding: '5px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 11, fontWeight: 700,
                        background: (chat.slowModeSec || 0) === sec ? appTheme.accent : 'rgba(255,255,255,0.08)',
                        color: (chat.slowModeSec || 0) === sec ? '#000' : appTheme.text,
                      }}
                    >
                      {sec === 0 ? 'Выкл' : `${sec}с`}
                    </button>
                  ))}
                </div>
              </div>

              {chat.type === 'group' && (
                <div style={{ padding: 10, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: `1px solid ${appTheme.border}` }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: appTheme.text, fontSize: 12.5, fontWeight: 700 }}>
                    <span>💬 Форум (Топики)</span>
                    <input
                      type="checkbox"
                      checked={!!chat.topicsEnabled}
                      onChange={(e) => update(ref(rtdb, `chats/${chat.id}`), { topicsEnabled: e.target.checked })}
                    />
                  </label>
                  {chat.topicsEnabled && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                      <input
                        type="text"
                        placeholder="Новый топик..."
                        value={newTopicName}
                        onChange={(e) => setNewTopicName(e.target.value)}
                        style={{ flex: 1, padding: '6px 9px', borderRadius: 8, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12 }}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!newTopicName.trim()) return;
                          await set(push(ref(rtdb, `chats/${chat.id}/topics`)), { title: newTopicName.trim(), icon: '💬', createdAt: Date.now() });
                          setNewTopicName('');
                        }}
                        style={{ border: 'none', borderRadius: 8, background: appTheme.accent, color: '#000', padding: '0 10px', fontWeight: 700, cursor: 'pointer' }}
                      >+</button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          <div>
            <div style={{ color: appTheme.textSub, fontSize: 11.5, fontWeight: 700, marginBottom: 6 }}>
              УЧАСТНИКИ ({(chat.members || []).length})
            </div>
            {(chat.members || []).map((uid) => {
              const u = usersMap[uid];
              const isMemberAdm = chat.owner === uid || admins.includes(uid);
              return (
                <div
                  key={uid}
                  onClick={() => u && onOpenUserProfile(u)}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px', cursor: u ? 'pointer' : 'default' }}
                >
                  <FramedAvatar uri={u?.avatar} name={u?.nick || uid} size={32} frameId={u?.steamFrame} online={u?.online} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700 }}>{u?.nick || uid.slice(0, 8)}</div>
                    {isMemberAdm && <div style={{ color: appTheme.accent, fontSize: 10.5 }}>Администратор</div>}
                  </div>
                  {isOwner && uid !== me?.uid && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = admins.includes(uid) ? admins.filter((x) => x !== uid) : [...admins, uid];
                        update(ref(rtdb, `chats/${chat.id}`), { admins: next });
                      }}
                      style={{ background: 'rgba(255,255,255,0.08)', border: 'none', color: appTheme.textSub, borderRadius: 7, padding: '3px 7px', fontSize: 10.5, cursor: 'pointer' }}
                    >
                      <Shield size={11} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 6 }}>
            <FramedAvatar
              uri={partner?.avatar || chat.avatar}
              name={partner?.nick || chat.name || 'Чат'}
              size={72}
              frameId={partner?.steamFrame}
              online={!!partner?.online}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
              <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 16 }}>
                {partner?.nick || chat.name || 'Чат'}
              </span>
              {partner && <SpecialBadges user={partner} large />}
              {partner?.prefix && <PrefixBadge text={partner.prefix} styleKey={partner.prefixStyle} soundUrl={partner.prefixSound} />}
            </div>
            <div style={{ color: appTheme.textSub, fontSize: 12 }}>
              {partner
                ? partner.online ? 'в сети' : formatLastSeen(partner.lastSeen)
                : `${(chat.members || []).length} участн.`}
            </div>
            {(partner?.bio || chat.desc) && (
              <div style={{ color: appTheme.text, fontSize: 12.5, background: 'rgba(255,255,255,0.04)', padding: '8px 10px', borderRadius: 10, width: '100%' }}>
                {partner?.bio || chat.desc}
              </div>
            )}
          </div>

          {partner && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderRadius: 10, background: 'rgba(255,255,255,0.04)' }}>
                <span style={{ color: appTheme.textSub, fontSize: 12 }}>@{partner.nick}</span>
                <button
                  type="button"
                  onClick={() => { desktopBridge.copyText(`@${partner.nick}`); showToast('Юзернейм скопирован', undefined, 'success'); }}
                  style={{ background: 'transparent', border: 'none', color: appTheme.accent, cursor: 'pointer' }}
                >
                  <Copy size={14} />
                </button>
              </div>
              <div>
                <div style={{ color: appTheme.textSub, fontSize: 11, fontWeight: 700, marginBottom: 4 }}>ЛИЧНАЯ ЗАМЕТКА О КОНТАКТЕ</div>
                <textarea
                  rows={2}
                  value={noteDraft}
                  onChange={(e) => {
                    setNoteDraft(e.target.value);
                    setPersonalNote(partner.uid, e.target.value);
                  }}
                  placeholder="Только для вас..."
                  style={{ width: '100%', padding: 8, borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12 }}
                />
              </div>
              <button
                type="button"
                onClick={() => toggleBlockUser(partner.uid)}
                style={{
                  padding: 8, borderRadius: 10, border: '1px solid rgba(239,68,68,0.4)',
                  background: (me?.blockedUids || []).includes(partner.uid) ? 'rgba(239,68,68,0.22)' : 'transparent',
                  color: '#f87171', fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
                }}
              >
                {(me?.blockedUids || []).includes(partner.uid) ? 'Разблокировать пользователя' : 'Заблокировать пользователя'}
              </button>
            </>
          )}

          {chat.type === 'channel' && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await boostChannelWithPirozhki(chat.id, 25);
                  showToast('Канал забущен ⚡', '+1 голос (25 🥟)', 'success');
                } catch (e: any) {
                  showToast('Ошибка буста', e?.message || '', 'error');
                }
              }}
              style={{
                padding: 9, borderRadius: 11, border: 'none', background: 'rgba(251,191,36,0.2)',
                color: '#fbbf24', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}
            >
              <Zap size={15} /> Буст канала (25 🥟 · Ур.{Math.floor((Number(chat.boostCount) || 0) / 3) + 1})
            </button>
          )}

          {/* Shared Media Tabs */}
          <div>
            <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
              {[
                { k: 'media', l: `Фото (${shared.media.length})` },
                { k: 'files', l: `Файлы (${shared.files.length})` },
                { k: 'audio', l: `Аудио (${shared.audio.length})` },
                { k: 'links', l: `Ссылки (${shared.links.length})` },
              ].map((t) => (
                <button
                  type="button"
                  key={t.k}
                  onClick={() => setMediaTab(t.k as any)}
                  style={{
                    flex: 1, padding: '5px 4px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 10.5, fontWeight: 700,
                    background: mediaTab === t.k ? appTheme.accentSoft : 'transparent',
                    color: mediaTab === t.k ? appTheme.accent : appTheme.textSub,
                  }}
                >
                  {t.l}
                </button>
              ))}
            </div>

            {mediaTab === 'media' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                {shared.media.map((m) => {
                  const previewSrc = m.photoUrl || m.coverUrl;
                  return (
                    <img
                      key={m.id}
                      src={previewSrc}
                      alt=""
                      onClick={() => previewSrc && onOpenLightbox(previewSrc)}
                      style={{ width: '100%', height: 78, objectFit: 'cover', borderRadius: 8, cursor: 'pointer' }}
                    />
                  );
                })}
              </div>
            )}
            {mediaTab === 'files' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {shared.files.map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    onClick={() => desktopBridge.saveFile({ dataUrl: m.fileUrl, fileName: m.fileName || 'file' })}
                    style={{ padding: '7px 9px', borderRadius: 9, background: 'rgba(255,255,255,0.05)', border: 'none', color: appTheme.text, fontSize: 12, textAlign: 'left', cursor: 'pointer' }}
                  >
                    📎 {m.fileName || 'Файл'}
                  </button>
                ))}
              </div>
            )}
            {mediaTab === 'links' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {shared.links.map((lk) => (
                  <button
                    type="button"
                    key={lk.id}
                    onClick={() => desktopBridge.openExternal(lk.url)}
                    style={{ padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.04)', border: 'none', color: appTheme.accent, fontSize: 11.5, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer' }}
                  >
                    {lk.url}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
