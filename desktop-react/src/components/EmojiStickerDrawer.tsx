import React, { useEffect, useMemo, useState } from 'react';
import { onValue, push, ref, set } from 'firebase/database';
import { Delete, Plus, Search, Star, X } from 'lucide-react';
import { rtdb } from '@/services/firebase';
import { useApp } from '@/context/AppContext';
import { EMOJI_CATEGORIES, FALLBACK_GIFS } from '@/constants/catalogs';
import { desktopBridge } from '@/services/desktopBridge';
import { fileToDataUrl, toArray } from '@/utils/formatters';

interface StickerPack {
  id: string;
  title: string;
  ownerUid?: string;
  isPublic?: boolean;
  isBuiltin?: boolean;
  stickers: Array<{ url: string; emoji?: string }>;
}

interface CustomEmojiPack {
  id: string;
  title: string;
  ownerUid?: string;
  isPublic?: boolean;
  isBuiltin?: boolean;
  items: Array<{ id: string; url: string }>;
}

interface EmojiStickerDrawerProps {
  onSelectEmoji: (emoji: string) => void;
  onBackspace: () => void;
  onSelectSticker: (url: string, emoji?: string) => void;
  onSelectCustomEmoji: (token: string) => void;
  onSelectGif: (gifUrl: string) => void;
  onClose: () => void;
}

