import React, { useEffect, useState } from 'react';
import { get, ref } from 'firebase/database';
import { Star, X } from 'lucide-react';
import { rtdb } from '@/services/firebase';
import { useApp } from '@/context/AppContext';
import { toArray } from '@/utils/formatters';

interface StickerPackPreviewModalProps {
  visible: boolean;
  stickerUrl: string;
  customEmojiPackId?: string;
  onClose: () => void;
  onSendSticker: (url: string, emoji?: string) => void;
  onSelectCustomEmoji?: (token: string) => void;
}

export const StickerPackPreviewModal: React.FC<StickerPackPreviewModalProps> = ({
  visible,
  stickerUrl,
  customEmojiPackId = '',
  onClose,
  onSendSticker,
  onSelectCustomEmoji,
}) => {
  const {
    appTheme,
    favoriteStickers,
    toggleFavoriteSticker,
    installedPackIds,
    toggleInstallStickerPack,
    installedEmojiPackIds,
    toggleInstallEmojiPack,
    pushRecentCustomEmoji,
  } = useApp();

  const isCustomEmoji = !!customEmojiPackId;
  const [loading, setLoading] = useState(false);
  const [pack, setPack] = useState<{
    id: string;
    title: string;
    items: Array<{ url: string; emoji?: string; itemId?: string }>;
  } | null>(null);

  useEffect(() => {
    if (!visible || (!stickerUrl && !customEmojiPackId)) return;
    setLoading(true);
    setPack(null);
    (async () => {
      try {
        if (customEmojiPackId) {
          const snap = await get(ref(rtdb, `custom_emoji_packs/${customEmojiPackId}`));
          const raw = snap.val();
          if (raw && typeof raw === 'object') {
            const items = toArray<any>(raw.items)
              .filter((s) => s?.url)
              .map((s, idx) => ({ url: s.url, itemId: s.id !== undefined ? String(s.id) : String(idx) }));
            setPack({ id: customEmojiPackId, title: raw.title || 'Кастомные эмодзи', items });
          }
        } else if (stickerUrl) {
          const snap = await get(ref(rtdb, 'sticker_packs'));
          const val = snap.val() || {};
          for (const pid of Object.keys(val)) {
            const raw = val[pid];
            if (!raw || typeof raw !== 'object') continue;
            const stickers = toArray<any>(raw.stickers).filter((s) => s?.url);
            if (stickers.some((s) => s.url === stickerUrl)) {
              setPack({ id: pid, title: raw.title || 'Стикерпак', items: stickers });
              break;
            }
          }
        }
      } catch {}
      setLoading(false);
    })();
  }, [visible, stickerUrl, customEmojiPackId]);

  if (!visible) return null;

  const isFav = !isCustomEmoji && favoriteStickers.includes(stickerUrl);
  const isInstalled = pack
    ? isCustomEmoji
      ? installedEmojiPackIds.includes(pack.id)
      : installedPackIds.includes(pack.id)
    : false;

  return (
    <div className="tg-ctx-backdrop" onClick={onClose} style={{ background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 390, maxWidth: '90vw', background: appTheme.glassStrong,
          border: `1px solid ${appTheme.border}`, borderRadius: 20, padding: 16,
          backdropFilter: 'blur(22px)', boxShadow: '0 20px 54px rgba(0,0,0,0.55)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div>
            <div style={{ color: appTheme.text, fontWeight: 800, fontSize: 15 }}>
              {isCustomEmoji ? '🎨 ' : '✨ '}{pack?.title || (isCustomEmoji ? 'Набор эмодзи' : 'Стикерпак')}
            </div>
            <div style={{ color: appTheme.textSub, fontSize: 11.5 }}>
              {pack ? `Элементов: ${pack.items.length}` : 'Загрузка...'}
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: 30, color: appTheme.textSub }}>Загрузка набора...</div>
        ) : pack ? (
          <div
            style={{
              maxHeight: 270, overflowY: 'auto', display: 'grid',
              gridTemplateColumns: isCustomEmoji ? 'repeat(5, 1fr)' : 'repeat(4, 1fr)', gap: 8, marginBottom: 12,
            }}
          >
            {pack.items.map((it, idx) => (
              <button
                type="button"
                key={idx}
                onClick={() => {
                  onClose();
                  if (isCustomEmoji && onSelectCustomEmoji) {
                    const tok = `[ce:${pack.id}:${it.itemId ?? String(idx)}]`;
                    pushRecentCustomEmoji(tok);
                    onSelectCustomEmoji(tok);
                  } else {
                    onSendSticker(it.url, it.emoji);
                  }
                }}
                style={{
                  height: isCustomEmoji ? 54 : 74, borderRadius: 12, border: 'none',
                  background: 'rgba(255,255,255,0.05)', cursor: 'pointer', padding: 5,
                }}
              >
                <img src={it.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              </button>
            ))}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: 20 }}>
            <img src={stickerUrl} alt="" style={{ width: 120, height: 120, objectFit: 'contain' }} />
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          {!isCustomEmoji && stickerUrl && (
            <button
              type="button"
              onClick={() => toggleFavoriteSticker(stickerUrl)}
              style={{
                flex: 1, padding: '9px', borderRadius: 11, border: `1px solid ${appTheme.border}`,
                background: isFav ? 'rgba(245,158,11,0.18)' : 'transparent',
                color: isFav ? '#fbbf24' : appTheme.text, fontWeight: 700, fontSize: 12.5,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}
            >
              <Star size={14} fill={isFav ? '#fbbf24' : 'none'} /> {isFav ? 'В избранном' : 'В избранное'}
            </button>
          )}
          {pack && (
            <button
              type="button"
              onClick={() => (isCustomEmoji ? toggleInstallEmojiPack(pack.id) : toggleInstallStickerPack(pack.id))}
              style={{
                flex: 1, padding: '9px', borderRadius: 11, border: 'none',
                background: isInstalled ? 'rgba(239,68,68,0.2)' : appTheme.accent,
                color: isInstalled ? '#f87171' : '#000', fontWeight: 800, fontSize: 12.5, cursor: 'pointer',
              }}
            >
              {isInstalled ? 'Удалить набор' : 'Добавить себе +'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
