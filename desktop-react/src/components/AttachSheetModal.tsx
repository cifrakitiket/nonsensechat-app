import React, { useEffect, useRef, useState } from 'react';
import { BarChart2, Camera, CheckSquare, FileText, Gift, MapPin, Music, RefreshCw, User, Video, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { UserProfile } from '@/types';
import { fileToDataUrl, formatDuration } from '@/utils/formatters';
import { FramedAvatar } from './AvatarView';

export type AttachTabKey = 'media' | 'poll' | 'checklist' | 'location' | 'pirozhki' | 'contact' | 'videonote';

interface AttachSheetModalProps {
  visible: boolean;
  initialTab?: AttachTabKey;
  canGiftPirozhki: boolean;
  onClose: () => void;
  onPickPhotoForEditor: (dataUrl: string) => void;
  onSendFile: (res: { dataUrl: string; fileName: string; fileSize: number; mimeType: string }) => void;
  onSendMusic: (res: { dataUrl: string; title: string; artist: string; durationSec: number; fileSize: number }) => void;
  onSendPoll: (q: string, opts: string[], cfg: { anonymous: boolean; multiple: boolean; isQuiz: boolean; correctIdx: number }) => void;
  onSendChecklist: (title: string, items: string[]) => void;
  onSendLocation: (title: string, lat: number, lng: number) => void;
  onSendPirozhki: (amount: number, note: string) => void;
  onSendContact: (user: UserProfile) => void;
  onSendVideoNote: (coverDataUrl: string, videoDataUrl: string, durationSec: number) => void;
}

function pickVideoNoteMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

export const AttachSheetModal: React.FC<AttachSheetModalProps> = ({
  visible,
  initialTab = 'media',
  canGiftPirozhki,
  onClose,
  onPickPhotoForEditor,
  onSendFile,
  onSendMusic,
  onSendPoll,
  onSendChecklist,
  onSendLocation,
  onSendPirozhki,
  onSendContact,
  onSendVideoNote,
}) => {
  const { me, chats, usersMap, appTheme, showToast } = useApp();
  const [tab, setTab] = useState<AttachTabKey>(initialTab);

  // Poll state
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState(['', '']);
  const [pollAnon, setPollAnon] = useState(true);
  const [pollMulti, setPollMulti] = useState(false);
  const [pollQuiz, setPollQuiz] = useState(false);
  const [pollCorrect, setPollCorrect] = useState(0);

  // Checklist state
  const [chkTitle, setChkTitle] = useState('');
  const [chkItems, setChkItems] = useState(['', '']);

  // Location state
  const [locTitle, setLocTitle] = useState('Моя геолокация');
  const [locLat, setLocLat] = useState('55.7558');
  const [locLng, setLocLng] = useState('37.6173');

  // Gift state
  const [giftAmt, setGiftAmt] = useState('25');
  const [giftNote, setGiftNote] = useState('');

  // Video note webcam state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [vnRecording, setVnRecording] = useState(false);
  const [vnPreviewReady, setVnPreviewReady] = useState(false);
  const [vnMirrored, setVnMirrored] = useState(true);
  const [vnSec, setVnSec] = useState(0);
  const vnTimerRef = useRef<any>(null);
  const vnStartMsRef = useRef<number>(0);
  const vnShouldSendRef = useRef<boolean>(true);
  const vnCoverSnapshotRef = useRef<string>('');

  const stopStreamCleanup = () => {
    if (vnTimerRef.current) {
      clearInterval(vnTimerRef.current);
      vnTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      vnShouldSendRef.current = false;
      try { recorderRef.current.stop(); } catch {}
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setVnRecording(false);
    setVnPreviewReady(false);
    setVnSec(0);
  };

  useEffect(() => {
    if (visible) {
      setTab(initialTab);
    } else {
      stopStreamCleanup();
    }
  }, [visible, initialTab]);

  // Auto-open live circular camera preview whenever user opens the Кружок tab
  useEffect(() => {
    if (!visible || tab !== 'videonote') {
      stopStreamCleanup();
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 360, max: 480 }, height: { ideal: 360, max: 480 }, frameRate: { ideal: 24, max: 30 } },
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setVnPreviewReady(true);
      } catch (e: any) {
        if (!cancelled) {
          showToast('Камера/микрофон', e?.message || 'Нет доступа к веб-камере', 'error');
        }
      }
    })();
    return () => {
      cancelled = true;
      stopStreamCleanup();
    };
  }, [visible, tab]);

  if (!visible) return null;

  const dmPartners = chats
    .filter((c) => c.type === 'dm' && me)
    .map((c) => {
      const pid = (c.members || []).find((m) => m !== me!.uid);
      return pid ? usersMap[pid] : undefined;
    })
    .filter((u): u is UserProfile => !!u);

  const captureSquareCover = (): string => {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) return '';
    try {
      const side = Math.min(v.videoWidth, v.videoHeight);
      const sx = Math.floor((v.videoWidth - side) / 2);
      const sy = Math.floor((v.videoHeight - side) / 2);
      const cv = document.createElement('canvas');
      cv.width = 240;
      cv.height = 240;
      const ctx = cv.getContext('2d');
      if (!ctx) return '';
      if (vnMirrored) {
        ctx.translate(240, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(v, sx, sy, side, side, 0, 0, 240, 240);
      return cv.toDataURL('image/jpeg', 0.82);
    } catch {
      return '';
    }
  };

  const startWebcamNote = async () => {
    try {
      let stream = streamRef.current;
      if (!stream || stream.getVideoTracks().length === 0) {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 360, max: 480 }, height: { ideal: 360, max: 480 }, frameRate: { ideal: 24, max: 30 } },
          audio: true,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setVnPreviewReady(true);
      }

      const preferredMime = pickVideoNoteMimeType();
      const mrOptions: MediaRecorderOptions = {
        videoBitsPerSecond: 450_000,
        audioBitsPerSecond: 48_000,
      };
      if (preferredMime) mrOptions.mimeType = preferredMime;

      const chunks: BlobPart[] = [];
      const mr = new MediaRecorder(stream, mrOptions);
      vnCoverSnapshotRef.current = captureSquareCover();
      vnShouldSendRef.current = true;
      vnStartMsRef.current = Date.now();

      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      mr.onstop = async () => {
        const shouldSend = vnShouldSendRef.current;
        const durationSec = Math.max(1, Math.round((Date.now() - vnStartMsRef.current) / 1000));
        const finalCover = captureSquareCover() || vnCoverSnapshotRef.current || '';
        const actualMime = mr.mimeType || preferredMime || 'video/webm';
        const cleanVideoMime = actualMime.startsWith('audio/') ? actualMime.replace(/^audio\//, 'video/') : actualMime;

        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        setVnPreviewReady(false);

        if (!shouldSend || chunks.length === 0) return;
        const blob = new Blob(chunks, { type: cleanVideoMime });
        if (blob.size > 6.5 * 1024 * 1024) {
          showToast('Кружок слишком большой', 'Запишите кружок покороче (до 60 сек.)', 'error');
          return;
        }
        const videoDataUrl = await fileToDataUrl(blob);
        onSendVideoNote(finalCover, videoDataUrl, durationSec);
        onClose();
      };

      recorderRef.current = mr;
      setVnSec(0);
      setVnRecording(true);
      mr.start(250);
      vnTimerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - vnStartMsRef.current) / 1000);
        setVnSec(elapsed);
        if (elapsed >= 60) {
          stopWebcamNote(true);
        }
      }, 250);
    } catch (e: any) {
      showToast('Камера/микрофон', e?.message || 'Нет доступа к веб-камере', 'error');
    }
  };

  const stopWebcamNote = (send = true) => {
    vnShouldSendRef.current = send;
    if (vnTimerRef.current) {
      clearInterval(vnTimerRef.current);
      vnTimerRef.current = null;
    }
    if (send) {
      const snap = captureSquareCover();
      if (snap) vnCoverSnapshotRef.current = snap;
    }
    setVnRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.stop(); } catch {}
    } else if (!send) {
      stopStreamCleanup();
    }
  };

  const handleClose = () => {
    stopStreamCleanup();
    onClose();
  };

  return (
    <div onClick={handleClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1250, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 470, maxWidth: '94vw', maxHeight: '85vh', background: appTheme.glassStrong,
          border: `1px solid ${appTheme.border}`, borderRadius: 22, padding: 18,
          backdropFilter: 'blur(22px)', display: 'flex', flexDirection: 'column', gap: 12,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 15 }}>Вложения и контент</span>
          <button type="button" onClick={handleClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        {/* Category Pills */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {[
            { k: 'media', l: 'Медиа / Файл', i: <FileText size={13} /> },
            { k: 'videonote', l: 'Кружок', i: <Video size={13} /> },
            { k: 'poll', l: 'Опрос', i: <BarChart2 size={13} /> },
            { k: 'checklist', l: 'Чек-лист', i: <CheckSquare size={13} /> },
            { k: 'location', l: 'Локация', i: <MapPin size={13} /> },
            ...(canGiftPirozhki ? [{ k: 'pirozhki', l: 'Пирожки 🥟', i: <Gift size={13} /> }] : []),
            { k: 'contact', l: 'Контакт', i: <User size={13} /> },
          ].map((t) => (
            <button
              type="button"
              key={t.k}
              onClick={() => setTab(t.k as any)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px',
                borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700,
                background: tab === t.k ? appTheme.accent : 'rgba(255,255,255,0.06)',
                color: tab === t.k ? '#000' : appTheme.textSub,
              }}
            >
              {t.i} {t.l}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {tab === 'media' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <label style={{ padding: 18, borderRadius: 14, background: 'rgba(96,165,250,0.12)', border: `1px solid ${appTheme.border}`, textAlign: 'center', cursor: 'pointer', color: appTheme.text }}>
                <Camera size={24} color={appTheme.accent} style={{ margin: '0 auto 6px' }} />
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>Фото + Редактор</div>
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const dataUrl = await fileToDataUrl(f);
                      handleClose();
                      onPickPhotoForEditor(dataUrl);
                    }
                  }}
                />
              </label>

              <label style={{ padding: 18, borderRadius: 14, background: 'rgba(168,85,247,0.12)', border: `1px solid ${appTheme.border}`, textAlign: 'center', cursor: 'pointer', color: appTheme.text }}>
                <FileText size={24} color="#c084fc" style={{ margin: '0 auto 6px' }} />
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>Документ / Видео</div>
                <input
                  type="file"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (f.size > 6 * 1024 * 1024) {
                        showToast('Макс. размер 6 МБ для RTDB', undefined, 'error');
                        return;
                      }
                      const dataUrl = await fileToDataUrl(f);
                      onSendFile({ dataUrl, fileName: f.name, fileSize: f.size, mimeType: f.type || 'application/octet-stream' });
                      handleClose();
                    }
                  }}
                />
              </label>

              <label style={{ padding: 18, borderRadius: 14, background: 'rgba(16,185,129,0.12)', border: `1px solid ${appTheme.border}`, textAlign: 'center', cursor: 'pointer', color: appTheme.text }}>
                <Music size={24} color="#34d399" style={{ margin: '0 auto 6px' }} />
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>Музыкальный трек</div>
                <input
                  type="file"
                  accept="audio/*"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const dataUrl = await fileToDataUrl(f);
                      const cleanTitle = f.name.replace(/\.[^/.]+$/, '');
                      onSendMusic({ dataUrl, title: cleanTitle, artist: me?.nick || 'Исполнитель', durationSec: 180, fileSize: f.size });
                      handleClose();
                    }
                  }}
                />
              </label>
            </div>
          )}

          {tab === 'videonote' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '6px 0' }}>
              <div style={{ position: 'relative', width: 236, height: 236 }}>
                <video
                  ref={videoRef}
                  muted
                  autoPlay
                  playsInline
                  style={{
                    width: 236,
                    height: 236,
                    borderRadius: '50%',
                    background: '#080e16',
                    objectFit: 'cover',
                    transform: vnMirrored ? 'scaleX(-1)' : 'none',
                    boxShadow: '0 10px 28px rgba(0,0,0,0.48)',
                  }}
                />
                <svg
                  viewBox="0 0 236 236"
                  style={{ position: 'absolute', inset: 0, width: 236, height: 236, pointerEvents: 'none', transform: 'rotate(-90deg)' }}
                >
                  <circle cx="118" cy="118" r="114" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="3.5" />
                  {vnRecording && (
                    <circle
                      cx="118"
                      cy="118"
                      r="114"
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 114}
                      strokeDashoffset={2 * Math.PI * 114 * (1 - Math.min(1, vnSec / 60))}
                      style={{ transition: 'stroke-dashoffset 0.25s linear' }}
                    />
                  )}
                </svg>

                {!vnPreviewReady && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: appTheme.textSub, fontSize: 12.5 }}>
                    Подключение камеры...
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setVnMirrored((m) => !m)}
                  title="Зеркальное отражение"
                  style={{
                    position: 'absolute',
                    bottom: 8,
                    right: 8,
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    border: 'none',
                    background: 'rgba(14,22,33,0.75)',
                    color: '#fff',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <RefreshCw size={14} />
                </button>

                {vnRecording && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 10,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: 'rgba(239,68,68,0.88)',
                      color: '#fff',
                      fontSize: 11.5,
                      fontWeight: 700,
                      padding: '2px 9px',
                      borderRadius: 999,
                    }}
                  >
                    ● {formatDuration(vnSec)} / 1:00
                  </div>
                )}
              </div>

              {!vnRecording ? (
                <button
                  type="button"
                  onClick={startWebcamNote}
                  style={{ padding: '10px 22px', borderRadius: 999, border: 'none', background: appTheme.accent, color: '#0e1621', fontWeight: 800, cursor: 'pointer' }}
                >
                  🎥 Начать запись кружка
                </button>
              ) : (
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => stopWebcamNote(false)}
                    style={{ padding: '10px 16px', borderRadius: 999, border: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.06)', color: appTheme.text, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={() => stopWebcamNote(true)}
                    style={{ padding: '10px 22px', borderRadius: 999, border: 'none', background: '#ef4444', color: '#fff', fontWeight: 800, cursor: 'pointer' }}
                  >
                    ➤ Отправить ({formatDuration(vnSec)})
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'poll' && (
            <>
              <input
                type="text"
                placeholder="Вопрос опроса..."
                value={pollQ}
                onChange={(e) => setPollQ(e.target.value)}
                style={{ padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }}
              />
              {pollOpts.map((opt, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {pollQuiz && (
                    <input type="radio" checked={pollCorrect === idx} onChange={() => setPollCorrect(idx)} />
                  )}
                  <input
                    type="text"
                    placeholder={`Вариант ${idx + 1}`}
                    value={opt}
                    onChange={(e) => {
                      const next = [...pollOpts];
                      next[idx] = e.target.value;
                      setPollOpts(next);
                    }}
                    style={{ flex: 1, padding: '8px 11px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }}
                  />
                </div>
              ))}
              {pollOpts.length < 8 && (
                <button type="button" onClick={() => setPollOpts([...pollOpts, ''])} style={{ background: 'transparent', border: 'none', color: appTheme.accent, textAlign: 'left', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
                  + Добавить вариант
                </button>
              )}
              <div style={{ display: 'flex', gap: 12, fontSize: 12, color: appTheme.textSub }}>
                <label><input type="checkbox" checked={pollAnon} onChange={(e) => setPollAnon(e.target.checked)} /> Анонимный</label>
                <label><input type="checkbox" checked={pollMulti} onChange={(e) => setPollMulti(e.target.checked)} /> Несколько</label>
                <label><input type="checkbox" checked={pollQuiz} onChange={(e) => setPollQuiz(e.target.checked)} /> Викторина</label>
              </div>
              <button
                type="button"
                onClick={() => {
                  const clean = pollOpts.map((s) => s.trim()).filter(Boolean);
                  if (!pollQ.trim() || clean.length < 2) return showToast('Введите вопрос и 2 варианта', undefined, 'error');
                  onSendPoll(pollQ.trim(), clean, { anonymous: pollAnon, multiple: pollMulti, isQuiz: pollQuiz, correctIdx: pollCorrect });
                  handleClose();
                }}
                style={{ padding: 10, borderRadius: 11, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}
              >
                Создать опрос
              </button>
            </>
          )}

          {tab === 'checklist' && (
            <>
              <input
                type="text"
                placeholder="Название чек-листа (например: Задачи)..."
                value={chkTitle}
                onChange={(e) => setChkTitle(e.target.value)}
                style={{ padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }}
              />
              {chkItems.map((it, idx) => (
                <input
                  key={idx}
                  type="text"
                  placeholder={`Пункт ${idx + 1}`}
                  value={it}
                  onChange={(e) => {
                    const next = [...chkItems];
                    next[idx] = e.target.value;
                    setChkItems(next);
                  }}
                  style={{ padding: '8px 11px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }}
                />
              ))}
              {chkItems.length < 10 && (
                <button type="button" onClick={() => setChkItems([...chkItems, ''])} style={{ background: 'transparent', border: 'none', color: appTheme.accent, textAlign: 'left', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
                  + Добавить пункт
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const clean = chkItems.map((s) => s.trim()).filter(Boolean);
                  if (!chkTitle.trim() || clean.length < 1) return;
                  onSendChecklist(chkTitle.trim(), clean);
                  handleClose();
                }}
                style={{ padding: 10, borderRadius: 11, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}
              >
                Отправить чек-лист
              </button>
            </>
          )}

          {tab === 'location' && (
            <>
              <input type="text" placeholder="Название места" value={locTitle} onChange={(e) => setLocTitle(e.target.value)} style={{ padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
              <div style={{ display: 'flex', gap: 8 }}>
                <input type="text" placeholder="Широта" value={locLat} onChange={(e) => setLocLat(e.target.value)} style={{ flex: 1, padding: '8px 11px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
                <input type="text" placeholder="Долгота" value={locLng} onChange={(e) => setLocLng(e.target.value)} style={{ flex: 1, padding: '8px 11px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
              </div>
              <button
                type="button"
                onClick={() => {
                  onSendLocation(locTitle.trim() || 'Точка', Number(locLat) || 55.7558, Number(locLng) || 37.6173);
                  handleClose();
                }}
                style={{ padding: 10, borderRadius: 11, border: 'none', background: appTheme.accent, color: '#000', fontWeight: 800, cursor: 'pointer' }}
              >
                Отправить геопозицию 📍
              </button>
            </>
          )}

          {tab === 'pirozhki' && (
            <>
              <input type="number" min={1} placeholder="Количество пирожков" value={giftAmt} onChange={(e) => setGiftAmt(e.target.value)} style={{ padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
              <input type="text" placeholder="Комментарий к подарку..." value={giftNote} onChange={(e) => setGiftNote(e.target.value)} style={{ padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text }} />
              <button
                type="button"
                onClick={() => {
                  onSendPirozhki(Math.max(1, parseInt(giftAmt, 10) || 10), giftNote);
                  handleClose();
                }}
                style={{ padding: 10, borderRadius: 11, border: 'none', background: '#fbbf24', color: '#000', fontWeight: 800, cursor: 'pointer' }}
              >
                Подарить 🥟
              </button>
            </>
          )}

          {tab === 'contact' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {dmPartners.length === 0 ? (
                <div style={{ color: appTheme.textSub, fontSize: 12.5, textAlign: 'center', padding: 16 }}>
                  Нет собеседников из личных чатов
                </div>
              ) : (
                dmPartners.map((u) => (
                  <button
                    type="button"
                    key={u.uid}
                    onClick={() => { onSendContact(u); handleClose(); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px',
                      borderRadius: 11, border: `1px solid ${appTheme.border}`, background: 'rgba(255,255,255,0.04)',
                      color: appTheme.text, cursor: 'pointer', textAlign: 'left',
                    }}
                  >
                    <FramedAvatar uri={u.avatar} name={u.nick} size={32} frameId={u.steamFrame} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>@{u.nick}</div>
                      <div style={{ fontSize: 11, color: appTheme.textSub }}>{u.bio || 'Поделиться контактом'}</div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
