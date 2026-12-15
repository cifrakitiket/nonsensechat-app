import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, CheckCheck, Clock, Download, Eye, EyeOff, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { LiquidTheme } from '@/theme/liquidGlass';
import { MessageItem, UserProfile } from '@/types';
import {
  decodeMsgText,
  formatBytes,
  formatDateBadge,
  formatDuration,
  formatTime,
} from '@/utils/formatters';
import { desktopBridge } from '@/services/desktopBridge';
import { FramedAvatar, PrefixBadge, SpecialBadges } from './AvatarView';
import { FormattedMessageText } from './FormattedMessageText';
import { createLongPressHandlers, SmartAnchorRect, toAnchorRect } from './SmartContextMenu';

export interface ChatFeedActions {
  onToggleSelect: (msgId: string) => void;
  onOpenMsgMenu: (msg: MessageItem, x: number, y: number, anchorRect: SmartAnchorRect | undefined, isMe: boolean) => void;
  onOpenUserProfile: (u: UserProfile) => void;
  onOpenStickerPreview: (url: string) => void;
  onJumpToMessage: (msgId: string) => void;
  onUnlockPaid: (msg: MessageItem) => void;
  onOpenEmojiPack: (packId: string) => void;
  onCopyCode: (code: string) => void;
  onMarkPhotoLoaded: (msgId: string) => void;
  onRevealPhotoSpoiler: (msgId: string) => void;
  onOpenLightbox: (url: string) => void;
  onSaveFile: (msg: MessageItem) => void;
  onPlayAudio: (msg: MessageItem) => void;
  onToggleTranscript: (msg: MessageItem) => void;
  onTogglePollVote: (msg: MessageItem, optIdx: number) => void;
  onToggleChecklistItem: (msg: MessageItem, idx: number) => void;
  onOpenExternal: (url: string) => void;
  onToggleReaction: (msg: MessageItem, emoji: string) => void;
  onOpenComments: (msg: MessageItem) => void;
  onOpenViewers: (msg: MessageItem) => void;
  onPauseGlobalAudio?: () => void;
  onRetryOptimistic?: (msg: MessageItem) => void;
  onOpenViewOncePhoto?: (msg: MessageItem) => void;
  onConsumeViewOnce?: (msg: MessageItem) => void;
}

function formatViewsCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function resolveRoundVideoUrl(msg: MessageItem): string {
  const raw = msg.videoUrl || msg.fileUrl || msg.audioUrl || msg.voiceUrl || '';
  if (!raw) return '';
  // Normalize legacy кружки recorded with video+audio tracks under data:audio/webm MIME header
  return raw.replace(/^data:audio\/(webm|mp4);/i, 'data:video/$1;');
}

export function isRoundVideoMessage(msg: MessageItem): boolean {
  if (msg.type === 'video_note' || msg.type === 'round' || msg.type === 'circle') {
    return Boolean(resolveRoundVideoUrl(msg));
  }
  return false;
}

