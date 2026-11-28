import React, { useEffect, useRef, useState } from 'react';
import {
  Crop,
  Droplets,
  EyeOff,
  Flame,
  Highlighter,
  MoveUpRight,
  Pen,
  Redo2,
  RotateCw,
  Send,
  Undo2,
  X,
  ZoomIn,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';

export interface PhotoSendMeta {
  dataUrl: string;
  thumbDataUrl?: string;
  width?: number;
  height?: number;
  caption: string;
  spoiler: boolean;
  captionAbove: boolean;
  selfDestructSec: number;
}

interface PhotoEditorModalProps {
  visible: boolean;
  initialDataUrl: string;
  initialCaption?: string;
  onClose: () => void;
  onSend: (res: PhotoSendMeta) => void;
}

type EditorTool = 'pen' | 'arrow' | 'marker' | 'blur' | 'crop';
type CropAspect = 'free' | '1:1' | '16:9' | '4:3';

interface StrokePt {
  x: number;
  y: number;
}

interface EditorStroke {
  tool: 'pen' | 'arrow' | 'marker' | 'blur';
  color: string;
  size: number;
  pts: StrokePt[];
}

interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Adapted from Telegram Desktop editor/scene/scene_item_canvas.cpp (kSmoothingStrength = 0.5)
function smoothPoints(pts: StrokePt[]): StrokePt[] {
  if (pts.length < 4) return pts;
  const out: StrokePt[] = [pts[0], pts[1]];
  for (let i = 2; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    out.push({
      x: curr.x * 0.5 + (prev.x + next.x) * 0.25,
      y: curr.y * 0.5 + (prev.y + next.y) * 0.25,
    });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function buildQuadraticPath(ctx: CanvasRenderingContext2D, pts: StrokePt[], w: number, h: number) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x * w, pts[0].y * h);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0x = pts[i].x * w;
    const p0y = pts[i].y * h;
    const p1x = pts[i + 1].x * w;
    const p1y = pts[i + 1].y * h;
    const cx = (p0x + p1x) * 0.5;
    const cy = (p0y + p1y) * 0.5;
    if (i === 0) ctx.lineTo(cx, cy);
    else ctx.quadraticCurveTo(p0x, p0y, cx, cy);
  }
  ctx.lineTo(pts[pts.length - 1].x * w, pts[pts.length - 1].y * h);
}

