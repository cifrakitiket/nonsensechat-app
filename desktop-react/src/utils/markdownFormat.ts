export type FormatAction =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'spoiler'
  | 'code'
  | 'quote'
  | 'link'
  | 'clear';

export interface FormatResult {
  nextText: string;
  nextStart: number;
  nextEnd: number;
}

const DELIMITERS: Record<'bold' | 'italic' | 'underline' | 'strike' | 'spoiler' | 'code', { open: string; close: string }> = {
  bold: { open: '**', close: '**' },
  italic: { open: '*', close: '*' },
  underline: { open: '__', close: '__' },
  strike: { open: '~~', close: '~~' },
  spoiler: { open: '||', close: '||' },
  code: { open: '`', close: '`' },
};

export function normalizeUrlInput(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(https?:\/\/|tg:\/\/|mailto:)/i.test(s)) return s;
  return `https://${s}`;
}

function isWrappedSingleAsterisk(text: string, openIdx: number, closeIdx: number): boolean {
  const before = openIdx > 0 ? text[openIdx - 1] : '';
  const afterOpen = text[openIdx + 1] || '';
  const beforeClose = text[closeIdx - 1] || '';
  const after = text[closeIdx + 1] || '';
  if (before === '*' || afterOpen === '*') return false;
  if (beforeClose === '*' || after === '*') return false;
  return true;
}

function hasSurroundingMarker(text: string, start: number, end: number, open: string, close: string): boolean {
  if (start < open.length || end + close.length > text.length) return false;
  const left = text.slice(start - open.length, start);
  const right = text.slice(end, end + close.length);
  if (left !== open || right !== close) return false;
  if (open === '*') {
    return isWrappedSingleAsterisk(text, start - 1, end);
  }
  return true;
}

function isSelfWrapped(slice: string, open: string, close: string): boolean {
  if (slice.length <= open.length + close.length) return false;
  if (!slice.startsWith(open) || !slice.endsWith(close)) return false;
  if (open === '*') {
    return slice[1] !== '*' && slice[slice.length - 2] !== '*';
  }
  return true;
}

