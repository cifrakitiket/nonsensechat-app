import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  NativeModules,
  PermissionsAndroid,
  Platform,
  requireNativeComponent,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { triggerHaptic } from '../services/firebase';
import { useApp } from '../context/AppContext';
import { GlassCard } from './GlassCard';

const NCRoundCameraView = requireNativeComponent<any>('NCRoundCameraView');
const VideoNoteRecorderNative = NativeModules.VideoNoteRecorderModule;

interface VideoNoteRecorderModalProps {
  visible: boolean;
  onClose: () => void;
  onSendVideoNote: (coverDataUrl: string, videoDataUrl: string, durationSec: number) => Promise<void>;
}

const MAX_VIDEO_NOTE_SEC = 60;

export const VideoNoteRecorderModal: React.FC<VideoNoteRecorderModalProps> = ({
  visible,
  onClose,
  onSendVideoNote,
}) => {
  const { appTheme, showToast } = useApp();
  const [hasPerm, setHasPerm] = useState(false);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [sec, setSec] = useState(0);
  const timerRef = useRef<any>(null);
  const stoppingRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      cleanupSession();
      return;
    }
    let mounted = true;
    (async () => {
      try {
        if (Platform.OS === 'android') {
          const res = await PermissionsAndroid.requestMultiple([
            PermissionsAndroid.PERMISSIONS.CAMERA,
            PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          ]);
          const camOk = res[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
          const micOk = res[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
          if (mounted) setHasPerm(camOk && micOk);
          if (!camOk || !micOk) {
            showToast('Доступ', 'Разрешите камеру и микрофон для записи кружка', 'error');
            onClose();
            return;
          }
        } else {
          setHasPerm(true);
        }

        // Wait briefly for native NCRoundCameraView surface & Camera2 open
        setTimeout(() => {
          if (mounted) startRec();
        }, 380);
      } catch (_) {
        if (mounted) onClose();
      }
    })();

    return () => {
      mounted = false;
      cleanupSession();
    };
  }, [visible]);

  const cleanupSession = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    setSec(0);
    stoppingRef.current = false;
    try {
      VideoNoteRecorderNative?.cancelRecording?.().catch(() => {});
    } catch (_) {}
  };

  const startRec = async () => {
    try {
      if (!VideoNoteRecorderNative?.startRecording) {
        showToast('Камера', 'Нативный модуль записи кружков недоступен', 'error');
        return;
      }
      await VideoNoteRecorderNative.startRecording();
      setRecording(true);
      setSec(0);
      triggerHaptic(18);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setSec((s) => {
          const next = s + 1;
          if (next >= MAX_VIDEO_NOTE_SEC) {
            handleStopAndSend();
          }
          return next;
        });
      }, 1000);
    } catch (e: any) {
      showToast('Камера', e?.message || 'Не удалось начать запись кружка', 'error');
    }
  };

  const handleStopAndSend = async () => {
    if (stoppingRef.current || sending) return;
    stoppingRef.current = true;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    setSending(true);
    try {
      const res = await VideoNoteRecorderNative?.stopRecording?.();
      const videoUrl = res?.videoDataUrl || '';
      const coverUrl = res?.coverDataUrl || '';
      const duration = Math.max(1, Number(res?.duration) || sec || 1);
      if (!videoUrl) {
        throw new Error('Не удалось сохранить видеокружок');
      }
      await onSendVideoNote(coverUrl, videoUrl, duration);
      triggerHaptic(22);
      onClose();
    } catch (e: any) {
      showToast('Кружочек', e?.message || 'Ошибка записи видеокружка', 'error');
      onClose();
    } finally {
      setSending(false);
      stoppingRef.current = false;
    }
  };

  const handleCancel = () => {
    triggerHaptic(10);
    cleanupSession();
    onClose();
  };

  const formatTimer = (s: number) =>
    `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleCancel}>
      <View style={styles.backdrop}>
        <GlassCard radius={30} strong style={styles.card}>
          <View style={styles.topHeader}>
            <Text style={styles.title}>🎥 Видеокружок</Text>
            {!recording && !sending && (
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic(6);
                  setFacing((f) => (f === 'front' ? 'back' : 'front'));
                }}
                style={styles.flipBtn}
              >
                <Ionicons name="camera-reverse-outline" size={18} color="#fff" />
              </TouchableOpacity>
            )}
          </View>

          <View style={[styles.circleFrame, { borderColor: recording ? '#ef4444' : appTheme.accent }]}>
            {hasPerm && visible ? (
              <NCRoundCameraView
                facing={facing}
                active={visible}
                style={styles.nativeCam}
              />
            ) : (
              <View style={styles.placeholder}>
                <ActivityIndicator color="#fff" />
              </View>
            )}

            {recording && (
              <View style={styles.recBadge}>
                <View style={styles.recDot} />
                <Text style={styles.recText}>{formatTimer(sec)} / 1:00</Text>
              </View>
            )}
            {sending && (
              <View style={styles.sendingOverlay}>
                <ActivityIndicator size="large" color="#fff" />
                <Text style={{ color: '#fff', fontSize: 12.5, fontWeight: '800', marginTop: 8 }}>
                  Обработка...
                </Text>
              </View>
            )}
          </View>

          <View style={styles.controls}>
            <TouchableOpacity style={styles.cancelBtn} onPress={handleCancel} disabled={sending}>
              <Text style={{ color: '#f87171', fontWeight: '800', fontSize: 14 }}>Отмена</Text>
            </TouchableOpacity>
            {recording ? (
              <TouchableOpacity
                style={[styles.sendBtn, { backgroundColor: appTheme.accent }]}
                onPress={handleStopAndSend}
                disabled={sending}
              >
                <Ionicons name="send" size={15} color="#000" />
                <Text style={{ color: '#000', fontWeight: '900', fontSize: 14 }}>Отправить</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.sendBtn, { backgroundColor: '#ef4444' }]}
                onPress={startRec}
                disabled={sending || !hasPerm}
              >
                <Ionicons name="videocam" size={16} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 14 }}>Запись</Text>
              </TouchableOpacity>
            )}
          </View>
        </GlassCard>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(5,8,16,0.86)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 330,
    padding: 20,
    alignItems: 'center',
  },
  topHeader: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    position: 'relative',
  },
  title: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
  },
  flipBtn: {
    position: 'absolute',
    right: 0,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleFrame: {
    width: 244,
    height: 244,
    borderRadius: 122,
    borderWidth: 4,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    position: 'relative',
  },
  nativeCam: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recBadge: {
    position: 'absolute',
    bottom: 12,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  recDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ef4444',
  },
  recText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  sendingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(239,68,68,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtn: {
    flex: 1.4,
    paddingVertical: 12,
    borderRadius: 16,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
