import React, { useMemo, useState } from 'react';
import { UserProfile } from '@/types';
import { desktopBridge } from '@/services/desktopBridge';

interface FormattedMessageTextProps {
  text: string;
  color: string;
  accent: string;
  fontSize?: number;
  highlightQuery?: string;
  usersMap?: Record<string, UserProfile>;
  customEmojiMap?: Record<string, string>;
  onCustomEmojiPress?: (packId: string, itemId: string) => void;
  onMentionPress?: (uid: string) => void;
  onHashtagPress?: (tag: string) => void;
  onCopyCode?: (code: string) => void;
  onTimecodePress?: (seconds: number) => void;
}

function renderHighlighted(str: string, query: string, keyPrefix: string) {
  if (!query.trim()) return <React.Fragment key={keyPrefix}>{str}</React.Fragment>;
  const q = query.trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = str.split(regex);
  return (
    <React.Fragment key={keyPrefix}>
      {parts.map((part, idx) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark
            key={idx}
            style={{
              background: 'rgba(250, 204, 21, 0.35)',
              color: '#fef08a',
              fontWeight: 800,
              borderRadius: 4,
              padding: '0 2px',
            }}
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </React.Fragment>
  );
}

const InlineFormattedSegment: React.FC<{
  line: string;
  accent: string;
  fontSize: number;
  highlightQuery?: string;
  usersMap?: Record<string, UserProfile>;
  onMentionPress?: (uid: string) => void;
  onHashtagPress?: (tag: string) => void;
  onCopyCode?: (code: string) => void;
  onTimecodePress?: (seconds: number) => void;
}> = ({
  line,
  accent,
  fontSize,
  highlightQuery,
  usersMap,
  onMentionPress,
  onHashtagPress,
  onCopyCode,
  onTimecodePress,
}) => {
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const tokenRegex =
    /(\|\|[^|\n]+\|\||`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|https?:\/\/[^\s<>"']+|@[a-zA-Zа-яА-ЯёЁ0-9_]+|#[a-zA-Zа-яА-ЯёЁ0-9_]+|\b\d{1,2}:\d{2}\b)/g;
  const parts = line.split(tokenRegex);

  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null;

        if (part.startsWith('||') && part.endsWith('||') && part.length > 4) {
          const inner = part.slice(2, -2);
          const isRev = !!revealed[idx];
          return (
            <span
              key={idx}
              onClick={(e) => {
                e.stopPropagation();
                setRevealed((p) => ({ ...p, [idx]: !p[idx] }));
              }}
              title={isRev ? 'Нажмите чтобы скрыть' : 'Спойлер — нажмите чтобы открыть'}
              style={{
                cursor: 'pointer',
                background: isRev ? 'rgba(255,255,255,0.08)' : 'rgba(148,163,184,0.34)',
                color: isRev ? 'inherit' : 'transparent',
                borderRadius: 5,
                padding: '0 4px',
                textShadow: isRev ? 'none' : '0 0 8px rgba(255,255,255,0.6)',
                transition: 'all 0.15s',
              }}
            >
              {inner}
            </span>
          );
        }

        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          const codeVal = part.slice(1, -1);
          return (
            <code
              key={idx}
              onClick={(e) => {
                e.stopPropagation();
                if (onCopyCode) onCopyCode(codeVal);
                else desktopBridge.copyText(codeVal);
              }}
              title="Нажмите чтобы скопировать код"
              style={{
                fontFamily: 'Consolas, monospace',
                fontSize: Math.max(12, fontSize - 1),
                background: 'rgba(15, 23, 42, 0.72)',
                color: '#a5f3fc',
                padding: '1px 5px',
                borderRadius: 5,
                cursor: 'pointer',
              }}
            >
              {codeVal}
            </code>
          );
        }

        if (/^\d{1,2}:\d{2}$/.test(part) && onTimecodePress) {
          const [mm, ss] = part.split(':').map((n) => parseInt(n, 10) || 0);
          return (
            <span
              key={idx}
              onClick={(e) => {
                e.stopPropagation();
                onTimecodePress(mm * 60 + ss);
              }}
              style={{ color: accent, fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}
            >
              {part}
            </span>
          );
        }

        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return <strong key={idx}>{renderHighlighted(part.slice(2, -2), highlightQuery || '', `b_${idx}`)}</strong>;
        }
        if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
          return <del key={idx} style={{ opacity: 0.75 }}>{renderHighlighted(part.slice(2, -2), highlightQuery || '', `s_${idx}`)}</del>;
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return <em key={idx}>{renderHighlighted(part.slice(1, -1), highlightQuery || '', `i_${idx}`)}</em>;
        }
        if (/^https?:\/\//i.test(part)) {
          return (
            <a
              key={idx}
              href={part}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                desktopBridge.openExternal(part);
              }}
              style={{ color: accent, textDecoration: 'underline', cursor: 'pointer' }}
            >
              {part}
            </a>
          );
        }
        if (part.startsWith('#') && part.length > 1) {
          return (
            <span
              key={idx}
              onClick={(e) => {
                if (onHashtagPress) {
                  e.stopPropagation();
                  onHashtagPress(part);
                }
              }}
              style={{ color: accent, fontWeight: 700, cursor: onHashtagPress ? 'pointer' : 'default' }}
            >
              {part}
            </span>
          );
        }
        if (part.startsWith('@') && part.length > 1) {
          const handle = part.slice(1).toLowerCase();
          const matchedUser = usersMap
            ? Object.values(usersMap).find(
                (u) => (u.nickLower || u.nick || '').toLowerCase() === handle || u.nick.toLowerCase() === handle
              )
            : undefined;
          return (
            <span
              key={idx}
              onClick={(e) => {
                if (matchedUser && onMentionPress) {
                  e.stopPropagation();
                  onMentionPress(matchedUser.uid);
                }
              }}
              style={{
                color: accent,
                fontWeight: 700,
                textDecoration: matchedUser ? 'underline' : 'none',
                cursor: matchedUser ? 'pointer' : 'default',
              }}
            >
              {part}
            </span>
          );
        }
        return renderHighlighted(part, highlightQuery || '', `t_${idx}`);
      })}
    </>
  );
};

export const FormattedMessageText: React.FC<FormattedMessageTextProps> = ({
  text,
  color,
  accent,
  fontSize = 14,
  highlightQuery,
  usersMap,
  customEmojiMap,
  onCustomEmojiPress,
  onMentionPress,
  onHashtagPress,
  onCopyCode,
  onTimecodePress,
}) => {
  const firstUrl = useMemo(() => {
    if (!text) return null;
    const m = String(text).match(/https?:\/\/[^\s<>"']+/i);
    if (!m) return null;
    try {
      const u = new URL(m[0]);
      return { raw: m[0], host: u.hostname.replace(/^www\./, ''), path: u.pathname !== '/' ? u.pathname : '' };
    } catch {
      return { raw: m[0], host: m[0].replace(/^https?:\/\//i, '').split('/')[0], path: '' };
    }
  }, [text]);

  if (!text) return null;
  const trimmedAll = String(text).trim();
  const isJumboCustomOnly = /^(\s*\[ce:[^:\]]+:[^:\]]+\]\s*){1,4}$/.test(trimmedAll);

  if (isJumboCustomOnly) {
    const tokens = trimmedAll.match(/\[ce:[^:\]]+:[^:\]]+\]/g) || [];
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {tokens.map((tok, i) => {
          const m = tok.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
          const pid = m?.[1] || '';
          const iid = m?.[2] || '';
          const uri = customEmojiMap?.[`${pid}:${iid}`];
          return (
            <button
              type="button"
              key={`${pid}_${iid}_${i}`}
              onClick={(e) => { e.stopPropagation(); onCustomEmojiPress?.(pid, iid); }}
              style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer' }}
            >
              {uri ? (
                <img src={uri} alt="" style={{ width: 46, height: 46, borderRadius: 10, objectFit: 'cover', display: 'block' }} />
              ) : (
                <span style={{ fontSize: 32 }}>🎨</span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  const lines = String(text).split('\n');
  const ceSize = Math.round(fontSize * 1.45);

  return (
    <div className="selectable" style={{ color, fontSize, lineHeight: 1.45, wordBreak: 'break-word' }}>
      {lines.map((line, lIdx) => {
        const segments = line.split(/(\[ce:[^:\]]+:[^:\]]+\])/g).filter(Boolean);
        return (
          <div key={lIdx} style={{ minHeight: line ? undefined : 10 }}>
            {segments.map((seg, sIdx) => {
              const ceMatch = seg.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
              if (ceMatch) {
                const pid = ceMatch[1];
                const iid = ceMatch[2];
                const uri = customEmojiMap?.[`${pid}:${iid}`];
                return (
                  <button
                    type="button"
                    key={`ce_${lIdx}_${sIdx}`}
                    onClick={(e) => { e.stopPropagation(); onCustomEmojiPress?.(pid, iid); }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      margin: '0 2px',
                      verticalAlign: 'middle',
                      cursor: 'pointer',
                      display: 'inline-flex',
                    }}
                  >
                    {uri ? (
                      <img src={uri} alt="" style={{ width: ceSize, height: ceSize, borderRadius: 5, objectFit: 'cover' }} />
                    ) : (
                      <span>🎨</span>
                    )}
                  </button>
                );
              }
              return (
                <InlineFormattedSegment
                  key={`seg_${lIdx}_${sIdx}`}
                  line={seg}
                  accent={accent}
                  fontSize={fontSize}
                  highlightQuery={highlightQuery}
                  usersMap={usersMap}
                  onMentionPress={onMentionPress}
                  onHashtagPress={onHashtagPress}
                  onCopyCode={onCopyCode}
                  onTimecodePress={onTimecodePress}
                />
              );
            })}
          </div>
        );
      })}
      {firstUrl && (
        <div
          onClick={(e) => { e.stopPropagation(); desktopBridge.openExternal(firstUrl.raw); }}
          style={{
            marginTop: 6,
            paddingLeft: 9,
            borderLeft: `2.5px solid ${accent}`,
            background: 'rgba(255,255,255,0.05)',
            borderRadius: '0 8px 8px 0',
            padding: '5px 8px',
            cursor: 'pointer',
          }}
        >
          <div style={{ color: accent, fontSize: 11.5, fontWeight: 700 }}>{firstUrl.host}</div>
          <div style={{ opacity: 0.72, fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 320 }}>
            {firstUrl.path || firstUrl.raw}
          </div>
        </div>
      )}
    </div>
  );
};