export function stripFormattingMarkers(raw: string): string {
  let res = String(raw || '');
  res = res.replace(/```(?:\w+)?\n?([\s\S]*?)```/g, '$1');
  res = res.replace(/^>\s?/gm, '');
  res = res.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, '$1');
  res = res.replace(/(\*\*|__|~~|\|\||`)([\s\S]*?)\1/g, '$2');
  res = res.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1');
  return res;
}

export function applyMarkdownFormat(
  text: string,
  rawStart: number,
  rawEnd: number,
  action: FormatAction,
  linkUrl?: string
): FormatResult {
  const start = Math.max(0, Math.min(text.length, Math.min(rawStart, rawEnd)));
  const end = Math.max(start, Math.min(text.length, Math.max(rawStart, rawEnd)));
  const sel = text.slice(start, end);

  if (action === 'clear') {
    if (start === end) {
      const cleanedAll = stripFormattingMarkers(text);
      if (cleanedAll !== text && !sel) {
        // Check if cursor is inside a formatted token on the current line
        const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        const lineEndRaw = text.indexOf('\n', start);
        const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw;
        const line = text.slice(lineStart, lineEnd);
        const cleanedLine = stripFormattingMarkers(line);
        const delta = line.length - cleanedLine.length;
        return {
          nextText: text.slice(0, lineStart) + cleanedLine + text.slice(lineEnd),
          nextStart: Math.max(lineStart, start - Math.min(start - lineStart, delta)),
          nextEnd: Math.max(lineStart, start - Math.min(start - lineStart, delta)),
        };
      }
      return { nextText: text, nextStart: start, nextEnd: end };
    }
    const cleaned = stripFormattingMarkers(sel);
    return {
      nextText: text.slice(0, start) + cleaned + text.slice(end),
      nextStart: start,
      nextEnd: start + cleaned.length,
    };
  }

  if (action === 'quote') {
    const blockStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const effectiveEnd = end > start && text[end - 1] === '\n' ? end - 1 : end;
    const rawLineEnd = text.indexOf('\n', effectiveEnd);
    const blockEnd = rawLineEnd === -1 ? text.length : rawLineEnd;
    const block = text.slice(blockStart, blockEnd);
    const lines = block.split('\n');
    const nonEmpty = lines.filter((l) => l.trim().length > 0);
    const allQuoted = nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*>\s?/.test(l));
    const transformed = lines
      .map((l) => {
        if (!l.trim() && lines.length > 1) return l;
        return allQuoted ? l.replace(/^\s*>\s?/, '') : `> ${l}`;
      })
      .join('\n');
    const nextText = text.slice(0, blockStart) + transformed + text.slice(blockEnd);
    return {
      nextText,
      nextStart: start === end ? blockStart + transformed.length : blockStart,
      nextEnd: blockStart + transformed.length,
    };
  }

  if (action === 'link') {
    const cleanUrl = normalizeUrlInput(linkUrl || '');
    if (!cleanUrl) return { nextText: text, nextStart: start, nextEnd: end };
    if (start === end) {
      const label = 'ссылка';
      const ins = `[${label}](${cleanUrl})`;
      return {
        nextText: text.slice(0, start) + ins + text.slice(end),
        nextStart: start + 1,
        nextEnd: start + 1 + label.length,
      };
    }
    const leadMatch = sel.match(/^\s*/);
    const trailMatch = sel.match(/\s*$/);
    const lead = leadMatch ? leadMatch[0] : '';
    const trail = trailMatch ? trailMatch[0] : '';
    const inner = sel.slice(lead.length, sel.length - trail.length);
    if (!inner) return { nextText: text, nextStart: start, nextEnd: end };
    const wrapped = `${lead}[${inner}](${cleanUrl})${trail}`;
    return {
      nextText: text.slice(0, start) + wrapped + text.slice(end),
      nextStart: start + lead.length + 1,
      nextEnd: start + lead.length + 1 + inner.length,
    };
  }

  if (action === 'code' && sel.includes('\n')) {
    if (hasSurroundingMarker(text, start, end, '```\n', '\n```')) {
      const nextText = text.slice(0, start - 4) + sel + text.slice(end + 4);
      return { nextText, nextStart: start - 4, nextEnd: end - 4 };
    }
    if (sel.startsWith('```') && sel.endsWith('```') && sel.length > 6) {
      const inner = sel.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '');
      return {
        nextText: text.slice(0, start) + inner + text.slice(end),
        nextStart: start,
        nextEnd: start + inner.length,
      };
    }
    const wrapped = `\`\`\`\n${sel}\n\`\`\``;
    return {
      nextText: text.slice(0, start) + wrapped + text.slice(end),
      nextStart: start + 4,
      nextEnd: start + 4 + sel.length,
    };
  }

  const { open, close } = DELIMITERS[action];

  if (start === end) {
    if (hasSurroundingMarker(text, start, end, open, close)) {
      const nextText = text.slice(0, start - open.length) + text.slice(end + close.length);
      const pos = start - open.length;
      return { nextText, nextStart: pos, nextEnd: pos };
    }
    const nextText = text.slice(0, start) + open + close + text.slice(end);
    const caret = start + open.length;
    return { nextText, nextStart: caret, nextEnd: caret };
  }

  // Unwrap if directly surrounded by the same delimiter outside selection
  if (hasSurroundingMarker(text, start, end, open, close)) {
    const nextText = text.slice(0, start - open.length) + sel + text.slice(end + close.length);
    return {
      nextText,
      nextStart: start - open.length,
      nextEnd: end - open.length,
    };
  }

  // Unwrap if selection itself begins and ends with delimiter
  const leadMatch = sel.match(/^\s*/);
  const trailMatch = sel.match(/\s*$/);
  const lead = leadMatch ? leadMatch[0] : '';
  const trail = trailMatch ? trailMatch[0] : '';
  const inner = sel.slice(lead.length, sel.length - trail.length);
  if (!inner) return { nextText: text, nextStart: start, nextEnd: end };

  if (isSelfWrapped(inner, open, close)) {
    const unwrapped = inner.slice(open.length, inner.length - close.length);
    const replacement = `${lead}${unwrapped}${trail}`;
    return {
      nextText: text.slice(0, start) + replacement + text.slice(end),
      nextStart: start + lead.length,
      nextEnd: start + lead.length + unwrapped.length,
    };
  }

  // Single-line vs multi-line selection wrapping
  if (inner.includes('\n')) {
    const lines = inner.split('\n');
    const wrappedLines = lines.map((l) => (l.trim() ? `${open}${l}${close}` : l)).join('\n');
    const replacement = `${lead}${wrappedLines}${trail}`;
    return {
      nextText: text.slice(0, start) + replacement + text.slice(end),
      nextStart: start + lead.length,
      nextEnd: start + lead.length + wrappedLines.length,
    };
  }

  const replacement = `${lead}${open}${inner}${close}${trail}`;
  return {
    nextText: text.slice(0, start) + replacement + text.slice(end),
    nextStart: start + lead.length + open.length,
    nextEnd: start + lead.length + open.length + inner.length,
  };
}

export function detectActiveFormats(text: string, start: number, end: number): Set<FormatAction> {
  const active = new Set<FormatAction>();
  if (!text) return active;

  const s = Math.max(0, Math.min(text.length, Math.min(start, end)));
  const e = Math.max(s, Math.min(text.length, Math.max(start, end)));
  const lineStart = text.lastIndexOf('\n', Math.max(0, s - 1)) + 1;
  const lineEndRaw = text.indexOf('\n', e);
  const lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw;
  const line = text.slice(lineStart, lineEnd);
  const relS = s - lineStart;
  const relE = e - lineStart;

  if (/^\s*>\s?/.test(line)) active.add('quote');

  const checkPair = (key: FormatAction, re: RegExp) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
      const mStart = m.index;
      const mEnd = m.index + m[0].length;
      if (relS >= mStart && relE <= mEnd && (s !== e || (relS > mStart && relS < mEnd))) {
        active.add(key);
        return;
      }
    }
  };

  checkPair('spoiler', /\|\|[^|\n]+?\|\|/g);
  checkPair('bold', /\*\*[^*\n]+?\*\*/g);
  checkPair('underline', /__[^_\n]+?__/g);
  checkPair('strike', /~~[^~\n]+?~~/g);
  checkPair('code', /`[^`\n]+?`/g);
  checkPair('italic', /(?<!\*)\*[^*\n]+?\*(?!\*)/g);
  checkPair('link', /\[[^\]]+\]\(https?:\/\/[^\s)]+\)/gi);

  return active;
}

export function hasMarkdownFormatting(text: string): boolean {
  if (!text) return false;
  return /(\|\|[^|\n]+\|\||\*\*[^*\n]+\*\*|~~[^~\n]+~~|__[^_\n]+__|(?<!\*)\*[^*\n]+\*(?!\*)|`[^`\n]+`|```[\s\S]+```|^>\s?.+|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/m.test(
    text
  );
}
