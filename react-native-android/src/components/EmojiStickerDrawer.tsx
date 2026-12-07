import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  LayoutAnimation,
  Modal,
  NativeModules,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { onValue, push, ref, set } from 'firebase/database';
import {
  EMOJI_CATEGORIES,
  EMOJI_KEYWORDS,
  FALLBACK_GIFS,
  GIPHY_API_KEY,
} from '../constants/catalogs';
import { pickNativePhotoFromGallery, rtdb, triggerHaptic } from '../services/firebase';
import { useApp } from '../context/AppContext';
import { GlassCard } from './GlassCard';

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
  onSelectCustomEmoji?: (token: string) => void;
  onSelectGif?: (gifUrl: string) => void;
}

const GIF_MOOD_CHIPS = [
  { label: '🔥 Топ', query: '' },
  { label: '😂 Смех', query: 'laugh funny' },
  { label: '🐱 Котики', query: 'cat cute' },
  { label: '❤️ Любовь', query: 'love heart' },
  { label: '👏 Браво', query: 'clap bravo' },
  { label: '😎 Круто', query: 'cool deal with it' },
];

const QUICK_SEARCH_EMOJIS = ['❤️', '👍', '👎', '🎉', '😂', '🔥'];

export const EmojiStickerDrawer: React.FC<EmojiStickerDrawerProps> = ({
  onSelectEmoji,
  onBackspace,
  onSelectSticker,
  onSelectCustomEmoji,
  onSelectGif,
}) => {
  const { height: windowHeight } = useWindowDimensions();
  const {
    me,
    appTheme,
    favoriteStickers,
    recentStickers,
    installedPackIds,
    toggleInstallStickerPack,
    installedEmojiPackIds,
    toggleInstallEmojiPack,
    recentMixedEmojis,
    pushRecentEmoji,
    pushRecentCustomEmoji,
    recentGifs,
    pushRecentGif,
    customEmojiMap,
    toggleFavoriteSticker,
    pushRecentSticker,
    showToast,
  } = useApp();

  const [mode, setMode] = useState<'emoji' | 'stickers' | 'gif'>('emoji');
  const [expanded, setExpanded] = useState(false);

  const [emojiSearch, setEmojiSearch] = useState('');
  const [packs, setPacks] = useState<StickerPack[]>([]);
  const [loadingPacks, setLoadingPacks] = useState(false);
  const [emojiPacks, setEmojiPacks] = useState<CustomEmojiPack[]>([]);
  const [loadingEmojiPacks, setLoadingEmojiPacks] = useState(false);

  // Scroll refs & section Y offsets for bottom pack jump rail
  const emojiScrollRef = useRef<ScrollView>(null);
  const emojiSectionYRef = useRef<Record<string, number>>({});
  const stickerScrollRef = useRef<ScrollView>(null);
  const stickerSectionYRef = useRef<Record<string, number>>({});

  // GIPHY state
  const [gifQuery, setGifQuery] = useState('');
  const [gifs, setGifs] = useState<string[]>(FALLBACK_GIFS);
  const [loadingGifs, setLoadingGifs] = useState(false);

  // Private Sticker Pack / Custom Emoji Pack builder modal
  const [builderKind, setBuilderKind] = useState<'sticker' | 'custom' | null>(null);
  const [packTitle, setPackTitle] = useState('');
  const [packPhotos, setPackPhotos] = useState<string[]>([]);
  const [savingPack, setSavingPack] = useState(false);

  useEffect(() => {
    setLoadingPacks(true);
    const pRef = ref(rtdb, 'sticker_packs');
    const unsub = onValue(
      pRef,
      (snap) => {
        const val = snap.val() || {};
        const list: StickerPack[] = [];
        Object.keys(val).forEach((pid) => {
          const raw = val[pid];
          if (!raw || typeof raw !== 'object') return;
          const stickers = Array.isArray(raw.stickers)
            ? raw.stickers.filter((s: any) => s && s.url)
            : raw.stickers && typeof raw.stickers === 'object'
            ? Object.values(raw.stickers).filter((s: any) => s && s.url)
            : [];
          if (stickers.length > 0) {
            list.push({
              id: pid,
              title: raw.title || 'Стикеры',
              ownerUid: raw.ownerUid,
              isPublic: !!raw.isPublic,
              isBuiltin: !!raw.isBuiltin,
              stickers: stickers as any,
            });
          }
        });
        setPacks(list);
        setLoadingPacks(false);
      },
      () => setLoadingPacks(false)
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    setLoadingEmojiPacks(true);
    const ceRef = ref(rtdb, 'custom_emoji_packs');
    const unsub = onValue(
      ceRef,
      (snap) => {
        const val = snap.val() || {};
        const list: CustomEmojiPack[] = [];
        Object.keys(val).forEach((pid) => {
          const raw = val[pid];
          if (!raw || typeof raw !== 'object') return;
          const itemsRaw = Array.isArray(raw.items)
            ? raw.items
            : raw.items && typeof raw.items === 'object'
            ? Object.values(raw.items)
            : [];
          const items = itemsRaw
            .filter((s: any) => s && s.url)
            .map((s: any, idx: number) => ({
              id: s.id !== undefined ? String(s.id) : String(idx),
              url: s.url,
            }));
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
        setLoadingEmojiPacks(false);
      },
      () => setLoadingEmojiPacks(false)
    );
    return () => unsub();
  }, []);

  const fetchGifs = async (q: string) => {
    setLoadingGifs(true);
    try {
      const clean = q.trim();
      const endpoint = clean
        ? `https://api.giphy.com/v1/gifs/search?api_key=${GIPHY_API_KEY}&q=${encodeURIComponent(clean)}&limit=30&rating=pg-13`
        : `https://api.giphy.com/v1/gifs/trending?api_key=${GIPHY_API_KEY}&limit=30&rating=pg-13`;
      const res = await fetch(endpoint);
      const data = await res.json();
      if (data && Array.isArray(data.data)) {
        const urls = data.data
          .map(
            (g: any) =>
              g?.images?.fixed_height_small?.url ||
              g?.images?.fixed_width?.url ||
              g?.images?.downsized_medium?.url ||
              g?.images?.original?.url
          )
          .filter(Boolean);
        setGifs(urls.length > 0 ? urls : FALLBACK_GIFS);
      } else {
        setGifs(FALLBACK_GIFS);
      }
    } catch (_) {
      setGifs(FALLBACK_GIFS);
    } finally {
      setLoadingGifs(false);
    }
  };

  useEffect(() => {
    if (mode === 'gif') {
      fetchGifs(gifQuery);
    }
  }, [mode]);

  // Strict privacy filter for sticker packs
  const accessibleStickerSections = useMemo(() => {
    const sections: Array<{ id: string; title: string; thumb?: string; icon?: string; stickers: Array<{ url: string; emoji?: string }> }> = [];
    if (recentStickers.length > 0) {
      sections.push({
        id: '__st_recent__',
        title: 'Недавние',
        icon: '🕒',
        stickers: recentStickers.map((u) => ({ url: u })),
      });
    }
    if (favoriteStickers.length > 0) {
      sections.push({
        id: '__st_fav__',
        title: `Избранные (${favoriteStickers.length})`,
        icon: '⭐',
        stickers: favoriteStickers.map((u) => ({ url: u })),
      });
    }
    const visiblePacks = packs.filter(
      (p) =>
        p.isPublic === true ||
        p.isBuiltin === true ||
        (me?.uid && p.ownerUid === me.uid) ||
        installedPackIds.includes(p.id)
    );
    visiblePacks.forEach((p) => {
      sections.push({
        id: p.id,
        title: p.title,
        thumb: p.stickers[0]?.url,
        stickers: p.stickers,
      });
    });
    return sections;
  }, [recentStickers, favoriteStickers, packs, installedPackIds, me?.uid]);

  // Strict privacy filter for custom emoji packs
  const visibleCustomEmojiPacks = useMemo(
    () =>
      emojiPacks.filter(
        (p) =>
          p.isPublic === true ||
          p.isBuiltin === true ||
          (me?.uid && p.ownerUid === me.uid) ||
          installedEmojiPackIds.includes(p.id)
      ),
    [emojiPacks, installedEmojiPackIds, me?.uid]
  );

  // Unified recent emojis (mixed custom [ce:packId:itemId] + standard Unicode emojis)
  const resolvedRecentMixed = useMemo(() => {
    const out: Array<{ kind: 'ce' | 'std'; key: string; val: string; url?: string }> = [];
    recentMixedEmojis.forEach((item, idx) => {
      const m = item.match(/^\[ce:([^:\]]+):([^:\]]+)\]$/);
      if (m) {
        const url = customEmojiMap[`${m[1]}:${m[2]}`];
        if (url) {
          out.push({ kind: 'ce', key: `rec_ce_${idx}`, val: item, url });
        }
      } else if (item) {
        out.push({ kind: 'std', key: `rec_std_${idx}`, val: item });
      }
    });
    return out;
  }, [recentMixedEmojis, customEmojiMap]);

  const fastMatch = (hay: string, needle: string): boolean => {
    const fn = NativeModules.NativeCoreModule?.fastSearchMatchSync;
    if (typeof fn === 'function') {
      try {
        return !!fn(hay, needle);
      } catch (_) {}
    }
    return hay.toLowerCase().includes(needle.toLowerCase());
  };

  const trimmedEmojiSearch = emojiSearch.trim();

  const filteredStandardCategories = useMemo(() => {
    if (!trimmedEmojiSearch) return EMOJI_CATEGORIES;
    return EMOJI_CATEGORIES.map((cat) => ({
      ...cat,
      items: cat.items.filter((em) => {
        const kw = EMOJI_KEYWORDS[em] || '';
        return (
          em.includes(trimmedEmojiSearch) ||
          fastMatch(`${cat.label} ${kw}`, trimmedEmojiSearch)
        );
      }),
    })).filter((c) => c.items.length > 0);
  }, [trimmedEmojiSearch]);

  const filteredCustomPacks = useMemo(() => {
    if (!trimmedEmojiSearch) return visibleCustomEmojiPacks;
    return visibleCustomEmojiPacks.filter((p: CustomEmojiPack) => fastMatch(p.title, trimmedEmojiSearch));
  }, [visibleCustomEmojiPacks, trimmedEmojiSearch]);

  const drawerBodyHeight = expanded
    ? Math.max(360, Math.round(windowHeight * 0.72) - 52)
    : 256;

  const toggleExpand = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    triggerHaptic(6);
    setExpanded((e) => !e);
  };

  const handleAddPackPhoto = async () => {
    try {
      const picked = await pickNativePhotoFromGallery();
      if (picked?.dataUrl) {
        setPackPhotos((prev) => [...prev, picked.dataUrl].slice(0, 16));
      }
    } catch (_) {}
  };

  const handleSavePack = async () => {
    const clean = packTitle.trim();
    if (!clean || packPhotos.length === 0 || savingPack || !builderKind) {
      showToast(
        builderKind === 'custom' ? 'Кастомные эмодзи' : 'Стикерпак',
        'Укажите название и добавьте хотя бы 1 картинку',
        'error'
      );
      return;
    }
    setSavingPack(true);
    try {
      if (builderKind === 'custom') {
        const ceRef = push(ref(rtdb, 'custom_emoji_packs'));
        await set(ceRef, {
          title: clean,
          ownerUid: me?.uid || '',
          ownerNick: me?.nick || '',
          isPublic: false,
          items: packPhotos.map((url, idx) => ({ id: String(idx), url })),
          createdAt: Date.now(),
        });
        if (ceRef.key && !installedEmojiPackIds.includes(ceRef.key)) {
          toggleInstallEmojiPack(ceRef.key);
        }
        setBuilderKind(null);
        setPackTitle('');
        setPackPhotos([]);
        showToast('Набор эмодзи создан 🎨', 'Личный набор: виден только вам и получателям в чате', 'success');
      } else {
        const pRef = push(ref(rtdb, 'sticker_packs'));
        await set(pRef, {
          title: clean,
          ownerUid: me?.uid || '',
          ownerNick: me?.nick || '',
          isPublic: false,
          stickers: packPhotos.map((url) => ({ url, emoji: '✨' })),
          createdAt: Date.now(),
        });
        if (pRef.key && !installedPackIds.includes(pRef.key)) {
          toggleInstallStickerPack(pRef.key);
        }
        setBuilderKind(null);
        setPackTitle('');
        setPackPhotos([]);
        showToast('Личный стикерпак создан ✨', 'Виден только вам и получателям в чате', 'success');
      }
    } catch (e: any) {
      showToast('Ошибка', e?.message || 'Не удалось сохранить набор', 'error');
    } finally {
      setSavingPack(false);
    }
  };

  const scrollEmojiTo = (key: string) => {
    const y = emojiSectionYRef.current[key];
    if (typeof y === 'number') {
      triggerHaptic(5);
      emojiScrollRef.current?.scrollTo({ y, animated: true });
    }
  };

  const scrollStickerTo = (key: string) => {
    const y = stickerSectionYRef.current[key];
    if (typeof y === 'number') {
      triggerHaptic(5);
      stickerScrollRef.current?.scrollTo({ y, animated: true });
    }
  };

  return (
    <View style={{ paddingHorizontal: 8, paddingBottom: 6 }}>
      <GlassCard radius={22} strong style={styles.container}>
        {/* Top Telegram Tabs: Эмодзи | Стикеры | GIF + Actions */}
        <View style={[styles.topRow, { borderBottomColor: appTheme.border }]}>
          <View style={styles.modeTabs}>
            {[
              { k: 'emoji', l: 'Эмодзи' },
              { k: 'stickers', l: 'Стикеры' },
              { k: 'gif', l: 'GIF' },
            ].map((tb) => {
              const act = mode === tb.k;
              return (
                <TouchableOpacity
                  key={tb.k}
                  onPress={() => {
                    triggerHaptic(6);
                    setMode(tb.k as any);
                  }}
                  style={[
                    styles.modeTabBtn,
                    act && { borderBottomWidth: 2.5, borderBottomColor: appTheme.accent },
                  ]}
                >
                  <Text style={[styles.modeText, { color: act ? appTheme.accent : appTheme.textSub }]}>
                    {tb.l}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.topRightActions}>
            {mode !== 'gif' && (
              <TouchableOpacity
                onPress={() => {
                  setPackTitle('');
                  setPackPhotos([]);
                  setBuilderKind(mode === 'stickers' ? 'sticker' : 'custom');
                }}
                style={styles.iconActionBtn}
              >
                <Ionicons name="add-circle-outline" size={19} color={appTheme.accent} />
              </TouchableOpacity>
            )}
            {mode === 'emoji' && (
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic(8);
                  onBackspace();
                }}
                style={styles.iconActionBtn}
              >
                <Ionicons name="backspace-outline" size={19} color={appTheme.text} />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={toggleExpand} style={styles.iconActionBtn}>
              <Ionicons
                name={expanded ? 'contract-outline' : 'expand-outline'}
                size={18}
                color={appTheme.textSub}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Body */}
        <View style={{ height: drawerBodyHeight }}>
          {mode === 'emoji' ? (
            <View style={{ flex: 1 }}>
              {/* Search & Quick Moods */}
              <View style={styles.emojiSearchRow}>
                <View style={[styles.emojiSearchBox, { backgroundColor: appTheme.glassInput }]}>
                  <Ionicons name="search" size={15} color={appTheme.textSub} />
                  <TextInput
                    style={[styles.emojiSearchInput, { color: appTheme.text }]}
                    placeholder="Поиск эмодзи..."
                    placeholderTextColor={appTheme.textSub}
                    value={emojiSearch}
                    onChangeText={setEmojiSearch}
                  />
                  {emojiSearch.length > 0 && (
                    <TouchableOpacity onPress={() => setEmojiSearch('')}>
                      <Ionicons name="close-circle" size={15} color={appTheme.textSub} />
                    </TouchableOpacity>
                  )}
                </View>
                <View style={styles.quickMoods}>
                  {QUICK_SEARCH_EMOJIS.map((em) => (
                    <TouchableOpacity
                      key={em}
                      onPress={() => {
                        triggerHaptic(6);
                        pushRecentEmoji(em);
                        onSelectEmoji(em);
                      }}
                      style={styles.quickMoodBtn}
                    >
                      <Text style={{ fontSize: 16 }}>{em}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Unified Single Scroll: Recent (Mixed) -> Custom Packs -> Standard Categories */}
              <ScrollView
                ref={emojiScrollRef}
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 10 }}
                keyboardShouldPersistTaps="handled"
              >
                {!trimmedEmojiSearch && resolvedRecentMixed.length > 0 && (
                  <View
                    onLayout={(e) => {
                      emojiSectionYRef.current['__recent__'] = e.nativeEvent.layout.y;
                    }}
                  >
                    <Text style={[styles.secTitle, { color: appTheme.textSub }]}>Недавние</Text>
                    <View style={styles.gridWrap8}>
                      {resolvedRecentMixed.map((item) =>
                        item.kind === 'ce' ? (
                          <TouchableOpacity
                            key={item.key}
                            style={styles.emojiCell8}
                            onPress={() => {
                              triggerHaptic(8);
                              pushRecentCustomEmoji(item.val);
                              onSelectCustomEmoji?.(item.val);
                            }}
                          >
                            <Image source={{ uri: item.url }} style={styles.customEmojiImg} />
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            key={item.key}
                            style={styles.emojiCell8}
                            onPress={() => {
                              triggerHaptic(6);
                              pushRecentEmoji(item.val);
                              onSelectEmoji(item.val);
                            }}
                          >
                            <Text style={styles.emojiChar}>{item.val}</Text>
                          </TouchableOpacity>
                        )
                      )}
                    </View>
                  </View>
                )}

                {loadingEmojiPacks ? (
                  <ActivityIndicator size="small" color={appTheme.accent} style={{ marginVertical: 10 }} />
                ) : (
                  filteredCustomPacks.map((pack) => (
                    <View
                      key={pack.id}
                      onLayout={(e) => {
                        emojiSectionYRef.current[`ce_${pack.id}`] = e.nativeEvent.layout.y;
                      }}
                    >
                      <Text style={[styles.secTitle, { color: appTheme.textSub }]}>{pack.title}</Text>
                      <View style={styles.gridWrap8}>
                        {pack.items.map((it) => {
                          const tok = `[ce:${pack.id}:${it.id}]`;
                          return (
                            <TouchableOpacity
                              key={tok}
                              style={styles.emojiCell8}
                              onPress={() => {
                                triggerHaptic(8);
                                pushRecentCustomEmoji(tok);
                                onSelectCustomEmoji?.(tok);
                              }}
                            >
                              <Image source={{ uri: it.url }} style={styles.customEmojiImg} />
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  ))
                )}

                {filteredStandardCategories.map((cat) => (
                  <View
                    key={cat.id}
                    onLayout={(e) => {
                      emojiSectionYRef.current[`std_${cat.id}`] = e.nativeEvent.layout.y;
                    }}
                  >
                    <Text style={[styles.secTitle, { color: appTheme.textSub }]}>{cat.label}</Text>
                    <View style={styles.gridWrap8}>
                      {cat.items.map((em, idx) => (
                        <TouchableOpacity
                          key={`${cat.id}_${idx}`}
                          style={styles.emojiCell8}
                          onPress={() => {
                            triggerHaptic(6);
                            pushRecentEmoji(em);
                            onSelectEmoji(em);
                          }}
                        >
                          <Text style={styles.emojiChar}>{em}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                ))}
              </ScrollView>

              {/* Bottom Telegram Pack & Category Jump Strip */}
              <View style={[styles.bottomRail, { borderTopColor: appTheme.border }]}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.railContent}>
                  {resolvedRecentMixed.length > 0 && (
                    <TouchableOpacity style={styles.railBtn} onPress={() => scrollEmojiTo('__recent__')}>
                      <Text style={{ fontSize: 16 }}>🕒</Text>
                    </TouchableOpacity>
                  )}
                  {EMOJI_CATEGORIES.slice(0, 3).map((cat) => (
                    <TouchableOpacity
                      key={cat.id}
                      style={styles.railBtn}
                      onPress={() => scrollEmojiTo(`std_${cat.id}`)}
                    >
                      <Text style={{ fontSize: 16 }}>{cat.icon}</Text>
                    </TouchableOpacity>
                  ))}
                  {visibleCustomEmojiPacks.map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      style={styles.railBtn}
                      onPress={() => scrollEmojiTo(`ce_${p.id}`)}
                    >
                      {p.items[0]?.url ? (
                        <Image source={{ uri: p.items[0].url }} style={styles.railThumb} />
                      ) : (
                        <Text style={{ fontSize: 15 }}>🎨</Text>
                      )}
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity
                    style={[styles.railBtn, { backgroundColor: appTheme.accentSoft }]}
                    onPress={() => {
                      setPackTitle('');
                      setPackPhotos([]);
                      setBuilderKind('custom');
                    }}
                  >
                    <Text style={{ color: appTheme.accent, fontWeight: '900', fontSize: 15 }}>＋</Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>
            </View>
          ) : mode === 'stickers' ? (
            <View style={{ flex: 1 }}>
              {loadingPacks ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator size="small" color={appTheme.accent} />
                </View>
              ) : accessibleStickerSections.length === 0 ? (
                <View style={styles.centerBox}>
                  <Text style={{ color: appTheme.textSub, fontSize: 12.5, textAlign: 'center', marginBottom: 10 }}>
                    Создайте свой личный стикерпак из фото — он будет виден только вам и получателям в чате!
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      setPackTitle('');
                      setPackPhotos([]);
                      setBuilderKind('sticker');
                    }}
                    style={[styles.packPill, { borderColor: appTheme.accent, backgroundColor: appTheme.accentSoft }]}
                  >
                    <Text style={{ color: appTheme.accent, fontWeight: '800', fontSize: 12.5 }}>＋ Создать стикерпак</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  <ScrollView
                    ref={stickerScrollRef}
                    style={{ flex: 1 }}
                    contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 10 }}
                  >
                    {accessibleStickerSections.map((sec) => (
                      <View
                        key={sec.id}
                        onLayout={(e) => {
                          stickerSectionYRef.current[sec.id] = e.nativeEvent.layout.y;
                        }}
                      >
                        <Text style={[styles.secTitle, { color: appTheme.textSub }]}>{sec.title}</Text>
                        <View style={styles.gridWrap4}>
                          {sec.stickers.map((item, idx) => {
                            const isFav = favoriteStickers.includes(item.url);
                            return (
                              <TouchableOpacity
                                key={`${sec.id}_${idx}`}
                                style={styles.stickerCell}
                                onPress={() => {
                                  triggerHaptic(12);
                                  pushRecentSticker(item.url);
                                  onSelectSticker(item.url, item.emoji);
                                }}
                                onLongPress={() => {
                                  toggleFavoriteSticker(item.url);
                                  showToast(
                                    isFav ? 'Убрано из избранных' : '⭐ Стикер в избранном!',
                                    'Долгое нажатие переключает избранное',
                                    'info'
                                  );
                                }}
                              >
                                <Image source={{ uri: item.url }} style={styles.stickerImg} resizeMode="contain" />
                                {isFav && <Text style={styles.favStar}>⭐</Text>}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    ))}
                  </ScrollView>

                  <View style={[styles.bottomRail, { borderTopColor: appTheme.border }]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.railContent}>
                      {accessibleStickerSections.map((sec) => (
                        <TouchableOpacity
                          key={sec.id}
                          style={styles.railBtn}
                          onPress={() => scrollStickerTo(sec.id)}
                        >
                          {sec.thumb ? (
                            <Image source={{ uri: sec.thumb }} style={styles.railThumb} />
                          ) : (
                            <Text style={{ fontSize: 16 }}>{sec.icon || '✨'}</Text>
                          )}
                        </TouchableOpacity>
                      ))}
                      <TouchableOpacity
                        style={[styles.railBtn, { backgroundColor: appTheme.accentSoft }]}
                        onPress={() => {
                          setPackTitle('');
                          setPackPhotos([]);
                          setBuilderKind('sticker');
                        }}
                      >
                        <Text style={{ color: appTheme.accent, fontWeight: '900', fontSize: 15 }}>＋</Text>
                      </TouchableOpacity>
                    </ScrollView>
                  </View>
                </>
              )}
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <View style={styles.gifSearchRow}>
                <TextInput
                  style={[styles.gifInput, { color: appTheme.text, backgroundColor: appTheme.glassInput }]}
                  placeholder="Поиск GIF в GIPHY (cat, meme, dance)..."
                  placeholderTextColor={appTheme.textSub}
                  value={gifQuery}
                  onChangeText={setGifQuery}
                  onSubmitEditing={() => fetchGifs(gifQuery)}
                  returnKeyType="search"
                />
                <TouchableOpacity
                  style={[styles.gifSearchBtn, { backgroundColor: appTheme.accent }]}
                  onPress={() => fetchGifs(gifQuery)}
                >
                  <Ionicons name="search" size={16} color="#000" />
                </TouchableOpacity>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0, maxHeight: 34 }}
                contentContainerStyle={{ paddingHorizontal: 8, gap: 6, alignItems: 'center' }}
              >
                {GIF_MOOD_CHIPS.map((chip) => (
                  <TouchableOpacity
                    key={chip.label}
                    onPress={() => {
                      setGifQuery(chip.query);
                      fetchGifs(chip.query);
                    }}
                    style={[styles.chipBtn, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: appTheme.border }]}
                  >
                    <Text style={{ color: appTheme.text, fontSize: 11.5, fontWeight: '700' }}>{chip.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {loadingGifs ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator size="small" color={appTheme.accent} />
                </View>
              ) : (
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 10 }}>
                  {!gifQuery.trim() && recentGifs.length > 0 && (
                    <>
                      <Text style={[styles.secTitle, { color: appTheme.textSub }]}>Недавние GIF</Text>
                      <View style={styles.gridWrap3}>
                        {recentGifs.map((url, idx) => (
                          <TouchableOpacity
                            key={`rg_${idx}`}
                            style={styles.gifCell}
                            onPress={() => {
                              triggerHaptic(10);
                              pushRecentGif(url);
                              onSelectGif?.(url);
                            }}
                          >
                            <Image source={{ uri: url }} style={styles.gifImg} resizeMode="cover" />
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  )}

                  <Text style={[styles.secTitle, { color: appTheme.textSub }]}>
                    {gifQuery.trim() ? `Результаты: «${gifQuery.trim()}»` : 'Популярные GIPHY'}
                  </Text>
                  <View style={styles.gridWrap3}>
                    {gifs.map((url, idx) => (
                      <TouchableOpacity
                        key={`g_${idx}`}
                        style={styles.gifCell}
                        onPress={() => {
                          triggerHaptic(10);
                          pushRecentGif(url);
                          onSelectGif?.(url);
                        }}
                      >
                        <Image source={{ uri: url }} style={styles.gifImg} resizeMode="cover" />
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
              )}
            </View>
          )}
        </View>
      </GlassCard>

      {/* Private Pack Builder Modal */}
      <Modal
        visible={builderKind !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setBuilderKind(null)}
      >
        <View style={styles.builderBackdrop}>
          <GlassCard radius={24} strong style={styles.builderCard}>
            <Text style={{ color: '#fff', fontSize: 17, fontWeight: '900', marginBottom: 4 }}>
              {builderKind === 'custom' ? '🎨 Личный набор эмодзи' : '✨ Личный стикерпак'}
            </Text>
            <Text style={{ color: '#94a3b8', fontSize: 12, marginBottom: 10 }}>
              Набор приватен: виден только вам и тем, кому вы отправите его в чат.
            </Text>
            <TextInput
              style={[styles.gifInput, { color: '#fff', backgroundColor: appTheme.glassInput, marginBottom: 10 }]}
              placeholder={builderKind === 'custom' ? 'Название набора эмодзи' : 'Название стикерпака'}
              placeholderTextColor="#94a3b8"
              value={packTitle}
              onChangeText={setPackTitle}
            />
            <ScrollView horizontal style={{ maxHeight: 74, marginBottom: 10 }} contentContainerStyle={{ gap: 8 }}>
              <TouchableOpacity
                onPress={handleAddPackPhoto}
                style={[styles.addPhotoBox, { borderColor: appTheme.accent }]}
              >
                <Text style={{ color: appTheme.accent, fontSize: 22, fontWeight: '900' }}>＋</Text>
                <Text style={{ color: appTheme.accent, fontSize: 10, fontWeight: '700' }}>Фото</Text>
              </TouchableOpacity>
              {packPhotos.map((uri, i) => (
                <View key={i} style={{ position: 'relative' }}>
                  <Image source={{ uri }} style={{ width: 64, height: 64, borderRadius: 12 }} />
                  <TouchableOpacity
                    onPress={() => setPackPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                    style={styles.removePhotoX}
                  >
                    <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>✕</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setBuilderKind(null)}
                style={[styles.modalBtn, { backgroundColor: 'rgba(255,255,255,0.08)' }]}
              >
                <Text style={{ color: '#cbd5e1', fontWeight: '700' }}>Отмена</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSavePack}
                disabled={savingPack}
                style={[styles.modalBtn, { backgroundColor: appTheme.accent }]}
              >
                <Text style={{ color: '#000', fontWeight: '900' }}>
                  {savingPack ? 'Сохранение...' : `Создать (${packPhotos.length})`}
                </Text>
              </TouchableOpacity>
            </View>
          </GlassCard>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    paddingTop: 4,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    borderBottomWidth: 1,
  },
  modeTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  modeTabBtn: {
    paddingVertical: 9,
    paddingHorizontal: 4,
  },
  modeText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 6,
  },
  emojiSearchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 9,
    height: 32,
    gap: 6,
  },
  emojiSearchInput: {
    flex: 1,
    fontSize: 12.5,
    paddingVertical: 0,
  },
  quickMoods: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  quickMoodBtn: {
    paddingHorizontal: 3,
    paddingVertical: 2,
  },
  secTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 4,
  },
  gridWrap8: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  emojiCell8: {
    width: '12.5%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiChar: {
    fontSize: 23,
  },
  customEmojiImg: {
    width: 28,
    height: 28,
    borderRadius: 7,
  },
  bottomRail: {
    height: 40,
    borderTopWidth: 1,
    justifyContent: 'center',
  },
  railContent: {
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 6,
  },
  railBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  railThumb: {
    width: 24,
    height: 24,
    borderRadius: 6,
  },
  packPill: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  gridWrap4: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  stickerCell: {
    width: '25%',
    aspectRatio: 1,
    padding: 5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  stickerImg: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
  },
  favStar: {
    position: 'absolute',
    top: 4,
    right: 6,
    fontSize: 11,
  },
  gifSearchRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 6,
  },
  gifInput: {
    flex: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 7,
    fontSize: 13,
  },
  gifSearchBtn: {
    borderRadius: 14,
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  gridWrap3: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  gifCell: {
    width: '33.33%',
    height: 82,
    padding: 3,
  },
  gifImg: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  builderBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  builderCard: {
    width: '100%',
    maxWidth: 380,
    padding: 18,
  },
  addPhotoBox: {
    width: 64,
    height: 64,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removePhotoX: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 14,
    alignItems: 'center',
  },
});
