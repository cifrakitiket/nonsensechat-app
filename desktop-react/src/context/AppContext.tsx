import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { ref, onValue, get, set, update, push, remove, query, limitToLast } from 'firebase/database';
import { auth, rtdb } from '@/services/firebase';
import { CREATOR_UID } from '@/constants/catalogs';
import { LIQUID_THEMES, LiquidTheme } from '@/theme/liquidGlass';
import { desktopBridge } from '@/services/desktopBridge';
import { soundEngine } from '@/services/soundEngine';
import { toArray, toMs } from '@/utils/formatters';
import {
  AiHubSettings,
  AppLangKey,
  AppThemeKey,
  ChatItem,
  ChatWallpaperKey,
  ClearVoiceConfig,
  CustomFolder,
  DesktopUpdateState,
  DialogConfig,
  FriendRequestItem,
  GlobalAudioTrack,
  QuickTemplateItem,
  SavedAccountEntry,
  StoryItem,
  ToastState,
  UserProfile,
} from '@/types';

export const DEFAULT_AI_HUB_SETTINGS: AiHubSettings = {
  activeProvider: 'gemini',
  geminiKey: '',
  geminiModel: 'gemini-1.5-flash',
  grokKey: '',
  grokModel: 'grok-beta',
  claudeKey: '',
  claudeModel: 'claude-3-5-haiku-20241022',
  openaiKey: '',
  openaiModel: 'gpt-4o-mini',
  deepseekKey: '',
  deepseekModel: 'deepseek-chat',
  openrouterKey: '',
  openrouterModel: 'google/gemini-2.0-flash-exp:free',
  customUrl: 'http://localhost:11434/v1',
  customModel: 'llama3',
  customKey: '',
  systemPrompt:
    'Ты дружелюбный, умный и лаконичный ИИ-ассистент в NonsenseChat Desktop. Отвечай структурированно, понятно и по делу.',
  temperature: 0.7,
  historyLimit: 10,
};

export function normalizeUser(uid: string, raw: any): UserProfile {
  const data = raw || {};
  const nick = data.nick || data.username || (data.email ? String(data.email).split('@')[0] : uid.slice(0, 8));
  const steamTheme = data.steamTheme || 'classic';
  const steamFrame = data.steamFrame || 'none';
  const unlockedThemes = toArray<string>(data.unlockedThemes);
  if (!unlockedThemes.includes('classic')) unlockedThemes.unshift('classic');
  if (steamTheme && !unlockedThemes.includes(steamTheme)) unlockedThemes.push(steamTheme);

  const unlockedFrames = toArray<string>(data.unlockedFrames);
  if (!unlockedFrames.includes('none')) unlockedFrames.unshift('none');
  if (steamFrame && !unlockedFrames.includes(steamFrame)) unlockedFrames.push(steamFrame);

  return {
    uid,
    nick,
    nickLower: data.nickLower || String(nick).toLowerCase(),
    email: data.email || '',
    avatar: data.avatar || data.ava || '',
    ava: data.avatar || data.ava || '',
    bio: data.bio || '',
    bday: data.bday || '',
    phone: data.phone || '',
    online: !!data.online,
    lastSeen: data.privacyLastSeen === 'nobody' ? 0 : toMs(data.lastSeen),
    createdAt: toMs(data.createdAt),
    pirozhki: Math.max(0, parseInt(String(data.pirozhki ?? 0), 10) || 0),
    prefix: data.prefix || '',
    prefixStyle: data.prefixStyle || 'gold',
    prefixSound: data.prefixSound || '',
    prefixSoundName: data.prefixSoundName || '',
    steamTheme,
    steamFrame,
    unlockedThemes,
    unlockedFrames,
    privacyLastSeen: data.privacyLastSeen || 'everybody',
    avatarHistory: toArray<string>(data.avatarHistory),
    blockedUids: toArray<string>(data.blockedUids),
    linkedChannelId: data.linkedChannelId || '',
    gender: data.gender === 'female' || data.isFemale ? 'female' : data.gender || '',
    verified: !!data.verified,
  };
}

interface AppContextValue {
  authUser: User | null;
  loadingAuth: boolean;
  isOnlineConnected: boolean;
  unreadMentionsMap: Record<string, number>;
  clearChatMentions: (chatId: string) => void;
  me: UserProfile | null;
  chats: ChatItem[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  usersMap: Record<string, UserProfile>;
  activeChatId: string | null;
  setActiveChatId: (chatId: string | null) => void;
  pendingJumpTarget: { chatId: string; msgId?: string; nonce: number } | null;
  navigateToMessage: (chatId: string, msgId?: string) => void;
  clearPendingJumpTarget: (nonce?: number) => void;
  appThemeKey: AppThemeKey;
  appTheme: LiquidTheme;
  setAppTheme: (key: AppThemeKey) => void;
  toastState: ToastState | null;
  dialogState: DialogConfig | null;
  showToast: (title: string, body?: string, type?: 'info' | 'success' | 'error', nav?: { chatId?: string; msgId?: string }) => void;
  showDialog: (cfg: DialogConfig) => void;
  dismissDialog: () => void;
  loginWithNickOrEmail: (loginInput: string, password: string) => Promise<void>;
  registerAccount: (email: string, nick: string, password: string) => Promise<void>;
  resetPassword: (loginInput: string) => Promise<string>;
  logout: () => Promise<void>;
  openOrCreateDm: (targetUid: string) => Promise<ChatItem | null>;
  addFriendByNick: (nickOrUid: string) => Promise<ChatItem | null>;
  sendFriendRequest: (targetUid: string) => Promise<void>;
  acceptFriendRequest: (req: FriendRequestItem) => Promise<ChatItem | null>;
  declineFriendRequest: (reqId: string) => Promise<void>;
  createGroupOrChannel: (type: 'group' | 'channel', name: string, desc?: string) => Promise<ChatItem | null>;
  updateMyProfile: (patch: Partial<UserProfile>) => Promise<void>;
  grantSelfPirozhki: (amount: number) => Promise<void>;
  giftPirozhki: (targetUid: string, amount: number, note?: string) => Promise<void>;
  buyThemeOrFrame: (themeId: string, frameId: string, totalCost: number) => Promise<void>;
  equipThemeAndFrame: (themeId: string, frameId: string) => Promise<void>;
  buyPrefix: (prefixText: string, styleKey: string, cost: number, soundUrl?: string, soundName?: string) => Promise<void>;
  savePrefixSound: (soundUrl: string, soundName: string) => Promise<void>;
  // Telegram Desktop Preferences
  pinnedChatIds: string[];
  mutedChatIds: string[];
  archivedChatIds: string[];
  markedUnreadIds: string[];
  drafts: Record<string, string>;
  customFolders: CustomFolder[];
  chatWallpaper: ChatWallpaperKey;
  chatFontSize: number;
  pinCode: string;
  isLockedByPin: boolean;
  unlockWithPin: (entered: string) => boolean;
  lockNow: () => void;
  stories: StoryItem[];
  togglePinChat: (chatId: string) => void;
  toggleMuteChat: (chatId: string) => void;
  toggleArchiveChat: (chatId: string) => void;
  toggleMarkUnread: (chatId: string) => void;
  setDraft: (chatId: string, text: string) => void;
  createCustomFolder: (name: string, icon: string, chatIds: string[]) => void;
  updateCustomFolder: (id: string, patch: Partial<CustomFolder>) => void;
  deleteCustomFolder: (id: string) => void;
  toggleChatInFolder: (folderId: string, chatId: string) => void;
  setChatWallpaper: (wp: ChatWallpaperKey) => void;
  setChatFontSize: (size: number) => void;
  setPinCode: (pin: string) => void;
  publishStory: (imageDataUrl: string, caption: string) => Promise<void>;
  markStoryViewed: (storyId: string) => Promise<void>;
  personalNotes: Record<string, string>;
  setPersonalNote: (targetUid: string, note: string) => void;
  favoriteStickers: string[];
  recentStickers: string[];
  toggleFavoriteSticker: (url: string) => void;
  pushRecentSticker: (url: string) => void;
  markAllChatsRead: () => void;
  toggleBlockUser: (targetUid: string) => Promise<void>;
  setPrivacyLastSeen: (mode: 'everybody' | 'contacts' | 'nobody') => Promise<void>;
  activeCallPeer: { uid: string; nick: string; avatar?: string; isVideo: boolean; chatId?: string } | null;
  startCall: (peer: { uid: string; nick: string; avatar?: string; isVideo: boolean; chatId?: string }) => void;
  endActiveCallTrigger: () => void;
  activeGroupCall: { chatId: string; chatName: string; avatar?: string; initialVideo?: boolean; _reqAt?: number } | null;
  startGroupCall: (opts: { chatId: string; chatName: string; avatar?: string; initialVideo?: boolean }) => void;
  endGroupCallTrigger: () => void;
  powerSaveMode: boolean;
  setPowerSaveMode: (val: boolean) => void;
  enterToSend: boolean;
  setEnterToSend: (val: boolean) => void;
  screenProtection: boolean;
  setScreenProtection: (val: boolean) => void;
  isAfk: boolean;
  systemDndBusy: boolean;
  quickTemplates: QuickTemplateItem[];
  saveQuickTemplate: (cmd: string, text: string) => void;
  deleteQuickTemplate: (id: string) => void;
  chatSoundTones: Record<string, string>;
  setChatSoundTone: (chatId: string, tone: string) => void;
  hiddenVaultChatIds: string[];
  vaultPasscode: string;
  toggleVaultChat: (chatId: string) => void;
  setVaultPasscode: (code: string) => void;
  savedAccounts: SavedAccountEntry[];
  switchSavedAccount: (acc: SavedAccountEntry) => Promise<void>;
  removeSavedAccount: (uid: string) => void;
  deviceSessionId: string;
  globalAudioTrack: GlobalAudioTrack | null;
  globalAudioPlaying: boolean;
  globalAudioSpeed: 1 | 1.5 | 2;
  globalAudioProgress: number;
  playGlobalAudio: (track: GlobalAudioTrack, queue?: GlobalAudioTrack[]) => void;
  toggleGlobalAudioPause: () => void;
  closeGlobalAudio: () => void;
  cycleGlobalAudioSpeed: () => void;
  seekGlobalAudio: (ratio: number) => void;
  joinChatByInvite: (inviteCode: string) => Promise<{ joined: boolean; pending?: boolean; chat?: ChatItem }>;
  unlockPaidPostWithPirozhki: (chatId: string, msgId: string, authorUid: string, cost: number) => Promise<void>;
  boostChannelWithPirozhki: (chatId: string, cost?: number) => Promise<void>;
  aiSettings: AiHubSettings;
  setAiSettings: (next: AiHubSettings) => void;
  callAiHubProvider: (
    prompt: string,
    opts?: { providerOverride?: string; maxChars?: number; systemOverride?: string }
  ) => Promise<string>;
  openAiHubChat: () => Promise<ChatItem | null>;
  appLang: AppLangKey;
  setAppLang: (lang: AppLangKey) => void;
  clearVoiceConfig: ClearVoiceConfig;
  setClearVoiceConfig: (cfg: ClearVoiceConfig) => void;
  installedPackIds: string[];
  toggleInstallStickerPack: (packId: string) => void;
  installedEmojiPackIds: string[];
  toggleInstallEmojiPack: (packId: string) => void;
  recentCustomEmojis: string[];
  pushRecentCustomEmoji: (token: string) => void;
  recentEmojis: string[];
  pushRecentEmoji: (emoji: string) => void;
  recentMixedEmojis: string[];
  recentGifs: string[];
  pushRecentGif: (url: string) => void;
  customEmojiMap: Record<string, string>;
  lastWheelSpinAt: number;
  claimDailyWheelBonus: (amount: number) => Promise<void>;
  grantPirozhkiToUser: (targetUid: string, amount: number) => Promise<void>;
  creatorAddFriendDirect: (uidOrNick: string) => Promise<ChatItem | null>;
  removeMyPrefix: () => Promise<void>;
  customToastEnabled: boolean;
  setCustomToastEnabled: (val: boolean) => void;
  toastPosition: 'bottom-right' | 'top-right';
  setToastPosition: (pos: 'bottom-right' | 'top-right') => void;
  sendTestNotification: () => void;
  updateState: DesktopUpdateState;
  updateModalOpen: boolean;
  openUpdateModal: () => void;
  dismissUpdateModal: (rememberDismiss?: boolean) => void;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  setAutoDownloadUpdates: (enabled: boolean) => Promise<void>;
  saveChatScroll: (chatId: string, scrollTop: number) => void;
  getChatScroll: (chatId: string) => number | null;
}

const PREFS_STORAGE_KEY = 'nc_desktop_tg_prefs_v3';
const THEME_STORAGE_KEY = 'nc_desktop_theme_v3';

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [me, setMe] = useState<UserProfile | null>(null);
  const [chats, setChats] = useState<ChatItem[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestItem[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestItem[]>([]);
  const [usersMap, setUsersMap] = useState<Record<string, UserProfile>>({});
  const [activeChatId, setActiveChatIdState] = useState<string | null>(null);
  const [pendingJumpTarget, setPendingJumpTarget] = useState<{ chatId: string; msgId?: string; nonce: number } | null>(null);
  const [appThemeKey, setAppThemeKeyState] = useState<AppThemeKey>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved && (saved === 'dark' || saved === 'midnight' || saved === 'coffee-dark' || saved === 'moss')
      ? saved
      : 'dark';
  });
  const [toastState, setToastState] = useState<ToastState | null>(null);
  const [dialogState, setDialogState] = useState<DialogConfig | null>(null);
  const [unreadMap, setUnreadMap] = useState<Record<string, number>>({});
  const [unreadMentionsMap, setUnreadMentionsMap] = useState<Record<string, number>>({});
  const [isOnlineConnected, setIsOnlineConnected] = useState<boolean>(true);
  const bootCacheTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persisted Preferences
  const initialPrefs = useMemo(() => {
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }, []);

