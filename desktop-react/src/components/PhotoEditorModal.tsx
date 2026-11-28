import React, { useEffect, useRef, useState } from 'react';
import { EyeOff, Flame, RotateCw, Send, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';

export interface PhotoSendMeta {
  dataUrl: string;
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

  const [rotateDeg, setRotateDeg] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [caption, setCaption] = useState(initialCaption);
  const [spoiler, setSpoiler] = useState(false);
  const [captionAbove, setCaptionAbove] = useState(false);
  const [selfDestructSec, setSelfDestructSec] = useState(0);
  const [drawMode, setDrawMode] = useState(false);
  const [brushColor, setBrushColor] = useState('#ef4444');
  const [strokes, setStrokes] = useState<Array<{ color: string; pts: Array<{ x: number; y: number }> }>>([]);
  const drawingRef = useRef(false);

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

    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      renderCanvas(img, 0, 100, 100, 100, []);
    };
    img.src = initialDataUrl;
  }, [visible, initialDataUrl]);

  const renderCanvas = (
    img: HTMLImageElement,
    deg: number,
    br: number,
    co: number,
    sa: number,
    curStrokes: typeof strokes
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rotated = deg % 180 !== 0;
    const srcW = img.width || 800;
    const srcH = img.height || 600;
    const maxD = 960;
    const scale = Math.min(1, maxD / Math.max(srcW, srcH));
    const w = Math.round((rotated ? srcH : srcW) * scale);
    const h = Math.round((rotated ? srcW : srcH) * scale);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.filter = `brightness(${br}%) contrast(${co}%) saturate(${sa}%)`;
    ctx.translate(w / 2, h / 2);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.drawImage(img, (-srcW * scale) / 2, (-srcH * scale) / 2, srcW * scale, srcH * scale);
    ctx.restore();

    for (const st of curStrokes) {
      if (st.pts.length < 2) continue;
      ctx.beginPath();
      ctx.strokeStyle = st.color;
      ctx.lineWidth = Math.max(3, Math.round(w * 0.008));
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(st.pts[0].x * w, st.pts[0].y * h);
      for (let i = 1; i < st.pts.length; i++) ctx.lineTo(st.pts[i].x * w, st.pts[i].y * h);
      ctx.stroke();
    }
  };

  useEffect(() => {
    if (imgRef.current) renderCanvas(imgRef.current, rotateDeg, brightness, contrast, saturate, strokes);
  }, [rotateDeg, brightness, contrast, saturate, strokes]);

  if (!visible) return null;

  const getRelPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', zIndex: 1380, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div
        style={{
          width: 660, maxWidth: '94vw', maxHeight: '90vh', background: appTheme.glassStrong,
          borderRadius: 22, border: `1px solid ${appTheme.border}`, padding: 16, display: 'flex', flexDirection: 'column', gap: 10,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 15 }}>🖼️ Редактор фото перед отправкой</span>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 240, maxHeight: '48vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#04070f', borderRadius: 14, overflow: 'hidden' }}>
          <canvas
            ref={canvasRef}
            onMouseDown={(e) => {
              if (!drawMode) return;
              drawingRef.current = true;
              const p = getRelPos(e);
              setStrokes((prev) => [...prev, { color: brushColor, pts: [p] }]);
            }}
            onMouseMove={(e) => {
              if (!drawMode || !drawingRef.current) return;
              const p = getRelPos(e);
              setStrokes((prev) => {
                if (prev.length === 0) return prev;
                const copy = [...prev];
                copy[copy.length - 1] = { ...copy[copy.length - 1], pts: [...copy[copy.length - 1].pts, p] };
                return copy;
              });
            }}
            onMouseUp={() => { drawingRef.current = false; }}
            style={{ maxWidth: '100%', maxHeight: '46vh', cursor: drawMode ? 'crosshair' : 'default' }}
          />
        </div>

        {/* Tools Row */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setRotateDeg((d) => (d + 90) % 360)}
            style={{ padding: '5px 10px', borderRadius: 9, border: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.06)', color: appTheme.text, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <RotateCw size={13} /> Повернуть
          </button>
          <button
            type="button"
            onClick={() => setDrawMode((v) => !v)}
            style={{ padding: '5px 10px', borderRadius: 9, border: `1px solid ${drawMode ? appTheme.accent : appTheme.border}`, background: drawMode ? appTheme.accentSoft : 'transparent', color: drawMode ? appTheme.accent : appTheme.text, fontSize: 12, cursor: 'pointer' }}
          >
            ✏️ Кисть {drawMode ? '(вкл)' : ''}
          </button>
          {drawMode && ['#ef4444', '#f59e0b', '#22c55e', '#38bdf8', '#ffffff'].map((col) => (
            <button
              type="button"
              key={col}
              onClick={() => setBrushColor(col)}
              style={{ width: 18, height: 18, borderRadius: '50%', background: col, border: brushColor === col ? '2px solid #fff' : 'none', cursor: 'pointer' }}
            />
          ))}
          <button
            type="button"
            onClick={() => setSpoiler((v) => !v)}
            style={{ padding: '5px 10px', borderRadius: 9, border: `1px solid ${spoiler ? appTheme.accent : appTheme.border}`, background: spoiler ? appTheme.accentSoft : 'transparent', color: spoiler ? appTheme.accent : appTheme.text, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <EyeOff size={13} /> Спойлер
          </button>
          <button
            type="button"
            onClick={() => setCaptionAbove((v) => !v)}
            style={{ padding: '5px 10px', borderRadius: 9, border: `1px solid ${captionAbove ? appTheme.accent : appTheme.border}`, background: captionAbove ? appTheme.accentSoft : 'transparent', color: captionAbove ? appTheme.accent : appTheme.text, fontSize: 12, cursor: 'pointer' }}
          >
            ⬆️ Подпись сверху
          </button>
          <button
            type="button"
            onClick={() => setSelfDestructSec((s) => (s === 0 ? 5 : s === 5 ? 15 : s === 15 ? 30 : 0))}
            style={{ padding: '5px 10px', borderRadius: 9, border: `1px solid ${selfDestructSec > 0 ? '#fb923c' : appTheme.border}`, background: selfDestructSec > 0 ? 'rgba(251,146,60,0.18)' : 'transparent', color: selfDestructSec > 0 ? '#fb923c' : appTheme.text, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <Flame size={13} /> {selfDestructSec > 0 ? `Сгорит ${selfDestructSec}с` : 'Таймер'}
          </button>
        </div>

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
              if (e.key === 'Enter' && canvasRef.current) {
                onSend({ dataUrl: canvasRef.current.toDataURL('image/jpeg', 0.88), caption, spoiler, captionAbove, selfDestructSec });
              }
            }}
            style={{ flex: 1, padding: '9px 12px', borderRadius: 11, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 13 }}
          />
          <button
            type="button"
            onClick={() => {
              if (!canvasRef.current) return;
              onSend({ dataUrl: canvasRef.current.toDataURL('image/jpeg', 0.88), caption, spoiler, captionAbove, selfDestructSec });
            }}
            style={{ padding: '0 18px', borderRadius: 11, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Send size={15} /> Отправить
          </button>
        </div>
      </div>
    </div>
  );
};
