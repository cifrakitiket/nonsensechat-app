import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onValue, push, ref, set } from 'firebase/database';
import {
  Clock,
  Delete,
  Minimize2,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import { rtdb } from '@/services/firebase';
import { useApp } from '@/context/AppContext';
import {
  EMOJI_CATEGORIES,
  EMOJI_KEYWORDS,
  FALLBACK_GIFS,
  GIPHY_API_KEY,
} from '@/constants/catalogs';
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

interface GifItem {
  id: string;
  previewUrl: string;
  sendUrl: string;
  title?: string;
}

export interface EmojiStickerDrawerProps {
  docked: boolean;
  onToggleDock: () => void;
  onSelectEmoji: (emoji: string) => void;
  onBackspace: () => void;
  onSelectSticker: (url: string, emoji?: string) => void;
  onSelectCustomEmoji: (token: string) => void;
  onSelectGif: (gifUrl: string) => void;
  onPreviewSticker?: (url: string) => void;
  onClose: () => void;
}

const GIF_QUICK_TAGS: Array<{ label: string; query: string }> = [
  { label: '🔥 Тренды', query: '' },
  { label: '😂 Мемы', query: 'meme funny' },
  { label: '🐱 Коты', query: 'cat' },
  { label: '❤️ Любовь', query: 'love heart' },
  { label: '👍 Ок', query: 'thumbs up agree' },
  { label: '🤯 Шок', query: 'mind blown wow' },
  { label: '🎮 Игры', query: 'gaming' },
];

const QUICK_FILTER_EMOJIS = ['❤️', '👍', '👎', '🎉', '😀'];

export const EmojiStickerDrawer: React.FC<EmojiStickerDrawerProps> = ({
  docked,
  onToggleDock,
  onSelectEmoji,
  onBackspace,
  onSelectSticker,
  onSelectCustomEmoji,
  onSelectGif,
  onPreviewSticker,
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
    recentMixedEmojis,
    pushRecentCustomEmoji,
    pushRecentEmoji,
    recentGifs,
    pushRecentGif,
    customEmojiMap,
    toggleFavoriteSticker,
    pushRecentSticker,
    showToast,
  } = useApp();

  const [mode, setMode] = useState<'emoji' | 'stickers' | 'gif'>('emoji');
  const [emojiSearch, setEmojiSearch] = useState('');
  const [stickerSearch, setStickerSearch] = useState('');
  const [activeEmojiSec, setActiveEmojiSec] = useState('recent');
  const [activeStickerSec, setActiveStickerSec] = useState('recent');

  const [packs, setPacks] = useState<StickerPack[]>([]);
  const [emojiPacks, setEmojiPacks] = useState<CustomEmojiPack[]>([]);

  const [gifQuery, setGifQuery] = useState('');
  const [gifs, setGifs] = useState<GifItem[]>(() =>
    FALLBACK_GIFS.map((url, idx) => ({ id: `fb_${idx}`, previewUrl: url, sendUrl: url }))
  );
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState('');

  const [builderKind, setBuilderKind] = useState<'sticker' | 'custom' | null>(null);
  const [packTitle, setPackTitle] = useState('');
  const [packPhotos, setPackPhotos] = useState<string[]>([]);
  const [savingPack, setSavingPack] = useState(false);

  const emojiScrollRef = useRef<HTMLDivElement | null>(null);
  const stickerScrollRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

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
            id: pid,
            title: raw.title || 'Стикеры',
            ownerUid: raw.ownerUid,
            isPublic: !!raw.isPublic,
            isBuiltin: !!raw.isBuiltin,
            stickers,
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
            id: pid,
            title: raw.title || 'Эмодзи',
            ownerUid: raw.ownerUid,
            isPublic: !!raw.isPublic,
            isBuiltin: !!raw.isBuiltin,
            items,
          });
        }
      });
      setEmojiPacks(list);
    });
    return () => unsub();
  }, []);

  // GIPHY API (Tenor v1 was deprecated with HTTP 403)
  const fetchGifs = async (q: string) => {
    setGifLoading(true);
    setGifError('');
    try {
      const cleanQ = q.trim();
      const params = new URLSearchParams({
        api_key: GIPHY_API_KEY,
        limit: '30',
        rating: 'pg-13',
        lang: 'ru',
        bundle: 'messaging_non_clips',
      });
      if (cleanQ) params.set('q', cleanQ);
      const base = cleanQ
        ? 'https://api.giphy.com/v1/gifs/search'
        : 'https://api.giphy.com/v1/gifs/trending';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${base}?${params.toString()}`, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const parsed: GifItem[] = (Array.isArray(data?.data) ? data.data : [])
        .map((g: any) => {
          const preview =
            g?.images?.fixed_width_small?.url ||
            g?.images?.fixed_width?.url ||
            g?.images?.downsized?.url ||
            g?.images?.original?.url ||
            '';
          const sendUrl =
            g?.images?.fixed_width?.url ||
            g?.images?.downsized?.url ||
            g?.images?.original?.url ||
            preview;
          return preview ? { id: String(g.id || preview), previewUrl: preview, sendUrl, title: g.title || '' } : null;
        })
        .filter(Boolean) as GifItem[];

      if (parsed.length > 0) {
        setGifs(parsed);
      } else if (!cleanQ) {
        setGifs(FALLBACK_GIFS.map((url, idx) => ({ id: `fb_${idx}`, previewUrl: url, sendUrl: url })));
      } else {
        setGifs([]);
      }
    } catch (e: any) {
      setGifError('Не удалось загрузить GIF онлайн — показаны сохранённые');
      setGifs(FALLBACK_GIFS.map((url, idx) => ({ id: `fb_${idx}`, previewUrl: url, sendUrl: url })));
    } finally {
      setGifLoading(false);
    }
  };

  useEffect(() => {
    if (mode !== 'gif') return;
    const t = setTimeout(() => {
      fetchGifs(gifQuery);
    }, gifQuery ? 300 : 0);
    return () => clearTimeout(t);
  }, [mode, gifQuery]);

  // STRICT PRIVACY: own, built-in/public, or explicitly installed packs ONLY
  const accessibleStickerPacks = useMemo(
    () =>
      packs.filter(
        (p) => p.isPublic || p.isBuiltin || (me?.uid && p.ownerUid === me.uid) || installedPackIds.includes(p.id)
      ),
    [packs, installedPackIds, me?.uid]
  );

  const accessibleEmojiPacks = useMemo(
    () =>
      emojiPacks.filter(
        (p) => p.isPublic || p.isBuiltin || (me?.uid && p.ownerUid === me.uid) || installedEmojiPackIds.includes(p.id)
      ),
    [emojiPacks, installedEmojiPackIds, me?.uid]
  );

  const resolvedRecentMixed = useMemo(() => {
    const tokens = recentMixedEmojis.length > 0 ? recentMixedEmojis : recentCustomEmojis;
    const out: Array<{ key: string; kind: 'custom' | 'unicode'; value: string; url?: string }> = [];
    const seen = new Set<string>();
    tokens.forEach((tok) => {
      if (!tok || seen.has(tok)) return;
      const m = tok.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
      if (m) {
        const url = customEmojiMap[`${m[1]}:${m[2]}`];
        if (url) {
          seen.add(tok);
          out.push({ key: tok, kind: 'custom', value: tok, url });
        }
      } else {
        seen.add(tok);
        out.push({ key: tok, kind: 'unicode', value: tok });
      }
    });
    return out;
  }, [recentMixedEmojis, recentCustomEmojis, customEmojiMap]);

  const normalizedEmojiQ = emojiSearch.trim().toLowerCase();
  const filteredEmojiData = useMemo(() => {
    if (!normalizedEmojiQ) return null;
    const matchedStandard: string[] = [];
    EMOJI_CATEGORIES.forEach((cat) => {
      const catHit = cat.label.toLowerCase().includes(normalizedEmojiQ);
      cat.items.forEach((em) => {
        const kw = (EMOJI_KEYWORDS[em] || '').toLowerCase();
        if (catHit || em.includes(normalizedEmojiQ) || kw.includes(normalizedEmojiQ)) {
          if (!matchedStandard.includes(em)) matchedStandard.push(em);
        }
      });
    });
    const matchedCustomPacks = accessibleEmojiPacks.filter((p) =>
      p.title.toLowerCase().includes(normalizedEmojiQ)
    );
    return { matchedStandard, matchedCustomPacks };
  }, [normalizedEmojiQ, accessibleEmojiPacks]);

  const normalizedStickerQ = stickerSearch.trim().toLowerCase();
  const filteredStickerPacks = useMemo(() => {
    if (!normalizedStickerQ) return accessibleStickerPacks;
    return accessibleStickerPacks.filter(
      (p) =>
        p.title.toLowerCase().includes(normalizedStickerQ) ||
        p.stickers.some((s) => (s.emoji || '').toLowerCase().includes(normalizedStickerQ))
    );
  }, [accessibleStickerPacks, normalizedStickerQ]);

  const scrollToSection = (key: string, kind: 'emoji' | 'sticker') => {
    const el = sectionRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (kind === 'emoji') setActiveEmojiSec(key);
      else setActiveStickerSec(key);
    }
  };

  const handleEmojiScroll = () => {
    const root = emojiScrollRef.current;
    if (!root) return;
    const keys = [
      'emoji_recent',
      `emoji_cat_${EMOJI_CATEGORIES[0].id}`,
      ...accessibleEmojiPacks.map((p) => `emoji_pack_${p.id}`),
      ...EMOJI_CATEGORIES.slice(1).map((c) => `emoji_cat_${c.id}`),
    ];
    let current = keys[0];
    const scrollTop = root.scrollTop + 48;
    for (const k of keys) {
      const el = sectionRefs.current[k];
      if (el && el.offsetTop <= scrollTop) current = k;
    }
    setActiveEmojiSec(current);
  };

  const handleStickerScroll = () => {
    const root = stickerScrollRef.current;
    if (!root) return;
    const keys = [
      ...(recentStickers.length > 0 ? ['sticker_recent'] : []),
      ...(favoriteStickers.length > 0 ? ['sticker_fav'] : []),
      ...filteredStickerPacks.map((p) => `sticker_pack_${p.id}`),
    ];
    let current = keys[0] || '';
    const scrollTop = root.scrollTop + 48;
    for (const k of keys) {
      const el = sectionRefs.current[k];
      if (el && el.offsetTop <= scrollTop) current = k;
    }
    if (current) setActiveStickerSec(current);
  };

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
        setMode('emoji');
        showToast('Пак эмодзи создан 🎨', 'Добавлен в вашу панель эмодзи', 'success');
        setTimeout(() => scrollToSection(`emoji_pack_${ceRef.key}`, 'emoji'), 220);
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
        setMode('stickers');
        showToast('Приватный стикерпак создан ✨', 'Добавлен в ваши стикеры', 'success');
        setTimeout(() => scrollToSection(`sticker_pack_${pRef.key}`, 'sticker'), 220);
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

  const handlePickStandardEmoji = (em: string) => {
    pushRecentEmoji(em);
    onSelectEmoji(em);
  };

  const handlePickCustomEmoji = (tok: string) => {
    pushRecentCustomEmoji(tok);
    onSelectCustomEmoji(tok);
  };

  const colCount = docked ? 7 : 7;

  return (
    <div
      style={
        docked
          ? {
              width: '100%',
              height: '100%',
              flexShrink: 0,
              background: appTheme.glassStrong,
              borderLeft: `1px solid ${appTheme.border}`,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              position: 'relative',
            }
          : {
              width: 356,
              height: 446,
              background: appTheme.glassStrong,
              border: `1px solid ${appTheme.border}`,
              borderRadius: 16,
              boxShadow: '0 18px 46px rgba(0,0,0,0.58)',
              backdropFilter: 'blur(18px)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              position: 'relative',
            }
      }
    >
      {/* Telegram Desktop Top Header: Эмодзи | Стикеры | GIF + Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          height: 44,
          minHeight: 44,
          padding: '0 6px 0 8px',
          borderBottom: `1px solid ${appTheme.border}`,
          gap: 2,
        }}
      >
        {[
          { k: 'emoji', l: 'Эмодзи' },
          { k: 'stickers', l: 'Стикеры' },
          { k: 'gif', l: 'GIF' },
        ].map((t) => {
          const active = mode === t.k;
          return (
            <button
              type="button"
              key={t.k}
              onClick={() => setMode(t.k as any)}
              style={{
                flex: 1,
                height: '100%',
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: active ? 600 : 500,
                color: active ? appTheme.accent : appTheme.textSub,
                position: 'relative',
                transition: 'color 0.12s ease',
              }}
            >
              {t.l}
              {active && (
                <span
                  style={{
                    position: 'absolute',
                    left: 12,
                    right: 12,
                    bottom: 0,
                    height: 2.5,
                    borderRadius: '2px 2px 0 0',
                    background: appTheme.accent,
                  }}
                />
              )}
            </button>
          );
        })}

        {mode !== 'gif' && (
          <button
            type="button"
            onClick={() => setBuilderKind(mode === 'stickers' ? 'sticker' : 'custom')}
            className="tg-icon-btn"
            title={mode === 'stickers' ? 'Создать стикерпак' : 'Создать кастомный эмодзи-пак'}
            style={{ width: 28, height: 28, color: appTheme.textSub }}
          >
            <Plus size={15} />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleDock}
          className="tg-icon-btn"
          title={docked ? 'Компактный вид' : 'Перейти вправо на всю высоту'}
          style={{ width: 28, height: 28, color: docked ? appTheme.accent : appTheme.textSub }}
        >
          {docked ? <Minimize2 size={14} /> : <PanelRightOpen size={15} />}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="tg-icon-btn"
          title="Закрыть"
          style={{ width: 28, height: 28, color: appTheme.textSub }}
        >
          <X size={15} />
        </button>
      </div>

      {/* MODE 1: UNIFIED EMOJI + RECENT + CUSTOM EMOJI PACKS */}
      {mode === 'emoji' && (
        <>
          {/* Search + Quick icons strip (like Telegram Desktop) */}
          <div style={{ padding: '8px 10px 6px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                padding: '6px 10px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.06)',
              }}
            >
              <Search size={14} color={appTheme.textSub} />
              <input
                type="text"
                placeholder="Поиск"
                value={emojiSearch}
                onChange={(e) => setEmojiSearch(e.target.value)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: 'transparent',
                  border: 'none',
                  color: appTheme.text,
                  fontSize: 13,
                }}
              />
              {emojiSearch ? (
                <button
                  type="button"
                  onClick={() => setEmojiSearch('')}
                  style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', display: 'flex' }}
                >
                  <X size={13} />
                </button>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  {QUICK_FILTER_EMOJIS.map((em) => (
                    <button
                      type="button"
                      key={em}
                      onClick={() => handlePickStandardEmoji(em)}
                      title={`Вставить ${em}`}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: 14.5,
                        lineHeight: 1,
                        padding: '1px 2px',
                        opacity: 0.85,
                      }}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Unified Single-Window Scrollable Area */}
          <div
            ref={emojiScrollRef}
            onScroll={handleEmojiScroll}
            style={{ flex: 1, overflowY: 'auto', padding: '2px 10px 10px' }}
          >
            {filteredEmojiData ? (
              <div>
                {filteredEmojiData.matchedCustomPacks.map((ep) => (
                  <div key={ep.id} style={{ marginBottom: 10 }}>
                    <div style={{ color: appTheme.textSub, fontSize: 12, fontWeight: 600, padding: '6px 2px' }}>
                      {ep.title}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colCount}, 1fr)`, gap: 4 }}>
                      {ep.items.map((it) => {
                        const tok = `[ce:${ep.id}:${it.id}]`;
                        return (
                          <button
                            type="button"
                            key={it.id}
                            onClick={() => handlePickCustomEmoji(tok)}
                            style={{
                              height: 40, borderRadius: 8, border: 'none', background: 'transparent',
                              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}
                          >
                            <img src={it.url} alt="" loading="lazy" style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover' }} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {filteredEmojiData.matchedStandard.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colCount}, 1fr)`, gap: 2 }}>
                    {filteredEmojiData.matchedStandard.map((em, idx) => (
                      <button
                        type="button"
                        key={`${em}_${idx}`}
                        onClick={() => handlePickStandardEmoji(em)}
                        style={{
                          height: 40, fontSize: 24, border: 'none', borderRadius: 8,
                          background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
                {filteredEmojiData.matchedCustomPacks.length === 0 && filteredEmojiData.matchedStandard.length === 0 && (
                  <div style={{ textAlign: 'center', padding: 34, color: appTheme.textSub, fontSize: 13 }}>
                    Ничего не найдено
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Section 1: Recent (mixing Custom Emojis + Standard Emojis cleanly!) */}
                <div
                  ref={(el) => { sectionRefs.current['emoji_recent'] = el; }}
                  style={{ marginBottom: 10 }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colCount}, 1fr)`, gap: 3 }}>
                    {resolvedRecentMixed.map((entry) =>
                      entry.kind === 'custom' ? (
                        <button
                          type="button"
                          key={entry.key}
                          onClick={() => handlePickCustomEmoji(entry.value)}
                          style={{
                            height: 40, borderRadius: 8, border: 'none', background: 'transparent',
                            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}
                        >
                          <img src={entry.url} alt="" style={{ width: 31, height: 31, borderRadius: 6, objectFit: 'cover' }} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          key={entry.key}
                          onClick={() => handlePickStandardEmoji(entry.value)}
                          style={{
                            height: 40, fontSize: 24, border: 'none', borderRadius: 8,
                            background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}
                        >
                          {entry.value}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Section 2: Smileys & People (first standard category matching TG screenshot) */}
                {(() => {
                  const firstCat = EMOJI_CATEGORIES[0];
                  return (
                    <div
                      key={firstCat.id}
                      ref={(el) => { sectionRefs.current[`emoji_cat_${firstCat.id}`] = el; }}
                      style={{ marginBottom: 12 }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 2px 6px' }}>
                        <span style={{ color: appTheme.textSub, fontSize: 12.5, fontWeight: 600 }}>{firstCat.label}</span>
                        <button
                          type="button"
                          onClick={() => setBuilderKind('custom')}
                          title="Создать приватный кастомный пак"
                          style={{ background: 'transparent', border: 'none', color: appTheme.textSub, fontSize: 11.5, cursor: 'pointer' }}
                        >
                          + Пак
                        </button>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colCount}, 1fr)`, gap: 2 }}>
                        {firstCat.items.map((em, idx) => (
                          <button
                            type="button"
                            key={`${firstCat.id}_${idx}`}
                            onClick={() => handlePickStandardEmoji(em)}
                            style={{
                              height: 40, fontSize: 24, border: 'none', borderRadius: 8,
                              background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Section 3: Accessible Custom Emoji Packs (Inline inside same window!) */}
                {accessibleEmojiPacks.map((ep) => (
                  <div
                    key={ep.id}
                    ref={(el) => { sectionRefs.current[`emoji_pack_${ep.id}`] = el; }}
                    style={{ marginBottom: 12 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '5px 2px 6px' }}>
                      <span style={{ color: appTheme.textSub, fontSize: 12.5, fontWeight: 600 }}>{ep.title}</span>
                      <span style={{ color: appTheme.textSub, fontSize: 11, opacity: 0.7 }}>{ep.items.length}</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colCount}, 1fr)`, gap: 3 }}>
                      {ep.items.map((it) => {
                        const tok = `[ce:${ep.id}:${it.id}]`;
                        return (
                          <button
                            type="button"
                            key={it.id}
                            onClick={() => handlePickCustomEmoji(tok)}
                            style={{
                              height: 40, borderRadius: 8, border: 'none', background: 'rgba(255,255,255,0.03)',
                              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}
                          >
                            <img src={it.url} alt="" loading="lazy" style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover' }} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {/* Section 4: Remaining Standard Emoji Categories */}
                {EMOJI_CATEGORIES.slice(1).map((cat) => (
                  <div
                    key={cat.id}
                    ref={(el) => { sectionRefs.current[`emoji_cat_${cat.id}`] = el; }}
                    style={{ marginBottom: 12 }}
                  >
                    <div style={{ color: appTheme.textSub, fontSize: 12.5, fontWeight: 600, padding: '5px 2px 6px' }}>
                      {cat.label}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colCount}, 1fr)`, gap: 2 }}>
                      {cat.items.map((em, idx) => (
                        <button
                          type="button"
                          key={`${cat.id}_${idx}`}
                          onClick={() => handlePickStandardEmoji(em)}
                          style={{
                            height: 40, fontSize: 24, border: 'none', borderRadius: 8,
                            background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          {/* Bottom Telegram Sticky Category & Custom Pack Thumbnails Rail */}
          <div
            style={{
              height: 40,
              minHeight: 40,
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              padding: '0 6px',
              borderTop: `1px solid ${appTheme.border}`,
              background: appTheme.glass,
            }}
          >
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 2, overflowX: 'auto', scrollbarWidth: 'none' }}>
              <button
                type="button"
                onClick={() => scrollToSection('emoji_recent', 'emoji')}
                title="Недавние"
                style={{
                  minWidth: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                  background: activeEmojiSec === 'emoji_recent' ? appTheme.accentSoft : 'transparent',
                  color: activeEmojiSec === 'emoji_recent' ? appTheme.accent : appTheme.textSub,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}
              >
                <Clock size={15} />
              </button>
              {EMOJI_CATEGORIES.slice(0, 1).map((cat) => {
                const k = `emoji_cat_${cat.id}`;
                return (
                  <button
                    type="button"
                    key={k}
                    onClick={() => scrollToSection(k, 'emoji')}
                    title={cat.label}
                    style={{
                      minWidth: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 16,
                      background: activeEmojiSec === k ? appTheme.accentSoft : 'transparent',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    }}
                  >
                    {cat.icon}
                  </button>
                );
              })}
              {accessibleEmojiPacks.map((ep) => {
                const k = `emoji_pack_${ep.id}`;
                const thumb = ep.items[0]?.url;
                return (
                  <button
                    type="button"
                    key={ep.id}
                    onClick={() => scrollToSection(k, 'emoji')}
                    title={ep.title}
                    style={{
                      minWidth: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer', padding: 3,
                      background: activeEmojiSec === k ? appTheme.accentSoft : 'transparent',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    }}
                  >
                    {thumb ? (
                      <img src={thumb} alt="" style={{ width: 22, height: 22, borderRadius: 5, objectFit: 'cover' }} />
                    ) : (
                      <span style={{ fontSize: 13 }}>🎨</span>
                    )}
                  </button>
                );
              })}
              {EMOJI_CATEGORIES.slice(1).map((cat) => {
                const k = `emoji_cat_${cat.id}`;
                return (
                  <button
                    type="button"
                    key={k}
                    onClick={() => scrollToSection(k, 'emoji')}
                    title={cat.label}
                    style={{
                      minWidth: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 16,
                      background: activeEmojiSec === k ? appTheme.accentSoft : 'transparent',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    }}
                  >
                    {cat.icon}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onBackspace}
              title="Удалить символ"
              className="tg-icon-btn"
              style={{ width: 30, height: 30, color: appTheme.textSub, flexShrink: 0 }}
            >
              <Delete size={15} />
            </button>
          </div>
        </>
      )}

      {/* MODE 2: UNIFIED STICKERS IN ONE WINDOW + RECENT + PACK BAR */}
      {mode === 'stickers' && (
        <>
          <div style={{ padding: '8px 10px 6px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                padding: '6px 10px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.06)',
              }}
            >
              <Search size={14} color={appTheme.textSub} />
              <input
                type="text"
                placeholder="Поиск стикеров..."
                value={stickerSearch}
                onChange={(e) => setStickerSearch(e.target.value)}
                style={{ flex: 1, background: 'transparent', border: 'none', color: appTheme.text, fontSize: 13 }}
              />
              {stickerSearch && (
                <button
                  type="button"
                  onClick={() => setStickerSearch('')}
                  style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', display: 'flex' }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div
            ref={stickerScrollRef}
            onScroll={handleStickerScroll}
            style={{ flex: 1, overflowY: 'auto', padding: '2px 10px 10px' }}
          >
            {recentStickers.length > 0 && !normalizedStickerQ && (
              <div ref={(el) => { sectionRefs.current['sticker_recent'] = el; }} style={{ marginBottom: 12 }}>
                <div style={{ color: appTheme.textSub, fontSize: 12.5, fontWeight: 600, padding: '4px 2px 6px' }}>
                  Недавние
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                  {recentStickers.slice(0, 12).map((u, idx) => (
                    <button
                      type="button"
                      key={`rec_st_${idx}`}
                      onClick={() => { pushRecentSticker(u); onSelectSticker(u); }}
                      onContextMenu={(e) => { e.preventDefault(); onPreviewSticker?.(u); }}
                      style={{
                        height: 68, borderRadius: 10, border: 'none', background: 'rgba(255,255,255,0.03)',
                        cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}
                    >
                      <img src={u} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {favoriteStickers.length > 0 && !normalizedStickerQ && (
              <div ref={(el) => { sectionRefs.current['sticker_fav'] = el; }} style={{ marginBottom: 12 }}>
                <div style={{ color: appTheme.textSub, fontSize: 12.5, fontWeight: 600, padding: '4px 2px 6px' }}>
                  Избранные
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                  {favoriteStickers.map((u, idx) => (
                    <div key={`fav_st_${idx}`} style={{ position: 'relative' }}>
                      <button
                        type="button"
                        onClick={() => { pushRecentSticker(u); onSelectSticker(u); }}
                        onContextMenu={(e) => { e.preventDefault(); onPreviewSticker?.(u); }}
                        style={{
                          width: '100%', height: 68, borderRadius: 10, border: 'none', background: 'rgba(255,255,255,0.03)',
                          cursor: 'pointer', padding: 4,
                        }}
                      >
                        <img src={u} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); toggleFavoriteSticker(u); }}
                        title="Убрать из избранного"
                        style={{ position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.55)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Star size={10} color="#fbbf24" fill="#fbbf24" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {filteredStickerPacks.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 30, color: appTheme.textSub, fontSize: 12.5 }}>
                Стикерпаки не найдены — нажмите «+» сверху, чтобы создать приватный стикерпак ✨
              </div>
            ) : (
              filteredStickerPacks.map((pk) => (
                <div
                  key={pk.id}
                  ref={(el) => { sectionRefs.current[`sticker_pack_${pk.id}`] = el; }}
                  style={{ marginBottom: 12 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 2px 6px' }}>
                    <span style={{ color: appTheme.textSub, fontSize: 12.5, fontWeight: 600 }}>{pk.title}</span>
                    <span style={{ color: appTheme.textSub, fontSize: 11, opacity: 0.7 }}>{pk.stickers.length}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                    {pk.stickers.map((st, idx) => {
                      const fav = favoriteStickers.includes(st.url);
                      return (
                        <div key={`${pk.id}_${idx}`} style={{ position: 'relative' }}>
                          <button
                            type="button"
                            onClick={() => { pushRecentSticker(st.url); onSelectSticker(st.url, st.emoji); }}
                            onContextMenu={(e) => { e.preventDefault(); onPreviewSticker?.(st.url); }}
                            style={{
                              width: '100%', height: 68, borderRadius: 10, border: 'none',
                              background: 'rgba(255,255,255,0.03)', cursor: 'pointer', padding: 4,
                            }}
                          >
                            <img src={st.url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); toggleFavoriteSticker(st.url); }}
                            title={fav ? 'Убрать из избранного' : 'В избранное'}
                            style={{
                              position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: '50%',
                              border: 'none', background: fav ? 'rgba(0,0,0,0.65)' : 'rgba(0,0,0,0.3)',
                              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                              opacity: fav ? 1 : 0.55,
                            }}
                          >
                            <Star size={10} color={fav ? '#fbbf24' : '#fff'} fill={fav ? '#fbbf24' : 'none'} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Bottom Sticker Pack Jump Strip */}
          <div
            style={{
              height: 40,
              minHeight: 40,
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              padding: '0 6px',
              borderTop: `1px solid ${appTheme.border}`,
              background: appTheme.glass,
            }}
          >
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 3, overflowX: 'auto', scrollbarWidth: 'none' }}>
              {recentStickers.length > 0 && (
                <button
                  type="button"
                  onClick={() => scrollToSection('sticker_recent', 'sticker')}
                  title="Недавние"
                  style={{
                    minWidth: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                    background: activeStickerSec === 'sticker_recent' ? appTheme.accentSoft : 'transparent',
                    color: activeStickerSec === 'sticker_recent' ? appTheme.accent : appTheme.textSub,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}
                >
                  <Clock size={15} />
                </button>
              )}
              {favoriteStickers.length > 0 && (
                <button
                  type="button"
                  onClick={() => scrollToSection('sticker_fav', 'sticker')}
                  title="Избранные"
                  style={{
                    minWidth: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                    background: activeStickerSec === 'sticker_fav' ? appTheme.accentSoft : 'transparent',
                    color: activeStickerSec === 'sticker_fav' ? appTheme.accent : appTheme.textSub,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}
                >
                  <Star size={14} />
                </button>
              )}
              {filteredStickerPacks.map((pk) => {
                const k = `sticker_pack_${pk.id}`;
                return (
                  <button
                    type="button"
                    key={pk.id}
                    onClick={() => scrollToSection(k, 'sticker')}
                    title={pk.title}
                    style={{
                      minWidth: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer', padding: 3,
                      background: activeStickerSec === k ? appTheme.accentSoft : 'transparent',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    }}
                  >
                    <img src={pk.stickers[0]?.url} alt="" style={{ width: 22, height: 22, objectFit: 'contain' }} />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setBuilderKind('sticker')}
              title="Создать приватный стикерпак"
              className="tg-icon-btn"
              style={{ width: 30, height: 30, color: appTheme.accent, flexShrink: 0 }}
            >
              <Plus size={16} />
            </button>
          </div>
        </>
      )}

      {/* MODE 3: FIXED GIPHY GIF PICKER (RECENT + SEARCH + TRENDING GRID) */}
      {mode === 'gif' && (
        <>
          <div style={{ padding: '8px 10px 4px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                padding: '6px 10px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.06)',
              }}
            >
              <Search size={14} color={appTheme.textSub} />
              <input
                type="text"
                placeholder="Поиск GIF в GIPHY..."
                value={gifQuery}
                onChange={(e) => setGifQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchGifs(gifQuery)}
                style={{ flex: 1, background: 'transparent', border: 'none', color: appTheme.text, fontSize: 13 }}
              />
              {gifQuery ? (
                <button
                  type="button"
                  onClick={() => setGifQuery('')}
                  style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', display: 'flex' }}
                >
                  <X size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fetchGifs(gifQuery)}
                  title="Обновить тренды GIF"
                  style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer', display: 'flex' }}
                >
                  <RefreshCw size={13} />
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 4, overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: 2 }}>
              {GIF_QUICK_TAGS.map((tag) => {
                const active = gifQuery.trim().toLowerCase() === tag.query.toLowerCase();
                return (
                  <button
                    type="button"
                    key={tag.label}
                    onClick={() => setGifQuery(tag.query)}
                    style={{
                      padding: '3px 9px',
                      borderRadius: 999,
                      border: 'none',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      fontSize: 11.5,
                      fontWeight: 600,
                      background: active ? appTheme.accentSoft : 'rgba(255,255,255,0.05)',
                      color: active ? appTheme.accent : appTheme.textSub,
                    }}
                  >
                    {tag.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '4px 10px 10px' }}>
            {gifError && (
              <div style={{ color: '#fbbf24', fontSize: 11, marginBottom: 6 }}>{gifError}</div>
            )}

            {recentGifs.length > 0 && !gifQuery.trim() && (
              <div style={{ marginBottom: 10 }}>
                <div style={{ color: appTheme.textSub, fontSize: 12, fontWeight: 600, marginBottom: 5 }}>
                  Недавние GIF
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                  {recentGifs.slice(0, 9).map((url, idx) => (
                    <button
                      type="button"
                      key={`rec_gif_${idx}`}
                      onClick={() => {
                        pushRecentGif(url);
                        onSelectGif(url);
                      }}
                      style={{
                        height: 74, borderRadius: 8, border: 'none', overflow: 'hidden',
                        cursor: 'pointer', padding: 0, background: 'rgba(255,255,255,0.04)',
                      }}
                    >
                      <img src={url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div style={{ color: appTheme.textSub, fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
              {gifQuery.trim() ? `Результаты: «${gifQuery.trim()}»` : 'Популярные GIF'}
            </div>

            {gifLoading && gifs.length === 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} style={{ height: 96, borderRadius: 8, background: 'rgba(255,255,255,0.06)' }} />
                ))}
              </div>
            ) : gifs.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 30, color: appTheme.textSub, fontSize: 12.5 }}>
                По этому запросу GIF не найдены
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
                {gifs.map((g) => (
                  <button
                    type="button"
                    key={g.id}
                    onClick={() => {
                      pushRecentGif(g.sendUrl);
                      onSelectGif(g.sendUrl);
                    }}
                    title={g.title || 'Отправить GIF'}
                    style={{
                      height: 98, borderRadius: 8, border: 'none', overflow: 'hidden',
                      cursor: 'pointer', padding: 0, background: 'rgba(0,0,0,0.28)', position: 'relative',
                    }}
                  >
                    <img
                      src={g.previewUrl}
                      alt={g.title || 'GIF'}
                      loading="lazy"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Create Private Pack Overlay */}
      {builderKind && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: appTheme.glassStrong,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            zIndex: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ color: appTheme.text, fontWeight: 700, fontSize: 13.5 }}>
              {builderKind === 'custom' ? '🎨 Приватный пак эмодзи' : '✨ Приватный стикерпак'}
            </span>
            <button
              type="button"
              onClick={() => setBuilderKind(null)}
              style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}
            >
              <X size={16} />
            </button>
          </div>
          <input
            type="text"
            placeholder="Название набора"
            value={packTitle}
            onChange={(e) => setPackTitle(e.target.value)}
            style={{
              padding: '8px 10px',
              borderRadius: 9,
              background: appTheme.glassInput,
              border: `1px solid ${appTheme.border}`,
              color: appTheme.text,
              fontSize: 12.5,
            }}
          />
          <label
            style={{
              padding: '8px 10px',
              borderRadius: 9,
              border: `1px dashed ${appTheme.accent}`,
              color: appTheme.accent,
              fontSize: 12,
              fontWeight: 700,
              textAlign: 'center',
              cursor: 'pointer',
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
              padding: 9,
              borderRadius: 10,
              border: 'none',
              background: appTheme.accent,
              color: '#0e1621',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {savingPack ? 'Обработка через Python Pillow...' : 'Сохранить набор'}
          </button>
        </div>
      )}
    </div>
  );
};
