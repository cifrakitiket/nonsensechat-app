import React, { useMemo, useState } from 'react';
import {
  Bold,
  Check,
  Code,
  Eraser,
  EyeOff,
  Italic,
  Link2,
  Quote,
  Strikethrough,
  Underline,
  X,
} from 'lucide-react';
import { LiquidTheme } from '@/theme/liquidGlass';
import {
  detectActiveFormats,
  FormatAction,
  hasMarkdownFormatting,
} from '@/utils/markdownFormat';
import { FormattedMessageText } from './FormattedMessageText';

interface FormatButtonDef {
  action: FormatAction;
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
}

const FORMAT_ITEMS: FormatButtonDef[] = [
  { action: 'bold', label: 'Жирный', shortcut: 'Ctrl+B', icon: <Bold size={14} /> },
  { action: 'italic', label: 'Курсив', shortcut: 'Ctrl+I', icon: <Italic size={14} /> },
  { action: 'underline', label: 'Подчёркнутый', shortcut: 'Ctrl+U', icon: <Underline size={14} /> },
  { action: 'strike', label: 'Зачёркнутый', shortcut: 'Ctrl+Shift+X', icon: <Strikethrough size={14} /> },
  { action: 'spoiler', label: 'Спойлер (скрытый)', shortcut: 'Ctrl+Shift+P', icon: <EyeOff size={14} /> },
  { action: 'code', label: 'Моноширинный / Код', shortcut: 'Ctrl+Shift+M', icon: <Code size={14} /> },
  { action: 'quote', label: 'Цитата', shortcut: 'Ctrl+Shift+.', icon: <Quote size={14} /> },
  { action: 'link', label: 'Ссылка', shortcut: 'Ctrl+K', icon: <Link2 size={14} /> },
  { action: 'clear', label: 'Очистить формат', shortcut: 'Ctrl+Shift+N', icon: <Eraser size={14} /> },
];

export interface FloatingSelectionFormatPopupProps {
  visible: boolean;
  text: string;
  selStart: number;
  selEnd: number;
  anchorX: number;
  linkMode: boolean;
  onSetLinkMode: (open: boolean) => void;
  onApplyFormat: (action: FormatAction, linkUrl?: string) => void;
  onClose: () => void;
  appTheme: LiquidTheme;
}

export const FloatingSelectionFormatPopup: React.FC<FloatingSelectionFormatPopupProps> = ({
  visible,
  text,
  selStart,
  selEnd,
  anchorX,
  linkMode,
  onSetLinkMode,
  onApplyFormat,
  onClose,
  appTheme,
}) => {
  const [urlVal, setUrlVal] = useState('https://');
  const active = useMemo(() => detectActiveFormats(text, selStart, selEnd), [text, selStart, selEnd]);

  if (!visible) return null;

  return (
    <div
      onMouseDown={(e) => {
        if ((e.target as HTMLElement)?.tagName !== 'INPUT') e.preventDefault();
      }}
      style={{
        position: 'absolute',
        bottom: 'calc(100% + 8px)',
        left: `${Math.max(12, anchorX)}px`,
        transform: 'translateX(-50%)',
        maxWidth: 'calc(100% - 24px)',
        background: appTheme.glassStrong,
        border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 11,
        padding: '4px 6px',
        backdropFilter: 'blur(20px)',
        boxShadow: '0 8px 26px rgba(0,0,0,0.48)',
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        zIndex: 480,
        animation: 'popScale 0.1s ease-out',
      }}
    >
      {linkMode ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '1px 2px' }}>
          <Link2 size={13} color={appTheme.accent} />
          <input
            type="text"
            autoFocus
            value={urlVal}
            onChange={(e) => setUrlVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onApplyFormat('link', urlVal);
                setUrlVal('https://');
                onSetLinkMode(false);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onSetLinkMode(false);
              }
            }}
            placeholder="https://example.com"
            style={{
              width: 190,
              padding: '3px 7px',
              borderRadius: 6,
              border: `1px solid ${appTheme.border}`,
              background: appTheme.glassInput,
              color: appTheme.text,
              fontSize: 12,
            }}
          />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onApplyFormat('link', urlVal);
              setUrlVal('https://');
              onSetLinkMode(false);
            }}
            title="Вставить ссылку"
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              border: 'none',
              background: appTheme.accent,
              color: '#0e1621',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Check size={13} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSetLinkMode(false)}
            title="Отмена"
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: appTheme.textSub,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={13} />
          </button>
        </div>
      ) : (
        <>
          {FORMAT_ITEMS.map((item, idx) => {
            const isAct = active.has(item.action);
            return (
              <React.Fragment key={item.action}>
                {(item.action === 'spoiler' || item.action === 'clear') && (
                  <div
                    key={`sep_${idx}`}
                    style={{ width: 1, height: 16, background: 'rgba(255,255,255,0.1)', margin: '0 2px' }}
                  />
                )}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (item.action === 'link') {
                      setUrlVal('https://');
                      onSetLinkMode(true);
                    } else {
                      onApplyFormat(item.action);
                    }
                  }}
                  title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
                  style={{
                    width: 28,
                    height: 27,
                    borderRadius: 7,
                    border: 'none',
                    background: isAct ? appTheme.accentSoft : 'transparent',
                    color: isAct ? appTheme.accent : appTheme.text,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'background-color 0.1s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!isAct) (e.currentTarget.style.background = 'rgba(255,255,255,0.09)');
                  }}
                  onMouseLeave={(e) => {
                    if (!isAct) (e.currentTarget.style.background = 'transparent');
                  }}
                >
                  {item.icon}
                </button>
              </React.Fragment>
            );
          })}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
            title="Скрыть панель"
            style={{
              width: 22,
              height: 27,
              borderRadius: 7,
              border: 'none',
              background: 'transparent',
              color: appTheme.textSub,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={12} />
          </button>
        </>
      )}
    </div>
  );
};

