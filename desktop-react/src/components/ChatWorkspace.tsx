import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onValue, push, ref, remove, set, update } from 'firebase/database';
import {
  ArrowUp,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronRight,
  Copy,
  CornerUpRight,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FolderArchive,
  Forward,
  Globe,
  Image as ImageIcon,
  Languages,
  Lock,
  Mic,
  MoreVertical,
  Paperclip,
  Pause,
  Phone,
  Pin,
  Play,
  Scissors,
  Search,
  Send,
  Smile,
  Sparkles,
  Square,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { rtdb } from '@/services/firebase';
import { useApp } from '@/context/AppContext';
import { EMOJI_SHORTCODES, QUICK_REACTIONS } from '@/constants/catalogs';
import { ChatItem, MessageItem, UserProfile } from '@/types';
import {
  compressImageFile,
  decodeMsgText,
  fileToDataUrl,
  formatBytes,
  formatDateBadge,
  formatDuration,
  formatLastSeen,
  formatTime,
  toArray,
} from '@/utils/formatters';
import { evalInlineMath } from '@/utils/inlineCalc';
import { FramedAvatar, PrefixBadge, SpecialBadges } from './AvatarView';
import { FormattedMessageText } from './FormattedMessageText';
import { EmojiStickerDrawer } from './EmojiStickerDrawer';
import { StickerPackPreviewModal } from './StickerPackPreviewModal';
import { PhotoEditorModal, PhotoSendMeta } from './PhotoEditorModal';
import { AttachSheetModal } from './AttachSheetModal';
import { GroupVoiceRoomBanner } from './CallsAndVoiceOverlay';
import { RightDrawerMode } from './RightInfoDrawer';
import { desktopBridge } from '@/services/desktopBridge';

interface ChatWorkspaceProps {
  chat: ChatItem | null;
  onOpenUserProfile: (u: UserProfile) => void;
  rightDrawerMode: RightDrawerMode;
  onChangeRightDrawer: (mode: RightDrawerMode, commentPost?: MessageItem | null) => void;
  onOpenLightbox: (url: string) => void;
  onMessagesChange: (msgs: MessageItem[]) => void;
  onOpenAiSettings: () => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  chat,
  onOpenUserProfile,
  rightDrawerMode,
  onChangeRightDrawer,
  onOpenLightbox,
  onMessagesChange,
  onOpenAiSettings,
}) => {
  const {
    me,
    chats,
    usersMap,
    appTheme,
    chatWallpaper,
    chatFontSize,
    enterToSend,
    drafts,
    setDraft,
    setActiveChatId,
    quickTemplates,
    recentCustomEmojis,
    customEmojiMap,
    startCall,
    callAiHubProvider,
    unlockPaidPostWithPirozhki,
    globalAudioTrack,
    globalAudioPlaying,
    playGlobalAudio,
    toggleGlobalAudioPause,
    chatSoundTones,
    setChatSoundTone,
    showToast,
    showDialog,
  } = useApp();

  const chatId = chat?.id || '';
  const isSaved = chat?.type === 'saved' || chatId.startsWith('fav_');
  const isAiHub = chat?.type === 'ai_hub' || chatId.startsWith('aihub_');
  const partnerUid = !isSaved && !isAiHub && chat?.type === 'dm' && me ? (chat.members || []).find((m) => m !== me.uid) : undefined;
  const partner = partnerUid ? usersMap[partnerUid] : undefined;
  const displayName = isSaved ? 'Избранное' : isAiHub ? '🤖 ИИ Хаб' : partner?.nick || chat?.name || 'Чат';

  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [text, setText] = useState('');
  const [partnerTyping, setPartnerTyping] = useState<'typing' | 'recording' | null>(null);
  const [replyTo, setReplyTo] = useState<{ id: string; author: string; text: string; quote?: string } | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Search inside chat
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activePinIdx, setActivePinIdx] = useState(0);
  const [activeTopicId, setActiveTopicId] = useState('all');
  const [savedTagFilter, setSavedTagFilter] = useState('all');

  // Popovers & Context Menus (all non-dimming Telegram style)
  const [showEmojiDrawer, setShowEmojiDrawer] = useState(false);
  const [showAttachModal, setShowAttachModal] = useState(false);
  const [photoEditorUrl, setPhotoEditorUrl] = useState('');
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [msgCtxMenu, setMsgCtxMenu] = useState<{ msg: MessageItem; x: number; y: number } | null>(null);
  const [sendCtxMenu, setSendCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [chatCtxMenu, setChatCtxMenu] = useState<{ x: number; y: number } | null>(null);

  // Extras
  const [forwardMsg, setForwardMsg] = useState<MessageItem | null>(null);
  const [hideFwdAuthor, setHideFwdAuthor] = useState(false);
  const [quoteModalMsg, setQuoteModalMsg] = useState<MessageItem | null>(null);
  const [quoteText, setQuoteText] = useState('');
  const [reactionsDetailMsg, setReactionsDetailMsg] = useState<MessageItem | null>(null);
  const [scheduledMsgs, setScheduledMsgs] = useState<any[]>([]);
  const [showSchedList, setShowSchedList] = useState(false);
  const [translationsMap, setTranslationsMap] = useState<Record<string, string>>({});
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});
  const [transcriptsMap, setTranscriptsMap] = useState<Record<string, string>>({});
  const [previewStickerUrl, setPreviewStickerUrl] = useState('');
  const [previewEmojiPackId, setPreviewEmojiPackId] = useState('');
  const [channelPaidCost, setChannelPaidCost] = useState(0);
  const [channelAuthorSig, setChannelAuthorSig] = useState(false);
  const [effectBurst, setEffectBurst] = useState<{ key: number; emoji: string }>({ key: 0, emoji: '' });
  const [aiGenerating, setAiGenerating] = useState(false);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceTimerRef = useRef<any>(null);

  const feedBottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimeoutRef = useRef<any>(null);

  // Sync draft when switching chats
  useEffect(() => {
    if (!chatId) return;
    setReplyTo(null);
    setEditingMsg(null);
    setSelectionMode(false);
    setSelectedIds([]);
    setSearchOpen(false);
    setSearchQuery('');
    setActiveTopicId('all');
    setText(drafts[chatId] || '');
    inputRef.current?.focus();

    const unsubMsgs = onValue(ref(rtdb, `messages/${chatId}`), (snap) => {
      const val = snap.val() || {};
      const list: MessageItem[] = Object.keys(val)
        .filter((k) => val[k] && typeof val[k] === 'object')
        .map((k) => ({ ...val[k], id: k, _atMs: Number(val[k].at || val[k].timestamp || val[k].createdAt || 0) }))
        .sort((a, b) => (a._atMs! - b._atMs!) || a.id.localeCompare(b.id));
      setMessages(list);
      onMessagesChange(list);
      desktopBridge.cacheMessages(chatId, list);
      if (me?.uid) {
        update(ref(rtdb, `chats/${chatId}/lastReadAt`), { [me.uid]: Date.now() }).catch(() => {});
      }
    });

    const unsubTyping = onValue(ref(rtdb, `typing/${chatId}`), (snap) => {
      const val = snap.val() || {};
      const now = Date.now();
      let found: 'typing' | 'recording' | null = null;
      Object.keys(val).forEach((u) => {
        if (u === me?.uid) return;
        const entry = val[u];
        if (entry && now - (entry.at || 0) < 6000) {
          found = entry.mode === 'recording' ? 'recording' : 'typing';
        }
      });
      setPartnerTyping(found);
    });

    const unsubSched = onValue(ref(rtdb, `scheduled_messages/${chatId}`), (snap) => {
      const val = snap.val() || {};
      const arr = Object.keys(val).map((k) => ({ id: k, ...val[k] })).sort((a, b) => (a.sendAt || 0) - (b.sendAt || 0));
      setScheduledMsgs(arr);
    });

    return () => {
      unsubMsgs();
      unsubTyping();
      unsubSched();
    };
  }, [chatId, me?.uid]);

  // Scheduled messages dispatcher (runs due items)
  useEffect(() => {
    if (!chatId || scheduledMsgs.length === 0) return;
    const iv = setInterval(() => {
      const now = Date.now();
      scheduledMsgs.forEach(async (s) => {
        if (s.sendAt && s.sendAt <= now && s.payload) {
          await remove(ref(rtdb, `scheduled_messages/${chatId}/${s.id}`)).catch(() => {});
          await pushChatMessage(s.payload, s.preview || s.payload.text || 'Отложенное сообщение');
        }
      });
    }, 3000);
    return () => clearInterval(iv);
  }, [chatId, scheduledMsgs]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    feedBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, chatId]);

  const pinnedList = useMemo(() => {
    if (Array.isArray(chat?.pinnedMsgs) && chat!.pinnedMsgs.length > 0) return chat!.pinnedMsgs;
    if (chat?.pinnedMsg) return [chat.pinnedMsg];
    return [];
  }, [chat?.pinnedMsgs, chat?.pinnedMsg]);

  const visibleMessages = useMemo(() => {
    const autoDelMs = Number(chat?.autoDeleteMs) || 0;
    const now = Date.now();
    return messages.filter((m) => {
      if (me?.uid && m.hiddenFor?.[me.uid]) return false;
      if (autoDelMs > 0 && m._atMs && now - m._atMs > autoDelMs) return false;
      if (chat?.topicsEnabled && activeTopicId !== 'all' && m.topicId !== activeTopicId) return false;
      if (isSaved && savedTagFilter !== 'all' && !String(m.text || '').toLowerCase().includes(savedTagFilter)) return false;
      if (searchOpen && searchQuery.trim()) {
        if (!decodeMsgText(m.text).toLowerCase().includes(searchQuery.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [messages, me?.uid, chat?.autoDeleteMs, chat?.topicsEnabled, activeTopicId, isSaved, savedTagFilter, searchOpen, searchQuery]);

  const emitTyping = (mode: 'typing' | 'recording' | null) => {
    if (!chatId || !me?.uid) return;
    if (mode) set(ref(rtdb, `typing/${chatId}/${me.uid}`), { mode, at: Date.now() }).catch(() => {});
    else remove(ref(rtdb, `typing/${chatId}/${me.uid}`)).catch(() => {});
  };

  const handleTextChange = (val: string) => {
    setText(val);
    if (chatId) setDraft(chatId, val);
    if (val.trim()) {
      emitTyping('typing');
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => emitTyping(null), 3000);
    } else emitTyping(null);
  };

  const canSendNow = () => {
    if (!me || !chat) return true;
    const admins = toArray<string>(chat.admins);
    const isAdm = chat.owner === me.uid || admins.includes(me.uid);
    if (chat.type === 'channel' && !isAdm && !isSaved) {
      showToast('Только администраторы могут писать в канал', undefined, 'error');
      return false;
    }
    return true;
  };

  const buildBasePayload = () => {
    const base: any = { uid: me!.uid, author: chat?.type === 'channel' ? displayName : me!.nick, at: Date.now() };
    if (chat?.topicsEnabled && activeTopicId !== 'all') base.topicId = activeTopicId;
    if (me?.prefix) {
      base.prefix = me.prefix;
      base.prefixStyle = me.prefixStyle || 'gold';
      if (me.prefixSound) { base.prefixSound = me.prefixSound; base.prefixSoundName = me.prefixSoundName || ''; }
    }
    if (replyTo) { base.replyTo = replyTo; setReplyTo(null); }
    return base;
  };

  const pushChatMessage = async (payload: any, previewText: string, silent = false) => {
    await set(push(ref(rtdb, `messages/${chatId}`)), payload);
    await update(ref(rtdb, `chats/${chatId}`), {
      lastMsg: previewText, lastMsgAt: Date.now(), lastMsgUid: me?.uid || '', lastMsgSilent: silent,
    });
  };

  const sendTextOrSaveEdit = async (silent = false, effectEmoji = '') => {
    const clean = text.trim();
    if (!clean || !me || !chatId) return;
    emitTyping(null);
    setDraft(chatId, '');

    if (editingMsg) {
      setText('');
      const tid = editingMsg.id;
      setEditingMsg(null);
      await update(ref(rtdb, `messages/${chatId}/${tid}`), { text: clean, edited: true, editedAt: Date.now() });
      return;
    }
    if (!canSendNow()) return;

    const isMiniGame = ['🎲', '🎯', '🏀', '⚽', '🎰'].includes(clean);
    const payload: any = { ...buildBasePayload(), text: clean, type: isMiniGame ? 'game' : 'text' };
    if (isMiniGame) { payload.gameEmoji = clean; payload.gameValue = clean === '🎰' ? Math.floor(Math.random() * 64) + 1 : Math.floor(Math.random() * 6) + 1; }
    if (effectEmoji) { payload.effect = effectEmoji; setEffectBurst({ key: Date.now(), emoji: effectEmoji }); }
    if (chat?.type === 'channel') {
      if (channelPaidCost > 0) payload.paidCost = channelPaidCost;
      if (channelAuthorSig) payload.authorSignature = me.nick;
      setChannelPaidCost(0);
    }
    if (silent) payload.silent = true;
    setText('');
    setShowEmojiDrawer(false);
    const cleanPreview = clean.replace(/\[ce:[^\]]+\]/g, '🎨');
    await pushChatMessage(payload, effectEmoji ? `${effectEmoji} ${cleanPreview}` : silent ? `🔇 ${cleanPreview}` : cleanPreview, silent);

    if (isAiHub) {
      setAiGenerating(true);
      try {
        const reply = await callAiHubProvider(clean);
        await pushChatMessage({ uid: me.uid, isAi: true, author: '🤖 ИИ Хаб', at: Date.now(), type: 'text', text: reply }, reply.slice(0, 80));
      } catch (e: any) {
        showToast('ИИ Хаб', e?.message || 'Ошибка ответа ИИ', 'error');
      } finally {
        setAiGenerating(false);
      }
    }
  };

  const handleScheduleMessage = async (delayMs: number) => {
    setSendCtxMenu(null);
    const clean = text.trim();
    if (!clean || !me || !chatId || !canSendNow()) return;
    setText('');
    setDraft(chatId, '');
    await set(push(ref(rtdb, `scheduled_messages/${chatId}`)), {
      sendAt: Date.now() + delayMs,
      payload: { ...buildBasePayload(), text: clean, type: 'text' },
      preview: clean,
    });
    showToast('Отложено ⏰', `Будет отправлено через ${Math.round(delayMs / 60000)} мин.`, 'success');
  };

  const toggleReaction = async (msg: MessageItem, emoji: string) => {
    if (!me || !chatId) return;
    const next = { ...(msg.reactions || {}) };
    const users = { ...(next[emoji] || {}) };
    if (users[me.uid]) delete users[me.uid];
    else users[me.uid] = true;
    if (Object.keys(users).length === 0) delete next[emoji];
    else next[emoji] = users;
    await update(ref(rtdb, `messages/${chatId}/${msg.id}`), { reactions: next });
  };

  const togglePollVote = async (msg: MessageItem, optIdx: number) => {
    if (!me || !chatId) return;
    const options = (msg.pollOptions || []).map((o) => ({ ...o, votes: { ...(o.votes || {}) } }));
    const target = options[optIdx];
    if (!target) return;
    if (msg.pollQuiz) {
      if (options.some((o) => o.votes?.[me.uid])) return showToast('В викторине ответ даётся один раз', undefined, 'info');
      target.votes[me.uid] = true;
      await update(ref(rtdb, `messages/${chatId}/${msg.id}`), { pollOptions: options });
      return showToast(optIdx === (msg.pollCorrectIdx ?? 0) ? '🎉 Верно!' : '❌ Неверно', undefined, optIdx === (msg.pollCorrectIdx ?? 0) ? 'success' : 'info');
    }
    const had = !!target.votes[me.uid];
    if (!msg.pollMultiple) options.forEach((o) => delete o.votes[me.uid]);
    if (had) delete target.votes[me.uid];
    else target.votes[me.uid] = true;
    await update(ref(rtdb, `messages/${chatId}/${msg.id}`), { pollOptions: options });
  };

  const toggleChecklistItem = async (msg: MessageItem, idx: number) => {
    if (!me || !chatId) return;
    const items = [...(msg.checklistItems || [])];
    const t = items[idx];
    if (!t) return;
    const doneBy = { ...(t.doneBy || {}) };
    if (doneBy[me.uid]) delete doneBy[me.uid];
    else doneBy[me.uid] = me.nick;
    items[idx] = { ...t, doneBy };
    await update(ref(rtdb, `messages/${chatId}/${msg.id}`), { checklistItems: items });
  };

  const translateMessage = async (msg: MessageItem) => {
    const raw = decodeMsgText(msg.text);
    if (!raw) return;
    try {
      const hasCyr = /[а-яА-ЯёЁ]/.test(raw);
      const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(raw.slice(0, 450))}&langpair=${hasCyr ? 'ru|en' : 'en|ru'}`);
      const data = await res.json();
      const tr = data?.responseData?.translatedText || raw;
      setTranslationsMap((p) => ({ ...p, [msg.id]: tr }));
    } catch {
      setTranslationsMap((p) => ({ ...p, [msg.id]: `[Перевод] ${raw}` }));
    }
  };

  // Voice recording via Web MediaRecorder
  const startVoiceRec = async () => {
    if (!canSendNow()) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const chunks: BlobPart[] = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      mr.onstop = async () => {
        const dur = Math.max(1, recSec);
        stream.getTracks().forEach((t) => t.stop());
        voiceStreamRef.current = null;
        if (chunks.length > 0 && me && chatId) {
          const dataUrl = await fileToDataUrl(new Blob(chunks, { type: 'audio/webm' }));
          await pushChatMessage({ ...buildBasePayload(), type: 'voice', audioUrl: dataUrl, voiceUrl: dataUrl, duration: dur, text: '' }, `🎤 Голосовое (${formatDuration(dur)})`);
        }
      };
      voiceRecorderRef.current = mr;
      setRecSec(0);
      setIsRecording(true);
      emitTyping('recording');
      mr.start();
      voiceTimerRef.current = setInterval(() => setRecSec((s) => s + 1), 1000);
    } catch (e: any) {
      showToast('Микрофон недоступен', e?.message || '', 'error');
    }
  };

  const stopVoiceRec = (send: boolean) => {
    if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
    setIsRecording(false);
    emitTyping(null);
    if (!send) {
      if (voiceRecorderRef.current) voiceRecorderRef.current.ondataavailable = null;
      if (voiceRecorderRef.current) voiceRecorderRef.current.onstop = null;
      voiceStreamRef.current?.getTracks().forEach((t) => t.stop());
    }
    try { voiceRecorderRef.current?.stop(); } catch {}
  };

  // Drag & Drop + Clipboard Ctrl+V Photo Paste
  const handleFilesDrop = async (files: FileList | null) => {
    setDragOver(false);
    if (!files || !files.length || !chat) return;
    const f = files[0];
    if (f.type.startsWith('image/')) {
      const comp = await compressImageFile(f);
      setPhotoEditorUrl(comp.dataUrl);
    } else {
      if (f.size > 6 * 1024 * 1024) return showToast('Файл больше 6 МБ', undefined, 'error');
      const dataUrl = await fileToDataUrl(f);
      await pushChatMessage({ ...buildBasePayload(), type: 'file', fileUrl: dataUrl, fileName: f.name, fileSize: f.size, mimeType: f.type, text: '' }, `📎 ${f.name}`);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          const comp = await compressImageFile(file);
          setPhotoEditorUrl(comp.dataUrl);
        }
        return;
      }
    }
  };

  const calcResult = useMemo(() => evalInlineMath(text), [text]);
  const mentionSuggestions = useMemo(() => {
    const m = text.match(/@([a-zA-Zа-яА-ЯёЁ0-9_]*)$/);
    if (!m) return [];
    const q = m[1].toLowerCase();
    return Object.values(usersMap).filter((u) => u.uid !== me?.uid && (!q || u.nick.toLowerCase().includes(q))).slice(0, 6);
  }, [text, usersMap, me?.uid]);
  const shortcodeSuggestions = useMemo(() => {
    const m = text.match(/:([a-z0-9_]{1,12})$/i);
    return m ? EMOJI_SHORTCODES.filter((e) => e.code.startsWith(m[1].toLowerCase())).slice(0, 6) : [];
  }, [text]);
  const templateSuggestions = useMemo(() => {
    const m = text.match(/^\/([a-zA-Zа-яА-ЯёЁ0-9_]*)$/);
    return m ? quickTemplates.filter((t) => !m[1] || t.cmd.includes(m[1].toLowerCase())).slice(0, 6) : [];
  }, [text, quickTemplates]);

  if (!chat) {
    return (
      <div
        className={chatWallpaper !== 'none' ? `wp-${chatWallpaper}` : ''}
        style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: appTheme.textSub }}
      >
        <div style={{ padding: '14px 22px', borderRadius: 999, background: appTheme.glass, border: `1px solid ${appTheme.border}`, fontSize: 13.5, fontWeight: 600 }}>
          Выберите чат слева или нажмите <strong>Ctrl+K</strong> для быстрого поиска
        </div>
      </div>
    );
  }

  const audioQueue = messages
    .filter((m) => (m.type === 'voice' || m.type === 'music') && (m.audioUrl || m.voiceUrl))
    .map((m) => ({
      id: m.id,
      chatId,
      chatName: displayName,
      title: m.type === 'music' ? `${m.musicArtist || 'Артист'} — ${m.musicTitle || 'Трек'}` : `ГС · ${m.author || displayName}`,
      audioUrl: (m.audioUrl || m.voiceUrl)!,
      isMusic: m.type === 'music',
      durationSec: m.duration || 3,
    }));

  const topicsList = chat.topics ? Object.keys(chat.topics).map((k) => ({ id: k, ...chat.topics![k] })) : [];

  return (
    <div
      className={chatWallpaper !== 'none' ? `wp-${chatWallpaper}` : ''}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { e.preventDefault(); handleFilesDrop(e.dataTransfer.files); }}
      style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden' }}
    >
      {/* Top Chat Header */}
      <div
        style={{
          height: 58, minHeight: 58, padding: '0 14px', background: appTheme.glass,
          borderBottom: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
        }}
      >
        <div
          onClick={() => (partner ? onOpenUserProfile(partner) : onChangeRightDrawer(rightDrawerMode === 'info' ? null : 'info'))}
          style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', minWidth: 0 }}
        >
          <FramedAvatar uri={isSaved ? me?.avatar : partner?.avatar || chat.avatar} name={displayName} size={40} frameId={partner?.steamFrame} online={!!partner?.online} />
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</span>
              {partner && <SpecialBadges user={partner} />}
              {partner?.prefix && <PrefixBadge text={partner.prefix} styleKey={partner.prefixStyle} soundUrl={partner.prefixSound} />}
            </div>
            <div style={{ color: partnerTyping ? appTheme.accent : appTheme.textSub, fontSize: 11.5 }}>
              {partnerTyping === 'recording'
                ? 'записывает голосовое...'
                : partnerTyping === 'typing'
                ? 'печатает...'
                : isSaved
                ? 'Ваше личное облако'
                : isAiHub
                ? '7 нейросетей · AI Hub'
                : partner
                ? partner.online ? 'в сети' : formatLastSeen(partner.lastSeen)
                : `${(chat.members || []).length} участн.`}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            title="Поиск в чате"
            style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: searchOpen ? appTheme.accentSoft : 'transparent', color: searchOpen ? appTheme.accent : appTheme.textSub, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Search size={17} />
          </button>
          {partnerUid && (
            <>
              <button
                type="button"
                onClick={() => startCall({ uid: partnerUid, nick: displayName, avatar: partner?.avatar, isVideo: false, chatId })}
                title="Аудиозвонок"
                style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: 'transparent', color: appTheme.textSub, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Phone size={17} />
              </button>
              <button
                type="button"
                onClick={() => startCall({ uid: partnerUid, nick: displayName, avatar: partner?.avatar, isVideo: true, chatId })}
                title="Видеозвонок / Демонстрация экрана"
                style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: 'transparent', color: appTheme.textSub, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Video size={17} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onChangeRightDrawer(rightDrawerMode === 'info' ? null : 'info')}
            title="Профиль и медиа чата"
            style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: rightDrawerMode ? appTheme.accentSoft : 'transparent', color: rightDrawerMode ? appTheme.accent : appTheme.textSub, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Users size={17} />
          </button>
          <button
            type="button"
            onClick={(e) => setChatCtxMenu({ x: e.clientX, y: e.clientY })}
            title="Действия чата"
            style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: 'transparent', color: appTheme.textSub, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <MoreVertical size={17} />
          </button>
        </div>
      </div>

      {/* Inline Search Strip */}
      {searchOpen && (
        <div style={{ padding: '7px 14px', background: appTheme.glassStrong, borderBottom: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Search size={14} color={appTheme.accent} />
          <input
            type="text"
            autoFocus
            placeholder="Поиск по сообщениям в этом чате..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, background: 'transparent', border: 'none', color: appTheme.text, fontSize: 13 }}
          />
          <button type="button" onClick={() => { setSearchOpen(false); setSearchQuery(''); }} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* Pinned Messages Banner */}
      {pinnedList.length > 0 && (
        <div
          onClick={() => {
            const target = pinnedList[activePinIdx % pinnedList.length];
            const el = document.getElementById(`msg_${target?.id}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setActivePinIdx((i) => (i + 1) % pinnedList.length);
          }}
          style={{
            padding: '6px 14px', background: 'rgba(96,165,250,0.09)', borderBottom: `1px solid ${appTheme.border}`,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Pin size={14} color={appTheme.accent} />
            <div style={{ minWidth: 0 }}>
              <div style={{ color: appTheme.accent, fontSize: 11, fontWeight: 700 }}>
                Закреплённое ({(activePinIdx % pinnedList.length) + 1}/{pinnedList.length})
              </div>
              <div style={{ color: appTheme.text, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {pinnedList[activePinIdx % pinnedList.length]?.text}
              </div>
            </div>
          </div>
          <ChevronRight size={15} color={appTheme.textSub} />
        </div>
      )}

      {/* Topics Strip (for forum groups) */}
      {chat.topicsEnabled && (
        <div style={{ padding: '6px 14px', borderBottom: `1px solid ${appTheme.border}`, display: 'flex', gap: 6, overflowX: 'auto', background: 'rgba(0,0,0,0.16)' }}>
          <button
            type="button"
            onClick={() => setActiveTopicId('all')}
            style={{ padding: '3px 10px', borderRadius: 999, border: 'none', cursor: 'pointer', fontSize: 11.5, fontWeight: 700, background: activeTopicId === 'all' ? appTheme.accent : 'rgba(255,255,255,0.08)', color: activeTopicId === 'all' ? '#000' : appTheme.text }}
          >
            Все темы
          </button>
          {topicsList.map((tp) => (
            <button
              type="button"
              key={tp.id}
              onClick={() => setActiveTopicId(tp.id)}
              style={{ padding: '3px 10px', borderRadius: 999, border: 'none', cursor: 'pointer', fontSize: 11.5, fontWeight: 700, background: activeTopicId === tp.id ? appTheme.accent : 'rgba(255,255,255,0.08)', color: activeTopicId === tp.id ? '#000' : appTheme.text }}
            >
              {tp.icon || '💬'} {tp.title}
            </button>
          ))}
        </div>
      )}

      {chat.type === 'group' && <GroupVoiceRoomBanner chatId={chatId} />}

      {/* Saved Tags Bar */}
      {isSaved && (
        <div style={{ padding: '6px 14px', borderBottom: `1px solid ${appTheme.border}`, display: 'flex', gap: 6 }}>
          {['all', '#заметки', '#код', '#важное', '#пароли'].map((tg) => (
            <button
              type="button"
              key={tg}
              onClick={() => setSavedTagFilter(tg)}
              style={{ padding: '3px 9px', borderRadius: 999, border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer', background: savedTagFilter === tg ? appTheme.accent : 'rgba(255,255,255,0.06)', color: savedTagFilter === tg ? '#000' : appTheme.textSub }}
            >
              {tg === 'all' ? 'Все' : tg}
            </button>
          ))}
        </div>
      )}

      {/* Multi-select toolbar */}
      {selectionMode && (
        <div style={{ padding: '8px 14px', background: appTheme.accentSoft, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ color: appTheme.text, fontWeight: 700, fontSize: 13 }}>Выбрано сообщений: {selectedIds.length}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => {
                const first = visibleMessages.find((m) => selectedIds.includes(m.id));
                if (first) setForwardMsg(first);
                setSelectionMode(false);
              }}
              style={{ border: 'none', borderRadius: 8, background: appTheme.accent, color: '#000', padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              Переслать
            </button>
            <button
              type="button"
              onClick={async () => {
                for (const id of selectedIds) await remove(ref(rtdb, `messages/${chatId}/${id}`)).catch(() => {});
                setSelectionMode(false);
                setSelectedIds([]);
              }}
              style={{ border: 'none', borderRadius: 8, background: '#ef4444', color: '#fff', padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              Удалить
            </button>
            <button type="button" onClick={() => { setSelectionMode(false); setSelectedIds([]); }} style={{ border: 'none', background: 'transparent', color: appTheme.text, cursor: 'pointer' }}>
              Отмена
            </button>
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {visibleMessages.map((msg, idx) => {
          const isMe = msg.uid === me?.uid && !msg.isAi;
          const prev = visibleMessages[idx - 1];
          const curDay = formatDateBadge(msg._atMs || 0);
          const prevDay = prev ? formatDateBadge(prev._atMs || 0) : '';
          const showDate = curDay && curDay !== prevDay;
          const authorProfile = usersMap[msg.uid];
          const selected = selectedIds.includes(msg.id);
          const isAudioPlaying = globalAudioTrack?.id === msg.id && globalAudioPlaying;
          const isLockedPaid = (msg.paidCost || 0) > 0 && !isMe && !msg.unlockedBy?.[me?.uid || ''];
          const reactions = msg.reactions || {};

          return (
            <React.Fragment key={msg.id}>
              {showDate && (
                <div style={{ textAlign: 'center', margin: '10px 0' }}>
                  <span style={{ padding: '3px 12px', borderRadius: 999, background: appTheme.glassStrong, border: `1px solid ${appTheme.border}`, color: appTheme.textSub, fontSize: 11.5, fontWeight: 700 }}>
                    {curDay}
                  </span>
                </div>
              )}

              <div
                id={`msg_${msg.id}`}
                onClick={() => {
                  if (selectionMode) {
                    setSelectedIds((prevIds) => (prevIds.includes(msg.id) ? prevIds.filter((x) => x !== msg.id) : [...prevIds, msg.id]));
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMsgCtxMenu({ msg, x: e.clientX, y: e.clientY });
                }}
                style={{
                  display: 'flex',
                  justifyContent: isMe ? 'flex-end' : 'flex-start',
                  alignItems: 'flex-end',
                  gap: 8,
                  padding: '2px 0',
                  background: selected ? 'rgba(96,165,250,0.14)' : 'transparent',
                  borderRadius: 12,
                }}
              >
                {selectionMode && (
                  <input type="checkbox" checked={selected} readOnly style={{ alignSelf: 'center' }} />
                )}

                {!isMe && chat.type !== 'dm' && (
                  <FramedAvatar
                    uri={authorProfile?.avatar}
                    name={msg.author || '?'}
                    size={30}
                    frameId={authorProfile?.steamFrame}
                    onClick={() => authorProfile && onOpenUserProfile(authorProfile)}
                  />
                )}

                {msg.type === 'sticker' && msg.stickerUrl ? (
                  <div style={{ maxWidth: 200 }}>
                    <img
                      src={msg.stickerUrl}
                      alt=""
                      onClick={() => setPreviewStickerUrl(msg.stickerUrl!)}
                      style={{ width: 156, height: 156, objectFit: 'contain', cursor: 'pointer', display: 'block' }}
                    />
                    <div style={{ textAlign: 'right', fontSize: 10.5, color: appTheme.textSub, marginTop: 2 }}>{formatTime(msg._atMs)}</div>
                  </div>
                ) : (
                  <div
                    style={{
                      maxWidth: '68%',
                      minWidth: 110,
                      padding: '8px 12px',
                      borderRadius: isMe ? '18px 18px 5px 18px' : '18px 18px 18px 5px',
                      background: isMe ? appTheme.bubbleOut : appTheme.bubbleIn,
                      border: `1px solid ${appTheme.border}`,
                      backdropFilter: 'blur(12px)',
                    }}
                  >
                    {/* Author name for groups / AI */}
                    {(!isMe || msg.isAi) && (chat.type === 'group' || msg.isAi) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                        <span
                          onClick={() => authorProfile && onOpenUserProfile(authorProfile)}
                          style={{ color: appTheme.accent, fontSize: 12, fontWeight: 800, cursor: authorProfile ? 'pointer' : 'default' }}
                        >
                          {msg.author || 'Пользователь'}
                        </span>
                        {authorProfile && <SpecialBadges user={authorProfile} />}
                        {msg.prefix && <PrefixBadge text={msg.prefix} styleKey={msg.prefixStyle} soundUrl={msg.prefixSound} />}
                      </div>
                    )}

                    {/* Forwarded badge */}
                    {msg.forwardedFrom && (
                      <div style={{ fontSize: 11, color: appTheme.accent, fontWeight: 700, marginBottom: 4 }}>
                        ↪ Переслано{msg.forwardedFrom.hideAuthor ? '' : ` от ${msg.forwardedFrom.author}`}
                      </div>
                    )}

                    {/* Reply / Quote preview */}
                    {msg.replyTo && (
                      <div
                        onClick={() => document.getElementById(`msg_${msg.replyTo!.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                        style={{
                          borderLeft: `2.5px solid ${appTheme.accent}`,
                          background: 'rgba(0,0,0,0.2)',
                          borderRadius: '0 8px 8px 0',
                          padding: '4px 8px',
                          marginBottom: 6,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ color: appTheme.accent, fontSize: 11, fontWeight: 700 }}>{msg.replyTo.author}</div>
                        <div style={{ color: appTheme.textSub, fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {msg.replyTo.quote || msg.replyTo.text}
                        </div>
                      </div>
                    )}

                    {/* Paid Post Gate */}
                    {isLockedPaid ? (
                      <div style={{ padding: 12, textAlign: 'center', borderRadius: 12, background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.4)' }}>
                        <div style={{ color: '#fbbf24', fontWeight: 800, fontSize: 13, marginBottom: 6 }}>🥟 Платный эксклюзив</div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await unlockPaidPostWithPirozhki(chatId, msg.id, msg.uid, msg.paidCost!);
                              showToast('Пост разблокирован!', undefined, 'success');
                            } catch (e: any) {
                              showToast('Ошибка', e?.message || '', 'error');
                            }
                          }}
                          style={{ padding: '6px 14px', borderRadius: 9, border: 'none', background: '#fbbf24', color: '#000', fontWeight: 800, cursor: 'pointer' }}
                        >
                          Открыть за {msg.paidCost} 🥟
                        </button>
                      </div>
                    ) : (
                      <>
                        {msg.captionAbove && msg.text && (
                          <FormattedMessageText
                            text={decodeMsgText(msg.text)} color={appTheme.text} accent={appTheme.accent}
                            fontSize={chatFontSize} highlightQuery={searchQuery} usersMap={usersMap} customEmojiMap={customEmojiMap}
                            onCustomEmojiPress={(pid) => setPreviewEmojiPackId(pid)} onMentionPress={(u) => usersMap[u] && onOpenUserProfile(usersMap[u])}
                            onCopyCode={(c) => { desktopBridge.copyText(c); showToast('Код скопирован', undefined, 'info'); }}
                          />
                        )}

                        {(msg.type === 'photo' || msg.type === 'image' || msg.type === 'gif') && msg.photoUrl && (
                          <div style={{ position: 'relative', marginBottom: 4 }}>
                            <img
                              src={msg.photoUrl}
                              alt=""
                              onClick={() => {
                                if (msg.photoSpoiler && !revealedSpoilers[msg.id]) setRevealedSpoilers((p) => ({ ...p, [msg.id]: true }));
                                else onOpenLightbox(msg.photoUrl!);
                              }}
                              style={{
                                maxWidth: '100%', maxHeight: 340, borderRadius: 12, cursor: 'pointer', display: 'block',
                                filter: msg.photoSpoiler && !revealedSpoilers[msg.id] ? 'blur(24px)' : 'none',
                              }}
                            />
                            {msg.selfDestructSec && <span style={{ position: 'absolute', top: 6, right: 6, background: 'rgba(0,0,0,0.6)', color: '#fb923c', fontSize: 10.5, fontWeight: 800, padding: '2px 6px', borderRadius: 999 }}>🔥 {msg.selfDestructSec}с</span>}
                          </div>
                        )}

                        {msg.type === 'file' && msg.fileUrl && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 12, background: 'rgba(0,0,0,0.2)' }}>
                            <FileText size={24} color={appTheme.accent} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ color: appTheme.text, fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{msg.fileName || 'Документ'}</div>
                              <div style={{ color: appTheme.textSub, fontSize: 11 }}>{formatBytes(msg.fileSize)}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => desktopBridge.saveFile({ dataUrl: msg.fileUrl, fileName: msg.fileName || 'file' })}
                              style={{ border: 'none', borderRadius: 8, background: appTheme.accent, color: '#000', padding: '5px 9px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 700 }}
                            >
                              <Download size={13} /> Скачать
                            </button>
                          </div>
                        )}

                        {(msg.type === 'voice' || msg.type === 'music') && (msg.audioUrl || msg.voiceUrl) && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <button
                                type="button"
                                onClick={() => {
                                  if (globalAudioTrack?.id === msg.id) toggleGlobalAudioPause();
                                  else playGlobalAudio({ id: msg.id, chatId, chatName: displayName, title: msg.type === 'music' ? `${msg.musicArtist || ''} — ${msg.musicTitle}` : `ГС · ${msg.author || ''}`, audioUrl: (msg.audioUrl || msg.voiceUrl)! }, audioQueue);
                                }}
                                style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: appTheme.accent, color: '#000', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                {isAudioPlaying ? <Pause size={15} /> : <Play size={15} />}
                              </button>
                              <div>
                                <div style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700 }}>
                                  {msg.type === 'music' ? `🎵 ${msg.musicTitle}` : '🎤 Голосовое сообщение'}
                                </div>
                                <div style={{ color: appTheme.textSub, fontSize: 11 }}>{formatDuration(msg.duration || 3)}</div>
                              </div>
                              {msg.type === 'voice' && (
                                <button
                                  type="button"
                                  onClick={() => setTranscriptsMap((p) => ({ ...p, [msg.id]: p[msg.id] ? '' : (msg.transcript || `Голосовое от ${msg.author || 'пользователя'} (${formatDuration(msg.duration || 3)})`) }))}
                                  title="Расшифровать в текст"
                                  style={{ background: 'rgba(255,255,255,0.08)', border: 'none', color: appTheme.accent, borderRadius: 7, padding: '3px 7px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                                >
                                  Aa
                                </button>
                              )}
                            </div>
                            {transcriptsMap[msg.id] && <div style={{ fontSize: 12, color: appTheme.textSub, fontStyle: 'italic' }}>{transcriptsMap[msg.id]}</div>}
                          </div>
                        )}

                        {msg.type === 'video_note' && (msg.audioUrl || msg.voiceUrl) && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div
                              onClick={() => {
                                if (globalAudioTrack?.id === msg.id) toggleGlobalAudioPause();
                                else playGlobalAudio({ id: msg.id, chatId, chatName: displayName, title: `Кружок · ${msg.author}`, audioUrl: (msg.audioUrl || msg.voiceUrl)! });
                              }}
                              style={{ position: 'relative', width: 140, height: 140, borderRadius: '50%', overflow: 'hidden', border: `2.5px solid ${appTheme.accent}`, cursor: 'pointer' }}
                            >
                              <img src={msg.coverUrl || me?.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.25)', color: '#fff' }}>
                                {isAudioPlaying ? <Pause size={26} /> : <Play size={26} />}
                              </div>
                            </div>
                          </div>
                        )}

                        {msg.type === 'poll' && (
                          <div style={{ minWidth: 240 }}>
                            <div style={{ color: appTheme.text, fontWeight: 800, fontSize: 13.5, marginBottom: 6 }}>
                              {msg.pollQuiz ? '🎯 ' : '📊 '}{msg.pollQuestion}
                            </div>
                            {(msg.pollOptions || []).map((opt, oIdx) => {
                              const votesCount = Object.keys(opt.votes || {}).length;
                              const total = (msg.pollOptions || []).reduce((s, o) => s + Object.keys(o.votes || {}).length, 0);
                              const pct = total > 0 ? Math.round((votesCount / total) * 100) : 0;
                              const voted = !!opt.votes?.[me?.uid || ''];
                              return (
                                <button
                                  type="button"
                                  key={oIdx}
                                  onClick={() => togglePollVote(msg, oIdx)}
                                  style={{
                                    width: '100%', textAlign: 'left', marginBottom: 5, padding: '6px 10px',
                                    borderRadius: 9, border: `1px solid ${voted ? appTheme.accent : appTheme.border}`,
                                    background: voted ? appTheme.accentSoft : 'rgba(255,255,255,0.05)', color: appTheme.text,
                                    fontSize: 12.5, cursor: 'pointer', display: 'flex', justifyContent: 'space-between',
                                  }}
                                >
                                  <span>{voted ? '✓ ' : ''}{opt.text}</span>
                                  <span style={{ color: appTheme.textSub, fontWeight: 700 }}>{pct}%</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {msg.type === 'checklist' && (
                          <div style={{ minWidth: 230 }}>
                            <div style={{ color: appTheme.text, fontWeight: 800, fontSize: 13.5, marginBottom: 6 }}>✅ {msg.checklistTitle}</div>
                            {(msg.checklistItems || []).map((it, cIdx) => {
                              const doneUsers = Object.values(it.doneBy || {});
                              return (
                                <label key={cIdx} onClick={() => toggleChecklistItem(msg, cIdx)} style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4, cursor: 'pointer', color: appTheme.text, fontSize: 12.5 }}>
                                  <input type="checkbox" checked={doneUsers.length > 0} readOnly />
                                  <span style={{ textDecoration: doneUsers.length > 0 ? 'line-through' : 'none', opacity: doneUsers.length > 0 ? 0.65 : 1 }}>{it.text}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}

                        {msg.type === 'location' && (
                          <button
                            type="button"
                            onClick={() => desktopBridge.openExternal(`https://www.openstreetmap.org/?mlat=${msg.lat}&mlon=${msg.lng}#map=15/${msg.lat}/${msg.lng}`)}
                            style={{ background: 'rgba(59,130,246,0.16)', border: `1px solid ${appTheme.border}`, borderRadius: 11, padding: '8px 12px', color: appTheme.text, cursor: 'pointer', textAlign: 'left' }}
                          >
                            📍 <strong>{msg.locTitle || 'Геопозиция'}</strong>
                            <div style={{ fontSize: 11, color: appTheme.textSub }}>{msg.lat}, {msg.lng} · Открыть на карте ↗</div>
                          </button>
                        )}

                        {msg.type === 'game' && (
                          <div style={{ textAlign: 'center', padding: '4px 12px' }}>
                            <div style={{ fontSize: 38 }}>{msg.gameEmoji || msg.text}</div>
                            <div style={{ color: appTheme.accent, fontSize: 12, fontWeight: 800 }}>Результат: {msg.gameValue}</div>
                          </div>
                        )}

                        {!msg.captionAbove && msg.text && msg.type !== 'poll' && msg.type !== 'checklist' && msg.type !== 'location' && msg.type !== 'game' && (
                          <FormattedMessageText
                            text={decodeMsgText(msg.text)} color={appTheme.text} accent={appTheme.accent}
                            fontSize={chatFontSize} highlightQuery={searchQuery} usersMap={usersMap} customEmojiMap={customEmojiMap}
                            onCustomEmojiPress={(pid) => setPreviewEmojiPackId(pid)} onMentionPress={(u) => usersMap[u] && onOpenUserProfile(usersMap[u])}
                            onCopyCode={(c) => { desktopBridge.copyText(c); showToast('Код скопирован', undefined, 'info'); }}
                          />
                        )}

                        {translationsMap[msg.id] && (
                          <div style={{ marginTop: 6, paddingTop: 5, borderTop: `1px solid ${appTheme.border}`, fontSize: 12, color: appTheme.accent }}>
                            🌍 {translationsMap[msg.id]}
                          </div>
                        )}
                      </>
                    )}

                    {/* Reactions Row (standard + custom emojis ce~pack~id) */}
                    {Object.keys(reactions).length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                        {Object.keys(reactions).map((em) => {
                          const users = reactions[em] || {};
                          const count = Object.keys(users).length;
                          if (count === 0) return null;
                          const mine = !!users[me?.uid || ''];
                          const ce = em.match(/^ce~([^~]+)~([^~]+)$/);
                          const ceUri = ce ? customEmojiMap[`${ce[1]}:${ce[2]}`] : '';
                          return (
                            <button
                              type="button"
                              key={em}
                              onClick={() => toggleReaction(msg, em)}
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 999,
                                border: `1px solid ${mine ? appTheme.accent : appTheme.border}`,
                                background: mine ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                                color: appTheme.text, fontSize: 11.5, cursor: 'pointer',
                              }}
                            >
                              {ceUri ? <img src={ceUri} alt="" style={{ width: 15, height: 15, borderRadius: 3 }} /> : <span>{em}</span>}
                              <span style={{ fontWeight: 700 }}>{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Footer: Views / Author Sig / Comments / Time / Read Check */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {chat.type === 'channel' && (
                          <button
                            type="button"
                            onClick={() => onChangeRightDrawer('comments', msg)}
                            style={{ background: 'transparent', border: 'none', color: appTheme.accent, fontSize: 11, fontWeight: 700, cursor: 'pointer', padding: 0 }}
                          >
                            💬 Комментарии ({Object.keys(msg.comments || {}).length})
                          </button>
                        )}
                        {msg.authorSignature && <span style={{ fontSize: 10.5, color: appTheme.textSub }}>— {msg.authorSignature}</span>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: appTheme.textSub, marginLeft: 'auto' }}>
                        {msg.edited && <span>ред.</span>}
                        <span>{formatTime(msg._atMs)}</span>
                        {isMe && <CheckCheck size={12} color={appTheme.accent} />}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </React.Fragment>
          );
        })}
        <div ref={feedBottomRef} />
      </div>

      {/* Inline Suggestions Bar (Math Calc, Mentions, Shortcodes, Quick Templates) */}
      {(calcResult || mentionSuggestions.length > 0 || shortcodeSuggestions.length > 0 || templateSuggestions.length > 0) && (
        <div style={{ padding: '6px 14px', background: appTheme.glassStrong, borderTop: `1px solid ${appTheme.border}`, display: 'flex', gap: 8, overflowX: 'auto', alignItems: 'center' }}>
          {calcResult && (
            <button
              type="button"
              onClick={() => handleTextChange(calcResult)}
              style={{ border: 'none', borderRadius: 8, background: appTheme.accentSoft, color: appTheme.accent, padding: '4px 10px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}
            >
              = {calcResult} (нажмите для подстановки)
            </button>
          )}
          {mentionSuggestions.map((u) => (
            <button
              type="button"
              key={u.uid}
              onClick={() => handleTextChange(text.replace(/@([a-zA-Zа-яА-ЯёЁ0-9_]*)$/, `@${u.nick} `))}
              style={{ border: 'none', borderRadius: 8, background: 'rgba(255,255,255,0.08)', color: appTheme.text, padding: '4px 9px', fontSize: 12, cursor: 'pointer' }}
            >
              @{u.nick}
            </button>
          ))}
          {shortcodeSuggestions.map((sc) => (
            <button
              type="button"
              key={sc.code}
              onClick={() => handleTextChange(text.replace(/:([a-z0-9_]{1,12})$/i, sc.emoji))}
              style={{ border: 'none', borderRadius: 8, background: 'rgba(255,255,255,0.08)', color: appTheme.text, padding: '4px 9px', fontSize: 12, cursor: 'pointer' }}
            >
              {sc.emoji} :{sc.code}
            </button>
          ))}
          {templateSuggestions.map((tp) => (
            <button
              type="button"
              key={tp.id}
              onClick={() => handleTextChange(tp.text)}
              style={{ border: 'none', borderRadius: 8, background: appTheme.accentSoft, color: appTheme.accent, padding: '4px 9px', fontSize: 12, cursor: 'pointer' }}
            >
              /{tp.cmd}: {tp.text}
            </button>
          ))}
        </div>
      )}

      {/* Reply / Edit Strip */}
      {(replyTo || editingMsg || scheduledMsgs.length > 0) && (
        <div style={{ padding: '6px 14px', background: appTheme.glass, borderTop: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          {editingMsg ? (
            <div style={{ color: appTheme.accent, fontSize: 12 }}>✏️ <strong>Редактирование:</strong> {editingMsg.text}</div>
          ) : replyTo ? (
            <div style={{ color: appTheme.accent, fontSize: 12 }}>↩️ <strong>Ответ {replyTo.author}:</strong> {replyTo.quote || replyTo.text}</div>
          ) : (
            <button type="button" onClick={() => setShowSchedList(true)} style={{ background: 'transparent', border: 'none', color: appTheme.accent, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              ⏰ Отложенные сообщения: {scheduledMsgs.length}
            </button>
          )}
          {(replyTo || editingMsg) && (
            <button type="button" onClick={() => { setReplyTo(null); setEditingMsg(null); setText(''); }} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {/* Text Formatting Bar */}
      {showFormatBar && (
        <div style={{ padding: '5px 14px', background: appTheme.glassStrong, borderTop: `1px solid ${appTheme.border}`, display: 'flex', gap: 6 }}>
          {[
            { l: 'Жирный', w: '**' },
            { l: 'Курсив', w: '*' },
            { l: 'Зачёрк.', w: '~~' },
            { l: 'Код', w: '`' },
            { l: 'Спойлер', w: '||' },
          ].map((f) => (
            <button
              type="button"
              key={f.l}
              onClick={() => handleTextChange(`${text}${f.w}текст${f.w}`)}
              style={{ padding: '3px 9px', borderRadius: 7, border: `1px solid ${appTheme.border}`, background: 'transparent', color: appTheme.text, fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
            >
              {f.l}
            </button>
          ))}
        </div>
      )}

      {/* Composer */}
      <div style={{ padding: '10px 14px', background: appTheme.glass, borderTop: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'flex-end', gap: 8, position: 'relative' }}>
        <button
          type="button"
          onClick={() => setShowAttachModal(true)}
          title="Прикрепить фото, файл, опрос, чек-лист, кружок"
          style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.06)', color: appTheme.textSub, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <Paperclip size={18} />
        </button>

        <button
          type="button"
          onClick={async () => {
            const shot = await desktopBridge.captureScreenshot(true);
            if (shot?.dataUrl) setPhotoEditorUrl(shot.dataUrl);
            else showToast('Скриншот', 'Доступно в ПК-приложении с Python Pillow', 'info');
          }}
          title="Быстрый скриншот экрана (Python Pillow)"
          style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.06)', color: appTheme.textSub, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <Scissors size={17} />
        </button>

        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          onPaste={handlePaste}
          onChange={(e) => handleTextChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' && !text.trim() && me) {
              const lastMine = [...messages].reverse().find((m) => m.uid === me.uid && m.type === 'text');
              if (lastMine) {
                e.preventDefault();
                setEditingMsg({ id: lastMine.id, text: decodeMsgText(lastMine.text) });
                setText(decodeMsgText(lastMine.text));
              }
            } else if (e.key === 'Enter') {
              const shouldSend = enterToSend ? !e.shiftKey && !e.ctrlKey : e.ctrlKey;
              if (shouldSend) {
                e.preventDefault();
                sendTextOrSaveEdit(false);
              }
            } else if (e.key === 'Escape') {
              setReplyTo(null);
              setEditingMsg(null);
              setShowEmojiDrawer(false);
            }
          }}
          placeholder={
            isRecording
              ? `🎙️ Запись голосового... ${formatDuration(recSec)}`
              : aiGenerating
              ? '🤖 ИИ генерирует ответ...'
              : 'Написать сообщение (Enter — отправить, Ctrl+V — фото)...'
          }
          style={{
            flex: 1, maxHeight: 130, resize: 'none', padding: '9px 13px', borderRadius: 14,
            background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 13.5, lineHeight: 1.4,
          }}
        />

        <button
          type="button"
          onClick={() => setShowEmojiDrawer((v) => !v)}
          title="Эмодзи, Кастомные эмодзи, Стикеры, GIF"
          style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: showEmojiDrawer ? appTheme.accentSoft : 'rgba(255,255,255,0.06)', color: showEmojiDrawer ? appTheme.accent : appTheme.textSub, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <Smile size={19} />
        </button>

        {text.trim() ? (
          <button
            type="button"
            onClick={() => sendTextOrSaveEdit(false)}
            onContextMenu={(e) => { e.preventDefault(); setSendCtxMenu({ x: e.clientX, y: e.clientY }); }}
            title="ЛКМ — отправить, ПКМ — эффекты и отложенная отправка"
            style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: appTheme.accent, color: '#000', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Send size={17} />
          </button>
        ) : isRecording ? (
          <div style={{ display: 'flex', gap: 4 }}>
            <button type="button" onClick={() => stopVoiceRec(false)} style={{ width: 36, height: 38, borderRadius: '50%', border: 'none', background: 'rgba(239,68,68,0.2)', color: '#ef4444', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <X size={16} />
            </button>
            <button type="button" onClick={() => stopVoiceRec(true)} style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: '#22c55e', color: '#000', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Send size={16} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startVoiceRec}
            title="Записать голосовое сообщение"
            style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: appTheme.accentSoft, color: appTheme.accent, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Mic size={18} />
          </button>
        )}

        {showEmojiDrawer && (
          <div style={{ position: 'absolute', bottom: 62, right: 14, zIndex: 500 }}>
            <EmojiStickerDrawer
              onClose={() => setShowEmojiDrawer(false)}
              onSelectEmoji={(em) => handleTextChange(text + em)}
              onBackspace={() => handleTextChange(text.slice(0, -1))}
              onSelectCustomEmoji={(tok) => handleTextChange(`${text}${text && !text.endsWith(' ') ? ' ' : ''}${tok} `)}
              onSelectSticker={async (url, emoji) => {
                if (!me) return;
                setShowEmojiDrawer(false);
                await pushChatMessage({ ...buildBasePayload(), type: 'sticker', stickerUrl: url, text: emoji || '✨ Стикер' }, '✨ Стикер');
              }}
              onSelectGif={async (gifUrl) => {
                if (!me) return;
                setShowEmojiDrawer(false);
                await pushChatMessage({ ...buildBasePayload(), type: 'gif', photoUrl: gifUrl, text: '' }, '🎬 GIF');
              }}
            />
          </div>
        )}
      </div>

      {/* Drag & Drop Visual Overlay */}
      {dragOver && (
        <div style={{ position: 'absolute', inset: 12, borderRadius: 20, border: `2px dashed ${appTheme.accent}`, background: 'rgba(9,15,29,0.82)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ color: appTheme.text, fontSize: 18, fontWeight: 800 }}>📥 Отпустите файл или фото для отправки в «{displayName}»</div>
        </div>
      )}

      {effectBurst.key > 0 && effectBurst.emoji && <div key={effectBurst.key} className="nc-effect-burst">{effectBurst.emoji}</div>}

      {/* Non-dimming Telegram Message Context Menu + Floating Reactions Pill */}
      {msgCtxMenu && (
        <div className="tg-ctx-backdrop" onClick={() => setMsgCtxMenu(null)}>
          <div
            className="tg-react-pill"
            onClick={(e) => e.stopPropagation()}
            style={{
              left: Math.max(12, Math.min(window.innerWidth - 320, msgCtxMenu.x - 40)),
              top: Math.max(40, Math.min(window.innerHeight - 360, msgCtxMenu.y - 46)),
              background: appTheme.glassStrong,
              display: 'flex', alignItems: 'center', gap: 6,
            }}
          >
            {QUICK_REACTIONS.map((em) => (
              <button key={em} type="button" onClick={() => { toggleReaction(msgCtxMenu.msg, em); setMsgCtxMenu(null); }} style={{ background: 'transparent', border: 'none', fontSize: 19, cursor: 'pointer' }}>
                {em}
              </button>
            ))}
            {recentCustomEmojis.slice(0, 4).map((tok) => {
              const m = tok.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
              const uri = m ? customEmojiMap[`${m[1]}:${m[2]}`] : '';
              if (!m || !uri) return null;
              return (
                <button key={tok} type="button" onClick={() => { toggleReaction(msgCtxMenu.msg, `ce~${m[1]}~${m[2]}`); setMsgCtxMenu(null); }} style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex' }}>
                  <img src={uri} alt="" style={{ width: 20, height: 20, borderRadius: 4 }} />
                </button>
              );
            })}
          </div>

          <div
            className="tg-ctx-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              left: Math.min(window.innerWidth - 250, msgCtxMenu.x),
              top: Math.min(window.innerHeight - 330, msgCtxMenu.y),
              background: appTheme.glassStrong,
            }}
          >
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setReplyTo({ id: msgCtxMenu.msg.id, author: msgCtxMenu.msg.author || 'Пользователь', text: decodeMsgText(msgCtxMenu.msg.text) || 'Медиа' }); setMsgCtxMenu(null); }}>
              <CornerUpRight size={15} /> Ответить
            </button>
            {!!decodeMsgText(msgCtxMenu.msg.text) && (
              <>
                <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setQuoteModalMsg(msgCtxMenu.msg); setQuoteText(decodeMsgText(msgCtxMenu.msg.text)); setMsgCtxMenu(null); }}>
                  <Scissors size={15} /> Цитировать часть
                </button>
                <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { translateMessage(msgCtxMenu.msg); setMsgCtxMenu(null); }}>
                  <Languages size={15} /> Перевести (RU ↔ EN)
                </button>
              </>
            )}
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setForwardMsg(msgCtxMenu.msg); setMsgCtxMenu(null); }}>
              <Forward size={15} /> Переслать
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setSelectionMode(true); setSelectedIds([msgCtxMenu.msg.id]); setMsgCtxMenu(null); }}>
              <CheckSquare size={15} /> Выбрать несколько
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setReactionsDetailMsg(msgCtxMenu.msg); setMsgCtxMenu(null); }}>
              <Eye size={15} /> Прочтения и реакции
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { desktopBridge.copyText(decodeMsgText(msgCtxMenu.msg.text)); showToast('Скопировано', undefined, 'info'); setMsgCtxMenu(null); }}>
              <Copy size={15} /> Копировать текст
            </button>
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={async () => {
                const m = msgCtxMenu.msg;
                setMsgCtxMenu(null);
                const nextPins = [{ id: m.id, text: decodeMsgText(m.text) || 'Медиа', author: m.author || '' }, ...pinnedList.filter((p: any) => p.id !== m.id)].slice(0, 5);
                await update(ref(rtdb, `chats/${chatId}`), { pinnedMsgs: nextPins, pinnedMsg: nextPins[0] });
              }}
            >
              <Pin size={15} /> Закрепить
            </button>
            {msgCtxMenu.msg.uid === me?.uid && msgCtxMenu.msg.type === 'text' && (
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setEditingMsg({ id: msgCtxMenu.msg.id, text: decodeMsgText(msgCtxMenu.msg.text) }); setText(decodeMsgText(msgCtxMenu.msg.text)); setMsgCtxMenu(null); }}>
                <Edit3 size={15} /> Редактировать
              </button>
            )}
            <button type="button" className="tg-ctx-row" style={{ color: '#fb923c' }} onClick={() => { if (me?.uid) update(ref(rtdb, `messages/${chatId}/${msgCtxMenu.msg.id}/hiddenFor`), { [me.uid]: true }); setMsgCtxMenu(null); }}>
              <EyeOff size={15} /> Удалить только у меня
            </button>
            {(msgCtxMenu.msg.uid === me?.uid || chat.type === 'dm' || chat.owner === me?.uid) && (
              <button type="button" className="tg-ctx-row" style={{ color: '#ef4444' }} onClick={() => { remove(ref(rtdb, `messages/${chatId}/${msgCtxMenu.msg.id}`)); setMsgCtxMenu(null); }}>
                <Trash2 size={15} /> Удалить у всех
              </button>
            )}
          </div>
        </div>
      )}

      {/* Non-dimming Send Options Popup */}
      {sendCtxMenu && (
        <div className="tg-ctx-backdrop" onClick={() => setSendCtxMenu(null)}>
          <div className="tg-react-pill" onClick={(e) => e.stopPropagation()} style={{ right: 16, bottom: 196, background: appTheme.glassStrong, display: 'flex', gap: 6 }}>
            {['🔥', '🎉', '❤️', '⚡', '💎'].map((ef) => (
              <button key={ef} type="button" onClick={() => { setSendCtxMenu(null); sendTextOrSaveEdit(false, ef); }} style={{ background: 'transparent', border: 'none', fontSize: 19, cursor: 'pointer' }}>{ef}</button>
            ))}
          </div>
          <div className="tg-ctx-card" onClick={(e) => e.stopPropagation()} style={{ right: 16, bottom: 64, background: appTheme.glassStrong }}>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setSendCtxMenu(null); setShowFormatBar((v) => !v); }}>Форматирование (Aa)</button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setSendCtxMenu(null); sendTextOrSaveEdit(true); }}>🔇 Отправить без звука</button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => handleScheduleMessage(60 * 1000)}>⏰ Через 1 минуту</button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => handleScheduleMessage(5 * 60 * 1000)}>⏰ Через 5 минут</button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => handleScheduleMessage(30 * 60 * 1000)}>⏰ Через 30 минут</button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => handleScheduleMessage(60 * 60 * 1000)}>⏰ Через 1 час</button>
          </div>
        </div>
      )}

      {/* Non-dimming Chat Menu Popup */}
      {chatCtxMenu && (
        <div className="tg-ctx-backdrop" onClick={() => setChatCtxMenu(null)}>
          <div className="tg-ctx-card" onClick={(e) => e.stopPropagation()} style={{ right: 14, top: 88, width: 256, background: appTheme.glassStrong }}>
            {(chat.type === 'group' || chat.type === 'channel') && (
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setChatCtxMenu(null); onChangeRightDrawer('admin'); }}>
                🛡️ Темы, Инвайты, Админы
              </button>
            )}
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={async () => {
                setChatCtxMenu(null);
                const recent = messages.slice(-25).map((m) => `${m.author}: ${decodeMsgText(m.text)}`).filter((s) => s.length > 4).join('\n');
                if (!recent) return showToast('Нет текстовых сообщений', undefined, 'info');
                showToast('ИИ анализирует переписку...', undefined, 'info');
                try {
                  const summary = await callAiHubProvider(`Сделай краткий пересказ:\n${recent}`, { maxChars: 700 });
                  showDialog({ title: '✨ ИИ-пересказ чата', message: summary });
                } catch (e: any) {
                  showToast('Ошибка ИИ', e?.message || '', 'error');
                }
              }}
            >
              ✨ ИИ-пересказ переписки
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { const cur = chatSoundTones[chatId] || 'default'; const next = cur === 'default' ? 'crystal' : cur === 'crystal' ? 'retro' : cur === 'retro' ? 'silent' : 'default'; setChatSoundTone(chatId, next); showToast('Звук чата', next, 'info'); }}>
              🔔 Звук: {chatSoundTones[chatId] || 'default'}
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setChatCtxMenu(null); desktopBridge.exportChat({ chatName: displayName, messages, format: 'html' }); }}>
              📤 Экспорт в HTML (Python)
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.accent }} onClick={() => { setChatCtxMenu(null); const pass = window.prompt('Пароль для .ncvault:'); if (pass) desktopBridge.exportChat({ chatName: displayName, messages, format: 'ncvault', password: pass }); }}>
              🔒 Экспорт AES-256 (.ncvault)
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setChatCtxMenu(null); onOpenAiSettings(); }}>
              ⚙️ Настройки ИИ Хаба
            </button>
          </div>
        </div>
      )}

      {/* Attach & PhotoEditor & PackPreview Modals */}
      <AttachSheetModal
        visible={showAttachModal}
        canGiftPirozhki={!!partnerUid}
        onClose={() => setShowAttachModal(false)}
        onPickPhotoForEditor={(url) => setPhotoEditorUrl(url)}
        onSendFile={async (f) => pushChatMessage({ ...buildBasePayload(), type: 'file', fileUrl: f.dataUrl, fileName: f.fileName, fileSize: f.fileSize, mimeType: f.mimeType, text: '' }, `📎 ${f.fileName}`)}
        onSendMusic={async (t) => pushChatMessage({ ...buildBasePayload(), type: 'music', audioUrl: t.dataUrl, musicTitle: t.title, musicArtist: t.artist, duration: t.durationSec, fileSize: t.fileSize, text: '' }, `🎵 ${t.title}`)}
        onSendPoll={async (q, opts, cfg) => pushChatMessage({ ...buildBasePayload(), type: 'poll', text: `📊 ${q}`, pollQuestion: q, pollOptions: opts.map((l, idx) => ({ id: String(idx), text: l, votes: {} })), pollAnonymous: cfg.anonymous, pollMultiple: cfg.multiple, pollQuiz: cfg.isQuiz, pollCorrectIdx: cfg.correctIdx }, `📊 ${q}`)}
        onSendChecklist={async (title, items) => pushChatMessage({ ...buildBasePayload(), type: 'checklist', checklistTitle: title, checklistItems: items.map((t, idx) => ({ id: String(idx), text: t, doneBy: {} })), text: `✅ ${title}` }, `✅ ${title}`)}
        onSendLocation={async (title, lat, lng) => pushChatMessage({ ...buildBasePayload(), type: 'location', locTitle: title, lat, lng, text: `📍 ${title}` }, `📍 ${title}`)}
        onSendPirozhki={async (amount, note) => pushChatMessage({ ...buildBasePayload(), type: 'pirozhki_gift', amount, note, text: `🥧 Подарено ${amount} пирожков!${note ? `\n${note}` : ''}` }, `🥧 Подарок ${amount}`)}
        onSendContact={async (u) => pushChatMessage({ ...buildBasePayload(), type: 'text', text: `👤 Контакт: @${u.nick}` }, `👤 ${u.nick}`)}
        onSendVideoNote={async (coverUrl, audioUrl, dur) => pushChatMessage({ ...buildBasePayload(), type: 'video_note', coverUrl, audioUrl, voiceUrl: audioUrl, duration: dur, text: '' }, `⭕ Кружок`)}
      />

      <PhotoEditorModal
        visible={!!photoEditorUrl}
        initialDataUrl={photoEditorUrl}
        onClose={() => setPhotoEditorUrl('')}
        onSend={async (meta: PhotoSendMeta) => {
          setPhotoEditorUrl('');
          await pushChatMessage(
            {
              ...buildBasePayload(),
              type: 'photo',
              photoUrl: meta.dataUrl,
              caption: meta.caption,
              text: meta.caption,
              photoSpoiler: meta.spoiler,
              captionAbove: meta.captionAbove,
              selfDestructSec: meta.selfDestructSec || 0,
            },
            meta.caption ? `📷 ${meta.caption}` : '📷 Фото'
          );
        }}
      />

      <StickerPackPreviewModal
        visible={!!previewStickerUrl || !!previewEmojiPackId}
        stickerUrl={previewStickerUrl}
        customEmojiPackId={previewEmojiPackId}
        onClose={() => { setPreviewStickerUrl(''); setPreviewEmojiPackId(''); }}
        onSendSticker={async (url, emoji) => pushChatMessage({ ...buildBasePayload(), type: 'sticker', stickerUrl: url, text: emoji || '✨ Стикер' }, '✨ Стикер')}
        onSelectCustomEmoji={(tok) => handleTextChange(`${text}${tok}`)}
      />

      {/* Quote Part Modal */}
      {quoteModalMsg && (
        <div onClick={() => setQuoteModalMsg(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 380, background: appTheme.glassStrong, borderRadius: 18, padding: 16, border: `1px solid ${appTheme.border}` }}>
            <div style={{ color: appTheme.text, fontWeight: 800, marginBottom: 8 }}>✂️ Цитировать фрагмент</div>
            <textarea rows={3} value={quoteText} onChange={(e) => setQuoteText(e.target.value)} style={{ width: '100%', padding: 9, borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, marginBottom: 10 }} />
            <button type="button" onClick={() => { setReplyTo({ id: quoteModalMsg.id, author: quoteModalMsg.author || 'Пользователь', text: decodeMsgText(quoteModalMsg.text), quote: quoteText.trim() }); setQuoteModalMsg(null); }} style={{ width: '100%', padding: 9, borderRadius: 10, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}>
              Применить цитату
            </button>
          </div>
        </div>
      )}

      {/* Forward Modal */}
      {forwardMsg && (
        <div onClick={() => setForwardMsg(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 380, maxHeight: '75vh', background: appTheme.glassStrong, borderRadius: 18, padding: 16, border: `1px solid ${appTheme.border}`, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: appTheme.text, fontWeight: 800 }}>↪️ Переслать сообщение</span>
              <label style={{ fontSize: 11.5, color: appTheme.textSub }}><input type="checkbox" checked={hideFwdAuthor} onChange={(e) => setHideFwdAuthor(e.target.checked)} /> Скрыть автора</label>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {chats.map((c) => {
                const pUid = c.type === 'dm' && me ? (c.members || []).find((m) => m !== me.uid) : undefined;
                const nm = c.type === 'saved' || c.id.startsWith('fav_') ? 'Избранное' : (pUid ? usersMap[pUid]?.nick : c.name) || 'Чат';
                return (
                  <button
                    type="button"
                    key={c.id}
                    onClick={async () => {
                      await set(push(ref(rtdb, `messages/${c.id}`)), {
                        ...forwardMsg, id: undefined, uid: me!.uid, author: me!.nick, at: Date.now(),
                        forwardedFrom: { author: forwardMsg.author || 'Пользователь', hideAuthor: hideFwdAuthor },
                      });
                      setForwardMsg(null);
                      setActiveChatId(c.id);
                      showToast('Переслано', nm, 'success');
                    }}
                    style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: 'rgba(255,255,255,0.05)', color: appTheme.text, textAlign: 'left', cursor: 'pointer', fontWeight: 600 }}
                  >
                    {nm}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Reactions / Views Detail Modal */}
      {reactionsDetailMsg && (
        <div onClick={() => setReactionsDetailMsg(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 340, background: appTheme.glassStrong, borderRadius: 18, padding: 16, border: `1px solid ${appTheme.border}` }}>
            <div style={{ color: appTheme.text, fontWeight: 800, marginBottom: 8 }}>👁️ Прочтения и реакции</div>
            <div style={{ color: appTheme.textSub, fontSize: 12.5, marginBottom: 8 }}>Просмотров: {Object.keys(reactionsDetailMsg.views || {}).length}</div>
            {Object.entries(reactionsDetailMsg.reactions || {}).map(([em, uMap]) => (
              <div key={em} style={{ color: appTheme.text, fontSize: 12.5, marginBottom: 4 }}>
                {em}: {Object.keys(uMap || {}).map((u) => usersMap[u]?.nick || u).join(', ')}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Scheduled Messages Queue Modal */}
      {showSchedList && (
        <div onClick={() => setShowSchedList(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 380, background: appTheme.glassStrong, borderRadius: 18, padding: 16, border: `1px solid ${appTheme.border}` }}>
            <div style={{ color: appTheme.text, fontWeight: 800, marginBottom: 10 }}>⏰ Отложенные ({scheduledMsgs.length})</div>
            {scheduledMsgs.map((s) => (
              <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: `1px solid ${appTheme.border}` }}>
                <div style={{ color: appTheme.text, fontSize: 12.5 }}>{s.preview} · {formatTime(s.sendAt)}</div>
                <button type="button" onClick={() => remove(ref(rtdb, `scheduled_messages/${chatId}/${s.id}`))} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer' }}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
