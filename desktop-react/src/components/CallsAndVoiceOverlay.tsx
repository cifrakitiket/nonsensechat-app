import React, { useEffect, useRef, useState } from 'react';
import { onValue, push, ref, remove, set, update } from 'firebase/database';
import { Mic, MicOff, Minimize2, Monitor, Phone, PhoneIncoming, PhoneOff, Video, VideoOff, Volume2, X } from 'lucide-react';
import { rtdb } from '@/services/firebase';
import { useApp } from '@/context/AppContext';
import { DesktopScreenSource } from '@/types';
import { FramedAvatar } from './AvatarView';
import { desktopBridge } from '@/services/desktopBridge';
import { formatDuration, formatTime } from '@/utils/formatters';

const ICE_SERVERS = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};

export const WebRTCCallOverlay: React.FC = () => {
  const { me, activeCallPeer, endActiveCallTrigger, appTheme, clearVoiceConfig, setClearVoiceConfig, showToast } = useApp();

  const [incomingCall, setIncomingCall] = useState<any | null>(null);
  const [callState, setCallState] = useState<'idle' | 'ringing_in' | 'calling_out' | 'connected'>('idle');
  const [peerInfo, setPeerInfo] = useState<{ uid: string; nick: string; avatar?: string; isVideo: boolean; chatId?: string } | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [screenPickerList, setScreenPickerList] = useState<DesktopScreenSource[] | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [minimized, setMinimized] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callIdRef = useRef<string | null>(null);
  const isCallerRef = useRef(false);
  const connectedRef = useRef(false);
  const durationRef = useRef(0);
  const unsubRef = useRef<Array<() => void>>([]);
  const timerRef = useRef<any>(null);

  useEffect(() => {
    if (!me?.uid) return;
    const unsub = onValue(ref(rtdb, `incoming_call/${me.uid}`), (snap) => {
      const val = snap.val();
      if (!val || !val.callId) {
        if (callState === 'ringing_in') cleanupCall(false);
        return;
      }
      if (Date.now() - (val.at || 0) > 45000) return;
      if (callState === 'idle') {
        setIncomingCall(val);
        setPeerInfo({
          uid: val.callerUid, nick: val.callerNick || 'Собеседник', avatar: val.callerAva || '',
          isVideo: !!val.isVideo, chatId: val.chatId || '',
        });
        setCallState('ringing_in');
        desktopBridge.notify('Входящий звонок', `${val.callerNick || 'Собеседник'} (${val.isVideo ? 'Видео' : 'Аудио'})`, val.chatId || '', false, val.callerAva || '');
      }
    });
    return () => unsub();
  }, [me?.uid, callState]);

  useEffect(() => {
    if (activeCallPeer && me?.uid && callState === 'idle') {
      startOutgoing(activeCallPeer);
    }
  }, [activeCallPeer, me?.uid]);

  useEffect(() => {
    if (callState === 'connected') {
      connectedRef.current = true;
      durationRef.current = 0;
      setDurationSec(0);
      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setDurationSec((s) => s + 1);
      }, 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [callState]);

  const attachStreams = () => {
    if (localVideoRef.current && localStreamRef.current) localVideoRef.current.srcObject = localStreamRef.current;
    if (remoteVideoRef.current && remoteStreamRef.current) remoteVideoRef.current.srcObject = remoteStreamRef.current;
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
      remoteAudioRef.current.play().catch(() => {});
    }
  };

  const cleanupCall = (recordHistory = true) => {
    unsubRef.current.forEach((fn) => { try { fn(); } catch {} });
    unsubRef.current = [];
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    try { pcRef.current?.close(); } catch {}
    pcRef.current = null;

    const cid = callIdRef.current;
    const peer = peerInfo;
    const wasCaller = isCallerRef.current;
    const wasConn = connectedRef.current;
    const dur = durationRef.current;

    callIdRef.current = null;
    isCallerRef.current = false;
    connectedRef.current = false;
    durationRef.current = 0;
    setIncomingCall(null);
    setPeerInfo(null);
    setMicMuted(false);
    setCamOff(false);
    setSharingScreen(false);
    setScreenPickerList(null);
    setDurationSec(0);
    setMinimized(false);
    setCallState('idle');
    endActiveCallTrigger();

    if (me?.uid) remove(ref(rtdb, `incoming_call/${me.uid}`)).catch(() => {});
    if (peer?.uid) remove(ref(rtdb, `incoming_call/${peer.uid}`)).catch(() => {});
    if (cid) update(ref(rtdb, `webrtc_calls/${cid}`), { ended: true }).catch(() => {});

    if (recordHistory && wasCaller && me && peer) {
      const now = Date.now();
      push(ref(rtdb, `call_history/${me.uid}`), {
        peerUid: peer.uid, peerName: peer.nick, peerAva: peer.avatar || '',
        outgoing: true, missed: !wasConn, isVideo: peer.isVideo, durationSec: dur, timestamp: now,
      }).catch(() => {});
      push(ref(rtdb, `call_history/${peer.uid}`), {
        peerUid: me.uid, peerName: me.nick, peerAva: me.avatar || '',
        outgoing: false, missed: !wasConn, isVideo: peer.isVideo, durationSec: dur, timestamp: now,
      }).catch(() => {});
    }
  };

  const createPc = (cid: string, callerSide: boolean) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    pcRef.current = pc;
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        const path = callerSide ? 'callerCandidates' : 'calleeCandidates';
        set(push(ref(rtdb, `webrtc_calls/${cid}/${path}`)), ev.candidate.toJSON()).catch(() => {});
      }
    };
    pc.ontrack = (ev) => {
      if (ev.streams?.[0]) {
        remoteStreamRef.current = ev.streams[0];
        attachStreams();
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') setCallState('connected');
      else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') cleanupCall(true);
    };
    const endUnsub = onValue(ref(rtdb, `webrtc_calls/${cid}/ended`), (s) => {
      if (s.val() === true) cleanupCall(false);
    });
    const remotePath = callerSide ? 'calleeCandidates' : 'callerCandidates';
    const candUnsub = onValue(ref(rtdb, `webrtc_calls/${cid}/${remotePath}`), (s) => {
      const val = s.val() || {};
      Object.values(val).forEach((c: any) => {
        if (c) pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      });
    });
    unsubRef.current.push(endUnsub, candUnsub);
    return pc;
  };

  const acquireMedia = async (isVideo: boolean) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: clearVoiceConfig.echoCancel,
        noiseSuppression: clearVoiceConfig.enabled,
        autoGainControl: clearVoiceConfig.autoGain,
      },
      video: isVideo,
    });
    localStreamRef.current = stream;
    return stream;
  };

  const startOutgoing = async (peer: NonNullable<typeof activeCallPeer>) => {
    if (!me) return;
    setPeerInfo(peer);
    setCallState('calling_out');
    isCallerRef.current = true;
    try {
      const stream = await acquireMedia(peer.isVideo);
      const callNode = push(ref(rtdb, 'webrtc_calls'));
      const cid = callNode.key!;
      callIdRef.current = cid;
      const pc = createPc(cid, true);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      attachStreams();

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await set(callNode, { callerUid: me.uid, calleeUid: peer.uid, offer: { type: offer.type, sdp: offer.sdp }, isVideo: peer.isVideo, ended: false });
      await set(ref(rtdb, `incoming_call/${peer.uid}`), {
        callId: cid, callerUid: me.uid, callerNick: me.nick, callerAva: me.avatar || '', isVideo: peer.isVideo, chatId: peer.chatId || '', at: Date.now(),
      });

      const ansUnsub = onValue(ref(rtdb, `webrtc_calls/${cid}/answer`), async (s) => {
        const ans = s.val();
        if (ans && pc.signalingState !== 'stable') {
          await pc.setRemoteDescription(new RTCSessionDescription(ans));
          setCallState('connected');
        }
      });
      unsubRef.current.push(ansUnsub);
    } catch (e: any) {
      showToast('Ошибка звонка', e?.message || 'Нет доступа к аудио/видео', 'error');
      cleanupCall(false);
    }
  };

  const acceptIncoming = async () => {
    if (!incomingCall || !me) return;
    const cid = incomingCall.callId;
    callIdRef.current = cid;
    isCallerRef.current = false;
    try {
      const stream = await acquireMedia(!!incomingCall.isVideo);
      const pc = createPc(cid, false);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      attachStreams();

      const offerUnsub = onValue(ref(rtdb, `webrtc_calls/${cid}/offer`), async (s) => {
        const off = s.val();
        if (off && !pc.currentRemoteDescription) {
          await pc.setRemoteDescription(new RTCSessionDescription(off));
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          await update(ref(rtdb, `webrtc_calls/${cid}`), { answer: { type: ans.type, sdp: ans.sdp } });
          setCallState('connected');
        }
      });
      unsubRef.current.push(offerUnsub);
      remove(ref(rtdb, `incoming_call/${me.uid}`)).catch(() => {});
    } catch (e: any) {
      showToast('Ошибка приёма', e?.message || '', 'error');
      cleanupCall(false);
    }
  };

  const handleOpenScreenPicker = async () => {
    const sources = await desktopBridge.getScreenSources(['screen', 'window']);
    if (sources.length === 0) {
      showToast('Источники не найдены', undefined, 'error');
      return;
    }
    setScreenPickerList(sources);
  };

  const startScreenShareWithSource = async (sourceId: string) => {
    setScreenPickerList(null);
    try {
      const scrStream = await (navigator.mediaDevices as any).getUserMedia({
        audio: false,
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId } },
      });
      const vTrack = scrStream.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && vTrack) await sender.replaceTrack(vTrack);
      else if (vTrack && pcRef.current && localStreamRef.current) pcRef.current.addTrack(vTrack, localStreamRef.current);
      if (localVideoRef.current) localVideoRef.current.srcObject = scrStream;
      setSharingScreen(true);
      vTrack.onended = () => setSharingScreen(false);
    } catch (e: any) {
      showToast('Ошибка демонстрации экрана', e?.message || '', 'error');
    }
  };

  if (callState === 'idle') return null;

  if (minimized) {
    return (
      <div
        onClick={() => setMinimized(false)}
        style={{
          position: 'fixed', top: 44, right: 20, zIndex: 1390,
          background: appTheme.glassStrong, border: `1px solid ${appTheme.accent}`,
          borderRadius: 999, padding: '6px 14px', display: 'flex', alignItems: 'center', gap: 10,
          cursor: 'pointer', boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
        }}
      >
        <FramedAvatar uri={peerInfo?.avatar} name={peerInfo?.nick || '?'} size={28} />
        <span style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700 }}>{peerInfo?.nick}</span>
        <span style={{ color: '#34d399', fontSize: 12, fontWeight: 700 }}>
          {callState === 'connected' ? formatDuration(durationSec) : 'Вызов...'}
        </span>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); cleanupCall(true); }}
          style={{ border: 'none', background: '#ef4444', color: '#fff', borderRadius: '50%', width: 24, height: 24, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <PhoneOff size={12} />
        </button>
      </div>
    );
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(5,9,20,0.86)', backdropFilter: 'blur(20px)', zIndex: 1390, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <audio ref={remoteAudioRef} autoPlay />
      <div style={{ width: 520, maxWidth: '94vw', background: appTheme.glassStrong, border: `1px solid ${appTheme.border}`, borderRadius: 24, padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setClearVoiceConfig({ ...clearVoiceConfig, enabled: !clearVoiceConfig.enabled })}
            style={{ background: clearVoiceConfig.enabled ? 'rgba(52,211,153,0.16)' : 'rgba(255,255,255,0.06)', color: clearVoiceConfig.enabled ? '#34d399' : appTheme.textSub, border: 'none', borderRadius: 999, padding: '4px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
          >
            🎙️ ClearVoice {clearVoiceConfig.enabled ? 'ON' : 'OFF'}
          </button>
          <button type="button" onClick={() => setMinimized(true)} style={{ background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: 8, color: appTheme.text, padding: 6, cursor: 'pointer' }}>
            <Minimize2 size={15} />
          </button>
        </div>

        {(peerInfo?.isVideo || sharingScreen) && (
          <div style={{ position: 'relative', width: '100%', height: 260, background: '#000', borderRadius: 16, overflow: 'hidden' }}>
            <video ref={remoteVideoRef} autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <video ref={localVideoRef} autoPlay muted playsInline style={{ position: 'absolute', bottom: 10, right: 10, width: 120, height: 84, borderRadius: 10, objectFit: 'cover', border: '1.5px solid rgba(255,255,255,0.4)' }} />
          </div>
        )}

        <FramedAvatar uri={peerInfo?.avatar} name={peerInfo?.nick || '?'} size={76} />
        <div style={{ textAlign: 'center' }}>
          <div style={{ color: appTheme.text, fontSize: 20, fontWeight: 800 }}>{peerInfo?.nick || 'Собеседник'}</div>
          <div style={{ color: appTheme.textSub, fontSize: 13, marginTop: 4 }}>
            {callState === 'ringing_in' ? 'Входящий звонок...' : callState === 'calling_out' ? 'Вызов...' : formatDuration(durationSec)}
          </div>
        </div>

        {callState === 'ringing_in' ? (
          <div style={{ display: 'flex', gap: 20 }}>
            <button type="button" onClick={() => cleanupCall(false)} style={{ width: 58, height: 58, borderRadius: '50%', border: 'none', background: '#ef4444', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <PhoneOff size={24} />
            </button>
            <button type="button" onClick={acceptIncoming} style={{ width: 58, height: 58, borderRadius: '50%', border: 'none', background: '#22c55e', color: '#000', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <PhoneIncoming size={24} />
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 14 }}>
            <button
              type="button"
              onClick={() => {
                const next = !micMuted;
                setMicMuted(next);
                localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
              }}
              style={{ width: 48, height: 48, borderRadius: '50%', border: 'none', background: micMuted ? '#ef4444' : 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              {micMuted ? <MicOff size={20} /> : <Mic size={20} />}
            </button>
            {peerInfo?.isVideo && (
              <button
                type="button"
                onClick={() => {
                  const next = !camOff;
                  setCamOff(next);
                  localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !next; });
                }}
                style={{ width: 48, height: 48, borderRadius: '50%', border: 'none', background: camOff ? '#ef4444' : 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                {camOff ? <VideoOff size={20} /> : <Video size={20} />}
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenScreenPicker}
              title="Демонстрация экрана или окна Windows"
              style={{ width: 48, height: 48, borderRadius: '50%', border: 'none', background: sharingScreen ? appTheme.accent : 'rgba(255,255,255,0.1)', color: sharingScreen ? '#000' : '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <Monitor size={20} />
            </button>
            <button
              type="button"
              onClick={() => cleanupCall(true)}
              style={{ width: 48, height: 48, borderRadius: '50%', border: 'none', background: '#ef4444', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <PhoneOff size={20} />
            </button>
          </div>
        )}

        {screenPickerList && (
          <div style={{ width: '100%', maxHeight: 200, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 6 }}>
            {screenPickerList.map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() => startScreenShareWithSource(s.id)}
                style={{ background: 'rgba(255,255,255,0.06)', border: `1px solid ${appTheme.border}`, borderRadius: 10, padding: 6, cursor: 'pointer', color: appTheme.text, fontSize: 10.5 }}
              >
                {s.thumbnail && <img src={s.thumbnail} alt="" style={{ width: '100%', height: 64, objectFit: 'cover', borderRadius: 6, marginBottom: 4 }} />}
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const CallsHistoryPane: React.FC = () => {
  const { me, usersMap, appTheme, startCall } = useApp();
  const [history, setHistory] = useState<any[]>([]);

  useEffect(() => {
    if (!me?.uid) return;
    return onValue(ref(rtdb, `call_history/${me.uid}`), (snap) => {
      const val = snap.val() || {};
      const list = Object.keys(val).map((k) => ({ id: k, ...val[k] })).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      setHistory(list);
    });
  }, [me?.uid]);

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
      <h2 style={{ color: appTheme.text, fontSize: 18, fontWeight: 800, marginBottom: 14 }}>📞 История звонков</h2>
      {history.length === 0 ? (
        <div style={{ color: appTheme.textSub, fontSize: 13 }}>История звонков пока пуста</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 680 }}>
          {history.map((h) => {
            const u = usersMap[h.peerUid];
            return (
              <div
                key={h.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
                  borderRadius: 14, background: appTheme.glass, border: `1px solid ${appTheme.border}`,
                }}
              >
                <FramedAvatar uri={u?.avatar || h.peerAva} name={u?.nick || h.peerName} size={40} frameId={u?.steamFrame} />
                <div style={{ flex: 1 }}>
                  <div style={{ color: appTheme.text, fontWeight: 700, fontSize: 13.5 }}>{u?.nick || h.peerName || 'Собеседник'}</div>
                  <div style={{ color: h.missed ? '#f87171' : appTheme.textSub, fontSize: 11.5 }}>
                    {h.outgoing ? '↗️ Исходящий' : '↙️ Входящий'} · {h.isVideo ? 'Видео' : 'Аудио'}
                    {h.durationSec > 0 ? ` · ${formatDuration(h.durationSec)}` : h.missed ? ' · Пропущен' : ''} · {formatTime(h.timestamp)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => startCall({ uid: h.peerUid, nick: u?.nick || h.peerName, avatar: u?.avatar || h.peerAva, isVideo: false })}
                  style={{ background: appTheme.accentSoft, color: appTheme.accent, border: 'none', borderRadius: '50%', width: 34, height: 34, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Phone size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const GroupVoiceRoomBanner: React.FC<{ chatId: string }> = ({ chatId }) => {
  const { me, usersMap, appTheme } = useApp();
  const [participants, setParticipants] = useState<any[]>([]);
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    return onValue(ref(rtdb, `voice_rooms/${chatId}/participants`), (snap) => {
      const val = snap.val() || {};
      const list = Object.keys(val).map((uid) => ({ uid, ...val[uid] }));
      setParticipants(list);
      setJoined(!!(me?.uid && val[me.uid]));
    });
  }, [chatId, me?.uid]);

  if (participants.length === 0 && !joined) return null;

  const myPart = participants.find((p) => p.uid === me?.uid);

  return (
    <div style={{ padding: '7px 14px', background: 'rgba(16,185,129,0.12)', borderBottom: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Volume2 size={16} color="#34d399" />
        <span style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700 }}>Голосовой эфир · {participants.length} участн.</span>
        <div style={{ display: 'flex', gap: 4 }}>
          {participants.slice(0, 5).map((p) => (
            <span key={p.uid} style={{ fontSize: 11, color: appTheme.textSub, background: 'rgba(255,255,255,0.08)', padding: '2px 7px', borderRadius: 999 }}>
              {p.handRaised ? '✋ ' : ''}{usersMap[p.uid]?.nick || p.nick || 'Участник'}{p.muted ? ' 🔇' : ''}
            </span>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {!joined ? (
          <button
            type="button"
            onClick={() => me && set(ref(rtdb, `voice_rooms/${chatId}/participants/${me.uid}`), { nick: me.nick, muted: false, handRaised: false, at: Date.now() })}
            style={{ border: 'none', borderRadius: 9, background: '#22c55e', color: '#000', padding: '4px 12px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}
          >
            Присоединиться
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                if (me) update(ref(rtdb, `voice_rooms/${chatId}/participants/${me.uid}`), { muted: next });
              }}
              style={{ border: 'none', borderRadius: 9, background: 'rgba(255,255,255,0.1)', color: appTheme.text, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}
            >
              {muted ? 'Микр. выкл' : 'Микр. вкл'}
            </button>
            <button
              type="button"
              onClick={() => me && update(ref(rtdb, `voice_rooms/${chatId}/participants/${me.uid}`), { handRaised: !myPart?.handRaised })}
              style={{ border: 'none', borderRadius: 9, background: 'rgba(255,255,255,0.1)', color: appTheme.text, padding: '4px 9px', fontSize: 12, cursor: 'pointer' }}
            >
              ✋
            </button>
            <button
              type="button"
              onClick={() => me && remove(ref(rtdb, `voice_rooms/${chatId}/participants/${me.uid}`))}
              style={{ border: 'none', borderRadius: 9, background: '#ef4444', color: '#fff', padding: '4px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              Выйти
            </button>
          </>
        )}
      </div>
    </div>
  );
};