export interface DockedFormatBarProps {
  text: string;
  selStart: number;
  selEnd: number;
  onApplyFormat: (action: FormatAction, linkUrl?: string) => void;
  onClose: () => void;
  appTheme: LiquidTheme;
}

export const DockedFormatBar: React.FC<DockedFormatBarProps> = ({
  text,
  selStart,
  selEnd,
  onApplyFormat,
  onClose,
  appTheme,
}) => {
  const [linkOpen, setLinkOpen] = useState(false);
  const [urlVal, setUrlVal] = useState('https://');
  const active = useMemo(() => detectActiveFormats(text, selStart, selEnd), [text, selStart, selEnd]);
  const showPreview = useMemo(() => hasMarkdownFormatting(text), [text]);

  return (
    <div
      style={{
        background: appTheme.glass,
        borderTop: `1px solid ${appTheme.border}`,
        padding: '6px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
          {FORMAT_ITEMS.map((item) => {
            const isAct = active.has(item.action);
            const isSpoiler = item.action === 'spoiler';
            return (
              <button
                key={item.action}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (item.action === 'link') {
                    setLinkOpen((v) => !v);
                    setUrlVal('https://');
                  } else {
                    onApplyFormat(item.action);
                  }
                }}
                title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
                style={{
                  height: 26,
                  padding: isSpoiler ? '0 9px' : '0 7px',
                  borderRadius: 7,
                  border: isAct ? `1px solid ${appTheme.accent}66` : '1px solid transparent',
                  background: isAct ? appTheme.accentSoft : 'rgba(255,255,255,0.06)',
                  color: isAct ? appTheme.accent : appTheme.text,
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                {item.icon}
                {isSpoiler && <span>Спойлер</span>}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Свернуть панель форматирования"
          style={{
            border: 'none',
            background: 'transparent',
            color: appTheme.textSub,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            padding: 3,
          }}
        >
          <X size={14} />
        </button>
      </div>

      {linkOpen && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Link2 size={13} color={appTheme.accent} />
          <input
            type="text"
            autoFocus
            value={urlVal}
            onChange={(e) => setUrlVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onApplyFormat('link', urlVal);
                setLinkOpen(false);
              } else if (e.key === 'Escape') {
                setLinkOpen(false);
              }
            }}
            placeholder="Вставьте URL (https://...)"
            style={{
              flex: 1,
              maxWidth: 320,
              padding: '4px 8px',
              borderRadius: 7,
              border: `1px solid ${appTheme.border}`,
              background: appTheme.glassInput,
              color: appTheme.text,
              fontSize: 12,
            }}
          />
          <button
            type="button"
            onClick={() => {
              onApplyFormat('link', urlVal);
              setLinkOpen(false);
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 7,
              border: 'none',
              background: appTheme.accent,
              color: '#0e1621',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Вставить
          </button>
        </div>
      )}

      {showPreview && (
        <div
          style={{
            padding: '5px 9px',
            borderRadius: 8,
            background: 'rgba(255,255,255,0.04)',
            borderLeft: `2px solid ${appTheme.accent}`,
            maxHeight: 68,
            overflowY: 'auto',
          }}
        >
          <FormattedMessageText
            text={text}
            color={appTheme.text}
            accent={appTheme.accent}
            fontSize={12.5}
          />
        </div>
      )}
    </div>
  );
};
