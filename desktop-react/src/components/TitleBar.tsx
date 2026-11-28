import React from 'react';
import { Lock, Pause, Play, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';

interface TitleBarProps {
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = () => {
  const {
    appTheme,
    globalAudioTrack,
    globalAudioPlaying,
    globalAudioProgress,
    globalAudioSpeed,
    toggleGlobalAudioPause,
    closeGlobalAudio,
    cycleGlobalAudioSpeed,
    seekGlobalAudio,
    pinCode,
    lockNow,
    setActiveChatId,
  } = useApp();

  return (
    <div className="nc-titlebar" style={{ background: appTheme.rail, borderBottomColor: appTheme.border }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ color: appTheme.textSub, fontSize: 12, fontWeight: 600 }}>
          NonsenseChat
        </span>
      </div>

      {globalAudioTrack ? (
        <div
          className="nc-nodrag"
          style={{
            display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.05)',
            borderRadius: 999, padding: '2px 10px', maxWidth: 400,
          }}
        >
          <button
            type="button"
            onClick={toggleGlobalAudioPause}
            style={{ background: 'transparent', border: 'none', color: appTheme.accent, cursor: 'pointer', display: 'flex' }}
          >
            {globalAudioPlaying ? <Pause size={12} /> : <Play size={12} />}
          </button>
          <span
            onClick={() => setActiveChatId(globalAudioTrack.chatId)}
            style={{
              color: appTheme.text, fontSize: 11, fontWeight: 600, maxWidth: 170,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer',
            }}
          >
            {globalAudioTrack.title}
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(globalAudioProgress * 100)}
            onChange={(e) => seekGlobalAudio(Number(e.target.value) / 100)}
            style={{ width: 68, accentColor: appTheme.accent, cursor: 'pointer' }}
          />
          <button
            type="button"
            onClick={cycleGlobalAudioSpeed}
            style={{
              background: appTheme.accentSoft, color: appTheme.accent, border: 'none',
              borderRadius: 999, padding: '0 5px', fontSize: 10, fontWeight: 700, cursor: 'pointer',
            }}
          >
            {globalAudioSpeed}x
          </button>
          <button
            type="button"
            onClick={closeGlobalAudio}
            style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', display: 'flex' }}
          >
            <X size={12} />
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {pinCode && (
            <button
              type="button"
              className="nc-nodrag"
              onClick={lockNow}
              title="Заблокировать"
              style={{
                background: 'transparent', border: 'none', color: appTheme.textSub,
                padding: '2px 6px', cursor: 'pointer', display: 'inline-flex',
              }}
            >
              <Lock size={12} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
