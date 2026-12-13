import { NativeModules, Platform } from 'react-native';

export interface RuStoreInfo {
  isRuStoreBuild: boolean;
  isRuStoreInstalled: boolean;
  installerPackage: string;
  packageName: string;
  pushInitialized: boolean;
}

export interface RuStoreUpdateCheckResult {
  updateAvailable: boolean;
  version?: string;
  versionCode?: number;
  fileSize?: number;
  releaseNotes?: string;
  priority?: number;
  installStatus?: number;
  reason?: string;
}

const native = NativeModules.RuStoreModule;

export async function getRuStoreInfo(): Promise<RuStoreInfo> {
  if (Platform.OS !== 'android' || !native?.getStoreInfo) {
    return {
      isRuStoreBuild: false,
      isRuStoreInstalled: false,
      installerPackage: '',
      packageName: 'com.nonsensechat.rn',
      pushInitialized: false,
    };
  }
  try {
    return await native.getStoreInfo();
  } catch (_) {
    return {
      isRuStoreBuild: false,
      isRuStoreInstalled: false,
      installerPackage: '',
      packageName: 'com.nonsensechat.rn',
      pushInitialized: false,
    };
  }
}

export async function checkRuStoreNativeUpdate(): Promise<RuStoreUpdateCheckResult> {
  if (Platform.OS !== 'android' || !native?.checkRuStoreUpdate) {
    return { updateAvailable: false, reason: 'not_supported' };
  }
  try {
    return await native.checkRuStoreUpdate();
  } catch (e: any) {
    return { updateAvailable: false, reason: e?.message || 'error' };
  }
}

export async function startRuStoreNativeUpdate(immediate = false): Promise<number> {
  if (Platform.OS !== 'android' || !native?.startRuStoreUpdate) {
    throw new Error('RuStore Update SDK недоступен');
  }
  return await native.startRuStoreUpdate(immediate);
}

export async function requestRuStoreAppReview(): Promise<{ ok: boolean; mode: string }> {
  if (Platform.OS !== 'android' || !native?.requestRuStoreReview) {
    return { ok: false, mode: 'unsupported' };
  }
  try {
    return await native.requestRuStoreReview();
  } catch (_) {
    return { ok: false, mode: 'error' };
  }
}

export async function openAppInRuStore(): Promise<void> {
  if (Platform.OS === 'android' && native?.openInRuStore) {
    try {
      await native.openInRuStore();
    } catch (_) {}
  }
}

export async function getRuStorePushToken(): Promise<string | null> {
  if (Platform.OS !== 'android' || !native?.getRuStorePushToken) {
    return null;
  }
  try {
    return await native.getRuStorePushToken();
  } catch (_) {
    return null;
  }
}

export interface RuStorePayAvailability {
  available: boolean;
  consoleAppIdConfigured: boolean;
  reason?: string;
}

export interface RuStoreProductItem {
  productId: string;
  title: string;
  description: string;
  amountLabel: string;
  price: number;
  currency: string;
}

export async function checkRuStorePayAvailability(): Promise<RuStorePayAvailability> {
  if (Platform.OS !== 'android' || !native?.checkRuStorePayAvailability) {
    return { available: false, consoleAppIdConfigured: false, reason: 'unsupported' };
  }
  try {
    return await native.checkRuStorePayAvailability();
  } catch (e: any) {
    return { available: false, consoleAppIdConfigured: false, reason: e?.message || 'error' };
  }
}

export async function getRuStoreProducts(productIds: string[]): Promise<RuStoreProductItem[]> {
  if (Platform.OS !== 'android' || !native?.getRuStoreProducts) {
    return [];
  }
  try {
    return (await native.getRuStoreProducts(productIds)) || [];
  } catch (_) {
    return [];
  }
}

export async function purchaseRuStoreProduct(
  productId: string,
  userId: string,
  userEmail = ''
): Promise<{ ok: boolean; purchaseId: string; orderId: string; productId: string; sandbox: boolean }> {
  if (Platform.OS !== 'android' || !native?.purchaseRuStoreProduct) {
    throw new Error('RuStore Pay SDK недоступен на этом устройстве');
  }
  return await native.purchaseRuStoreProduct(productId, userId, userEmail);
}

export async function openInAppCheckout(
  url: string,
  title = 'Оплата в приложении'
): Promise<{ status: 'completed' | 'cancelled' }> {
  if (Platform.OS !== 'android' || !native?.openInAppCheckout) {
    throw new Error('Встроенное окно оплаты недоступно');
  }
  return await native.openInAppCheckout(url, title);
}
