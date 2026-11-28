import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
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
  depth?: number;
}> = React.memo(({
  line,
  accent,
  fontSize,
  highlightQuery,
  usersMap,
  onMentionPress,
  onHashtagPress,
  onCopyCode,
  onTimecodePress,
  depth = 0,
}) => {
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const tokenRegex =
    /(\|\|[^|\n]+\|\||`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|(?<!\*)\*[^*\n]+\*(?!\*)|https?:\/\/[^\s<>"']+|@[a-zA-Zа-яА-ЯёЁ0-9_]+|#[a-zA-Zа-яА-ЯёЁ0-9_]+|\b\d{1,2}:\d{2}\b)/g;
  const parts = line.split(tokenRegex);

  const renderNested = (inner: string, keyPrefix: string) =>
    depth < 2 ? (
      <InlineFormattedSegment
        key={keyPrefix}
        line={inner}
        accent={accent}
        fontSize={fontSize}
        highlightQuery={highlightQuery}
        usersMap={usersMap}
        onMentionPress={onMentionPress}
        onHashtagPress={onHashtagPress}
        onCopyCode={onCopyCode}
        onTimecodePress={onTimecodePress}
        depth={depth + 1}
      />
    ) : (
      renderHighlighted(inner, highlightQuery || '', keyPrefix)
    );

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
              className={`tg-text-spoiler${isRev ? ' revealed' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setRevealed((p) => ({ ...p, [idx]: !p[idx] }));
              }}
              title={isRev ? 'Нажмите, чтобы скрыть' : 'Спойлер — нажмите, чтобы открыть'}
            >
              {renderNested(inner, `sp_${idx}`)}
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
              title="Нажмите, чтобы скопировать код"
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

        const mdLink = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/i);
        if (mdLink) {
          const label = mdLink[1];
          const href = mdLink[2];
          return (
            <a
              key={idx}
              href={href}
              title={href}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                desktopBridge.openExternal(href);
              }}
              style={{ color: accent, textDecoration: 'underline', textUnderlineOffset: '2px', cursor: 'pointer' }}
            >
              {label}
            </a>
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
          return <strong key={idx}>{renderNested(part.slice(2, -2), `b_${idx}`)}</strong>;
        }
        if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
          return (
            <u key={idx} style={{ textDecorationThickness: '1.5px', textUnderlineOffset: '2px' }}>
              {renderNested(part.slice(2, -2), `u_${idx}`)}
            </u>
          );
        }
        if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
          return (
            <del key={idx} style={{ opacity: 0.76 }}>
              {renderNested(part.slice(2, -2), `s_${idx}`)}
            </del>
          );
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2 && !part.startsWith('**')) {
          return <em key={idx}>{renderNested(part.slice(1, -1), `i_${idx}`)}</em>;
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
});

const CodeFenceBlock: React.FC<{
  lang: string;
  code: string;
  accent: string;
  onCopyCode?: (code: string) => void;
}> = ({ lang, code, accent, onCopyCode }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div
      style={{
        margin: '4px 0',
        borderRadius: 9,
        overflow: 'hidden',
        background: 'rgba(10, 15, 25, 0.78)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '3px 9px',
          background: 'rgba(255,255,255,0.05)',
          fontSize: 10.5,
          color: accent,
          fontWeight: 600,
        }}
      >
        <span>{lang || 'code'}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onCopyCode) onCopyCode(code);
            else desktopBridge.copyText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'rgba(255,255,255,0.75)',
            fontSize: 10.5,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          {copied ? <Check size={11} color="#4ade80" /> : <Copy size={11} />}
          {copied ? 'Скопировано' : 'Копировать'}
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          padding: '7px 10px',
          fontFamily: 'Consolas, monospace',
          fontSize: 12.5,
          lineHeight: 1.4,
          color: '#a5f3fc',
          overflowX: 'auto',
          whiteSpace: 'pre-wrap',
        }}
      >
        {code}
      </pre>
    </div>
  );
};

interface TextBlock {
  kind: 'code' | 'quote' | 'lines';
  lang?: string;
  lines: string[];
}

