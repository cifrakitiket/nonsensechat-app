import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { onValue, push, ref, remove, set, update } from 'firebase/database';
import {
  ArrowDown,
  ArrowLeft,
  Camera,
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
  Forward,
  Languages,
  Mic,
  MoreVertical,
  PanelRight,
  Paperclip,
  Pause,
  Phone,
  Pin,
  Play,
  Scissors,
  Search,
  Send,
  Smile,
  Trash2,
  Type,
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
  stripMarkdownPreview,
  toArray,
} from '@/utils/formatters';
import { applyMarkdownFormat, FormatAction } from '@/utils/markdownFormat';
import { evalInlineMath } from '@/utils/inlineCalc';
import { FramedAvatar, PrefixBadge, SpecialBadges } from './AvatarView';
import { FormattedMessageText } from './FormattedMessageText';
import { EmojiStickerDrawer } from './EmojiStickerDrawer';
import { StickerPackPreviewModal } from './StickerPackPreviewModal';
import { PhotoEditorModal, PhotoSendMeta } from './PhotoEditorModal';
import { AttachSheetModal } from './AttachSheetModal';
import { LiveGroupCallBanner } from './GroupCallOverlay';
import { RightDrawerMode } from './RightInfoDrawer';
import { DockedFormatBar, FloatingSelectionFormatPopup } from './MessageFormatEditor';
import { createLongPressHandlers, SmartAnchorRect, SmartContextMenu, toAnchorRect } from './SmartContextMenu';
import { desktopBridge } from '@/services/desktopBridge';