  const [pinnedChatIds, setPinnedChatIds] = useState<string[]>(initialPrefs.pinnedChatIds || []);
  const [mutedChatIds, setMutedChatIds] = useState<string[]>(initialPrefs.mutedChatIds || []);
  const [archivedChatIds, setArchivedChatIds] = useState<string[]>(initialPrefs.archivedChatIds || []);
  const [markedUnreadIds, setMarkedUnreadIds] = useState<string[]>(initialPrefs.markedUnreadIds || []);
  const [drafts, setDrafts] = useState<Record<string, string>>(initialPrefs.drafts || {});
  const [customFolders, setCustomFolders] = useState<CustomFolder[]>(initialPrefs.customFolders || []);
  const [chatWallpaper, setChatWallpaperState] = useState<ChatWallpaperKey>(initialPrefs.chatWallpaper || 'stars');
  const [chatFontSize, setChatFontSizeState] = useState<number>(initialPrefs.chatFontSize || 14);
  const [pinCode, setPinCodeState] = useState<string>(initialPrefs.pinCode || '');
  const [isLockedByPin, setIsLockedByPin] = useState<boolean>(Boolean(initialPrefs.pinCode));
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [personalNotes, setPersonalNotes] = useState<Record<string, string>>(initialPrefs.personalNotes || {});
  const [favoriteStickers, setFavoriteStickers] = useState<string[]>(initialPrefs.favoriteStickers || []);
  const [recentStickers, setRecentStickers] = useState<string[]>(initialPrefs.recentStickers || []);
  const [activeCallPeer, setActiveCallPeer] = useState<{
    uid: string;
    nick: string;
    avatar?: string;
    isVideo: boolean;
    chatId?: string;
  } | null>(null);
  const [activeGroupCall, setActiveGroupCall] = useState<{
    chatId: string;
    chatName: string;
    avatar?: string;
    initialVideo?: boolean;
    _reqAt?: number;
  } | null>(null);

  const [powerSaveMode, setPowerSaveModeState] = useState<boolean>(Boolean(initialPrefs.powerSaveMode));
  const [enterToSend, setEnterToSendState] = useState<boolean>(initialPrefs.enterToSend !== false);
  const [screenProtection, setScreenProtectionState] = useState<boolean>(Boolean(initialPrefs.screenProtection));
  const [customToastEnabled, setCustomToastEnabled] = useState<boolean>(initialPrefs.customToastEnabled !== false);
  const [toastPosition, setToastPosition] = useState<'bottom-right' | 'top-right'>(
    initialPrefs.toastPosition === 'top-right' ? 'top-right' : 'bottom-right'
  );
  const [updateState, setUpdateState] = useState<DesktopUpdateState>({
    status: 'idle',
    currentVersion: '3.2.0',
    availableVersion: '',
    notes: '',
    publishedAt: '',
    kind: '',
    fileSize: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    progress: 0,
    speedBps: 0,
    autoDownload: true,
    lastCheckedAt: 0,
    error: '',
  });
  const [updateModalOpen, setUpdateModalOpen] = useState<boolean>(false);
  const promptedUpdateVerRef = useRef<string>('');
  const [isAfk, setIsAfk] = useState<boolean>(false);
  const [systemDndBusy, setSystemDndBusy] = useState<boolean>(false);
  const [quickTemplates, setQuickTemplates] = useState<QuickTemplateItem[]>(
    Array.isArray(initialPrefs.quickTemplates) && initialPrefs.quickTemplates.length > 0
      ? initialPrefs.quickTemplates
      : [
          { id: 'tpl_1', cmd: 'привет', text: 'Привет! Как дела? 👋' },
          { id: 'tpl_2', cmd: 'спс', text: 'Спасибо большое! 🤝' },
          { id: 'tpl_3', cmd: 'скоро', text: 'Сейчас занят, отвечу через пару минут ⏳' },
        ]
  );
  const [chatSoundTones, setChatSoundTones] = useState<Record<string, string>>(initialPrefs.chatSoundTones || {});
  const [hiddenVaultChatIds, setHiddenVaultChatIds] = useState<string[]>(initialPrefs.hiddenVaultChatIds || []);
  const [vaultPasscode, setVaultPasscodeState] = useState<string>(initialPrefs.vaultPasscode || '7777');
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountEntry[]>(initialPrefs.savedAccounts || []);
  const [deviceSessionId] = useState<string>(
    () => initialPrefs.deviceSessionId || `dev_pc_${Math.random().toString(36).slice(2, 9)}`
  );
  const lastAuthPassRef = useRef<string>('');

  const [aiSettings, setAiSettingsState] = useState<AiHubSettings>({
    ...DEFAULT_AI_HUB_SETTINGS,
    ...(initialPrefs.aiSettings || {}),
  });
  const [appLang, setAppLangState] = useState<AppLangKey>(initialPrefs.appLang || 'ru');
  const [clearVoiceConfig, setClearVoiceConfigState] = useState<ClearVoiceConfig>(
    initialPrefs.clearVoiceConfig || { enabled: true, echoCancel: true, autoGain: true, mode: 'voice' }
  );
  const [installedPackIds, setInstalledPackIds] = useState<string[]>(initialPrefs.installedPackIds || []);
  const [installedEmojiPackIds, setInstalledEmojiPackIds] = useState<string[]>(initialPrefs.installedEmojiPackIds || []);
  const [recentCustomEmojis, setRecentCustomEmojis] = useState<string[]>(initialPrefs.recentCustomEmojis || []);
  const [recentEmojis, setRecentEmojis] = useState<string[]>(
    Array.isArray(initialPrefs.recentEmojis) && initialPrefs.recentEmojis.length > 0
      ? initialPrefs.recentEmojis
      : ['😭', '👍', '❤️', '😂', '🔥', '🥹', '😍', '🤩', '😎', '🥳', '🤔', '👌', '😘', '🎉']
  );
  const [recentMixedEmojis, setRecentMixedEmojis] = useState<string[]>(
    Array.isArray(initialPrefs.recentMixedEmojis) && initialPrefs.recentMixedEmojis.length > 0
      ? initialPrefs.recentMixedEmojis
      : Array.isArray(initialPrefs.recentCustomEmojis) && initialPrefs.recentCustomEmojis.length > 0
      ? [...initialPrefs.recentCustomEmojis, ...(initialPrefs.recentEmojis || ['😭', '👍', '❤️', '😂', '🔥', '🥹', '😍', '😎'])]
      : ['😭', '👍', '❤️', '😂', '🔥', '🥹', '😍', '🤩', '😎', '🥳', '🤔', '👌']
  );
  const [recentGifs, setRecentGifs] = useState<string[]>(initialPrefs.recentGifs || []);
  const [customEmojiMap, setCustomEmojiMap] = useState<Record<string, string>>({});
  const [lastWheelSpinAt, setLastWheelSpinAt] = useState<number>(initialPrefs.lastWheelSpinAt || 0);

  // Global HTML5 Audio Player
  const [globalAudioTrack, setGlobalAudioTrack] = useState<GlobalAudioTrack | null>(null);
  const [globalAudioPlaying, setGlobalAudioPlaying] = useState<boolean>(false);
  const [globalAudioSpeed, setGlobalAudioSpeed] = useState<1 | 1.5 | 2>(1);
  const [globalAudioProgress, setGlobalAudioProgress] = useState<number>(0);
  const audioElemRef = useRef<HTMLAudioElement | null>(null);
  const audioQueueRef = useRef<GlobalAudioTrack[]>([]);