export const EmojiStickerDrawer: React.FC<EmojiStickerDrawerProps> = ({
  onSelectEmoji,
  onBackspace,
  onSelectSticker,
  onSelectCustomEmoji,
  onSelectGif,
  onClose,
}) => {
  const {
    me,
    appTheme,
    favoriteStickers,
    recentStickers,
    installedPackIds,
    toggleInstallStickerPack,
    installedEmojiPackIds,
    toggleInstallEmojiPack,
    recentCustomEmojis,
    pushRecentCustomEmoji,
    customEmojiMap,
    toggleFavoriteSticker,
    pushRecentSticker,
    showToast,
  } = useApp();

  const [mode, setMode] = useState<'emoji' | 'custom' | 'stickers' | 'gif'>('emoji');
  const [catId, setCatId] = useState('popular');
  const [packs, setPacks] = useState<StickerPack[]>([]);
  const [selectedPackId, setSelectedPackId] = useState('');
  const [emojiPacks, setEmojiPacks] = useState<CustomEmojiPack[]>([]);
  const [selectedEmojiPackId, setSelectedEmojiPackId] = useState('');
  const [gifQuery, setGifQuery] = useState('');
  const [gifs, setGifs] = useState<string[]>(FALLBACK_GIFS);
  const [builderKind, setBuilderKind] = useState<'sticker' | 'custom' | null>(null);
  const [packTitle, setPackTitle] = useState('');
  const [packPhotos, setPackPhotos] = useState<string[]>([]);
  const [savingPack, setSavingPack] = useState(false);

  useEffect(() => {
    const unsub = onValue(ref(rtdb, 'sticker_packs'), (snap) => {
      const val = snap.val() || {};
      const list: StickerPack[] = [];
      Object.keys(val).forEach((pid) => {
        const raw = val[pid];
        if (!raw || typeof raw !== 'object') return;
        const stickers = toArray<any>(raw.stickers).filter((s) => s?.url);
        if (stickers.length > 0) {
          list.push({
            id: pid, title: raw.title || 'Стикеры', ownerUid: raw.ownerUid,
            isPublic: !!raw.isPublic, isBuiltin: !!raw.isBuiltin, stickers,
          });
        }
      });
      setPacks(list);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onValue(ref(rtdb, 'custom_emoji_packs'), (snap) => {
      const val = snap.val() || {};
      const list: CustomEmojiPack[] = [];
      Object.keys(val).forEach((pid) => {
        const raw = val[pid];
        if (!raw || typeof raw !== 'object') return;
        const items = toArray<any>(raw.items)
          .filter((s) => s?.url)
          .map((s, idx) => ({ id: s.id !== undefined ? String(s.id) : String(idx), url: s.url }));
        if (items.length > 0) {
          list.push({
            id: pid, title: raw.title || 'Эмодзи', ownerUid: raw.ownerUid,
            isPublic: !!raw.isPublic, isBuiltin: !!raw.isBuiltin, items,
          });
        }
      });
      setEmojiPacks(list);
    });
    return () => unsub();
  }, []);

  const fetchGifs = async (q: string) => {
    try {
      const endpoint = q.trim()
        ? `https://g.tenor.com/v1/search?key=LIVDSRZULELA&q=${encodeURIComponent(q.trim())}&limit=24&media_filter=minimal`
        : 'https://g.tenor.com/v1/trending?key=LIVDSRZULELA&limit=24&media_filter=minimal';
      const res = await fetch(endpoint);
      const data = await res.json();
      if (data?.results) {
        const urls = data.results.map((r: any) => r?.media?.[0]?.tinygif?.url || r?.media?.[0]?.gif?.url).filter(Boolean);
        if (urls.length > 0) setGifs(urls);
      }
    } catch {
      setGifs(FALLBACK_GIFS);
    }
  };

  useEffect(() => {
    if (mode === 'gif') fetchGifs(gifQuery);
  }, [mode]);

  // STRICT PRIVACY: own, built-in/public, or explicitly installed packs ONLY
  const allPacks = useMemo(() => {
    const virtual: StickerPack[] = [];
    if (favoriteStickers.length > 0) {
      virtual.push({ id: '__fav__', title: `⭐ Избранные`, stickers: favoriteStickers.map((u) => ({ url: u })) });
    }
    if (recentStickers.length > 0) {
      virtual.push({ id: '__recent__', title: '🕒 Недавние', stickers: recentStickers.map((u) => ({ url: u })) });
    }
    const visible = packs.filter(
      (p) => p.isPublic || p.isBuiltin || (me?.uid && p.ownerUid === me.uid) || installedPackIds.includes(p.id)
    );
    return [...virtual, ...visible];
  }, [favoriteStickers, recentStickers, packs, installedPackIds, me?.uid]);

  const visibleEmojiPacks = useMemo(() => {
    const virtual: CustomEmojiPack[] = [];
    if (recentCustomEmojis.length > 0) {
      const items = recentCustomEmojis
        .map((tok) => {
          const m = tok.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
          if (!m) return null;
          const url = customEmojiMap[`${m[1]}:${m[2]}`];
          return url ? { id: `${m[1]}:${m[2]}`, url } : null;
        })
        .filter(Boolean) as Array<{ id: string; url: string }>;
      if (items.length > 0) virtual.push({ id: '__ce_recent__', title: '🕒 Недавние', items });
    }
    const ownOrInstalled = emojiPacks.filter(
      (p) => p.isPublic || p.isBuiltin || (me?.uid && p.ownerUid === me.uid) || installedEmojiPackIds.includes(p.id)
    );
    return [...virtual, ...ownOrInstalled];
  }, [recentCustomEmojis, customEmojiMap, emojiPacks, installedEmojiPackIds, me?.uid]);

  const currentCat = EMOJI_CATEGORIES.find((c) => c.id === catId) || EMOJI_CATEGORIES[0];
  const currentPack = allPacks.find((p) => p.id === selectedPackId) || allPacks[0];
  const currentEmojiPack = visibleEmojiPacks.find((p) => p.id === selectedEmojiPackId) || visibleEmojiPacks[0];

  const handleSavePack = async () => {
    if (!packTitle.trim() || packPhotos.length === 0 || savingPack || !builderKind) {
      showToast('Укажите название и выберите картинки', undefined, 'error');
      return;
    }
    setSavingPack(true);
    try {
      const optimizedList = await Promise.all(
        packPhotos.map((p) => desktopBridge.optimizeImage(p, builderKind === 'custom' ? 'custom_emoji' : 'sticker'))
      );
      if (builderKind === 'custom') {
        const ceRef = push(ref(rtdb, 'custom_emoji_packs'));
        await set(ceRef, {
          title: packTitle.trim(),
          ownerUid: me?.uid || '',
          ownerNick: me?.nick || '',
          createdAt: Date.now(),
          isPublic: false,
          items: optimizedList.map((url, idx) => ({ id: String(idx), url })),
        });
        toggleInstallEmojiPack(ceRef.key!);
        setSelectedEmojiPackId(ceRef.key!);
        setMode('custom');
        showToast('Пак эмодзи создан 🎨', 'Виден только вам (и при отправке)', 'success');
      } else {
        const pRef = push(ref(rtdb, 'sticker_packs'));
        await set(pRef, {
          title: packTitle.trim(),
          ownerUid: me?.uid || '',
          ownerNick: me?.nick || '',
          createdAt: Date.now(),
          isPublic: false,
          stickers: optimizedList.map((url) => ({ url, emoji: '✨' })),
        });
        toggleInstallStickerPack(pRef.key!);
        setSelectedPackId(pRef.key!);
        setMode('stickers');
        showToast('Приватный стикерпак создан ✨', 'Виден только вам', 'success');
      }
      setBuilderKind(null);
      setPackTitle('');
      setPackPhotos([]);
    } catch (e: any) {
      showToast('Ошибка', e?.message || 'Не удалось сохранить', 'error');
    } finally {
      setSavingPack(false);
    }
  };

  return (
    <div
      style={{
        width: 348,
        height: 390,
        background: appTheme.glassStrong,
        border: `1px solid ${appTheme.border}`,
        borderRadius: 18,
        boxShadow: '0 18px 42px rgba(0,0,0,0.55)',
        backdropFilter: 'blur(22px)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Top Tabs */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '8px 8px 6px', borderBottom: `1px solid ${appTheme.border}` }}>
        {[
          { k: 'emoji', l: '😀 Эмодзи' },
          { k: 'custom', l: '🎨 Кастом' },
          { k: 'stickers', l: '✨ Стикеры' },
          { k: 'gif', l: '🎬 GIF' },
        ].map((t) => (
          <button
            type="button"
            key={t.k}
            onClick={() => setMode(t.k as any)}
            style={{
              flex: 1, padding: '6px 4px', borderRadius: 10, border: 'none', cursor: 'pointer',
              fontSize: 11.5, fontWeight: 700,
              background: mode === t.k ? appTheme.accentSoft : 'transparent',
              color: mode === t.k ? appTheme.accent : appTheme.textSub,
            }}
          >
            {t.l}
          </button>
        ))}
        <button
          type="button"
          onClick={onClose}
          style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', padding: 4 }}
        >
          <X size={15} />
        </button>
      </div>

      {/* Mode Content */}
      {mode === 'emoji' ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '5px 8px', borderBottom: `1px solid ${appTheme.border}` }}>
            <div style={{ display: 'flex', gap: 4 }}>
              {EMOJI_CATEGORIES.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => setCatId(c.id)}
                  title={c.label}
                  style={{
                    padding: '3px 7px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 15,
                    background: catId === c.id ? appTheme.accentSoft : 'transparent',
                  }}
                >
                  {c.icon}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onBackspace}
              title="Удалить символ"
              style={{ background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: 8, color: appTheme.textSub, padding: '4px 8px', cursor: 'pointer' }}
            >
              <Delete size={14} />
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 4, alignContent: 'start' }}>
            {currentCat.items.map((em, idx) => (
              <button
                type="button"
                key={`${em}_${idx}`}
                onClick={() => onSelectEmoji(em)}
                style={{
                  height: 36, fontSize: 22, border: 'none', borderRadius: 8,
                  background: 'transparent', cursor: 'pointer',
                }}
              >
                {em}
              </button>
            ))}
          </div>
        </>
      ) : mode === 'custom' ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, overflowX: 'auto', padding: '6px 8px', borderBottom: `1px solid ${appTheme.border}` }}>
            <button
              type="button"
              onClick={() => setBuilderKind('custom')}
              style={{
                padding: '4px 9px', borderRadius: 8, border: `1px solid ${appTheme.accent}`,
                background: appTheme.accentSoft, color: appTheme.accent, fontSize: 11, fontWeight: 700,
                cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 3,
              }}
            >
              <Plus size={12} /> Создать
            </button>
            {visibleEmojiPacks.map((ep) => (
              <button
                type="button"
                key={ep.id}
                onClick={() => setSelectedEmojiPackId(ep.id)}
                style={{
                  padding: '4px 9px', borderRadius: 8, border: 'none', cursor: 'pointer', whiteSpace: 'nowrap',
                  fontSize: 11, fontWeight: 700,
                  background: currentEmojiPack?.id === ep.id ? appTheme.accent : 'rgba(255,255,255,0.06)',
                  color: currentEmojiPack?.id === ep.id ? '#000' : appTheme.text,
                }}
              >
                {ep.title}
              </button>
            ))}
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
            {!currentEmojiPack ? (
              <div style={{ textAlign: 'center', padding: 28, color: appTheme.textSub, fontSize: 12 }}>
                У вас пока нет приватных наборов кастомных эмодзи — нажмите «+ Создать» 🎨
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6 }}>
                {currentEmojiPack.items.map((it) => {
                  const tok = currentEmojiPack.id === '__ce_recent__' ? `[ce:${it.id}]` : `[ce:${currentEmojiPack.id}:${it.id}]`;
                  return (
                    <button
                      type="button"
                      key={it.id}
                      onClick={() => {
                        pushRecentCustomEmoji(tok);
                        onSelectCustomEmoji(tok);
                      }}
                      style={{
                        height: 46, borderRadius: 10, border: 'none', background: 'rgba(255,255,255,0.04)',
                        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 4,
                      }}
                    >
                      <img src={it.url} alt="" style={{ width: 34, height: 34, borderRadius: 6, objectFit: 'cover' }} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : mode === 'stickers' ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, overflowX: 'auto', padding: '6px 8px', borderBottom: `1px solid ${appTheme.border}` }}>
            <button
              type="button"
              onClick={() => setBuilderKind('sticker')}
              style={{
                padding: '4px 9px', borderRadius: 8, border: `1px solid ${appTheme.accent}`,
                background: appTheme.accentSoft, color: appTheme.accent, fontSize: 11, fontWeight: 700,
                cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 3,
              }}
            >
              <Plus size={12} /> Создать
            </button>
            {allPacks.map((pk) => (
              <button
                type="button"
                key={pk.id}
                onClick={() => setSelectedPackId(pk.id)}
                style={{
                  padding: '4px 9px', borderRadius: 8, border: 'none', cursor: 'pointer', whiteSpace: 'nowrap',
                  fontSize: 11, fontWeight: 700,
                  background: currentPack?.id === pk.id ? appTheme.accent : 'rgba(255,255,255,0.06)',
                  color: currentPack?.id === pk.id ? '#000' : appTheme.text,
                }}
              >
                {pk.title}
              </button>
            ))}
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
            {!currentPack ? (
              <div style={{ textAlign: 'center', padding: 28, color: appTheme.textSub, fontSize: 12 }}>
                Нет стикерпаков — нажмите «+ Создать» ✨
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                {currentPack.stickers.map((st, idx) => {
                  const fav = favoriteStickers.includes(st.url);
                  return (
                    <button
                      type="button"
                      key={idx}
                      title="ЛКМ — отправить, ПКМ — в избранное"
                      onClick={() => {
                        pushRecentSticker(st.url);
                        onSelectSticker(st.url, st.emoji);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        toggleFavoriteSticker(st.url);
                        showToast(fav ? 'Убрано из избранных' : '⭐ Стикер в избранном!', undefined, 'info');
                      }}
                      style={{
                        position: 'relative', height: 74, borderRadius: 12, border: 'none',
                        background: 'rgba(255,255,255,0.04)', cursor: 'pointer', padding: 4,
                      }}
                    >
                      <img src={st.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      {fav && <Star size={11} fill="#fbbf24" color="#fbbf24" style={{ position: 'absolute', top: 4, right: 4 }} />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, padding: '6px 8px', borderBottom: `1px solid ${appTheme.border}` }}>
            <input
              type="text"
              placeholder="Поиск GIF в Tenor..."
              value={gifQuery}
              onChange={(e) => setGifQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') fetchGifs(gifQuery); }}
              style={{
                flex: 1, padding: '5px 10px', borderRadius: 9, background: appTheme.glassInput,
                border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12,
              }}
            />
            <button
              type="button"
              onClick={() => fetchGifs(gifQuery)}
              style={{ border: 'none', borderRadius: 9, background: appTheme.accent, color: '#000', padding: '0 10px', cursor: 'pointer' }}
            >
              <Search size={13} />
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 8, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {gifs.map((g, idx) => (
              <button
                type="button"
                key={idx}
                onClick={() => onSelectGif(g)}
                style={{ height: 82, borderRadius: 10, border: 'none', overflow: 'hidden', cursor: 'pointer', padding: 0, background: 'rgba(0,0,0,0.25)' }}
              >
                <img src={g} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              </button>
            ))}
          </div>
        </>
      )}

      {/* Create Private Pack Overlay */}
      {builderKind && (
        <div
          style={{
            position: 'absolute', inset: 0, background: appTheme.glassStrong, padding: 14,
            display: 'flex', flexDirection: 'column', gap: 8, zIndex: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 13.5 }}>
              {builderKind === 'custom' ? '🎨 Приватный пак эмодзи (Pillow 128×128)' : '✨ Приватный стикерпак (Pillow 512×512)'}
            </span>
            <button type="button" onClick={() => setBuilderKind(null)} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
              <X size={16} />
            </button>
          </div>
          <input
            type="text"
            placeholder="Название набора"
            value={packTitle}
            onChange={(e) => setPackTitle(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: 9, background: appTheme.glassInput, border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 12.5 }}
          />
          <label
            style={{
              padding: '8px 10px', borderRadius: 9, border: `1px dashed ${appTheme.accent}`,
              color: appTheme.accent, fontSize: 12, fontWeight: 700, textAlign: 'center', cursor: 'pointer',
            }}
          >
            + Выбрать картинки (до 16 шт.)
            <input
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={async (e) => {
                const files = Array.from(e.target.files || []).slice(0, 16);
                const urls = await Promise.all(files.map(fileToDataUrl));
                setPackPhotos((prev) => [...prev, ...urls].slice(0, 16));
              }}
            />
          </label>
          <div style={{ flex: 1, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {packPhotos.map((u, idx) => (
              <div key={idx} style={{ position: 'relative', height: 54, borderRadius: 8, overflow: 'hidden', background: 'rgba(255,255,255,0.06)' }}>
                <img src={u} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={savingPack}
            onClick={handleSavePack}
            style={{
              padding: 9, borderRadius: 10, border: 'none', background: appTheme.accent,
              color: '#000', fontWeight: 800, cursor: 'pointer',
            }}
          >
            {savingPack ? 'Обработка через Python Pillow...' : 'Сохранить набор'}
          </button>
        </div>
      )}
    </div>
  );
};