interface ChatWorkspaceProps {
  chat: ChatItem | null;
  onOpenUserProfile: (u: UserProfile) => void;
  rightDrawerMode: RightDrawerMode;
  onChangeRightDrawer: (mode: RightDrawerMode, commentPost?: MessageItem | null) => void;
  onOpenLightbox: (url: string) => void;
  onMessagesChange: (msgs: MessageItem[]) => void;
  onOpenAiSettings: () => void;
  showBackButton?: boolean;
  onBack?: () => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  chat,
  onOpenUserProfile,
  rightDrawerMode,
  onChangeRightDrawer,
  onOpenLightbox,
  onMessagesChange,
  onOpenAiSettings,
  showBackButton = false,
  onBack,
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
    startGroupCall,
    callAiHubProvider,
    unlockPaidPostWithPirozhki,
    globalAudioTrack,
    globalAudioPlaying,
    playGlobalAudio,
    toggleGlobalAudioPause,
    chatSoundTones,
    setChatSoundTone,
    saveChatScroll,
    getChatScroll,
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

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activePinIdx, setActivePinIdx] = useState(0);
  const [activeTopicId, setActiveTopicId] = useState('all');

  const [showEmojiDrawer, setShowEmojiDrawer] = useState(false);
  const [attachMenu, setAttachMenu] = useState<{ x: number; y: number; anchorRect?: SmartAnchorRect } | null>(null);
  const [showAttachModal, setShowAttachModal] = useState(false);
  const [photoEditorUrl, setPhotoEditorUrl] = useState('');
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [msgCtxMenu, setMsgCtxMenu] = useState<{
    msg: MessageItem;
    x: number;
    y: number;
    anchorRect?: SmartAnchorRect;
    isMe: boolean;
  } | null>(null);
  const [sendCtxMenu, setSendCtxMenu] = useState<{ x: number; y: number; anchorRect?: SmartAnchorRect } | null>(null);
  const [chatCtxMenu, setChatCtxMenu] = useState<{ x: number; y: number; anchorRect?: SmartAnchorRect } | null>(null);
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  const [selectionPopup, setSelectionPopup] = useState<{ open: boolean; anchorX: number; linkMode: boolean }>({
    open: false,
    anchorX: 160,
    linkMode: false,
  });
  const composerBoxRef = useRef<HTMLDivElement | null>(null);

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
  const [effectBurst, setEffectBurst] = useState<{ key: number; emoji: string }>({ key: 0, emoji: '' });
  const [aiGenerating, setAiGenerating] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceTimerRef = useRef<any>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const feedBottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimeoutRef = useRef<any>(null);
  const scrollAnchorRef = useRef<{ chatId: string; id: string; shift: number; wasAtBottom: boolean; prevCount: number }>({
    chatId: '',
    id: '',
    shift: 0,
    wasAtBottom: true,
    prevCount: 0,
  });
  const [showScrollDownBtn, setShowScrollDownBtn] = useState(false);
  const [unreadBelowCount, setUnreadBelowCount] = useState(0);
  const [highlightMsgId, setHighlightMsgId] = useState<string>('');
  const [loadedPhotoIds, setLoadedPhotoIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!chatId) return;
    setReplyTo(null);
    setEditingMsg(null);
    setSelectionMode(false);
    setSelectedIds([]);
    setSearchOpen(false);
    setSearchQuery('');
    setActiveTopicId('all');
    setAttachMenu(null);
    setSelectionPopup({ open: false, anchorX: 160, linkMode: false });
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
      if (me?.uid) update(ref(rtdb, `chats/${chatId}/lastReadAt`), { [me.uid]: Date.now() }).catch(() => {});
    });

    const unsubTyping = onValue(ref(rtdb, `typing/${chatId}`), (snap) => {
      const val = snap.val() || {};
      const now = Date.now();
      let found: 'typing' | 'recording' | null = null;
      Object.keys(val).forEach((u) => {
        if (u === me?.uid) return;
        const entry = val[u];
        if (entry && now - (entry.at || 0) < 6000) found = entry.mode === 'recording' ? 'recording' : 'typing';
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

  useEffect(() => {
    if (!chatId || scheduledMsgs.length === 0) return;
    const iv = setInterval(() => {
      const now = Date.now();
      scheduledMsgs.forEach(async (s) => {
        if (s.sendAt && s.sendAt <= now && s.payload) {
          await remove(ref(rtdb, `scheduled_messages/${chatId}/${s.id}`)).catch(() => {});
          await pushChatMessage(s.payload, s.preview || s.payload.text || 'Отложенное');
        }
      });
    }, 3000);
    return () => clearInterval(iv);
  }, [chatId, scheduledMsgs]);

  // Capture ScrollTopState right before DOM updates (tdesktop list_widget rememberScrollAnchor pattern)
  const captureFeedAnchor = () => {
    const el = feedRef.current;
    if (!el || !chatId) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const wasAtBottom = distFromBottom < 85;
    saveChatScroll(chatId, el.scrollTop);
    setShowScrollDownBtn(!wasAtBottom);
    if (wasAtBottom) setUnreadBelowCount(0);

    let anchorId = '';
    let anchorShift = 0;
    const children = el.querySelectorAll<HTMLElement>('[data-msg-id]');
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.offsetTop + child.offsetHeight > el.scrollTop + 4) {
        anchorId = child.dataset.msgId || '';
        anchorShift = el.scrollTop - child.offsetTop;
        break;
      }
    }
    scrollAnchorRef.current = {
      ...scrollAnchorRef.current,
      chatId,
      id: anchorId,
      shift: anchorShift,
      wasAtBottom,
    };
  };

  useLayoutEffect(() => {
    const el = feedRef.current;
    if (!el || !chatId) return;
    const anchor = scrollAnchorRef.current;
    const switchedChat = anchor.chatId !== chatId;
    const prevCount = switchedChat ? 0 : anchor.prevCount;
    const addedCount = messages.length - prevCount;
    scrollAnchorRef.current.chatId = chatId;
    scrollAnchorRef.current.prevCount = messages.length;

    if (switchedChat) {
      const saved = getChatScroll(chatId);
      if (saved !== null) {
        el.scrollTop = saved;
        const dist = el.scrollHeight - saved - el.clientHeight;
        setShowScrollDownBtn(dist > 85);
      } else {
        el.scrollTop = el.scrollHeight;
        setShowScrollDownBtn(false);
      }
      setUnreadBelowCount(0);
      return;
    }

    const lastMsg = messages[messages.length - 1];
    const sentByMe = lastMsg && lastMsg.uid === me?.uid;

    if (anchor.wasAtBottom || sentByMe) {
      el.scrollTo({ top: el.scrollHeight, behavior: addedCount <= 2 ? 'smooth' : 'auto' });
      setShowScrollDownBtn(false);
      setUnreadBelowCount(0);
    } else if (anchor.id) {
      const target = el.querySelector<HTMLElement>(`[data-msg-id="${anchor.id}"]`);
      if (target) {
        el.scrollTop = target.offsetTop + anchor.shift;
      }
      if (addedCount > 0) setUnreadBelowCount((c) => c + addedCount);
    }
  }, [messages.length, chatId]);

  const jumpToMessage = (targetId: string) => {
    const el = document.getElementById(`msg_${targetId}`);
    if (!el) return showToast('Сообщение за пределами загруженной истории', undefined, 'info');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightMsgId(targetId);
    setTimeout(() => {
      setHighlightMsgId((cur) => (cur === targetId ? '' : cur));
    }, 1650);
  };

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
      if (searchOpen && searchQuery.trim()) {
        if (!decodeMsgText(m.text).toLowerCase().includes(searchQuery.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [messages, me?.uid, chat?.autoDeleteMs, chat?.topicsEnabled, activeTopicId, searchOpen, searchQuery]);

  const emitTyping = (mode: 'typing' | 'recording' | null) => {
    if (!chatId || !me?.uid) return;
    if (mode) set(ref(rtdb, `typing/${chatId}/${me.uid}`), { mode, at: Date.now() }).catch(() => {});
    else remove(ref(rtdb, `typing/${chatId}/${me.uid}`)).catch(() => {});
  };

  useLayoutEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(140, Math.max(34, ta.scrollHeight))}px`;
  }, [text, chatId]);

  const measureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const computeSelectionAnchorX = (ta: HTMLTextAreaElement, start: number, end: number) => {
    const boxW = composerBoxRef.current?.clientWidth || 420;
    const mid = Math.round((start + end) / 2);
    const beforeMid = ta.value.slice(0, mid);
    const lineStart = beforeMid.lastIndexOf('\n') + 1;
    const linePrefix = beforeMid.slice(lineStart);
    if (!measureCanvasRef.current) measureCanvasRef.current = document.createElement('canvas');
    const ctx = measureCanvasRef.current.getContext('2d');
    if (ctx) ctx.font = "13.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif";
    const textPx = ctx ? ctx.measureText(linePrefix).width : linePrefix.length * 7;
    const rawX = ta.offsetLeft + 6 + (textPx % Math.max(120, ta.clientWidth - 12));
    return Math.max(155, Math.min(boxW - 155, rawX));
  };

  const syncComposerSelection = (openOnSelect = true) => {
    const ta = inputRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? 0;
    setSelectionRange({ start, end });
    if (end > start && openOnSelect) {
      setSelectionPopup((prev) => ({
        open: true,
        anchorX: computeSelectionAnchorX(ta, start, end),
        linkMode: prev.linkMode,
      }));
    } else if (start === end && !selectionPopup.linkMode) {
      setSelectionPopup((prev) => (prev.open ? { ...prev, open: false } : prev));
    }
  };

  const applyEditorFormat = (action: FormatAction, linkUrl?: string) => {
    const ta = inputRef.current;
    const s = ta?.selectionStart ?? selectionRange.start;
    const e = ta?.selectionEnd ?? selectionRange.end;
    const res = applyMarkdownFormat(text, s, e, action, linkUrl);
    handleTextChange(res.nextText);
    setSelectionRange({ start: res.nextStart, end: res.nextEnd });
    setSelectionPopup((prev) => ({ ...prev, linkMode: false, open: res.nextEnd > res.nextStart && prev.open }));
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(res.nextStart, res.nextEnd);
    });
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
    if (silent) payload.silent = true;
    setText('');
    setShowEmojiDrawer(false);
    const cleanPreview = stripMarkdownPreview(clean).replace(/\[ce:[^\]]+\]/g, '🎨');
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
    showToast('Отложено', `Через ${Math.round(delayMs / 60000)} мин.`, 'success');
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
      if (options.some((o) => o.votes?.[me.uid])) return showToast('Ответ уже дан', undefined, 'info');
      target.votes[me.uid] = true;
      await update(ref(rtdb, `messages/${chatId}/${msg.id}`), { pollOptions: options });
      return;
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
      setTranslationsMap((p) => ({ ...p, [msg.id]: data?.responseData?.translatedText || raw }));
    } catch {
      setTranslationsMap((p) => ({ ...p, [msg.id]: raw }));
    }
  };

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
    return Object.values(usersMap).filter((u) => u.uid !== me?.uid && (!q || u.nick.toLowerCase().includes(q))).slice(0, 5);
  }, [text, usersMap, me?.uid]);
  const shortcodeSuggestions = useMemo(() => {
    const m = text.match(/:([a-z0-9_]{1,12})$/i);
    return m ? EMOJI_SHORTCODES.filter((e) => e.code.startsWith(m[1].toLowerCase())).slice(0, 6) : [];
  }, [text]);
  const templateSuggestions = useMemo(() => {
    const m = text.match(/^\/([a-zA-Zа-яА-ЯёЁ0-9_]*)$/);
    return m ? quickTemplates.filter((t) => !m[1] || t.cmd.includes(m[1].toLowerCase())).slice(0, 5) : [];
  }, [text, quickTemplates]);

  if (!chat) {
    return (
      <div
        className={chatWallpaper !== 'none' ? `wp-${chatWallpaper}` : ''}
        style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: appTheme.textSub }}
      >
        <div style={{ padding: '7px 16px', borderRadius: 999, background: 'rgba(23,33,43,0.78)', fontSize: 13 }}>
          Выберите чат, чтобы начать общение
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
      title: m.type === 'music' ? `${m.musicArtist || ''} — ${m.musicTitle}` : `ГС · ${m.author || displayName}`,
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
      {/* Clean Telegram Desktop Chat Header (no avatar clutter in header text, max 4 clean monochrome buttons) */}
      <div
        style={{
          height: 54, minHeight: 54, padding: '0 14px', background: appTheme.glass,
          borderBottom: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          {showBackButton && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="tg-icon-btn"
              title="К списку чатов (Esc)"
              style={{ color: appTheme.textSub, width: 30, height: 30 }}
            >
              <ArrowLeft size={17} />
            </button>
          )}
          <div
            onClick={() => (partner ? onOpenUserProfile(partner) : onChangeRightDrawer(rightDrawerMode === 'info' ? null : 'info'))}
            style={{ cursor: 'pointer', minWidth: 0 }}
          >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: appTheme.text, fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {displayName}
            </span>
            {partner && <SpecialBadges user={partner} />}
          </div>
          <div style={{ color: partnerTyping ? appTheme.accent : appTheme.textSub, fontSize: 12, marginTop: 1 }}>
            {partnerTyping === 'recording'
              ? 'записывает голосовое...'
              : partnerTyping === 'typing'
              ? 'печатает...'
              : isSaved
              ? 'облачное хранилище'
              : isAiHub
              ? 'ИИ-ассистент'
              : partner
              ? partner.online ? 'в сети' : formatLastSeen(partner.lastSeen)
              : `${(chat.members || []).length} участн.`}
          </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className="tg-icon-btn"
            title="Поиск"
            style={{ color: searchOpen ? appTheme.accent : appTheme.textSub }}
          >
            <Search size={17} />
          </button>
          {(partnerUid || chat.type === 'group' || chat.type === 'channel') && (
            <button
              type="button"
              onClick={() =>
                partnerUid
                  ? startCall({ uid: partnerUid, nick: displayName, avatar: partner?.avatar, isVideo: false, chatId })
                  : startGroupCall({ chatId, chatName: displayName, avatar: chat.avatar, initialVideo: false })
              }
              className="tg-icon-btn"
              title={partnerUid ? 'Позвонить' : 'Групповой звонок'}
              style={{ color: appTheme.textSub }}
            >
              <Phone size={17} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onChangeRightDrawer(rightDrawerMode === 'info' ? null : 'info')}
            className="tg-icon-btn"
            title="Сведения о чате"
            style={{ color: rightDrawerMode ? appTheme.accent : appTheme.textSub }}
          >
            <PanelRight size={17} />
          </button>
          <button
            type="button"
            onClick={(e) => setChatCtxMenu({ x: e.clientX, y: e.clientY, anchorRect: toAnchorRect(e.currentTarget) })}
            className="tg-icon-btn"
            title="Ещё"
            style={{ color: appTheme.textSub }}
          >
            <MoreVertical size={17} />
          </button>
        </div>
      </div>

      {/* Inline Search Strip */}
      {searchOpen && (
        <div style={{ padding: '7px 14px', background: appTheme.glass, borderBottom: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Search size={14} color={appTheme.accent} />
          <input
            type="text"
            autoFocus
            placeholder="Поиск сообщений..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, background: 'transparent', border: 'none', color: appTheme.text, fontSize: 13 }}
          />
          <button type="button" onClick={() => { setSearchOpen(false); setSearchQuery(''); }} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* Pinned Banner */}
      {pinnedList.length > 0 && (
        <div
          onClick={() => {
            const target = pinnedList[activePinIdx % pinnedList.length];
            document.getElementById(`msg_${target?.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setActivePinIdx((i) => (i + 1) % pinnedList.length);
          }}
          style={{
            padding: '6px 14px', background: appTheme.glass, borderBottom: `1px solid ${appTheme.border}`,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <div style={{ width: 2, height: 24, borderRadius: 2, background: appTheme.accent }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ color: appTheme.accent, fontSize: 11.5, fontWeight: 600 }}>Закреплённое сообщение</div>
              <div style={{ color: appTheme.textSub, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {pinnedList[activePinIdx % pinnedList.length]?.text}
              </div>
            </div>
          </div>
          <Pin size={14} color={appTheme.textSub} />
        </div>
      )}

      {/* Forum Topics */}
      {chat.topicsEnabled && (
        <div style={{ padding: '6px 14px', borderBottom: `1px solid ${appTheme.border}`, display: 'flex', gap: 6, overflowX: 'auto', background: appTheme.glass }}>
          <button
            type="button"
            onClick={() => setActiveTopicId('all')}
            style={{ padding: '3px 10px', borderRadius: 999, border: 'none', cursor: 'pointer', fontSize: 11.5, fontWeight: 600, background: activeTopicId === 'all' ? appTheme.accent : 'rgba(255,255,255,0.06)', color: activeTopicId === 'all' ? '#0e1621' : appTheme.text }}
          >
            Все
          </button>
          {topicsList.map((tp) => (
            <button
              type="button"
              key={tp.id}
              onClick={() => setActiveTopicId(tp.id)}
              style={{ padding: '3px 10px', borderRadius: 999, border: 'none', cursor: 'pointer', fontSize: 11.5, fontWeight: 600, background: activeTopicId === tp.id ? appTheme.accent : 'rgba(255,255,255,0.06)', color: activeTopicId === tp.id ? '#0e1621' : appTheme.text }}
            >
              {tp.icon || '💬'} {tp.title}
            </button>
          ))}
        </div>
      )}

      {(chat.type === 'group' || chat.type === 'channel') && (
        <LiveGroupCallBanner chatId={chatId} chatName={displayName} avatar={chat.avatar} />
      )}

      {/* Multi-Select Toolbar */}
      {selectionMode && (
        <div style={{ padding: '7px 14px', background: appTheme.glass, borderBottom: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ color: appTheme.text, fontWeight: 600, fontSize: 13 }}>Выбрано: {selectedIds.length}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => {
                const first = visibleMessages.find((m) => selectedIds.includes(m.id));
                if (first) setForwardMsg(first);
                setSelectionMode(false);
              }}
              style={{ border: 'none', borderRadius: 8, background: appTheme.accent, color: '#0e1621', padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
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
              style={{ border: 'none', borderRadius: 8, background: 'rgba(239,68,68,0.2)', color: '#ef4444', padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              Удалить
            </button>
            <button type="button" onClick={() => { setSelectionMode(false); setSelectedIds([]); }} style={{ border: 'none', background: 'transparent', color: appTheme.textSub, cursor: 'pointer' }}>
              Отмена
            </button>
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div
        ref={feedRef}
        onScroll={captureFeedAnchor}
        style={{ flex: 1, overflowY: 'auto', padding: '10px 18px', display: 'flex', flexDirection: 'column', gap: 4, position: 'relative' }}
      >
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
                  <span style={{ padding: '3px 12px', borderRadius: 999, background: 'rgba(23,33,43,0.75)', color: appTheme.text, fontSize: 12, fontWeight: 500 }}>
                    {curDay}
                  </span>
                </div>
              )}

              <div
                id={`msg_${msg.id}`}
                data-msg-id={msg.id}
                onClick={() => {
                  if (selectionMode) {
                    setSelectedIds((prevIds) => (prevIds.includes(msg.id) ? prevIds.filter((x) => x !== msg.id) : [...prevIds, msg.id]));
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const bubbleEl = e.currentTarget.querySelector<HTMLElement>('[data-msg-bubble]') || e.currentTarget;
                  setMsgCtxMenu({ msg, x: e.clientX, y: e.clientY, anchorRect: toAnchorRect(bubbleEl), isMe });
                }}
                {...createLongPressHandlers((cx, cy, host) => {
                  const bubbleEl = host.querySelector<HTMLElement>('[data-msg-bubble]') || host;
                  setMsgCtxMenu({ msg, x: cx, y: cy, anchorRect: toAnchorRect(bubbleEl), isMe });
                })}
                className={highlightMsgId === msg.id ? 'tg-msg-highlight' : undefined}
                style={{
                  display: 'flex',
                  justifyContent: isMe ? 'flex-end' : 'flex-start',
                  alignItems: 'flex-end',
                  gap: 8,
                  padding: '2px 4px',
                  background: selected ? 'rgba(106,179,243,0.14)' : 'transparent',
                  borderRadius: 8,
                }}
              >
                {selectionMode && <input type="checkbox" checked={selected} readOnly style={{ alignSelf: 'center' }} />}

                {!isMe && chat.type !== 'dm' && (
                  <FramedAvatar
                    uri={authorProfile?.avatar}
                    name={msg.author || '?'}
                    size={32}
                    frameId={authorProfile?.steamFrame}
                    onClick={() => authorProfile && onOpenUserProfile(authorProfile)}
                  />
                )}

                {msg.type === 'sticker' && msg.stickerUrl ? (
                  <div
                    data-msg-bubble={msg.id}
                    style={{
                      maxWidth: 180,
                      borderRadius: 12,
                      boxShadow:
                        msgCtxMenu?.msg.id === msg.id
                          ? `0 0 0 1.5px ${appTheme.accent}, 0 8px 24px rgba(0,0,0,0.34)`
                          : 'none',
                      transition: 'box-shadow 0.14s ease',
                    }}
                  >
                    <img
                      src={msg.stickerUrl}
                      alt=""
                      onClick={() => setPreviewStickerUrl(msg.stickerUrl!)}
                      style={{ width: 152, height: 152, objectFit: 'contain', cursor: 'pointer', display: 'block' }}
                    />
                    <div style={{ textAlign: 'right', fontSize: 11, color: appTheme.textSub, marginTop: 2 }}>{formatTime(msg._atMs)}</div>
                  </div>
                ) : (
                  <div
                    data-msg-bubble={msg.id}
                    style={{
                      maxWidth: 520,
                      minWidth: 90,
                      padding: '7px 11px 6px',
                      borderRadius: isMe ? '12px 12px 4px 12px' : '12px 12px 12px 4px',
                      background: isMe ? appTheme.bubbleOut : appTheme.bubbleIn,
                      boxShadow:
                        msgCtxMenu?.msg.id === msg.id
                          ? `0 0 0 1.5px ${appTheme.accent}, 0 8px 26px rgba(0,0,0,0.38)`
                          : '0 1px 2px rgba(0,0,0,0.22)',
                      transition: 'box-shadow 0.14s ease',
                    }}
                  >
                    {/* Author name ONLY inside groups or AI Hub (like Telegram Desktop) */}
                    {(!isMe || msg.isAi) && (chat.type === 'group' || msg.isAi) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
                        <span
                          onClick={() => authorProfile && onOpenUserProfile(authorProfile)}
                          style={{ color: appTheme.accent, fontSize: 12.5, fontWeight: 600, cursor: authorProfile ? 'pointer' : 'default' }}
                        >
                          {msg.author || 'Пользователь'}
                        </span>
                        {authorProfile && <SpecialBadges user={authorProfile} />}
                        {msg.prefix && <PrefixBadge text={msg.prefix} styleKey={msg.prefixStyle} soundUrl={msg.prefixSound} />}
                      </div>
                    )}

                    {msg.forwardedFrom && (
                      <div style={{ fontSize: 11.5, color: appTheme.accent, fontWeight: 500, marginBottom: 3 }}>
                        Переслано{msg.forwardedFrom.hideAuthor ? '' : ` от ${msg.forwardedFrom.author}`}
                      </div>
                    )}

                    {msg.replyTo && (
                      <div
                        onClick={() => jumpToMessage(msg.replyTo!.id)}
                        style={{
                          borderLeft: `2px solid ${appTheme.accent}`,
                          paddingLeft: 8,
                          marginBottom: 5,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ color: appTheme.accent, fontSize: 12, fontWeight: 600 }}>{msg.replyTo.author}</div>
                        <div style={{ color: appTheme.textSub, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {msg.replyTo.quote || msg.replyTo.text}
                        </div>
                      </div>
                    )}

                    {isLockedPaid ? (
                      <div style={{ padding: 10, textAlign: 'center' }}>
                        <div style={{ color: '#fbbf24', fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Платный пост · {msg.paidCost} 🥟</div>
                        <button
                          type="button"
                          onClick={async () => {
                            try { await unlockPaidPostWithPirozhki(chatId, msg.id, msg.uid, msg.paidCost!); showToast('Пост открыт', undefined, 'success'); }
                            catch (e: any) { showToast('Ошибка', e?.message || '', 'error'); }
                          }}
                          style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#fbbf24', color: '#000', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Открыть
                        </button>
                      </div>
                    ) : (
                      <>
                        {msg.captionAbove && msg.text && (
                          <FormattedMessageText
                            text={decodeMsgText(msg.text)} color={appTheme.text} accent={appTheme.accent}
                            fontSize={chatFontSize} highlightQuery={searchQuery} usersMap={usersMap} customEmojiMap={customEmojiMap}
                            onCustomEmojiPress={(pid) => setPreviewEmojiPackId(pid)} onMentionPress={(u) => usersMap[u] && onOpenUserProfile(usersMap[u])}
                            onCopyCode={(c) => { desktopBridge.copyText(c); showToast('Скопировано', undefined, 'info'); }}
                          />
                        )}

                        {(msg.type === 'photo' || msg.type === 'image' || msg.type === 'gif') && msg.photoUrl && (
                          <div
                            style={{
                              position: 'relative',
                              marginBottom: 4,
                              borderRadius: 8,
                              overflow: 'hidden',
                              aspectRatio: msg.photoWidth && msg.photoHeight ? `${msg.photoWidth} / ${msg.photoHeight}` : undefined,
                              backgroundImage: msg.photoThumb && !loadedPhotoIds[msg.id] ? `url("${msg.photoThumb}")` : undefined,
                              backgroundSize: 'cover',
                              backgroundPosition: 'center',
                            }}
                          >
                            <img
                              src={msg.photoUrl}
                              alt=""
                              onLoad={() => setLoadedPhotoIds((p) => (p[msg.id] ? p : { ...p, [msg.id]: true }))}
                              onClick={() => {
                                if (msg.photoSpoiler && !revealedSpoilers[msg.id]) setRevealedSpoilers((p) => ({ ...p, [msg.id]: true }));
                                else onOpenLightbox(msg.photoUrl!);
                              }}
                              style={{
                                maxWidth: '100%', maxHeight: 330, borderRadius: 8, cursor: 'pointer', display: 'block',
                                filter: msg.photoSpoiler && !revealedSpoilers[msg.id] ? 'blur(24px)' : 'none',
                                opacity: msg.photoThumb && !loadedPhotoIds[msg.id] ? 0.08 : 1,
                                transition: 'opacity 0.22s ease',
                              }}
                            />
                            {msg.selfDestructSec && <span style={{ position: 'absolute', top: 6, right: 6, background: 'rgba(0,0,0,0.6)', color: '#fb923c', fontSize: 10.5, fontWeight: 700, padding: '2px 6px', borderRadius: 999 }}>🔥 {msg.selfDestructSec}с</span>}
                          </div>
                        )}

                        {msg.type === 'file' && msg.fileUrl && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 2px' }}>
                            <button
                              type="button"
                              onClick={() => desktopBridge.saveFile({ dataUrl: msg.fileUrl, fileName: msg.fileName || 'file' })}
                              style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: appTheme.accent, color: '#0e1621', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                            >
                              <Download size={17} />
                            </button>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ color: appTheme.text, fontSize: 13.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{msg.fileName || 'Файл'}</div>
                              <div style={{ color: appTheme.textSub, fontSize: 11.5 }}>{formatBytes(msg.fileSize)}</div>
                            </div>
                          </div>
                        )}

                        {(msg.type === 'voice' || msg.type === 'music') && (msg.audioUrl || msg.voiceUrl) && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <button
                                type="button"
                                onClick={() => {
                                  if (globalAudioTrack?.id === msg.id) toggleGlobalAudioPause();
                                  else playGlobalAudio({ id: msg.id, chatId, chatName: displayName, title: msg.type === 'music' ? `${msg.musicArtist || ''} — ${msg.musicTitle}` : `ГС · ${msg.author || ''}`, audioUrl: (msg.audioUrl || msg.voiceUrl)! }, audioQueue);
                                }}
                                style={{ width: 36, height: 36, borderRadius: '50%', border: 'none', background: appTheme.accent, color: '#0e1621', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                {isAudioPlaying ? <Pause size={15} /> : <Play size={15} />}
                              </button>
                              <div>
                                <div style={{ color: appTheme.text, fontSize: 13, fontWeight: 600 }}>
                                  {msg.type === 'music' ? msg.musicTitle : 'Голосовое сообщение'}
                                </div>
                                <div style={{ color: appTheme.textSub, fontSize: 11.5 }}>{formatDuration(msg.duration || 3)}</div>
                              </div>
                              {msg.type === 'voice' && (
                                <button
                                  type="button"
                                  onClick={() => setTranscriptsMap((p) => ({ ...p, [msg.id]: p[msg.id] ? '' : (msg.transcript || `ГС (${formatDuration(msg.duration || 3)})`) }))}
                                  style={{ background: 'rgba(255,255,255,0.08)', border: 'none', color: appTheme.accent, borderRadius: 6, padding: '2px 6px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                                >
                                  Aa
                                </button>
                              )}
                            </div>
                            {transcriptsMap[msg.id] && <div style={{ fontSize: 12, color: appTheme.textSub, fontStyle: 'italic' }}>{transcriptsMap[msg.id]}</div>}
                          </div>
                        )}

                        {msg.type === 'video_note' && (msg.audioUrl || msg.voiceUrl) && (
                          <div
                            onClick={() => {
                              if (globalAudioTrack?.id === msg.id) toggleGlobalAudioPause();
                              else playGlobalAudio({ id: msg.id, chatId, chatName: displayName, title: `Кружок · ${msg.author}`, audioUrl: (msg.audioUrl || msg.voiceUrl)! });
                            }}
                            style={{ position: 'relative', width: 150, height: 150, borderRadius: '50%', overflow: 'hidden', cursor: 'pointer' }}
                          >
                            <img src={msg.coverUrl || me?.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.22)', color: '#fff' }}>
                              {isAudioPlaying ? <Pause size={24} /> : <Play size={24} />}
                            </div>
                          </div>
                        )}

                        {msg.type === 'poll' && (
                          <div style={{ minWidth: 230 }}>
                            <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>{msg.pollQuestion}</div>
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
                                    width: '100%', textAlign: 'left', marginBottom: 4, padding: '6px 9px', borderRadius: 8, border: 'none',
                                    background: voted ? 'rgba(106,179,243,0.25)' : 'rgba(255,255,255,0.06)', color: appTheme.text,
                                    fontSize: 12.5, cursor: 'pointer', display: 'flex', justifyContent: 'space-between',
                                  }}
                                >
                                  <span>{voted ? '✓ ' : ''}{opt.text}</span>
                                  <span style={{ color: appTheme.textSub }}>{pct}%</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {msg.type === 'checklist' && (
                          <div style={{ minWidth: 220 }}>
                            <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13.5, marginBottom: 5 }}>{msg.checklistTitle}</div>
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
                            style={{ background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: 8, padding: '7px 10px', color: appTheme.text, cursor: 'pointer', textAlign: 'left' }}
                          >
                            📍 {msg.locTitle || 'Геопозиция'}
                          </button>
                        )}

                        {msg.type === 'game' && (
                          <div style={{ textAlign: 'center', padding: '2px 10px' }}>
                            <div style={{ fontSize: 36 }}>{msg.gameEmoji || msg.text}</div>
                            <div style={{ color: appTheme.accent, fontSize: 12, fontWeight: 700 }}>{msg.gameValue}</div>
                          </div>
                        )}

                        {!msg.captionAbove && msg.text && msg.type !== 'poll' && msg.type !== 'checklist' && msg.type !== 'location' && msg.type !== 'game' && (
                          <FormattedMessageText
                            text={decodeMsgText(msg.text)} color={appTheme.text} accent={appTheme.accent}
                            fontSize={chatFontSize} highlightQuery={searchQuery} usersMap={usersMap} customEmojiMap={customEmojiMap}
                            onCustomEmojiPress={(pid) => setPreviewEmojiPackId(pid)} onMentionPress={(u) => usersMap[u] && onOpenUserProfile(usersMap[u])}
                            onCopyCode={(c) => { desktopBridge.copyText(c); showToast('Скопировано', undefined, 'info'); }}
                          />
                        )}

                        {translationsMap[msg.id] && (
                          <div style={{ marginTop: 5, paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: 12.5, color: appTheme.accent }}>
                            {translationsMap[msg.id]}
                          </div>
                        )}
                      </>
                    )}

                    {/* Reactions */}
                    {Object.keys(reactions).length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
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
                                display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 999, border: 'none',
                                background: mine ? 'rgba(106,179,243,0.28)' : 'rgba(255,255,255,0.08)',
                                color: appTheme.text, fontSize: 11.5, cursor: 'pointer',
                              }}
                            >
                              {ceUri ? <img src={ceUri} alt="" style={{ width: 15, height: 15, borderRadius: 3 }} /> : <span>{em}</span>}
                              <span style={{ fontWeight: 600 }}>{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Subtle inline meta row */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 3 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {chat.type === 'channel' && (
                          <button
                            type="button"
                            onClick={() => onChangeRightDrawer('comments', msg)}
                            style={{ background: 'transparent', border: 'none', color: appTheme.accent, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', padding: 0 }}
                          >
                            Комментарии ({Object.keys(msg.comments || {}).length})
                          </button>
                        )}
                        {msg.authorSignature && <span style={{ fontSize: 11, color: appTheme.textSub }}>{msg.authorSignature}</span>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: isMe ? 'rgba(255,255,255,0.62)' : appTheme.textSub, marginLeft: 'auto' }}>
                        {msg.edited && <span>ред.</span>}
                        <span>{formatTime(msg._atMs)}</span>
                        {isMe && <CheckCheck size={13} color={appTheme.accent} />}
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

      {/* Floating Telegram Desktop "Jump to Bottom" Button */}
      {showScrollDownBtn && (
        <button
          type="button"
          onClick={() => {
            if (feedRef.current) {
              feedRef.current.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' });
              setUnreadBelowCount(0);
              setShowScrollDownBtn(false);
            }
          }}
          title="В конец переписки"
          style={{
            position: 'absolute',
            right: 22,
            bottom: 72,
            width: 40,
            height: 40,
            borderRadius: '50%',
            border: `1px solid ${appTheme.border}`,
            background: appTheme.glassStrong,
            color: appTheme.text,
            boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
            backdropFilter: 'blur(16px)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 35,
          }}
        >
          <ArrowDown size={18} />
          {unreadBelowCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: -6,
                right: -4,
                minWidth: 18,
                height: 18,
                padding: '0 5px',
                borderRadius: 999,
                background: appTheme.accent,
                color: '#0e1621',
                fontSize: 10.5,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {unreadBelowCount > 99 ? '99+' : unreadBelowCount}
            </span>
          )}
        </button>
      )}

      {/* Contextual Suggestions Bar (Math, @mention, :shortcode, /template) */}
      {(calcResult || mentionSuggestions.length > 0 || shortcodeSuggestions.length > 0 || templateSuggestions.length > 0) && (
        <div style={{ padding: '5px 14px', background: appTheme.glass, borderTop: `1px solid ${appTheme.border}`, display: 'flex', gap: 8, overflowX: 'auto' }}>
          {calcResult && (
            <button type="button" onClick={() => handleTextChange(calcResult)} style={{ border: 'none', borderRadius: 7, background: appTheme.accentSoft, color: appTheme.accent, padding: '3px 9px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              = {calcResult}
            </button>
          )}
          {mentionSuggestions.map((u) => (
            <button key={u.uid} type="button" onClick={() => handleTextChange(text.replace(/@([a-zA-Zа-яА-ЯёЁ0-9_]*)$/, `@${u.nick} `))} style={{ border: 'none', borderRadius: 7, background: 'rgba(255,255,255,0.07)', color: appTheme.text, padding: '3px 8px', fontSize: 12, cursor: 'pointer' }}>
              @{u.nick}
            </button>
          ))}
          {shortcodeSuggestions.map((sc) => (
            <button key={sc.code} type="button" onClick={() => handleTextChange(text.replace(/:([a-z0-9_]{1,12})$/i, sc.emoji))} style={{ border: 'none', borderRadius: 7, background: 'rgba(255,255,255,0.07)', color: appTheme.text, padding: '3px 8px', fontSize: 12, cursor: 'pointer' }}>
              {sc.emoji} :{sc.code}
            </button>
          ))}
          {templateSuggestions.map((tp) => (
            <button key={tp.id} type="button" onClick={() => handleTextChange(tp.text)} style={{ border: 'none', borderRadius: 7, background: appTheme.accentSoft, color: appTheme.accent, padding: '3px 8px', fontSize: 12, cursor: 'pointer' }}>
              /{tp.cmd}
            </button>
          ))}
        </div>
      )}

      {/* Reply / Edit / Scheduled Bar */}
      {(replyTo || editingMsg || scheduledMsgs.length > 0) && (
        <div style={{ padding: '6px 14px', background: appTheme.glass, borderTop: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          {editingMsg ? (
            <div style={{ color: appTheme.accent, fontSize: 12.5 }}>Редактирование: <span style={{ color: appTheme.textSub }}>{editingMsg.text}</span></div>
          ) : replyTo ? (
            <div style={{ color: appTheme.accent, fontSize: 12.5 }}>Ответ <strong>{replyTo.author}</strong>: <span style={{ color: appTheme.textSub }}>{replyTo.quote || replyTo.text}</span></div>
          ) : (
            <button type="button" onClick={() => setShowSchedList(true)} style={{ background: 'transparent', border: 'none', color: appTheme.accent, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              Отложенные сообщения ({scheduledMsgs.length})
            </button>
          )}
          {(replyTo || editingMsg) && (
            <button type="button" onClick={() => { setReplyTo(null); setEditingMsg(null); setText(''); }} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {/* Docked Telegram Mini Text Editor */}
      {showFormatBar && (
        <DockedFormatBar
          text={text}
          selStart={selectionRange.start}
          selEnd={selectionRange.end}
          onApplyFormat={applyEditorFormat}
          onClose={() => setShowFormatBar(false)}
          appTheme={appTheme}
        />
      )}

      {/* Clean Minimalist Telegram Desktop Input Bar */}
      <div
        ref={composerBoxRef}
        style={{
          padding: '6px 10px',
          background: appTheme.glass,
          borderTop: `1px solid ${appTheme.border}`,
          display: 'flex',
          alignItems: 'flex-end',
          gap: 6,
          position: 'relative',
        }}
      >
        <FloatingSelectionFormatPopup
          visible={selectionPopup.open}
          text={text}
          selStart={selectionRange.start}
          selEnd={selectionRange.end}
          anchorX={selectionPopup.anchorX}
          linkMode={selectionPopup.linkMode}
          onSetLinkMode={(open) => setSelectionPopup((p) => ({ ...p, linkMode: open }))}
          onApplyFormat={applyEditorFormat}
          onClose={() => setSelectionPopup((p) => ({ ...p, open: false, linkMode: false }))}
          appTheme={appTheme}
        />

        <button
          type="button"
          onClick={(e) => {
            if (attachMenu) setAttachMenu(null);
            else setAttachMenu({ x: e.clientX, y: e.clientY, anchorRect: toAnchorRect(e.currentTarget) });
          }}
          className="tg-icon-btn"
          title="Прикрепить"
          style={{ color: attachMenu ? appTheme.accent : appTheme.textSub }}
        >
          <Paperclip size={19} />
        </button>

        <SmartContextMenu
          open={!!attachMenu}
          x={attachMenu?.x || 0}
          y={attachMenu?.y || 0}
          anchorRect={attachMenu?.anchorRect}
          placement="popover-above"
          gap={8}
          width={215}
          background={appTheme.glassStrong}
          onClose={() => setAttachMenu(null)}
        >
          <button
            type="button"
            className="tg-ctx-row"
            style={{ color: appTheme.text }}
            onClick={() => { setAttachMenu(null); setShowAttachModal(true); }}
          >
            <FileText size={15} color={appTheme.accent} /> Фото, Файл, Опрос...
          </button>
          <button
            type="button"
            className="tg-ctx-row"
            style={{ color: appTheme.text }}
            onClick={async () => {
              setAttachMenu(null);
              const shot = await desktopBridge.captureScreenshot(true);
              if (shot?.dataUrl) setPhotoEditorUrl(shot.dataUrl);
              else showToast('Скриншот', 'Доступно в ПК-клиенте', 'info');
            }}
          >
            <Camera size={15} color={appTheme.accent} /> Снимок экрана
          </button>
        </SmartContextMenu>

        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          onPaste={handlePaste}
          onSelect={() => syncComposerSelection(true)}
          onMouseUp={() => syncComposerSelection(true)}
          onKeyUp={() => syncComposerSelection(true)}
          onBlur={(e) => {
            if (!composerBoxRef.current?.contains(e.relatedTarget as Node)) {
              setSelectionPopup((p) => (p.open ? { ...p, open: false, linkMode: false } : p));
            }
          }}
          onContextMenu={(e) => {
            const ta = e.currentTarget;
            const s = ta.selectionStart ?? 0;
            const end = ta.selectionEnd ?? 0;
            if (end > s) {
              e.preventDefault();
              e.stopPropagation();
              setSelectionRange({ start: s, end });
              setSelectionPopup({ open: true, anchorX: computeSelectionAnchorX(ta, s, end), linkMode: false });
            }
          }}
          onChange={(e) => {
            handleTextChange(e.target.value);
            syncComposerSelection(false);
          }}
          onKeyDown={(e) => {
            const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
            if (mod) {
              const code = e.code;
              if (!e.shiftKey && code === 'KeyB') { e.preventDefault(); applyEditorFormat('bold'); return; }
              if (!e.shiftKey && code === 'KeyI') { e.preventDefault(); applyEditorFormat('italic'); return; }
              if (!e.shiftKey && code === 'KeyU') { e.preventDefault(); applyEditorFormat('underline'); return; }
              if (!e.shiftKey && code === 'KeyK') {
                e.preventDefault();
                const ta = e.currentTarget;
                const s = ta.selectionStart ?? 0;
                const end = ta.selectionEnd ?? 0;
                setSelectionRange({ start: s, end });
                setSelectionPopup({ open: true, anchorX: computeSelectionAnchorX(ta, s, end), linkMode: true });
                return;
              }
              if (e.shiftKey && code === 'KeyX') { e.preventDefault(); applyEditorFormat('strike'); return; }
              if (e.shiftKey && code === 'KeyP') { e.preventDefault(); applyEditorFormat('spoiler'); return; }
              if (e.shiftKey && code === 'KeyM') { e.preventDefault(); applyEditorFormat('code'); return; }
              if (e.shiftKey && (code === 'Period' || e.key === '>' || e.key === '.')) { e.preventDefault(); applyEditorFormat('quote'); return; }
              if (e.shiftKey && code === 'KeyN') { e.preventDefault(); applyEditorFormat('clear'); return; }
            }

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
              if (selectionPopup.open) {
                setSelectionPopup((p) => ({ ...p, open: false, linkMode: false }));
              } else {
                setReplyTo(null);
                setEditingMsg(null);
                setShowEmojiDrawer(false);
                setAttachMenu(null);
              }
            }
          }}
          placeholder={
            isRecording
              ? `Запись голосового ${formatDuration(recSec)}...`
              : aiGenerating
              ? 'ИИ печатает...'
              : 'Написать сообщение...'
          }
          style={{
            flex: 1, maxHeight: 140, resize: 'none', padding: '8px 6px',
            background: 'transparent', border: 'none', color: appTheme.text, fontSize: 13.5, lineHeight: 1.4,
          }}
        />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setShowFormatBar((v) => !v)}
          className="tg-icon-btn"
          title="Мини-редактор текста (Ctrl+B / Ctrl+Shift+P спойлер)"
          style={{ color: showFormatBar ? appTheme.accent : appTheme.textSub }}
        >
          <Type size={18} />
        </button>

        <button
          type="button"
          onClick={() => setShowEmojiDrawer((v) => !v)}
          className="tg-icon-btn"
          title="Эмодзи, Стикеры, GIF"
          style={{ color: showEmojiDrawer ? appTheme.accent : appTheme.textSub }}
        >
          <Smile size={20} />
        </button>

        {text.trim() ? (
          <button
            type="button"
            onClick={() => sendTextOrSaveEdit(false)}
            onContextMenu={(e) => {
              e.preventDefault();
              setSendCtxMenu({ x: e.clientX, y: e.clientY, anchorRect: toAnchorRect(e.currentTarget) });
            }}
            className="tg-icon-btn"
            title="Отправить (ПКМ — отложить / эффекты)"
            style={{ color: appTheme.accent }}
          >
            <Send size={19} />
          </button>
        ) : isRecording ? (
          <div style={{ display: 'flex', gap: 4 }}>
            <button type="button" onClick={() => stopVoiceRec(false)} className="tg-icon-btn" style={{ color: '#ef4444' }}><X size={18} /></button>
            <button type="button" onClick={() => stopVoiceRec(true)} className="tg-icon-btn" style={{ color: appTheme.accent }}><Send size={18} /></button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startVoiceRec}
            className="tg-icon-btn"
            title="Голосовое сообщение"
            style={{ color: appTheme.textSub }}
          >
            <Mic size={19} />
          </button>
        )}

        {showEmojiDrawer && (
          <div style={{ position: 'absolute', bottom: 54, right: 12, zIndex: 500 }}>
            <EmojiStickerDrawer
              onClose={() => setShowEmojiDrawer(false)}
              onSelectEmoji={(em) => handleTextChange(text + em)}
              onBackspace={() => handleTextChange(text.slice(0, -1))}
              onSelectCustomEmoji={(tok) => handleTextChange(`${text}${text && !text.endsWith(' ') ? ' ' : ''}${tok} `)}
              onSelectSticker={async (url, emoji) => {
                if (!me) return;
                setShowEmojiDrawer(false);
                await pushChatMessage({ ...buildBasePayload(), type: 'sticker', stickerUrl: url, text: emoji || '✨ Стикер' }, 'Стикер');
              }}
              onSelectGif={async (gifUrl) => {
                if (!me) return;
                setShowEmojiDrawer(false);
                await pushChatMessage({ ...buildBasePayload(), type: 'gif', photoUrl: gifUrl, text: '' }, 'GIF');
              }}
            />
          </div>
        )}
      </div>

      {/* Drag & Drop Overlay */}
      {dragOver && (
        <div style={{ position: 'absolute', inset: 10, borderRadius: 14, border: `2px dashed ${appTheme.accent}`, background: 'rgba(14,22,33,0.85)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ color: appTheme.text, fontSize: 16, fontWeight: 600 }}>Перетащите сюда для отправки</div>
        </div>
      )}

      {effectBurst.key > 0 && effectBurst.emoji && <div key={effectBurst.key} className="nc-effect-burst">{effectBurst.emoji}</div>}

      {/* Smart Non-dimming Message Context Menu (appears cleanly outside the bubble) */}
      <SmartContextMenu
        open={!!msgCtxMenu}
        x={msgCtxMenu?.x || 0}
        y={msgCtxMenu?.y || 0}
        anchorRect={msgCtxMenu?.anchorRect}
        placement={msgCtxMenu?.isMe ? 'message-out' : 'message-in'}
        gap={12}
        width={222}
        background={appTheme.glassStrong}
        onClose={() => setMsgCtxMenu(null)}
        reactionBar={
          msgCtxMenu ? (
            <>
              {QUICK_REACTIONS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => { toggleReaction(msgCtxMenu.msg, em); setMsgCtxMenu(null); }}
                  style={{ background: 'transparent', border: 'none', fontSize: 18, cursor: 'pointer' }}
                >
                  {em}
                </button>
              ))}
              {recentCustomEmojis.slice(0, 4).map((tok) => {
                const m = tok.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
                const uri = m ? customEmojiMap[`${m[1]}:${m[2]}`] : '';
                if (!m || !uri) return null;
                return (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => { toggleReaction(msgCtxMenu.msg, `ce~${m[1]}~${m[2]}`); setMsgCtxMenu(null); }}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex' }}
                  >
                    <img src={uri} alt="" style={{ width: 19, height: 19, borderRadius: 4 }} />
                  </button>
                );
              })}
            </>
          ) : undefined
        }
      >
        {msgCtxMenu && (
          <>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setReplyTo({ id: msgCtxMenu.msg.id, author: msgCtxMenu.msg.author || 'Пользователь', text: decodeMsgText(msgCtxMenu.msg.text) || 'Медиа' }); setMsgCtxMenu(null); }}>
              <CornerUpRight size={15} /> Ответить
            </button>
            {!!decodeMsgText(msgCtxMenu.msg.text) && (
              <>
                <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setQuoteModalMsg(msgCtxMenu.msg); setQuoteText(decodeMsgText(msgCtxMenu.msg.text)); setMsgCtxMenu(null); }}>
                  <Scissors size={15} /> Цитировать часть
                </button>
                <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { translateMessage(msgCtxMenu.msg); setMsgCtxMenu(null); }}>
                  <Languages size={15} /> Перевести
                </button>
              </>
            )}
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setForwardMsg(msgCtxMenu.msg); setMsgCtxMenu(null); }}>
              <Forward size={15} /> Переслать
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setSelectionMode(true); setSelectedIds([msgCtxMenu.msg.id]); setMsgCtxMenu(null); }}>
              <CheckSquare size={15} /> Выбрать
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setReactionsDetailMsg(msgCtxMenu.msg); setMsgCtxMenu(null); }}>
              <Eye size={15} /> Просмотры
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { desktopBridge.copyText(decodeMsgText(msgCtxMenu.msg.text)); showToast('Скопировано', undefined, 'info'); setMsgCtxMenu(null); }}>
              <Copy size={15} /> Копировать
            </button>
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={async () => {
                const m = msgCtxMenu.msg;
                setMsgCtxMenu(null);
                const nextPins = [{ id: m.id, text: stripMarkdownPreview(m.text) || 'Медиа', author: m.author || '' }, ...pinnedList.filter((p: any) => p.id !== m.id)].slice(0, 5);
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
              <EyeOff size={15} /> Удалить у себя
            </button>
            {(msgCtxMenu.msg.uid === me?.uid || chat.type === 'dm' || chat.owner === me?.uid) && (
              <button type="button" className="tg-ctx-row" style={{ color: '#ef4444' }} onClick={() => { remove(ref(rtdb, `messages/${chatId}/${msgCtxMenu.msg.id}`)); setMsgCtxMenu(null); }}>
                <Trash2 size={15} /> Удалить у всех
              </button>
            )}
          </>
        )}
      </SmartContextMenu>

      {/* Smart Non-dimming Send Options */}
      <SmartContextMenu
        open={!!sendCtxMenu}
        x={sendCtxMenu?.x || 0}
        y={sendCtxMenu?.y || 0}
        anchorRect={sendCtxMenu?.anchorRect}
        placement="popover-above"
        gap={8}
        width={215}
        background={appTheme.glassStrong}
        onClose={() => setSendCtxMenu(null)}
        reactionBar={
          sendCtxMenu ? (
            <>
              {['🔥', '🎉', '❤️', '⚡', '💎'].map((ef) => (
                <button key={ef} type="button" onClick={() => { setSendCtxMenu(null); sendTextOrSaveEdit(false, ef); }} style={{ background: 'transparent', border: 'none', fontSize: 18, cursor: 'pointer' }}>{ef}</button>
              ))}
            </>
          ) : undefined
        }
      >
        <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setSendCtxMenu(null); setShowFormatBar((v) => !v); }}>Форматирование</button>
        <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setSendCtxMenu(null); sendTextOrSaveEdit(true); }}>Без звука</button>
        <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => handleScheduleMessage(60 * 1000)}>Отложить (1 мин)</button>
        <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => handleScheduleMessage(5 * 60 * 1000)}>Отложить (5 мин)</button>
        <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => handleScheduleMessage(30 * 60 * 1000)}>Отложить (30 мин)</button>
      </SmartContextMenu>

      {/* Smart Non-dimming Chat Menu ⋮ */}
      <SmartContextMenu
        open={!!chatCtxMenu}
        x={chatCtxMenu?.x || 0}
        y={chatCtxMenu?.y || 0}
        anchorRect={chatCtxMenu?.anchorRect}
        placement="popover-below"
        gap={8}
        width={232}
        background={appTheme.glassStrong}
        onClose={() => setChatCtxMenu(null)}
      >
        {chatCtxMenu && (
          <>
            {partnerUid && (
              <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setChatCtxMenu(null); startCall({ uid: partnerUid, nick: displayName, avatar: partner?.avatar, isVideo: true, chatId }); }}>
                <Video size={15} /> Видеозвонок / Экран
              </button>
            )}
            {(chat.type === 'group' || chat.type === 'channel') && (
              <>
                <button
                  type="button"
                  className="tg-ctx-row"
                  style={{ color: appTheme.text }}
                  onClick={() => {
                    setChatCtxMenu(null);
                    startGroupCall({ chatId, chatName: displayName, avatar: chat.avatar, initialVideo: false });
                  }}
                >
                  <Phone size={15} /> Групповой звонок
                </button>
                <button
                  type="button"
                  className="tg-ctx-row"
                  style={{ color: appTheme.text }}
                  onClick={() => {
                    setChatCtxMenu(null);
                    startGroupCall({ chatId, chatName: displayName, avatar: chat.avatar, initialVideo: true });
                  }}
                >
                  <Video size={15} /> Групповой видеозвонок
                </button>
                <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setChatCtxMenu(null); onChangeRightDrawer('admin'); }}>
                  Управление чатом
                </button>
              </>
            )}
            <button
              type="button"
              className="tg-ctx-row"
              style={{ color: appTheme.text }}
              onClick={async () => {
                setChatCtxMenu(null);
                const recent = messages.slice(-25).map((m) => `${m.author}: ${decodeMsgText(m.text)}`).filter((s) => s.length > 4).join('\n');
                if (!recent) return showToast('Нет текстовых сообщений', undefined, 'info');
                showToast('ИИ анализирует чат...', undefined, 'info');
                try {
                  const summary = await callAiHubProvider(`Краткий пересказ:\n${recent}`, { maxChars: 700 });
                  showDialog({ title: 'ИИ-пересказ', message: summary });
                } catch (e: any) { showToast('Ошибка ИИ', e?.message || '', 'error'); }
              }}
            >
              ИИ-пересказ
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { const cur = chatSoundTones[chatId] || 'default'; const next = cur === 'default' ? 'crystal' : cur === 'crystal' ? 'silent' : 'default'; setChatSoundTone(chatId, next); showToast('Звук чата', next, 'info'); }}>
              Звук: {chatSoundTones[chatId] || 'default'}
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setChatCtxMenu(null); desktopBridge.exportChat({ chatName: displayName, messages, format: 'html' }); }}>
              Экспорт в HTML
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.accent }} onClick={() => { setChatCtxMenu(null); const pass = window.prompt('Пароль для .ncvault:'); if (pass) desktopBridge.exportChat({ chatName: displayName, messages, format: 'ncvault', password: pass }); }}>
              Экспорт AES-256
            </button>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setChatCtxMenu(null); onOpenAiSettings(); }}>
              Настройки ИИ
            </button>
          </>
        )}
      </SmartContextMenu>

      {/* Attach & PhotoEditor & PackPreview */}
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
          const opt = await desktopBridge.optimizeImageMeta(meta.dataUrl, 'photo');
          await pushChatMessage(
            {
              ...buildBasePayload(),
              type: 'photo',
              photoUrl: opt.dataUrl || meta.dataUrl,
              photoThumb: opt.thumbDataUrl || meta.thumbDataUrl || '',
              photoWidth: opt.width || meta.width || 0,
              photoHeight: opt.height || meta.height || 0,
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
        onSendSticker={async (url, emoji) => pushChatMessage({ ...buildBasePayload(), type: 'sticker', stickerUrl: url, text: emoji || '✨ Стикер' }, 'Стикер')}
        onSelectCustomEmoji={(tok) => handleTextChange(`${text}${tok}`)}
      />

      {quoteModalMsg && (
        <div onClick={() => setQuoteModalMsg(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 380, background: appTheme.glassStrong, borderRadius: 16, padding: 16, border: `1px solid ${appTheme.border}` }}>
            <div style={{ color: appTheme.text, fontWeight: 700, marginBottom: 8 }}>Цитировать фрагмент</div>
            <textarea rows={3} value={quoteText} onChange={(e) => setQuoteText(e.target.value)} style={{ width: '100%', padding: 9, borderRadius: 10, background: appTheme.glassInput, border: 'none', color: appTheme.text, marginBottom: 10 }} />
            <button type="button" onClick={() => { setReplyTo({ id: quoteModalMsg.id, author: quoteModalMsg.author || 'Пользователь', text: decodeMsgText(quoteModalMsg.text), quote: quoteText.trim() }); setQuoteModalMsg(null); }} style={{ width: '100%', padding: 9, borderRadius: 10, border: 'none', background: appTheme.accent, color: '#0e1621', fontWeight: 700, cursor: 'pointer' }}>
              Применить
            </button>
          </div>
        </div>
      )}

      {forwardMsg && (
        <div onClick={() => setForwardMsg(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 360, maxHeight: '72vh', background: appTheme.glassStrong, borderRadius: 16, padding: 16, border: `1px solid ${appTheme.border}`, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: appTheme.text, fontWeight: 700 }}>Переслать</span>
              <label style={{ fontSize: 11.5, color: appTheme.textSub }}><input type="checkbox" checked={hideFwdAuthor} onChange={(e) => setHideFwdAuthor(e.target.checked)} /> Без автора</label>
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
                    }}
                    className="tg-ctx-row"
                    style={{ color: appTheme.text }}
                  >
                    {nm}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {reactionsDetailMsg && (
        <div onClick={() => setReactionsDetailMsg(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 320, background: appTheme.glassStrong, borderRadius: 16, padding: 16, border: `1px solid ${appTheme.border}` }}>
            <div style={{ color: appTheme.text, fontWeight: 700, marginBottom: 8 }}>Просмотры: {Object.keys(reactionsDetailMsg.views || {}).length}</div>
            {Object.entries(reactionsDetailMsg.reactions || {}).map(([em, uMap]) => (
              <div key={em} style={{ color: appTheme.text, fontSize: 12.5, marginBottom: 4 }}>
                {em}: {Object.keys(uMap || {}).map((u) => usersMap[u]?.nick || u).join(', ')}
              </div>
            ))}
          </div>
        </div>
      )}

      {showSchedList && (
        <div onClick={() => setShowSchedList(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 360, background: appTheme.glassStrong, borderRadius: 16, padding: 16, border: `1px solid ${appTheme.border}` }}>
            <div style={{ color: appTheme.text, fontWeight: 700, marginBottom: 10 }}>Отложенные ({scheduledMsgs.length})</div>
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
