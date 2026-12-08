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