  const mutedChatIdsRef = useRef<string[]>(mutedChatIds);
  const chatSoundTonesRef = useRef<Record<string, string>>(chatSoundTones);
  const activeChatIdRef = useRef<string | null>(null);
  const prevLastMsgAtRef = useRef<Record<string, number>>({});
  const prevLastMsgTextRef = useRef<Record<string, string>>({});
  const chatsInitializedRef = useRef<boolean>(false);
  const reqsInitializedRef = useRef<boolean>(false);
  const prevReqIdsRef = useRef<Set<string>>(new Set());
  const usersMapRef = useRef<Record<string, UserProfile>>({});
  const meRef = useRef<UserProfile | null>(null);
  const chatsRef = useRef<ChatItem[]>([]);
  const pinCodeRef = useRef<string>(pinCode);
  const chatScrollMapRef = useRef<Record<string, number>>({});

  useEffect(() => { mutedChatIdsRef.current = mutedChatIds; }, [mutedChatIds]);
  useEffect(() => { chatSoundTonesRef.current = chatSoundTones; }, [chatSoundTones]);
  useEffect(() => { usersMapRef.current = usersMap; }, [usersMap]);
  useEffect(() => { meRef.current = me; }, [me]);
  useEffect(() => { chatsRef.current = chats; }, [chats]);
  useEffect(() => { pinCodeRef.current = pinCode; }, [pinCode]);

  // Live RTDB + OS connection monitor (.info/connected) with 1.8s startup grace
  useEffect(() => {
    let mounted = true;
    let graceOver = false;
    let rtdbOk = true;
    const syncState = () => {
      if (!mounted) return;
      const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
      if (rtdbOk && browserOnline) setIsOnlineConnected(true);
      else if (graceOver || !browserOnline) setIsOnlineConnected(false);
    };
    const graceTimer = setTimeout(() => {
      graceOver = true;
      syncState();
    }, 1800);
    const unsub = onValue(ref(rtdb, '.info/connected'), (snap) => {
      rtdbOk = snap.val() === true;
      syncState();
    });
    window.addEventListener('online', syncState);
    window.addEventListener('offline', syncState);
    return () => {
      mounted = false;
      clearTimeout(graceTimer);
      unsub();
      window.removeEventListener('online', syncState);
      window.removeEventListener('offline', syncState);
    };
  }, []);

  // Persist prefs locally (debounced so typing drafts / UI tweaks never block 60/120fps frames)
  const prefsPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefsSnapshotRef = useRef<string>('');
  useEffect(() => {
    const serialized = JSON.stringify({
      pinnedChatIds,
      mutedChatIds,
      archivedChatIds,
      markedUnreadIds,
      drafts,
      customFolders,
      chatWallpaper,
      chatFontSize,
      pinCode,
      personalNotes,
      favoriteStickers,
      recentStickers,
      powerSaveMode,
      enterToSend,
      screenProtection,
      quickTemplates,
      chatSoundTones,
      hiddenVaultChatIds,
      vaultPasscode,
      savedAccounts,
      deviceSessionId,
      aiSettings,
      appLang,
      clearVoiceConfig,
      installedPackIds,
      installedEmojiPackIds,
      recentCustomEmojis,
      recentEmojis,
      recentMixedEmojis,
      recentGifs,
      lastWheelSpinAt,
      customToastEnabled,
      toastPosition,
    });
    prefsSnapshotRef.current = serialized;
    if (prefsPersistTimerRef.current) clearTimeout(prefsPersistTimerRef.current);
    prefsPersistTimerRef.current = setTimeout(() => {
      prefsPersistTimerRef.current = null;
      try { localStorage.setItem(PREFS_STORAGE_KEY, prefsSnapshotRef.current); } catch {}
    }, 450);
  }, [
    pinnedChatIds, mutedChatIds, archivedChatIds, markedUnreadIds, drafts, customFolders,
    chatWallpaper, chatFontSize, pinCode, personalNotes, favoriteStickers, recentStickers,
    powerSaveMode, enterToSend, screenProtection, quickTemplates, chatSoundTones,
    hiddenVaultChatIds, vaultPasscode, savedAccounts, deviceSessionId, aiSettings, appLang,
    clearVoiceConfig, installedPackIds, installedEmojiPackIds, recentCustomEmojis,
    recentEmojis, recentMixedEmojis, recentGifs, lastWheelSpinAt,
    customToastEnabled, toastPosition,
  ]);

  useEffect(() => {
    const flushPrefs = () => {
      if (prefsPersistTimerRef.current) {
        clearTimeout(prefsPersistTimerRef.current);
        prefsPersistTimerRef.current = null;
        try {
          if (prefsSnapshotRef.current) localStorage.setItem(PREFS_STORAGE_KEY, prefsSnapshotRef.current);
        } catch {}
      }
    };
    window.addEventListener('beforeunload', flushPrefs);
    return () => {
      window.removeEventListener('beforeunload', flushPrefs);
      flushPrefs();
    };
  }, []);

  // Sync overlay notification settings with Electron main process
  useEffect(() => {
    desktopBridge.setToastConfig({ customOverlay: customToastEnabled, position: toastPosition });
  }, [customToastEnabled, toastPosition]);

  // Subscribe to Telegram/Android-style Auto-Updater state from Electron main process
  useEffect(() => {
    const syncAndMaybePrompt = (st: DesktopUpdateState | null) => {
      if (!st) return;
      setUpdateState(st);
      if (st.availableVersion && (st.status === 'available' || st.status === 'downloaded')) {
        let dismissed = '';
        try { dismissed = localStorage.getItem('nc_dismissed_desktop_ver') || ''; } catch {}
        if (dismissed !== st.availableVersion && promptedUpdateVerRef.current !== st.availableVersion) {
          promptedUpdateVerRef.current = st.availableVersion;
          setUpdateModalOpen(true);
        }
      }
    };
    desktopBridge.getUpdateState().then(syncAndMaybePrompt);
    const offUpdate = desktopBridge.onUpdateState(syncAndMaybePrompt);
    return () => offUpdate();
  }, []);

  // Instant update ping via RTDB app_config/desktop_update (zero-delay push trigger)
  useEffect(() => {
    if (!authUser?.uid) return;
    const updRef = ref(rtdb, 'app_config/desktop_update');
    return onValue(updRef, (snap) => {
      const val = snap.val();
      if (val && typeof val === 'object' && val.version) {
        desktopBridge.checkForUpdates(true).catch(() => {});
      }
    });
  }, [authUser?.uid]);

  // Sync theme to Electron + C++17 DWM Chrome
  useEffect(() => {
    desktopBridge.setTheme(appThemeKey);
  }, [appThemeKey]);

  // Sync Win32 Hardware Screen Protection (WDA_EXCLUDEFROMCAPTURE / WDA_MONITOR fallback) & lock state
  useEffect(() => {
    desktopBridge.setScreenProtection(screenProtection || isLockedByPin);
    desktopBridge.setPinLocked(isLockedByPin);
  }, [screenProtection, isLockedByPin]);

  // Listen to C++17 AFK / DND / OpenChat desktop events
  useEffect(() => {
    const offIdle = desktopBridge.onIdleChange((ev) => {
      setIsAfk(Boolean(ev.isAfk));
      if (authUser?.uid) {
        update(ref(rtdb, `users/${authUser.uid}`), {
          online: !ev.isAfk,
          lastSeen: Date.now(),
        }).catch(() => {});
      }
    });
    const offDnd = desktopBridge.onDndChange((ev) => {
      setSystemDndBusy(Boolean(ev.busy));
    });
    const offOpen = desktopBridge.onOpenChat((payload) => {
      const targetChatId = typeof payload === 'string' ? payload : payload?.chatId || '';
      const targetMsgId = typeof payload === 'object' && payload ? payload.msgId || '' : '';
      if (targetChatId) navigateToMessage(targetChatId, targetMsgId);
    });
    const offReply = desktopBridge.onQuickReply(async ({ chatId, text }) => {
      const curMe = meRef.current;
      const clean = String(text || '').trim();
      if (!curMe?.uid || !chatId || !clean) return;
      const chatObj = chatsRef.current.find((c) => c.id === chatId);
      const now = Date.now();
      const payload: any = {
        uid: curMe.uid,
        author: chatObj?.type === 'channel' ? (chatObj.name || curMe.nick) : curMe.nick,
        text: clean,
        at: now,
        views: { [curMe.uid]: now },
      };
      if (curMe.prefix) {
        payload.prefix = curMe.prefix;
        payload.prefixStyle = curMe.prefixStyle || 'gold';
        if (curMe.prefixSound) {
          payload.prefixSound = curMe.prefixSound;
          payload.prefixSoundName = curMe.prefixSoundName || '';
        }
      }
      try {
        const msgRef = push(ref(rtdb, `messages/${chatId}`));
        await set(msgRef, payload);
        await update(ref(rtdb, `chats/${chatId}`), {
          lastMsg: clean,
          lastMsgAt: now,
          lastMsgId: msgRef.key || '',
          lastMsgUid: curMe.uid,
          lastMsgSilent: false,
        });
        setUnreadMap((prev) => (prev[chatId] ? { ...prev, [chatId]: 0 } : prev));
      } catch {}
    });
    const offSess = desktopBridge.onSessionChange((ev) => {
      if (ev.locked && pinCodeRef.current) {
        setIsLockedByPin(true);
      }
    });
    const offPwr = desktopBridge.onPowerChange((ev) => {
      if (ev.state === 'resume') {
        if (authUser?.uid) {
          update(ref(rtdb, `users/${authUser.uid}`), { online: true, lastSeen: Date.now() }).catch(() => {});
        }
        desktopBridge.checkForUpdates(true).catch(() => {});
      }
    });
    return () => {
      offIdle();
      offDnd();
      offOpen();
      offReply();
      offSess();
      offPwr();
    };
  }, [authUser?.uid]);

  // Sync total unread count to Windows Taskbar Badge & Tray Tooltip
  useEffect(() => {
    const total = chats.reduce((acc, c) => {
      if (archivedChatIds.includes(c.id) || mutedChatIds.includes(c.id)) return acc;
      const u = c.unread || (markedUnreadIds.includes(c.id) ? 1 : 0);
      return acc + u;
    }, 0);
    desktopBridge.setUnread(total);
  }, [chats, archivedChatIds, mutedChatIds, markedUnreadIds]);

  const setAppTheme = (key: AppThemeKey) => {
    setAppThemeKeyState(key);
    localStorage.setItem(THEME_STORAGE_KEY, key);
  };

  const appTheme = LIQUID_THEMES[appThemeKey] || LIQUID_THEMES.dark;

