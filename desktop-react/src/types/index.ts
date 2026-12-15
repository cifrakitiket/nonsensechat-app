export type AppThemeKey = 'dark' | 'midnight' | 'coffee-dark' | 'moss';
export type ChatWallpaperKey = 'none' | 'stars' | 'bubbles' | 'mesh' | 'grid' | 'aurora';
export type AppLangKey = 'ru' | 'en' | 'uk' | 'ru-pre';
export type AiProviderKey = 'gemini' | 'grok' | 'claude' | 'openai' | 'deepseek' | 'openrouter' | 'custom';
export type FolderFilterKey = 'all' | 'dm' | 'group' | 'channel' | 'saved' | 'archive' | string;

export interface UserProfile {
  uid: string;
  nick: string;
  nickLower?: string;
  email?: string;
  avatar?: string;
  ava?: string;
  bio?: string;
  bday?: string;
  phone?: string;
  online?: boolean;
  lastSeen?: number;
  createdAt?: number;
  pirozhki?: number;
  prefix?: string;
  prefixStyle?: string;
  prefixSound?: string;
  prefixSoundName?: string;
  steamTheme?: string;
  steamFrame?: string;
  unlockedThemes?: string[];
  unlockedFrames?: string[];
  privacyLastSeen?: 'everybody' | 'contacts' | 'nobody';
  avatarHistory?: string[];
  blockedUids?: string[];
  linkedChannelId?: string;
  gender?: 'male' | 'female' | '';
  verified?: boolean;
}

export interface FriendRequestItem {
  id: string;
  from: string;
  fromNick?: string;
  to: string;
  toNick?: string;
  at?: number;
}

export interface ChatItem {
  id: string;
  type: 'dm' | 'group' | 'channel' | 'saved' | 'ai_hub' | string;
  name?: string;
  desc?: string;
  avatar?: string;
  owner?: string;
  admins?: string[];
  adminTitles?: Record<string, string>;
  bannedUids?: string[];
  members: string[];
  lastMsg?: string;
  lastMsgAt?: number;
  lastMsgId?: string;
  lastMsgUid?: string;
  lastMsgSilent?: boolean;
  unread?: number;
  pinnedMsg?: any;
  pinnedMsgs?: any[];
  topicsEnabled?: boolean;
  topics?: Record<string, any>;
  slowModeSec?: number;
  autoDeleteMs?: number;
  boostCount?: number;
  boosters?: Record<string, number>;
  joinRequests?: Record<string, any>;
  commentsCount?: number;
  [key: string]: any;
}

export interface MessageItem {
  id: string;
  uid: string;
  author?: string;
  at?: number;
  timestamp?: number;
  createdAt?: number;
  _atMs?: number;
  type?: string;
  text?: string;
  caption?: string;
  photoUrl?: string;
  photoThumb?: string;
  photoWidth?: number;
  photoHeight?: number;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  stickerUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  voiceUrl?: string;
  coverUrl?: string;
  musicTitle?: string;
  musicArtist?: string;
  duration?: number;
  locTitle?: string;
  lat?: number;
  lng?: number;
  pollQuestion?: string;
  pollOptions?: Array<{ id: string; text: string; votes?: Record<string, boolean> }>;
  pollAnonymous?: boolean;
  pollMultiple?: boolean;
  pollQuiz?: boolean;
  pollCorrectIdx?: number;
  checklistTitle?: string;
  checklistItems?: Array<{ id: string; text: string; doneBy?: Record<string, string> }>;
  replyTo?: { id: string; author: string; text: string; quote?: string; uid?: string };
  forwardedFrom?: { author: string; hideAuthor?: boolean };
  reactions?: Record<string, Record<string, boolean>>;
  hiddenFor?: Record<string, boolean>;
  views?: Record<string, boolean | number>;
  comments?: Record<string, any>;
  edited?: boolean;
  editedAt?: number;
  silent?: boolean;
  effect?: string;
  paidCost?: number;
  unlockedBy?: Record<string, boolean>;
  authorSignature?: string;
  selfDestructSec?: number;
  viewOnce?: boolean;
  destroyed?: boolean;
  _sendStatus?: 'sending' | 'error';
  _retryPayload?: any;
  _retryPreview?: string;
  photoSpoiler?: boolean;
  captionAbove?: boolean;
  topicId?: string;
  prefix?: string;
  prefixStyle?: string;
  prefixSound?: string;
  prefixSoundName?: string;
  gameEmoji?: string;
  gameValue?: number;
  isAi?: boolean;
  amount?: number;
  note?: string;
  transcript?: string;
  [key: string]: any;
}

export interface CustomFolder {
  id: string;
  name: string;
  icon: string;
  chatIds: string[];
}

export interface StoryItem {
  id: string;
  uid: string;
  nick: string;
  avatar?: string;
  imageUrl: string;
  caption?: string;
  createdAt: number;
  views?: Record<string, boolean>;
}

export interface AiHubSettings {
  activeProvider: AiProviderKey;
  geminiKey: string;
  geminiModel: string;
  grokKey: string;
  grokModel: string;
  claudeKey: string;
  claudeModel: string;
  openaiKey: string;
  openaiModel: string;
  deepseekKey: string;
  deepseekModel: string;
  openrouterKey: string;
  openrouterModel: string;
  customUrl: string;
  customModel: string;
  customKey: string;
  systemPrompt: string;
  temperature: number;
  historyLimit: number;
}

export interface ClearVoiceConfig {
  enabled: boolean;
  echoCancel: boolean;
  autoGain: boolean;
  mode: 'studio' | 'voice' | 'music';
}

export interface GlobalAudioTrack {
  id: string;
  chatId: string;
  chatName: string;
  title: string;
  subtitle?: string;
  audioUrl: string;
  isMusic?: boolean;
  durationSec?: number;
}

export interface QuickTemplateItem {
  id: string;
  cmd: string;
  text: string;
}

export interface SavedAccountEntry {
  uid: string;
  email: string;
  nick: string;
  avatar?: string;
  savedPass?: string;
}

export interface ToastState {
  id: number;
  title: string;
  body?: string;
  type: 'info' | 'success' | 'error';
  chatId?: string;
  msgId?: string;
}

export interface DialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
}

export interface DialogConfig {
  title: string;
  message?: string;
  buttons?: DialogButton[];
}

export interface DesktopScreenSource {
  id: string;
  name: string;
  thumbnail: string | null;
}

export interface CachedSearchHit {
  id: string;
  chatId: string;
  chatName: string;
  author: string;
  uid: string;
  type: string;
  text: string;
  atMs: number;
}

export interface NativeDesktopStatus {
  nodeVersion?: string;
  electronVersion?: string;
  chromiumVersion?: string;
  gpu?: Record<string, string> | null;
  cpp?: Record<string, any>;
  python?: Record<string, any>;
  screenProtectionEnabled?: boolean;
  systemDndBusy?: boolean;
  autoDndOnFullscreen?: boolean;
}

export interface OptimizeImageResult {
  dataUrl: string;
  thumbDataUrl?: string;
  width?: number;
  height?: number;
  origWidth?: number;
  origHeight?: number;
}

export interface DesktopUpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error';
  currentVersion: string;
  availableVersion: string;
  notes: string;
  publishedAt: string;
  kind: 'asar' | 'zip' | 'exe' | '';
  fileSize: number;
  downloadedBytes: number;
  totalBytes: number;
  progress: number;
  speedBps: number;
  autoDownload: boolean;
  lastCheckedAt: number;
  hasReadyPackage?: boolean;
  error: string;
  justUpdated?: boolean;
  justUpdatedVersion?: string;
}
