import React, { Component, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
  StatusBar,
  StyleSheet,
  UIManager,
  DeviceEventEmitter,
  NativeModules,
} from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { AppProvider, useApp } from './src/context/AppContext';
import { GlassDialogHost } from './src/components/GlassDialogHost';
import { UpdateModalHost } from './src/components/UpdateModalHost';
import { PinLockOverlay } from './src/components/PinLockOverlay';
import { WebRTCCallOverlay } from './src/components/WebRTCCallOverlay';
import { FloatingAudioPlayerBar } from './src/components/FloatingAudioPlayerBar';
import TelegramBottomNav from './src/navigation/TelegramBottomNav';
import AuthScreen from './src/screens/AuthScreen';
import ChatRoomScreen from './src/screens/ChatRoomScreen';
import UserProfileScreen from './src/screens/UserProfileScreen';
import PirozhkiStoreScreen from './src/screens/PirozhkiStoreScreen';
import ProfileCustomizerScreen from './src/screens/ProfileCustomizerScreen';
import PrefixSoundScreen from './src/screens/PrefixSoundScreen';
import EditProfileScreen from './src/screens/EditProfileScreen';

export const navigationRef = createNavigationContainerRef<any>();

export function navigateToChat(chatId: string, msgId?: string) {
  if (!chatId) return;
  const params = { chatId, jumpToMsgId: msgId || '', jumpNonce: Date.now() };
  if (navigationRef.isReady()) {
    navigationRef.navigate('ChatRoom', params);
  } else {
    setTimeout(() => {
      if (navigationRef.isReady()) {
        navigationRef.navigate('ChatRoom', params);
      }
    }, 450);
  }
}

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(err: any) {
    return { hasError: true, errorMsg: String(err?.message || err || 'Неизвестная ошибка') };
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.splash}>
          <StatusBar barStyle="light-content" backgroundColor="#080C14" />
          <Text style={[styles.splashText, { color: '#fff', fontSize: 17, fontWeight: '800', marginBottom: 8 }]}>
            Произошла ошибка интерфейса
          </Text>
          <Text style={[styles.splashText, { color: '#94a3b8', fontSize: 12.5, textAlign: 'center', paddingHorizontal: 28, marginBottom: 18 }]}>
            {this.state.errorMsg}
          </Text>
          <TouchableOpacity
            onPress={() => this.setState({ hasError: false, errorMsg: '' })}
            style={{ backgroundColor: '#5b8fb9', paddingHorizontal: 20, paddingVertical: 11, borderRadius: 14 }}
          >
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Восстановить экран</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

const linking = {
  prefixes: ['nonsensechat://', 'https://nonsensechat.ru'],
  config: {
    screens: {
      ChatRoom: 'chat/:chatId',
    },
  },
};

const Stack = createNativeStackNavigator();

function RootNavigator() {
  const { authUser, loadingAuth } = useApp();
  const pendingTargetRef = useRef<{ chatId: string; msgId?: string } | null>(null);

  useEffect(() => {
    const parsePayload = (payload: any): { chatId: string; msgId?: string } | null => {
      if (!payload) return null;
      if (typeof payload === 'string') return { chatId: payload, msgId: '' };
      if (typeof payload === 'object' && payload.chatId) {
        return { chatId: String(payload.chatId), msgId: payload.msgId ? String(payload.msgId) : '' };
      }
      return null;
    };

    const handleTarget = (target: { chatId: string; msgId?: string } | null) => {
      if (!target?.chatId) return;
      if (!authUser || !navigationRef.isReady()) {
        pendingTargetRef.current = target;
        return;
      }
      navigateToChat(target.chatId, target.msgId);
    };

    // 1. Listen for notification click when app is running (foreground or background)
    const sub = DeviceEventEmitter.addListener('onOpenChat', (payload: any) => {
      handleTarget(parsePayload(payload));
    });

    // 2. Check notification click on cold start launch
    if (Platform.OS === 'android') {
      const notifMod = NativeModules.NotificationModule;
      if (notifMod?.getInitialOpenTarget) {
        notifMod.getInitialOpenTarget().then((target: any) => {
          const parsed = parsePayload(target);
          if (parsed) setTimeout(() => handleTarget(parsed), 320);
        }).catch(() => {});
      } else if (notifMod?.getInitialChatId) {
        notifMod.getInitialChatId().then((cid: string | null) => {
          if (cid) setTimeout(() => handleTarget({ chatId: cid }), 320);
        }).catch(() => {});
      }
    }

    return () => sub.remove();
  }, [authUser]);

  useEffect(() => {
    if (!authUser || !pendingTargetRef.current) return;
    const t = pendingTargetRef.current;
    pendingTargetRef.current = null;
    setTimeout(() => navigateToChat(t.chatId, t.msgId), 260);
  }, [authUser, loadingAuth]);

  useEffect(() => {
    if (Platform.OS === 'android') {
      const perms: any[] = [
        PermissionsAndroid.PERMISSIONS.CAMERA,
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      ];
      if (Platform.Version >= 33) {
        if ((PermissionsAndroid.PERMISSIONS as any).POST_NOTIFICATIONS) {
          perms.push((PermissionsAndroid.PERMISSIONS as any).POST_NOTIFICATIONS);
        }
        if ((PermissionsAndroid.PERMISSIONS as any).READ_MEDIA_IMAGES) {
          perms.push((PermissionsAndroid.PERMISSIONS as any).READ_MEDIA_IMAGES);
        }
        if ((PermissionsAndroid.PERMISSIONS as any).READ_MEDIA_AUDIO) {
          perms.push((PermissionsAndroid.PERMISSIONS as any).READ_MEDIA_AUDIO);
        }
      } else {
        perms.push(PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE);
      }
      PermissionsAndroid.requestMultiple(perms).catch(() => {});
    }
  }, []);

  if (loadingAuth) {
    return (
      <View style={styles.splash}>
        <StatusBar barStyle="light-content" backgroundColor="#080C14" />
        <ActivityIndicator size="large" color="#5b8fb9" />
        <Text style={styles.splashText}>Загрузка NonsenseChat...</Text>
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} linking={linking}>
      <StatusBar barStyle="light-content" backgroundColor="#080C14" />
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          animationDuration: 240,
          gestureEnabled: true,
        }}
      >
        {!authUser ? (
          <Stack.Screen name="Auth" component={AuthScreen} />
        ) : (
          <>
            <Stack.Screen name="MainTabs" component={TelegramBottomNav} />
            <Stack.Screen name="ChatRoom" component={ChatRoomScreen} />
            <Stack.Screen name="UserProfile" component={UserProfileScreen} />
            <Stack.Screen name="PirozhkiStore" component={PirozhkiStoreScreen} />
            <Stack.Screen name="ProfileCustomizer" component={ProfileCustomizerScreen} />
            <Stack.Screen name="PrefixSound" component={PrefixSoundScreen} />
            <Stack.Screen name="EditProfile" component={EditProfileScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppErrorBoundary>
        <AppProvider>
          <RootNavigator />
          <GlassDialogHost />
          <UpdateModalHost />
          <PinLockOverlay />
          <WebRTCCallOverlay />
          <FloatingAudioPlayerBar
            onNavigateChat={(cid, cname) => {
              if (cid && navigationRef.isReady()) {
                navigationRef.navigate('ChatRoom', { chatId: cid, name: cname });
              }
            }}
          />
        </AppProvider>
      </AppErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: '#080C14',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  splashText: {
    color: '#8aabb8',
    fontSize: 14,
    fontWeight: '600',
  },
});
