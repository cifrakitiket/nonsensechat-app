import React, { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface SmartAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function toAnchorRect(el: HTMLElement | null | undefined): SmartAnchorRect | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
}

export interface SmartContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  anchorRect?: SmartAnchorRect | null;
  placement?: 'message-in' | 'message-out' | 'row' | 'popover-below' | 'popover-above' | 'cursor';
  gap?: number;
  width?: number;
  background: string;
  onClose: () => void;
  reactionBar?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

interface ComputedLayout {
  menuLeft: number;
  menuTop: number;
  pillLeft: number;
  pillTop: number;
  origin: string;
  ready: boolean;
}

const VIEW_EDGE = 12;
const TITLEBAR_SAFE_TOP = 36;
const PILL_GAP = 7;

function clamp(v: number, min: number, max: number) {
  return max < min ? min : Math.max(min, Math.min(max, v));
}

function rectsOverlap(
  aLeft: number,
  aTop: number,
  aW: number,
  aH: number,
  b: SmartAnchorRect
): boolean {
  return !(aLeft + aW <= b.left || aLeft >= b.right || aTop + aH <= b.top || aTop >= b.bottom);
}

export const SmartContextMenu: React.FC<SmartContextMenuProps> = ({
  open,
  x,
  y,
  anchorRect,
  placement = 'cursor',
  gap = 12,
  width = 220,
  background,
  onClose,
  reactionBar,
  footer,
  children,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const openedAtRef = useRef<number>(0);

  const [layout, setLayout] = useState<ComputedLayout>({
    menuLeft: x,
    menuTop: y,
    pillLeft: x,
    pillTop: y,
    origin: 'top left',
    ready: false,
  });

  useEffect(() => {
    if (!open) return;
    openedAtRef.current = performance.now();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  useLayoutEffect(() => {
    if (!open || !cardRef.current) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardBox = cardRef.current.getBoundingClientRect();
    const mw = Math.max(150, cardBox.width || width);
    const mh = Math.max(40, Math.min(cardBox.height || 260, vh - TITLEBAR_SAFE_TOP - VIEW_EDGE));

    const pillBox = reactionBar && pillRef.current ? pillRef.current.getBoundingClientRect() : null;
    const pw = pillBox ? pillBox.width : 0;
    const ph = pillBox ? pillBox.height : 0;
    const hasPill = !!pillBox && pw > 0 && ph > 0;

    let menuLeft = clamp(x, VIEW_EDGE, vw - VIEW_EDGE - mw);
    let menuTop = clamp(y, TITLEBAR_SAFE_TOP, vh - VIEW_EDGE - mh);
    let pillLeft = clamp(menuLeft, VIEW_EDGE, vw - VIEW_EDGE - pw);
    let pillTop = clamp(menuTop - ph - PILL_GAP, TITLEBAR_SAFE_TOP, vh - VIEW_EDGE - ph);
    let origin = 'top left';

    if ((placement === 'message-in' || placement === 'message-out') && anchorRect) {
      const isOut = placement === 'message-out';
      // Clip message bubble height to visible viewport so super-tall messages anchor around click position
      const visTop = clamp(anchorRect.top, TITLEBAR_SAFE_TOP, vh - VIEW_EDGE - 40);
      const visBottom = clamp(anchorRect.bottom, visTop + 24, vh - VIEW_EDGE);
      const visRect: SmartAnchorRect = {
        left: anchorRect.left,
        right: anchorRect.right,
        top: visTop,
        bottom: visBottom,
        width: anchorRect.width,
        height: visBottom - visTop,
      };

      const sideOrder: Array<'left' | 'right'> = isOut ? ['left', 'right'] : ['right', 'left'];
      let placed = false;

      // 1. Try placing strictly to the side of the message bubble (leaves entire bubble 100% visible!)
      for (const side of sideOrder) {
        const candLeft =
          side === 'left' ? anchorRect.left - gap - mw : anchorRect.right + gap;
        const fitsHoriz =
          side === 'left' ? candLeft >= VIEW_EDGE : candLeft + mw <= vw - VIEW_EDGE;
        if (!fitsHoriz) continue;

        const minMenuTopWithPillAbove = hasPill ? TITLEBAR_SAFE_TOP + ph + PILL_GAP : TITLEBAR_SAFE_TOP;
        const maxMenuTop = vh - VIEW_EDGE - mh;

        // Keep menu vertically near the bubble (or around click Y if bubble is very tall), never drifting far away
        const idealTop =
          visRect.height > mh * 1.15
            ? clamp(y - mh * 0.32, visRect.top, Math.max(visRect.top, visRect.bottom - mh))
            : visRect.top - 4;

        let candTop = clamp(idealTop, minMenuTopWithPillAbove, maxMenuTop);
        let candPillTop = candTop - PILL_GAP - ph;
        let candPillLeft =
          side === 'left'
            ? clamp(anchorRect.left - gap - pw, VIEW_EDGE, vw - VIEW_EDGE - pw)
            : clamp(candLeft, VIEW_EDGE, vw - VIEW_EDGE - pw);

        // If pill would cross over onto the bubble horizontally, check if pill fits cleanly just above/below card
        const pillHitsBubble =
          hasPill && rectsOverlap(candPillLeft, candPillTop, pw, ph, visRect);

        if (pillHitsBubble) {
          // Shift pill horizontally away from bubble if space exists
          if (side === 'left' && anchorRect.left - gap - pw >= VIEW_EDGE) {
            candPillLeft = anchorRect.left - gap - pw;
          } else if (side === 'right' && anchorRect.right + gap + pw <= vw - VIEW_EDGE) {
            candPillLeft = anchorRect.right + gap;
          } else {
            // Pill would overlap side edge of wide bubble; try placing pill outside vertical bubble bounds
            if (visRect.top - gap - ph >= TITLEBAR_SAFE_TOP) {
              candPillTop = visRect.top - gap - ph;
            } else if (visRect.bottom + gap + ph <= vh - VIEW_EDGE) {
              candPillTop = visRect.bottom + gap;
            }
          }
        }

        if (hasPill && candPillTop < TITLEBAR_SAFE_TOP) {
          candTop = clamp(idealTop, TITLEBAR_SAFE_TOP, Math.max(TITLEBAR_SAFE_TOP, vh - VIEW_EDGE - mh - ph - PILL_GAP));
          candPillTop = Math.min(vh - VIEW_EDGE - ph, candTop + mh + PILL_GAP);
        }

        menuLeft = candLeft;
        menuTop = candTop;
        pillLeft = candPillLeft;
        pillTop = candPillTop;
        origin = side === 'left' ? 'top right' : 'top left';
        placed = true;
        break;
      }

      // 2. Bubble too wide for side placement -> try strictly BELOW or ABOVE the bubble with breathing gap
      if (!placed) {
        const extraPillH = hasPill ? ph + PILL_GAP : 0;
        const alignLeft = isOut
          ? clamp(anchorRect.right - mw, VIEW_EDGE, vw - VIEW_EDGE - mw)
          : clamp(anchorRect.left, VIEW_EDGE, vw - VIEW_EDGE - mw);
        const alignPillLeft = isOut
          ? clamp(anchorRect.right - pw, VIEW_EDGE, vw - VIEW_EDGE - pw)
          : clamp(anchorRect.left, VIEW_EDGE, vw - VIEW_EDGE - pw);

        // Below bubble
        if (visRect.bottom + gap + extraPillH + mh <= vh - VIEW_EDGE) {
          if (hasPill) {
            pillTop = visRect.bottom + gap;
            menuTop = pillTop + ph + PILL_GAP;
          } else {
            menuTop = visRect.bottom + gap;
          }
          menuLeft = alignLeft;
          pillLeft = alignPillLeft;
          origin = 'top center';
          placed = true;
        }
        // Above bubble
        else if (visRect.top - gap - extraPillH - mh >= TITLEBAR_SAFE_TOP) {
          menuTop = visRect.top - gap - mh;
          pillTop = hasPill ? menuTop - PILL_GAP - ph : menuTop;
          menuLeft = alignLeft;
          pillLeft = alignPillLeft;
          origin = 'bottom center';
          placed = true;
        }
      }

      // 3. Fallback when giant bubble covers both full height and width -> offset slightly from pointer (<= 22px)
      if (!placed) {
        const pointerOffset = 18;
        const spaceRight = vw - x;
        const preferRight = spaceRight >= mw + pointerOffset + VIEW_EDGE;
        menuLeft = preferRight
          ? clamp(x + pointerOffset, VIEW_EDGE, vw - VIEW_EDGE - mw)
          : clamp(x - mw - pointerOffset, VIEW_EDGE, vw - VIEW_EDGE - mw);
        const minTop = hasPill ? TITLEBAR_SAFE_TOP + ph + PILL_GAP : TITLEBAR_SAFE_TOP;
        menuTop = clamp(y - mh * 0.28, minTop, vh - VIEW_EDGE - mh);
        pillTop = Math.max(TITLEBAR_SAFE_TOP, menuTop - PILL_GAP - ph);
        pillLeft = preferRight
          ? clamp(menuLeft, VIEW_EDGE, vw - VIEW_EDGE - pw)
          : clamp(menuLeft + mw - pw, VIEW_EDGE, vw - VIEW_EDGE - pw);
        origin = preferRight ? 'top left' : 'top right';
      }
    } else if (placement === 'popover-above' && anchorRect) {
      menuLeft = clamp(anchorRect.left, VIEW_EDGE, vw - VIEW_EDGE - mw);
      if (anchorRect.right - mw >= VIEW_EDGE && x > vw * 0.55) {
        menuLeft = clamp(anchorRect.right - mw, VIEW_EDGE, vw - VIEW_EDGE - mw);
      }
      menuTop = clamp(anchorRect.top - mh - gap, TITLEBAR_SAFE_TOP, vh - VIEW_EDGE - mh);
      pillLeft = clamp(menuLeft + mw - pw, VIEW_EDGE, vw - VIEW_EDGE - pw);
      pillTop = Math.max(TITLEBAR_SAFE_TOP, menuTop - ph - PILL_GAP);
      origin = 'bottom right';
    } else if (placement === 'popover-below' && anchorRect) {
      menuLeft = clamp(anchorRect.right - mw, VIEW_EDGE, vw - VIEW_EDGE - mw);
      menuTop = clamp(anchorRect.bottom + gap, TITLEBAR_SAFE_TOP, vh - VIEW_EDGE - mh);
      pillLeft = clamp(menuLeft, VIEW_EDGE, vw - VIEW_EDGE - pw);
      pillTop = Math.max(TITLEBAR_SAFE_TOP, menuTop - ph - PILL_GAP);
      origin = 'top right';
    } else if (placement === 'row') {
      const offsetX = 12;
      menuLeft =
        x + offsetX + mw <= vw - VIEW_EDGE
          ? x + offsetX
          : clamp(x - mw - 8, VIEW_EDGE, vw - VIEW_EDGE - mw);
      const fitsBelow = y + 8 + mh <= vh - VIEW_EDGE;
      menuTop = fitsBelow
        ? clamp(y + 8, TITLEBAR_SAFE_TOP, vh - VIEW_EDGE - mh)
        : clamp(y - mh - 8, TITLEBAR_SAFE_TOP, vh - VIEW_EDGE - mh);
      origin = fitsBelow ? 'top left' : 'bottom left';
    } else {
      const minTop = hasPill ? TITLEBAR_SAFE_TOP + ph + PILL_GAP : TITLEBAR_SAFE_TOP;
      menuLeft = clamp(x + 8, VIEW_EDGE, vw - VIEW_EDGE - mw);
      menuTop = clamp(y + 6, minTop, vh - VIEW_EDGE - mh);
      pillLeft = clamp(menuLeft - 12, VIEW_EDGE, vw - VIEW_EDGE - pw);
      pillTop = Math.max(TITLEBAR_SAFE_TOP, menuTop - ph - PILL_GAP);
    }

    setLayout({ menuLeft, menuTop, pillLeft, pillTop, origin, ready: true });
  }, [open, x, y, anchorRect, placement, gap, width, reactionBar]);

  if (!open) return null;

  return createPortal(
    <div
      className="tg-ctx-backdrop"
      onClick={() => {
        if (performance.now() - openedAtRef.current < 210) return;
        onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {reactionBar && (
        <div
          ref={pillRef}
          className="tg-react-pill"
          onClick={(e) => e.stopPropagation()}
          style={{
            left: layout.pillLeft,
            top: layout.pillTop,
            background,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            opacity: layout.ready ? 1 : 0,
            transformOrigin: 'bottom center',
          }}
        >
          {reactionBar}
        </div>
      )}

      <div
        ref={cardRef}
        className="tg-ctx-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          left: layout.menuLeft,
          top: layout.menuTop,
          width,
          maxHeight: `calc(100vh - ${TITLEBAR_SAFE_TOP + VIEW_EDGE}px)`,
          overflowY: 'auto',
          background,
          opacity: layout.ready ? 1 : 0,
          transformOrigin: layout.origin,
        }}
      >
        {children}
        {footer && (
          <div
            style={{
              marginTop: 4,
              paddingTop: 4,
              borderTop: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

let activeLongPressTimer: ReturnType<typeof setTimeout> | null = null;
let activeStartX = 0;
let activeStartY = 0;

function clearActiveLongPress() {
  if (activeLongPressTimer) {
    clearTimeout(activeLongPressTimer);
    activeLongPressTimer = null;
  }
}

export function createLongPressHandlers(
  onTrigger: (clientX: number, clientY: number, el: HTMLElement) => void,
  delayMs = 420
) {
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, textarea, [data-no-longpress], .tg-text-spoiler')) {
        return;
      }
      clearActiveLongPress();
      const host = e.currentTarget;
      const cx = e.clientX;
      const cy = e.clientY;
      activeStartX = cx;
      activeStartY = cy;
      activeLongPressTimer = setTimeout(() => {
        activeLongPressTimer = null;
        onTrigger(cx, cy, host);
      }, delayMs);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!activeLongPressTimer) return;
      if (Math.hypot(e.clientX - activeStartX, e.clientY - activeStartY) > 6) {
        clearActiveLongPress();
      }
    },
    onPointerUp: clearActiveLongPress,
    onPointerCancel: clearActiveLongPress,
    onDragStart: clearActiveLongPress,
  };
}
