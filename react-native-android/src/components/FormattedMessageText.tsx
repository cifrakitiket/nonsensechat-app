import React, { useMemo, useState } from 'react';
import { Image, Linking, NativeModules, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { triggerHaptic } from '../services/firebase';
import { UserProfile } from '../context/AppContext';

function copyCodeNative(code: string, onCopyCode?: (code: string) => void) {
  try {
    if (NativeModules.NativeCoreModule?.copyToClipboard) {
      NativeModules.NativeCoreModule.copyToClipboard(code);
    }
  } catch (_) {}
  if (onCopyCode) onCopyCode(code);
}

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

function renderHighlighted(
  str: string,
  query: string,
  baseStyle: any,
  keyPrefix: string
) {
  if (!query.trim()) {
    return (
      <Text key={keyPrefix} style={baseStyle}>
        {str}
      </Text>
    );
  }
  const q = query.trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = str.split(regex);
  return (
    <Text key={keyPrefix} style={baseStyle}>
      {parts.map((part, idx) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <Text key={idx} style={styles.highlight}>
            {part}
          </Text>
        ) : (
          part
        )
      )}
    </Text>
  );
}

function InlineFormattedLine({
  line,
  color,
  accent,
  fontSize,
  highlightQuery,
  usersMap,
  onMentionPress,
  onHashtagPress,
  onCopyCode,
  onTimecodePress,
}: {
  line: string;
  color: string;
  accent: string;
  fontSize: number;
  highlightQuery?: string;
  usersMap?: Record<string, UserProfile>;
  onMentionPress?: (uid: string) => void;
  onHashtagPress?: (tag: string) => void;
  onCopyCode?: (code: string) => void;
  onTimecodePress?: (seconds: number) => void;
}) {
  const [revealedMap, setRevealedMap] = useState<Record<number, boolean>>({});

  // Tokenize: ||spoiler||, `code`, [label](url), **bold**, __underline__, ~~strike~~, *italic*, https://url, @mention, #hashtag, mm:ss timecode
  const tokenRegex =
    /(\|\|[^|\n]+\|\||`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|https?:\/\/[^\s<>"']+|@[a-zA-Zа-яА-ЯёЁ0-9_]+|#[a-zA-Zа-яА-ЯёЁ0-9_]+|\b\d{1,2}:\d{2}\b)/g;
  const parts = line.split(tokenRegex);

  const baseStyle = {
    color,
    fontSize,
    lineHeight: Math.round(fontSize * 1.4),
  };

  return (
    <Text style={baseStyle}>
      {parts.map((part, idx) => {
        if (!part) return null;

        if (part.startsWith('||') && part.endsWith('||') && part.length > 4) {
          const inner = part.slice(2, -2);
          const revealed = !!revealedMap[idx];
          return (
            <Text
              key={idx}
              onPress={() => {
                triggerHaptic(8);
                setRevealedMap((prev) => ({ ...prev, [idx]: !prev[idx] }));
              }}
              style={[baseStyle, revealed ? styles.spoilerRevealed : styles.spoilerHidden]}
            >
              {revealed ? inner : '▒'.repeat(Math.min(18, Math.max(4, inner.length)))}
            </Text>
          );
        }

        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          const codeVal = part.slice(1, -1);
          return (
            <Text
              key={idx}
              onPress={() => {
                triggerHaptic(10);
                if (NativeModules.NativeCoreModule?.copyToClipboard || onCopyCode) {
                  copyCodeNative(codeVal, onCopyCode);
                } else {
                  Share.share({ message: codeVal }).catch(() => {});
                }
              }}
              style={[styles.codeInline, { fontSize: Math.max(12, fontSize - 1) }]}
            >
              {' '}
              {codeVal}{' '}
            </Text>
          );
        }

        const mdLink = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/i);
        if (mdLink) {
          return (
            <Text
              key={idx}
              onPress={() => Linking.openURL(mdLink[2]).catch(() => {})}
              style={[baseStyle, { color: accent, textDecorationLine: 'underline', fontWeight: '600' }]}
            >
              {mdLink[1]}
            </Text>
          );
        }

        if (/^\d{1,2}:\d{2}$/.test(part) && onTimecodePress) {
          const [mm, ss] = part.split(':').map((n) => parseInt(n, 10) || 0);
          return (
            <Text
              key={idx}
              onPress={() => {
                triggerHaptic(8);
                onTimecodePress(mm * 60 + ss);
              }}
              style={[baseStyle, { color: accent, fontWeight: '700', textDecorationLine: 'underline' }]}
            >
              {part}
            </Text>
          );
        }

        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return renderHighlighted(
            part.slice(2, -2),
            highlightQuery || '',
            [baseStyle, { fontWeight: '800' }],
            `b_${idx}`
          );
        }

        if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
          return renderHighlighted(
            part.slice(2, -2),
            highlightQuery || '',
            [baseStyle, { textDecorationLine: 'underline' }],
            `u_${idx}`
          );
        }

        if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
          return renderHighlighted(
            part.slice(2, -2),
            highlightQuery || '',
            [baseStyle, { textDecorationLine: 'line-through', opacity: 0.78 }],
            `s_${idx}`
          );
        }

        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return renderHighlighted(
            part.slice(1, -1),
            highlightQuery || '',
            [baseStyle, { fontStyle: 'italic' }],
            `i_${idx}`
          );
        }

        if (/^https?:\/\//i.test(part)) {
          return (
            <Text
              key={idx}
              onPress={() => Linking.openURL(part).catch(() => {})}
              style={[baseStyle, { color: accent, textDecorationLine: 'underline' }]}
            >
              {part}
            </Text>
          );
        }

        if (part.startsWith('#') && part.length > 1) {
          return (
            <Text
              key={idx}
              onPress={() => {
                if (onHashtagPress) {
                  triggerHaptic(8);
                  onHashtagPress(part);
                }
              }}
              style={[baseStyle, { color: accent, fontWeight: '700' }]}
            >
              {part}
            </Text>
          );
        }

        if (part.startsWith('@') && part.length > 1) {
          const handle = part.slice(1).toLowerCase();
          const matchedUser = usersMap
            ? Object.values(usersMap).find(
                (u) =>
                  (u.nickLower || u.nick || '').toLowerCase() === handle ||
                  u.nick.toLowerCase() === handle
              )
            : undefined;
          return (
            <Text
              key={idx}
              onPress={() => {
                if (matchedUser && onMentionPress) {
                  triggerHaptic(8);
                  onMentionPress(matchedUser.uid);
                }
              }}
              style={[
                baseStyle,
                {
                  color: accent,
                  fontWeight: '700',
                  textDecorationLine: matchedUser ? 'underline' : 'none',
                },
              ]}
            >
              {part}
            </Text>
          );
        }

        return renderHighlighted(part, highlightQuery || '', baseStyle, `t_${idx}`);
      })}
    </Text>
  );
}

interface MdBlock {
  kind: 'code' | 'quote' | 'lines';
  lang?: string;
  lines: string[];
}

function splitMarkdownBlocks(rawText: string): MdBlock[] {
  const blocks: MdBlock[] = [];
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

const CodeFenceCard: React.FC<{
  lang: string;
  code: string;
  accent: string;
  fontSize: number;
  onCopyCode?: (code: string) => void;
}> = ({ lang, code, accent, fontSize, onCopyCode }) => {
  const [copied, setCopied] = useState(false);
  return (
    <View style={styles.codeFenceBox}>
      <View style={styles.codeFenceHeader}>
        <Text style={[styles.codeFenceLang, { color: accent }]}>
          {(lang || 'code').toUpperCase()}
        </Text>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => {
            triggerHaptic(10);
            copyCodeNative(code, onCopyCode);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
          style={styles.codeFenceCopyBtn}
        >
          <Text style={[styles.codeFenceCopyText, copied && { color: '#4ade80' }]}>
            {copied ? '✓ Скопировано' : '📋 Копировать'}
          </Text>
        </TouchableOpacity>
      </View>
      <Text
        selectable
        style={[
          styles.codeFenceBody,
          { fontSize: Math.max(12, fontSize - 1.5), lineHeight: Math.round(Math.max(12, fontSize - 1.5) * 1.42) },
        ]}
      >
        {code}
      </Text>
    </View>
  );
};

export const FormattedMessageText: React.FC<FormattedMessageTextProps> = React.memo(({
  text,
  color,
  accent,
  fontSize = 15,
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
    } catch (_) {
      return { raw: m[0], host: m[0].replace(/^https?:\/\//i, '').split('/')[0], path: '' };
    }
  }, [text]);

  if (!text) return null;
  const trimmedAll = String(text).trim();
  const isJumboCustomOnly = /^(\s*\[ce:[^:\]]+:[^:\]]+\]\s*){1,4}$/.test(trimmedAll);

  if (isJumboCustomOnly) {
    const tokens = trimmedAll.match(/\[ce:[^:\]]+:[^:\]]+\]/g) || [];
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {tokens.map((tok, i) => {
          const m = tok.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
          const pid = m?.[1] || '';
          const iid = m?.[2] || '';
          const uri = customEmojiMap?.[`${pid}:${iid}`];
          return (
            <TouchableOpacity
              key={`${pid}_${iid}_${i}`}
              activeOpacity={0.75}
              onPress={() => {
                triggerHaptic(8);
                onCustomEmojiPress?.(pid, iid);
              }}
            >
              {uri ? (
                <Image
                  source={{ uri }}
                  style={{ width: 46, height: 46, borderRadius: 10 }}
                  resizeMode="cover"
                />
              ) : (
                <Text style={{ fontSize: 32 }}>🎨</Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  const blocks = splitMarkdownBlocks(String(text));

  const renderLineWithCustomEmojis = (lineStr: string, fSize: number, keyStr: string) => {
    if (!/\[ce:[^:\]]+:[^:\]]+\]/.test(lineStr)) {
      return (
        <InlineFormattedLine
          key={keyStr}
          line={lineStr}
          color={color}
          accent={accent}
          fontSize={fSize}
          highlightQuery={highlightQuery}
          usersMap={usersMap}
          onMentionPress={onMentionPress}
          onHashtagPress={onHashtagPress}
          onCopyCode={onCopyCode}
          onTimecodePress={onTimecodePress}
        />
      );
    }

    const segments = lineStr.split(/(\[ce:[^:\]]+:[^:\]]+\])/g).filter((s) => s.length > 0);
    const ceSize = Math.round(fSize * 1.45);
    return (
      <View key={keyStr} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
        {segments.flatMap((seg, sIdx) => {
          const ceMatch = seg.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
          if (ceMatch) {
            const pid = ceMatch[1];
            const iid = ceMatch[2];
            const uri = customEmojiMap?.[`${pid}:${iid}`];
            return (
              <TouchableOpacity
                key={`ce_${keyStr}_${sIdx}`}
                activeOpacity={0.75}
                onPress={() => {
                  triggerHaptic(8);
                  onCustomEmojiPress?.(pid, iid);
                }}
                style={{ marginHorizontal: 2, marginVertical: 1 }}
              >
                {uri ? (
                  <Image
                    source={{ uri }}
                    style={{ width: ceSize, height: ceSize, borderRadius: 5 }}
                    resizeMode="cover"
                  />
                ) : (
                  <Text style={{ fontSize: fSize }}>🎨</Text>
                )}
              </TouchableOpacity>
            );
          }
          return seg.split(/( )/).filter(Boolean).map((word, wIdx) => (
            <InlineFormattedLine
              key={`w_${keyStr}_${sIdx}_${wIdx}`}
              line={word}
              color={color}
              accent={accent}
              fontSize={fSize}
              highlightQuery={highlightQuery}
              usersMap={usersMap}
              onMentionPress={onMentionPress}
              onHashtagPress={onHashtagPress}
              onCopyCode={onCopyCode}
              onTimecodePress={onTimecodePress}
            />
          ));
        })}
      </View>
    );
  };

  return (
    <View style={{ gap: 4 }}>
      {blocks.map((blk, bIdx) => {
        if (blk.kind === 'code') {
          return (
            <CodeFenceCard
              key={`code_${bIdx}`}
              lang={blk.lang || ''}
              code={blk.lines.join('\n')}
              accent={accent}
              fontSize={fontSize}
              onCopyCode={onCopyCode}
            />
          );
        }
        if (blk.kind === 'quote') {
          return (
            <View key={`q_${bIdx}`} style={[styles.quoteBox, { borderLeftColor: accent }]}>
              {blk.lines.map((ql, qIdx) =>
                renderLineWithCustomEmojis(ql, Math.max(13, fontSize - 1), `ql_${bIdx}_${qIdx}`)
              )}
            </View>
          );
        }
        return (
          <React.Fragment key={`ln_${bIdx}`}>
            {blk.lines.map((l, lIdx) => renderLineWithCustomEmojis(l, fontSize, `l_${bIdx}_${lIdx}`))}
          </React.Fragment>
        );
      })}

      {firstUrl && (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => Linking.openURL(firstUrl.raw).catch(() => {})}
          style={[styles.linkPreviewCard, { borderLeftColor: accent }]}
        >
          <Text style={[styles.linkHost, { color: accent }]} numberOfLines={1}>
            🌐 {firstUrl.host}
          </Text>
          <Text style={styles.linkSub} numberOfLines={1}>
            {firstUrl.path || firstUrl.raw}
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10.5, marginTop: 2 }}>
            Открыть ссылку ↗
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  quoteBox: {
    borderLeftWidth: 3,
    paddingLeft: 9,
    paddingVertical: 3,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 6,
    gap: 2,
  },
  codeFenceBox: {
    marginVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(8, 13, 23, 0.84)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  codeFenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  codeFenceLang: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  codeFenceCopyBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  codeFenceCopyText: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 10.5,
    fontWeight: '700',
  },
  codeFenceBody: {
    fontFamily: 'monospace',
    color: '#a5f3fc',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  spoilerHidden: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    color: 'rgba(255,255,255,0.18)',
    borderRadius: 6,
    overflow: 'hidden',
  },
  spoilerRevealed: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 6,
  },
  codeInline: {
    fontFamily: 'monospace',
    backgroundColor: 'rgba(0,0,0,0.35)',
    color: '#93c5fd',
    borderRadius: 5,
  },
  highlight: {
    backgroundColor: 'rgba(250, 204, 21, 0.45)',
    color: '#fff',
    fontWeight: '800',
  },
  linkPreviewCard: {
    marginTop: 4,
    borderLeftWidth: 3,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.28)',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  linkHost: { fontSize: 12.5, fontWeight: '800' },
  linkSub: { color: '#e2e8f0', fontSize: 12, marginTop: 1 },
});