  const setActiveChatId = (chatId: string | null) => {
    activeChatIdRef.current = chatId;
    setActiveChatIdState(chatId);
    if (chatId) {
      setMarkedUnreadIds((prev) => (prev.includes(chatId) ? prev.filter((id) => id !== chatId) : prev));
      setUnreadMap((prev) => (prev[chatId] ? { ...prev, [chatId]: 0 } : prev));
      setChats((prev) => prev.map((c) => (c.id === chatId && c.unread ? { ...c, unread: 0 } : c)));
    }
  };

  const navigateToMessage = (chatId: string, msgId = '') => {
    if (!chatId) return;
    setActiveChatId(chatId);
    setPendingJumpTarget({ chatId, msgId: msgId || '', nonce: Date.now() + Math.random() });
  };

  const clearPendingJumpTarget = (nonce?: number) => {
    setPendingJumpTarget((cur) => {
      if (!cur) return null;
      if (nonce !== undefined && cur.nonce !== nonce) return cur;
      return null;
    });
  };

  const showToast = (title: string, body?: string, type: 'info' | 'success' | 'error' = 'info', nav?: { chatId?: string; msgId?: string }) => {
    const id = Date.now() + Math.random();
    setToastState({ id, title, body, type, chatId: nav?.chatId, msgId: nav?.msgId });
    setTimeout(() => {
      setToastState((prev) => (prev && prev.id === id ? null : prev));
    }, 3400);
  };

  const showDialog = (cfg: DialogConfig) => {
    setDialogState({
      title: cfg.title,
      message: cfg.message,
      buttons: cfg.buttons && cfg.buttons.length > 0 ? cfg.buttons : [{ text: 'Понятно', style: 'default' }],
    });
  };