const RoundVideoNoteBubble: React.FC<{
  msg: MessageItem;
  videoSrc: string;
  isMe: boolean;
  chatType: string;
  meUid?: string;
  viewsCount: number;
  isCtxActive: boolean;
  appTheme: LiquidTheme;
  customEmojiMap: Record<string, string>;
  actionsRef: React.MutableRefObject<ChatFeedActions>;
}> = React.memo(({
  msg,
  videoSrc,
  isMe,
  chatType,
  meUid,
  viewsCount,
  isCtxActive,
  appTheme,
  customEmojiMap,
  actionsRef,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [unmutedActive, setUnmutedActive] = useState(false);
  const [pausedWhileActive, setPausedWhileActive] = useState(false);
  const [progress, setProgress] = useState(0);
  const [curSec, setCurSec] = useState(0);
  const [totalSec, setTotalSec] = useState<number>(msg.duration || 0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [noVideoTrack, setNoVideoTrack] = useState(false);

  useEffect(() => {
    const onOtherActivated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.id !== msg.id) {
        setUnmutedActive(false);
        setPausedWhileActive(false);
        setProgress(0);
        const v = videoRef.current;
        if (v) {
          v.muted = true;
          v.playbackRate = 1;
          v.play().catch(() => {});
        }
      }
    };
    window.addEventListener('nc-round-video-activate', onOtherActivated);
    return () => window.removeEventListener('nc-round-video-activate', onOtherActivated);
  }, [msg.id]);

  const handleToggleRound = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!unmutedActive) {
      window.dispatchEvent(new CustomEvent('nc-round-video-activate', { detail: { id: msg.id } }));
      actionsRef.current.onPauseGlobalAudio?.();
      v.muted = false;
      v.currentTime = 0;
      v.playbackRate = speed;
      setUnmutedActive(true);
      setPausedWhileActive(false);
      v.play().catch(() => {});
    } else if (!v.paused) {
      v.pause();
      setPausedWhileActive(true);
    } else {
      v.muted = false;
      v.playbackRate = speed;
      setPausedWhileActive(false);
      v.play().catch(() => {});
    }
  };

  const handleCycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next: 1 | 1.5 | 2 = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const size = 228;
  const radius = 110.5;
  const circumference = 2 * Math.PI * radius;
  const reactions = msg.reactions || {};

  return (
    <div
      data-msg-bubble={msg.id}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: isMe ? 'flex-end' : 'flex-start',
        gap: 5,
      }}
    >
      {(msg.forwardedFrom || msg.replyTo) && (
        <div
          onClick={() => msg.replyTo && actionsRef.current.onJumpToMessage(msg.replyTo.id)}
          style={{
            maxWidth: 236,
            padding: '4px 10px',
            borderRadius: 10,
            background: 'rgba(14, 22, 33, 0.72)',
            backdropFilter: 'blur(8px)',
            borderLeft: msg.replyTo ? `2px solid ${appTheme.accent}` : undefined,
            cursor: msg.replyTo ? 'pointer' : 'default',
          }}
        >
          {msg.forwardedFrom && (
            <div style={{ fontSize: 11, color: appTheme.accent, fontWeight: 600 }}>
              Переслано{msg.forwardedFrom.hideAuthor ? '' : ` от ${msg.forwardedFrom.author}`}
            </div>
          )}
          {msg.replyTo && (
            <>
              <div style={{ color: appTheme.accent, fontSize: 11.5, fontWeight: 600 }}>{msg.replyTo.author}</div>
              <div style={{ color: appTheme.textSub, fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {msg.replyTo.quote || msg.replyTo.text}
              </div>
            </>
          )}
        </div>
      )}

      {/* Frameless Telegram Desktop Circular Video Note */}
      <div style={{ position: 'relative', width: size, height: size }}>
        <div
          onClick={handleToggleRound}
          style={{
            width: size,
            height: size,
            borderRadius: '50%',
            overflow: 'hidden',
            position: 'relative',
            cursor: 'pointer',
            background: '#0b131e',
            boxShadow: isCtxActive
              ? `0 0 0 2px ${appTheme.accent}, 0 10px 28px rgba(0,0,0,0.45)`
              : '0 6px 22px rgba(0,0,0,0.38)',
          }}
        >
          <video
            ref={videoRef}
            src={videoSrc}
            poster={msg.coverUrl || undefined}
            muted={!unmutedActive}
            loop={!unmutedActive}
            autoPlay
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (Number.isFinite(v.duration) && v.duration > 0) setTotalSec(Math.round(v.duration));
              if (v.readyState >= 1 && v.videoWidth === 0) setNoVideoTrack(true);
              else setNoVideoTrack(false);
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              const dur = (Number.isFinite(v.duration) && v.duration > 0 ? v.duration : msg.duration) || 1;
              setCurSec(Math.floor(v.currentTime || 0));
              if (unmutedActive) {
                setProgress(Math.max(0, Math.min(1, (v.currentTime || 0) / dur)));
              }
            }}
            onEnded={(e) => {
              if (unmutedActive) {
                const v = e.currentTarget;
                setUnmutedActive(false);
                setPausedWhileActive(false);
                setProgress(0);
                v.muted = true;
                v.playbackRate = 1;
                v.currentTime = 0;
                v.play().catch(() => {});
              }
            }}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: noVideoTrack ? 'none' : 'block',
            }}
          />

          {noVideoTrack && msg.coverUrl && (
            <img src={msg.coverUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          )}

          {pausedWhileActive && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(0,0,0,0.28)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
              }}
            >
              <Play size={32} fill="#fff" />
            </div>
          )}
        </div>

        {/* Circular Perimeter Progress Ring */}
        <svg
          viewBox={`0 0 ${size} ${size}`}
          style={{
            position: 'absolute',
            inset: 0,
            width: size,
            height: size,
            pointerEvents: 'none',
            transform: 'rotate(-90deg)',
          }}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.18)"
            strokeWidth={unmutedActive ? '3' : '1.5'}
          />
          {unmutedActive && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={appTheme.accent}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
            />
          )}
        </svg>

        {/* Bottom-left Mute/Timer + 1.5X/2X Speed Pill */}
        <div
          onClick={handleToggleRound}
          style={{
            position: 'absolute',
            left: 6,
            bottom: 4,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '2px 8px',
            borderRadius: 999,
            background: 'rgba(14, 22, 33, 0.68)',
            backdropFilter: 'blur(6px)',
            color: '#fff',
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {unmutedActive ? <Volume2 size={11} color={appTheme.accent} /> : <VolumeX size={11} />}
          <span>{formatDuration(unmutedActive ? curSec : totalSec || msg.duration || 1)}</span>
          {unmutedActive && (
            <button
              type="button"
              onClick={handleCycleSpeed}
              style={{
                border: 'none',
                background: 'rgba(255,255,255,0.14)',
                color: appTheme.accent,
                borderRadius: 999,
                padding: '0 5px',
                fontSize: 10,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {speed}X
            </button>
          )}
        </div>

        {/* Bottom-right Telegram Floating Timestamp & Read Checkmarks Pill */}
        <div
          style={{
            position: 'absolute',
            right: 2,
            bottom: 4,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '2px 8px',
            borderRadius: 999,
            background: 'rgba(14, 22, 33, 0.68)',
            backdropFilter: 'blur(6px)',
            color: 'rgba(255,255,255,0.88)',
            fontSize: 11,
          }}
        >
          {chatType === 'channel' && viewsCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                actionsRef.current.onOpenViewers(msg);
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 2, border: 'none', background: 'transparent', color: 'inherit', fontSize: 11, padding: 0, cursor: 'pointer' }}
            >
              <Eye size={11} />
              <span>{formatViewsCount(viewsCount)}</span>
            </button>
          )}
          <span>{formatTime(msg._atMs)}</span>
          {isMe && <CheckCheck size={12} color={appTheme.accent} />}
        </div>
      </div>

      {Object.keys(reactions).length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {Object.keys(reactions).map((em) => {
            const users = reactions[em] || {};
            const count = Object.keys(users).length;
            if (count === 0) return null;
            const mine = !!users[meUid || ''];
            const ce = em.match(/^ce~([^~]+)~([^~]+)$/);
            const ceUri = ce ? customEmojiMap[`${ce[1]}:${ce[2]}`] : '';
            return (
              <button
                type="button"
                key={em}
                onClick={() => actionsRef.current.onToggleReaction(msg, em)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 999, border: 'none',
                  background: mine ? 'rgba(106,179,243,0.34)' : 'rgba(14,22,33,0.72)',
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
    </div>
  );
});

interface MessageRowProps {
  msg: MessageItem;
  showDate: boolean;
  dateBadgeText: string;
  isMe: boolean;
  groupFirst: boolean;
  groupLast: boolean;
  isReadByPeer: boolean;
  chatType: string;
  meUid?: string;
  meAvatar?: string;
  authorProfile?: UserProfile;
  selected: boolean;
  selectionMode: boolean;
  isHighlighted: boolean;
  isCtxActive: boolean;
  isPhotoLoaded: boolean;
  isPhotoSpoilerRevealed: boolean;
  translationText?: string;
  transcriptText?: string;
  isAudioPlaying: boolean;
  appTheme: LiquidTheme;
  chatFontSize: number;
  searchQuery: string;
  usersMap: Record<string, UserProfile>;
  customEmojiMap: Record<string, string>;
  actionsRef: React.MutableRefObject<ChatFeedActions>;
}

const MessageRow: React.FC<MessageRowProps> = React.memo(({
  msg,
  showDate,
  dateBadgeText,
  isMe,
  groupFirst,
  groupLast,
  isReadByPeer,
  chatType,
  meUid,
  meAvatar,
  authorProfile,
  selected,
  selectionMode,
  isHighlighted,
  isCtxActive,
  isPhotoLoaded,
  isPhotoSpoilerRevealed,
  translationText,
  transcriptText,
  isAudioPlaying,
  appTheme,
  chatFontSize,
  searchQuery,
  usersMap,
  customEmojiMap,
  actionsRef,
}) => {
  const isLockedPaid = (msg.paidCost || 0) > 0 && !isMe && !msg.unlockedBy?.[meUid || ''];
  const reactions = msg.reactions || {};
  const decodedText = useMemo(() => (msg.text ? decodeMsgText(msg.text) : ''), [msg.text]);
  const viewsCount = useMemo(() => {
    const mapCount = msg.views && typeof msg.views === 'object' ? Object.keys(msg.views).length : 0;
    const numericViews = typeof msg.viewsCount === 'number' ? msg.viewsCount : 0;
    return Math.max(mapCount, numericViews, chatType === 'channel' ? 1 : 0);
  }, [msg.views, msg.viewsCount, chatType]);

  return (
    <React.Fragment>
      {showDate && (
        <div style={{ textAlign: 'center', margin: '10px 0' }}>
          <span style={{ padding: '3px 12px', borderRadius: 999, background: 'rgba(23,33,43,0.75)', color: appTheme.text, fontSize: 12, fontWeight: 500 }}>
            {dateBadgeText}
          </span>
        </div>
      )}

      <div
        id={`msg_${msg.id}`}
        data-msg-id={msg.id}
        onClick={() => {
          if (selectionMode) actionsRef.current.onToggleSelect(msg.id);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const bubbleEl = e.currentTarget.querySelector<HTMLElement>('[data-msg-bubble]') || e.currentTarget;
          actionsRef.current.onOpenMsgMenu(msg, e.clientX, e.clientY, toAnchorRect(bubbleEl), isMe);
        }}
        {...createLongPressHandlers((cx, cy, host) => {
          const bubbleEl = host.querySelector<HTMLElement>('[data-msg-bubble]') || host;
          actionsRef.current.onOpenMsgMenu(msg, cx, cy, toAnchorRect(bubbleEl), isMe);
        })}
        className={`tg-msg-row${isHighlighted ? ' tg-msg-highlight' : ''}`}
        style={{
          display: 'flex',
          justifyContent: isMe ? 'flex-end' : 'flex-start',
          alignItems: 'flex-end',
          gap: 8,
          padding: groupLast ? '1px 4px 5px' : '1px 4px',
          background: selected ? 'rgba(106,179,243,0.14)' : 'transparent',
          borderRadius: 8,
        }}
      >
        {selectionMode && <input type="checkbox" checked={selected} readOnly style={{ alignSelf: 'center' }} />}

        {!isMe && chatType !== 'dm' && (
          groupLast ? (
            <FramedAvatar
              uri={authorProfile?.avatar}
              name={msg.author || '?'}
              size={32}
              frameId={authorProfile?.steamFrame}
              onClick={() => authorProfile && actionsRef.current.onOpenUserProfile(authorProfile)}
            />
          ) : (
            <div style={{ width: 32, height: 1, flexShrink: 0 }} />
          )
        )}

        {msg.type === 'sticker' && msg.stickerUrl ? (
          <div
            data-msg-bubble={msg.id}
            style={{
              maxWidth: 180,
              borderRadius: 12,
              boxShadow: isCtxActive ? `0 0 0 1.5px ${appTheme.accent}, 0 8px 24px rgba(0,0,0,0.34)` : 'none',
              transition: 'box-shadow 0.14s ease',
            }}
          >
            <img
              src={msg.stickerUrl}
              alt=""
              loading="lazy"
              decoding="async"
              onClick={() => actionsRef.current.onOpenStickerPreview(msg.stickerUrl!)}
              style={{ width: 152, height: 152, objectFit: 'contain', cursor: 'pointer', display: 'block' }}
            />
            <div style={{ textAlign: 'right', fontSize: 11, color: appTheme.textSub, marginTop: 2 }}>{formatTime(msg._atMs)}</div>
          </div>
        ) : !isLockedPaid && isRoundVideoMessage(msg) ? (
          <RoundVideoNoteBubble
            msg={msg}
            videoSrc={resolveRoundVideoUrl(msg)}
            isMe={isMe}
            chatType={chatType}
            meUid={meUid}
            viewsCount={viewsCount}
            isCtxActive={isCtxActive}
            appTheme={appTheme}
            customEmojiMap={customEmojiMap}
            actionsRef={actionsRef}
          />
        ) : (
          <div
            data-msg-bubble={msg.id}
            style={{
              maxWidth: 520,
              minWidth: 90,
              padding: '7px 11px 6px',
              borderRadius: isMe
                ? `13px ${groupFirst ? 13 : 5}px ${groupLast ? 4 : 5}px 13px`
                : `${groupFirst ? 13 : 5}px 13px 13px ${groupLast ? 4 : 5}px`,
              background: isMe ? appTheme.bubbleOut : appTheme.bubbleIn,
              boxShadow: isCtxActive
                ? `0 0 0 1.5px ${appTheme.accent}, 0 8px 26px rgba(0,0,0,0.38)`
                : '0 1px 2px rgba(0,0,0,0.22)',
              transition: 'box-shadow 0.14s ease',
            }}
          >
            {groupFirst && (!isMe || msg.isAi) && (chatType === 'group' || msg.isAi) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
                <span
                  onClick={() => authorProfile && actionsRef.current.onOpenUserProfile(authorProfile)}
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
                onClick={() => actionsRef.current.onJumpToMessage(msg.replyTo!.id)}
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
                  onClick={() => actionsRef.current.onUnlockPaid(msg)}
                  style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#fbbf24', color: '#000', fontWeight: 700, cursor: 'pointer' }}
                >
                  Открыть
                </button>
              </div>
            ) : (
              <>
                {msg.captionAbove && decodedText && (
                  <FormattedMessageText
                    text={decodedText}
                    color={appTheme.text}
                    accent={appTheme.accent}
                    fontSize={chatFontSize}
                    highlightQuery={searchQuery}
                    usersMap={usersMap}
                    customEmojiMap={customEmojiMap}
                    onCustomEmojiPress={(pid) => actionsRef.current.onOpenEmojiPack(pid)}
                    onMentionPress={(u) => usersMap[u] && actionsRef.current.onOpenUserProfile(usersMap[u])}
                    onCopyCode={(c) => actionsRef.current.onCopyCode(c)}
                  />
                )}

                {msg.destroyed ? (
                  <div style={{ padding: '6px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', color: msg.viewOnce ? appTheme.accent : '#fb923c', fontSize: 12.5, fontWeight: 600 }}>
                    {msg.viewOnce ? '1️⃣ Одноразовое сообщение просмотрено' : '🔥 Сгорающее фото исчезло'}
                  </div>
                ) : (msg.type === 'photo' || msg.type === 'image' || msg.type === 'gif') && msg.photoUrl && (
                  msg.viewOnce ? (
                    <button
                      type="button"
                      onClick={() => actionsRef.current.onOpenViewOncePhoto?.(msg)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 9, padding: '8px 12px', borderRadius: 10,
                        border: `1px dashed ${appTheme.accent}`, background: 'rgba(255,255,255,0.05)',
                        color: appTheme.text, cursor: 'pointer', marginBottom: 4, textAlign: 'left',
                      }}
                    >
                      <EyeOff size={18} color={appTheme.accent} />
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>1️⃣ Одноразовое фото</div>
                        <div style={{ fontSize: 11, color: appTheme.textSub }}>Исчезнет сразу после закрытия</div>
                      </div>
                    </button>
                  ) : (
                  <div
                    style={{
                      position: 'relative',
                      marginBottom: 4,
                      borderRadius: 8,
                      overflow: 'hidden',
                      aspectRatio: msg.photoWidth && msg.photoHeight ? `${msg.photoWidth} / ${msg.photoHeight}` : undefined,
                      backgroundImage: msg.photoThumb && !isPhotoLoaded ? `url("${msg.photoThumb}")` : undefined,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }}
                  >
                    <img
                      src={msg.photoUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      onLoad={() => actionsRef.current.onMarkPhotoLoaded(msg.id)}
                      onClick={() => {
                        if (msg.photoSpoiler && !isPhotoSpoilerRevealed) actionsRef.current.onRevealPhotoSpoiler(msg.id);
                        else actionsRef.current.onOpenLightbox(msg.photoUrl!);
                      }}
                      style={{
                        maxWidth: '100%', maxHeight: 330, borderRadius: 8, cursor: 'pointer', display: 'block',
                        filter: msg.photoSpoiler && !isPhotoSpoilerRevealed ? 'blur(24px)' : 'none',
                        opacity: msg.photoThumb && !isPhotoLoaded ? 0.08 : 1,
                        transition: 'opacity 0.22s ease',
                      }}
                    />
                    {msg.selfDestructSec && (
                      <span style={{ position: 'absolute', top: 6, right: 6, background: 'rgba(0,0,0,0.6)', color: '#fb923c', fontSize: 10.5, fontWeight: 700, padding: '2px 6px', borderRadius: 999 }}>
                        🔥 {msg.selfDestructSec}с
                      </span>
                    )}
                  </div>
                  )
                )}

                {msg.type === 'file' && msg.fileUrl && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 2px' }}>
                    <button
                      type="button"
                      onClick={() => actionsRef.current.onSaveFile(msg)}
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
                        onClick={() => actionsRef.current.onPlayAudio(msg)}
                        style={{ width: 36, height: 36, borderRadius: '50%', border: 'none', background: appTheme.accent, color: '#0e1621', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        {isAudioPlaying ? <Pause size={15} /> : <Play size={15} />}
                      </button>
                      <div>
                        <div style={{ color: appTheme.text, fontSize: 13, fontWeight: 600 }}>
                          {msg.type === 'music'
                            ? msg.musicTitle
                            : msg.viewOnce
                            ? '1️⃣ Одноразовое голосовое'
                            : 'Голосовое сообщение'}
                        </div>
                        <div style={{ color: appTheme.textSub, fontSize: 11.5 }}>{formatDuration(msg.duration || 3)}</div>
                      </div>
                      {msg.viewOnce && !isMe && !msg.destroyed && (
                        <button
                          type="button"
                          onClick={() => actionsRef.current.onConsumeViewOnce?.(msg)}
                          style={{ background: 'rgba(251,146,60,0.16)', border: 'none', color: '#fb923c', borderRadius: 6, padding: '2px 7px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                        >
                          Скрыть
                        </button>
                      )}
                      {msg.type === 'voice' && (
                        <button
                          type="button"
                          onClick={() => actionsRef.current.onToggleTranscript(msg)}
                          style={{ background: 'rgba(255,255,255,0.08)', border: 'none', color: appTheme.accent, borderRadius: 6, padding: '2px 6px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                        >
                          Aa
                        </button>
                      )}
                    </div>
                    {transcriptText && <div style={{ fontSize: 12, color: appTheme.textSub, fontStyle: 'italic' }}>{transcriptText}</div>}
                  </div>
                )}

                {msg.type === 'video' && (msg.videoUrl || msg.fileUrl) && (
                  <div style={{ marginBottom: 4, borderRadius: 8, overflow: 'hidden', background: '#000' }}>
                    <video
                      src={msg.videoUrl || msg.fileUrl}
                      controls
                      playsInline
                      preload="metadata"
                      style={{ maxWidth: '100%', maxHeight: 330, display: 'block' }}
                    />
                  </div>
                )}

                {msg.type === 'poll' && (
                  <div style={{ minWidth: 230 }}>
                    <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>{msg.pollQuestion}</div>
                    {(msg.pollOptions || []).map((opt, oIdx) => {
                      const votesCount = Object.keys(opt.votes || {}).length;
                      const total = (msg.pollOptions || []).reduce((s, o) => s + Object.keys(o.votes || {}).length, 0);
                      const pct = total > 0 ? Math.round((votesCount / total) * 100) : 0;
                      const voted = !!opt.votes?.[meUid || ''];
                      return (
                        <button
                          type="button"
                          key={oIdx}
                          onClick={() => actionsRef.current.onTogglePollVote(msg, oIdx)}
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
                        <label
                          key={cIdx}
                          onClick={() => actionsRef.current.onToggleChecklistItem(msg, cIdx)}
                          style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4, cursor: 'pointer', color: appTheme.text, fontSize: 12.5 }}
                        >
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
                    onClick={() => actionsRef.current.onOpenExternal(`https://www.openstreetmap.org/?mlat=${msg.lat}&mlon=${msg.lng}#map=15/${msg.lat}/${msg.lng}`)}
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

                {!msg.captionAbove && decodedText && msg.type !== 'poll' && msg.type !== 'checklist' && msg.type !== 'location' && msg.type !== 'game' && (
                  <FormattedMessageText
                    text={decodedText}
                    color={appTheme.text}
                    accent={appTheme.accent}
                    fontSize={chatFontSize}
                    highlightQuery={searchQuery}
                    usersMap={usersMap}
                    customEmojiMap={customEmojiMap}
                    onCustomEmojiPress={(pid) => actionsRef.current.onOpenEmojiPack(pid)}
                    onMentionPress={(u) => usersMap[u] && actionsRef.current.onOpenUserProfile(usersMap[u])}
                    onCopyCode={(c) => actionsRef.current.onCopyCode(c)}
                  />
                )}

                {translationText && (
                  <div style={{ marginTop: 5, paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: 12.5, color: appTheme.accent }}>
                    {translationText}
                  </div>
                )}
              </>
            )}

            {Object.keys(reactions).length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                {Object.keys(reactions).map((em) => {
                  const users = reactions[em] || {};
                  const count = Object.keys(users).length;
                  if (count === 0) return null;
                  const mine = !!users[meUid || ''];
                  const ce = em.match(/^ce~([^~]+)~([^~]+)$/);
                  const ceUri = ce ? customEmojiMap[`${ce[1]}:${ce[2]}`] : '';
                  return (
                    <button
                      type="button"
                      key={em}
                      onClick={() => actionsRef.current.onToggleReaction(msg, em)}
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

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 3 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {chatType === 'channel' && (
                  <button
                    type="button"
                    onClick={() => actionsRef.current.onOpenComments(msg)}
                    style={{ background: 'transparent', border: 'none', color: appTheme.accent, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', padding: 0 }}
                  >
                    Комментарии ({Object.keys(msg.comments || {}).length})
                  </button>
                )}
                {msg.authorSignature && <span style={{ fontSize: 11, color: appTheme.textSub }}>{msg.authorSignature}</span>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: isMe ? 'rgba(255,255,255,0.62)' : appTheme.textSub, marginLeft: 'auto' }}>
                {chatType === 'channel' && viewsCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      actionsRef.current.onOpenViewers(msg);
                    }}
                    title={`Просмотры: ${viewsCount}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: 'inherit',
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    <Eye size={12} />
                    <span>{formatViewsCount(viewsCount)}</span>
                  </button>
                )}
                {msg.edited && <span>ред.</span>}
                <span>{formatTime(msg._atMs)}</span>
                {isMe && (
                  msg._sendStatus === 'error' ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        actionsRef.current.onRetryOptimistic?.(msg);
                      }}
                      title="Ошибка отправки — нажмите, чтобы повторить"
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 3, border: 'none',
                        background: 'transparent', color: '#f87171', fontSize: 11, fontWeight: 700,
                        cursor: 'pointer', padding: 0,
                      }}
                    >
                      <AlertCircle size={12} /> Повторить
                    </button>
                  ) : msg._sendStatus === 'sending' ? (
                    <Clock size={12} color="rgba(255,255,255,0.55)" />
                  ) : isReadByPeer ? (
                    <CheckCheck size={13} color={appTheme.accent} />
                  ) : (
                    <Check size={13} color="rgba(255,255,255,0.58)" />
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </React.Fragment>
  );
});

export interface ChatMessagesFeedProps {
  visibleMessages: MessageItem[];
  chatType: string;
  meUid?: string;
  meAvatar?: string;
  usersMap: Record<string, UserProfile>;
  customEmojiMap: Record<string, string>;
  appTheme: LiquidTheme;
  chatFontSize: number;
  searchQuery: string;
  selectionMode: boolean;
  selectedIds: string[];
  highlightMsgId: string;
  activeCtxMsgId: string;
  loadedPhotoIds: Record<string, boolean>;
  revealedSpoilers: Record<string, boolean>;
  translationsMap: Record<string, string>;
  transcriptsMap: Record<string, string>;
  globalAudioTrackId?: string;
  globalAudioPlaying: boolean;
  maxOtherReadAt?: number;
  hasMoreOlder?: boolean;
  onLoadOlder?: () => void;
  feedRef: React.RefObject<HTMLDivElement>;
  feedBottomRef: React.RefObject<HTMLDivElement>;
  onScroll: () => void;
  actionsRef: React.MutableRefObject<ChatFeedActions>;
}

export const ChatMessagesFeed: React.FC<ChatMessagesFeedProps> = React.memo(({
  visibleMessages,
  chatType,
  meUid,
  meAvatar,
  usersMap,
  customEmojiMap,
  appTheme,
  chatFontSize,
  searchQuery,
  selectionMode,
  selectedIds,
  highlightMsgId,
  activeCtxMsgId,
  loadedPhotoIds,
  revealedSpoilers,
  translationsMap,
  transcriptsMap,
  globalAudioTrackId,
  globalAudioPlaying,
  maxOtherReadAt = Number.MAX_SAFE_INTEGER,
  hasMoreOlder = false,
  onLoadOlder,
  feedRef,
  feedBottomRef,
  onScroll,
  actionsRef,
}) => {
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const canGroup = (m?: MessageItem) =>
    !!m &&
    !!m.uid &&
    chatType !== 'channel' &&
    !m.forwardedFrom &&
    m.type !== 'system' &&
    m.type !== 'call_log' &&
    m.type !== 'sticker' &&
    m.type !== 'video_note' &&
    m.type !== 'round' &&
    m.type !== 'circle' &&
    m.type !== 'game';

  return (
    <div
      ref={feedRef}
      onScroll={onScroll}
      className="tg-gpu-scroll"
      style={{
        flex: 1,
        padding: '10px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        position: 'relative',
      }}
    >
      {hasMoreOlder && onLoadOlder && (
        <div style={{ textAlign: 'center', margin: '4px 0 8px' }}>
          <button
            type="button"
            onClick={onLoadOlder}
            style={{
              padding: '5px 14px',
              borderRadius: 999,
              border: `1px solid ${appTheme.border}`,
              background: 'rgba(23,33,43,0.75)',
              color: appTheme.accent,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            ↑ Загрузить более ранние сообщения
          </button>
        </div>
      )}
      {visibleMessages.map((msg, idx) => {
        const isMe = msg.uid === meUid && !msg.isAi;
        const prev = visibleMessages[idx - 1];
        const next = visibleMessages[idx + 1];
        const curDay = formatDateBadge(msg._atMs || 0);
        const prevDay = prev ? formatDateBadge(prev._atMs || 0) : '';
        const nextDay = next ? formatDateBadge(next._atMs || 0) : '';
        const showDate = Boolean(curDay && curDay !== prevDay);

        const groupedPrev =
          !showDate &&
          canGroup(msg) &&
          canGroup(prev) &&
          prev!.uid === msg.uid &&
          !!prev!.isAi === !!msg.isAi &&
          Math.abs((msg._atMs || 0) - (prev!._atMs || 0)) < 180000;

        const groupedNext =
          curDay === nextDay &&
          canGroup(msg) &&
          canGroup(next) &&
          next!.uid === msg.uid &&
          !!next!.isAi === !!msg.isAi &&
          Math.abs((next!._atMs || 0) - (msg._atMs || 0)) < 180000;

        const isReadByPeer = maxOtherReadAt >= (msg._atMs || 0);

        return (
          <MessageRow
            key={msg.id}
            msg={msg}
            showDate={showDate}
            dateBadgeText={curDay}
            isMe={isMe}
            groupFirst={!groupedPrev}
            groupLast={!groupedNext}
            isReadByPeer={isReadByPeer}
            chatType={chatType}
            meUid={meUid}
            meAvatar={meAvatar}
            authorProfile={usersMap[msg.uid]}
            selected={selectedSet.has(msg.id)}
            selectionMode={selectionMode}
            isHighlighted={highlightMsgId === msg.id}
            isCtxActive={activeCtxMsgId === msg.id}
            isPhotoLoaded={!!loadedPhotoIds[msg.id]}
            isPhotoSpoilerRevealed={!!revealedSpoilers[msg.id]}
            translationText={translationsMap[msg.id]}
            transcriptText={transcriptsMap[msg.id]}
            isAudioPlaying={globalAudioTrackId === msg.id && globalAudioPlaying}
            appTheme={appTheme}
            chatFontSize={chatFontSize}
            searchQuery={searchQuery}
            usersMap={usersMap}
            customEmojiMap={customEmojiMap}
            actionsRef={actionsRef}
          />
        );
      })}
      <div ref={feedBottomRef} />
    </div>
  );
});
