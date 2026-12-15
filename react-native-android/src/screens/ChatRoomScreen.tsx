import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  LayoutAnimation,
  NativeModules,
  Platform,
  Image,
  Modal,
  requireNativeComponent,
  ScrollView,
  Linking,
  Share,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { ref, onValue, push, set, update, remove, query, limitToLast } from 'firebase/database';
import {
  rtdb,
  triggerHaptic,
  startNativeVoiceRecording,
  stopNativeVoiceRecording,
  cancelNativeVoiceRecording,
  playVoiceMessage,
  stopVoiceMessage,
  setVoicePlaybackSpeed,
  seekVoicePlayback,
  getVoicePlaybackStatus,
} from '../services/firebase';
import { useApp, UserProfile } from '../context/AppContext';
import {
  TelegramAttachSheet,
  EncodedFileResult,
  EncodedPhotoResult,
  PhotoSendOptions,
} from '../components/TelegramAttachSheet';
import { EmojiStickerDrawer } from '../components/EmojiStickerDrawer';
import { FramedAvatar } from '../components/FramedAvatar';
import { PrefixBadge } from '../components/PrefixBadge';
import { LiquidBackground } from '../components/LiquidBackground';
import { GlassCard } from '../components/GlassCard';
import { ScalePressable } from '../components/ScalePressable';
import { FormattedMessageText } from '../components/FormattedMessageText';
import { SwipeableMessageRow } from '../components/SwipeableMessageRow';
import { ChatWallpaperOverlay } from '../components/ChatWallpaperOverlay';
import { SharedMediaModal } from '../components/SharedMediaModal';
import { ChannelCommentsModal } from '../components/ChannelCommentsModal';
import { VideoNoteRecorderModal } from '../components/VideoNoteRecorderModal';
import { GroupTopicsAdminModal } from '../components/GroupTopicsAdminModal';
import { ChatDateJumpModal } from '../components/GlobalSearchModal';
import { PhotoEditsLayer } from '../components/PhotoEditorModal';
import { MessageEffectsOverlay } from '../components/MessageEffectsOverlay';
import { GroupVoiceRoomModal } from '../components/GroupVoiceRoomModal';
import { SpecialBadges } from '../components/SpecialBadges';
import { AiHubSettingsModal } from '../components/AiHubSettingsModal';
import { StickerPackPreviewModal } from '../components/StickerPackPreviewModal';
import { AppInfoLegalReportModal, InfoModalMode } from '../components/AppInfoLegalReportModal';
import { RADII } from '../theme/liquidGlass';

const NCRoundVideoView = requireNativeComponent<any>('NCRoundVideoView');

function normalizeRoundVideoSrc(raw?: string): string {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!s) return '';
  if (s.startsWith('data:audio/webm')) {
    return 'data:video/webm' + s.slice('data:audio/webm'.length);
  }
  return s;
}

function getWaveformBars(seed: string, count = 16): number[] {
  const fn = NativeModules.NativeCoreModule?.waveformBarsSync;
  if (typeof fn === 'function') {
    try {
      const arr = fn(seed || 'voice', count);
      if (Array.isArray(arr) && arr.length > 0) {
        return arr.map((h: number) => Math.max(8, Math.round((h / 95) * 22)));
      }
    } catch (_) {}
  }
  return [10, 18, 14, 22, 16, 20, 12, 19, 13, 15, 9, 17, 14, 19, 12, 15];
}

function getMessageViewerEntries(msg: any): Array<{ uid: string; at: number }> {
  if (!msg) return [];
  const map = new Map<string, number>();
  if (msg.uid) map.set(msg.uid, Number(msg._atMs || msg.at) || 0);
  if (msg.views && typeof msg.views === 'object') {
    Object.entries(msg.views).forEach(([u, val]) => {
      const ts = typeof val === 'number' ? val : 0;
      map.set(u, Math.max(map.get(u) || 0, ts));
    });
  }
  if (msg.reactions && typeof msg.reactions === 'object') {
    Object.values(msg.reactions).forEach((uMap: any) => {
      if (uMap && typeof uMap === 'object') {
        Object.keys(uMap).forEach((u) => {
          if (!map.has(u)) map.set(u, 0);
        });
      }
    });
  }
  return Array.from(map.entries()).map(([uid, at]) => ({ uid, at }));
}

interface RoundVideoNoteBubbleProps {
  item: any;
  isMine: boolean;
  isChannelPost: boolean;
  viewsCount: number;
  timeStr: string;
  isReadByPeer: boolean;
  accentColor: string;
  isUnmuted: boolean;
  fallbackAvatar?: string;
  onToggleUnmute: () => void;
  onLongPress: () => void;
  onAudioFallbackPlay: (audioUri: string) => void;
  isAudioPlaying: boolean;
}

const RoundVideoNoteBubble: React.FC<RoundVideoNoteBubbleProps> = ({
  item,
  isMine,
  isChannelPost,
  viewsCount,
  timeStr,
  isReadByPeer,
  accentColor,
  isUnmuted,
  fallbackAvatar,
  onToggleUnmute,
  onLongPress,
  onAudioFallbackPlay,
  isAudioPlaying,
}) => {
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [prog, setProg] = useState(0);
  const [curTime, setCurTime] = useState(0);
  const [durTime, setDurTime] = useState(Number(item.duration) || 3);

  const rawVideoCandidate =
    item.videoUrl ||
    (typeof item.audioUrl === 'string' &&
    (/^data:(video|audio)\/webm/i.test(item.audioUrl) ||
      /^data:video\//i.test(item.audioUrl) ||
      /\.(mp4|webm)(\?|$)/i.test(item.audioUrl))
      ? item.audioUrl
      : '');
  const videoSrc = normalizeRoundVideoSrc(rawVideoCandidate);
  const coverUri = item.coverUrl || fallbackAvatar || '';
  const legacyAudioOnly = !videoSrc ? item.audioUrl || item.voiceUrl || '' : '';

  useEffect(() => {
    if (!isUnmuted) {
      setProg(0);
      setCurTime(0);
    }
  }, [isUnmuted]);

  const handlePress = () => {
    triggerHaptic(8);
    if (videoSrc) {
      onToggleUnmute();
    } else if (legacyAudioOnly) {
      onAudioFallbackPlay(legacyAudioOnly);
    }
  };

  return (
    <View style={{ alignItems: isMine ? 'flex-end' : 'flex-start' }}>
      <TouchableOpacity
        activeOpacity={0.92}
        onPress={handlePress}
        onLongPress={onLongPress}
        style={[
          styles.videoNoteCircle,
          {
            borderColor: isUnmuted || isAudioPlaying ? '#22c55e' : accentColor,
            borderWidth: isUnmuted || isAudioPlaying ? 3.5 : 2,
          },
        ]}
      >
        {coverUri ? (
          <Image source={{ uri: coverUri }} style={styles.videoNoteImg} resizeMode="cover" />
        ) : (
          <View style={[styles.videoNoteImg, { backgroundColor: '#0f172a', alignItems: 'center', justifyContent: 'center' }]}>
            <Ionicons name="videocam" size={38} color="rgba(255,255,255,0.45)" />
          </View>
        )}

        {!!videoSrc && (
          <NCRoundVideoView
            src={videoSrc}
            muted={!isUnmuted}
            paused={false}
            speed={isUnmuted ? speed : 1.0}
            style={StyleSheet.absoluteFillObject}
            onVideoProgress={(e: any) => {
              const ct = Number(e?.nativeEvent?.currentTime) || 0;
              const dt = Number(e?.nativeEvent?.duration) || Number(item.duration) || 1;
              setCurTime(ct);
              setDurTime(dt);
              setProg(Math.min(1, Math.max(0, ct / dt)));
            }}
            onVideoEnded={() => {
              setProg(0);
              setCurTime(0);
              if (isUnmuted) onToggleUnmute();
            }}
          />
        )}

        {/* Thin bottom circular progress bar when active */}
        {isUnmuted && prog > 0 && (
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              height: 4,
              width: `${Math.round(prog * 100)}%`,
              backgroundColor: '#22c55e',
            }}
          />
        )}

        {/* Speed toggle when unmuted */}
        {isUnmuted && !!videoSrc && (
          <TouchableOpacity
            onPress={() => setSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1))}
            style={{
              position: 'absolute',
              top: 10,
              right: 22,
              backgroundColor: 'rgba(0,0,0,0.65)',
              borderRadius: 10,
              paddingHorizontal: 7,
              paddingVertical: 2,
            }}
          >
            <Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '900' }}>{speed}x</Text>
          </TouchableOpacity>
        )}

        {/* Duration / mute indicator */}
        <View style={styles.videoNoteBadge}>
          <Ionicons
            name={videoSrc ? (isUnmuted ? 'volume-high' : 'volume-mute') : isAudioPlaying ? 'stop' : 'play'}
            size={11}
            color="#fff"
          />
          <Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '800', marginLeft: 4 }}>
            {isUnmuted ? `${formatDuration(curTime)} / ${formatDuration(durTime)}` : formatDuration(item.duration || 3)}
          </Text>
        </View>
      </TouchableOpacity>

      {/* Frameless floating time + views + ticks pill below circle */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
          marginTop: 4,
          paddingHorizontal: 8,
          paddingVertical: 2,
          borderRadius: 10,
          backgroundColor: 'rgba(15,23,42,0.7)',
        }}
      >
        {isChannelPost && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
            <Ionicons name="eye-outline" size={11} color="#cbd5e1" />
            <Text style={{ color: '#cbd5e1', fontSize: 10.5, fontWeight: '700' }}>{viewsCount}</Text>
          </View>
        )}
        <Text style={{ color: '#cbd5e1', fontSize: 10.5 }}>{timeStr}</Text>
        {isMine && (
          <Ionicons
            name={isReadByPeer ? 'checkmark-done' : 'checkmark'}
            size={13}
            color={isReadByPeer ? accentColor : 'rgba(255,255,255,0.6)'}
          />
        )}
      </View>
    </View>
  );
};

const EMOJI_SHORTCODES: Array<{ code: string; emoji: string }> = [
  { code: 'fire', emoji: '🔥' },
  { code: 'heart', emoji: '❤️' },
  { code: 'love', emoji: '🥰' },
  { code: 'laugh', emoji: '😂' },
  { code: 'party', emoji: '🎉' },
  { code: '100', emoji: '💯' },
  { code: 'cool', emoji: '😎' },
  { code: 'sad', emoji: '😭' },
  { code: 'ok', emoji: '👌' },
  { code: 'like', emoji: '👍' },
  { code: 'rocket', emoji: '🚀' },
  { code: 'bolt', emoji: '⚡' },
  { code: 'pirozhok', emoji: '🥟' },
  { code: 'crown', emoji: '👑' },
  { code: 'eyes', emoji: '👀' },
  { code: 'skull', emoji: '💀' },
];

const QUICK_REACTIONS = ['❤️', '🔥', '😂', '👍', '😮', '🥟'];
const QUICK_EMOJIS = ['😀', '😂', '🥰', '😎', '🤔', '😭', '😡', '🔥', '❤️', '🥟', '🎉', '💯', '👍', '🙏', '✨', '🚀'];

function decodeMsgText(raw?: string) {
  if (!raw) return '';
  return String(raw)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

function toMs(ts: any): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object') {
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
    if (typeof ts.__ts__ === 'string') {
      const parsed = Date.parse(ts.__ts__);
      return Number.isNaN(parsed) ? 0 : parsed;
    }
  }
  return 0;
}