  const dismissDialog = () => setDialogState(null);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setAuthUser(u);
      setLoadingAuth(false);
      if (u) {
        update(ref(rtdb, `users/${u.uid}`), { online: true, lastSeen: Date.now() }).catch(() => {});
      } else {
        setMe(null);
        setChats([]);
      }
    });
    return unsub;
  }, []);

  // Offline / window unload mark offline cleanly
  useEffect(() => {
    const handleUnload = () => {
      if (authUser?.uid) {
        update(ref(rtdb, `users/${authUser.uid}`), { online: false, lastSeen: Date.now() }).catch(() => {});
      }
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, [authUser?.uid]);

  // Custom Emojis Resolver
  useEffect(() => {
    if (!authUser) {
      setCustomEmojiMap({});
      return;
    }
    const ceRef = ref(rtdb, 'custom_emoji_packs');
    return onValue(ceRef, (snap) => {
      const val = snap.val() || {};
      const nextMap: Record<string, string> = {};
      Object.keys(val).forEach((pid) => {
        const pack = val[pid];
        if (!pack || typeof pack !== 'object') return;
        const items = toArray<any>(pack.items);
        items.forEach((it, idx) => {
          if (it && it.url) {
            const itemId = it.id !== undefined ? String(it.id) : String(idx);
            nextMap[`${pid}:${itemId}`] = it.url;
          }
        });
      });
      setCustomEmojiMap(nextMap);
    });
  }, [authUser?.uid]);

  // Subscribe to Users, Chats, Friend Requests, Stories
  useEffect(() => {
    if (!authUser) return;
    const uid = authUser.uid;
    const bootKey = `nc_desktop_boot_v32_${uid}`;

    // Instant 0ms cold-start hydration from localStorage before RTDB responds
    try {
      const rawCache = localStorage.getItem(bootKey);
      if (rawCache && !chatsInitializedRef.current) {
        const parsed = JSON.parse(rawCache);
        if (parsed?.me && !meRef.current) setMe(parsed.me);
        if (parsed?.users && typeof parsed.users === 'object') {
          setUsersMap((prev) => (Object.keys(prev).length > 0 ? prev : parsed.users));
        }
        if (Array.isArray(parsed?.chats) && parsed.chats.length > 0) {
          setChats((prev) => (prev.length > 0 ? prev : parsed.chats));
        }
      }
    } catch {}

    const unsubMe = onValue(ref(rtdb, `users/${uid}`), (snap) => {
      const val = snap.val();
      if (val) setMe(normalizeUser(uid, val));
      else {
        setMe(
          normalizeUser(uid, {
            uid,
            email: authUser.email || '',
            nick: (authUser.email || uid.slice(0, 8)).split('@')[0],
          })
        );
      }
    });

    const unsubUsers = onValue(ref(rtdb, 'users'), (snap) => {
      const val = snap.val() || {};
      const next: Record<string, UserProfile> = {};
      Object.keys(val).forEach((k) => {
        if (val[k] && typeof val[k] === 'object') next[k] = normalizeUser(k, val[k]);
      });
      setUsersMap(next);
    });

    chatsInitializedRef.current = false;
    prevLastMsgAtRef.current = {};
    prevLastMsgTextRef.current = {};

    const unsubChats = onValue(ref(rtdb, 'chats'), (snap) => {
      const val = snap.val() || {};
      const list: ChatItem[] = [];
      const newUnreads: Record<string, number> = {};
      const isInitial = !chatsInitializedRef.current;

      Object.keys(val).forEach((cid) => {
        const raw = val[cid];
        if (!raw || typeof raw !== 'object') return;
        const members = toArray<string>(raw.members);
        if (members.includes(uid) || cid === `aihub_${uid}`) {
          const msgAt = toMs(raw.lastMsgAt || raw.createdAt);
          const prevAt = prevLastMsgAtRef.current[cid] || 0;
          const cleanBody = String(raw.lastMsg || 'Новое сообщение').replace(/<[^>]+>/g, '').trim();
          const prevText = prevLastMsgTextRef.current[cid] || '';
          const hasNewMsg = msgAt > prevAt || (cleanBody !== '' && cleanBody !== prevText);

          if (!isInitial && hasNewMsg && raw.lastMsgUid !== uid) {
            if (cid !== activeChatIdRef.current) {
              newUnreads[cid] = (newUnreads[cid] || 0) + 1;
              const myNickLower = (meRef.current?.nickLower || meRef.current?.nick || '').toLowerCase();
              const mentionList = toArray<string>(raw.lastMsgMentionUids);
              const mentionedMe =
                mentionList.includes(uid) ||
                raw.lastMsgReplyToUid === uid ||
                (!!myNickLower && cleanBody.toLowerCase().includes(`@${myNickLower}`));
              if (mentionedMe) {
                setUnreadMentionsMap((prev) => ({ ...prev, [cid]: (prev[cid] || 0) + 1 }));
              }
            }
            const otherUid = raw.type === 'dm' ? members.find((m) => m !== uid) : undefined;
            const partner = otherUid ? usersMapRef.current[otherUid] : undefined;
            const title = partner?.nick || (otherUid ? raw[`${otherUid}_nick`] : '') || raw.name || 'Новое сообщение';
            const isMuted = mutedChatIdsRef.current.includes(cid);
            const isSilent = raw.lastMsgSilent === true;
            const notifyAvatar = partner?.avatar || raw.avatar || '';
            const notifyText = cleanBody.replace(/\[ce:[^\]]+\]/g, '✨');
            if (!isMuted && !isSilent) {
              desktopBridge.isFocused().then(async (focused) => {
                if (cid !== activeChatIdRef.current || !focused) {
                  let targetMsgId = raw.lastMsgId ? String(raw.lastMsgId) : '';
                  if (!targetMsgId) {
                    try {
                      const lastSnap = await get(query(ref(rtdb, `messages/${cid}`), limitToLast(1)));
                      const lastVal = lastSnap.val();
                      if (lastVal && typeof lastVal === 'object') {
                        targetMsgId = Object.keys(lastVal)[0] || '';
                      }
                    } catch {}
                  }
                  const tone = chatSoundTonesRef.current[cid] || 'default';
                  soundEngine.playMessageTone(tone);
                  desktopBridge.notify(title, notifyText, cid, false, notifyAvatar, false, targetMsgId);
                }
              });
            }
          }

          prevLastMsgAtRef.current[cid] = msgAt;
          prevLastMsgTextRef.current[cid] = cleanBody;
          list.push({ ...raw, id: cid, type: raw.type || 'dm', members, lastMsgAt: msgAt });
        }
      });

      chatsInitializedRef.current = true;
      desktopBridge.cacheChats(list);

      const persistDesktopBootCache = (sortedChats: ChatItem[]) => {
        if (bootCacheTimerRef.current) clearTimeout(bootCacheTimerRef.current);
        bootCacheTimerRef.current = setTimeout(() => {
          try {
            const topChats = sortedChats.slice(0, 80).map((c) => ({
              id: c.id,
              type: c.type,
              name: c.name || '',
              avatar: typeof c.avatar === 'string' && c.avatar.length < 24000 ? c.avatar : '',
              members: c.members,
              lastMsg: String(c.lastMsg || '').slice(0, 180),
              lastMsgAt: c.lastMsgAt || 0,
              lastMsgUid: c.lastMsgUid || '',
              unread: c.unread || 0,
              topicsEnabled: !!c.topicsEnabled,
            }));
            const relevantUsers: Record<string, any> = {};
            topChats.forEach((c) => {
              (c.members || []).slice(0, 6).forEach((mUid) => {
                const u = usersMapRef.current[mUid];
                if (u && !relevantUsers[mUid]) {
                  relevantUsers[mUid] = {
                    ...u,
                    avatar: u.avatar && u.avatar.length < 24000 ? u.avatar : '',
                    ava: u.ava && u.ava.length < 24000 ? u.ava : '',
                    avatarHistory: [],
                  };
                }
              });
            });
            localStorage.setItem(
              bootKey,
              JSON.stringify({
                me: meRef.current
                  ? {
                      ...meRef.current,
                      avatar: meRef.current.avatar && meRef.current.avatar.length < 32000 ? meRef.current.avatar : '',
                      ava: meRef.current.ava && meRef.current.ava.length < 32000 ? meRef.current.ava : '',
                      avatarHistory: [],
                    }
                  : null,
                chats: topChats,
                users: relevantUsers,
              })
            );
          } catch {}
        }, 1200);
      };

      if (Object.keys(newUnreads).length > 0) {
        setUnreadMap((prev) => {
          const merged = { ...prev };
          Object.keys(newUnreads).forEach((cid) => {
            merged[cid] = (merged[cid] || 0) + newUnreads[cid];
          });
          const sorted = list.map((c) => ({ ...c, unread: merged[c.id] || 0 })).sort((a, b) => (b.lastMsgAt || 0) - (a.lastMsgAt || 0));
          setChats(sorted);
          persistDesktopBootCache(sorted);
          return merged;
        });
      } else {
        setUnreadMap((prev) => {
          const sorted = list.map((c) => ({ ...c, unread: prev[c.id] || 0 })).sort((a, b) => (b.lastMsgAt || 0) - (a.lastMsgAt || 0));
          setChats(sorted);
          persistDesktopBootCache(sorted);
          return prev;
        });
      }
    });

    reqsInitializedRef.current = false;
    prevReqIdsRef.current = new Set();
    const unsubReqs = onValue(ref(rtdb, 'friend_requests'), (snap) => {
      const val = snap.val() || {};
      const incoming: FriendRequestItem[] = [];
      const outgoing: FriendRequestItem[] = [];
      const isInitial = !reqsInitializedRef.current;

      Object.keys(val).forEach((rid) => {
        const raw = val[rid];
        if (!raw || typeof raw !== 'object') return;
        const item: FriendRequestItem = {
          id: rid,
          from: raw.from || '',
          fromNick: raw.fromNick || '',
          to: raw.to || '',
          toNick: raw.toNick || '',
          at: toMs(raw.at || raw.createdAt),
        };
        if (item.to === uid) {
          incoming.push(item);
          if (!isInitial && !prevReqIdsRef.current.has(rid)) {
            const senderObj = usersMapRef.current[item.from];
            const senderNick = senderObj?.nick || item.fromNick || 'Пользователь';
            desktopBridge.notify('Новая заявка в друзья', `${senderNick} хочет добавить вас в друзья`, '', false, senderObj?.avatar || '');
          }
          prevReqIdsRef.current.add(rid);
        } else if (item.from === uid) {
          outgoing.push(item);
        }
      });

      reqsInitializedRef.current = true;
      incoming.sort((a, b) => (b.at || 0) - (a.at || 0));
      setIncomingRequests(incoming);
      setOutgoingRequests(outgoing);
    });

    const unsubStories = onValue(ref(rtdb, 'stories'), (snap) => {
      const val = snap.val() || {};
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const active: StoryItem[] = Object.keys(val)
        .map((sid) => {
          const s = val[sid];
          if (!s || typeof s !== 'object') return null;
          return {
            id: sid,
            uid: s.uid || '',
            nick: s.nick || 'Пользователь',
            avatar: s.avatar || '',
            imageUrl: s.imageUrl || '',
            caption: s.caption || '',
            createdAt: toMs(s.createdAt),
            views: s.views || {},
          } as StoryItem;
        })
        .filter((s): s is StoryItem => !!s && !!s.imageUrl && s.createdAt > cutoff)
        .sort((a, b) => b.createdAt - a.createdAt);
      setStories(active);
    });

    return () => {
      unsubMe();
      unsubUsers();
      unsubChats();
      unsubReqs();
      unsubStories();
    };
  }, [authUser]);

  // Register device session & saved accounts (up to 3)
  useEffect(() => {
    if (!me?.uid) return;
    const email = me.email || authUser?.email || '';
    if (email) {
      setSavedAccounts((prev) => {
        const existing = prev.find((a) => a.uid === me.uid);
        const entry: SavedAccountEntry = {
          uid: me.uid,
          email,
          nick: me.nick,
          avatar: me.avatar || '',
          savedPass: lastAuthPassRef.current || existing?.savedPass || '',
        };
        return [entry, ...prev.filter((a) => a.uid !== me.uid)].slice(0, 3);
      });
    }
    if (deviceSessionId) {
      set(ref(rtdb, `users/${me.uid}/sessions/${deviceSessionId}`), {
        id: deviceSessionId,
        device: 'Windows PC · NonsenseChat Desktop v3.2.0',
        lastActive: Date.now(),
      }).catch(() => {});
    }
  }, [me?.uid, me?.nick, me?.avatar, deviceSessionId]);

  // HTML5 Global Audio Player listeners
  useEffect(() => {
    const audio = new Audio();
    audioElemRef.current = audio;

    const onTimeUpdate = () => {
      if (audio.duration > 0) {
        setGlobalAudioProgress(Math.min(1, audio.currentTime / audio.duration));
      }
    };
    const onEnded = () => {
      const q = audioQueueRef.current;
      setGlobalAudioTrack((cur) => {
        if (!cur) return null;
        const idx = q.findIndex((t) => t.id === cur.id);
        if (idx >= 0 && idx + 1 < q.length) {
          const nextTrack = q[idx + 1];
          audio.src = nextTrack.audioUrl;
          audio.playbackRate = globalAudioSpeed;
          audio.play().catch(() => {});
          setGlobalAudioPlaying(true);
          setGlobalAudioProgress(0);
          return nextTrack;
        }
        setGlobalAudioPlaying(false);
        setGlobalAudioProgress(0);
        return cur;
      });
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
    };
  }, []);

  const playGlobalAudio = (track: GlobalAudioTrack, queue?: GlobalAudioTrack[]) => {
    if (!track?.audioUrl || !audioElemRef.current) return;
    audioQueueRef.current = queue && queue.length > 0 ? queue : [track];
    setGlobalAudioTrack(track);
    setGlobalAudioPlaying(true);
    setGlobalAudioProgress(0);
    audioElemRef.current.src = track.audioUrl;
    audioElemRef.current.playbackRate = globalAudioSpeed;
    audioElemRef.current.play().catch(() => {});
  };

  const toggleGlobalAudioPause = () => {
    if (!globalAudioTrack || !audioElemRef.current) return;
    if (globalAudioPlaying) {
      audioElemRef.current.pause();
      setGlobalAudioPlaying(false);
    } else {
      audioElemRef.current.playbackRate = globalAudioSpeed;
      audioElemRef.current.play().catch(() => {});
      setGlobalAudioPlaying(true);
    }
  };

  const closeGlobalAudio = () => {
    audioElemRef.current?.pause();
    setGlobalAudioPlaying(false);
    setGlobalAudioTrack(null);
    setGlobalAudioProgress(0);
  };

  const cycleGlobalAudioSpeed = () => {
    const next: 1 | 1.5 | 2 = globalAudioSpeed === 1 ? 1.5 : globalAudioSpeed === 1.5 ? 2 : 1;
    setGlobalAudioSpeed(next);
    if (audioElemRef.current) audioElemRef.current.playbackRate = next;
  };

  const seekGlobalAudio = (ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    setGlobalAudioProgress(clamped);
    if (audioElemRef.current && audioElemRef.current.duration > 0) {
      audioElemRef.current.currentTime = audioElemRef.current.duration * clamped;
    }
  };

  // Actions
  const toggleIdInList = (setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const togglePinChat = (chatId: string) => toggleIdInList(setPinnedChatIds, chatId);
  const toggleMuteChat = (chatId: string) => toggleIdInList(setMutedChatIds, chatId);
  const toggleArchiveChat = (chatId: string) => toggleIdInList(setArchivedChatIds, chatId);
  const toggleMarkUnread = (chatId: string) => toggleIdInList(setMarkedUnreadIds, chatId);

  const setDraft = (chatId: string, text: string) => {
    setDrafts((prev) => {
      if (!text.trim()) {
        if (!(chatId in prev)) return prev;
        const next = { ...prev };
        delete next[chatId];
        return next;
      }
      if (prev[chatId] === text) return prev;
      return { ...prev, [chatId]: text };
    });
  };

  const createCustomFolder = (name: string, icon: string, chatIds: string[]) => {
    const clean = name.trim();
    if (!clean) return;
    setCustomFolders((prev) => [...prev, { id: `fld_${Date.now()}`, name: clean, icon: icon || '📁', chatIds }]);
  };

  const updateCustomFolder = (id: string, patch: Partial<CustomFolder>) => {
    setCustomFolders((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const deleteCustomFolder = (id: string) => {
    setCustomFolders((prev) => prev.filter((f) => f.id !== id));
  };

  const toggleChatInFolder = (folderId: string, chatId: string) => {
    setCustomFolders((prev) =>
      prev.map((f) => {
        if (f.id !== folderId) return f;
        const exists = f.chatIds.includes(chatId);
        return { ...f, chatIds: exists ? f.chatIds.filter((c) => c !== chatId) : [...f.chatIds, chatId] };
      })
    );
  };

  const setChatWallpaper = (wp: ChatWallpaperKey) => setChatWallpaperState(wp);
  const setChatFontSize = (size: number) => setChatFontSizeState(Math.max(12, Math.min(20, Math.round(size))));
  const setPinCode = (pin: string) => {
    setPinCodeState(pin);
    if (!pin) setIsLockedByPin(false);
  };
  const unlockWithPin = (entered: string) => {
    if (!pinCode || entered === pinCode) {
      setIsLockedByPin(false);
      return true;
    }
    return false;
  };
  const lockNow = () => {
    if (pinCode) setIsLockedByPin(true);
  };

  const publishStory = async (imageDataUrl: string, caption: string) => {
    if (!me) return;
    const optimized = await desktopBridge.optimizeImage(imageDataUrl, 'story');
    const storyRef = push(ref(rtdb, 'stories'));
    await set(storyRef, {
      uid: me.uid,
      nick: me.nick,
      avatar: me.avatar || '',
      imageUrl: optimized,
      caption: caption.trim(),
      createdAt: Date.now(),
      views: { [me.uid]: true },
    });
  };

  const markStoryViewed = async (storyId: string) => {
    if (!me || !storyId) return;
    await update(ref(rtdb, `stories/${storyId}/views`), { [me.uid]: true }).catch(() => {});
  };

  const setPersonalNote = (targetUid: string, note: string) => {
    setPersonalNotes((prev) => {
      if (!note.trim()) {
        const next = { ...prev };
        delete next[targetUid];
        return next;
      }
      return { ...prev, [targetUid]: note };
    });
  };

  const toggleFavoriteSticker = (url: string) => {
    if (!url) return;
    setFavoriteStickers((prev) => (prev.includes(url) ? prev.filter((u) => u !== url) : [url, ...prev]));
  };

  const pushRecentSticker = (url: string) => {
    if (!url) return;
    setRecentStickers((prev) => [url, ...prev.filter((u) => u !== url)].slice(0, 24));
  };

  const markAllChatsRead = () => {
    setUnreadMap({});
    setUnreadMentionsMap({});
    setMarkedUnreadIds([]);
    setChats((prev) => prev.map((c) => (c.unread ? { ...c, unread: 0 } : c)));
  };

  const clearChatMentions = (chatId: string) => {
    if (!chatId) return;
    setUnreadMentionsMap((prev) => {
      if (!prev[chatId]) return prev;
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
  };

  const toggleBlockUser = async (targetUid: string) => {
    if (!me || !targetUid) return;
    const cur = me.blockedUids || [];
    const next = cur.includes(targetUid) ? cur.filter((u) => u !== targetUid) : [...cur, targetUid];
    await update(ref(rtdb, `users/${me.uid}`), { blockedUids: next });
  };

  const setPrivacyLastSeen = async (mode: 'everybody' | 'contacts' | 'nobody') => {
    if (!me) return;
    await update(ref(rtdb, `users/${me.uid}`), { privacyLastSeen: mode });
  };

  const startCall = (peer: { uid: string; nick: string; avatar?: string; isVideo: boolean; chatId?: string }) => {
    setActiveCallPeer(peer);
  };
  const endActiveCallTrigger = () => setActiveCallPeer(null);

  const startGroupCall = (opts: { chatId: string; chatName: string; avatar?: string; initialVideo?: boolean }) => {
    setActiveGroupCall({ ...opts, _reqAt: Date.now() });
  };
  const endGroupCallTrigger = () => setActiveGroupCall(null);

  const setPowerSaveMode = (val: boolean) => setPowerSaveModeState(val);
  const setEnterToSend = (val: boolean) => setEnterToSendState(val);
  const setScreenProtection = (val: boolean) => setScreenProtectionState(val);

  const saveQuickTemplate = (cmd: string, text: string) => {
    const cleanCmd = cmd.trim().replace(/^\/+/, '').toLowerCase();
    const cleanTxt = text.trim();
    if (!cleanCmd || !cleanTxt) return;
    setQuickTemplates((prev) => [
      { id: `tpl_${Date.now()}`, cmd: cleanCmd, text: cleanTxt },
      ...prev.filter((t) => t.cmd !== cleanCmd),
    ]);
  };
  const deleteQuickTemplate = (id: string) => setQuickTemplates((prev) => prev.filter((t) => t.id !== id));

  const setChatSoundTone = (chatId: string, tone: string) => setChatSoundTones((prev) => ({ ...prev, [chatId]: tone }));
  const toggleVaultChat = (chatId: string) => toggleIdInList(setHiddenVaultChatIds, chatId);
  const setVaultPasscode = (code: string) => { if (code.trim()) setVaultPasscodeState(code.trim()); };

  const switchSavedAccount = async (acc: SavedAccountEntry) => {
    if (!acc.email || !acc.savedPass) throw new Error('Для этого аккаунта требуется повторный ввод пароля');
    lastAuthPassRef.current = acc.savedPass;
    await signInWithEmailAndPassword(auth, acc.email, acc.savedPass);
  };
  const removeSavedAccount = (uid: string) => setSavedAccounts((prev) => prev.filter((a) => a.uid !== uid));

  const joinChatByInvite = async (inviteRaw: string) => {
    if (!me) throw new Error('Войдите в аккаунт');
    const code = inviteRaw.trim().replace(/^https?:\/\/[^/]+\/join\//i, '').replace(/^nonsensechat:\/\/join\//i, '').trim();
    if (!code) throw new Error('Введите код приглашения');
    const invSnap = await get(ref(rtdb, `chat_invites/${code}`));
    const inv = invSnap.val();
    if (!inv || !inv.chatId) throw new Error('Приглашение не найдено или устарело');
    if (inv.expiresAt && Date.now() > inv.expiresAt) throw new Error('Срок действия ссылки истёк');
    const used = Number(inv.usedCount) || 0;
    if (inv.maxUses && inv.maxUses > 0 && used >= inv.maxUses) throw new Error('Лимит вступлений исчерпан');

    const chatSnap = await get(ref(rtdb, `chats/${inv.chatId}`));
    const chatVal = chatSnap.val();
    if (!chatVal) throw new Error('Чат не найден');
    const curMembers = toArray<string>(chatVal.members);
    if (curMembers.includes(me.uid)) return { joined: true, chat: { ...chatVal, id: inv.chatId, members: curMembers } };

    if (inv.requireApproval) {
      await set(ref(rtdb, `chats/${inv.chatId}/joinRequests/${me.uid}`), {
        uid: me.uid, nick: me.nick, avatar: me.avatar || '', at: Date.now(), inviteCode: code,
      });
      return { joined: false, pending: true };
    }
    const nextMembers = [...curMembers, me.uid];
    await update(ref(rtdb, `chats/${inv.chatId}`), { members: nextMembers });
    await update(ref(rtdb, `chat_invites/${code}`), { usedCount: used + 1 });
    return { joined: true, chat: { ...chatVal, id: inv.chatId, members: nextMembers } };
  };

  const unlockPaidPostWithPirozhki = async (chatId: string, msgId: string, authorUid: string, cost: number) => {
    if (!me) throw new Error('Войдите в аккаунт');
    const amt = Math.max(1, Math.floor(cost));
    const myBal = me.pirozhki || 0;
    if (myBal < amt) throw new Error(`Нужно ${amt} 🥟 (у вас ${myBal} 🥟)`);
    await update(ref(rtdb, `users/${me.uid}`), { pirozhki: myBal - amt });
    if (authorUid && authorUid !== me.uid) {
      const aSnap = await get(ref(rtdb, `users/${authorUid}/pirozhki`));
      const aBal = parseInt(String(aSnap.val() ?? 0), 10) || 0;
      await update(ref(rtdb, `users/${authorUid}`), { pirozhki: aBal + amt });
    }
    await update(ref(rtdb, `messages/${chatId}/${msgId}/unlockedBy`), { [me.uid]: true });
  };

  const boostChannelWithPirozhki = async (chatId: string, cost = 25) => {
    if (!me) throw new Error('Войдите в аккаунт');
    const myBal = me.pirozhki || 0;
    if (myBal < cost) throw new Error(`Для буста нужно ${cost} 🥟 (у вас ${myBal} 🥟)`);
    await update(ref(rtdb, `users/${me.uid}`), { pirozhki: myBal - cost });
    const cSnap = await get(ref(rtdb, `chats/${chatId}/boostCount`));
    const prevBoosts = parseInt(String(cSnap.val() ?? 0), 10) || 0;
    await update(ref(rtdb, `chats/${chatId}`), {
      boostCount: prevBoosts + 1,
      [`boosters/${me.uid}`]: (Number(chats.find((c) => c.id === chatId)?.boosters?.[me.uid]) || 0) + 1,
    });
  };

  const setAiSettings = (next: AiHubSettings) => setAiSettingsState(next);
  const setAppLang = (lang: AppLangKey) => setAppLangState(lang);
  const setClearVoiceConfig = (cfg: ClearVoiceConfig) => setClearVoiceConfigState(cfg);

  const toggleInstallStickerPack = (packId: string) => {
    if (!packId) return;
    setInstalledPackIds((prev) => (prev.includes(packId) ? prev.filter((id) => id !== packId) : [packId, ...prev]));
  };
  const toggleInstallEmojiPack = (packId: string) => {
    if (!packId) return;
    setInstalledEmojiPackIds((prev) => (prev.includes(packId) ? prev.filter((id) => id !== packId) : [packId, ...prev]));
  };
  const pushRecentCustomEmoji = (token: string) => {
    if (!token) return;
    setRecentCustomEmojis((prev) => [token, ...prev.filter((t) => t !== token)].slice(0, 32));
    setRecentMixedEmojis((prev) => [token, ...prev.filter((t) => t !== token)].slice(0, 42));
  };
  const pushRecentEmoji = (emoji: string) => {
    if (!emoji) return;
    setRecentEmojis((prev) => [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 32));
    setRecentMixedEmojis((prev) => [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 42));
  };
  const pushRecentGif = (url: string) => {
    if (!url) return;
    setRecentGifs((prev) => [url, ...prev.filter((g) => g !== url)].slice(0, 24));
  };

  const claimDailyWheelBonus = async (amount: number) => {
    if (!me) throw new Error('Войдите в аккаунт');
    const now = Date.now();
    if (now - lastWheelSpinAt < 24 * 60 * 60 * 1000) throw new Error('Колесо Фортуны доступно раз в 24 часа');
    const amt = Math.max(1, Math.floor(amount));
    await update(ref(rtdb, `users/${me.uid}`), { pirozhki: (me.pirozhki || 0) + amt });
    await set(ref(rtdb, `users/${me.uid}/pirozhki_history/${now}`), {
      amount: amt,
      timestamp: now,
      type: 'daily_wheel',
      note: `🎡 Колесо Фортуны Супераппа (+${amt} 🥟)`,
    });
    setLastWheelSpinAt(now);
  };

  const grantPirozhkiToUser = async (targetUid: string, amount: number) => {
    if (!me || me.uid !== CREATOR_UID) throw new Error('Доступно только Создателю');
    const cleanUid = targetUid.trim() || me.uid;
    const amt = Math.max(1, Math.min(1000000, Math.floor(amount)));
    const snap = await get(ref(rtdb, `users/${cleanUid}/pirozhki`));
    const curBal = parseInt(String(snap.val() ?? 0), 10) || 0;
    const now = Date.now();
    await update(ref(rtdb, `users/${cleanUid}`), { pirozhki: curBal + amt });
    await set(ref(rtdb, `users/${cleanUid}/pirozhki_history/${now}`), {
      amount: amt,
      timestamp: now,
      type: 'creator_grant',
      note: `⚡ Начислено Создателем @${me.nick}`,
    });
  };

  const creatorAddFriendDirect = async (uidOrNick: string): Promise<ChatItem | null> => {
    if (!me || me.uid !== CREATOR_UID) throw new Error('Доступно только Создателю');
    return addFriendByNick(uidOrNick);
  };

  const removeMyPrefix = async () => {
    if (!me) return;
    await update(ref(rtdb, `users/${me.uid}`), { prefix: '', prefixStyle: 'gold', prefixSound: '', prefixSoundName: '' });
  };

  const callAiHubProvider = async (
    prompt: string,
    opts?: { providerOverride?: string; maxChars?: number; systemOverride?: string }
  ): Promise<string> => {
    const rawProv = (opts?.providerOverride || aiSettings.activeProvider || 'gemini').toLowerCase();
    const prov = rawProv === 'ai' ? aiSettings.activeProvider : rawProv === 'gpt' ? 'openai' : rawProv;
    const maxChars = opts?.maxChars || 1500;
    const sysInstruction = opts?.systemOverride || aiSettings.systemPrompt || DEFAULT_AI_HUB_SETTINGS.systemPrompt;
    const temp = aiSettings.temperature ?? 0.7;

    if (prov === 'gemini' && aiSettings.geminiKey.trim()) {
      const model = aiSettings.geminiModel || 'gemini-1.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(aiSettings.geminiKey.trim())}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysInstruction }] },
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: temp, maxOutputTokens: maxChars <= 250 ? 140 : 700 },
        }),
      });
      if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
      const json = await resp.json();
      const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (txt) return txt.trim();
    }

    if (prov === 'claude' && aiSettings.claudeKey.trim()) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': aiSettings.claudeKey.trim(),
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: aiSettings.claudeModel || 'claude-3-5-haiku-20241022',
          max_tokens: maxChars <= 250 ? 140 : 700,
          system: sysInstruction,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!resp.ok) throw new Error(`Claude HTTP ${resp.status}`);
      const json = await resp.json();
      const txt = json?.content?.[0]?.text;
      if (txt) return txt.trim();
    }

    if (
      (prov === 'grok' && aiSettings.grokKey.trim()) ||
      (prov === 'openai' && aiSettings.openaiKey.trim()) ||
      (prov === 'deepseek' && aiSettings.deepseekKey.trim()) ||
      (prov === 'openrouter' && aiSettings.openrouterKey.trim()) ||
      (prov === 'custom' && aiSettings.customUrl.trim())
    ) {
      let endpoint = 'https://api.openai.com/v1/chat/completions';
      let bearer = aiSettings.openaiKey.trim();
      let model = aiSettings.openaiModel || 'gpt-4o-mini';
      if (prov === 'grok') { endpoint = 'https://api.x.ai/v1/chat/completions'; bearer = aiSettings.grokKey.trim(); model = aiSettings.grokModel || 'grok-beta'; }
      else if (prov === 'deepseek') { endpoint = 'https://api.deepseek.com/chat/completions'; bearer = aiSettings.deepseekKey.trim(); model = aiSettings.deepseekModel || 'deepseek-chat'; }
      else if (prov === 'openrouter') { endpoint = 'https://openrouter.ai/api/v1/chat/completions'; bearer = aiSettings.openrouterKey.trim(); model = aiSettings.openrouterModel || 'google/gemini-2.0-flash-exp:free'; }
      else if (prov === 'custom') { endpoint = `${aiSettings.customUrl.replace(/\/+$/, '')}/chat/completions`; bearer = aiSettings.customKey.trim(); model = aiSettings.customModel || 'llama3'; }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (bearer) headers.Authorization = `Bearer ${bearer}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: sysInstruction }, { role: 'user', content: prompt }],
          temperature: temp,
          max_tokens: maxChars <= 250 ? 140 : 700,
        }),
      });
      if (!resp.ok) throw new Error(`${prov.toUpperCase()} HTTP ${resp.status}`);
      const json = await resp.json();
      const txt = json?.choices?.[0]?.message?.content;
      if (txt) return txt.trim();
    }

    const q = encodeURIComponent(`[${sysInstruction}] ${prompt}`);
    const fallbackResp = await fetch(`https://text.pollinations.ai/${q}`);
    if (fallbackResp.ok) {
      const txt = (await fallbackResp.text()).trim();
      if (txt) return txt.slice(0, maxChars);
    }
    throw new Error('ИИ временно недоступен — укажите API-ключ в настройках ИИ Хаба');
  };

  const openAiHubChat = async (): Promise<ChatItem | null> => {
    if (!me?.uid) return null;
    const chatId = `aihub_${me.uid}`;
    const existing = chats.find((c) => c.id === chatId);
    if (existing) return existing;
    const now = Date.now();
    const obj: any = {
      type: 'ai_hub',
      members: [me.uid],
      name: '🤖 ИИ Хаб',
      desc: 'Персональный ИИ-ассистент NonsenseChat',
      lastMsg: 'Готов к работе! Задайте вопрос или настройте нейросеть ⚙️',
      lastMsgAt: now,
      createdAt: now,
    };
    await set(ref(rtdb, `chats/${chatId}`), obj);
    return { ...obj, id: chatId };
  };

  const resolveEmailByLogin = async (clean: string): Promise<string> => {
    if (clean.includes('@')) return clean;
    const nickLower = clean.replace(/^@+/, '').toLowerCase();
    const unSnap = await get(ref(rtdb, `usernames/${nickLower}`));
    if (unSnap.val()?.email) return unSnap.val().email;
    const allUsersSnap = await get(ref(rtdb, 'users'));
    const allUsers = allUsersSnap.val() || {};
    for (const k of Object.keys(allUsers)) {
      const u = allUsers[k];
      if (u && String(u.nickLower || u.nick || '').toLowerCase() === nickLower && u.email) return u.email;
    }
    throw new Error(`Пользователь @${nickLower} не найден`);
  };

  const loginWithNickOrEmail = async (loginInput: string, password: string) => {
    const clean = loginInput.trim();
    if (!clean) throw new Error('Введите логин или Email');
    const targetEmail = await resolveEmailByLogin(clean);
    lastAuthPassRef.current = password;
    await signInWithEmailAndPassword(auth, targetEmail, password);
  };

  const resetPassword = async (loginInput: string): Promise<string> => {
    const clean = loginInput.trim();
    if (!clean) throw new Error('Введите логин (@username) или Email');
    const targetEmail = await resolveEmailByLogin(clean);
    await sendPasswordResetEmail(auth, targetEmail);
    return targetEmail;
  };

  const registerAccount = async (email: string, nick: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanNick = nick.trim().replace(/^@+/, '');
    const nickLower = cleanNick.toLowerCase();
    if (!cleanEmail.includes('@')) throw new Error('Некорректный Email');
    if (cleanNick.length < 3 || !/^[a-zA-Z0-9_.-]+$/.test(cleanNick)) {
      throw new Error('Юзернейм должен содержать от 3 латинских символов, цифр или _');
    }
    if (password.length < 6) throw new Error('Пароль должен быть не менее 6 символов');
    const checkUn = await get(ref(rtdb, `usernames/${nickLower}`));
    if (checkUn.exists()) throw new Error(`Юзернейм @${cleanNick} уже занят`);

    lastAuthPassRef.current = password;
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    const uid = cred.user.uid;
    const now = Date.now();
    await set(ref(rtdb, `users/${uid}`), {
      uid, nick: cleanNick, nickLower, email: cleanEmail, avatar: '', bio: '',
      online: true, lastSeen: now, createdAt: now, pirozhki: 0,
      steamTheme: 'classic', steamFrame: 'none', unlockedThemes: ['classic'], unlockedFrames: ['none'],
    });
    await set(ref(rtdb, `usernames/${nickLower}`), { email: cleanEmail, uid, nick: cleanNick });
  };

  const logout = async () => {
    if (authUser) {
      await update(ref(rtdb, `users/${authUser.uid}`), { online: false, lastSeen: Date.now() }).catch(() => {});
    }
    await signOut(auth);
  };

  const openOrCreateDm = async (targetUid: string): Promise<ChatItem | null> => {
    if (!me || !targetUid || targetUid === me.uid) return null;
    const existing = chats.find((c) => c.type === 'dm' && Array.isArray(c.members) && c.members.includes(targetUid));
    if (existing) return existing;
    const target = usersMap[targetUid];
    const newRef = push(ref(rtdb, 'chats'));
    const cid = newRef.key!;
    const now = Date.now();
    const chatObj: any = {
      type: 'dm', members: [me.uid, targetUid], createdAt: now, lastMsg: 'Чат создан', lastMsgAt: now,
      [`${me.uid}_nick`]: me.nick, [`${me.uid}_ava`]: me.avatar || '',
      [`${targetUid}_nick`]: target?.nick || 'Пользователь', [`${targetUid}_ava`]: target?.avatar || '',
    };
    await set(newRef, chatObj);
    return { ...chatObj, id: cid };
  };

  const addFriendByNick = async (nickOrUid: string): Promise<ChatItem | null> => {
    if (!me) return null;
    const raw = nickOrUid.trim().replace(/^@+/, '');
    if (!raw) throw new Error('Введите юзернейм или UID');
    if (usersMap[raw]) return openOrCreateDm(raw);
    const lower = raw.toLowerCase();
    const hit = Object.values(usersMap).find(
      (u) => u.uid !== me.uid && (u.nickLower === lower || u.nick.toLowerCase() === lower)
    );
    if (hit) return openOrCreateDm(hit.uid);
    const directSnap = await get(ref(rtdb, `users/${raw}`));
    if (directSnap.exists() && raw !== me.uid) return openOrCreateDm(raw);
    const unSnap = await get(ref(rtdb, `usernames/${lower}`));
    if (unSnap.val()?.uid && unSnap.val().uid !== me.uid) return openOrCreateDm(unSnap.val().uid);
    throw new Error(`Пользователь "${nickOrUid}" не найден`);
  };

  const sendFriendRequest = async (targetUid: string) => {
    if (!me || !targetUid || targetUid === me.uid) return;
    if (outgoingRequests.some((r) => r.to === targetUid)) return;
    await set(push(ref(rtdb, 'friend_requests')), {
      from: me.uid, fromNick: me.nick, to: targetUid, toNick: usersMap[targetUid]?.nick || '', at: Date.now(),
    });
  };

  const acceptFriendRequest = async (req: FriendRequestItem) => {
    const chat = await openOrCreateDm(req.from);
    await remove(ref(rtdb, `friend_requests/${req.id}`));
    return chat;
  };

  const declineFriendRequest = async (reqId: string) => {
    await remove(ref(rtdb, `friend_requests/${reqId}`));
  };

  const createGroupOrChannel = async (type: 'group' | 'channel', name: string, desc = ''): Promise<ChatItem | null> => {
    if (!me || !name.trim()) return null;
    const newRef = push(ref(rtdb, 'chats'));
    const cid = newRef.key!;
    const now = Date.now();
    const chatObj: any = {
      type, name: name.trim(), desc: desc.trim(), avatar: '',
      owner: me.uid, admins: [me.uid], members: [me.uid], createdAt: now,
      lastMsg: type === 'channel' ? 'Канал создан' : 'Группа создана', lastMsgAt: now,
    };
    await set(newRef, chatObj);
    return { ...chatObj, id: cid };
  };

  const updateMyProfile = async (patch: Partial<UserProfile>) => {
    if (!me) return;
    const prevNickLower = me.nickLower || me.nick.toLowerCase();
    const nextPatch: any = { ...patch, updatedAt: Date.now() };
    if (patch.nick) {
      const cleanNick = patch.nick.trim().replace(/^@+/, '');
      const nextLower = cleanNick.toLowerCase();
      if (nextLower !== prevNickLower) {
        const unSnap = await get(ref(rtdb, `usernames/${nextLower}`));
        if (unSnap.exists() && unSnap.val()?.uid !== me.uid) throw new Error(`Юзернейм @${cleanNick} уже занят`);
        await set(ref(rtdb, `usernames/${nextLower}`), { email: me.email || authUser?.email || '', uid: me.uid, nick: cleanNick });
      }
      nextPatch.nick = cleanNick;
      nextPatch.nickLower = nextLower;
    }
    if (patch.avatar && patch.avatar !== me.avatar) {
      const prevHist = me.avatarHistory || (me.avatar ? [me.avatar] : []);
      nextPatch.avatarHistory = [patch.avatar, ...prevHist.filter((u) => u !== patch.avatar)].slice(0, 10);
    }
    await update(ref(rtdb, `users/${me.uid}`), nextPatch);
  };

  const grantSelfPirozhki = async (amount: number) => {
    if (!me || me.uid !== CREATOR_UID) throw new Error('Доступно только Создателю');
    const amt = Math.max(1, Math.min(1000000, Math.floor(amount)));
    await update(ref(rtdb, `users/${me.uid}`), { pirozhki: (me.pirozhki || 0) + amt });
    await set(ref(rtdb, `users/${me.uid}/pirozhki_history/${Date.now()}`), {
      amount: amt, timestamp: Date.now(), type: 'creator_grant', note: 'Выдача Создателем (PC Desktop)',
    });
  };

  const giftPirozhki = async (targetUid: string, amount: number, note = '') => {
    if (!me) throw new Error('Войдите в аккаунт');
    if (targetUid === me.uid) throw new Error('Нельзя подарить пирожки самому себе');
    const amt = Math.floor(amount);
    if (amt <= 0) throw new Error('Укажите корректное количество');
    const myBal = me.pirozhki || 0;
    if (myBal < amt) throw new Error(`Недостаточно пирожков (у вас ${myBal} 🥟)`);
    const targetSnap = await get(ref(rtdb, `users/${targetUid}/pirozhki`));
    const targetBal = parseInt(String(targetSnap.val() ?? 0), 10) || 0;
    const targetUser = usersMap[targetUid];
    const now = Date.now();
    await update(ref(rtdb, `users/${me.uid}`), { pirozhki: myBal - amt });
    await update(ref(rtdb, `users/${targetUid}`), { pirozhki: targetBal + amt });
    await set(ref(rtdb, `users/${me.uid}/pirozhki_history/${now}`), {
      amount: -amt, timestamp: now, type: 'gift_out', note: `Подарок для @${targetUser?.nick || targetUid}${note ? `: ${note}` : ''}`,
    });
    await set(ref(rtdb, `users/${targetUid}/pirozhki_history/${now + 1}`), {
      amount: amt, timestamp: now, type: 'gift_in', note: `Подарок от @${me.nick}${note ? `: ${note}` : ''}`,
    });
  };

  const buyThemeOrFrame = async (themeId: string, frameId: string, totalCost: number) => {
    if (!me) throw new Error('Войдите в аккаунт');
    const myBal = me.pirozhki || 0;
    if (myBal < totalCost) throw new Error(`Недостаточно пирожков: нужно ${totalCost} 🥟`);
    const unlockedThemes = Array.from(new Set([...(me.unlockedThemes || ['classic']), 'classic', themeId]));
    const unlockedFrames = Array.from(new Set([...(me.unlockedFrames || ['none']), 'none', frameId]));
    const now = Date.now();
    await update(ref(rtdb, `users/${me.uid}`), {
      pirozhki: myBal - totalCost, steamTheme: themeId, steamFrame: frameId, unlockedThemes, unlockedFrames,
    });
    await set(ref(rtdb, `users/${me.uid}/pirozhki_history/${now}`), {
      amount: -totalCost, timestamp: now, type: 'buy_customization', note: `Покупка оформления: ${themeId} / ${frameId}`,
    });
  };

  const equipThemeAndFrame = async (themeId: string, frameId: string) => {
    if (!me) return;
    await update(ref(rtdb, `users/${me.uid}`), { steamTheme: themeId, steamFrame: frameId });
  };

  const buyPrefix = async (prefixText: string, styleKey: string, cost: number, soundUrl = '', soundName = '') => {
    if (!me) throw new Error('Войдите в аккаунт');
    const myBal = me.pirozhki || 0;
    if (myBal < cost) throw new Error(`Недостаточно пирожков: требуется ${cost} 🥟`);
    const now = Date.now();
    await update(ref(rtdb, `users/${me.uid}`), {
      pirozhki: myBal - cost, prefix: prefixText.trim(), prefixStyle: styleKey, prefixSound: soundUrl, prefixSoundName: soundName,
    });
    await set(ref(rtdb, `users/${me.uid}/pirozhki_history/${now}`), {
      amount: -cost, timestamp: now, type: 'buy_prefix', note: `Покупка префикса: ${prefixText}`,
    });
  };

  const savePrefixSound = async (soundUrl: string, soundName: string) => {
    if (!me) return;
    await update(ref(rtdb, `users/${me.uid}`), { prefixSound: soundUrl || '', prefixSoundName: soundName || '' });
  };

  const sendTestNotification = () => {
    const sampleChat = chats.find((c) => !archivedChatIds.includes(c.id)) || chats[0];
    soundEngine.playMessageTone('default');
    desktopBridge.notify(
      me?.nick ? `${me.nick} · NonsenseChat` : 'NonsenseChat',
      'Оверлейное уведомление поверх всех окон работает! Нажмите, чтобы перейти к сообщению.',
      sampleChat?.id || '',
      false,
      me?.avatar || '',
      true,
      sampleChat?.lastMsgId || ''
    );
  };

  const openUpdateModal = () => setUpdateModalOpen(true);

  const dismissUpdateModal = (rememberDismiss = true) => {
    setUpdateModalOpen(false);
    if (rememberDismiss && updateState.availableVersion) {
      try { localStorage.setItem('nc_dismissed_desktop_ver', updateState.availableVersion); } catch {}
    }
  };

  const checkForUpdates = async (silent = false) => {
    if (!silent) {
      promptedUpdateVerRef.current = '';
      try { localStorage.removeItem('nc_dismissed_desktop_ver'); } catch {}
    }
    const st = await desktopBridge.checkForUpdates(silent);
    if (st) setUpdateState(st);
    if (!silent && st) {
      if (st.status === 'available' || st.status === 'downloading' || st.status === 'downloaded') {
        if (st.availableVersion) promptedUpdateVerRef.current = st.availableVersion;
        setUpdateModalOpen(true);
      } else if (st.status === 'up-to-date') {
        showToast('Обновления', `У вас установлена последняя версия v${st.currentVersion} ✓`, 'success');
      } else if (st.status === 'error') {
        showToast('Не удалось проверить обновления', st.error || 'Проверьте подключение к сети', 'error');
      }
    }
  };

  const downloadUpdate = async () => {
    try {
      const st = await desktopBridge.downloadUpdate();
      if (st) setUpdateState(st);
    } catch (e: any) {
      showToast('Ошибка загрузки обновления', e?.message || '', 'error');
    }
  };

  const installUpdate = async () => {
    try {
      await desktopBridge.installUpdate();
    } catch (e: any) {
      showToast('Установка не выполнена', e?.message || '', 'error');
    }
  };

  const setAutoDownloadUpdates = async (enabled: boolean) => {
    const st = await desktopBridge.setAutoUpdate(enabled);
    if (st) setUpdateState(st);
  };

  const saveChatScroll = (chatId: string, scrollTop: number) => {
    if (chatId) chatScrollMapRef.current[chatId] = scrollTop;
  };

  const getChatScroll = (chatId: string): number | null => {
    if (!chatId || chatScrollMapRef.current[chatId] === undefined) return null;
    return chatScrollMapRef.current[chatId];
  };

  return (
    <AppContext.Provider
      value={{
        authUser, loadingAuth, isOnlineConnected, unreadMentionsMap, clearChatMentions,
        me, chats, incomingRequests, outgoingRequests, usersMap,
        activeChatId, setActiveChatId, pendingJumpTarget, navigateToMessage, clearPendingJumpTarget,
        appThemeKey, appTheme, setAppTheme,
        toastState, dialogState, showToast, showDialog, dismissDialog,
        loginWithNickOrEmail, registerAccount, resetPassword, logout,
        openOrCreateDm, addFriendByNick, sendFriendRequest, acceptFriendRequest, declineFriendRequest,
        createGroupOrChannel, updateMyProfile, grantSelfPirozhki, giftPirozhki,
        buyThemeOrFrame, equipThemeAndFrame, buyPrefix, savePrefixSound,
        pinnedChatIds, mutedChatIds, archivedChatIds, markedUnreadIds, drafts, customFolders,
        chatWallpaper, chatFontSize, pinCode, isLockedByPin, unlockWithPin, lockNow,
        stories, togglePinChat, toggleMuteChat, toggleArchiveChat, toggleMarkUnread, setDraft,
        createCustomFolder, updateCustomFolder, deleteCustomFolder, toggleChatInFolder,
        setChatWallpaper, setChatFontSize, setPinCode, publishStory, markStoryViewed,
        personalNotes, setPersonalNote, favoriteStickers, recentStickers,
        toggleFavoriteSticker, pushRecentSticker, markAllChatsRead, toggleBlockUser, setPrivacyLastSeen,
        activeCallPeer, startCall, endActiveCallTrigger,
        activeGroupCall, startGroupCall, endGroupCallTrigger,
        powerSaveMode, setPowerSaveMode, enterToSend, setEnterToSend,
        screenProtection, setScreenProtection, isAfk, systemDndBusy,
        quickTemplates, saveQuickTemplate, deleteQuickTemplate,
        chatSoundTones, setChatSoundTone, hiddenVaultChatIds, vaultPasscode,
        toggleVaultChat, setVaultPasscode, savedAccounts, switchSavedAccount, removeSavedAccount,
        deviceSessionId, globalAudioTrack, globalAudioPlaying, globalAudioSpeed, globalAudioProgress,
        playGlobalAudio, toggleGlobalAudioPause, closeGlobalAudio, cycleGlobalAudioSpeed, seekGlobalAudio,
        joinChatByInvite, unlockPaidPostWithPirozhki, boostChannelWithPirozhki,
        aiSettings, setAiSettings, callAiHubProvider, openAiHubChat, appLang, setAppLang,
        clearVoiceConfig, setClearVoiceConfig, installedPackIds, toggleInstallStickerPack,
        installedEmojiPackIds, toggleInstallEmojiPack, recentCustomEmojis, pushRecentCustomEmoji,
        recentEmojis, pushRecentEmoji, recentMixedEmojis, recentGifs, pushRecentGif,
        customEmojiMap, lastWheelSpinAt, claimDailyWheelBonus, grantPirozhkiToUser,
        creatorAddFriendDirect, removeMyPrefix,
        customToastEnabled, setCustomToastEnabled, toastPosition, setToastPosition, sendTestNotification,
        updateState, updateModalOpen, openUpdateModal, dismissUpdateModal, checkForUpdates, downloadUpdate, installUpdate, setAutoDownloadUpdates,
        saveChatScroll, getChatScroll,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
