import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  Image,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onValue, ref } from 'firebase/database';
import { rtdb } from '../services/firebase';
import {
  checkRuStorePayAvailability,
  getRuStoreProducts,
  openInAppCheckout,
  purchaseRuStoreProduct,
  RuStoreProductItem,
} from '../services/rustore';
import { useApp } from '../context/AppContext';
import {
  CREATOR_UID,
  PIROZHKI_PACKS,
  PREFIX_STYLES,
  PRESET_PREFIXES,
} from '../constants/catalogs';
import { PrefixBadge } from '../components/PrefixBadge';
import { LiquidBackground } from '../components/LiquidBackground';
import { GlassCard } from '../components/GlassCard';
import { ScalePressable } from '../components/ScalePressable';
import { RADII } from '../theme/liquidGlass';

export default function PirozhkiStoreScreen({ route, navigation }: any) {
  const insets = useSafeAreaInsets();
  const { initialTab = 'buy', targetUid = '' } = route.params || {};
  const {
    me,
    usersMap,
    grantSelfPirozhki,
    creditPirozhkiPurchase,
    grantPirozhkiToUser,
    giftPirozhki,
    buyPrefix,
    removeMyPrefix,
    appTheme,
    showToast,
    showDialog,
  } = useApp();

  const [tab, setTab] = useState<'buy' | 'prefixes' | 'gift' | 'history'>(initialTab);
  const [selectedPack, setSelectedPack] = useState(PIROZHKI_PACKS[1]);
  const [customBuyCount, setCustomBuyCount] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [ruStorePayReady, setRuStorePayReady] = useState(false);
  const [ruStoreProductsMap, setRuStoreProductsMap] = useState<Record<string, RuStoreProductItem>>({});

  const [grantAmount, setGrantAmount] = useState('500');
  const [grantTargetUid, setGrantTargetUid] = useState('');
  const [historyList, setHistoryList] = useState<any[]>([]);
  const [customText, setCustomText] = useState('');
  const [customStyle, setCustomStyle] = useState('gold');

  const [giftSearch, setGiftSearch] = useState('');
  const [giftTargetUid, setGiftTargetUid] = useState(targetUid);
  const [giftAmount, setGiftAmount] = useState('50');
  const [giftNote, setGiftNote] = useState('');

  const isCreator = me?.uid === CREATOR_UID;
  const bal = me?.pirozhki || 0;

  useEffect(() => {
    if (!me?.uid) return;
    const hRef = ref(rtdb, `users/${me.uid}/pirozhki_history`);
    const unsub = onValue(hRef, (snap) => {
      const val = snap.val() || {};
      const list = Object.keys(val)
        .map((k) => ({ id: k, ...val[k] }))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      setHistoryList(list);
    });
    return () => unsub();
  }, [me?.uid]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const avail = await checkRuStorePayAvailability();
      if (!mounted) return;
      setRuStorePayReady(!!avail.available);
      if (avail.available) {
        const list = await getRuStoreProducts(PIROZHKI_PACKS.map((p) => p.productId));
        if (!mounted) return;
        const map: Record<string, RuStoreProductItem> = {};
        list.forEach((item) => {
          map[item.productId] = item;
        });
        setRuStoreProductsMap(map);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const customCountNum = Math.max(0, parseInt(customBuyCount.replace(/[^0-9]/g, ''), 10) || 0);
  const activeBuyCount = customCountNum >= 10 ? customCountNum : selectedPack.count;
  const activeBuyRub = customCountNum >= 10 ? Math.max(5, Math.round(customCountNum * 0.42)) : selectedPack.priceRub;
  const useRuStoreSdkNow = ruStorePayReady && customCountNum < 10 && !!selectedPack.productId;
  const selectedRuStoreProduct = ruStoreProductsMap[selectedPack.productId];

  const handleInAppPurchase = async () => {
    if (!me) return;
    setPayLoading(true);
    try {
      if (useRuStoreSdkNow) {
        const res = await purchaseRuStoreProduct(selectedPack.productId, me.uid, me.email || '');
        if (res?.ok && res.purchaseId) {
          await creditPirozhkiPurchase(selectedPack.count, res.purchaseId, 'RuStore Pay');
          showToast('Оплата успешна 🎉', `Начислено +${selectedPack.count} 🥟!`, 'success');
        }
        return;
      }

      const resp = await fetch('https://nonsensechat-web-5vve.vercel.app/api/create-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: activeBuyRub,
          pirozhki: activeBuyCount,
          uid: me.uid,
          email: me.email || '',
          returnUrl: 'nonsensechat://payment-done',
          description: `Покупка ${activeBuyCount} пирожков в NonsenseChat (Android)`,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (data && data.confirmationUrl) {
        const checkoutRes = await openInAppCheckout(
          data.confirmationUrl,
          `Оплата ${activeBuyRub} ₽ (${activeBuyCount} 🥟)`
        );
        if (checkoutRes?.status === 'completed') {
          showToast('Платёж обрабатывается 🥟', 'Пирожки поступят на баланс в течение нескольких секунд', 'success');
        }
      } else {
        showToast('Ошибка оплаты', 'Сервер оплаты не вернул форму платежа.', 'error');
      }
    } catch (e: any) {
      const msg = String(e?.message || 'Не удалось завершить покупку');
      if (!msg.toLowerCase().includes('cancel')) {
        showToast('Оплата', msg, 'error');
      }
    } finally {
      setPayLoading(false);
    }
  };

  const handleGrantSelf = async (amt: number) => {
    try {
      await grantSelfPirozhki(amt);
      showToast('Готово 🥟', `Начислено +${amt} пирожков на ваш аккаунт!`, 'success');
    } catch (e: any) {
      showToast('Ошибка', e?.message, 'error');
    }
  };

  const handleBuyPresetPrefix = (text: string, style: string, cost: number) => {
    showDialog({
      title: 'Покупка префикса',
      message: `Купить префикс "${text}" за ${cost} 🥟?`,
      buttons: [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Купить',
          onPress: async () => {
            try {
              await buyPrefix(text, style, cost);
              showToast('Успешно 🎉', `Префикс "${text}" установлен!`, 'success');
            } catch (e: any) {
              showToast('Недостаточно пирожков', e?.message, 'error');
            }
          },
        },
      ],
    });
  };

  const handleGiftSubmit = async () => {
    const amt = parseInt(giftAmount, 10) || 0;
    if (!giftTargetUid) {
      showToast('Выберите получателя', 'Нажмите на пользователя из списка', 'info');
      return;
    }
    try {
      await giftPirozhki(giftTargetUid, amt, giftNote);
      showToast('Угостили! 🥟', `Вы успешно подарили ${amt} пирожков!`, 'success');
      setGiftNote('');
    } catch (e: any) {
      showToast('Ошибка', e?.message, 'error');
    }
  };

  const otherUsers = Object.values(usersMap)
    .filter((u) => u.uid !== me?.uid)
    .filter((u) => !giftSearch.trim() || u.nick.toLowerCase().includes(giftSearch.toLowerCase()));

  return (
    <LiquidBackground>
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View style={{ paddingHorizontal: 12, paddingTop: 6, paddingBottom: 8 }}>
          <GlassCard radius={RADII.PILL} strong style={styles.headerPill}>
            <TouchableOpacity style={styles.backCircle} onPress={() => navigation.goBack()}>
              <Text style={{ fontSize: 20, color: '#fff', fontWeight: '800' }}>←</Text>
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { color: appTheme.text }]}>Магазин Пирожков</Text>
            <View style={{ width: 34 }} />
          </GlassCard>
        </View>

        <View style={{ paddingHorizontal: 12, marginBottom: 10 }}>
          <GlassCard radius={RADII.CARD} style={styles.balanceBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Image
                source={require('../assets/pirozhok.png')}
                style={{ width: 36, height: 36 }}
              />
              <View>
                <Text style={styles.balLabel}>ВАШ БАЛАНС</Text>
                <Text style={styles.balValue}>
                  {bal.toLocaleString('ru-RU')} 🥟{' '}
                  <Text style={styles.balRub}>(~{(bal * 0.42).toFixed(2)} ₽)</Text>
                </Text>
              </View>
            </View>
          </GlassCard>
        </View>

        <View style={{ paddingHorizontal: 12, marginBottom: 8 }}>
          <GlassCard radius={RADII.PILL} style={styles.tabsRow}>
            {[
              { k: 'buy', l: '🥟 Купить' },
              { k: 'prefixes', l: '🏷️ Префиксы' },
              { k: 'gift', l: '🎁 Угостить' },
              { k: 'history', l: '📜 История' },
            ].map((t) => (
              <TouchableOpacity
                key={t.k}
                style={[styles.tabBtn, tab === t.k && styles.tabBtnAct]}
                onPress={() => setTab(t.k as any)}
              >
                <Text style={[styles.tabText, tab === t.k && styles.tabTextAct]}>{t.l}</Text>
              </TouchableOpacity>
            ))}
          </GlassCard>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          {tab === 'buy' && (
            <>
              {isCreator && (
                <GlassCard radius={RADII.CARD} style={styles.creatorCard}>
                  <Text style={styles.creatorTitle}>⚡ ПАНЕЛЬ СОЗДАТЕЛЯ — ВЫДАТЬ СЕБЕ</Text>
                  <View style={styles.creatorQuickRow}>
                    {[100, 500, 1000, 5000].map((v) => (
                      <TouchableOpacity
                        key={v}
                        style={styles.creatorQuickBtn}
                        onPress={() => handleGrantSelf(v)}
                      >
                        <Text style={styles.creatorQuickText}>+{v}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                    <TextInput
                      style={[styles.input, { flex: 1, backgroundColor: appTheme.glassInput }]}
                      keyboardType="numeric"
                      value={grantAmount}
                      onChangeText={setGrantAmount}
                      placeholder="Кол-во"
                    />
                    <TouchableOpacity
                      style={styles.creatorSubmitBtn}
                      onPress={async () => {
                        const amt = parseInt(grantAmount, 10) || 100;
                        if (grantTargetUid.trim()) {
                          try {
                            await grantPirozhkiToUser(grantTargetUid, amt);
                            showToast('Выдано ⚡', `+${amt} 🥟 пользователю ${grantTargetUid}`, 'success');
                          } catch (e: any) {
                            showToast('Ошибка', e?.message, 'error');
                          }
                        } else {
                          handleGrantSelf(amt);
                        }
                      }}
                    >
                      <Text style={{ color: '#fff', fontWeight: '800' }}>Выдать</Text>
                    </TouchableOpacity>
                  </View>
                  <TextInput
                    style={[styles.input, { marginTop: 8, backgroundColor: appTheme.glassInput }]}
                    value={grantTargetUid}
                    onChangeText={setGrantTargetUid}
                    placeholder="UID получателя (пусто = себе)"
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="none"
                  />
                </GlassCard>
              )}

              <Text style={styles.sectionTitle}>ВЫБЕРИТЕ ПАКЕТ (1 шт. = 0.42 ₽)</Text>
              <View style={styles.packGrid}>
                {PIROZHKI_PACKS.map((p) => {
                  const act = selectedPack.count === p.count;
                  return (
                    <TouchableOpacity
                      key={p.count}
                      style={[
                        styles.packCard,
                        { backgroundColor: appTheme.glass, borderColor: act ? '#f59e0b' : appTheme.border },
                        act && { backgroundColor: 'rgba(245, 158, 11, 0.16)' },
                      ]}
                      onPress={() => setSelectedPack(p)}
                    >
                      {p.hot && (
                        <View style={styles.hotBadge}>
                          <Text style={{ color: '#fff', fontSize: 9, fontWeight: '900' }}>ХИТ 🔥</Text>
                        </View>
                      )}
                      <Image
                        source={require('../assets/pirozhok.png')}
                        style={{ width: 28, height: 28, marginBottom: 4 }}
                      />
                      <Text style={styles.packCount}>{p.count} шт.</Text>
                      <Text style={styles.packPrice}>
                        {ruStoreProductsMap[p.productId]?.amountLabel || `${p.priceRub}.00 ₽`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {!ruStorePayReady && (
                <TextInput
                  style={[styles.input, { marginBottom: 12, backgroundColor: appTheme.glassInput }]}
                  keyboardType="numeric"
                  value={customBuyCount}
                  onChangeText={setCustomBuyCount}
                  placeholder="Или введите своё количество (от 10 шт.)"
                  placeholderTextColor="#64748b"
                />
              )}

              <ScalePressable
                haptic
                style={[styles.checkoutBtn, payLoading && { opacity: 0.6 }]}
                disabled={payLoading}
                onPress={handleInAppPurchase}
              >
                {payLoading ? (
                  <ActivityIndicator color="#000" />
                ) : (
                  <Text style={styles.checkoutText}>
                    {useRuStoreSdkNow
                      ? `Купить ${selectedPack.count} 🥟 через RuStore Pay (${selectedRuStoreProduct?.amountLabel || `${selectedPack.priceRub} ₽`})`
                      : `Оплатить ${activeBuyRub} ₽ (${activeBuyCount} 🥟) в приложении`}
                  </Text>
                )}
              </ScalePressable>
            </>
          )}

          {tab === 'prefixes' && (
            <>
              {me?.prefix ? (
                <GlassCard radius={RADII.CARD} style={styles.activePrefixCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ color: '#94a3b8', fontSize: 12 }}>Ваш:</Text>
                    <PrefixBadge
                      prefix={me.prefix}
                      prefixStyle={me.prefixStyle}
                      prefixSound={me.prefixSound}
                      large
                    />
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <ScalePressable
                      style={styles.soundConfigBtn}
                      onPress={() => navigation.navigate('PrefixSound')}
                    >
                      <Text style={{ color: '#fbbf24', fontWeight: '800', fontSize: 12 }}>
                        🔊 Звук
                      </Text>
                    </ScalePressable>
                    <ScalePressable
                      style={[styles.soundConfigBtn, { borderColor: 'rgba(239,68,68,0.45)', backgroundColor: 'rgba(239,68,68,0.14)' }]}
                      onPress={async () => {
                        await removeMyPrefix();
                        showToast('Префикс снят', undefined, 'info');
                      }}
                    >
                      <Text style={{ color: '#f87171', fontWeight: '800', fontSize: 12 }}>
                        ✕ Снять
                      </Text>
                    </ScalePressable>
                  </View>
                </GlassCard>
              ) : null}

              <Text style={styles.sectionTitle}>ГОТОВЫЕ ПРЕФИКСЫ</Text>
              <View style={styles.prefixGrid}>
                {PRESET_PREFIXES.map((pr) => (
                  <TouchableOpacity
                    key={pr.text}
                    style={[styles.prefixCard, { backgroundColor: appTheme.glass, borderColor: appTheme.border }]}
                    onPress={() => handleBuyPresetPrefix(pr.text, pr.style, pr.cost)}
                  >
                    <PrefixBadge prefix={pr.text} prefixStyle={pr.style} />
                    <Text style={styles.prefixCost}>{pr.cost} 🥟</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <GlassCard radius={RADII.CARD} style={styles.customBox}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                    🛠️ Свой уникальный префикс
                  </Text>
                  <Text style={{ color: '#fbbf24', fontWeight: '800' }}>250 🥟</Text>
                </View>
                <TextInput
                  style={[styles.input, { backgroundColor: appTheme.glassInput }]}
                  maxLength={12}
                  placeholder="Текст до 12 символов..."
                  placeholderTextColor="#64748b"
                  value={customText}
                  onChangeText={setCustomText}
                />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 10 }}>
                  {Object.keys(PREFIX_STYLES).map((sk) => (
                    <TouchableOpacity
                      key={sk}
                      style={[styles.stylePill, customStyle === sk && styles.stylePillAct]}
                      onPress={() => setCustomStyle(sk)}
                    >
                      <Text style={{ color: customStyle === sk ? '#fbbf24' : '#cbd5e1', fontSize: 12, fontWeight: '700' }}>
                        {PREFIX_STYLES[sk].label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <View style={{ alignItems: 'center', marginBottom: 10 }}>
                  <PrefixBadge prefix={customText || 'ПРИМЕР'} prefixStyle={customStyle} large />
                </View>
                <ScalePressable
                  haptic
                  style={styles.checkoutBtn}
                  onPress={() => {
                    const clean = customText.trim();
                    if (!clean) {
                      showToast('Внимание', 'Введите текст префикса', 'error');
                      return;
                    }
                    handleBuyPresetPrefix(clean, customStyle, 250);
                  }}
                >
                  <Text style={styles.checkoutText}>Купить свой префикс за 250 🥟</Text>
                </ScalePressable>
              </GlassCard>
            </>
          )}

          {tab === 'gift' && (
            <GlassCard radius={RADII.CARD} style={{ padding: 16 }}>
              <Text style={styles.sectionTitle}>ВЫБЕРИТЕ ДРУГА</Text>
              <TextInput
                style={[styles.input, { marginBottom: 10, backgroundColor: appTheme.glassInput }]}
                placeholder="Поиск пользователя..."
                placeholderTextColor="#64748b"
                value={giftSearch}
                onChangeText={setGiftSearch}
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                {otherUsers.slice(0, 20).map((u) => {
                  const act = giftTargetUid === u.uid;
                  return (
                    <TouchableOpacity
                      key={u.uid}
                      style={[styles.giftUserChip, act && styles.giftUserChipAct]}
                      onPress={() => setGiftTargetUid(u.uid)}
                    >
                      <Text style={{ color: act ? '#fbbf24' : '#e2e8f0', fontWeight: '700' }}>
                        @{u.nick}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={styles.sectionTitle}>КОЛИЧЕСТВО ПИРОЖКОВ</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                {['25', '50', '100', '250'].map((v) => (
                  <TouchableOpacity
                    key={v}
                    style={[styles.giftAmtPill, giftAmount === v && styles.giftAmtPillAct]}
                    onPress={() => setGiftAmount(v)}
                  >
                    <Text style={{ color: giftAmount === v ? '#000' : '#fff', fontWeight: '800' }}>{v} 🥟</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                style={[styles.input, { marginBottom: 10, backgroundColor: appTheme.glassInput }]}
                keyboardType="numeric"
                value={giftAmount}
                onChangeText={setGiftAmount}
                placeholder="Другое количество"
                placeholderTextColor="#64748b"
              />
              <TextInput
                style={[styles.input, { marginBottom: 14, backgroundColor: appTheme.glassInput }]}
                value={giftNote}
                onChangeText={setGiftNote}
                placeholder="Комментарий к подарку (необязательно)"
                placeholderTextColor="#64748b"
              />
              <ScalePressable haptic style={styles.checkoutBtn} onPress={handleGiftSubmit}>
                <Text style={styles.checkoutText}>🎁 Отправить {giftAmount || 0} пирожков</Text>
              </ScalePressable>
            </GlassCard>
          )}

          {tab === 'history' && (
            <View style={{ gap: 8 }}>
              {historyList.length === 0 ? (
                <GlassCard radius={RADII.CARD} style={{ padding: 24, alignItems: 'center' }}>
                  <Text style={{ color: appTheme.textSub }}>История операций с пирожками пока пуста</Text>
                </GlassCard>
              ) : (
                historyList.map((h) => {
                  const pos = Number(h.amount) >= 0;
                  return (
                    <GlassCard key={h.id} radius={18} style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Text style={{ fontSize: 20 }}>{pos ? '🥟' : '🛍️'}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13.5 }}>
                          {h.note || h.type || 'Операция'}
                        </Text>
                        <Text style={{ color: appTheme.textSub, fontSize: 11 }}>
                          {h.timestamp ? new Date(h.timestamp).toLocaleString('ru-RU') : ''}
                        </Text>
                      </View>
                      <Text style={{ color: pos ? '#4ade80' : '#f87171', fontWeight: '900', fontSize: 14 }}>
                        {pos ? `+${h.amount}` : h.amount} 🥟
                      </Text>
                    </GlassCard>
                  );
                })
              )}
            </View>
          )}
        </ScrollView>
      </View>
    </LiquidBackground>
  );
}

const styles = StyleSheet.create({
  headerPill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 7 },
  backCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 16.5, fontWeight: '800' },
  balanceBanner: { padding: 14, backgroundColor: 'rgba(245, 158, 11, 0.14)', borderColor: 'rgba(245, 158, 11, 0.4)' },
  balLabel: { fontSize: 10.5, fontWeight: '800', color: '#cbd5e1', letterSpacing: 0.6 },
  balValue: { fontSize: 20, fontWeight: '900', color: '#fbbf24', marginTop: 2 },
  balRub: { fontSize: 13, fontWeight: '600', color: '#94a3b8' },
  tabsRow: { flexDirection: 'row', padding: 4, gap: 4 },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: 999, alignItems: 'center' },
  tabBtnAct: { backgroundColor: '#f59e0b' },
  tabText: { color: '#94a3b8', fontSize: 12.5, fontWeight: '800' },
  tabTextAct: { color: '#000' },
  scrollContent: { padding: 12, paddingBottom: 40 },
  creatorCard: { backgroundColor: 'rgba(239, 68, 68, 0.14)', borderColor: 'rgba(239, 68, 68, 0.45)', padding: 14, marginBottom: 14 },
  creatorTitle: { color: '#fca5a5', fontSize: 11, fontWeight: '800', marginBottom: 8 },
  creatorQuickRow: { flexDirection: 'row', gap: 6 },
  creatorQuickBtn: { flex: 1, backgroundColor: '#dc2626', paddingVertical: 8, borderRadius: 999, alignItems: 'center' },
  creatorQuickText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  creatorSubmitBtn: { backgroundColor: '#ef4444', paddingHorizontal: 18, borderRadius: 999, justifyContent: 'center' },
  sectionTitle: { fontSize: 11, fontWeight: '800', color: '#94a3b8', marginBottom: 8, letterSpacing: 0.5 },
  packGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  packCard: { width: '31%', borderRadius: 22, padding: 12, alignItems: 'center', borderWidth: 1.5 },
  hotBadge: { position: 'absolute', top: -6, right: 6, backgroundColor: '#ef4444', borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  packCount: { color: '#fbbf24', fontWeight: '900', fontSize: 15 },
  packPrice: { color: '#fff', fontWeight: '700', fontSize: 12.5, marginTop: 2 },
  checkoutBtn: { backgroundColor: '#f59e0b', borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  checkoutText: { color: '#000', fontWeight: '900', fontSize: 14.5 },
  activePrefixCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, marginBottom: 14 },
  soundConfigBtn: { backgroundColor: 'rgba(245, 158, 11, 0.16)', borderWidth: 1, borderColor: 'rgba(245, 158, 11, 0.4)', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  prefixGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  prefixCard: { width: '31%', borderRadius: 20, padding: 10, alignItems: 'center', gap: 8, borderWidth: 1 },
  prefixCost: { color: '#fbbf24', fontWeight: '800', fontSize: 12 },
  customBox: { padding: 16 },
  input: { borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 14, paddingVertical: 10, color: '#fff', fontSize: 14 },
  stylePill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', marginRight: 6 },
  stylePillAct: { backgroundColor: 'rgba(245, 158, 11, 0.22)', borderWidth: 1, borderColor: '#f59e0b' },
  giftUserChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', marginRight: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  giftUserChipAct: { borderColor: '#f59e0b', backgroundColor: 'rgba(245, 158, 11, 0.16)' },
  giftAmtPill: { flex: 1, paddingVertical: 9, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  giftAmtPillAct: { backgroundColor: '#f59e0b', borderColor: '#f59e0b' },
});
