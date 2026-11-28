import React from 'react';
import { CREATOR_UID, FEMALE_UIDS, PREFIX_STYLES } from '@/constants/catalogs';
import { UserProfile } from '@/types';
import { useApp } from '@/context/AppContext';
import { soundEngine } from '@/services/soundEngine';

export const SpecialBadges: React.FC<{ uid?: string; user?: UserProfile | null; large?: boolean }> = ({
  uid,
  user,
  large = false,
}) => {
  const resolvedUid = uid || user?.uid || '';
  const isCreator = resolvedUid === CREATOR_UID;
  const isFemale = (!!resolvedUid && FEMALE_UIDS.has(resolvedUid)) || user?.gender === 'female';
  const isVerified = !!user?.verified;
  if (!isCreator && !isFemale && !isVerified) return null;

  const sz = large ? 19 : 15;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
      {isVerified && (
        <span
          title="Подтверждённый аккаунт"
          style={{
            width: sz, height: sz, borderRadius: '50%', background: '#38bdf8', color: '#000',
            fontSize: large ? 10 : 9, fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          }}
        >✓</span>
      )}
      {isFemale && (
        <span
          title="Девушка"
          style={{
            width: sz, height: sz, borderRadius: '50%', background: '#ec4899', color: '#fff',
            fontSize: large ? 11 : 9.5, fontWeight: 900, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          }}
        >♀</span>
      )}
      {isCreator && (
        <span
          title="Создатель NonsenseChat"
          style={{
            background: 'rgba(139, 92, 246, 0.28)', border: '1px solid #8b5cf6', borderRadius: 999,
            padding: large ? '1px 7px' : '0px 5px', color: '#c4b5fd', fontSize: large ? 10.5 : 9, fontWeight: 800,
          }}
        >&lt;/&gt;</span>
      )}
    </span>
  );
};

export const PrefixBadge: React.FC<{
  text?: string;
  styleKey?: string;
  soundUrl?: string;
}> = ({ text, styleKey = 'gold', soundUrl }) => {
  const { showToast } = useApp();
  if (!text) return null;
  const st = PREFIX_STYLES[styleKey] || PREFIX_STYLES.gold;
  return (
    <button
      type="button"
      onClick={(e) => {
        if (soundUrl) {
          e.stopPropagation();
          soundEngine.playPrefixSound(soundUrl);
          showToast(text, '🔊 Звук префикса', 'info');
        }
      }}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 3,
        padding: '1px 7px',
        borderRadius: 999,
        fontSize: 10.5,
        fontWeight: 800,
        background: st.bg,
        color: st.text,
        border: `1px solid ${st.border}`,
        cursor: soundUrl ? 'pointer' : 'default',
        flexShrink: 0,
        whiteSpace: 'nowrap',
      }}
      title={soundUrl ? 'Нажмите, чтобы проиграть звук префикса' : text}
    >
      {soundUrl && <span style={{ fontSize: 9 }}>🔊</span>}
      <span>{text}</span>
    </button>
  );
};

export const FramedAvatar: React.FC<{
  uri?: string;
  name?: string;
  size?: number;
  frameId?: string;
  online?: boolean;
  onClick?: () => void;
}> = ({ uri, name = '?', size = 44, frameId = 'none', online = false, onClick }) => {
  const { appTheme } = useApp();
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const frameCls =
    frameId && frameId !== 'none' ? `frame-${frameId}` : '';

  return (
    <div
      onClick={onClick}
      className={frameCls}
      style={{
        width: size,
        height: size,
        minWidth: size,
        borderRadius: '50%',
        position: 'relative',
        cursor: onClick ? 'pointer' : 'default',
        background: `linear-gradient(135deg, ${appTheme.accentSoft}, rgba(255,255,255,0.08))`,
        border: !frameCls ? `1px solid ${appTheme.border}` : undefined,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
      }}
    >
      {uri ? (
        <img
          src={uri}
          alt={name}
          style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        <span style={{ color: appTheme.text, fontWeight: 800, fontSize: Math.round(size * 0.4) }}>{initial}</span>
      )}
      {online && (
        <span
          style={{
            position: 'absolute',
            bottom: 0,
            right: 0,
            width: Math.max(10, Math.round(size * 0.25)),
            height: Math.max(10, Math.round(size * 0.25)),
            borderRadius: '50%',
            background: '#22c55e',
            border: `2px solid ${appTheme.canvas}`,
          }}
        />
      )}
    </div>
  );
};