function splitMarkdownBlocks(rawText: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  const allLines = String(rawText).split('\n');
  let i = 0;

  while (i < allLines.length) {
    const line = allLines[i];
    const fenceOpen = line.match(/^```([a-zA-Z0-9_+-]*)\s*$/);
    if (fenceOpen) {
      const codeLines: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < allLines.length) {
        if (/^```\s*$/.test(allLines[j])) {
          closed = true;
          break;
        }
        codeLines.push(allLines[j]);
        j++;
      }
      if (closed) {
        blocks.push({ kind: 'code', lang: fenceOpen[1] || '', lines: codeLines });
        i = j + 1;
        continue;
      }
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < allLines.length && /^\s*>\s?/.test(allLines[i])) {
        quoteLines.push(allLines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      blocks.push({ kind: 'quote', lines: quoteLines });
      continue;
    }

    const last = blocks[blocks.length - 1];
    if (last && last.kind === 'lines') last.lines.push(line);
    else blocks.push({ kind: 'lines', lines: [line] });
    i++;
  }

  return blocks;
}

export const FormattedMessageText: React.FC<FormattedMessageTextProps> = React.memo(({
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
    const clean = String(text).replace(/\|\|[^|\n]+\|\|/g, '');
    const mdMatch = clean.match(/\[[^\]]+\]\((https?:\/\/[^\s)]+)\)/i);
    const bareMatch = clean.match(/https?:\/\/[^\s<>"')]+/i);
    const raw = mdMatch?.[1] || bareMatch?.[0];
    if (!raw) return null;
    try {
      const u = new URL(raw);
      return { raw, host: u.hostname.replace(/^www\./, ''), path: u.pathname !== '/' ? u.pathname : '' };
    } catch {
      return { raw, host: raw.replace(/^https?:\/\//i, '').split('/')[0], path: '' };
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
              onClick={(e) => {
                e.stopPropagation();
                onCustomEmojiPress?.(pid, iid);
              }}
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

  const blocks = splitMarkdownBlocks(String(text));
  const ceSize = Math.round(fontSize * 1.45);

  const renderRichLine = (line: string, keyPrefix: string) => {
    const segments = line.split(/(\[ce:[^:\]]+:[^:\]]+\])/g).filter(Boolean);
    return (
      <div key={keyPrefix} style={{ minHeight: line ? undefined : 10 }}>
        {segments.map((seg, sIdx) => {
          const ceMatch = seg.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
          if (ceMatch) {
            const pid = ceMatch[1];
            const iid = ceMatch[2];
            const uri = customEmojiMap?.[`${pid}:${iid}`];
            return (
              <button
                type="button"
                key={`ce_${keyPrefix}_${sIdx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCustomEmojiPress?.(pid, iid);
                }}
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
              key={`seg_${keyPrefix}_${sIdx}`}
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
  };

  return (
    <div className="selectable" style={{ color, fontSize, lineHeight: 1.45, wordBreak: 'break-word' }}>
      {blocks.map((block, bIdx) => {
        if (block.kind === 'code') {
          return (
            <CodeFenceBlock
              key={`blk_${bIdx}`}
              lang={block.lang || ''}
              code={block.lines.join('\n')}
              accent={accent}
              onCopyCode={onCopyCode}
            />
          );
        }
        if (block.kind === 'quote') {
          return (
            <blockquote
              key={`blk_${bIdx}`}
              style={{
                margin: '4px 0',
                padding: '4px 9px',
                borderLeft: `3px solid ${accent}`,
                background: 'rgba(255,255,255,0.06)',
                borderRadius: '0 8px 8px 0',
              }}
            >
              {block.lines.map((ql, qIdx) => renderRichLine(ql, `q_${bIdx}_${qIdx}`))}
            </blockquote>
          );
        }
        return (
          <React.Fragment key={`blk_${bIdx}`}>
            {block.lines.map((l, lIdx) => renderRichLine(l, `l_${bIdx}_${lIdx}`))}
          </React.Fragment>
        );
      })}

      {firstUrl && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            desktopBridge.openExternal(firstUrl.raw);
          }}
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
});
