import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { limitToLast, onValue, push, query, ref, remove, set, update } from 'firebase/database';
import {
  ArrowDown,
  ArrowLeft,
  Camera,
  CheckSquare,
  ChevronRight,
  Copy,
  CornerUpRight,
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
  Phone,
  Pin,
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
  formatDuration,
  formatLastSeen,
  formatTime,
  stripMarkdownPreview,
  toArray,
} from '@/utils/formatters';
import { applyMarkdownFormat, FormatAction } from '@/utils/markdownFormat';
import { evalInlineMath } from '@/utils/inlineCalc';
import { FramedAvatar, SpecialBadges } from './AvatarView';
import { ChatFeedActions, ChatMessagesFeed } from './ChatMessagesFeed';
import { EmojiStickerDrawer } from './EmojiStickerDrawer';
import { StickerPackPreviewModal } from './StickerPackPreviewModal';
import { PhotoEditorModal, PhotoSendMeta } from './PhotoEditorModal';
import { AttachSheetModal, AttachTabKey } from './AttachSheetModal';
import { LiveGroupCallBanner } from './GroupCallOverlay';
import { RightDrawerMode } from './RightInfoDrawer';
import { DockedFormatBar, FloatingSelectionFormatPopup } from './MessageFormatEditor';
import { SmartAnchorRect, SmartContextMenu, toAnchorRect } from './SmartContextMenu';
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
    pendingJumpTarget,
    clearPendingJumpTarget,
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
    isOnlineConnected,
    unreadMentionsMap,
    clearChatMentions,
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
  const [optimisticMsgs, setOptimisticMsgs] = useState<MessageItem[]>([]);
  const [msgLimit, setMsgLimit] = useState<number>(100);
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean>(false);
  const [savedFilter, setSavedFilter] = useState<string>('all');
  const [viewOnceNext, setViewOnceNext] = useState<boolean>(false);
  const [viewOnceModalMsg, setViewOnceModalMsg] = useState<MessageItem | null>(null);
  const [seenMentionIds, setSeenMentionIds] = useState<Record<string, boolean>>({});
  const roomCacheTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [text, setText] = useState('');
  const [partnerTyping, setPartnerTyping] = useState<'typing' | 'recording' | null>(null);
  const [replyTo, setReplyTo] = useState<{ id: string; author: string; text: string; quote?: string; uid?: string } | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activePinIdx, setActivePinIdx] = useState(0);
  const [activeTopicId, setActiveTopicId] = useState('all');

  const [showEmojiDrawer, setShowEmojiDrawer] = useState(false);
  const [emojiDrawerDocked, setEmojiDrawerDocked] = useState<boolean>(() => {
    try { return localStorage.getItem('nc_emoji_docked') === '1'; } catch { return false; }
  });
  const toggleEmojiDock = () => {
    setEmojiDrawerDocked((prev) => {
      const next = !prev;
      try { localStorage.setItem('nc_emoji_docked', next ? '1' : '0'); } catch {}
      return next;
    });
  };
  const [attachMenu, setAttachMenu] = useState<{ x: number; y: number; anchorRect?: SmartAnchorRect } | null>(null);
  const [showAttachModal, setShowAttachModal] = useState(false);
  const [attachInitialTab, setAttachInitialTab] = useState<AttachTabKey>('media');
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
  const scrollRafRef = useRef<number>(0);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDraftSavedRef = useRef<{ chatId: string; text: string }>({ chatId: '', text: '' });
  const latestComposerRef = useRef<string>('');
  const lastTypingEmitRef = useRef<number>(0);
  const prevTextareaMetaRef = useRef<{ chatId: string; len: number; lines: number }>({ chatId: '', len: 0, lines: 1 });
  const stampedViewsRef = useRef<Set<string>>(new Set());
  const feedActionsRef = useRef<ChatFeedActions>(null as any);
  latestComposerRef.current = text;

  useEffect(() => {
    setMsgLimit(100);
    setHasMoreOlder(false);
    setOptimisticMsgs([]);
    setSavedFilter('all');
    setViewOnceNext(false);
    setViewOnceModalMsg(null);
    setSeenMentionIds({});
    if (!chatId) return;
    try {
      const rawCached = localStorage.getItem(`nc_desk_room_v32_${chatId}`);
      if (rawCached) {
        const parsed = JSON.parse(rawCached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages((prev) => (prev.length > 0 ? prev : parsed));
        }
      }
    } catch {}
  }, [chatId]);

  useEffect(() => {
    if (!chatId) return;
    const prevSavedChatId = chatId;
    setReplyTo(null);
    setEditingMsg(null);
    setSelectionMode(false);
    setSelectedIds([]);
    setSearchOpen(false);
    setSearchQuery('');
    setActiveTopicId('all');
    setAttachMenu(null);
    setSelectionPopup({ open: false, anchorX: 160, linkMode: false });
    const initialDraft = drafts[chatId] || '';
    lastDraftSavedRef.current = { chatId, text: initialDraft };
    latestComposerRef.current = initialDraft;
    setText(initialDraft);
    inputRef.current?.focus();

    const unsubMsgs = onValue(query(ref(rtdb, `messages/${chatId}`), limitToLast(msgLimit)), (snap) => {
      const val = snap.val() || {};
      const list: MessageItem[] = Object.keys(val)
        .filter((k) => val[k] && typeof val[k] === 'object')
        .map((k) => ({ ...val[k], id: k, _atMs: Number(val[k].at || val[k].timestamp || val[k].createdAt || 0) }))
        .sort((a, b) => (a._atMs! - b._atMs!) || a.id.localeCompare(b.id));
      setMessages(list);
      setHasMoreOlder(list.length >= msgLimit);
      setOptimisticMsgs((prev) => (prev.length === 0 ? prev : prev.filter((o) => !val[o.id])));
      onMessagesChange(list);
      desktopBridge.cacheMessages(chatId, list);
      if (me?.uid) update(ref(rtdb, `chats/${chatId}/lastReadAt`), { [me.uid]: Date.now() }).catch(() => {});

      if (roomCacheTimerRef.current) clearTimeout(roomCacheTimerRef.current);
      roomCacheTimerRef.current = setTimeout(() => {
        try {
          const light = list.slice(-35).map((m) => ({
            id: m.id,
            uid: m.uid,
            author: m.author || '',
            at: m.at || m._atMs || 0,
            _atMs: m._atMs || 0,
            type: m.type || 'text',
            text: typeof m.text === 'string' ? m.text.slice(0, 1200) : '',
            replyTo: m.replyTo || undefined,
            reactions: m.reactions || undefined,
            edited: !!m.edited,
            views: m.views || undefined,
            viewOnce: !!m.viewOnce,
            destroyed: !!m.destroyed,
            duration: m.duration || 0,
            fileName: m.fileName || '',
            fileSize: m.fileSize || 0,
            photoUrl: typeof m.photoUrl === 'string' && m.photoUrl.length < 24000 ? m.photoUrl : '',
          }));
          localStorage.setItem(`nc_desk_room_v32_${chatId}`, JSON.stringify(light));
        } catch {}
      }, 900);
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
      if (draftTimerRef.current) {
        clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
      if (prevSavedChatId && lastDraftSavedRef.current.text !== latestComposerRef.current) {
        setDraft(prevSavedChatId, latestComposerRef.current);
      }
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
      if (roomCacheTimerRef.current) {
        clearTimeout(roomCacheTimerRef.current);
        roomCacheTimerRef.current = null;
      }
      unsubMsgs();
      unsubTyping();
      unsubSched();
    };
  }, [chatId, me?.uid, msgLimit]);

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

  // Automatic Telegram-style view counting (batches missing views/${me.uid} when chat is open & visible)
  useEffect(() => {
    if (!chatId || !me?.uid || messages.length === 0) return;
    const stampVisible = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      const patch: Record<string, any> = {};
      let count = 0;
      for (const m of messages) {
        if (!m?.id) continue;
        if (m.views && m.views[me.uid]) {
          stampedViewsRef.current.add(`${chatId}:${m.id}`);
          continue;
        }
        const key = `${chatId}:${m.id}`;
        if (stampedViewsRef.current.has(key)) continue;
        stampedViewsRef.current.add(key);
        patch[`${m.id}/views/${me.uid}`] = now;
        count++;
        if (count >= 45) break;
      }
      if (count > 0) {
        update(ref(rtdb, `messages/${chatId}`), patch).catch(() => {});
      }
    };
    stampVisible();
    window.addEventListener('focus', stampVisible);
    document.addEventListener('visibilitychange', stampVisible);
    return () => {
      window.removeEventListener('focus', stampVisible);
      document.removeEventListener('visibilitychange', stampVisible);
    };
  }, [chatId, messages, me?.uid]);

  // Capture ScrollTopState coalesced per frame so scrolling stays 120fps without redundant state writes
  const captureFeedAnchor = useCallback(() => {
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const el = feedRef.current;
      if (!el || !chatId) return;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      const wasAtBottom = distFromBottom < 85;
      saveChatScroll(chatId, el.scrollTop);
      setShowScrollDownBtn((prev) => (prev === !wasAtBottom ? prev : !wasAtBottom));
      if (wasAtBottom) setUnreadBelowCount((c) => (c === 0 ? c : 0));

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
    });
  }, [chatId]);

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
    const found = messages.find((m) => m.id === targetId);
    if (!found) return showToast('Сообщение не найдено в истории', undefined, 'info');
    if (found.topicId && activeTopicId !== 'all' && found.topicId !== activeTopicId) {
      setActiveTopicId(found.topicId);
    }
    if (searchQuery) setSearchQuery('');
    requestAnimationFrame(() => {
      const el = document.getElementById(`msg_${targetId}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightMsgId(targetId);
      setTimeout(() => {
        setHighlightMsgId((cur) => (cur === targetId ? '' : cur));
      }, 1750);
    });
  };

  const pinnedList = useMemo(() => {
    if (Array.isArray(chat?.pinnedMsgs) && chat!.pinnedMsgs.length > 0) return chat!.pinnedMsgs;
    if (chat?.pinnedMsg) return [chat.pinnedMsg];
    return [];
  }, [chat?.pinnedMsgs, chat?.pinnedMsg]);

  const mergedMessages = useMemo(() => {
    if (optimisticMsgs.length === 0) return messages;
    const known = new Set(messages.map((m) => m.id));
    const extras = optimisticMsgs.filter((o) => !known.has(o.id));
    return extras.length > 0 ? [...messages, ...extras] : messages;
  }, [messages, optimisticMsgs]);

  const maxOtherReadAt = useMemo(() => {
    if (isSaved) return Number.MAX_SAFE_INTEGER;
    const map = chat?.lastReadAt && typeof chat.lastReadAt === 'object' ? chat.lastReadAt : {};
    let maxTs = 0;
    Object.keys(map).forEach((u) => {
      if (u !== me?.uid) {
        const v = Number(map[u]) || 0;
        if (v > maxTs) maxTs = v;
      }
    });
    return maxTs;
  }, [chat?.lastReadAt, me?.uid, isSaved]);

  const visibleMessages = useMemo(() => {
    const autoDelMs = Number(chat?.autoDeleteMs) || 0;
    const now = Date.now();
    return mergedMessages.filter((m) => {
      if (me?.uid && m.hiddenFor?.[me.uid]) return false;
      if (autoDelMs > 0 && m._atMs && now - m._atMs > autoDelMs) return false;
      if (chat?.topicsEnabled && activeTopicId !== 'all' && m.topicId !== activeTopicId) return false;
      if (isSaved && savedFilter !== 'all') {
        if (savedFilter === 'media') {
          return !!(m.photoUrl || m.coverUrl || m.videoUrl || m.type === 'gif' || m.type === 'video_note' || m.type === 'photo');
        }
        if (savedFilter === 'files') return !!(m.type === 'file' || m.fileUrl);
        if (savedFilter === 'links') return /https?:\/\/[^\s]+/i.test(String(m.text || ''));
        if (savedFilter === 'voice') return !!(m.type === 'voice' || m.type === 'music' || m.audioUrl || m.voiceUrl);
        if (!decodeMsgText(m.text).toLowerCase().includes(savedFilter.toLowerCase())) return false;
      }
      if (searchOpen && searchQuery.trim()) {
        if (!decodeMsgText(m.text).toLowerCase().includes(searchQuery.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [mergedMessages, me?.uid, chat?.autoDeleteMs, chat?.topicsEnabled, activeTopicId, isSaved, savedFilter, searchOpen, searchQuery]);

  const pendingMentionTargets = useMemo(() => {
    if (!me?.uid || !chatId || isSaved || isAiHub) return [];
    const hasBadge = (unreadMentionsMap[chatId] || 0) > 0;
    const myNickLower = (me.nickLower || me.nick || '').toLowerCase();
    const myLastRead = Number(chat?.lastReadAt?.[me.uid]) || 0;
    return messages
      .slice(-80)
      .filter((m) => {
        if (!m?.id || m.uid === me.uid || seenMentionIds[m.id]) return false;
        if (!hasBadge && myLastRead > 0 && (m._atMs || 0) <= myLastRead) return false;
        const txt = String(m.text || '').toLowerCase();
        const isMention = !!myNickLower && txt.includes(`@${myNickLower}`);
        const isReplyToMe =
          m.replyTo?.uid === me.uid ||
          (!!myNickLower && String(m.replyTo?.author || '').toLowerCase() === myNickLower);
        return isMention || isReplyToMe;
      })
      .map((m) => m.id);
  }, [messages, me?.uid, me?.nick, me?.nickLower, chatId, isSaved, isAiHub, unreadMentionsMap, seenMentionIds, chat?.lastReadAt]);

  const jumpToNextUnreadMention = () => {
    if (pendingMentionTargets.length === 0) {
      if (chatId) clearChatMentions(chatId);
      return;
    }
    const targetId = pendingMentionTargets[0];
    setSeenMentionIds((prev) => ({ ...prev, [targetId]: true }));
    if (pendingMentionTargets.length <= 1 && chatId) clearChatMentions(chatId);
    jumpToMessage(targetId);
  };

  // Guaranteed scroll + highlight jump when opened from OS notification, toast overlay, or FTS5 search
  useEffect(() => {
    if (!pendingJumpTarget || pendingJumpTarget.chatId !== chatId || messages.length === 0) return;
    const desiredId = pendingJumpTarget.msgId || '';
    let resolvedId = desiredId;
    if (desiredId) {
      const targetMsg = messages.find((m) => m.id === desiredId);
      if (!targetMsg && hasMoreOlder && msgLimit < 600) {
        setMsgLimit((prev) => prev + 200);
        return;
      }
      if (targetMsg) {
        if (targetMsg.topicId && activeTopicId !== 'all' && targetMsg.topicId !== activeTopicId) {
          setActiveTopicId(targetMsg.topicId);
          return;
        }
        if (searchQuery) {
          setSearchQuery('');
          return;
        }
      }
    } else if (visibleMessages.length > 0) {
      resolvedId = visibleMessages[visibleMessages.length - 1].id;
    }

    if (!resolvedId) return;
    const nonce = pendingJumpTarget.nonce;
    let cancelled = false;
    let attempts = 0;
    const tryScroll = () => {
      if (cancelled) return;
      const el = document.getElementById(`msg_${resolvedId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightMsgId(resolvedId);
        clearPendingJumpTarget(nonce);
        setTimeout(() => {
          setHighlightMsgId((cur) => (cur === resolvedId ? '' : cur));
        }, 1850);
      } else if (attempts < 12) {
        attempts++;
        setTimeout(tryScroll, 55);
      } else {
        clearPendingJumpTarget(nonce);
      }
    };
    const raf = requestAnimationFrame(tryScroll);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [pendingJumpTarget, chatId, messages, visibleMessages, activeTopicId, searchQuery]);

  const emitTyping = (mode: 'typing' | 'recording' | null) => {
    if (!chatId || !me?.uid) return;
    if (mode === 'typing') {
      const now = Date.now();
      if (now - lastTypingEmitRef.current < 2200) return;
      lastTypingEmitRef.current = now;
      set(ref(rtdb, `typing/${chatId}/${me.uid}`), { mode, at: now }).catch(() => {});
    } else if (mode === 'recording') {
      lastTypingEmitRef.current = Date.now();
      set(ref(rtdb, `typing/${chatId}/${me.uid}`), { mode, at: Date.now() }).catch(() => {});
    } else {
      lastTypingEmitRef.current = 0;
      remove(ref(rtdb, `typing/${chatId}/${me.uid}`)).catch(() => {});
    }
  };

  useLayoutEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    const prev = prevTextareaMetaRef.current;
    const lineCount = text.split('\n').length;
    const shrunk = prev.chatId !== chatId || text.length < prev.len || lineCount < prev.lines;
    prevTextareaMetaRef.current = { chatId, len: text.length, lines: lineCount };

    if (!text) {
      if (ta.style.height !== '34px') ta.style.height = '34px';
      return;
    }
    if (shrunk) {
      ta.style.height = 'auto';
      const targetH = Math.min(140, Math.max(34, ta.scrollHeight));
      ta.style.height = `${targetH}px`;
    } else if (ta.scrollHeight > ta.clientHeight + 2) {
      const targetH = Math.min(140, Math.max(34, ta.scrollHeight));
      ta.style.height = `${targetH}px`;
    }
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
    latestComposerRef.current = val;
    setText(val);
    if (chatId) {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
      draftTimerRef.current = setTimeout(() => {
        draftTimerRef.current = null;
        lastDraftSavedRef.current = { chatId, text: val };
        setDraft(chatId, val);
      }, 350);
    }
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

  const extractMentionUids = (rawText?: string): string[] => {
    if (!rawText) return [];
    const matches = String(rawText).match(/@([a-zA-Zа-яА-ЯёЁ0-9_]+)/g);
    if (!matches) return [];
    const uids = new Set<string>();
    matches.forEach((tok) => {
      const handle = tok.slice(1).toLowerCase();
      const hit = Object.values(usersMap).find(
        (u) => u.uid !== me?.uid && ((u.nickLower || u.nick || '').toLowerCase() === handle || u.nick.toLowerCase() === handle)
      );
      if (hit) uids.add(hit.uid);
    });
    return Array.from(uids);
  };

  const consumeViewOnceMedia = (msg: MessageItem) => {
    if (!msg?.id || !msg.viewOnce || !chatId || msg.uid === me?.uid) return;
    update(ref(rtdb, `messages/${chatId}/${msg.id}`), {
      destroyed: true,
      photoUrl: null,
      audioUrl: null,
      voiceUrl: null,
      videoUrl: null,
    }).catch(() => {});
  };

  const pushChatMessage = async (payload: any, previewText: string, silent = false, existingKey?: string) => {
    const now = Date.now();
    const enriched = me?.uid
      ? { ...payload, views: { ...(payload.views || {}), [me.uid]: now } }
      : payload;
    const msgRef = existingKey
      ? ref(rtdb, `messages/${chatId}/${existingKey}`)
      : push(ref(rtdb, `messages/${chatId}`));
    const msgKey = existingKey || msgRef.key || `opt_${now}`;
    const mentionUids = extractMentionUids(enriched.text);

    setOptimisticMsgs((prev) => [
      ...prev.filter((o) => o.id !== msgKey),
      {
        ...enriched,
        id: msgKey,
        _atMs: now,
        _sendStatus: 'sending',
        _retryPayload: enriched,
        _retryPreview: previewText,
      },
    ]);

    try {
      await set(msgRef, enriched);
      await update(ref(rtdb, `chats/${chatId}`), {
        lastMsg: previewText,
        lastMsgAt: now,
        lastMsgId: msgKey,
        lastMsgUid: me?.uid || '',
        lastMsgSilent: silent,
        lastMsgMentionUids: mentionUids.length > 0 ? mentionUids : null,
        lastMsgReplyToUid: enriched.replyTo?.uid || null,
      });
    } catch {
      setOptimisticMsgs((prev) =>
        prev.map((o) => (o.id === msgKey ? { ...o, _sendStatus: 'error' } : o))
      );
    }
  };

  const sendTextOrSaveEdit = async (silent = false, effectEmoji = '') => {
    const clean = text.trim();
    if (!clean || !me || !chatId) return;
    emitTyping(null);
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    lastDraftSavedRef.current = { chatId, text: '' };
    latestComposerRef.current = '';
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
          const isOnce = viewOnceNext;
          if (isOnce) setViewOnceNext(false);
          const voicePayload: any = { ...buildBasePayload(), type: 'voice', audioUrl: dataUrl, voiceUrl: dataUrl, duration: dur, text: '' };
          if (isOnce) voicePayload.viewOnce = true;
          await pushChatMessage(voicePayload, isOnce ? '1️⃣ Одноразовое ГС' : `🎤 Голосовое (${formatDuration(dur)})`);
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

  feedActionsRef.current = {
    onToggleSelect: (msgId) =>
      setSelectedIds((prevIds) => (prevIds.includes(msgId) ? prevIds.filter((x) => x !== msgId) : [...prevIds, msgId])),
    onOpenMsgMenu: (m, x, y, anchorRect, isMe) => setMsgCtxMenu({ msg: m, x, y, anchorRect, isMe }),
    onOpenUserProfile,
    onOpenStickerPreview: (url) => setPreviewStickerUrl(url),
    onJumpToMessage: jumpToMessage,
    onUnlockPaid: async (m) => {
      try { await unlockPaidPostWithPirozhki(chatId, m.id, m.uid, m.paidCost!); showToast('Пост открыт', undefined, 'success'); }
      catch (e: any) { showToast('Ошибка', e?.message || '', 'error'); }
    },
    onOpenEmojiPack: (pid) => setPreviewEmojiPackId(pid),
    onCopyCode: (c) => { desktopBridge.copyText(c); showToast('Скопировано', undefined, 'info'); },
    onMarkPhotoLoaded: (msgId) => setLoadedPhotoIds((p) => (p[msgId] ? p : { ...p, [msgId]: true })),
    onRevealPhotoSpoiler: (msgId) => setRevealedSpoilers((p) => ({ ...p, [msgId]: true })),
    onOpenLightbox,
    onSaveFile: (m) => desktopBridge.saveFile({ dataUrl: m.fileUrl, fileName: m.fileName || 'file' }),
    onPlayAudio: (m) => {
      if (globalAudioTrack?.id === m.id) toggleGlobalAudioPause();
      else {
        const title =
          m.type === 'video_note'
            ? `Кружок · ${m.author}`
            : m.type === 'music'
            ? `${m.musicArtist || ''} — ${m.musicTitle}`
            : `ГС · ${m.author || ''}`;
        playGlobalAudio({ id: m.id, chatId, chatName: displayName, title, audioUrl: (m.audioUrl || m.voiceUrl)! }, audioQueue);
      }
    },
    onToggleTranscript: (m) =>
      setTranscriptsMap((p) => ({ ...p, [m.id]: p[m.id] ? '' : (m.transcript || `ГС (${formatDuration(m.duration || 3)})`) })),
    onTogglePollVote: togglePollVote,
    onToggleChecklistItem: toggleChecklistItem,
    onOpenExternal: (u) => desktopBridge.openExternal(u),
    onToggleReaction: toggleReaction,
    onOpenComments: (m) => onChangeRightDrawer('comments', m),
    onOpenViewers: (m) => setReactionsDetailMsg(m),
    onPauseGlobalAudio: () => {
      if (globalAudioPlaying) toggleGlobalAudioPause();
    },
    onRetryOptimistic: (m) => {
      if (m._retryPayload) {
        pushChatMessage(m._retryPayload, m._retryPreview || 'Сообщение', !!m.silent, m.id);
      }
    },
    onOpenViewOncePhoto: (m) => {
      if (m.photoUrl) setViewOnceModalMsg(m);
    },
    onConsumeViewOnce: (m) => consumeViewOnceMedia(m),
  };

  const insertComposerString = (snippet: string, wrapSpace = false) => {
    const ta = inputRef.current;
    const raw = latestComposerRef.current || '';
    const s = ta ? (ta.selectionStart ?? raw.length) : raw.length;
    const end = ta ? (ta.selectionEnd ?? raw.length) : raw.length;
    const prefixPad = wrapSpace && s > 0 && raw[s - 1] !== ' ' && raw[s - 1] !== '\n' ? ' ' : '';
    const suffixPad = wrapSpace ? ' ' : '';
    const piece = `${prefixPad}${snippet}${suffixPad}`;
    const nextVal = raw.slice(0, s) + piece + raw.slice(end);
    handleTextChange(nextVal);
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        const caret = s + piece.length;
        inputRef.current.setSelectionRange(caret, caret);
      }
    });
  };

  const handleEmojiBackspace = () => {
    const raw = latestComposerRef.current || '';
    if (!raw) return;
    const ta = inputRef.current;
    const s = ta ? (ta.selectionStart ?? raw.length) : raw.length;
    const end = ta ? (ta.selectionEnd ?? raw.length) : raw.length;
    if (end > s) {
      handleTextChange(raw.slice(0, s) + raw.slice(end));
      return;
    }
    const before = Array.from(raw.slice(0, s));
    before.pop();
    const next = before.join('') + raw.slice(s);
    handleTextChange(next);
  };

  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', height: '100%', overflow: 'hidden', position: 'relative' }}>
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
          <div style={{ color: !isOnlineConnected ? '#fbbf24' : partnerTyping ? appTheme.accent : appTheme.textSub, fontSize: 12, marginTop: 1 }}>
            {!isOnlineConnected
              ? '⏳ ожидание сети...'
              : partnerTyping === 'recording'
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
            if (target?.id) jumpToMessage(target.id);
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

      {/* Saved Messages 2.0 Auto-Categorized Filter Strip */}
      {isSaved && (
        <div style={{ padding: '6px 14px', borderBottom: `1px solid ${appTheme.border}`, display: 'flex', gap: 6, overflowX: 'auto', background: appTheme.glass }}>
          {[
            { key: 'all', label: '🔖 Все' },
            { key: 'media', label: '🖼️ Медиа' },
            { key: 'files', label: '📄 Файлы' },
            { key: 'links', label: '🔗 Ссылки' },
            { key: 'voice', label: '🎤 Голос' },
            { key: '#важное', label: '#важное' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSavedFilter(tab.key)}
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                border: 'none',
                cursor: 'pointer',
                fontSize: 11.5,
                fontWeight: 600,
                background: savedFilter === tab.key ? appTheme.accent : 'rgba(255,255,255,0.06)',
                color: savedFilter === tab.key ? '#0e1621' : appTheme.text,
                whiteSpace: 'nowrap',
              }}
            >
              {tab.label}
            </button>
          ))}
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

      {/* Memoized GPU-Accelerated Messages Feed (completely isolated from typing keystrokes) */}
      <ChatMessagesFeed
        visibleMessages={visibleMessages}
        chatType={chat.type}
        meUid={me?.uid}
        meAvatar={me?.avatar}
        usersMap={usersMap}
        customEmojiMap={customEmojiMap}
        appTheme={appTheme}
        chatFontSize={chatFontSize}
        searchQuery={searchQuery}
        selectionMode={selectionMode}
        selectedIds={selectedIds}
        highlightMsgId={highlightMsgId}
        activeCtxMsgId={msgCtxMenu?.msg.id || ''}
        loadedPhotoIds={loadedPhotoIds}
        revealedSpoilers={revealedSpoilers}
        translationsMap={translationsMap}
        transcriptsMap={transcriptsMap}
        globalAudioTrackId={globalAudioTrack?.id}
        globalAudioPlaying={globalAudioPlaying}
        maxOtherReadAt={maxOtherReadAt}
        hasMoreOlder={hasMoreOlder}
        onLoadOlder={() => setMsgLimit((prev) => prev + 100)}
        feedRef={feedRef}
        feedBottomRef={feedBottomRef}
        onScroll={captureFeedAnchor}
        actionsRef={feedActionsRef}
      />

      {/* Floating @ Unread Mention / Reply Jump FAB */}
      {pendingMentionTargets.length > 0 && (
        <button
          type="button"
          onClick={jumpToNextUnreadMention}
          title="Перейти к упоминанию / ответу (@)"
          style={{
            position: 'absolute',
            right: 22,
            bottom: showScrollDownBtn ? 120 : 72,
            width: 40,
            height: 40,
            borderRadius: '50%',
            border: 'none',
            background: appTheme.accent,
            color: '#0e1621',
            fontWeight: 900,
            fontSize: 17,
            boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 36,
          }}
        >
          @
          {pendingMentionTargets.length > 1 && (
            <span
              style={{
                position: 'absolute',
                top: -5,
                right: -4,
                minWidth: 18,
                height: 18,
                padding: '0 5px',
                borderRadius: 999,
                background: '#ef4444',
                color: '#fff',
                fontSize: 10,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {pendingMentionTargets.length}
            </span>
          )}
        </button>
      )}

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
            onClick={() => { setAttachMenu(null); setAttachInitialTab('media'); setShowAttachModal(true); }}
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
          spellCheck={false}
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
                const ta = e.currentTarget;
                const s = ta.selectionStart ?? 0;
                const end = ta.selectionEnd ?? 0;
                if (end > s) {
                  e.preventDefault();
                  setSelectionRange({ start: s, end });
                  setSelectionPopup({ open: true, anchorX: computeSelectionAnchorX(ta, s, end), linkMode: true });
                  return;
                }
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              onClick={() => {
                setViewOnceNext((v) => {
                  const next = !v;
                  if (next) showToast('Одноразовый режим 1×', 'Следующее фото, ГС или кружок исчезнет после просмотра', 'info');
                  return next;
                });
              }}
              className="tg-icon-btn"
              title="Одноразовое медиа (1×)"
              style={{
                color: viewOnceNext ? '#0e1621' : appTheme.textSub,
                background: viewOnceNext ? appTheme.accent : 'transparent',
                fontSize: 11.5,
                fontWeight: 800,
                width: 28,
                height: 28,
              }}
            >
              1×
            </button>
            <button
              type="button"
              onClick={() => {
                setAttachInitialTab('videonote');
                setShowAttachModal(true);
              }}
              className="tg-icon-btn"
              title="Записать видеокружок"
              style={{ color: appTheme.textSub }}
            >
              <Video size={18} />
            </button>
            <button
              type="button"
              onClick={startVoiceRec}
              className="tg-icon-btn"
              title="Голосовое сообщение"
              style={{ color: appTheme.textSub }}
            >
              <Mic size={19} />
            </button>
          </div>
        )}

        {showEmojiDrawer && !emojiDrawerDocked && (
          <div style={{ position: 'absolute', bottom: 54, right: 12, zIndex: 500 }}>
            <EmojiStickerDrawer
              docked={false}
              onToggleDock={toggleEmojiDock}
              onClose={() => setShowEmojiDrawer(false)}
              onSelectEmoji={(em) => insertComposerString(em, false)}
              onBackspace={handleEmojiBackspace}
              onSelectCustomEmoji={(tok) => insertComposerString(tok, true)}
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
              onPreviewSticker={(url) => setPreviewStickerUrl(url)}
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
        footer={
          msgCtxMenu ? (() => {
            const m = msgCtxMenu.msg;
            const reactors: Array<{ uid: string; em: string; ceUri?: string }> = [];
            Object.entries(m.reactions || {}).forEach(([em, uMap]) => {
              const ce = em.match(/^ce~([^~]+)~([^~]+)$/);
              const ceUri = ce ? customEmojiMap[`${ce[1]}:${ce[2]}`] : '';
              Object.keys(uMap || {}).forEach((uid) => {
                reactors.push({ uid, em, ceUri });
              });
            });
            const rawViewerUids = Object.keys(m.views || {});
            const viewerUids = rawViewerUids.filter((uid) => uid !== m.uid || chat.type === 'channel');
            const viewCount = Math.max(
              chat.type === 'channel' ? 1 : 0,
              rawViewerUids.length,
              typeof m.viewsCount === 'number' ? m.viewsCount : 0
            );

            // Telegram Desktop single-reactor footer row (emoji + Name + right-aligned circular Avatar)
            if (reactors.length === 1 && viewerUids.length <= 1) {
              const r = reactors[0];
              const u = usersMap[r.uid];
              const label = u?.nick || 'Пользователь';
              return (
                <button
                  type="button"
                  className="tg-ctx-row"
                  onClick={() => { setReactionsDetailMsg(m); setMsgCtxMenu(null); }}
                  style={{ color: appTheme.text, justifyContent: 'space-between', padding: '5px 8px' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    {r.ceUri ? (
                      <img src={r.ceUri} alt="" style={{ width: 17, height: 17, borderRadius: 4, flexShrink: 0 }} />
                    ) : (
                      <span style={{ fontSize: 15, lineHeight: 1, flexShrink: 0 }}>{r.em}</span>
                    )}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 }}>
                      {label}
                    </span>
                  </span>
                  <FramedAvatar uri={u?.avatar} name={label} size={22} />
                </button>
              );
            }

            // Single viewer in group/DM with no reactions -> Eye/Check + Name + Avatar
            if (reactors.length === 0 && viewerUids.length === 1 && chat.type !== 'channel') {
              const vUid = viewerUids[0];
              const u = usersMap[vUid];
              const label = u?.nick || 'Просмотрено';
              return (
                <button
                  type="button"
                  className="tg-ctx-row"
                  onClick={() => { setReactionsDetailMsg(m); setMsgCtxMenu(null); }}
                  style={{ color: appTheme.text, justifyContent: 'space-between', padding: '5px 8px' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <Eye size={14} color={appTheme.accent} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5 }}>
                      {label}
                    </span>
                  </span>
                  <FramedAvatar uri={u?.avatar} name={label} size={22} />
                </button>
              );
            }

            // Multi-viewer / multi-reactor compact Telegram footer with stacked avatars
            const previewUids = Array.from(
              new Set([
                ...reactors.map((r) => r.uid),
                ...viewerUids,
              ])
            ).slice(0, 3);
            const labelParts: string[] = [];
            if (reactors.length > 0) labelParts.push(`${reactors.length} реакц.`);
            const shownViews = chat.type === 'channel' ? viewCount : Math.max(viewerUids.length, rawViewerUids.length);
            labelParts.push(`${shownViews} просм.`);

            return (
              <button
                type="button"
                className="tg-ctx-row"
                onClick={() => { setReactionsDetailMsg(m); setMsgCtxMenu(null); }}
                style={{ color: appTheme.text, justifyContent: 'space-between', padding: '5px 8px' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: appTheme.text }}>
                  <Eye size={14} color={appTheme.accent} />
                  <span>{labelParts.join(' · ')}</span>
                </span>
                {previewUids.length > 0 && (
                  <span style={{ display: 'flex', alignItems: 'center' }}>
                    {previewUids.map((uid, idx) => (
                      <span key={uid} style={{ marginLeft: idx > 0 ? -7 : 0, borderRadius: '50%', boxShadow: '0 0 0 1.5px rgba(23,33,43,0.9)' }}>
                        <FramedAvatar uri={usersMap[uid]?.avatar} name={usersMap[uid]?.nick || 'U'} size={20} />
                      </span>
                    ))}
                  </span>
                )}
              </button>
            );
          })() : undefined
        }
      >
        {msgCtxMenu && (
          <>
            <button type="button" className="tg-ctx-row" style={{ color: appTheme.text }} onClick={() => { setReplyTo({ id: msgCtxMenu.msg.id, author: msgCtxMenu.msg.author || 'Пользователь', text: decodeMsgText(msgCtxMenu.msg.text) || 'Медиа', uid: msgCtxMenu.msg.uid }); setMsgCtxMenu(null); }}>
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
        initialTab={attachInitialTab}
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
        onSendVideoNote={async (coverUrl, videoUrl, dur) => {
          const isOnce = viewOnceNext;
          if (isOnce) setViewOnceNext(false);
          await pushChatMessage(
            {
              ...buildBasePayload(),
              type: 'video_note',
              videoUrl,
              coverUrl,
              duration: dur,
              text: '',
              ...(isOnce ? { viewOnce: true } : {}),
            },
            isOnce ? '1️⃣ Одноразовый кружок' : `📹 Видеосообщение (${formatDuration(dur)})`
          );
        }}
      />

      <PhotoEditorModal
        visible={!!photoEditorUrl}
        initialDataUrl={photoEditorUrl}
        onClose={() => setPhotoEditorUrl('')}
        onSend={async (meta: PhotoSendMeta) => {
          setPhotoEditorUrl('');
          const isOnce = viewOnceNext;
          if (isOnce) setViewOnceNext(false);
          const opt = await desktopBridge.optimizeImageMeta(meta.dataUrl, 'photo');
          await pushChatMessage(
            {
              ...buildBasePayload(),
              type: 'photo',
              photoUrl: opt.dataUrl || meta.dataUrl,
              photoThumb: isOnce ? '' : opt.thumbDataUrl || meta.thumbDataUrl || '',
              photoWidth: opt.width || meta.width || 0,
              photoHeight: opt.height || meta.height || 0,
              caption: meta.caption,
              text: meta.caption,
              photoSpoiler: meta.spoiler,
              captionAbove: meta.captionAbove,
              selfDestructSec: isOnce ? 0 : meta.selfDestructSec || 0,
              ...(isOnce ? { viewOnce: true } : {}),
            },
            isOnce ? '1️⃣ Одноразовое фото' : meta.caption ? `📷 ${meta.caption}` : '📷 Фото'
          );
        }}
      />

      {viewOnceModalMsg && (
        <div
          onClick={() => {
            consumeViewOnceMedia(viewOnceModalMsg);
            setViewOnceModalMsg(null);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.88)',
            zIndex: 1950,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            cursor: 'pointer',
          }}
        >
          <div style={{ padding: '5px 14px', borderRadius: 999, background: 'rgba(255,255,255,0.1)', color: appTheme.accent, fontSize: 12.5, fontWeight: 700 }}>
            1️⃣ Одноразовое фото · закроется и исчезнет по клику
          </div>
          {viewOnceModalMsg.photoUrl && (
            <img
              src={viewOnceModalMsg.photoUrl}
              alt=""
              style={{ maxWidth: '88vw', maxHeight: '78vh', borderRadius: 12, objectFit: 'contain', userSelect: 'none' }}
            />
          )}
        </div>
      )}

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
                      const fRef = push(ref(rtdb, `messages/${c.id}`));
                      await set(fRef, {
                        ...forwardMsg, id: undefined, uid: me!.uid, author: me!.nick, at: Date.now(),
                        views: { [me!.uid]: Date.now() },
                        forwardedFrom: { author: forwardMsg.author || 'Пользователь', hideAuthor: hideFwdAuthor },
                      });
                      await update(ref(rtdb, `chats/${c.id}`), {
                        lastMsg: stripMarkdownPreview(forwardMsg.text) || 'Переслано',
                        lastMsgAt: Date.now(),
                        lastMsgId: fRef.key || '',
                        lastMsgUid: me!.uid,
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
          <div onClick={(e) => e.stopPropagation()} style={{ width: 356, maxHeight: '72vh', overflowY: 'auto', background: appTheme.glassStrong, borderRadius: 16, padding: 16, border: `1px solid ${appTheme.border}`, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: appTheme.text, fontWeight: 700, fontSize: 15 }}>Просмотры и реакции</span>
              <button type="button" onClick={() => setReactionsDetailMsg(null)} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>

            {Object.keys(reactionsDetailMsg.reactions || {}).length > 0 && (
              <div>
                <div style={{ color: appTheme.textSub, fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                  Реакции
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {Object.entries(reactionsDetailMsg.reactions || {}).flatMap(([em, uMap]) => {
                    const ce = em.match(/^ce~([^~]+)~([^~]+)$/);
                    const ceUri = ce ? customEmojiMap[`${ce[1]}:${ce[2]}`] : '';
                    return Object.keys(uMap || {}).map((u) => {
                      const usr = usersMap[u];
                      const nick = usr?.nick || u;
                      return (
                        <button
                          type="button"
                          key={`${em}_${u}`}
                          onClick={() => { if (usr) onOpenUserProfile(usr); setReactionsDetailMsg(null); }}
                          className="tg-ctx-row"
                          style={{ color: appTheme.text, justifyContent: 'space-between', padding: '5px 8px' }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <FramedAvatar uri={usr?.avatar} name={nick} size={26} />
                            <span style={{ fontSize: 13, fontWeight: 500 }}>{nick}</span>
                          </span>
                          {ceUri ? <img src={ceUri} alt="" style={{ width: 18, height: 18, borderRadius: 4 }} /> : <span style={{ fontSize: 16 }}>{em}</span>}
                        </button>
                      );
                    });
                  })}
                </div>
              </div>
            )}

            <div>
              {(() => {
                const viewsObj = reactionsDetailMsg.views || {};
                const allViewerUids = Object.keys(viewsObj);
                const listUids = chat.type === 'channel' ? allViewerUids : allViewerUids.filter((u) => u !== reactionsDetailMsg.uid);
                const shownUids = listUids.length > 0 ? listUids : allViewerUids;
                return (
                  <>
                    <div style={{ color: appTheme.textSub, fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                      Просмотрели ({shownUids.length})
                    </div>
                    {shownUids.length === 0 ? (
                      <div style={{ color: appTheme.textSub, fontSize: 12.5, padding: '6px 4px' }}>Пока нет данных о просмотрах</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {shownUids.map((u) => {
                          const usr = usersMap[u];
                          const nick = usr?.nick || 'Пользователь';
                          const seenAt = typeof viewsObj[u] === 'number' ? Number(viewsObj[u]) : 0;
                          return (
                            <button
                              type="button"
                              key={u}
                              onClick={() => { if (usr) onOpenUserProfile(usr); setReactionsDetailMsg(null); }}
                              className="tg-ctx-row"
                              style={{ color: appTheme.text, justifyContent: 'space-between', padding: '5px 8px' }}
                            >
                              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <FramedAvatar uri={usr?.avatar} name={nick} size={26} />
                                <span style={{ fontSize: 13 }}>{nick}</span>
                              </span>
                              {seenAt > 0 && (
                                <span style={{ color: appTheme.textSub, fontSize: 11.5 }}>{formatTime(seenAt)}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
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
    {showEmojiDrawer && emojiDrawerDocked && (
      <div className="tg-emoji-docked-wrap">
        <EmojiStickerDrawer
          docked
          onToggleDock={toggleEmojiDock}
          onClose={() => setShowEmojiDrawer(false)}
          onSelectEmoji={(em) => insertComposerString(em, false)}
          onBackspace={handleEmojiBackspace}
          onSelectCustomEmoji={(tok) => insertComposerString(tok, true)}
          onSelectSticker={async (url, emoji) => {
            if (!me) return;
            await pushChatMessage({ ...buildBasePayload(), type: 'sticker', stickerUrl: url, text: emoji || '✨ Стикер' }, 'Стикер');
          }}
          onSelectGif={async (gifUrl) => {
            if (!me) return;
            await pushChatMessage({ ...buildBasePayload(), type: 'gif', photoUrl: gifUrl, text: '' }, 'GIF');
          }}
          onPreviewSticker={(url) => setPreviewStickerUrl(url)}
        />
      </div>
    )}
    </div>
  );
};
