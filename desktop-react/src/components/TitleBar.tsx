import React from 'react';
import { Lock, Moon, Palette, Pause, Play, Search, Shield, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { AppThemeKey } from '@/types';

interface TitleBarProps {
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

const THEME_CYCLE: AppThemeKey[] = ['dark', 'midnight', 'coffee-dark', 'moss'];

export const TitleBar: React.FC<TitleBarProps> = ({ onOpenSearch, onOpenSettings }) => {
  const {
    appTheme,
    appThemeKey,
    setAppTheme,
    globalAudioTrack,
    globalAudioPlaying,
    globalAudioProgress,
    globalAudioSpeed,
    toggleGlobalAudioPause,
    closeGlobalAudio,
    cycleGlobalAudioSpeed,
    seekGlobalAudio,
    isAfk,
    systemDndBusy,
    screenProtection,
    pinCode,
    lockNow,
    setActiveChatId,
  } = useApp();

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(appThemeKey);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    setAppTheme(next);
  };

  return (
    <div className="nc-titlebar" style={{ background: appTheme.rail, borderBottomColor: appTheme.border }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span
          style={{
            width: 18, height: 18, borderRadius: 6,
            background: `linear-gradient(135deg, ${appTheme.accent}, #8b5cf6)`,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 11, fontWeight: 900, color: '#fff',
          }}
        >
          🥟
        </span>
        <span style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700, letterSpacing: 0.2 }}>
          NonsenseChat Desktop
        </span>
        <span style={{ color: appTheme.textSub, fontSize: 10.5, fontWeight: 600 }}>v3.0 · C++ / Py / TS</span>

        {screenProtection && (
          <span
            className="nc-nodrag"
            onClick={onOpenSettings}
            title="Анти-скриншот Win32 включён"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700,
              color: '#34d399', background: 'rgba(16,185,129,0.16)', padding: '1px 6px', borderRadius: 999, cursor: 'pointer',
            }}
          >
            <Shield size={10} /> Защита
          </span>
        )}
        {isAfk && (
          <span style={{ fontSize: 10, fontWeight: 700, color: '#fbbf24', background: 'rgba(245,158,11,0.16)', padding: '1px 6px', borderRadius: 999 }}>
            Отошёл
          </span>
        )}
        {systemDndBusy && (
          <span
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700,
              color: '#c084fc', background: 'rgba(168,85,247,0.16)', padding: '1px 6px', borderRadius: 999,
            }}
          >
            <Moon size={10} /> Игровой DND
          </span>
        )}
      </div>

      {/* Inline Global Audio Bar (Telegram Desktop style right inside titlebar) */}
      {globalAudioTrack ? (
        <div
          className="nc-nodrag"
          style={{
            display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.06)',
            border: `1px solid ${appTheme.border}`, borderRadius: 999, padding: '2px 10px', maxWidth: 420,
          }}
        >
          <button
            type="button"
            onClick={toggleGlobalAudioPause}
            style={{ background: 'transparent', border: 'none', color: appTheme.accent, cursor: 'pointer', display: 'flex' }}
          >
            {globalAudioPlaying ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <span
            onClick={() => setActiveChatId(globalAudioTrack.chatId)}
            style={{
              color: appTheme.text, fontSize: 11, fontWeight: 600, maxWidth: 165,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer',
            }}
            title={globalAudioTrack.title}
          >
            {globalAudioTrack.title}
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(globalAudioProgress * 100)}
            onChange={(e) => seekGlobalAudio(Number(e.target.value) / 100)}
            style={{ width: 72, accentColor: appTheme.accent, cursor: 'pointer' }}
          />
          <button
            type="button"
            onClick={cycleGlobalAudioSpeed}
            style={{
              background: appTheme.accentSoft, color: appTheme.accent, border: 'none',
              borderRadius: 999, padding: '0 6px', fontSize: 10, fontWeight: 800, cursor: 'pointer',
            }}
          >
            {globalAudioSpeed}x
          </button>
          <button
            type="button"
            onClick={closeGlobalAudio}
            style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', display: 'flex' }}
          >
            <X size={13} />
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="nc-nodrag"
            onClick={onOpenSearch}
            title="Глобальный поиск (Ctrl+K)"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              background: 'rgba(255,255,255,0.06)', border: `1px solid ${appTheme.border}`,
              color: appTheme.textSub, borderRadius: 999, padding: '2px 10px', fontSize: 11, cursor: 'pointer',
            }}
          >
            <Search size={11} /> Поиск Ctrl+K
          </button>
          {pinCode && (
            <button
              type="button"
              className="nc-nodrag"
              onClick={lockNow}
              title="Заблокировать PIN-кодом"
              style={{
                background: 'rgba(255,255,255,0.06)', border: `1px solid ${appTheme.border}`,
                color: appTheme.textSub, borderRadius: 999, padding: '2px 7px', cursor: 'pointer', display: 'inline-flex',
              }}
            >
              <Lock size={11} />
            </button>
          )}
          <button
            type="button"
            className="nc-nodrag"
            onClick={cycleTheme}
            title={`Тема: ${appTheme.label}`}
            style={{
              background: 'rgba(255,255,255,0.06)', border: `1px solid ${appTheme.border}`,
              color: appTheme.textSub, borderRadius: 999, padding: '2px 7px', cursor: 'pointer', display: 'inline-flex',
            }}
          >
            <Palette size={11} />
          </button>
        </div>
      )}
    </div>
  );
};