function formatDateBadge(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((today - target) / 86400000);
  if (diffDays === 0) return 'Сегодня';
  if (diffDays === 1) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

function formatDuration(sec = 0) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function formatBytes(bytes = 0) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatLastSeen(ts?: number) {
  if (!ts) return 'был(а) недавно';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'был(а) только что';
  if (diffSec < 3600) return `был(а) ${Math.floor(diffSec / 60)} мин. назад`;
  const d = new Date(ts);
  const now = new Date();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `был(а) сегодня в ${time}`;
  const yesterday = new Date(now.getTime() - 86400000);
  if (d.toDateString() === yesterday.toDateString()) return `был(а) вчера в ${time}`;
  return `был(а) ${d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })} в ${time}`;
}

export default function ChatRoomScreen({ route, navigation }: any) {
  const insets = useSafeAreaInsets();
  const { chatId, name: paramName, jumpToMsgId, jumpNonce } = route.params || {};
  const {
    me,
    chats,
    usersMap,
    appTheme,
    showToast,
    isOnlineConnected,
    unreadMentionsMap,
    clearChatMentions,
    giftPirozhki,
    setActiveChatId,
    drafts,
    setDraft,
    chatWallpaper,
    chatFontSize,
    startCall,
    quickTemplates,
    chatSoundTones,
    setChatSoundTone,
    globalAudioTrack,
    globalAudioPlaying,
    globalAudioSpeed,
    globalAudioProgress,
    playGlobalAudio,
    toggleGlobalAudioPause,
    cycleGlobalAudioSpeed,
    seekGlobalAudio,
    unlockPaidPostWithPirozhki,
    boostChannelWithPirozhki,
    aiSettings,
    callAiHubProvider,
    customEmojiMap,
    recentCustomEmojis,
  } = useApp();

  const [messages, setMessages] = useState<any[]>([]);
  const [optimisticMsgs, setOptimisticMsgs] = useState<any[]>([]);
  const [msgLimit, setMsgLimit] = useState<number>(100);
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean>(false);
  const [viewOnceNext, setViewOnceNext] = useState<boolean>(false);
  const [seenMentionIds, setSeenMentionIds] = useState<Record<string, boolean>>({});
  const roomCacheTimerRef = useRef<any>(null);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ id: string; author: string; text: string; quote?: string; uid?: string } | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);

  // Interactive UI sheets & modals
  const [showAttachSheet, setShowAttachSheet] = useState(false);
  const [showEmojiDrawer, setShowEmojiDrawer] = useState(false);
  const [actionMsg, setActionMsg] = useState<any | null>(null);
  const [forwardMsg, setForwardMsg] = useState<any | null>(null);
  const [lightboxUri, setLightboxUri] = useState<string | null>(null);
  const [lightboxMsg, setLightboxMsg] = useState<any | null>(null);
  const [destructLeft, setDestructLeft] = useState<number>(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Telegram Ultra states
  const [partnerTypingMode, setPartnerTypingMode] = useState<'typing' | 'recording' | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showSharedMedia, setShowSharedMedia] = useState(false);
  const [commentsMsg, setCommentsMsg] = useState<any | null>(null);
  const [showSendOptions, setShowSendOptions] = useState(false);
  const [showScheduledList, setShowScheduledList] = useState(false);
  const [scheduledMsgs, setScheduledMsgs] = useState<any[]>([]);

  // Wave 2 Telegram Complete states
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [activePinIdx, setActivePinIdx] = useState(0);
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [savedTagFilter, setSavedTagFilter] = useState<string>('all');
  const [activeTopicId, setActiveTopicId] = useState<string>('all');
  const [voiceLocked, setVoiceLocked] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<{ dataUrl: string; duration: number } | null>(null);
  const [showVideoNoteModal, setShowVideoNoteModal] = useState(false);
  const [showGroupAdminModal, setShowGroupAdminModal] = useState(false);
  const [showDateModal, setShowDateModal] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [reactionsDetailMsg, setReactionsDetailMsg] = useState<any | null>(null);
  const [hideFwdAuthor, setHideFwdAuthor] = useState(false);
  const [stripFwdCaption, setStripFwdCaption] = useState(false);
  const [slowCooldownLeft, setSlowCooldownLeft] = useState(0);
  const lastHandledJumpKeyRef = useRef<string>('');
  const stampedViewsRef = useRef<Set<string>>(new Set());
  const [activeVideoNoteId, setActiveVideoNoteId] = useState<string | null>(null);

  // Wave 3 Telegram Deep Features states
  const [effectBurst, setEffectBurst] = useState<{ key: number; emoji: string }>({ key: 0, emoji: '' });
  const [quoteModalMsg, setQuoteModalMsg] = useState<any | null>(null);
  const [quoteSelectionText, setQuoteSelectionText] = useState('');
  const [translationsMap, setTranslationsMap] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [revealedSpoilersMap, setRevealedSpoilersMap] = useState<Record<string, boolean>>({});
  const [lightboxZoom, setLightboxZoom] = useState<1 | 2 | 3>(1);
  const [showVoiceRoom, setShowVoiceRoom] = useState(false);
  const [channelPaidCost, setChannelPaidCost] = useState<number>(0);
  const [channelAuthorSig, setChannelAuthorSig] = useState<boolean>(false);
  const lastSeenEffectIdRef = useRef<string>('');

  // Unified SuperApp v6.0 states
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [previewStickerUrl, setPreviewStickerUrl] = useState<string>('');
  const [previewCustomEmojiPackId, setPreviewCustomEmojiPackId] = useState<string>('');
  const [infoModalMode, setInfoModalMode] = useState<InfoModalMode | null>(null);
  const [activeVoiceCount, setActiveVoiceCount] = useState(0);

  // Voice recording & playback state
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);
  const [voiceSpeed, setVoiceSpeed] = useState<1 | 1.5 | 2>(1);
  const [voiceProgress, setVoiceProgress] = useState(0);
  const recTimerRef = useRef<any>(null);
  const typingTimeoutRef = useRef<any>(null);
  const flatListRef = useRef<FlatList>(null);

  const chat = chats.find((c) => c.id === chatId);
  const isSaved = chat?.type === 'saved' || String(chatId || '').startsWith('fav_');
  const isAiHub = chat?.type === 'ai_hub' || String(chatId || '').startsWith('aihub_');
  const partnerUid =
    !isSaved && !isAiHub && chat?.type === 'dm' && me
      ? (chat.members || []).find((m) => m !== me.uid)
      : undefined;
  const partner = partnerUid ? usersMap[partnerUid] : undefined;
  const displayName = isSaved
    ? 'Избранное'
    : isAiHub
    ? '🤖 ИИ Хаб'
    : partner?.nick || chat?.name || paramName || 'Чат';

  useEffect(() => {
    setMsgLimit(100);
    setHasMoreOlder(false);
    setOptimisticMsgs([]);
    setViewOnceNext(false);
    setSeenMentionIds({});
    if (!chatId) return;
    // Instant <15ms room open from lightweight per-chat cache
    NativeModules.NativeStorageModule?.getItem?.(`nc_room_v32_${chatId}`)
      .then((cachedRaw: string | null) => {
        if (!cachedRaw) return;
        try {
          const parsed = JSON.parse(cachedRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setMessages((prev) => (prev.length > 0 ? prev : parsed));
          }
        } catch (_) {}
      })
      .catch(() => {});
  }, [chatId]);

  useEffect(() => {
    if (!chatId) return;
    setActiveChatId(chatId);
    if (drafts[chatId] && !text) {
      setText(drafts[chatId]);
    }
    const msgsQuery = query(ref(rtdb, `messages/${chatId}`), limitToLast(msgLimit));
    const unsub = onValue(msgsQuery, (snap) => {
      const val = snap.val() || {};
      const list = Object.keys(val)
        .filter((k) => val[k] && typeof val[k] === 'object')
        .map((k) => ({
          id: k,
          ...val[k],
          _atMs: toMs(val[k]?.at || val[k]?.timestamp || val[k]?.createdAt),
        }))
        .sort((a, b) => (a._atMs - b._atMs) || a.id.localeCompare(b.id));
      setMessages(list);
      setHasMoreOlder(list.length >= msgLimit);
      setOptimisticMsgs((prev) => (prev.length === 0 ? prev : prev.filter((o) => !val[o.id])));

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
            replyTo: m.replyTo || null,
            reactions: m.reactions || null,
            edited: !!m.edited,
            views: m.views || null,
            viewOnce: !!m.viewOnce,
            destroyed: !!m.destroyed,
            duration: m.duration || 0,
            fileName: m.fileName || '',
            fileSize: m.fileSize || 0,
            photoUrl: typeof m.photoUrl === 'string' && m.photoUrl.length < 24000 ? m.photoUrl : '',
          }));
          NativeModules.NativeStorageModule?.setItem?.(`nc_room_v32_${chatId}`, JSON.stringify(light)).catch(() => {});
        } catch (_) {}
      }, 900);
    });

    const typingRef = ref(rtdb, `typing/${chatId}`);
    const unsubTyping = onValue(typingRef, (snap) => {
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
      setPartnerTypingMode(found);
    });

    const schedRef = ref(rtdb, `scheduled_messages/${chatId}`);
    const unsubSched = onValue(schedRef, (snap) => {
      const val = snap.val() || {};
      const arr = Object.keys(val)
        .map((k) => ({ id: k, ...val[k] }))
        .filter((s) => s.uid === me?.uid)
        .sort((a, b) => (a.sendAt || 0) - (b.sendAt || 0));
      setScheduledMsgs(arr);
    });

    const vrRef = ref(rtdb, `voice_rooms/${chatId}/participants`);
    const unsubVr = onValue(vrRef, (snap) => {
      const val = snap.val() || {};
      setActiveVoiceCount(Object.keys(val).length);
    });

    return () => {
      setActiveChatId(null);
      unsub();
      unsubTyping();
      unsubSched();
      unsubVr();
      if (recTimerRef.current) clearInterval(recTimerRef.current);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (roomCacheTimerRef.current) clearTimeout(roomCacheTimerRef.current);
      if (me?.uid) {
        remove(ref(rtdb, `typing/${chatId}/${me.uid}`)).catch(() => {});
      }
    };
  }, [chatId, msgLimit]);

  // Auto-dispatch due scheduled messages while chat is open
  useEffect(() => {
    if (!chatId || !me || scheduledMsgs.length === 0) return;
    const iv = setInterval(() => {
      const now = Date.now();
      scheduledMsgs.forEach(async (s) => {
        if ((s.sendAt || 0) <= now) {
          await remove(ref(rtdb, `scheduled_messages/${chatId}/${s.id}`)).catch(() => {});
          const payload = { ...s };
          delete payload.id;
          delete payload.sendAt;
          payload.at = now;
          await pushChatMessage(payload, payload.text || 'Отложенное сообщение');
        }
      });
    }, 2000);
    return () => clearInterval(iv);
  }, [scheduledMsgs, chatId, me?.uid]);

  // Record channel post views automatically
  useEffect(() => {
    if (chat?.type !== 'channel' || !me?.uid || !chatId || messages.length === 0) return;
    messages.slice(-15).forEach((m) => {
      if (m.id && (!m.views || !m.views[me.uid])) {
        update(ref(rtdb, `messages/${chatId}/${m.id}/views`), { [me.uid]: true }).catch(() => {});
      }
    });
  }, [chat?.type, messages.length, chatId, me?.uid]);

  // Real Read Receipts + Auto-Delete expired messages
  useEffect(() => {
    if (!chatId || !me?.uid || messages.length === 0) return;
    update(ref(rtdb, `chats/${chatId}/lastReadAt`), { [me.uid]: Date.now() }).catch(() => {});

    const ttl = Number(chat?.autoDeleteMs) || 0;
    if (ttl > 0) {
      const now = Date.now();
      messages.forEach((m) => {
        if (m.uid === me.uid && m._atMs > 0 && now - m._atMs > ttl) {
          remove(ref(rtdb, `messages/${chatId}/${m.id}`)).catch(() => {});
        }
      });
    }
  }, [chatId, me?.uid, messages.length, chat?.autoDeleteMs]);

  // Slow-mode cooldown ticker
  useEffect(() => {
    if (slowCooldownLeft <= 0) return;
    const iv = setInterval(() => {
      setSlowCooldownLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(iv);
  }, [slowCooldownLeft]);

  // Auto-play fullscreen message effect on fresh incoming/outgoing effect messages
  useEffect(() => {
    if (messages.length === 0) return;
    const last = messages[messages.length - 1];
    if (
      last?.effect &&
      last.id !== lastSeenEffectIdRef.current &&
      Date.now() - (last._atMs || 0) < 9000
    ) {
      lastSeenEffectIdRef.current = last.id;
      setEffectBurst({ key: Date.now(), emoji: last.effect });
    }
  }, [messages]);

  // Poll voice playback progress while playing
  useEffect(() => {
    if (!playingMsgId) {
      setVoiceProgress(0);
      return;
    }
    const iv = setInterval(async () => {
      const st = await getVoicePlaybackStatus();
      if (st.isPlaying && st.durationMs > 0) {
        setVoiceProgress(Math.min(1, st.positionMs / st.durationMs));
      } else if (!st.isPlaying && st.positionMs === 0) {
        setPlayingMsgId(null);
        setVoiceProgress(0);
      }
    }, 180);
    return () => clearInterval(iv);
  }, [playingMsgId]);

  // Self-destruct countdown inside Lightbox
  useEffect(() => {
    if (!lightboxMsg || !lightboxMsg.selfDestructSec) return;
    setDestructLeft(lightboxMsg.selfDestructSec);
    const iv = setInterval(() => {
      setDestructLeft((prev) => {
        if (prev <= 1) {
          clearInterval(iv);
          const targetId = lightboxMsg.id;
          setLightboxUri(null);
          setLightboxMsg(null);
          update(ref(rtdb, `messages/${chatId}/${targetId}`), {
            destroyed: true,
            photoUrl: null,
            imageUrl: null,
          }).catch(() => {});
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [lightboxMsg?.id]);

  const emitTypingStatus = (mode: 'typing' | 'recording' | null) => {
    if (!chatId || !me?.uid) return;
    if (!mode) {
      remove(ref(rtdb, `typing/${chatId}/${me.uid}`)).catch(() => {});
      return;
    }
    set(ref(rtdb, `typing/${chatId}/${me.uid}`), { mode, at: Date.now() }).catch(() => {});
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (mode === 'typing') {
      typingTimeoutRef.current = setTimeout(() => {
        remove(ref(rtdb, `typing/${chatId}/${me.uid}`)).catch(() => {});
      }, 4500);
    }
  };

  const handleTextChange = (val: string) => {
    setText(val);
    if (chatId) setDraft(chatId, val);
    if (val.trim()) emitTypingStatus('typing');
    else emitTypingStatus(null);
  };

  const mergedMessages = useMemo(() => {
    if (optimisticMsgs.length === 0) return messages;
    const known = new Set(messages.map((m) => m.id));
    const extras = optimisticMsgs.filter((o) => !known.has(o.id));
    return extras.length > 0 ? [...messages, ...extras] : messages;
  }, [messages, optimisticMsgs]);

  const invertedFeed = useMemo(() => {
    const visibleMsgs = mergedMessages.filter((m) => {
      if (me?.uid && m.hiddenFor && m.hiddenFor[me.uid]) return false;
      if (chat?.topicsEnabled && activeTopicId !== 'all' && m.topicId !== activeTopicId) return false;
      if (isSaved && savedTagFilter !== 'all') {
        if (savedTagFilter === 'media' || savedTagFilter === '#медиа') {
          return !!(m.photoUrl || m.imageUrl || m.coverUrl || m.videoUrl || m.type === 'album' || m.type === 'gif' || m.type === 'video_note');
        }
        if (savedTagFilter === 'files') {
          return !!(m.type === 'file' || m.fileUrl);
        }
        if (savedTagFilter === 'links' || savedTagFilter === '#ссылки') {
          return /https?:\/\/[^\s]+/i.test(String(m.text || ''));
        }
        if (savedTagFilter === 'voice') {
          return !!(m.type === 'voice' || m.type === 'audio' || m.type === 'music' || m.audioUrl || m.voiceUrl);
        }
        return String(m.text || '').toLowerCase().includes(savedTagFilter.toLowerCase());
      }
      return true;
    });

    const canGroupMsg = (m: any) =>
      !!m &&
      !!m.uid &&
      chat?.type !== 'channel' &&
      !m.forwardedFrom &&
      m.type !== 'system' &&
      m.type !== 'call_log' &&
      m.type !== 'pirozhki_gift' &&
      m.type !== 'gift' &&
      m.type !== 'sticker' &&
      m.type !== 'video_note' &&
      m.type !== 'round' &&
      m.type !== 'circle' &&
      m.type !== 'game';

    const items: any[] = [];
    for (let i = visibleMsgs.length - 1; i >= 0; i--) {
      const m = visibleMsgs[i];
      const prev = i > 0 ? visibleMsgs[i - 1] : null;
      const next = i + 1 < visibleMsgs.length ? visibleMsgs[i + 1] : null;
      const curDay = m._atMs ? new Date(m._atMs).toDateString() : '';
      const prevDay = prev?._atMs ? new Date(prev._atMs).toDateString() : '';
      const nextDay = next?._atMs ? new Date(next._atMs).toDateString() : '';

      const groupedWithPrev =
        canGroupMsg(m) &&
        canGroupMsg(prev) &&
        prev.uid === m.uid &&
        !!prev.isAi === !!m.isAi &&
        curDay === prevDay &&
        Math.abs((m._atMs || 0) - (prev._atMs || 0)) < 180000;

      const groupedWithNext =
        canGroupMsg(m) &&
        canGroupMsg(next) &&
        next.uid === m.uid &&
        !!next.isAi === !!m.isAi &&
        curDay === nextDay &&
        Math.abs((next._atMs || 0) - (m._atMs || 0)) < 180000;

      items.push({
        ...m,
        _groupFirst: !groupedWithPrev,
        _groupLast: !groupedWithNext,
      });

      if (curDay && curDay !== prevDay) {
        items.push({
          id: `__date_${m.id}`,
          type: '__date__',
          label: formatDateBadge(m._atMs),
        });
      }
    }
    return items;
  }, [mergedMessages, me?.uid, chat?.topicsEnabled, chat?.type, activeTopicId, isSaved, savedTagFilter]);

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
    if (pendingMentionTargets.length <= 1 && chatId) {
      clearChatMentions(chatId);
    }
    scrollToMessageId(targetId);
  };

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

  const pinnedList = useMemo(() => {
    if (Array.isArray(chat?.pinnedMsgs) && chat.pinnedMsgs.length > 0) return chat.pinnedMsgs;
    if (chat?.pinnedMsg) return [chat.pinnedMsg];
    return [];
  }, [chat?.pinnedMsgs, chat?.pinnedMsg]);

  const scrollToMessageId = (targetId: string) => {
    if (!targetId) return;
    const idx = invertedFeed.findIndex((it) => it.id === targetId);
    if (idx < 0) {
      showToast('Сообщение', 'Сообщение находится вне текущего фильтра', 'info');
      return;
    }
    triggerHaptic(8);
    try {
      flatListRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
    } catch (_) {}
    setHighlightedMsgId(targetId);
    setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === targetId ? null : cur));
    }, 1800);
  };

  useEffect(() => {
    stampedViewsRef.current.clear();
    setActiveVideoNoteId(null);
  }, [chatId]);

  // Batch-stamp RTDB views/{uid} on visible messages in this chat
  useEffect(() => {
    if (!chatId || !me?.uid || messages.length === 0) return;
    const patch: Record<string, any> = {};
    const now = Date.now();
    let count = 0;
    for (let i = messages.length - 1; i >= 0 && count < 40; i--) {
      const m = messages[i];
      if (!m?.id || stampedViewsRef.current.has(m.id)) continue;
      if (m.views && m.views[me.uid]) {
        stampedViewsRef.current.add(m.id);
        continue;
      }
      stampedViewsRef.current.add(m.id);
      patch[`messages/${chatId}/${m.id}/views/${me.uid}`] = now;
      count += 1;
    }
    if (count > 0) {
      update(ref(rtdb), patch).catch(() => {});
    }
  }, [chatId, me?.uid, messages]);

  useEffect(() => {
    const targetKey = `${chatId}_${jumpToMsgId || '__latest__'}_${jumpNonce || ''}`;
    if (!jumpToMsgId && !jumpNonce) return;
    if (lastHandledJumpKeyRef.current === targetKey) return;
    if (messages.length === 0) return;

    if (activeTopicId !== 'all' || savedTagFilter !== 'all') {
      setActiveTopicId('all');
      setSavedTagFilter('all');
      return;
    }

    if (jumpToMsgId && !messages.some((m) => m.id === jumpToMsgId) && hasMoreOlder && msgLimit < 600) {
      setMsgLimit((prev) => prev + 200);
      return;
    }

    lastHandledJumpKeyRef.current = targetKey;
    if (jumpToMsgId) {
      setTimeout(() => scrollToMessageId(jumpToMsgId), 260);
    } else if (invertedFeed.length > 0) {
      const latestId = invertedFeed[0]?.id;
      setTimeout(() => {
        flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
        if (latestId) {
          setHighlightedMsgId(latestId);
          setTimeout(() => {
            setHighlightedMsgId((cur) => (cur === latestId ? null : cur));
          }, 1800);
        }
      }, 260);
    }
  }, [chatId, jumpToMsgId, jumpNonce, messages.length, invertedFeed.length, activeTopicId, savedTagFilter]);

  const canSendNow = (): boolean => {
    if (!me) return false;
    if (
      partnerUid &&
      ((me.blockedUids || []).includes(partnerUid) ||
        (partner?.blockedUids || []).includes(me.uid))
    ) {
      showToast('Чёрный список 🚫', 'Отправка сообщений заблокирована', 'error');
      return false;
    }
    const bannedArr: string[] = Array.isArray(chat?.bannedUids)
      ? chat.bannedUids
      : chat?.bannedUids && typeof chat.bannedUids === 'object'
      ? Object.values(chat.bannedUids)
      : [];
    if (bannedArr.includes(me.uid)) {
      showToast('Вы заблокированы 🚫', 'Вы не можете писать в этом чате', 'error');
      return false;
    }
    const adminsArr: string[] = Array.isArray(chat?.admins)
      ? chat.admins
      : chat?.admins && typeof chat.admins === 'object'
      ? Object.values(chat.admins)
      : [];
    const isAdm = chat?.owner === me.uid || adminsArr.includes(me.uid);
    const slowSec = Number(chat?.slowModeSec) || 0;
    if (!isAdm && slowSec > 0 && slowCooldownLeft > 0) {
      showToast('Медленный режим 🐢', `Подождите ${slowCooldownLeft} сек. перед следующим сообщением`, 'info');
      return false;
    }
    if (!isAdm && slowSec > 0) {
      setSlowCooldownLeft(slowSec);
    }
    return true;
  };

  const buildBasePayload = () => {
    const base: any = {
      uid: me!.uid,
      author: chat?.type === 'channel' ? displayName : me!.nick,
      at: Date.now(),
    };
    if (chat?.topicsEnabled && activeTopicId !== 'all') {
      base.topicId = activeTopicId;
    }
    if (me?.prefix) {
      base.prefix = me.prefix;
      base.prefixStyle = me.prefixStyle || 'gold';
      if (me.prefixSound) {
        base.prefixSound = me.prefixSound;
        base.prefixSoundName = me.prefixSoundName || '';
      }
    }
    if (replyTo) {
      base.replyTo = replyTo;
      setReplyTo(null);
    }
    return base;
  };

  const searchMatchIndices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const indices: number[] = [];
    invertedFeed.forEach((item, idx) => {
      if (item.type !== '__date__' && decodeMsgText(item.text).toLowerCase().includes(q)) {
        indices.push(idx);
      }
    });
    return indices;
  }, [invertedFeed, searchQuery]);

  const jumpToSearchMatch = (nextIdx: number) => {
    if (searchMatchIndices.length === 0) return;
    const wrapped = (nextIdx + searchMatchIndices.length) % searchMatchIndices.length;
    setSearchMatchIdx(wrapped);
    const feedIdx = searchMatchIndices[wrapped];
    try {
      flatListRef.current?.scrollToIndex({ index: feedIdx, animated: true, viewPosition: 0.5 });
    } catch (_) {}
  };

  const mentionSuggestions = useMemo(() => {
    const m = text.match(/@([a-zA-Zа-яА-ЯёЁ0-9_]*)$/);
    if (!m) return [];
    const q = m[1].toLowerCase();
    return Object.values(usersMap)
      .filter((u) => u.uid !== me?.uid && (!q || u.nick.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [text, usersMap, me?.uid]);

  const shortcodeSuggestions = useMemo(() => {
    const m = text.match(/:([a-z0-9_]{1,12})$/i);
    if (!m) return [];
    const q = m[1].toLowerCase();
    return EMOJI_SHORTCODES.filter((e) => e.code.startsWith(q)).slice(0, 8);
  }, [text]);

  const templateSuggestions = useMemo(() => {
    const m = text.match(/^\/([a-zA-Zа-яА-ЯёЁ0-9_]*)$/);
    if (!m) return [];
    const q = m[1].toLowerCase();
    return quickTemplates.filter((t) => !q || t.cmd.includes(q)).slice(0, 6);
  }, [text, quickTemplates]);

  const buildChatAudioQueue = () => {
    return messages
      .filter((m) => (m.type === 'voice' || m.type === 'audio' || m.type === 'music') && (m.audioUrl || m.voiceUrl))
      .map((m) => ({
        id: m.id,
        chatId,
        chatName: displayName,
        title:
          m.type === 'music'
            ? `${m.musicArtist || 'Артист'} — ${m.musicTitle || 'Трек'}`
            : `ГС от ${m.author || 'Собеседника'} (${formatDuration(m.duration || 2)})`,
        audioUrl: m.audioUrl || m.voiceUrl,
        isMusic: m.type === 'music',
        durationSec: m.duration || 3,
      }));
  };

  const translateMessageText = async (msg: any) => {
    const raw = decodeMsgText(msg?.text);
    if (!raw) {
      showToast('Перевод 🌍', 'В этом сообщении нет текста', 'info');
      return;
    }
    setTranslatingId(msg.id);
    try {
      const hasCyr = /[а-яА-ЯёЁ]/.test(raw);
      const pair = hasCyr ? 'ru|en' : 'en|ru';
      const res = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(raw.slice(0, 450))}&langpair=${pair}`
      );
      const data = await res.json();
      const tr = data?.responseData?.translatedText;
      if (tr) {
        setTranslationsMap((prev) => ({ ...prev, [msg.id]: tr }));
        triggerHaptic(12);
      } else {
        throw new Error('empty');
      }
    } catch (_) {
      setTranslationsMap((prev) => ({
        ...prev,
        [msg.id]: /[а-яА-ЯёЁ]/.test(raw) ? `[EN] ${raw}` : `[RU] ${raw}`,
      }));
    } finally {
      setTranslatingId(null);
    }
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

  const consumeViewOnceMedia = (msg: any) => {
    if (!msg?.id || !msg.viewOnce || !chatId || msg.uid === me?.uid) return;
    update(ref(rtdb, `messages/${chatId}/${msg.id}`), {
      destroyed: true,
      photoUrl: null,
      imageUrl: null,
      audioUrl: null,
      voiceUrl: null,
      videoUrl: null,
    }).catch(() => {});
  };

  const pushChatMessage = async (payload: any, previewText: string, silent = false, existingKey?: string) => {
    const now = Date.now();
    const enriched =
      me?.uid && !payload.views
        ? { ...payload, views: { [me.uid]: now } }
        : payload;
    const newRef = existingKey
      ? ref(rtdb, `messages/${chatId}/${existingKey}`)
      : push(ref(rtdb, `messages/${chatId}`));
    const msgKey = existingKey || newRef.key || `opt_${now}`;
    const mentionUids = extractMentionUids(enriched.text);

    // 0ms Optimistic UI injection before network roundtrip
    setOptimisticMsgs((prev) => [
      ...prev.filter((o) => o.id !== msgKey),
      {
        id: msgKey,
        ...enriched,
        _atMs: now,
        _sendStatus: 'sending',
        _retryPayload: enriched,
        _retryPreview: previewText,
      },
    ]);

    try {
      await set(newRef, enriched);
      await update(ref(rtdb, `chats/${chatId}`), {
        lastMsg: previewText,
        lastMsgId: msgKey,
        lastMsgAt: now,
        lastMsgUid: me?.uid || '',
        lastMsgSilent: silent,
        lastMsgMentionUids: mentionUids.length > 0 ? mentionUids : null,
        lastMsgReplyToUid: enriched.replyTo?.uid || null,
      });
    } catch (_) {
      setOptimisticMsgs((prev) =>
        prev.map((o) => (o.id === msgKey ? { ...o, _sendStatus: 'error' } : o))
      );
    }
  };

  const sendTextOrSaveEdit = async (silent = false, effectEmoji = '') => {
    const clean = text.trim();
    if (!clean || !me || !chatId) return;
    triggerHaptic(10);
    emitTypingStatus(null);
    setDraft(chatId, '');

    if (editingMsg) {
      setText('');
      const targetId = editingMsg.id;
      setEditingMsg(null);
      await update(ref(rtdb, `messages/${chatId}/${targetId}`), {
        text: clean,
        edited: true,
        editedAt: Date.now(),
      });
      return;
    }

    if (!canSendNow()) return;

    const isMiniGame = ['🎲', '🎯', '🏀', '⚽', '🎰'].includes(clean);
    const payload: any = {
      ...buildBasePayload(),
      text: clean,
      type: isMiniGame ? 'game' : 'text',
    };
    if (isMiniGame) {
      payload.gameEmoji = clean;
      payload.gameValue =
        clean === '🎰' ? Math.floor(Math.random() * 64) + 1 : Math.floor(Math.random() * 6) + 1;
    }
    if (effectEmoji) {
      payload.effect = effectEmoji;
      setEffectBurst({ key: Date.now(), emoji: effectEmoji });
    }
    if (chat?.type === 'channel') {
      if (channelPaidCost > 0) payload.paidCost = channelPaidCost;
      if (channelAuthorSig) payload.authorSignature = me.nick;
      setChannelPaidCost(0);
    }
    if (silent) payload.silent = true;
    setText('');
    setShowEmojiDrawer(false);
    const cleanPreview = clean.replace(/\[ce:[^\]]+\]/g, '🎨');
    await pushChatMessage(
      payload,
      payload.paidCost
        ? `🥟 Эксклюзивный пост (${payload.paidCost} пирожк.)`
        : effectEmoji
        ? `${effectEmoji} ${cleanPreview}`
        : isMiniGame
        ? `${clean} Мини-игра`
        : silent
        ? `🔇 ${cleanPreview}`
        : cleanPreview,
      silent
    );

    if (isAiHub) {
      setAiGenerating(true);
      try {
        const reply = await callAiHubProvider(clean, { maxChars: 1500 });
        const aiPayload = {
          uid: me.uid,
          isAi: true,
          author: `🤖 ${aiSettings.activeProvider.toUpperCase()}`,
          at: Date.now(),
          type: 'text',
          text: reply,
        };
        await pushChatMessage(aiPayload, `🤖 ${reply.slice(0, 60)}`);
      } catch (e: any) {
        const errPayload = {
          uid: me.uid,
          isAi: true,
          author: '🤖 ИИ Хаб',
          at: Date.now(),
          type: 'text',
          text: `⚠️ ${e?.message || 'Ошибка нейросети. Нажмите ⚙️ в шапке для проверки ключа.'}`,
        };
        await pushChatMessage(errPayload, '⚠️ Ошибка ИИ');
      } finally {
        setAiGenerating(false);
      }
    }
  };

  const handleScheduleMessage = async (delayMs: number) => {
    const clean = text.trim();
    if (!clean || !me || !chatId) return;
    setShowSendOptions(false);
    setText('');
    setDraft(chatId, '');
    emitTypingStatus(null);
    const sendAt = Date.now() + delayMs;
    const schedRef = push(ref(rtdb, `scheduled_messages/${chatId}`));
    await set(schedRef, {
      ...buildBasePayload(),
      text: clean,
      type: 'text',
      sendAt,
    });
    const min = Math.max(1, Math.round(delayMs / 60000));
    showToast('Отложено ⏰', `Сообщение отправится через ${min} мин.`, 'success');
  };

  const handleSendPhotos = async (
    photos: EncodedPhotoResult[],
    caption: string,
    selfDestructSec = 0,
    opts?: PhotoSendOptions
  ) => {
    if (!me || photos.length === 0 || !canSendNow()) return;

    if (opts?.asAlbum && photos.length >= 2 && selfDestructSec === 0) {
      const payload: any = {
        ...buildBasePayload(),
        type: 'album',
        albumPhotos: photos.map((p) => ({
          url: p.dataUrl,
          fileName: p.fileName || 'photo.jpg',
          edits: p.edits || null,
        })),
        caption,
        text: caption,
        photoSpoiler: !!opts.spoiler,
        captionAbove: !!opts.captionAbove,
      };
      if (opts.paidCost && opts.paidCost > 0) payload.paidCost = opts.paidCost;
      if (opts.authorSig) payload.authorSignature = me.nick;
      await pushChatMessage(
        payload,
        opts.paidCost
          ? `🥟 Эксклюзивный альбом (${opts.paidCost} пирожк.)`
          : `🖼️ Альбом (${photos.length} фото)`
      );
      triggerHaptic(15);
      return;
    }

    for (let i = 0; i < photos.length; i++) {
      const p = photos[i];
      const cap = i === photos.length - 1 ? caption : '';
      const payload: any = {
        ...buildBasePayload(),
        type: 'photo',
        photoUrl: p.dataUrl,
        fileName: p.fileName || 'photo.jpg',
        fileSize: p.fileSize || 0,
        caption: cap,
        text: cap,
        photoEdits: p.edits || null,
        photoSpoiler: !!opts?.spoiler,
        captionAbove: !!opts?.captionAbove,
      };
      if (opts?.paidCost && opts.paidCost > 0) payload.paidCost = opts.paidCost;
      if (opts?.authorSig) payload.authorSignature = me.nick;
      if (viewOnceNext) {
        payload.viewOnce = true;
      } else if (selfDestructSec > 0) {
        payload.selfDestructSec = selfDestructSec;
      }
      await pushChatMessage(
        payload,
        payload.viewOnce
          ? '1️⃣ Одноразовое фото'
          : selfDestructSec > 0
          ? `🔥 Сгорающее фото (${selfDestructSec}с)`
          : opts?.spoiler
          ? '✨ Скрытое фото'
          : cap
          ? `📷 ${cap}`
          : '📷 Фото'
      );
    }
    if (viewOnceNext) setViewOnceNext(false);
    triggerHaptic(15);
  };

  const handleSendMusic = async (track: {
    dataUrl: string;
    title: string;
    artist: string;
    durationSec: number;
    fileSize: number;
  }) => {
    if (!me || !track?.dataUrl || !canSendNow()) return;
    const payload = {
      ...buildBasePayload(),
      type: 'music',
      audioUrl: track.dataUrl,
      musicTitle: track.title,
      musicArtist: track.artist,
      duration: track.durationSec,
      fileSize: track.fileSize,
      text: '',
    };
    await pushChatMessage(payload, `🎵 ${track.artist} — ${track.title}`);
    triggerHaptic(15);
  };

  const handleSendFile = async (res: EncodedFileResult) => {
    if (!res?.dataUrl || !me) return;
    const payload = {
      ...buildBasePayload(),
      type: 'file',
      fileUrl: res.dataUrl,
      fileName: res.fileName || 'document',
      fileSize: res.fileSize || 0,
      mimeType: res.mimeType || 'application/octet-stream',
      text: '',
    };
    await pushChatMessage(payload, `📎 ${res.fileName || 'Файл'}`);
    triggerHaptic(15);
  };

  const handleCreatePoll = async (
    question: string,
    opts: string[],
    settings?: { anonymous?: boolean; multiple?: boolean; isQuiz?: boolean; correctIdx?: number }
  ) => {
    if (!canSendNow()) return;
    const payload: any = {
      ...buildBasePayload(),
      type: 'poll',
      text: `📊 Опрос: ${question}`,
      pollQuestion: question,
      pollOptions: opts.map((label, idx) => ({ id: String(idx), text: label, votes: {} })),
      pollAnonymous: settings?.anonymous !== false,
      pollMultiple: !!settings?.multiple,
      pollQuiz: !!settings?.isQuiz,
      pollCorrectIdx: settings?.correctIdx ?? 0,
    };
    await pushChatMessage(payload, `${settings?.isQuiz ? '🎯 Викторина' : '📊 Опрос'}: ${question}`);
    triggerHaptic(15);
  };

  const handleCreateChecklist = async (title: string, items: string[]) => {
    if (!canSendNow()) return;
    const payload = {
      ...buildBasePayload(),
      type: 'checklist',
      checklistTitle: title,
      checklistItems: items.map((t, idx) => ({ id: String(idx), text: t, doneBy: {} })),
      text: `✅ Чек-лист: ${title}`,
    };
    await pushChatMessage(payload, `✅ Чек-лист: ${title}`);
    triggerHaptic(15);
  };

  const toggleChecklistItem = async (msg: any, itemIdx: number) => {
    if (!me || !chatId) return;
    triggerHaptic(10);
    const items = Array.isArray(msg.checklistItems) ? [...msg.checklistItems] : [];
    const target = items[itemIdx];
    if (!target) return;
    const doneBy = { ...(target.doneBy || {}) };
    if (doneBy[me.uid]) delete doneBy[me.uid];
    else doneBy[me.uid] = me.nick;
    items[itemIdx] = { ...target, doneBy };
    await update(ref(rtdb, `messages/${chatId}/${msg.id}`), { checklistItems: items });
  };

  const handleSendLocation = async (title: string, lat: number, lng: number) => {
    if (!canSendNow()) return;
    const payload = {
      ...buildBasePayload(),
      type: 'location',
      locTitle: title,
      lat,
      lng,
      text: `📍 ${title}`,
    };
    await pushChatMessage(payload, `📍 ${title}`);
    triggerHaptic(15);
  };

  const handleSendGif = async (gifUrl: string) => {
    if (!me || !gifUrl || !canSendNow()) return;
    const payload = {
      ...buildBasePayload(),
      type: 'gif',
      photoUrl: gifUrl,
      text: '',
    };
    setShowEmojiDrawer(false);
    await pushChatMessage(payload, '🎬 GIF');
    triggerHaptic(12);
  };

  const handleSendVideoNote = async (coverDataUrl: string, videoDataUrl: string, durationSec: number) => {
    if (!me || !videoDataUrl || !canSendNow()) return;
    const isVideoPayload = /^data:video\//i.test(videoDataUrl) || /^data:audio\/webm/i.test(videoDataUrl);
    const payload: any = {
      ...buildBasePayload(),
      type: 'video_note',
      coverUrl: coverDataUrl || me.avatar || '',
      duration: durationSec || 3,
      text: '🎥 Видеосообщение',
    };
    if (isVideoPayload) {
      payload.videoUrl = videoDataUrl;
    } else {
      payload.audioUrl = videoDataUrl;
      payload.voiceUrl = videoDataUrl;
    }
    if (viewOnceNext) {
      payload.viewOnce = true;
      setViewOnceNext(false);
    }
    await pushChatMessage(
      payload,
      payload.viewOnce ? '1️⃣ Одноразовый кружочек' : `🎥 Кружочек (${formatDuration(durationSec || 3)})`
    );
    triggerHaptic(18);
  };

  const handleSendPirozhki = async (amount: number, note: string) => {
    if (!partnerUid) {
      showToast('Подарок', 'Пирожки можно дарить только в личном чате', 'info');
      return;
    }
    try {
      await giftPirozhki(partnerUid, amount, note);
      const payload = {
        ...buildBasePayload(),
        type: 'pirozhki_gift',
        amount,
        note: note ? note.trim() : '',
        text: `🥧 Подарено ${amount} пирожков!${note ? `\n💬 ${note}` : ''}`,
      };
      await pushChatMessage(payload, `🥧 Подарок: ${amount} пирожков`);
      showToast('Отправлено ✓', `Вы подарили 🥧 ${amount}`, 'success');
    } catch (e: any) {
      showToast('Ошибка', e?.message || 'Не удалось подарить пирожки', 'error');
    }
  };

  const handleSendContact = async (user: UserProfile) => {
    const payload = {
      ...buildBasePayload(),
      type: 'text',
      text: `👤 Контакт: ${user.nick}${user.phone ? `\n📞 ${user.phone}` : ''}${user.bio ? `\nℹ️ ${user.bio}` : ''}`,
    };
    await pushChatMessage(payload, `👤 Контакт: ${user.nick}`);
    triggerHaptic(12);
  };

  const handleSendSticker = async (stickerUrl: string, emoji?: string) => {
    if (!me || !stickerUrl) return;
    const payload = {
      ...buildBasePayload(),
      type: 'sticker',
      stickerUrl,
      text: emoji || '✨ Стикер',
    };
    setShowEmojiDrawer(false);
    await pushChatMessage(payload, emoji ? `${emoji} Стикер` : '✨ Стикер');
    triggerHaptic(12);
  };

  const togglePollVote = async (msg: any, optIdx: number) => {
    if (!me || !chatId) return;
    triggerHaptic(10);
    const options = Array.isArray(msg.pollOptions) ? msg.pollOptions.map((o: any) => ({ ...o, votes: { ...(o.votes || {}) } })) : [];
    const targetOpt = options[optIdx];
    if (!targetOpt) return;

    if (msg.pollQuiz) {
      const alreadyVoted = options.some((o: any) => o.votes && o.votes[me.uid]);
      if (alreadyVoted) {
        showToast('Викторина 🎯', 'В режиме викторины ответ даётся один раз', 'info');
        return;
      }
      targetOpt.votes[me.uid] = true;
      await update(ref(rtdb, `messages/${chatId}/${msg.id}`), { pollOptions: options });
      if (optIdx === (msg.pollCorrectIdx ?? 0)) {
        triggerHaptic(25);
        showToast('🎉 Правильно!', 'Отличный ответ в викторине!', 'success');
      } else {
        showToast('❌ Неверно', 'Правильный вариант отмечен зелёным', 'info');
      }
      return;
    }

    const hadVote = !!targetOpt.votes[me.uid];
    if (!msg.pollMultiple) {
      options.forEach((o: any) => {
        if (o.votes) delete o.votes[me.uid];
      });
    }
    if (hadVote) {
      delete targetOpt.votes[me.uid];
    } else {
      targetOpt.votes[me.uid] = true;
    }
    await update(ref(rtdb, `messages/${chatId}/${msg.id}`), {
      pollOptions: options,
    });
  };

  const startVoiceRec = async () => {
    if (!canSendNow()) return;
    try {
      await startNativeVoiceRecording(120000);
      setIsRecording(true);
      setVoiceLocked(false);
      setVoiceDraft(null);
      setRecSec(0);
      emitTypingStatus('recording');
      triggerHaptic(20);
      recTimerRef.current = setInterval(() => {
        setRecSec((prev) => prev + 1);
      }, 1000);
    } catch (e: any) {
      showToast('Микрофон', e?.message || 'Разрешите доступ к микрофону в настройках', 'error');
    }
  };

  const stopVoiceToDraft = async () => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    setIsRecording(false);
    setVoiceLocked(false);
    emitTypingStatus(null);
    try {
      const res = await stopNativeVoiceRecording();
      if (res?.dataUrl) {
        setVoiceDraft({ dataUrl: res.dataUrl, duration: res.duration || recSec || 1 });
        triggerHaptic(12);
      }
    } catch (e: any) {
      showToast('Ошибка записи', e?.message || 'Не удалось сохранить черновик ГС', 'error');
    }
  };

  const sendVoiceDraft = async () => {
    if (!voiceDraft || !me) return;
    const d = voiceDraft;
    setVoiceDraft(null);
    stopVoiceMessage();
    setPlayingMsgId(null);
    const isOnce = viewOnceNext;
    if (isOnce) setViewOnceNext(false);
    const payload: any = {
      ...buildBasePayload(),
      type: 'voice',
      audioUrl: d.dataUrl,
      voiceUrl: d.dataUrl,
      duration: d.duration,
      text: '',
    };
    if (isOnce) payload.viewOnce = true;
    await pushChatMessage(
      payload,
      isOnce ? '1️⃣ Одноразовое ГС' : `🎤 Голосовое (${formatDuration(d.duration)})`
    );
    triggerHaptic(15);
  };

  const finishVoiceRec = async () => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    setIsRecording(false);
    emitTypingStatus(null);
    try {
      const res = await stopNativeVoiceRecording();
      if (!res?.dataUrl || !me) return;
      const isOnce = viewOnceNext;
      if (isOnce) setViewOnceNext(false);
      const payload: any = {
        ...buildBasePayload(),
        type: 'voice',
        audioUrl: res.dataUrl,
        voiceUrl: res.dataUrl,
        duration: res.duration || recSec || 1,
        text: '',
      };
      if (isOnce) payload.viewOnce = true;
      await pushChatMessage(
        payload,
        isOnce ? '1️⃣ Одноразовое ГС' : `🎤 Голосовое (${formatDuration(res.duration)})`
      );
      triggerHaptic(15);
    } catch (e: any) {
      showToast('Ошибка записи', e?.message || 'Не удалось сохранить голосовое', 'error');
    }
  };

  const cancelVoiceRec = () => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    setIsRecording(false);
    setRecSec(0);
    emitTypingStatus(null);
    cancelNativeVoiceRecording();
    triggerHaptic(10);
  };

  const toggleReaction = async (msg: any, emoji: string) => {
    if (!me || !chatId) return;
    triggerHaptic(10);
    const reactions = { ...(msg.reactions || {}) };
    const usersForEmoji = { ...(reactions[emoji] || {}) };
    if (usersForEmoji[me.uid]) {
      delete usersForEmoji[me.uid];
    } else {
      usersForEmoji[me.uid] = true;
    }
    if (Object.keys(usersForEmoji).length === 0) {
      delete reactions[emoji];
    } else {
      reactions[emoji] = usersForEmoji;
    }
    await update(ref(rtdb, `messages/${chatId}/${msg.id}`), { reactions });
  };

  const toggleSelectMsg = (id: string) => {
    triggerHaptic(8);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBatchCopy = () => {
    const picked = messages.filter((m) => selectedIds.includes(m.id));
    const joined = picked.map((m) => decodeMsgText(m.text)).filter(Boolean).join('\n');
    setSelectionMode(false);
    setSelectedIds([]);
    if (joined) {
      Share.share({ message: joined }).catch(() => {});
    } else {
      showToast('Копирование', 'Нет текста в выбранных сообщениях', 'info');
    }
  };

  const handleBatchDelete = async () => {
    if (!me || !chatId) return;
    const own = messages.filter((m) => selectedIds.includes(m.id) && m.uid === me.uid);
    for (const m of own) {
      await remove(ref(rtdb, `messages/${chatId}/${m.id}`)).catch(() => {});
    }
    setSelectionMode(false);
    setSelectedIds([]);
    triggerHaptic(15);
    showToast('Удалено', `Удалено сообщений: ${own.length}`, 'info');
  };

  const handleForwardToChat = async (targetChatId: string) => {
    if (!forwardMsg || !me) return;
    const listToFwd = Array.isArray(forwardMsg) ? forwardMsg : [forwardMsg];
    const shouldHideAuthor = hideFwdAuthor;
    const shouldStripCap = stripFwdCaption;
    setForwardMsg(null);
    setSelectionMode(false);
    setSelectedIds([]);
    for (const orig of listToFwd) {
      const hasMedia = !!(orig.photoUrl || orig.fileUrl || orig.audioUrl || orig.coverUrl || orig.videoUrl);
      const fwdText = shouldStripCap && hasMedia ? '' : orig.text || '';
      const now = Date.now();
      const fwdPayload: any = {
        uid: me.uid,
        author: me.nick,
        at: now,
        type: orig.type || 'text',
        text: fwdText,
        views: { [me.uid]: now },
      };
      if (!shouldHideAuthor) {
        fwdPayload.forwardedFrom = orig.author || 'Пользователь';
      }
      if (orig.photoUrl) fwdPayload.photoUrl = orig.photoUrl;
      if (orig.coverUrl) fwdPayload.coverUrl = orig.coverUrl;
      if (orig.videoUrl) fwdPayload.videoUrl = orig.videoUrl;
      if (orig.audioUrl) fwdPayload.audioUrl = orig.audioUrl;
      if (orig.voiceUrl) fwdPayload.voiceUrl = orig.voiceUrl;
      if (orig.fileUrl) fwdPayload.fileUrl = orig.fileUrl;
      if (orig.fileName) fwdPayload.fileName = orig.fileName;
      if (orig.duration) fwdPayload.duration = orig.duration;

      const newRef = push(ref(rtdb, `messages/${targetChatId}`));
      await set(newRef, fwdPayload);
      await update(ref(rtdb, `chats/${targetChatId}`), {
        lastMsg: shouldHideAuthor
          ? decodeMsgText(fwdText) || 'Медиа-сообщение'
          : `↪ ${decodeMsgText(fwdText) || 'Пересланное сообщение'}`,
        lastMsgId: newRef.key || '',
        lastMsgAt: now,
        lastMsgUid: me.uid,
      });
    }
    triggerHaptic(20);
    showToast('Переслано ✓', `Отправлено сообщений: ${listToFwd.length}`, 'success');
  };

  const handleExportChat = () => {
    const lines = messages.slice(-120).map((m) => {
      const dt = m._atMs ? new Date(m._atMs).toLocaleString('ru-RU') : '';
      return `[${dt}] ${m.author || 'Участник'}: ${decodeMsgText(m.text) || `[${m.type || 'медиа'}]`}`;
    });
    const transcript = `Экспорт чата «${displayName}» (NonsenseChat)\n\n${lines.join('\n')}`;
    Share.share({ title: `Экспорт: ${displayName}`, message: transcript }).catch(() => {});
  };

  const applyMarkdownFormat = (wrapLeft: string, wrapRight = wrapLeft) => {
    triggerHaptic(8);
    if (!text.trim()) {
      handleTextChange(`${wrapLeft}текст${wrapRight}`);
    } else {
      handleTextChange(`${wrapLeft}${text}${wrapRight}`);
    }
  };

  const renderMessage = ({ item }: any) => {
    if (item.type === '__date__') {
      return (
        <View style={[styles.sysWrap, { backgroundColor: appTheme.glass, borderColor: appTheme.border }]}>
          <Text style={[styles.sysText, { color: appTheme.textSub }]}>{item.label}</Text>
        </View>
      );
    }

    if (item.type === 'system') {
      return (
        <View style={[styles.sysWrap, { backgroundColor: appTheme.glass, borderColor: appTheme.border }]}>
          <Text style={[styles.sysText, { color: appTheme.textSub }]}>{decodeMsgText(item.text)}</Text>
        </View>
      );
    }

    if (item.type === 'call_log') {
      const dur = Number(item.durationSec) || 0;
      const isVid = !!item.isVideo;
      return (
        <View style={styles.giftPillRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              if (partnerUid) {
                startCall({
                  uid: partnerUid,
                  nick: displayName,
                  avatar: partner?.avatar,
                  isVideo: isVid,
                  chatId,
                });
              }
            }}
            style={[
              styles.giftPillOval,
              {
                borderColor: dur > 0 ? 'rgba(34,197,94,0.45)' : 'rgba(248,113,113,0.45)',
                backgroundColor: dur > 0 ? 'rgba(34,197,94,0.14)' : 'rgba(248,113,113,0.14)',
              },
            ]}
          >
            <Text style={{ fontSize: 22, marginRight: 10 }}>{isVid ? '📹' : '📞'}</Text>
            <View>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13.5 }}>
                {isVid ? 'Видеозвонок' : 'Аудиозвонок'}
              </Text>
              <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 11.5 }}>
                {dur > 0 ? `Длительность: ${formatDuration(dur)} · Перезвонить` : 'Отменён / без ответа · Перезвонить'}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
      );
    }

    const isPirozhkiGift =
      item.type === 'pirozhki_gift' ||
      item.type === 'gift' ||
      (typeof item.text === 'string' &&
        (item.text.startsWith('🥧 Подарено') ||
          (item.text.includes('Подарено') && item.text.includes('пирожк'))));

    if (isPirozhkiGift) {
      const isMine = item.uid === me?.uid;
      const sender = item.uid ? usersMap[item.uid] : undefined;
      const authorName = sender?.nick || item.author || 'Пользователь';
      const timeStr = item._atMs
        ? new Date(item._atMs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
        : '';
      const match = typeof item.text === 'string' ? item.text.match(/(\d+)\s*пирожк/i) : null;
      const giftAmt = item.amount || (match ? match[1] : '');
      const noteMatch = typeof item.text === 'string' ? item.text.split('💬')[1] : '';
      const giftNote = item.note || (noteMatch ? noteMatch.trim() : '');

      return (
        <View style={styles.giftPillRow}>
          <View
            style={[
              styles.giftPillOval,
              {
                borderColor: 'rgba(245, 158, 11, 0.45)',
                backgroundColor: 'rgba(245, 158, 11, 0.16)',
              },
            ]}
          >
            <View style={styles.giftPillIconWrap}>
              <Image
                source={require('../assets/pirozhok.png')}
                style={styles.giftPillIcon}
              />
            </View>
            <View style={styles.giftPillBody}>
              <Text style={styles.giftPillTitle}>
                {isMine
                  ? `Вы подарили ${giftAmt ? `${giftAmt} пирожков` : 'пирожки'}!`
                  : `${authorName} дарит вам ${giftAmt ? `${giftAmt} пирожков` : 'пирожки'}!`}
              </Text>
              {giftNote ? (
                <Text style={styles.giftPillNote} numberOfLines={2}>
                  «{giftNote}»
                </Text>
              ) : null}
              <Text style={styles.giftPillTime}>{timeStr}</Text>
            </View>
          </View>
        </View>
      );
    }

    const isSticker = item.type === 'sticker' || !!item.stickerUrl;
    if (isSticker && item.stickerUrl) {
      const isMineS = item.uid === me?.uid;
      return (
        <ScalePressable
          scaleTo={0.96}
          onPress={() => setPreviewStickerUrl(item.stickerUrl)}
          onLongPress={() => setActionMsg(item)}
          style={[styles.msgRow, isMineS ? styles.msgRowOut : styles.msgRowIn]}
        >
          <Image source={{ uri: item.stickerUrl }} style={{ width: 156, height: 156 }} resizeMode="contain" />
        </ScalePressable>
      );
    }

    if (item.type === 'video_note' || item.type === 'round' || item.type === 'circle') {
      const isMineVN = item.uid === me?.uid;
      const isChannelVN = chat?.type === 'channel';
      const vnRead = isSaved || maxOtherReadAt >= (item._atMs || 0);
      const vnTimeStr = item._atMs
        ? new Date(item._atMs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
        : '';
      const vnViews = getMessageViewerEntries(item).length;
      const vnFallbackAvatar = item.uid ? usersMap[item.uid]?.avatar : '';
      const vnHighlighted = highlightedMsgId === item.id;
      const vnSelected = selectedIds.includes(item.id);

      return (
        <View
          style={[
            styles.msgRow,
            isMineVN ? styles.msgRowOut : styles.msgRowIn,
            vnSelected && styles.msgRowSelected,
            vnHighlighted && { backgroundColor: appTheme.accentSoft, borderRadius: 16, paddingVertical: 3 },
          ]}
        >
          <RoundVideoNoteBubble
            item={item}
            isMine={isMineVN}
            isChannelPost={isChannelVN}
            viewsCount={vnViews}
            timeStr={vnTimeStr}
            isReadByPeer={vnRead}
            accentColor={appTheme.accent}
            isUnmuted={activeVideoNoteId === item.id}
            fallbackAvatar={vnFallbackAvatar}
            isAudioPlaying={playingMsgId === item.id}
            onToggleUnmute={() => {
              stopVoiceMessage();
              setPlayingMsgId(null);
              setActiveVideoNoteId((cur) => (cur === item.id ? null : item.id));
            }}
            onLongPress={() => setActionMsg(item)}
            onAudioFallbackPlay={(uri) => {
              if (playingMsgId === item.id) {
                stopVoiceMessage();
                setPlayingMsgId(null);
              } else {
                setActiveVideoNoteId(null);
                setPlayingMsgId(item.id);
                playVoiceMessage(uri, voiceSpeed, 0);
              }
            }}
          />
        </View>
      );
    }

    if (item.type === 'game') {
      const isMineG = item.uid === me?.uid;
      const gEm = item.gameEmoji || decodeMsgText(item.text) || '🎲';
      const gVal = Number(item.gameValue) || 1;
      let outcome = `Выпало: ${gVal} из 6`;
      if (gEm === '🎯') outcome = gVal === 6 ? '🎯 В ЯБЛОЧКО! (6/6)' : `Бросок: ${gVal} из 6`;
      else if (gEm === '🏀') outcome = gVal >= 4 ? '🔥 ТРЁХОЧКОВЫЙ! Попадание!' : 'Мяч на дужке (мимо)';
      else if (gEm === '⚽') outcome = gVal >= 4 ? '⚽ ГОООЛ В ДЕВЯТКУ!' : 'Штанга / вратарь отбил';
      else if (gEm === '🎰') outcome = gVal === 64 ? '🎰 ДЖЕКПОТ 777! 🎉' : gVal % 11 === 0 ? '🍒 Отличная линия!' : `Комбинация #${gVal}`;
      return (
        <View style={[styles.msgRow, isMineG ? styles.msgRowOut : styles.msgRowIn]}>
          <TouchableOpacity
            activeOpacity={0.9}
            onLongPress={() => setActionMsg(item)}
            style={[
              styles.gameCard,
              { backgroundColor: isMineG ? appTheme.bubbleOut : appTheme.bubbleIn, borderColor: appTheme.border },
            ]}
          >
            <Text style={{ fontSize: 54 }}>{gEm}</Text>
            <View style={[styles.gameOutcomePill, { backgroundColor: appTheme.accentSoft }]}>
              <Text style={{ color: appTheme.accent, fontWeight: '900', fontSize: 12 }}>{outcome}</Text>
            </View>
          </TouchableOpacity>
        </View>
      );
    }

    const isMine = item.uid === me?.uid;
    const sender = item.uid ? usersMap[item.uid] : undefined;
    const authorName = sender?.nick || item.author || 'Пользователь';
    const prefix = sender?.prefix || item.prefix;
    const prefixStyle = sender?.prefixStyle || item.prefixStyle || 'gold';
    const prefixSound = sender?.prefixSound || item.prefixSound;
    const photoUri = item.photoUrl || item.imageUrl || item.url;
    const audioUri = item.audioUrl || item.voiceUrl;
    const isGif = item.type === 'gif';
    const isAlbum = item.type === 'album' && Array.isArray(item.albumPhotos);
    const isMusic = item.type === 'music' && !!audioUri;
    const isVoice = !isMusic && (item.type === 'voice' || item.type === 'audio' || !!audioUri);
    const isFile = item.type === 'file' || (item.fileUrl && !photoUri && !audioUri);
    const isPoll = item.type === 'poll' && Array.isArray(item.pollOptions);
    const isChecklist = item.type === 'checklist' && Array.isArray(item.checklistItems);
    const isLocation = item.type === 'location' && typeof item.lat === 'number';
    const cleanTxt = decodeMsgText(item.text);
    const paidCostNum = Number(item.paidCost) || 0;
    const isPaidLocked =
      paidCostNum > 0 &&
      !isMine &&
      !(me?.uid && item.unlockedBy && item.unlockedBy[me.uid]);
    const isGlobalThis = globalAudioTrack?.id === item.id;
    const isPlaying = (isGlobalThis && globalAudioPlaying) || playingMsgId === item.id;
    const activeProg = isGlobalThis ? globalAudioProgress : voiceProgress;
    const activeSpd = isGlobalThis ? globalAudioSpeed : voiceSpeed;
    const isJumboEmoji =
      item.type === 'text' &&
      !photoUri &&
      !isAlbum &&
      cleanTxt.length > 0 &&
      cleanTxt.length <= 8 &&
      /^(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}|\uFE0F|\u200D)+$/u.test(cleanTxt);
    const admTitle =
      (chat?.adminTitles && item.uid ? chat.adminTitles[item.uid] : '') ||
      ((chat?.type === 'group' || chat?.type === 'channel') && chat?.owner === item.uid ? 'Владелец' : '');
    const isHighlighted = highlightedMsgId === item.id;
    const isReadByPeer = isSaved || maxOtherReadAt >= (item._atMs || 0);
    const timeStr = item._atMs
      ? new Date(item._atMs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      : '';

    const reactionEntries = item.reactions ? Object.entries(item.reactions) : [];
    const isSelected = selectedIds.includes(item.id);
    const isChannelPost = chat?.type === 'channel';
    const viewsCount = getMessageViewerEntries(item).length;
    const commentsCount = item.comments ? Object.keys(item.comments).length : 0;

    return (
      <SwipeableMessageRow
        accent={appTheme.accent}
        selectionMode={selectionMode}
        onSwipeReply={() =>
          setReplyTo({
            id: item.id,
            author: authorName,
            text: decodeMsgText(item.text) || 'Медиа',
            uid: item.uid,
          })
        }
        onDoubleTapReact={() => toggleReaction(item, '❤️')}
        onLongPress={() => setActionMsg(item)}
        onPressInSelection={() => toggleSelectMsg(item.id)}
      >
        <View
          style={[
            styles.msgRow,
            isMine ? styles.msgRowOut : styles.msgRowIn,
            item._groupLast === false && { marginBottom: 1.5, paddingBottom: 0 },
            item._groupFirst === false && { marginTop: 1.5, paddingTop: 0 },
            isSelected && styles.msgRowSelected,
            isHighlighted && { backgroundColor: appTheme.accentSoft, borderRadius: 16, paddingVertical: 3 },
          ]}
        >
          {selectionMode && (
            <TouchableOpacity onPress={() => toggleSelectMsg(item.id)} style={styles.selectCheckWrap}>
              <View
                style={[
                  styles.selectCheck,
                  isSelected
                    ? { backgroundColor: appTheme.accent, borderColor: appTheme.accent }
                    : { borderColor: 'rgba(255,255,255,0.45)' },
                ]}
              >
                {isSelected && <Ionicons name="checkmark" size={14} color="#000" />}
              </View>
            </TouchableOpacity>
          )}
          <View
            style={[
              styles.bubble,
              isMine
                ? {
                    backgroundColor: appTheme.bubbleOut,
                    borderColor: appTheme.specular,
                    borderTopRightRadius: item._groupFirst === false ? 8 : 20,
                    borderBottomRightRadius: item._groupLast === false ? 8 : 6,
                  }
                : {
                    backgroundColor: appTheme.bubbleIn,
                    borderColor: appTheme.border,
                    borderTopLeftRadius: item._groupFirst === false ? 8 : 20,
                    borderBottomLeftRadius: item._groupLast === false ? 8 : 6,
                  },
            ]}
          >
            {item.forwardedFrom ? (
              <Text style={[styles.fwdLabel, { color: appTheme.accent }]}>
                ↪ Переслано от {item.forwardedFrom}
              </Text>
            ) : null}

            {item._groupFirst !== false && (!isMine || prefix || admTitle) && (
              <View style={styles.bubbleAuthorRow}>
                {!isMine && (
                  <TouchableOpacity
                    onPress={() => item.uid && navigation.navigate('UserProfile', { uid: item.uid })}
                  >
                    <Text style={[styles.bubbleAuthor, { color: appTheme.accent }]}>
                      {item.isAi ? item.author : authorName}
                    </Text>
                  </TouchableOpacity>
                )}
                {!item.isAi && <SpecialBadges uid={item.uid} user={sender} />}
                {prefix ? (
                  <PrefixBadge prefix={prefix} prefixStyle={prefixStyle} prefixSound={prefixSound} />
                ) : null}
                {admTitle ? (
                  <View style={styles.adminTitleBadge}>
                    <Text style={{ color: '#cbd5e1', fontSize: 10, fontWeight: '700' }}>{admTitle}</Text>
                  </View>
                ) : null}
              </View>
            )}

            {item.replyTo ? (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => item.replyTo?.id && scrollToMessageId(item.replyTo.id)}
                style={[styles.replyBox, { borderLeftColor: appTheme.accent }]}
              >
                <Text style={[styles.replyAuthor, { color: appTheme.accent }]}>
                  {item.replyTo.author} {item.replyTo.quote ? '· Цитата' : ''}
                </Text>
                <Text style={styles.replyText} numberOfLines={2}>
                  {item.replyTo.quote ? `«${item.replyTo.quote}»` : decodeMsgText(item.replyTo.text)}
                </Text>
              </TouchableOpacity>
            ) : null}

            {/* Paid Channel Post Lock Card */}
            {isPaidLocked ? (
              <View style={styles.paidLockCard}>
                <Text style={{ fontSize: 28 }}>🥟✨</Text>
                <Text style={{ color: '#fbbf24', fontWeight: '900', fontSize: 14, textAlign: 'center' }}>
                  Платный эксклюзивный пост
                </Text>
                <Text style={{ color: '#cbd5e1', fontSize: 12, textAlign: 'center' }}>
                  Контент скрыт автором канала. Разблокируйте навсегда за пирожки:
                </Text>
                <TouchableOpacity
                  style={styles.paidUnlockBtn}
                  onPress={async () => {
                    try {
                      await unlockPaidPostWithPirozhki(chatId, item.id, item.uid, paidCostNum);
                      showToast('Разблокировано 🔓', 'Контент открыт!', 'success');
                    } catch (e: any) {
                      showToast('Пирожки', e?.message || 'Недостаточно пирожков', 'error');
                    }
                  }}
                >
                  <Text style={{ color: '#000', fontWeight: '900', fontSize: 13 }}>
                    🔓 Открыть за {paidCostNum} 🥟
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                {/* Caption Above Media when enabled */}
                {!!item.captionAbove && !isPoll && !isChecklist && !isLocation && cleanTxt ? (
                  <View style={{ marginBottom: 6 }}>
                    <FormattedMessageText
                      text={cleanTxt}
                      color={appTheme.text}
                      accent={appTheme.accent}
                      fontSize={chatFontSize}
                      highlightQuery={searchOpen ? searchQuery : ''}
                      usersMap={usersMap}
                      onMentionPress={(uid) => navigation.navigate('UserProfile', { uid })}
                      onHashtagPress={(tag) => {
                        setSearchOpen(true);
                        setSearchQuery(tag);
                      }}
                      onCopyCode={(code) => {
                        showToast('Код скопирован 📋', code.slice(0, 36), 'success');
                      }}
                    />
                  </View>
                ) : null}

                {/* Photo Album Collage Grid (2-10 photos) */}
                {isAlbum ? (
                  <View style={{ position: 'relative', marginBottom: 4 }}>
                    <View style={styles.albumGrid}>
                      {item.albumPhotos.map((ap: any, aIdx: number) => (
                        <TouchableOpacity
                          key={aIdx}
                          activeOpacity={0.88}
                          style={styles.albumCell}
                          onPress={() => {
                            if (item.photoSpoiler && !revealedSpoilersMap[item.id]) {
                              triggerHaptic(10);
                              setRevealedSpoilersMap((prev) => ({ ...prev, [item.id]: true }));
                              return;
                            }
                            setLightboxZoom(1);
                            setLightboxMsg(null);
                            setLightboxUri(ap.url);
                          }}
                        >
                          <Image source={{ uri: ap.url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                          <PhotoEditsLayer edits={ap.edits} width={108} height={108} />
                        </TouchableOpacity>
                      ))}
                    </View>
                    {item.photoSpoiler && !revealedSpoilersMap[item.id] && (
                      <TouchableOpacity
                        activeOpacity={0.92}
                        style={styles.photoSpoilerOverlay}
                        onPress={() => {
                          triggerHaptic(10);
                          setRevealedSpoilersMap((prev) => ({ ...prev, [item.id]: true }));
                        }}
                      >
                        <Text style={{ fontSize: 24 }}>✨</Text>
                        <Text style={{ color: '#fff', fontWeight: '900', fontSize: 12.5 }}>
                          СПОЙЛЕР · {item.albumPhotos.length} фото
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : null}

                {/* Photo Preview -> View-Once, Self-destruct, Spoiler, Edits or Lightbox */}
                {item.destroyed ? (
                  <View style={styles.destroyedBox}>
                    <Text style={{ color: item.viewOnce ? appTheme.accent : '#fb923c', fontSize: 12.5, fontWeight: '700' }}>
                      {item.viewOnce ? '1️⃣ Одноразовое сообщение просмотрено' : '🔥 Сгорающее фото исчезло'}
                    </Text>
                  </View>
                ) : photoUri ? (
                  item.viewOnce || item.selfDestructSec > 0 ? (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      style={styles.selfDestructTile}
                      onPress={() => {
                        setLightboxZoom(1);
                        setLightboxMsg(item);
                        setLightboxUri(photoUri);
                      }}
                    >
                      <Ionicons
                        name={item.viewOnce ? 'eye-off-outline' : 'flame'}
                        size={26}
                        color={item.viewOnce ? appTheme.accent : '#fb923c'}
                      />
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13, marginTop: 4 }}>
                        {item.viewOnce
                          ? '1️⃣ Одноразовое фото'
                          : `Сгорающее фото (${item.selfDestructSec}с)`}
                      </Text>
                      <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 11 }}>
                        {item.viewOnce ? 'Исчезнет сразу после закрытия' : 'Нажмите, чтобы посмотреть'}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      activeOpacity={0.9}
                      style={{ position: 'relative', borderRadius: 18, overflow: 'hidden', marginBottom: 4 }}
                      onPress={() => {
                        if (item.photoSpoiler && !revealedSpoilersMap[item.id]) {
                          triggerHaptic(10);
                          setRevealedSpoilersMap((prev) => ({ ...prev, [item.id]: true }));
                          return;
                        }
                        setLightboxZoom(1);
                        setLightboxMsg(item);
                        setLightboxUri(photoUri);
                      }}
                    >
                      <Image source={{ uri: photoUri }} style={[styles.msgImage, { marginBottom: 0 }]} resizeMode="cover" />
                      <PhotoEditsLayer edits={item.photoEdits} width={225} height={185} />
                      {isGif && (
                        <View style={styles.gifCornerBadge}>
                          <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>GIF</Text>
                        </View>
                      )}
                      {item.photoSpoiler && !revealedSpoilersMap[item.id] && (
                        <View style={styles.photoSpoilerOverlay}>
                          <Text style={{ fontSize: 26 }}>✨</Text>
                          <Text style={{ color: '#fff', fontWeight: '900', fontSize: 12.5, marginTop: 4 }}>
                            СКРЫТО ПОД СПОЙЛЕР
                          </Text>
                          <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 11 }}>
                            Нажмите, чтобы открыть
                          </Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  )
                ) : null}

                {/* Music Track Card with Global Playlist Queue */}
                {isMusic && audioUri ? (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    style={styles.musicCard}
                    onPress={() => {
                      if (isGlobalThis) {
                        toggleGlobalAudioPause();
                      } else {
                        playGlobalAudio(
                          {
                            id: item.id,
                            chatId,
                            chatName: displayName,
                            title: `${item.musicArtist || 'Артист'} — ${item.musicTitle || 'Трек'}`,
                            audioUrl: audioUri,
                            isMusic: true,
                            durationSec: item.duration || 30,
                          },
                          buildChatAudioQueue()
                        );
                      }
                    }}
                  >
                    <View style={styles.musicDisc}>
                      <Text style={{ fontSize: 20 }}>{isPlaying ? '💿' : '🎵'}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fileName} numberOfLines={1}>
                        {item.musicTitle || 'Аудиозапись'}
                      </Text>
                      <Text style={styles.fileSize} numberOfLines={1}>
                        {item.musicArtist || authorName} · {formatDuration(item.duration || 30)}
                      </Text>
                    </View>
                    <View style={[styles.voicePlayCircle, { backgroundColor: appTheme.accent }]}>
                      <Text style={{ color: '#000', fontWeight: '900' }}>{isPlaying ? '❚❚' : '▶'}</Text>
                    </View>
                  </TouchableOpacity>
                ) : null}

                {/* Voice Capsule with Global Mini-Player, Auto-Next & [→A] Transcript */}
                {isVoice && audioUri ? (
                  <View>
                    <View style={styles.voicePill}>
                      <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => {
                          if (isGlobalThis) {
                            toggleGlobalAudioPause();
                          } else {
                            playGlobalAudio(
                              {
                                id: item.id,
                                chatId,
                                chatName: displayName,
                                title: `ГС от ${authorName} (${formatDuration(item.duration || 2)})`,
                                audioUrl: audioUri,
                                isMusic: false,
                                durationSec: item.duration || 2,
                              },
                              buildChatAudioQueue()
                            );
                          }
                        }}
                      >
                        <View style={[styles.voicePlayCircle, { backgroundColor: appTheme.accent }]}>
                          <Text style={{ color: '#000', fontSize: 13, fontWeight: '900' }}>
                            {isPlaying ? '■' : '▶'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                      <View style={styles.waveBars}>
                        {getWaveformBars(item.id, 14).map((h, idx, arr) => {
                          const barRatio = idx / arr.length;
                          const filled = isPlaying && activeProg >= barRatio;
                          return (
                            <TouchableOpacity
                              key={idx}
                              activeOpacity={0.7}
                              style={{ paddingVertical: 4, paddingHorizontal: 1 }}
                              onPress={() => {
                                if (isGlobalThis) {
                                  seekGlobalAudio(barRatio);
                                } else {
                                  playGlobalAudio(
                                    {
                                      id: item.id,
                                      chatId,
                                      chatName: displayName,
                                      title: `ГС от ${authorName}`,
                                      audioUrl: audioUri,
                                      isMusic: false,
                                      durationSec: item.duration || 2,
                                    },
                                    buildChatAudioQueue()
                                  );
                                }
                              }}
                            >
                              <View
                                style={[
                                  styles.waveBar,
                                  {
                                    height: h,
                                    backgroundColor: filled
                                      ? appTheme.accent
                                      : isPlaying
                                      ? 'rgba(255,255,255,0.65)'
                                      : 'rgba(255,255,255,0.4)',
                                  },
                                ]}
                              />
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <Text style={styles.voiceDur}>
                        {item.viewOnce ? '1️⃣ ' : ''}
                        {formatDuration(item.duration || 2)}
                      </Text>
                      {item.viewOnce && !isMine && !item.destroyed && (
                        <TouchableOpacity
                          onPress={() => consumeViewOnceMedia(item)}
                          style={[styles.speedPill, { marginLeft: 4 }]}
                        >
                          <Text style={{ color: '#fb923c', fontSize: 10, fontWeight: '900' }}>Скрыть</Text>
                        </TouchableOpacity>
                      )}
                      {isPlaying && (
                        <TouchableOpacity style={styles.speedPill} onPress={cycleGlobalAudioSpeed}>
                          <Text style={{ color: appTheme.accent, fontSize: 10.5, fontWeight: '900' }}>
                            {activeSpd}x
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                ) : null}

            {/* File Card */}
            {isFile && item.fileUrl ? (
              <TouchableOpacity
                style={styles.fileCard}
                onPress={() => {
                  if (String(item.fileUrl).startsWith('http')) Linking.openURL(item.fileUrl).catch(() => {});
                  else showToast('Файл', `${item.fileName || 'Файл'} (${formatBytes(item.fileSize)})`, 'info');
                }}
              >
                <View style={[styles.fileIconCircle, { backgroundColor: appTheme.accentSoft }]}>
                  <Text style={{ fontSize: 18 }}>📄</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {item.fileName || 'Документ'}
                  </Text>
                  <Text style={styles.fileSize}>{formatBytes(item.fileSize) || 'Файл'}</Text>
                </View>
              </TouchableOpacity>
            ) : null}

            {/* Interactive Poll 2.0 (Quiz, Anonymous, Multi-choice) */}
            {isPoll ? (
              <View style={styles.pollBox}>
                <Text style={styles.pollQ}>
                  {item.pollQuiz ? '🎯 ' : '📊 '}
                  {item.pollQuestion}
                </Text>
                <Text style={{ color: appTheme.textSub, fontSize: 11, marginBottom: 4 }}>
                  {item.pollQuiz ? 'Викторина' : 'Опрос'} ·{' '}
                  {item.pollAnonymous === false ? 'Публичный' : 'Анонимный'}
                  {item.pollMultiple ? ' · Мультивыбор' : ''}
                </Text>
                {(() => {
                  const totalVotes = item.pollOptions.reduce(
                    (acc: number, o: any) => acc + Object.keys(o.votes || {}).length,
                    0
                  );
                  const meVotedAny = item.pollOptions.some(
                    (o: any) => !!(me && o.votes && o.votes[me.uid])
                  );
                  return item.pollOptions.map((opt: any, idx: number) => {
                    const cnt = Object.keys(opt.votes || {}).length;
                    const pct = totalVotes > 0 ? Math.round((cnt / totalVotes) * 100) : 0;
                    const voted = !!(me && opt.votes && opt.votes[me.uid]);
                    const isQuizRight = !!item.pollQuiz && meVotedAny && idx === (item.pollCorrectIdx ?? 0);
                    return (
                      <TouchableOpacity
                        key={idx}
                        style={[
                          styles.pollOpt,
                          voted && { borderColor: appTheme.accent, backgroundColor: appTheme.accentSoft },
                          isQuizRight && { borderColor: '#22c55e', backgroundColor: 'rgba(34,197,94,0.22)' },
                        ]}
                        onPress={() => togglePollVote(item, idx)}
                      >
                        <Text style={styles.pollOptText}>
                          {isQuizRight ? '🎉 ' : voted ? '✓ ' : ''}
                          {opt.text}
                        </Text>
                        <Text style={[styles.pollPct, { color: isQuizRight ? '#4ade80' : appTheme.accent }]}>
                          {pct}% ({cnt})
                        </Text>
                      </TouchableOpacity>
                    );
                  });
                })()}
              </View>
            ) : null}

            {/* Interactive Checklist Card */}
            {isChecklist ? (
              <View style={styles.pollBox}>
                {(() => {
                  const doneCnt = item.checklistItems.filter(
                    (ci: any) => ci.doneBy && Object.keys(ci.doneBy).length > 0
                  ).length;
                  return (
                    <>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.pollQ}>✅ {item.checklistTitle || 'Чек-лист'}</Text>
                        <Text style={{ color: appTheme.accent, fontWeight: '800', fontSize: 12 }}>
                          {doneCnt}/{item.checklistItems.length}
                        </Text>
                      </View>
                      {item.checklistItems.map((ci: any, idx: number) => {
                        const done = !!(ci.doneBy && Object.keys(ci.doneBy).length > 0);
                        return (
                          <TouchableOpacity
                            key={idx}
                            style={[
                              styles.pollOpt,
                              done && { borderColor: '#22c55e', backgroundColor: 'rgba(34,197,94,0.16)' },
                            ]}
                            onPress={() => toggleChecklistItem(item, idx)}
                          >
                            <Text
                              style={[
                                styles.pollOptText,
                                done && { textDecorationLine: 'line-through', opacity: 0.8 },
                              ]}
                            >
                              {done ? '☑️ ' : '⬜ '}
                              {ci.text}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </>
                  );
                })()}
              </View>
            ) : null}

            {/* Geolocation Card */}
            {isLocation ? (
              <TouchableOpacity
                activeOpacity={0.85}
                style={styles.locationCard}
                onPress={() =>
                  Linking.openURL(`https://maps.google.com/?q=${item.lat},${item.lng}`).catch(() => {})
                }
              >
                <View style={[styles.fileIconCircle, { backgroundColor: 'rgba(34,197,94,0.2)' }]}>
                  <Text style={{ fontSize: 19 }}>📍</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {item.locTitle || 'Геолокация'}
                  </Text>
                  <Text style={styles.fileSize}>
                    {Number(item.lat).toFixed(4)}, {Number(item.lng).toFixed(4)} · Открыть карту ↗
                  </Text>
                </View>
              </TouchableOpacity>
            ) : null}

            {/* Formatted Text or Jumbo Single Emoji */}
            {!item.captionAbove && !isPoll && !isChecklist && !isLocation && cleanTxt ? (
              isJumboEmoji ? (
                <Text style={{ fontSize: 44, lineHeight: 52, paddingVertical: 2 }}>{cleanTxt}</Text>
              ) : (
                <FormattedMessageText
                  text={cleanTxt}
                  color={appTheme.text}
                  accent={appTheme.accent}
                  fontSize={chatFontSize}
                  highlightQuery={searchOpen ? searchQuery : ''}
                  usersMap={usersMap}
                  customEmojiMap={customEmojiMap}
                  onCustomEmojiPress={(packId) => setPreviewCustomEmojiPackId(packId)}
                  onMentionPress={(uid) => navigation.navigate('UserProfile', { uid })}
                  onHashtagPress={(tag) => {
                    setSearchOpen(true);
                    setSearchQuery(tag);
                  }}
                  onCopyCode={(code) => {
                    showToast('Код скопирован 📋', code.slice(0, 36), 'success');
                  }}
                  onTimecodePress={(sec) => {
                    if (globalAudioTrack) {
                      const dur = Math.max(1, globalAudioTrack.durationSec || 30);
                      seekGlobalAudio(Math.min(0.98, sec / dur));
                      showToast('Таймкод ⏱️', `Перемотка на ${formatDuration(sec)}`, 'info');
                    } else {
                      showToast('Таймкод ⏱️', `Запустите ГС или трек для перемотки на ${formatDuration(sec)}`, 'info');
                    }
                  }}
                />
              )
            ) : null}

            {/* In-Chat Translation Box */}
            {translationsMap[item.id] ? (
              <View style={styles.translationBox}>
                <Text style={{ color: appTheme.accent, fontSize: 10.5, fontWeight: '900' }}>🌍 Перевод:</Text>
                <Text style={{ color: '#f8fafc', fontSize: 13.5, marginTop: 2 }}>{translationsMap[item.id]}</Text>
              </View>
            ) : translatingId === item.id ? (
              <Text style={{ color: appTheme.accent, fontSize: 11.5, marginTop: 4 }}>🌍 Переводим...</Text>
            ) : null}
              </>
            )}

            {/* Reactions Chips */}
            {reactionEntries.length > 0 && (
              <View style={styles.reactionsRow}>
                {reactionEntries.map(([emoji, usersObj]: any) => {
                  const count = Object.keys(usersObj || {}).length;
                  const mine = !!(me && usersObj && usersObj[me.uid]);
                  if (!count) return null;
                  const ceMatch = String(emoji).match(/^ce~([^~]+)~([^~]+)$/);
                  const ceUri = ceMatch ? customEmojiMap[`${ceMatch[1]}:${ceMatch[2]}`] : '';
                  return (
                    <TouchableOpacity
                      key={emoji}
                      style={[
                        styles.reactionChip,
                        mine && { backgroundColor: appTheme.accentSoft, borderColor: appTheme.accent },
                      ]}
                      onPress={() => toggleReaction(item, emoji)}
                      onLongPress={() => setReactionsDetailMsg(item)}
                    >
                      {ceMatch ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          {ceUri ? (
                            <Image source={{ uri: ceUri }} style={{ width: 17, height: 17, borderRadius: 4 }} />
                          ) : (
                            <Text style={styles.reactionTxt}>🎨</Text>
                          )}
                          <Text style={styles.reactionTxt}>{count}</Text>
                        </View>
                      ) : (
                        <Text style={styles.reactionTxt}>
                          {emoji} {count}
                        </Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <View style={styles.bubbleFooter}>
              {item.effect ? (
                <TouchableOpacity
                  onPress={() => setEffectBurst({ key: Date.now(), emoji: item.effect })}
                  style={{ marginRight: 5 }}
                >
                  <Text style={{ fontSize: 13 }}>{item.effect}</Text>
                </TouchableOpacity>
              ) : null}
              {item.authorSignature ? (
                <Text style={{ color: appTheme.accent, fontSize: 10.5, fontWeight: '700', marginRight: 6 }}>
                  ✍️ {item.authorSignature}
                </Text>
              ) : null}
              {isChannelPost && (
                <Text style={{ color: appTheme.textSub, fontSize: 10.5, marginRight: 6 }}>
                  👁️ {viewsCount}
                </Text>
              )}
              {item.silent && (
                <Ionicons name="notifications-off-outline" size={11} color="rgba(255,255,255,0.45)" style={{ marginRight: 3 }} />
              )}
              <Text style={[styles.msgTime, { color: isMine ? 'rgba(255,255,255,0.7)' : appTheme.textSub }]}>
                {item.edited ? 'изм. · ' : ''}
                {timeStr}
              </Text>
              {isMine &&
                (item._sendStatus === 'error' ? (
                  <TouchableOpacity
                    onPress={() =>
                      item._retryPayload &&
                      pushChatMessage(item._retryPayload, item._retryPreview || 'Сообщение', !!item.silent, item.id)
                    }
                    style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 5 }}
                  >
                    <Ionicons name="alert-circle" size={14} color="#f87171" />
                    <Text style={{ color: '#f87171', fontSize: 10.5, fontWeight: '800', marginLeft: 2 }}>
                      Повторить
                    </Text>
                  </TouchableOpacity>
                ) : item._sendStatus === 'sending' ? (
                  <Ionicons
                    name="time-outline"
                    size={13}
                    color="rgba(255,255,255,0.55)"
                    style={{ marginLeft: 3 }}
                  />
                ) : (
                  <Ionicons
                    name={isReadByPeer ? 'checkmark-done' : 'checkmark'}
                    size={14}
                    color={isReadByPeer ? appTheme.accent : 'rgba(255,255,255,0.55)'}
                    style={{ marginLeft: 3 }}
                  />
                ))}
            </View>

            {isChannelPost && (
              <TouchableOpacity
                style={[styles.commentsFooterBtn, { borderTopColor: 'rgba(255,255,255,0.1)' }]}
                onPress={() => setCommentsMsg(item)}
              >
                <Text style={{ color: appTheme.accent, fontSize: 12, fontWeight: '700' }}>
                  💬 Комментарии {commentsCount > 0 ? `(${commentsCount})` : ''}
                </Text>
                <Ionicons name="chevron-forward" size={14} color={appTheme.accent} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </SwipeableMessageRow>
    );
  };

  return (
    <LiquidBackground>
      <ChatWallpaperOverlay wallpaper={chatWallpaper} accent={appTheme.accent} />
      <KeyboardAvoidingView
        style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Floating Liquid Glass Header (or Multi-Select Toolbar) */}
        <View style={{ paddingHorizontal: 12, paddingTop: 6, paddingBottom: 4 }}>
          {selectionMode ? (
            <GlassCard radius={RADII.PILL} strong style={styles.headerPill}>
              <TouchableOpacity
                style={styles.circleBtn}
                onPress={() => {
                  setSelectionMode(false);
                  setSelectedIds([]);
                }}
              >
                <Ionicons name="close" size={20} color="#fff" />
              </TouchableOpacity>
              <Text style={[styles.chatTitle, { color: appTheme.text, flex: 1, marginLeft: 8 }]}>
                Выбрано: {selectedIds.length}
              </Text>
              <TouchableOpacity style={styles.circleBtn} onPress={handleBatchCopy}>
                <Ionicons name="copy-outline" size={18} color={appTheme.accent} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.circleBtn}
                onPress={() => {
                  const picked = messages.filter((m) => selectedIds.includes(m.id));
                  if (picked.length > 0) setForwardMsg(picked);
                }}
              >
                <Ionicons name="arrow-redo-outline" size={19} color={appTheme.accent} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.circleBtn} onPress={handleBatchDelete}>
                <Ionicons name="trash-outline" size={18} color="#f87171" />
              </TouchableOpacity>
            </GlassCard>
          ) : (
            <GlassCard radius={RADII.PILL} strong style={styles.headerPill}>
              <ScalePressable style={styles.circleBtn} onPress={() => navigation.goBack()}>
                <Text style={styles.backBtnText}>←</Text>
              </ScalePressable>

              <TouchableOpacity
                style={styles.headerProfileTouch}
                activeOpacity={0.75}
                onPress={() => {
                  if (partnerUid) navigation.navigate('UserProfile', { uid: partnerUid });
                  else if (isAiHub) setShowAiSettings(true);
                  else if (chat?.type === 'group' || chat?.type === 'channel') setShowGroupAdminModal(true);
                  else if (isSaved) setShowSharedMedia(true);
                }}
              >
                <FramedAvatar
                  uri={partner?.avatar}
                  name={displayName}
                  frameId={partner?.steamFrame || 'none'}
                  size={38}
                  online={!!partner?.online}
                />
                <View style={styles.headerMeta}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.chatTitle, { color: appTheme.text }]} numberOfLines={1}>
                      {displayName}
                    </Text>
                    {partnerUid && <SpecialBadges uid={partnerUid} user={partner} />}
                    {partner?.prefix ? (
                      <PrefixBadge
                        prefix={partner.prefix}
                        prefixStyle={partner.prefixStyle}
                        prefixSound={partner.prefixSound}
                      />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.chatSub,
                      {
                        color: !isOnlineConnected
                          ? '#fbbf24'
                          : partnerTypingMode
                          ? appTheme.accent
                          : partner?.online
                          ? '#4ade80'
                          : appTheme.textSub,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {!isOnlineConnected
                      ? '⏳ Ожидание сети...'
                      : aiGenerating
                      ? `🤖 ${aiSettings.activeProvider.toUpperCase()} генерирует...`
                      : partnerTypingMode === 'recording'
                      ? 'записывает голосовое...'
                      : partnerTypingMode === 'typing'
                      ? 'печатает...'
                      : isSaved
                      ? 'Облачное хранилище'
                      : isAiHub
                      ? `Нейросеть · ${aiSettings.activeProvider.toUpperCase()}`
                      : partner?.online
                      ? 'в сети'
                      : partner
                      ? formatLastSeen(partner.lastSeen)
                      : chat?.type === 'channel'
                      ? `канал · ${(chat?.members || []).length} подп.`
                      : chat?.type === 'group'
                      ? `${(chat?.members || []).length} участн.`
                      : 'нажмите для профиля'}
                  </Text>
                </View>
              </TouchableOpacity>

              {partnerUid ? (
                <ScalePressable
                  style={styles.circleBtn}
                  onPress={() =>
                    startCall({
                      uid: partnerUid,
                      nick: displayName,
                      avatar: partner?.avatar,
                      isVideo: false,
                      chatId,
                    })
                  }
                >
                  <Ionicons name="call-outline" size={18} color={appTheme.text} />
                </ScalePressable>
              ) : (chat?.type === 'group' || chat?.type === 'channel') ? (
                <ScalePressable
                  style={styles.circleBtn}
                  onPress={() => setShowVoiceRoom(true)}
                >
                  <Ionicons
                    name="mic-outline"
                    size={18}
                    color={activeVoiceCount > 0 ? '#4ade80' : appTheme.text}
                  />
                </ScalePressable>
              ) : isAiHub ? (
                <ScalePressable style={styles.circleBtn} onPress={() => setShowAiSettings(true)}>
                  <Ionicons name="options-outline" size={18} color={appTheme.accent} />
                </ScalePressable>
              ) : isSaved ? (
                <ScalePressable
                  style={styles.circleBtn}
                  onPress={() => {
                    setSearchOpen((v) => !v);
                    setSearchQuery('');
                    setSearchMatchIdx(0);
                  }}
                >
                  <Ionicons name={searchOpen ? 'close' : 'search'} size={18} color={appTheme.text} />
                </ScalePressable>
              ) : null}

              <ScalePressable style={styles.circleBtn} onPress={() => setShowChatMenu(true)}>
                <Ionicons name="ellipsis-vertical" size={17} color={appTheme.text} />
              </ScalePressable>
            </GlassCard>
          )}
        </View>

        {/* In-Chat Search Bar */}
        {searchOpen && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
            <GlassCard radius={18} strong style={styles.searchBarCard}>
              <Ionicons name="search" size={16} color={appTheme.textSub} />
              <TextInput
                style={[styles.searchBarInput, { color: appTheme.text }]}
                placeholder="Поиск по сообщениям..."
                placeholderTextColor={appTheme.textSub}
                value={searchQuery}
                onChangeText={(q) => {
                  setSearchQuery(q);
                  setSearchMatchIdx(0);
                }}
                autoFocus
              />
              {searchMatchIndices.length > 0 && (
                <Text style={{ color: appTheme.accent, fontSize: 12, fontWeight: '700' }}>
                  {searchMatchIdx + 1}/{searchMatchIndices.length}
                </Text>
              )}
              <TouchableOpacity onPress={() => jumpToSearchMatch(searchMatchIdx + 1)} style={{ padding: 4 }}>
                <Ionicons name="chevron-up" size={18} color={appTheme.text} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => jumpToSearchMatch(searchMatchIdx - 1)} style={{ padding: 4 }}>
                <Ionicons name="chevron-down" size={18} color={appTheme.text} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                  setSearchMatchIdx(0);
                }}
                style={{ padding: 4 }}
              >
                <Ionicons name="close" size={18} color={appTheme.textSub} />
              </TouchableOpacity>
            </GlassCard>
          </View>
        )}

        {/* Multi-Pinned Messages Bar (1/N) */}
        {pinnedList.length > 0 ? (
          <View style={{ paddingHorizontal: 14, paddingBottom: 4 }}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                const cur = pinnedList[activePinIdx % pinnedList.length];
                if (cur?.id) scrollToMessageId(cur.id);
                setActivePinIdx((prev) => (prev + 1) % pinnedList.length);
              }}
            >
              <GlassCard radius={18} style={styles.pinnedCard}>
                <Text style={[styles.pinnedLabel, { color: appTheme.accent }]}>
                  📌 Закреп {pinnedList.length > 1 ? `${(activePinIdx % pinnedList.length) + 1}/${pinnedList.length}` : ''}:
                </Text>
                <Text style={[styles.pinnedText, { color: appTheme.text }]} numberOfLines={1}>
                  {decodeMsgText(pinnedList[activePinIdx % pinnedList.length]?.text) || 'Медиа-сообщение'}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    const cur = pinnedList[activePinIdx % pinnedList.length];
                    const nextPins = pinnedList.filter((p: any) => p.id !== cur?.id);
                    update(ref(rtdb, `chats/${chatId}`), {
                      pinnedMsgs: nextPins,
                      pinnedMsg: nextPins[0] || null,
                    });
                  }}
                >
                  <Text style={{ color: appTheme.textSub, paddingHorizontal: 6 }}>✕</Text>
                </TouchableOpacity>
              </GlassCard>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Smart Saved Messages 2.0 Auto-Categorized Filter Bar */}
        {isSaved && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {[
                { key: 'all', label: '🔖 Все' },
                { key: 'media', label: '🖼️ Медиа' },
                { key: 'files', label: '📄 Файлы' },
                { key: 'links', label: '🔗 Ссылки' },
                { key: 'voice', label: '🎤 Голос' },
                { key: '#важное', label: '#важное' },
              ].map((tab) => {
                const act = savedTagFilter === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    onPress={() => setSavedTagFilter(tab.key)}
                    style={[
                      styles.mentionChip,
                      {
                        backgroundColor: act ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                        borderColor: act ? appTheme.accent : appTheme.border,
                      },
                    ]}
                  >
                    <Text style={{ color: act ? appTheme.accent : appTheme.textSub, fontSize: 12, fontWeight: '800' }}>
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Group Topics Forum Strip */}
        {chat?.topicsEnabled && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <TouchableOpacity
                onPress={() => setActiveTopicId('all')}
                style={[
                  styles.mentionChip,
                  {
                    backgroundColor: activeTopicId === 'all' ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                    borderColor: activeTopicId === 'all' ? appTheme.accent : appTheme.border,
                  },
                ]}
              >
                <Text style={{ color: activeTopicId === 'all' ? appTheme.accent : appTheme.textSub, fontSize: 12, fontWeight: '800' }}>
                  # Все темы
                </Text>
              </TouchableOpacity>
              {Object.entries(chat.topics || {}).map(([tid, tObj]: any) => {
                const act = activeTopicId === tid;
                return (
                  <TouchableOpacity
                    key={tid}
                    onPress={() => setActiveTopicId(tid)}
                    style={[
                      styles.mentionChip,
                      {
                        backgroundColor: act ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                        borderColor: act ? appTheme.accent : appTheme.border,
                      },
                    ]}
                  >
                    <Text style={{ color: act ? appTheme.accent : appTheme.textSub, fontSize: 12, fontWeight: '800' }}>
                      {tObj?.icon || '💬'} {tObj?.title || 'Тема'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                onPress={() => setShowGroupAdminModal(true)}
                style={[styles.mentionChip, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: appTheme.border }]}
              >
                <Text style={{ color: appTheme.accent, fontSize: 12, fontWeight: '800' }}>⚙️ Темы</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        )}

        {/* Active Live Voice Room Banner */}
        {(chat?.type === 'group' || chat?.type === 'channel') && activeVoiceCount > 0 && (
          <View style={{ paddingHorizontal: 14, paddingBottom: 4 }}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setShowVoiceRoom(true)}
              style={styles.activeVoiceBar}
            >
              <Text style={{ color: '#4ade80', fontWeight: '900', fontSize: 12.5, flex: 1 }}>
                🎙️ Идёт голосовой чат · Участников: {activeVoiceCount}
              </Text>
              <View style={styles.activeVoiceJoinBtn}>
                <Text style={{ color: '#000', fontWeight: '900', fontSize: 11.5 }}>Вступить</Text>
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* Messages Feed (Inverted: newest at bottom, loads all messages) */}
        <FlatList
          ref={flatListRef}
          data={invertedFeed}
          inverted
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          initialNumToRender={18}
          maxToRenderPerBatch={14}
          updateCellsBatchingPeriod={35}
          windowSize={9}
          removeClippedSubviews={Platform.OS === 'android'}
          contentContainerStyle={styles.feedContent}
          onEndReachedThreshold={0.35}
          onEndReached={() => {
            if (hasMoreOlder) setMsgLimit((prev) => prev + 100);
          }}
          ListFooterComponent={
            hasMoreOlder ? (
              <TouchableOpacity
                onPress={() => setMsgLimit((prev) => prev + 100)}
                style={{ alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 14, marginVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.07)' }}
              >
                <Text style={{ color: appTheme.accent, fontSize: 12, fontWeight: '700' }}>
                  ↑ Загрузить более ранние сообщения
                </Text>
              </TouchableOpacity>
            ) : null
          }
          onScroll={(e) => setShowScrollBottom(e.nativeEvent.contentOffset.y > 140)}
          scrollEventThrottle={32}
          onScrollToIndexFailed={(info) => {
            try {
              flatListRef.current?.scrollToOffset({
                offset: Math.max(0, (info.averageItemLength || 80) * info.index),
                animated: false,
              });
            } catch (_) {}
            setTimeout(() => {
              const safeIdx = Math.max(0, Math.min(info.index, invertedFeed.length - 1));
              try {
                flatListRef.current?.scrollToIndex({ index: safeIdx, animated: true, viewPosition: 0.5 });
              } catch (_) {}
            }, 160);
          }}
        />

        {/* Floating @ Unread Mention / Reply Jump FAB */}
        {pendingMentionTargets.length > 0 && (
          <TouchableOpacity
            activeOpacity={0.85}
            style={[
              styles.scrollBottomFab,
              {
                bottom: showScrollBottom ? 132 : 80,
                backgroundColor: appTheme.accent,
                borderColor: appTheme.specular,
              },
            ]}
            onPress={jumpToNextUnreadMention}
          >
            <Text style={{ color: '#000', fontSize: 18, fontWeight: '900' }}>@</Text>
            {pendingMentionTargets.length > 1 && (
              <View
                style={{
                  position: 'absolute',
                  top: -5,
                  right: -5,
                  minWidth: 18,
                  height: 18,
                  borderRadius: 9,
                  backgroundColor: '#ef4444',
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 4,
                }}
              >
                <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>
                  {pendingMentionTargets.length}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        )}

        {/* Floating Scroll to Bottom Button */}
        {showScrollBottom && (
          <TouchableOpacity
            activeOpacity={0.85}
            style={[styles.scrollBottomFab, { backgroundColor: appTheme.glassStrong, borderColor: appTheme.specular }]}
            onPress={() => flatListRef.current?.scrollToOffset({ offset: 0, animated: true })}
          >
            <Ionicons name="chevron-down" size={22} color={appTheme.accent} />
          </TouchableOpacity>
        )}

        {/* Reply / Edit Banner */}
        {(replyTo || editingMsg) && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
            <GlassCard radius={20} strong style={styles.replyBanner}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.replyBannerTitle, { color: appTheme.accent }]}>
                  {editingMsg ? '✏️ Редактирование' : `Ответ для ${replyTo?.author}`}
                </Text>
                <Text style={[styles.replyBannerSub, { color: appTheme.textSub }]} numberOfLines={1}>
                  {editingMsg ? editingMsg.text : replyTo?.text}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setReplyTo(null);
                  setEditingMsg(null);
                  if (editingMsg) setText('');
                }}
              >
                <Text style={{ color: appTheme.textSub, fontSize: 18, paddingHorizontal: 8 }}>✕</Text>
              </TouchableOpacity>
            </GlassCard>
          </View>
        )}

        {/* Full Emoji, Custom Emoji, Sticker & GIF Drawer */}
        {showEmojiDrawer && (
          <EmojiStickerDrawer
            onSelectEmoji={(em) => setText((prev) => prev + em)}
            onSelectCustomEmoji={(tok) => setText((prev) => prev + tok)}
            onBackspace={() =>
              setText((prev) => {
                const chars = Array.from(prev);
                chars.pop();
                return chars.join('');
              })
            }
            onSelectSticker={handleSendSticker}
            onSelectGif={handleSendGif}
          />
        )}

        {/* Markdown Text Formatting Bar */}
        {showFormatBar && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
            <GlassCard radius={18} strong style={{ paddingVertical: 6, paddingHorizontal: 10 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {[
                  { label: 'B Жирный', fn: () => applyMarkdownFormat('**') },
                  { label: 'I Курсив', fn: () => applyMarkdownFormat('*') },
                  { label: 'S Зачёрк.', fn: () => applyMarkdownFormat('~~') },
                  { label: '||Спойлер||', fn: () => applyMarkdownFormat('||') },
                  { label: '`Код`', fn: () => applyMarkdownFormat('`') },
                  { label: '❝ Цитата', fn: () => applyMarkdownFormat('> ', '') },
                ].map((b) => (
                  <TouchableOpacity
                    key={b.label}
                    style={[styles.mentionChip, { backgroundColor: appTheme.accentSoft, borderColor: appTheme.accent }]}
                    onPress={b.fn}
                  >
                    <Text style={{ color: appTheme.text, fontSize: 12, fontWeight: '800' }}>{b.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </GlassCard>
          </View>
        )}

        {/* Voice Draft Preview Bar */}
        {voiceDraft && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
            <GlassCard radius={20} strong style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, gap: 10 }}>
              <TouchableOpacity
                onPress={() => {
                  if (playingMsgId === '__draft__') {
                    stopVoiceMessage();
                    setPlayingMsgId(null);
                  } else {
                    setPlayingMsgId('__draft__');
                    playVoiceMessage(voiceDraft.dataUrl, 1, 0);
                  }
                }}
                style={[styles.voicePlayCircle, { backgroundColor: appTheme.accent }]}
              >
                <Text style={{ color: '#000', fontWeight: '900' }}>
                  {playingMsgId === '__draft__' ? '■' : '▶'}
                </Text>
              </TouchableOpacity>
              <Text style={{ color: appTheme.text, flex: 1, fontWeight: '700', fontSize: 13 }}>
                {viewOnceNext ? '1️⃣ ' : '🎤 '}Черновик ГС ({formatDuration(voiceDraft.duration)})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic(8);
                  setViewOnceNext((v) => !v);
                }}
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 999,
                  backgroundColor: viewOnceNext ? appTheme.accent : 'rgba(255,255,255,0.1)',
                }}
              >
                <Text style={{ color: viewOnceNext ? '#000' : appTheme.textSub, fontSize: 11.5, fontWeight: '900' }}>
                  1×
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  stopVoiceMessage();
                  setPlayingMsgId(null);
                  setVoiceDraft(null);
                }}
              >
                <Ionicons name="trash-outline" size={20} color="#ef4444" />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sendCircle, { backgroundColor: appTheme.accent }]}
                onPress={sendVoiceDraft}
              >
                <Text style={{ color: '#000', fontWeight: '900', fontSize: 15 }}>➤</Text>
              </TouchableOpacity>
            </GlassCard>
          </View>
        )}

        {/* @Mention, :shortcode: & /template Autocomplete Bars */}
        {(mentionSuggestions.length > 0 || shortcodeSuggestions.length > 0 || templateSuggestions.length > 0) && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}>
            <GlassCard radius={18} strong style={{ paddingVertical: 6, paddingHorizontal: 8 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {mentionSuggestions.map((u) => (
                  <TouchableOpacity
                    key={u.uid}
                    style={[styles.mentionChip, { backgroundColor: appTheme.accentSoft, borderColor: appTheme.accent }]}
                    onPress={() => {
                      const next = text.replace(/@([a-zA-Zа-яА-ЯёЁ0-9_]*)$/, `@${u.nick} `);
                      handleTextChange(next);
                    }}
                  >
                    <Text style={{ color: appTheme.text, fontWeight: '700', fontSize: 12.5 }}>@{u.nick}</Text>
                  </TouchableOpacity>
                ))}
                {shortcodeSuggestions.map((sc) => (
                  <TouchableOpacity
                    key={sc.code}
                    style={[styles.mentionChip, { backgroundColor: appTheme.accentSoft, borderColor: appTheme.accent }]}
                    onPress={() => {
                      const next = text.replace(/:([a-z0-9_]{1,12})$/i, `${sc.emoji} `);
                      handleTextChange(next);
                    }}
                  >
                    <Text style={{ color: appTheme.text, fontWeight: '800', fontSize: 13 }}>
                      {sc.emoji} :{sc.code}:
                    </Text>
                  </TouchableOpacity>
                ))}
                {templateSuggestions.map((tp) => (
                  <TouchableOpacity
                    key={tp.id}
                    style={[styles.mentionChip, { backgroundColor: appTheme.accentSoft, borderColor: appTheme.accent }]}
                    onPress={() => handleTextChange(tp.text)}
                  >
                    <Text style={{ color: appTheme.text, fontWeight: '800', fontSize: 12.5 }}>
                      ⚡ /{tp.cmd} → {tp.text.slice(0, 22)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </GlassCard>
          </View>
        )}

        {/* Subtle Paid Channel Post Badge (only if paid post is active) */}
        {chat?.type === 'channel' && channelPaidCost > 0 && (
          <View style={{ paddingHorizontal: 14, paddingBottom: 2 }}>
            <TouchableOpacity
              onPress={() => setShowSendOptions(true)}
              style={[
                styles.mentionChip,
                {
                  alignSelf: 'flex-start',
                  paddingVertical: 4,
                  backgroundColor: 'rgba(245,158,11,0.2)',
                  borderColor: '#f59e0b',
                },
              ]}
            >
              <Text style={{ color: '#fbbf24', fontSize: 11, fontWeight: '800' }}>
                🥟 Платный пост: {channelPaidCost} 🥟 (нажмите для изменения)
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Floating Liquid Glass Pill Composer */}
        <View style={styles.composerWrap}>
          {isRecording ? (
            <GlassCard radius={RADII.PILL} strong style={styles.recPill}>
              <TouchableOpacity style={styles.recCancelBtn} onPress={cancelVoiceRec}>
                <Text style={{ color: '#ef4444', fontWeight: '800', fontSize: 16 }}>✕</Text>
              </TouchableOpacity>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, justifyContent: 'center' }}>
                <View style={styles.recDot} />
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                  {voiceLocked ? '🔒 ' : ''}Запись {formatDuration(recSec)}
                </Text>
              </View>
              {!voiceLocked && (
                <TouchableOpacity
                  style={[styles.composerIconBtn, { backgroundColor: 'rgba(255,255,255,0.1)' }]}
                  onPress={() => {
                    triggerHaptic(12);
                    setVoiceLocked(true);
                  }}
                >
                  <Text style={{ fontSize: 15 }}>🔒</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[styles.composerIconBtn, { backgroundColor: 'rgba(255,255,255,0.1)', marginHorizontal: 4 }]}
                onPress={stopVoiceToDraft}
              >
                <Text style={{ color: '#fff', fontSize: 13, fontWeight: '900' }}>⏸</Text>
              </TouchableOpacity>
              <ScalePressable style={[styles.sendCircle, { backgroundColor: '#ef4444' }]} onPress={finishVoiceRec}>
                <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800' }}>➤</Text>
              </ScalePressable>
            </GlassCard>
          ) : (
            <GlassCard radius={RADII.PILL} strong style={styles.composerPill}>
              <ScalePressable style={styles.composerIconBtn} onPress={() => setShowAttachSheet(true)}>
                <Ionicons name="attach" size={23} color={appTheme.textSub} />
              </ScalePressable>

              <TextInput
                style={[styles.input, { color: appTheme.text }]}
                placeholder={
                  slowCooldownLeft > 0
                    ? `🐢 Слоумод (${slowCooldownLeft}с)...`
                    : 'Сообщение...'
                }
                placeholderTextColor={appTheme.textSub}
                multiline
                value={text}
                onChangeText={handleTextChange}
              />

              {scheduledMsgs.length > 0 && (
                <ScalePressable
                  style={styles.composerIconBtn}
                  onPress={() => setShowScheduledList(true)}
                >
                  <Ionicons name="time-outline" size={20} color={appTheme.accent} />
                </ScalePressable>
              )}

              <ScalePressable
                style={styles.composerIconBtn}
                onPress={() => setShowEmojiDrawer((prev) => !prev)}
              >
                <Ionicons
                  name={showEmojiDrawer ? 'keypad-outline' : 'happy-outline'}
                  size={22}
                  color={showEmojiDrawer ? appTheme.accent : appTheme.textSub}
                />
              </ScalePressable>

              {text.trim() ? (
                <TouchableOpacity
                  activeOpacity={0.8}
                  style={[styles.sendCircle, { backgroundColor: appTheme.accent }]}
                  onPress={() => sendTextOrSaveEdit(false)}
                  onLongPress={() => {
                    triggerHaptic(15);
                    setShowSendOptions(true);
                  }}
                >
                  <Text style={{ color: '#000', fontSize: 16, fontWeight: '900' }}>➤</Text>
                </TouchableOpacity>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => {
                      triggerHaptic(8);
                      setViewOnceNext((v) => {
                        const next = !v;
                        if (next) showToast('Одноразовый режим 1×', 'Следующее ГС или кружок исчезнет после просмотра', 'info');
                        return next;
                      });
                    }}
                    style={[
                      styles.composerIconBtn,
                      {
                        width: 28,
                        height: 28,
                        borderRadius: 14,
                        backgroundColor: viewOnceNext ? appTheme.accent : 'rgba(255,255,255,0.06)',
                      },
                    ]}
                  >
                    <Text style={{ color: viewOnceNext ? '#000' : appTheme.textSub, fontSize: 11, fontWeight: '900' }}>
                      1×
                    </Text>
                  </TouchableOpacity>
                  <ScalePressable
                    style={styles.composerIconBtn}
                    onPress={() => {
                      triggerHaptic(10);
                      setShowVideoNoteModal(true);
                    }}
                  >
                    <Ionicons name="videocam-outline" size={22} color={appTheme.textSub} />
                  </ScalePressable>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    style={[styles.sendCircle, { backgroundColor: appTheme.accentSoft }]}
                    onPress={startVoiceRec}
                    onLongPress={() => {
                      triggerHaptic(14);
                      setShowVideoNoteModal(true);
                    }}
                  >
                    <Ionicons name="mic-outline" size={21} color={appTheme.accent} />
                  </TouchableOpacity>
                </View>
              )}
            </GlassCard>
          )}
        </View>

        {/* Telegram-Style In-App Attachment Sheet */}
        <TelegramAttachSheet
          visible={showAttachSheet}
          mode="chat"
          onClose={() => setShowAttachSheet(false)}
          onOpenVideoNote={() => {
            setShowAttachSheet(false);
            setTimeout(() => setShowVideoNoteModal(true), 180);
          }}
          onSendPhotos={handleSendPhotos}
          onSendFile={handleSendFile}
          onSendMusic={handleSendMusic}
          onSendPoll={handleCreatePoll}
          onSendChecklist={handleCreateChecklist}
          onSendLocation={handleSendLocation}
          onSendPirozhki={handleSendPirozhki}
          onSendContact={handleSendContact}
          canGiftPirozhki={!!partnerUid}
          isChannelPost={chat?.type === 'channel'}
        />

        {/* Message Action & Reactions Popup */}
        <Modal visible={!!actionMsg} transparent animationType="fade" onRequestClose={() => setActionMsg(null)}>
          <TouchableOpacity style={styles.tgCtxBackdropCenter} activeOpacity={1} onPress={() => setActionMsg(null)}>
            <View onStartShouldSetResponder={() => true} style={{ alignItems: 'center', maxWidth: '100%' }}>
              <GlassCard radius={20} strong style={styles.tgReactPill}>
                <View style={styles.tgReactRow}>
                  {QUICK_REACTIONS.map((em) => (
                    <TouchableOpacity
                      key={em}
                      style={styles.tgReactBtn}
                      onPress={() => {
                        const m = actionMsg;
                        setActionMsg(null);
                        if (m) toggleReaction(m, em);
                      }}
                    >
                      <Text style={{ fontSize: 21 }}>{em}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {recentCustomEmojis.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ maxHeight: 34, marginTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)', paddingTop: 4 }}
                    contentContainerStyle={{ gap: 6, paddingHorizontal: 2, alignItems: 'center' }}
                  >
                    {recentCustomEmojis.slice(0, 12).map((tok) => {
                      const m = tok.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
                      if (!m) return null;
                      const uri = customEmojiMap[`${m[1]}:${m[2]}`];
                      if (!uri) return null;
                      return (
                        <TouchableOpacity
                          key={tok}
                          style={styles.tgReactBtn}
                          onPress={() => {
                            const targetMsg = actionMsg;
                            setActionMsg(null);
                            if (targetMsg) toggleReaction(targetMsg, `ce~${m[1]}~${m[2]}`);
                          }}
                        >
                          <Image source={{ uri }} style={{ width: 22, height: 22, borderRadius: 5 }} />
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </GlassCard>

              <GlassCard radius={18} strong style={styles.tgCtxCard}>
                <ScrollView style={{ maxHeight: 330 }} showsVerticalScrollIndicator={false}>
                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={() => {
                      const m = actionMsg;
                      setActionMsg(null);
                      if (m) {
                        setReplyTo({
                          id: m.id,
                          author: m.author || 'Пользователь',
                          text: decodeMsgText(m.text) || 'Медиа',
                        });
                      }
                    }}
                  >
                    <Ionicons name="arrow-undo-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Ответить</Text>
                  </TouchableOpacity>

                  {!!decodeMsgText(actionMsg?.text) && (
                    <>
                      <TouchableOpacity
                        style={styles.tgCtxRow}
                        onPress={() => {
                          const m = actionMsg;
                          setActionMsg(null);
                          if (m) {
                            setQuoteModalMsg(m);
                            setQuoteSelectionText(decodeMsgText(m.text));
                          }
                        }}
                      >
                        <Ionicons name="cut-outline" size={17} color={appTheme.text} />
                        <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Цитировать часть</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.tgCtxRow}
                        onPress={() => {
                          const m = actionMsg;
                          setActionMsg(null);
                          if (m) translateMessageText(m);
                        }}
                      >
                        <Ionicons name="language-outline" size={17} color={appTheme.text} />
                        <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Перевести (RU ↔ EN)</Text>
                      </TouchableOpacity>
                    </>
                  )}

                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={() => {
                      const m = actionMsg;
                      setActionMsg(null);
                      setForwardMsg(m);
                    }}
                  >
                    <Ionicons name="arrow-redo-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Переслать</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={() => {
                      const m = actionMsg;
                      setActionMsg(null);
                      if (m) {
                        setSelectionMode(true);
                        setSelectedIds([m.id]);
                      }
                    }}
                  >
                    <Ionicons name="checkmark-circle-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Выбрать несколько</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={() => {
                      const m = actionMsg;
                      setActionMsg(null);
                      if (m) setReactionsDetailMsg(m);
                    }}
                  >
                    <Ionicons name="eye-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Прочтения и реакции</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={async () => {
                      const m = actionMsg;
                      setActionMsg(null);
                      const txt = decodeMsgText(m?.text);
                      if (txt) {
                        Share.share({ message: txt }).catch(() => {});
                      } else {
                        showToast('Сообщение', 'Нет текста для отправки', 'info');
                      }
                    }}
                  >
                    <Ionicons name="copy-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Поделиться / Копировать</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={async () => {
                      const m = actionMsg;
                      setActionMsg(null);
                      if (m) {
                        const entry = { id: m.id, text: decodeMsgText(m.text) || 'Медиа', author: m.author || '' };
                        const nextPins = [entry, ...pinnedList.filter((p: any) => p.id !== m.id)].slice(0, 5);
                        await update(ref(rtdb, `chats/${chatId}`), {
                          pinnedMsgs: nextPins,
                          pinnedMsg: nextPins[0],
                        });
                        showToast('Закреплено 📌', `Закреплено сообщений: ${nextPins.length}`, 'success');
                      }
                    }}
                  >
                    <Ionicons name="pin-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Закрепить</Text>
                  </TouchableOpacity>

                  {actionMsg?.uid === me?.uid && actionMsg?.type === 'text' && (
                    <TouchableOpacity
                      style={styles.tgCtxRow}
                      onPress={() => {
                        const m = actionMsg;
                        setActionMsg(null);
                        setEditingMsg({ id: m.id, text: decodeMsgText(m.text) });
                        setText(decodeMsgText(m.text));
                      }}
                    >
                      <Ionicons name="create-outline" size={17} color={appTheme.text} />
                      <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Редактировать</Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.tgCtxRow,
                      !(actionMsg?.uid === me?.uid || chat?.type === 'dm' || chat?.owner === me?.uid) && { borderBottomWidth: 0 },
                    ]}
                    onPress={() => {
                      const m = actionMsg;
                      setActionMsg(null);
                      if (m && me?.uid) {
                        update(ref(rtdb, `messages/${chatId}/${m.id}/hiddenFor`), {
                          [me.uid]: true,
                        });
                        showToast('Скрыто 🙈', 'Удалено только у вас', 'info');
                      }
                    }}
                  >
                    <Ionicons name="eye-off-outline" size={17} color="#fb923c" />
                    <Text style={[styles.tgCtxText, { color: '#fb923c' }]}>Удалить только у меня</Text>
                  </TouchableOpacity>

                  {(actionMsg?.uid === me?.uid || chat?.type === 'dm' || chat?.owner === me?.uid) && (
                    <TouchableOpacity
                      style={[styles.tgCtxRow, { borderBottomWidth: 0 }]}
                      onPress={() => {
                        const m = actionMsg;
                        setActionMsg(null);
                        if (m) {
                          remove(ref(rtdb, `messages/${chatId}/${m.id}`));
                          showToast('Удалено 🗑️', 'Удалено у всех собеседников', 'info');
                        }
                      }}
                    >
                      <Ionicons name="trash-outline" size={17} color="#ef4444" />
                      <Text style={[styles.tgCtxText, { color: '#ef4444' }]}>
                        {chat?.type === 'dm' ? 'Удалить у обоих' : 'Удалить у всех'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {/* Telegram-style Compact Reactor & Viewer Footer */}
                  {actionMsg && (() => {
                    const reactorRows: Array<{ uid: string; em: string }> = [];
                    Object.entries(actionMsg.reactions || {}).forEach(([em, uMap]: any) => {
                      Object.keys(uMap || {}).forEach((u) => reactorRows.push({ uid: u, em }));
                    });
                    const viewerList = getMessageViewerEntries(actionMsg);
                    const totalViews = viewerList.length;
                    const singleReactor = reactorRows.length === 1 ? reactorRows[0] : null;
                    const singleUser = singleReactor
                      ? usersMap[singleReactor.uid] || (singleReactor.uid === me?.uid ? me : undefined)
                      : undefined;
                    const ceM = singleReactor ? String(singleReactor.em).match(/^ce~([^~]+)~([^~]+)$/) : null;
                    const ceUri = ceM ? customEmojiMap[`${ceM[1]}:${ceM[2]}`] : '';
                    const avatarUids = (reactorRows.length > 0 ? reactorRows.map((r) => r.uid) : viewerList.map((v) => v.uid))
                      .filter((v, i, arr) => arr.indexOf(v) === i)
                      .slice(0, 3);

                    return (
                      <TouchableOpacity
                        style={[
                          styles.tgCtxRow,
                          {
                            borderTopWidth: 1,
                            borderTopColor: 'rgba(255,255,255,0.09)',
                            borderBottomWidth: 0,
                            marginTop: 4,
                            paddingTop: 11,
                            justifyContent: 'space-between',
                          },
                        ]}
                        onPress={() => {
                          const m = actionMsg;
                          setActionMsg(null);
                          if (m) setReactionsDetailMsg(m);
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                          {singleReactor ? (
                            ceUri ? (
                              <Image source={{ uri: ceUri }} style={{ width: 18, height: 18, borderRadius: 4 }} />
                            ) : (
                              <Text style={{ fontSize: 16 }}>{ceM ? '🎨' : singleReactor.em}</Text>
                            )
                          ) : (
                            <Ionicons name="eye-outline" size={16} color={appTheme.textSub} />
                          )}
                          <Text style={{ color: appTheme.text, fontSize: 13, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                            {singleReactor
                              ? singleUser?.nick || singleReactor.uid.slice(0, 10)
                              : reactorRows.length > 0
                              ? `${reactorRows.length} реакц. · ${totalViews} просм.`
                              : `Просмотры: ${totalViews}`}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          {avatarUids.map((uidKey, idx) => {
                            const u = usersMap[uidKey] || (uidKey === me?.uid ? me : undefined);
                            const ava = u?.avatar;
                            return ava ? (
                              <Image
                                key={uidKey}
                                source={{ uri: ava }}
                                style={{
                                  width: 24,
                                  height: 24,
                                  borderRadius: 12,
                                  borderWidth: 1.5,
                                  borderColor: '#0f172a',
                                  marginLeft: idx === 0 ? 0 : -8,
                                }}
                              />
                            ) : (
                              <View
                                key={uidKey}
                                style={{
                                  width: 24,
                                  height: 24,
                                  borderRadius: 12,
                                  backgroundColor: appTheme.accentSoft,
                                  borderWidth: 1.5,
                                  borderColor: '#0f172a',
                                  marginLeft: idx === 0 ? 0 : -8,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>
                                  {(u?.nick || '?').charAt(0).toUpperCase()}
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                      </TouchableOpacity>
                    );
                  })()}
                </ScrollView>
              </GlassCard>
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Forward Chat Picker (Smart Forward) */}
        <Modal visible={!!forwardMsg} transparent animationType="fade" onRequestClose={() => setForwardMsg(null)}>
          <View style={styles.modalBackdrop}>
            <GlassCard radius={28} strong style={styles.sheetCard}>
              <Text style={[styles.sheetTitle, { color: appTheme.text }]}>Умная пересылка</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                <TouchableOpacity
                  onPress={() => setHideFwdAuthor((v) => !v)}
                  style={[
                    styles.mentionChip,
                    {
                      flex: 1,
                      alignItems: 'center',
                      backgroundColor: hideFwdAuthor ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                      borderColor: hideFwdAuthor ? appTheme.accent : appTheme.border,
                    },
                  ]}
                >
                  <Text style={{ color: hideFwdAuthor ? appTheme.accent : appTheme.textSub, fontSize: 12, fontWeight: '800' }}>
                    {hideFwdAuthor ? '✓ Скрыть автора' : '🙈 Скрыть автора'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setStripFwdCaption((v) => !v)}
                  style={[
                    styles.mentionChip,
                    {
                      flex: 1,
                      alignItems: 'center',
                      backgroundColor: stripFwdCaption ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                      borderColor: stripFwdCaption ? appTheme.accent : appTheme.border,
                    },
                  ]}
                >
                  <Text style={{ color: stripFwdCaption ? appTheme.accent : appTheme.textSub, fontSize: 12, fontWeight: '800' }}>
                    {stripFwdCaption ? '✓ Без подписи' : '📝 Без подписи'}
                  </Text>
                </TouchableOpacity>
              </View>
              <ScrollView style={{ maxHeight: 260 }}>
                {chats.map((c) => {
                  const otherId = c.type === 'dm' && me ? c.members.find((x) => x !== me.uid) : undefined;
                  const title =
                    c.type === 'saved'
                      ? 'Избранное'
                      : otherId
                      ? usersMap[otherId]?.nick || c.name || 'Диалог'
                      : c.name || 'Чат';
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={styles.sheetRow}
                      onPress={() => handleForwardToChat(c.id)}
                    >
                      <Text style={styles.sheetRowText}>💬 {title}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TouchableOpacity style={styles.cancelModalBtn} onPress={() => setForwardMsg(null)}>
                <Text style={{ color: '#94a3b8', fontWeight: '700' }}>Отмена</Text>
              </TouchableOpacity>
            </GlassCard>
          </View>
        </Modal>

        {/* Fullscreen Lightbox Image Viewer (with Self-Destruct Countdown) */}
        <Modal
          visible={!!lightboxUri}
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (lightboxMsg?.selfDestructSec) {
              update(ref(rtdb, `messages/${chatId}/${lightboxMsg.id}`), {
                destroyed: true,
                photoUrl: null,
                imageUrl: null,
              }).catch(() => {});
            }
            setLightboxMsg(null);
            setLightboxUri(null);
          }}
        >
          <View style={styles.lightboxBackdrop}>
            <TouchableOpacity
              style={styles.lightboxClose}
              onPress={() => {
                if (lightboxMsg?.selfDestructSec || (lightboxMsg?.viewOnce && lightboxMsg?.uid !== me?.uid)) {
                  update(ref(rtdb, `messages/${chatId}/${lightboxMsg.id}`), {
                    destroyed: true,
                    photoUrl: null,
                    imageUrl: null,
                  }).catch(() => {});
                }
                setLightboxMsg(null);
                setLightboxUri(null);
              }}
            >
              <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>✕</Text>
            </TouchableOpacity>
            {lightboxMsg?.selfDestructSec ? (
              <View style={styles.destructBadge}>
                <Text style={{ color: '#fb923c', fontWeight: '900', fontSize: 15 }}>
                  🔥 Исчезнет через {destructLeft}с
                </Text>
              </View>
            ) : lightboxMsg?.viewOnce ? (
              <View style={styles.destructBadge}>
                <Text style={{ color: appTheme.accent, fontWeight: '900', fontSize: 14 }}>
                  1️⃣ Одноразовое фото · исчезнет после закрытия
                </Text>
              </View>
            ) : (
              <View style={{ position: 'absolute', top: 44, left: 20, zIndex: 10, flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  style={[styles.lightboxClose, { position: 'relative', top: 0, right: 0, width: 'auto', paddingHorizontal: 14 }]}
                  onPress={() => setLightboxZoom((z) => (z === 1 ? 2 : z === 2 ? 3 : 1))}
                >
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>🔍 {lightboxZoom}x</Text>
                </TouchableOpacity>
                {lightboxUri && (
                  <TouchableOpacity
                    style={[styles.lightboxClose, { position: 'relative', top: 0, right: 0, width: 'auto', paddingHorizontal: 14 }]}
                    onPress={() =>
                      Share.share({ url: lightboxUri, message: lightboxUri }).catch(() => {})
                    }
                  >
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>💾 Скачать</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
            {lightboxUri && (
              <ScrollView
                contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}
                maximumZoomScale={4}
                minimumZoomScale={1}
                style={{ width: '100%' }}
              >
                <Image
                  source={{ uri: lightboxUri }}
                  style={[styles.lightboxImg, { transform: [{ scale: lightboxZoom }] }]}
                  resizeMode="contain"
                />
              </ScrollView>
            )}
          </View>
        </Modal>

        {/* Long-Press Send Options (Message Effects, Silent, Scheduled, Formatting, Channel Options) */}
        <Modal visible={showSendOptions} transparent animationType="fade" onRequestClose={() => setShowSendOptions(false)}>
          <TouchableOpacity style={styles.tgCtxBackdropBottomRight} activeOpacity={1} onPress={() => setShowSendOptions(false)}>
            <View onStartShouldSetResponder={() => true} style={{ alignItems: 'flex-end' }}>
              <GlassCard radius={20} strong style={[styles.tgReactPill, { marginBottom: 6, paddingHorizontal: 8, paddingVertical: 5 }]}>
                <View style={styles.tgReactRow}>
                  {['🔥', '🎉', '❤️', '⚡', '💎'].map((ef) => (
                    <TouchableOpacity
                      key={ef}
                      style={styles.tgReactBtn}
                      onPress={() => {
                        setShowSendOptions(false);
                        sendTextOrSaveEdit(false, ef);
                      }}
                    >
                      <Text style={{ fontSize: 19 }}>{ef}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </GlassCard>

              <GlassCard radius={18} strong style={[styles.tgCtxCard, { width: 242 }]}>
                <TouchableOpacity
                  style={styles.tgCtxRow}
                  onPress={() => {
                    setShowSendOptions(false);
                    setShowFormatBar((v) => !v);
                  }}
                >
                  <Ionicons name="text-outline" size={17} color={showFormatBar ? appTheme.accent : appTheme.text} />
                  <Text style={[styles.tgCtxText, { color: showFormatBar ? appTheme.accent : appTheme.text }]}>
                    {showFormatBar ? 'Форматирование (вкл.)' : 'Форматирование (Aa)'}
                  </Text>
                </TouchableOpacity>

                {chat?.type === 'channel' && (chat.owner === me?.uid || (chat.admins || []).includes(me?.uid || '')) && (
                  <>
                    <TouchableOpacity
                      style={styles.tgCtxRow}
                      onPress={() => setChannelPaidCost((c) => (c === 0 ? 15 : c === 15 ? 50 : c === 50 ? 100 : 0))}
                    >
                      <Ionicons name="cash-outline" size={17} color={channelPaidCost > 0 ? '#fbbf24' : appTheme.text} />
                      <Text style={[styles.tgCtxText, { color: appTheme.text }]}>
                        Платный: {channelPaidCost > 0 ? `${channelPaidCost} пирожков` : 'Бесплатно'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.tgCtxRow}
                      onPress={() => setChannelAuthorSig((v) => !v)}
                    >
                      <Ionicons name="create-outline" size={17} color={appTheme.text} />
                      <Text style={[styles.tgCtxText, { color: appTheme.text }]}>
                        Подпись: {channelAuthorSig ? me?.nick : 'Скрыта'}
                      </Text>
                    </TouchableOpacity>
                  </>
                )}

                <TouchableOpacity
                  style={styles.tgCtxRow}
                  onPress={() => {
                    setShowSendOptions(false);
                    sendTextOrSaveEdit(true);
                  }}
                >
                  <Ionicons name="volume-mute-outline" size={17} color={appTheme.text} />
                  <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Отправить без звука</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.tgCtxRow} onPress={() => handleScheduleMessage(60 * 1000)}>
                  <Ionicons name="time-outline" size={17} color={appTheme.text} />
                  <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Отложить на 1 минуту</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.tgCtxRow} onPress={() => handleScheduleMessage(5 * 60 * 1000)}>
                  <Ionicons name="time-outline" size={17} color={appTheme.text} />
                  <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Отложить на 5 минут</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.tgCtxRow} onPress={() => handleScheduleMessage(30 * 60 * 1000)}>
                  <Ionicons name="time-outline" size={17} color={appTheme.text} />
                  <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Отложить на 30 минут</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.tgCtxRow, { borderBottomWidth: 0 }]} onPress={() => handleScheduleMessage(60 * 60 * 1000)}>
                  <Ionicons name="calendar-outline" size={17} color={appTheme.text} />
                  <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Отложить на 1 час</Text>
                </TouchableOpacity>
              </GlassCard>
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Scheduled Messages Queue Modal */}
        <Modal visible={showScheduledList} transparent animationType="fade" onRequestClose={() => setShowScheduledList(false)}>
          <View style={styles.modalBackdrop}>
            <GlassCard radius={26} strong style={styles.sheetCard}>
              <Text style={[styles.sheetTitle, { color: appTheme.text }]}>
                ⏰ Отложенные ({scheduledMsgs.length})
              </Text>
              <ScrollView style={{ maxHeight: 260 }}>
                {scheduledMsgs.map((s) => (
                  <View key={s.id} style={[styles.sheetRow, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: '#fff', fontSize: 14 }} numberOfLines={2}>{s.text}</Text>
                      <Text style={{ color: appTheme.accent, fontSize: 11, marginTop: 2 }}>
                        {new Date(s.sendAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={async () => {
                        await remove(ref(rtdb, `scheduled_messages/${chatId}/${s.id}`));
                        const payload = { ...s };
                        delete payload.id;
                        delete payload.sendAt;
                        payload.at = Date.now();
                        await pushChatMessage(payload, payload.text);
                      }}
                    >
                      <Ionicons name="send" size={18} color={appTheme.accent} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => remove(ref(rtdb, `scheduled_messages/${chatId}/${s.id}`))}>
                      <Ionicons name="trash-outline" size={18} color="#f87171" />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
              <TouchableOpacity style={styles.cancelModalBtn} onPress={() => setShowScheduledList(false)}>
                <Text style={{ color: '#94a3b8', fontWeight: '700' }}>Закрыть</Text>
              </TouchableOpacity>
            </GlassCard>
          </View>
        </Modal>

        {/* Shared Media Modal */}
        <SharedMediaModal
          visible={showSharedMedia}
          onClose={() => setShowSharedMedia(false)}
          messages={messages}
          chatName={displayName}
          onOpenPhoto={(uri) => {
            setLightboxMsg(null);
            setLightboxUri(uri);
          }}
          onPlayVoice={(m) => {
            const audioUri = m.audioUrl || m.voiceUrl;
            if (audioUri) {
              setPlayingMsgId(m.id);
              playVoiceMessage(audioUri, voiceSpeed, 0);
            }
          }}
        />

        {/* Channel Comments Modal */}
        <ChannelCommentsModal
          visible={!!commentsMsg}
          onClose={() => setCommentsMsg(null)}
          chatId={chatId}
          message={commentsMsg}
        />

        {/* Video Note ("Кружочек") Recorder */}
        <VideoNoteRecorderModal
          visible={showVideoNoteModal}
          onClose={() => setShowVideoNoteModal(false)}
          onSendVideoNote={handleSendVideoNote}
        />

        {/* Calendar Date Jump Modal */}
        <ChatDateJumpModal
          visible={showDateModal}
          onClose={() => setShowDateModal(false)}
          messages={messages}
          onJumpToMsgId={scrollToMessageId}
        />

        {/* Group 2.0 Topics & Admin Modal */}
        {chat && (
          <GroupTopicsAdminModal
            visible={showGroupAdminModal}
            onClose={() => setShowGroupAdminModal(false)}
            chat={chat}
          />
        )}

        {/* Chat Extras Menu (Telegram Quick Grid + Settings) */}
        <Modal visible={showChatMenu} transparent animationType="fade" onRequestClose={() => setShowChatMenu(false)}>
          <TouchableOpacity
            style={[styles.tgCtxBackdropTopRight, { paddingTop: insets.top + 54 }]}
            activeOpacity={1}
            onPress={() => setShowChatMenu(false)}
          >
            <View onStartShouldSetResponder={() => true}>
              <GlassCard radius={18} strong style={[styles.tgCtxCard, { width: 256 }]}>
                {/* Compact 4-Icon Quick Row */}
                <View style={styles.tgChatQuickRow}>
                  <TouchableOpacity
                    style={styles.tgChatQuickBtn}
                    onPress={() => {
                      setShowChatMenu(false);
                      setSearchOpen(true);
                    }}
                  >
                    <Ionicons name="search-outline" size={17} color={appTheme.accent} />
                    <Text style={[styles.tgChatQuickLbl, { color: appTheme.text }]}>Поиск</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.tgChatQuickBtn}
                    onPress={() => {
                      setShowChatMenu(false);
                      setShowSharedMedia(true);
                    }}
                  >
                    <Ionicons name="images-outline" size={17} color={appTheme.accent} />
                    <Text style={[styles.tgChatQuickLbl, { color: appTheme.text }]}>Медиа</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.tgChatQuickBtn}
                    onPress={() => {
                      setShowChatMenu(false);
                      setShowDateModal(true);
                    }}
                  >
                    <Ionicons name="calendar-outline" size={17} color={appTheme.accent} />
                    <Text style={[styles.tgChatQuickLbl, { color: appTheme.text }]}>Дата</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.tgChatQuickBtn}
                    onPress={async () => {
                      setShowChatMenu(false);
                      if (partnerUid) {
                        startCall({ uid: partnerUid, nick: displayName, avatar: partner?.avatar, isVideo: true, chatId });
                      } else if (chat?.type === 'channel') {
                        try {
                          await boostChannelWithPirozhki(chatId, 25);
                          showToast('Канал забущен ⚡', '+1 голос каналу (за 25 🥟)!', 'success');
                        } catch (e: any) {
                          showToast('Буст канала ⚡', e?.message || 'Недостаточно пирожков', 'error');
                        }
                      } else if (chat?.type === 'group') {
                        setShowVoiceRoom(true);
                      } else if (isAiHub) {
                        setShowAiSettings(true);
                      } else {
                        handleExportChat();
                      }
                    }}
                  >
                    <Ionicons
                      name={
                        partnerUid
                          ? 'videocam-outline'
                          : chat?.type === 'channel'
                          ? 'flash-outline'
                          : chat?.type === 'group'
                          ? 'mic-outline'
                          : isAiHub
                          ? 'options-outline'
                          : 'download-outline'
                      }
                      size={17}
                      color={chat?.type === 'channel' ? '#fbbf24' : appTheme.accent}
                    />
                    <Text style={[styles.tgChatQuickLbl, { color: appTheme.text }]}>
                      {partnerUid
                        ? 'Видео'
                        : chat?.type === 'channel'
                        ? `Ур.${Math.floor((Number(chat?.boostCount) || 0) / 3) + 1}`
                        : chat?.type === 'group'
                        ? 'Эфир'
                        : isAiHub
                        ? 'ИИ API'
                        : 'Экспорт'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
                  {partnerUid && (
                    <TouchableOpacity
                      style={styles.tgCtxRow}
                      onPress={() => {
                        setShowChatMenu(false);
                        navigation.navigate('PirozhkiStore', { initialTab: 'gift', targetUid: partnerUid });
                      }}
                    >
                      <Ionicons name="gift-outline" size={17} color={appTheme.text} />
                      <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Подарить пирожки</Text>
                    </TouchableOpacity>
                  )}

                  {(chat?.type === 'group' || chat?.type === 'channel') && (
                    <TouchableOpacity
                      style={styles.tgCtxRow}
                      onPress={() => {
                        setShowChatMenu(false);
                        setShowGroupAdminModal(true);
                      }}
                    >
                      <Ionicons name="shield-checkmark-outline" size={17} color={appTheme.text} />
                      <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Управление, темы, админы</Text>
                    </TouchableOpacity>
                  )}

                  <View style={[styles.tgCtxRow, { flexDirection: 'column', alignItems: 'stretch', gap: 6 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Ionicons name="notifications-outline" size={17} color={appTheme.text} />
                      <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Звук уведомлений</Text>
                    </View>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
                      {[
                        { k: 'default', l: 'Умолч.' },
                        { k: 'crystal', l: 'Кристалл' },
                        { k: 'retro', l: 'Ретро' },
                        { k: 'soft', l: 'Мягкий' },
                        { k: 'silent', l: 'Тихо' },
                      ].map((tn) => {
                        const curTone = chatSoundTones[chatId] || 'default';
                        const act = curTone === tn.k;
                        return (
                          <TouchableOpacity
                            key={tn.k}
                            onPress={() => {
                              setChatSoundTone(chatId, tn.k);
                              showToast('Звук чата 🔔', tn.l, 'success');
                            }}
                            style={[
                              styles.tgMiniChip,
                              {
                                backgroundColor: act ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                                borderColor: act ? appTheme.accent : appTheme.border,
                              },
                            ]}
                          >
                            <Text style={{ color: act ? appTheme.accent : appTheme.textSub, fontSize: 11, fontWeight: '700' }}>
                              {tn.l}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>

                  <View style={[styles.tgCtxRow, { flexDirection: 'column', alignItems: 'stretch', gap: 6 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Ionicons name="timer-outline" size={17} color={appTheme.text} />
                      <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Автоудаление</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 5 }}>
                      {[
                        { label: 'Выкл', ms: 0 },
                        { label: '24 часа', ms: 24 * 3600 * 1000 },
                        { label: '7 дней', ms: 7 * 24 * 3600 * 1000 },
                      ].map((opt) => {
                        const act = (Number(chat?.autoDeleteMs) || 0) === opt.ms;
                        return (
                          <TouchableOpacity
                            key={opt.label}
                            style={[
                              styles.tgMiniChip,
                              {
                                flex: 1,
                                alignItems: 'center',
                                backgroundColor: act ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                                borderColor: act ? appTheme.accent : appTheme.border,
                              },
                            ]}
                            onPress={() => {
                              update(ref(rtdb, `chats/${chatId}`), { autoDeleteMs: opt.ms });
                              showToast('Автоудаление ⏱️', `Режим: ${opt.label}`, 'success');
                            }}
                          >
                            <Text style={{ color: act ? appTheme.accent : appTheme.textSub, fontSize: 11, fontWeight: '700' }}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={async () => {
                      setShowChatMenu(false);
                      const recent = messages
                        .slice(-25)
                        .map((m) => `${m.author || 'Участник'}: ${decodeMsgText(m.text)}`)
                        .filter((s) => s.length > 4)
                        .join('\n');
                      if (!recent) {
                        showToast('ИИ-пересказ', 'В чате пока нет текстовых сообщений', 'info');
                        return;
                      }
                      showToast('ИИ читает чат... ✨', undefined, 'info');
                      try {
                        const summary = await callAiHubProvider(
                          `Сделай краткий структурированный пересказ последних сообщений переписки:\n\n${recent}`,
                          { maxChars: 800 }
                        );
                        showToast('✨ Пересказ готов', summary.slice(0, 120), 'success');
                        await pushChatMessage(
                          {
                            uid: me!.uid,
                            isAi: true,
                            author: '🤖 ИИ Пересказ',
                            at: Date.now(),
                            type: 'text',
                            text: `✨ **Краткий пересказ чата:**\n${summary}`,
                          },
                          '✨ ИИ-пересказ чата'
                        );
                      } catch (e: any) {
                        showToast('Ошибка ИИ', e?.message || 'Не удалось пересказать', 'error');
                      }
                    }}
                  >
                    <Ionicons name="sparkles-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>ИИ-пересказ чата</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={() => {
                      setShowChatMenu(false);
                      setInfoModalMode('e2ee');
                    }}
                  >
                    <Ionicons name="lock-closed-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Ключ шифрования (E2EE)</Text>
                  </TouchableOpacity>

                  {(chat?.type === 'group' || chat?.type === 'channel') && (
                    <TouchableOpacity
                      style={styles.tgCtxRow}
                      onPress={async () => {
                        setShowChatMenu(false);
                        if (!me?.uid || !chat) return;
                        const nextMembers = (chat.members || []).filter((u: string) => u !== me.uid);
                        await update(ref(rtdb, `chats/${chatId}`), { members: nextMembers });
                        showToast('Вы вышли', displayName, 'info');
                        navigation.goBack();
                      }}
                    >
                      <Ionicons name="exit-outline" size={17} color="#fb923c" />
                      <Text style={[styles.tgCtxText, { color: '#fb923c' }]}>
                        Покинуть {chat?.type === 'channel' ? 'канал' : 'группу'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={styles.tgCtxRow}
                    onPress={() => {
                      setShowChatMenu(false);
                      setInfoModalMode('report');
                    }}
                  >
                    <Ionicons name="alert-circle-outline" size={17} color="#f87171" />
                    <Text style={[styles.tgCtxText, { color: '#f87171' }]}>Пожаловаться</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.tgCtxRow, { borderBottomWidth: 0 }]}
                    onPress={() => {
                      setShowChatMenu(false);
                      handleExportChat();
                    }}
                  >
                    <Ionicons name="download-outline" size={17} color={appTheme.text} />
                    <Text style={[styles.tgCtxText, { color: appTheme.text }]}>Экспорт истории чата</Text>
                  </TouchableOpacity>
                </ScrollView>
              </GlassCard>
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Read Receipts & Reactions Detail Modal */}
        <Modal
          visible={!!reactionsDetailMsg}
          transparent
          animationType="fade"
          onRequestClose={() => setReactionsDetailMsg(null)}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setReactionsDetailMsg(null)}
          >
            <GlassCard radius={28} strong style={styles.sheetCard}>
              <Text style={[styles.sheetTitle, { color: appTheme.text }]}>
                👁 Просмотры и реакции
              </Text>
              <ScrollView style={{ maxHeight: 320 }}>
                {(() => {
                  const rxEntries = Object.entries(reactionsDetailMsg?.reactions || {}).flatMap(([em, uMap]: any) =>
                    Object.keys(uMap || {}).map((u) => ({ em, u }))
                  );
                  const viewerEntries = getMessageViewerEntries(reactionsDetailMsg);
                  return (
                    <>
                      {rxEntries.length > 0 && (
                        <>
                          <Text style={{ color: appTheme.accent, fontSize: 11.5, fontWeight: '800', marginBottom: 6 }}>
                            РЕАКЦИИ ({rxEntries.length}):
                          </Text>
                          {rxEntries.map(({ em, u }) => {
                            const ceM = String(em).match(/^ce~([^~]+)~([^~]+)$/);
                            const ceUri = ceM ? customEmojiMap[`${ceM[1]}:${ceM[2]}`] : '';
                            const usr = usersMap[u] || (u === me?.uid ? me : undefined);
                            return (
                              <TouchableOpacity
                                key={`${em}_${u}`}
                                onPress={() => {
                                  setReactionsDetailMsg(null);
                                  navigation.navigate('UserProfile', { uid: u });
                                }}
                                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 }}
                              >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                                  {usr?.avatar ? (
                                    <Image source={{ uri: usr.avatar }} style={{ width: 26, height: 26, borderRadius: 13 }} />
                                  ) : (
                                    <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: appTheme.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                                      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>{(usr?.nick || '?').charAt(0).toUpperCase()}</Text>
                                    </View>
                                  )}
                                  <Text style={{ color: '#fff', fontWeight: '700' }}>{usr?.nick || u.slice(0, 8)}</Text>
                                </View>
                                {ceUri ? (
                                  <Image source={{ uri: ceUri }} style={{ width: 22, height: 22, borderRadius: 5 }} />
                                ) : (
                                  <Text style={{ fontSize: 18 }}>{ceM ? '🎨' : em}</Text>
                                )}
                              </TouchableOpacity>
                            );
                          })}
                        </>
                      )}

                      <Text style={{ color: appTheme.accent, fontSize: 11.5, fontWeight: '800', marginTop: rxEntries.length > 0 ? 12 : 2, marginBottom: 6 }}>
                        ПРОСМОТРЫ ({viewerEntries.length}):
                      </Text>
                      {viewerEntries.map(({ uid: u, at }) => {
                        const usr = usersMap[u] || (u === me?.uid ? me : undefined);
                        const tsNum = Number(at) || 0;
                        return (
                          <TouchableOpacity
                            key={`view_${u}`}
                            onPress={() => {
                              setReactionsDetailMsg(null);
                              navigation.navigate('UserProfile', { uid: u });
                            }}
                            style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 }}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                              {usr?.avatar ? (
                                <Image source={{ uri: usr.avatar }} style={{ width: 26, height: 26, borderRadius: 13 }} />
                              ) : (
                                <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: appTheme.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                                  <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>{(usr?.nick || '?').charAt(0).toUpperCase()}</Text>
                                </View>
                              )}
                              <Text style={{ color: '#fff', fontWeight: '700' }}>{usr?.nick || u.slice(0, 8)}</Text>
                            </View>
                            <Text style={{ color: appTheme.textSub, fontSize: 12 }}>
                              {tsNum > 1000000000000
                                ? new Date(tsNum).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
                                : '👁'}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </>
                  );
                })()}
              </ScrollView>
            </GlassCard>
          </TouchableOpacity>
        </Modal>

        {/* Partial Quote Selection Modal */}
        <Modal
          visible={!!quoteModalMsg}
          transparent
          animationType="fade"
          onRequestClose={() => setQuoteModalMsg(null)}
        >
          <View style={styles.modalBackdrop}>
            <GlassCard radius={28} strong style={styles.sheetCard}>
              <Text style={[styles.sheetTitle, { color: appTheme.text }]}>
                ✂️ Точечное цитирование
              </Text>
              <Text style={{ color: appTheme.textSub, fontSize: 12, marginBottom: 8 }}>
                Оставьте нужную фразу или выделите кусок текста для точного ответа:
              </Text>
              <TextInput
                multiline
                value={quoteSelectionText}
                onChangeText={setQuoteSelectionText}
                style={[
                  styles.pollInput,
                  { minHeight: 80, textAlignVertical: 'top' },
                ]}
              />
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <TouchableOpacity onPress={() => setQuoteModalMsg(null)} style={styles.cancelModalBtn}>
                  <Text style={{ color: appTheme.textSub, fontWeight: '700' }}>Отмена</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.createPollBtn, { backgroundColor: appTheme.accent }]}
                  onPress={() => {
                    if (quoteModalMsg && quoteSelectionText.trim()) {
                      setReplyTo({
                        id: quoteModalMsg.id,
                        author: quoteModalMsg.author || 'Пользователь',
                        text: decodeMsgText(quoteModalMsg.text),
                        quote: quoteSelectionText.trim(),
                      });
                    }
                    setQuoteModalMsg(null);
                  }}
                >
                  <Text style={{ color: '#000', fontWeight: '900' }}>Цитировать фразу</Text>
                </TouchableOpacity>
              </View>
            </GlassCard>
          </View>
        </Modal>

        {/* Group / Channel Live Voice Room */}
        <GroupVoiceRoomModal
          visible={showVoiceRoom}
          onClose={() => setShowVoiceRoom(false)}
          chatId={chatId}
          chatName={displayName}
        />

        {/* Fullscreen Message Effect Particles */}
        <MessageEffectsOverlay triggerKey={effectBurst.key} emoji={effectBurst.emoji} />

        {/* AI Hub Settings Modal */}
        <AiHubSettingsModal visible={showAiSettings} onClose={() => setShowAiSettings(false)} />

        {/* Sticker Pack & Custom Emoji Pack Preview Modal */}
        <StickerPackPreviewModal
          visible={!!previewStickerUrl || !!previewCustomEmojiPackId}
          stickerUrl={previewStickerUrl}
          customEmojiPackId={previewCustomEmojiPackId}
          onClose={() => {
            setPreviewStickerUrl('');
            setPreviewCustomEmojiPackId('');
          }}
          onSendSticker={handleSendSticker}
          onSelectCustomEmoji={(tok) => setText((prev) => prev + tok)}
        />

        {/* E2EE Key & Report Modal */}
        <AppInfoLegalReportModal
          visible={!!infoModalMode}
          mode={infoModalMode || 'e2ee'}
          onClose={() => setInfoModalMode(null)}
          e2eeChatId={chatId}
          e2eeMembers={chat?.members || []}
          reportTargetName={displayName}
          reportTargetId={chatId}
        />
      </KeyboardAvoidingView>
    </LiquidBackground>
  );
}

const styles = StyleSheet.create({
  headerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 8,
  },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: { fontSize: 20, color: '#fff', fontWeight: '800' },
  headerProfileTouch: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchBarCard: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, gap: 8 },
  searchBarInput: { flex: 1, fontSize: 14, paddingVertical: 4 },
  mentionChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  msgRowSelected: { backgroundColor: 'rgba(96, 165, 250, 0.12)', borderRadius: 14, paddingVertical: 2 },
  selectCheckWrap: { justifyContent: 'center', paddingHorizontal: 8 },
  selectCheck: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  destroyedBox: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(249, 115, 22, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(249, 115, 22, 0.3)',
    marginBottom: 4,
  },
  selfDestructTile: {
    width: 210,
    height: 150,
    borderRadius: 16,
    backgroundColor: 'rgba(249, 115, 22, 0.16)',
    borderWidth: 1.5,
    borderColor: 'rgba(249, 115, 22, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  destructBadge: {
    position: 'absolute',
    top: 46,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.72)',
    borderWidth: 1,
    borderColor: '#f97316',
    zIndex: 20,
  },
  speedPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginLeft: 4,
  },
  commentsFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
  },
  headerMeta: { flex: 1 },
  chatTitle: { fontSize: 15.5, fontWeight: '800', flexShrink: 1 },
  chatSub: { fontSize: 11.5, marginTop: 1 },
  giftBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinnedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  pinnedLabel: { fontSize: 11.5, fontWeight: '800' },
  pinnedText: { flex: 1, fontSize: 12.5 },
  feedContent: { padding: 12, paddingBottom: 16, gap: 6 },
  sysWrap: {
    alignSelf: 'center',
    marginVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  sysText: { fontSize: 12, fontWeight: '600' },
  giftPillRow: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  giftPillOval: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '90%',
    borderRadius: 999,
    borderWidth: 1.5,
    paddingVertical: 8,
    paddingHorizontal: 16,
    elevation: 3,
    shadowColor: '#f59e0b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
  },
  giftPillIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(245, 158, 11, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
  },
  giftPillIcon: {
    width: 22,
    height: 22,
  },
  giftPillBody: {
    flexShrink: 1,
  },
  giftPillTitle: {
    color: '#fbbf24',
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.15,
  },
  giftPillNote: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 12,
    fontStyle: 'italic',
    marginTop: 2,
  },
  giftPillTime: {
    color: 'rgba(245, 158, 11, 0.7)',
    fontSize: 10,
    marginTop: 2,
    alignSelf: 'flex-end',
  },
  msgRow: { width: '100%', flexDirection: 'row', marginVertical: 2 },
  msgRowOut: { justifyContent: 'flex-end' },
  msgRowIn: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '83%',
    borderRadius: RADII.BUBBLE,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  fwdLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
  bubbleAuthorRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  bubbleAuthor: { fontSize: 12.5, fontWeight: '800' },
  replyBox: {
    borderLeftWidth: 3,
    paddingLeft: 8,
    marginBottom: 6,
    backgroundColor: 'rgba(0,0,0,0.22)',
    borderRadius: 8,
    paddingVertical: 4,
  },
  replyAuthor: { fontSize: 11, fontWeight: '800' },
  replyText: { fontSize: 12, color: '#cbd5e1' },
  msgImage: { width: 225, height: 185, borderRadius: 18, marginBottom: 4 },
  voicePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
    minWidth: 185,
  },
  voicePlayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waveBars: { flexDirection: 'row', alignItems: 'center', gap: 3, flex: 1 },
  waveBar: { width: 3, borderRadius: 99 },
  voiceDur: { color: '#cbd5e1', fontSize: 12, fontWeight: '700' },
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(0,0,0,0.22)',
    borderRadius: 16,
    padding: 8,
    minWidth: 190,
  },
  fileIconCircle: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  fileName: { color: '#fff', fontSize: 13, fontWeight: '700' },
  fileSize: { color: '#94a3b8', fontSize: 11 },
  pollBox: { minWidth: 215, gap: 6 },
  pollQ: { color: '#fff', fontSize: 14.5, fontWeight: '800', marginBottom: 4 },
  pollOpt: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.26)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  pollOptText: { color: '#f1f5f9', fontSize: 13, fontWeight: '600', flex: 1, marginRight: 6 },
  pollPct: { fontSize: 12, fontWeight: '800' },
  msgText: { fontSize: 15, lineHeight: 20 },
  reactionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 },
  reactionChip: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  reactionTxt: { color: '#fff', fontSize: 12, fontWeight: '700' },
  bubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    alignSelf: 'flex-end',
    marginTop: 4,
    gap: 2,
  },
  msgTime: { fontSize: 10.5, color: 'rgba(255,255,255,0.48)' },
  scrollBottomFab: {
    position: 'absolute',
    bottom: 84,
    right: 18,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
    zIndex: 99,
  },
  replyBanner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8 },
  replyBannerTitle: { fontSize: 12, fontWeight: '800' },
  replyBannerSub: { fontSize: 12 },
  emojiDrawer: { paddingVertical: 8, paddingHorizontal: 10 },
  emojiItem: { paddingHorizontal: 8, paddingVertical: 4 },
  composerWrap: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 8 },
  composerPill: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 6,
  },
  recPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderColor: 'rgba(239,68,68,0.55)',
  },
  recCancelBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(239,68,68,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#ef4444' },
  composerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    maxHeight: 110,
    paddingHorizontal: 6,
    paddingVertical: 8,
    fontSize: 15,
  },
  sendCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'flex-end',
    padding: 14,
  },
  tgCtxBackdropCenter: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  tgCtxBackdropTopRight: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingRight: 12,
  },
  tgCtxBackdropBottomRight: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingBottom: 72,
    paddingRight: 12,
  },
  tgReactPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
    maxWidth: 300,
    elevation: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
  },
  tgReactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  tgReactBtn: {
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: 999,
  },
  tgCtxCard: {
    width: 244,
    paddingVertical: 4,
    paddingHorizontal: 4,
    elevation: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
  },
  tgCtxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9.5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  tgCtxText: {
    fontSize: 13.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  tgChatQuickRow: {
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  tgChatQuickBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  tgChatQuickLbl: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 3,
  },
  tgMiniChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  sheetCard: { padding: 18 },
  sheetTitle: { fontSize: 17, fontWeight: '800', marginBottom: 14, textAlign: 'center' },
  attachGrid: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 6 },
  attachItem: { alignItems: 'center', gap: 8 },
  attachCircle: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  attachLbl: { color: '#e2e8f0', fontSize: 12.5, fontWeight: '700' },
  quickReactRow: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' },
  quickReactBtn: { padding: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)' },
  sheetRow: { paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.06)' },
  sheetRowText: { color: '#f1f5f9', fontSize: 15, fontWeight: '600' },
  cancelModalBtn: { paddingVertical: 10, paddingHorizontal: 16, alignItems: 'center' },
  pollInput: {
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: '#fff',
    marginBottom: 8,
    fontSize: 14,
  },
  createPollBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999 },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxClose: {
    position: 'absolute',
    top: 44,
    right: 20,
    zIndex: 10,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxImg: { width: '100%', height: '82%' },
  videoNoteCircle: {
    width: 184,
    height: 184,
    borderRadius: 92,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
    backgroundColor: '#0f172a',
  },
  videoNoteImg: { width: '100%', height: '100%' },
  videoNoteBadge: {
    position: 'absolute',
    bottom: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  gameCard: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 24,
    borderWidth: 1,
    gap: 8,
    marginVertical: 3,
  },
  gameOutcomePill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  adminTitleBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  gifCornerBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.68)',
  },
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(34,197,94,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(34,197,94,0.35)',
    borderRadius: 16,
    padding: 9,
    minWidth: 200,
    marginBottom: 2,
  },
  paidLockCard: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: 'rgba(245,158,11,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.45)',
    alignItems: 'center',
    gap: 6,
    minWidth: 210,
  },
  paidUnlockBtn: {
    marginTop: 4,
    backgroundColor: '#f59e0b',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 999,
  },
  albumGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    width: 222,
    borderRadius: 16,
    overflow: 'hidden',
  },
  albumCell: {
    width: 108,
    height: 108,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  photoSpoilerOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
  },
  musicCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(236,72,153,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(236,72,153,0.35)',
    borderRadius: 18,
    padding: 9,
    minWidth: 215,
    marginBottom: 4,
  },
  musicDisc: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  transcriptBox: {
    marginTop: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.28)',
    borderLeftWidth: 2,
    borderLeftColor: '#60a5fa',
  },
  translationBox: {
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderLeftWidth: 2.5,
    borderLeftColor: '#38bdf8',
  },
  activeVoiceBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: 'rgba(34,197,94,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(34,197,94,0.45)',
    gap: 8,
  },
  activeVoiceJoinBtn: {
    backgroundColor: '#22c55e',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  calcBubbleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 8,
  },
});