export const PhotoEditorModal: React.FC<PhotoEditorModalProps> = ({
  visible,
  initialDataUrl,
  initialCaption = '',
  onClose,
  onSend,
}) => {
  const { appTheme } = useApp();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const blurLayerRef = useRef<HTMLCanvasElement | null>(null);
  const markerLayerRef = useRef<HTMLCanvasElement | null>(null);

  const [tool, setTool] = useState<EditorTool>('pen');
  const [drawActive, setDrawActive] = useState(false);
  const [rotateDeg, setRotateDeg] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [caption, setCaption] = useState(initialCaption);
  const [spoiler, setSpoiler] = useState(false);
  const [captionAbove, setCaptionAbove] = useState(false);
  const [selfDestructSec, setSelfDestructSec] = useState(0);

  const [brushColor, setBrushColor] = useState('#ef4444');
  const [brushSize, setBrushSize] = useState(6);
  const [strokes, setStrokes] = useState<EditorStroke[]>([]);
  const [redoStrokes, setRedoStrokes] = useState<EditorStroke[]>([]);

  const [cropRect, setCropRect] = useState<NormRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [draftCrop, setDraftCrop] = useState<NormRect>({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
  const [cropAspect, setCropAspect] = useState<CropAspect>('free');

  const [zoom, setZoom] = useState(1);
  const zoomTargetRef = useRef(1);
  const zoomAnimRef = useRef<number | null>(null);

  const drawingRef = useRef(false);
  const cropDragRef = useRef<{ mode: 'move' | 'tl' | 'tr' | 'bl' | 'br'; startX: number; startY: number; init: NormRect } | null>(null);

  useEffect(() => {
    if (!visible || !initialDataUrl) return;
    setRotateDeg(0);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setCaption(initialCaption);
    setSpoiler(false);
    setSelfDestructSec(0);
    setStrokes([]);
    setRedoStrokes([]);
    setCropRect({ x: 0, y: 0, w: 1, h: 1 });
    setDraftCrop({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
    setDrawActive(false);
    setTool('pen');
    setZoom(1);
    zoomTargetRef.current = 1;

    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      renderAll(img, 0, 100, 100, 100, [], { x: 0, y: 0, w: 1, h: 1 });
    };
    img.src = initialDataUrl;
  }, [visible, initialDataUrl]);

  const drawBaseTransformed = (
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    deg: number,
    br: number,
    co: number,
    sa: number,
    outW: number,
    outH: number,
    activeCrop: NormRect,
    extraBlur = false
  ) => {
    const tmp = document.createElement('canvas');
    const rotated = deg % 180 !== 0;
    const rawW = img.width || 800;
    const rawH = img.height || 600;
    const rotW = rotated ? rawH : rawW;
    const rotH = rotated ? rawW : rawH;
    tmp.width = rotW;
    tmp.height = rotH;
    const tctx = tmp.getContext('2d')!;
    tctx.filter = `brightness(${br}%) contrast(${co}%) saturate(${sa}%)${extraBlur ? ' blur(16px)' : ''}`;
    tctx.translate(rotW / 2, rotH / 2);
    tctx.rotate((deg * Math.PI) / 180);
    tctx.drawImage(img, -rawW / 2, -rawH / 2, rawW, rawH);

    const sx = activeCrop.x * rotW;
    const sy = activeCrop.y * rotH;
    const sw = Math.max(20, activeCrop.w * rotW);
    const sh = Math.max(20, activeCrop.h * rotH);
    ctx.drawImage(tmp, sx, sy, sw, sh, 0, 0, outW, outH);
  };

  const renderAll = (
    img: HTMLImageElement,
    deg: number,
    br: number,
    co: number,
    sa: number,
    curStrokes: EditorStroke[],
    activeCrop: NormRect
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rotated = deg % 180 !== 0;
    const rawW = img.width || 800;
    const rawH = img.height || 600;
    const rotW = rotated ? rawH : rawW;
    const rotH = rotated ? rawW : rawH;
    const cropPixW = rotW * activeCrop.w;
    const cropPixH = rotH * activeCrop.h;
    const maxD = 960;
    const scale = Math.min(1, maxD / Math.max(cropPixW, cropPixH));
    const w = Math.max(80, Math.round(cropPixW * scale));
    const h = Math.max(80, Math.round(cropPixH * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawBaseTransformed(ctx, img, deg, br, co, sa, w, h, activeCrop, false);

    const hasBlurStroke = curStrokes.some((s) => s.tool === 'blur');
    let blurPattern: CanvasPattern | null = null;
    if (hasBlurStroke) {
      if (!blurLayerRef.current) blurLayerRef.current = document.createElement('canvas');
      const bc = blurLayerRef.current;
      bc.width = w;
      bc.height = h;
      const bctx = bc.getContext('2d')!;
      drawBaseTransformed(bctx, img, deg, br, co, sa, w, h, activeCrop, true);
      blurPattern = ctx.createPattern(bc, 'no-repeat');
    }

    for (const st of curStrokes) {
      if (st.pts.length < 2) continue;
      let pts = st.pts;
      if (pts.length >= 4) {
        pts = smoothPoints(smoothPoints(pts));
      }
      const lineW = Math.max(2, Math.round((st.size / 6) * w * 0.008) * (st.tool === 'marker' ? 2.2 : st.tool === 'blur' ? 2.6 : 1));

      if (st.tool === 'marker') {
        if (!markerLayerRef.current) markerLayerRef.current = document.createElement('canvas');
        const mc = markerLayerRef.current;
        mc.width = w;
        mc.height = h;
        const mctx = mc.getContext('2d')!;
        mctx.clearRect(0, 0, w, h);
        mctx.strokeStyle = st.color;
        mctx.lineWidth = lineW;
        mctx.lineCap = 'round';
        mctx.lineJoin = 'round';
        buildQuadraticPath(mctx, pts, w, h);
        mctx.stroke();
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.drawImage(mc, 0, 0);
        ctx.restore();
        continue;
      }

      ctx.save();
      ctx.lineWidth = lineW;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (st.tool === 'blur' && blurPattern) {
        ctx.strokeStyle = blurPattern;
      } else {
        ctx.strokeStyle = st.color;
      }
      buildQuadraticPath(ctx, pts, w, h);
      ctx.stroke();

      if (st.tool === 'arrow' && pts.length >= 2) {
        const tip = { x: pts[pts.length - 1].x * w, y: pts[pts.length - 1].y * h };
        const minDist = Math.max(12, lineW * 2.4);
        let base = { x: pts[0].x * w, y: pts[0].y * h };
        for (let i = pts.length - 2; i >= 0; i--) {
          const px = pts[i].x * w;
          const py = pts[i].y * h;
          if (Math.hypot(tip.x - px, tip.y - py) >= minDist) {
            base = { x: px, y: py };
            break;
          }
        }
        const angle = Math.atan2(tip.y - base.y, tip.x - base.x);
        const headLen = Math.max(14, lineW * 2.8);
        const spread = (32 * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(tip.x, tip.y);
        ctx.lineTo(tip.x - headLen * Math.cos(angle - spread), tip.y - headLen * Math.sin(angle - spread));
        ctx.moveTo(tip.x, tip.y);
        ctx.lineTo(tip.x - headLen * Math.cos(angle + spread), tip.y - headLen * Math.sin(angle + spread));
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  useEffect(() => {
    if (imgRef.current) {
      renderAll(imgRef.current, rotateDeg, brightness, contrast, saturate, strokes, cropRect);
    }
  }, [rotateDeg, brightness, contrast, saturate, strokes, cropRect]);

  const handleUndo = () => {
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStrokes((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStrokes((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setStrokes((s) => [...s, last]);
      return prev.slice(0, -1);
    });
  };

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible]);

  if (!visible) return null;

  const getRelPos = (e: React.MouseEvent<HTMLElement>): StrokePt => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  // Smooth exponential wheel zoom (kZoomSmoothTau = 60ms from tdesktop editor_paint.cpp)
  const handleWheelZoom = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    zoomTargetRef.current = Math.max(1, Math.min(3.5, zoomTargetRef.current * factor));
    if (zoomAnimRef.current) cancelAnimationFrame(zoomAnimRef.current);
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(64, Math.max(0, now - last));
      last = now;
      const ratio = 1 - Math.exp(-dt / 60);
      setZoom((cur) => {
        const next = cur + (zoomTargetRef.current - cur) * ratio;
        if (Math.abs(next - zoomTargetRef.current) < 0.008) return zoomTargetRef.current;
        zoomAnimRef.current = requestAnimationFrame(step);
        return next;
      });
    };
    zoomAnimRef.current = requestAnimationFrame(step);
  };

  const applyAspectCrop = (asp: CropAspect) => {
    setCropAspect(asp);
    if (asp === 'free') return;
    const ratioMap: Record<Exclude<CropAspect, 'free'>, number> = { '1:1': 1, '16:9': 16 / 9, '4:3': 4 / 3 };
    const r = ratioMap[asp];
    const c = canvasRef.current;
    const imgRatio = c && c.height ? c.width / c.height : 1;
    let w = 0.82;
    let h = (w * imgRatio) / r;
    if (h > 0.86) {
      h = 0.86;
      w = (h * r) / imgRatio;
    }
    setDraftCrop({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  };

  const buildThumbDataUrl = (): string | undefined => {
    const c = canvasRef.current;
    if (!c || !c.width || !c.height) return undefined;
    const tc = document.createElement('canvas');
    const scale = 28 / Math.max(c.width, c.height);
    tc.width = Math.max(8, Math.round(c.width * scale));
    tc.height = Math.max(8, Math.round(c.height * scale));
    const tctx = tc.getContext('2d');
    if (!tctx) return undefined;
    tctx.filter = 'blur(1.5px)';
    tctx.drawImage(c, 0, 0, tc.width, tc.height);
    return tc.toDataURL('image/jpeg', 0.52);
  };

  const emitSend = () => {
    if (!canvasRef.current) return;
    onSend({
      dataUrl: canvasRef.current.toDataURL('image/jpeg', 0.88),
      thumbDataUrl: buildThumbDataUrl(),
      width: canvasRef.current.width,
      height: canvasRef.current.height,
      caption,
      spoiler,
      captionAbove,
      selfDestructSec,
    });
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', zIndex: 1380, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div
        style={{
          width: 720, maxWidth: '94vw', maxHeight: '92vh', background: appTheme.glassStrong,
          borderRadius: 20, border: `1px solid ${appTheme.border}`, padding: 16, display: 'flex', flexDirection: 'column', gap: 10,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: appTheme.text, fontWeight: 700, fontSize: 15 }}>Редактор фото</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={handleUndo}
              disabled={strokes.length === 0}
              title="Отменить (Ctrl+Z)"
              style={{ background: 'transparent', border: 'none', color: strokes.length ? appTheme.text : appTheme.textSub, opacity: strokes.length ? 1 : 0.4, cursor: 'pointer', display: 'flex', padding: 4 }}
            >
              <Undo2 size={17} />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStrokes.length === 0}
              title="Повторить (Ctrl+Shift+Z)"
              style={{ background: 'transparent', border: 'none', color: redoStrokes.length ? appTheme.text : appTheme.textSub, opacity: redoStrokes.length ? 1 : 0.4, cursor: 'pointer', display: 'flex', padding: 4 }}
            >
              <Redo2 size={17} />
            </button>
            {zoom > 1.02 && (
              <button
                type="button"
                onClick={() => { zoomTargetRef.current = 1; setZoom(1); }}
                style={{ fontSize: 11, color: appTheme.accent, background: appTheme.accentSoft, border: 'none', borderRadius: 6, padding: '2px 7px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}
              >
                <ZoomIn size={12} /> {Math.round(zoom * 100)}%
              </button>
            )}
            <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div
          onWheel={handleWheelZoom}
          style={{ flex: 1, minHeight: 250, maxHeight: '48vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#04070f', borderRadius: 14, overflow: 'hidden', position: 'relative' }}
        >
          <div style={{ position: 'relative', display: 'inline-block', transform: `scale(${zoom})`, transformOrigin: 'center center' }}>
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                if (tool === 'crop' || !drawActive) return;
                drawingRef.current = true;
                setRedoStrokes([]);
                const p = getRelPos(e);
                setStrokes((prev) => [...prev, { tool: tool as EditorStroke['tool'], color: brushColor, size: brushSize, pts: [p] }]);
              }}
              onMouseMove={(e) => {
                if (cropDragRef.current && canvasRef.current) {
                  const rect = canvasRef.current.getBoundingClientRect();
                  const dx = (e.clientX - cropDragRef.current.startX) / rect.width;
                  const dy = (e.clientY - cropDragRef.current.startY) / rect.height;
                  const init = cropDragRef.current.init;
                  const m = cropDragRef.current.mode;
                  if (m === 'move') {
                    setDraftCrop({
                      ...init,
                      x: Math.max(0, Math.min(1 - init.w, init.x + dx)),
                      y: Math.max(0, Math.min(1 - init.h, init.y + dy)),
                    });
                  } else if (m === 'br') {
                    setDraftCrop({ ...init, w: Math.max(0.12, Math.min(1 - init.x, init.w + dx)), h: Math.max(0.12, Math.min(1 - init.y, init.h + dy)) });
                  } else if (m === 'tl') {
                    const nx = Math.max(0, Math.min(init.x + init.w - 0.12, init.x + dx));
                    const ny = Math.max(0, Math.min(init.y + init.h - 0.12, init.y + dy));
                    setDraftCrop({ x: nx, y: ny, w: init.x + init.w - nx, h: init.y + init.h - ny });
                  }
                  return;
                }
                if (!drawActive || !drawingRef.current || tool === 'crop') return;
                const p = getRelPos(e);
                setStrokes((prev) => {
                  if (prev.length === 0) return prev;
                  const copy = [...prev];
                  copy[copy.length - 1] = { ...copy[copy.length - 1], pts: [...copy[copy.length - 1].pts, p] };
                  return copy;
                });
              }}
              onMouseUp={() => { drawingRef.current = false; cropDragRef.current = null; }}
              onMouseLeave={() => { drawingRef.current = false; cropDragRef.current = null; }}
              style={{ maxWidth: '100%', maxHeight: '46vh', cursor: drawActive && tool !== 'crop' ? 'crosshair' : 'default', display: 'block' }}
            />

            {tool === 'crop' && (
              <div
                onMouseDown={(e) => {
                  e.stopPropagation();
                  cropDragRef.current = { mode: 'move', startX: e.clientX, startY: e.clientY, init: draftCrop };
                }}
                onMouseMove={(e) => {
                  if (!cropDragRef.current || !canvasRef.current) return;
                  const rect = canvasRef.current.getBoundingClientRect();
                  const dx = (e.clientX - cropDragRef.current.startX) / rect.width;
                  const dy = (e.clientY - cropDragRef.current.startY) / rect.height;
                  const init = cropDragRef.current.init;
                  const m = cropDragRef.current.mode;
                  if (m === 'move') {
                    setDraftCrop({ ...init, x: Math.max(0, Math.min(1 - init.w, init.x + dx)), y: Math.max(0, Math.min(1 - init.h, init.y + dy)) });
                  } else if (m === 'br') {
                    setDraftCrop({ ...init, w: Math.max(0.12, Math.min(1 - init.x, init.w + dx)), h: Math.max(0.12, Math.min(1 - init.y, init.h + dy)) });
                  } else if (m === 'tl') {
                    const nx = Math.max(0, Math.min(init.x + init.w - 0.12, init.x + dx));
                    const ny = Math.max(0, Math.min(init.y + init.h - 0.12, init.y + dy));
                    setDraftCrop({ x: nx, y: ny, w: init.x + init.w - nx, h: init.y + init.h - ny });
                  }
                }}
                onMouseUp={() => { cropDragRef.current = null; }}
                style={{
                  position: 'absolute',
                  left: `${draftCrop.x * 100}%`,
                  top: `${draftCrop.y * 100}%`,
                  width: `${draftCrop.w * 100}%`,
                  height: `${draftCrop.h * 100}%`,
                  border: `2px solid ${appTheme.accent}`,
                  boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
                  cursor: 'move',
                }}
              >
                <div
                  onMouseDown={(e) => { e.stopPropagation(); cropDragRef.current = { mode: 'tl', startX: e.clientX, startY: e.clientY, init: draftCrop }; }}
                  style={{ position: 'absolute', top: -6, left: -6, width: 12, height: 12, borderRadius: '50%', background: '#fff', border: `2px solid ${appTheme.accent}`, cursor: 'nwse-resize' }}
                />
                <div
                  onMouseDown={(e) => { e.stopPropagation(); cropDragRef.current = { mode: 'br', startX: e.clientX, startY: e.clientY, init: draftCrop }; }}
                  style={{ position: 'absolute', bottom: -6, right: -6, width: 12, height: 12, borderRadius: '50%', background: '#fff', border: `2px solid ${appTheme.accent}`, cursor: 'nwse-resize' }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Telegram Desktop Style Paint & Crop Toolbar */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setRotateDeg((d) => (d + 90) % 360)}
            style={{ padding: '5px 9px', borderRadius: 9, border: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.06)', color: appTheme.text, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <RotateCw size={13} /> 90°
          </button>

          {[
            { k: 'pen' as const, l: 'Кисть', i: <Pen size={13} /> },
            { k: 'arrow' as const, l: 'Стрелка', i: <MoveUpRight size={13} /> },
            { k: 'marker' as const, l: 'Маркер', i: <Highlighter size={13} /> },
            { k: 'blur' as const, l: 'Блюр', i: <Droplets size={13} /> },
            { k: 'crop' as const, l: 'Кроп', i: <Crop size={13} /> },
          ].map((tb) => {
            const active = (tb.k === 'crop' && tool === 'crop') || (tb.k !== 'crop' && drawActive && tool === tb.k);
            return (
              <button
                type="button"
                key={tb.k}
                onClick={() => {
                  if (tb.k === 'crop') {
                    setTool((cur) => (cur === 'crop' ? 'pen' : 'crop'));
                    setDrawActive(false);
                  } else {
                    if (drawActive && tool === tb.k) setDrawActive(false);
                    else { setTool(tb.k); setDrawActive(true); }
                  }
                }}
                style={{
                  padding: '5px 9px', borderRadius: 9, cursor: 'pointer', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4,
                  border: `1px solid ${active ? appTheme.accent : appTheme.border}`,
                  background: active ? appTheme.accentSoft : 'transparent',
                  color: active ? appTheme.accent : appTheme.text,
                }}
              >
                {tb.i} {tb.l}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setSpoiler((v) => !v)}
            style={{ padding: '5px 9px', borderRadius: 9, border: `1px solid ${spoiler ? appTheme.accent : appTheme.border}`, background: spoiler ? appTheme.accentSoft : 'transparent', color: spoiler ? appTheme.accent : appTheme.text, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <EyeOff size={13} /> Спойлер
          </button>
          <button
            type="button"
            onClick={() => setCaptionAbove((v) => !v)}
            style={{ padding: '5px 9px', borderRadius: 9, border: `1px solid ${captionAbove ? appTheme.accent : appTheme.border}`, background: captionAbove ? appTheme.accentSoft : 'transparent', color: captionAbove ? appTheme.accent : appTheme.text, fontSize: 12, cursor: 'pointer' }}
          >
            ⬆️ Сверху
          </button>
          <button
            type="button"
            onClick={() => setSelfDestructSec((s) => (s === 0 ? 5 : s === 5 ? 15 : s === 15 ? 30 : 0))}
            style={{ padding: '5px 9px', borderRadius: 9, border: `1px solid ${selfDestructSec > 0 ? '#fb923c' : appTheme.border}`, background: selfDestructSec > 0 ? 'rgba(251,146,60,0.18)' : 'transparent', color: selfDestructSec > 0 ? '#fb923c' : appTheme.text, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <Flame size={13} /> {selfDestructSec > 0 ? `${selfDestructSec}с` : 'Таймер'}
          </button>
        </div>

        {/* Sub-bar for Brush Colors/Size OR Crop Ratio/Apply */}
        {drawActive && tool !== 'crop' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 8px', borderRadius: 10, background: 'rgba(255,255,255,0.04)' }}>
            {tool !== 'blur' && ['#ef4444', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#ffffff'].map((col) => (
              <button
                type="button"
                key={col}
                onClick={() => setBrushColor(col)}
                style={{ width: 18, height: 18, borderRadius: '50%', background: col, border: brushColor === col ? '2px solid #fff' : 'none', cursor: 'pointer' }}
              />
            ))}
            <span style={{ color: appTheme.textSub, fontSize: 11.5, marginLeft: 4 }}>Размер: {brushSize}</span>
            <input type="range" min={2} max={24} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} style={{ width: 110 }} />
          </div>
        )}

        {tool === 'crop' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 9px', borderRadius: 10, background: 'rgba(255,255,255,0.04)' }}>
            {(['free', '1:1', '16:9', '4:3'] as CropAspect[]).map((asp) => (
              <button
                key={asp}
                type="button"
                onClick={() => applyAspectCrop(asp)}
                style={{ padding: '3px 9px', borderRadius: 7, border: 'none', background: cropAspect === asp ? appTheme.accentSoft : 'rgba(255,255,255,0.07)', color: cropAspect === asp ? appTheme.accent : appTheme.text, fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
              >
                {asp === 'free' ? 'Свободно' : asp}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setCropRect({
                  x: cropRect.x + draftCrop.x * cropRect.w,
                  y: cropRect.y + draftCrop.y * cropRect.h,
                  w: draftCrop.w * cropRect.w,
                  h: draftCrop.h * cropRect.h,
                });
                setDraftCrop({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
                setTool('pen');
              }}
              style={{ marginLeft: 'auto', padding: '4px 12px', borderRadius: 8, border: 'none', background: appTheme.accent, color: '#0e1621', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              Применить кроп
            </button>
          </div>
        )}

        {/* Sliders */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, fontSize: 11.5, color: appTheme.textSub }}>
          <label>Яркость {brightness}%
            <input type="range" min={50} max={150} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} style={{ width: '100%' }} />
          </label>
          <label>Контраст {contrast}%
            <input type="range" min={50} max={150} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} style={{ width: '100%' }} />
          </label>
          <label>Насыщенность {saturate}%
            <input type="range" min={0} max={200} value={saturate} onChange={(e) => setSaturate(Number(e.target.value))} style={{ width: '100%' }} />
          </label>
        </div>

        {/* Caption & Send */}
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            placeholder="Подпись к фото..."
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') emitSend();
            }}
            style={{ flex: 1, padding: '9px 12px', borderRadius: 11, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 13 }}
          />
          <button
            type="button"
            onClick={emitSend}
            style={{ padding: '0 18px', borderRadius: 11, border: 'none', background: appTheme.accent, color: '#0e1621', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Send size={15} /> Отправить
          </button>
        </div>
      </div>
    </div>
  );
};
