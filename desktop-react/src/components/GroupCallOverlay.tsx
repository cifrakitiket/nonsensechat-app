import React, { useEffect, useRef, useState } from 'react';
import {
  get,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  serverTimestamp,
  set,
  update,
} from 'firebase/database';
import {
  Hand,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  PhoneOff,
  Users,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { rtdb } from '@/services/firebase';
import { useApp } from '@/context/AppContext';
import { DesktopScreenSource } from '@/types';
import { FramedAvatar } from './AvatarView';
import { desktopBridge } from '@/services/desktopBridge';
import { formatDuration } from '@/utils/formatters';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface GroupParticipant {
  uid: string;
  nick: string;
  avatar?: string;
  isMuted?: boolean;
  isCamOn?: boolean;
  isScreenOn?: boolean;
  handRaised?: boolean;
  joinedAt?: number;
}

interface PeerMeshEntry {
  uid: string;
  pc: RTCPeerConnection;
  audioEl?: HTMLAudioElement;
  videoStream?: MediaStream | null;
  queuedCandidates: RTCIceCandidateInit[];
}

export const GroupCallOverlay: React.FC = () => {
  const { me, usersMap, appTheme, activeGroupCall, endGroupCallTrigger, clearVoiceConfig, setClearVoiceConfig, showToast } = useApp();

  const [participants, setParticipants] = useState<Record<string, GroupParticipant>>({});
  const [remoteVideoMap, setRemoteVideoMap] = useState<Record<string, MediaStream | null>>({});
  const [speakingMap, setSpeakingMap] = useState<Record<string, boolean>>({});
  const [barsMap, setBarsMap] = useState<Record<string, number>>({});
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);

  const [micMuted, setMicMuted] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [spotlightUid, setSpotlightUid] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [statusText, setStatusText] = useState('Подключение к группе...');

  const [screenPickerList, setScreenPickerList] = useState<DesktopScreenSource[] | null>(null);
  const [shareAudio, setShareAudio] = useState(true);
  const [pipPos, setPipPos] = useState({ x: Math.max(20, window.innerWidth - 320), y: 48 });

  const activeChatRef = useRef<string | null>(null);
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localCamStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Record<string, PeerMeshEntry>>({});
  const unsubRef = useRef<Array<() => void>>([]);
  const durationTimerRef = useRef<any>(null);
  const vadTimerRef = useRef<any>(null);
  const pipDragRef = useRef<{ dx: number; dy: number } | null>(null);
  const micMutedRef = useRef(false);

  useEffect(() => { micMutedRef.current = micMuted; }, [micMuted]);
  useEffect(() => { if (activeGroupCall) setMinimized(false); }, [activeGroupCall?._reqAt]);

  const activeChatId = activeGroupCall?.chatId || '';

  const cleanupGroupCall = async (removeRemote = true) => {
    const cid = activeChatRef.current;
    const uid = me?.uid;
    activeChatRef.current = null;

    if (durationTimerRef.current) clearInterval(durationTimerRef.current);
    if (vadTimerRef.current) clearInterval(vadTimerRef.current);
    durationTimerRef.current = null;
    vadTimerRef.current = null;

    unsubRef.current.forEach((u) => { try { u(); } catch {} });
    unsubRef.current = [];

    Object.values(peersRef.current).forEach((entry) => {
      try { entry.pc.close(); } catch {}
      if (entry.audioEl) {
        try { entry.audioEl.pause(); entry.audioEl.remove(); } catch {}
      }
    });
    peersRef.current = {};

    localAudioStreamRef.current?.getTracks().forEach((t) => t.stop());
    localCamStreamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localAudioStreamRef.current = null;
    localCamStreamRef.current = null;
    localScreenStreamRef.current = null;

    if (removeRemote && cid && uid) {
      try {
        await remove(ref(rtdb, `group_calls/${cid}/participants/${uid}`));
        await remove(ref(rtdb, `group_calls/${cid}/signals/${uid}`));
        await remove(ref(rtdb, `group_calls/${cid}/candidates/${uid}`));
        const remSnap = await get(ref(rtdb, `group_calls/${cid}/participants`));
        const remaining = remSnap.val();
        if (!remaining || Object.keys(remaining).length === 0) {
          await update(ref(rtdb, `group_calls/${cid}`), {
            active: false,
            endedAt: serverTimestamp(),
          });
        }
      } catch {}
    }

    setParticipants({});
    setRemoteVideoMap({});
    setSpeakingMap({});
    setBarsMap({});
    setLocalVideoStream(null);
    setMicMuted(false);
    setCamOn(false);
    setScreenOn(false);
    setHandRaised(false);
    setMinimized(false);
    setSpotlightUid(null);
    setScreenPickerList(null);
    setDurationSec(0);
    endGroupCallTrigger();
  };

  const getCurrentOutgoingVideoTrack = (): MediaStreamTrack | null => {
    if (localScreenStreamRef.current) {
      const t = localScreenStreamRef.current.getVideoTracks()[0];
      if (t && t.readyState === 'live') return t;
    }
    if (localCamStreamRef.current) {
      const t = localCamStreamRef.current.getVideoTracks()[0];
      if (t && t.readyState === 'live') return t;
    }
    return null;
  };

  const renegotiatePeer = async (cid: string, remoteUid: string) => {
    const entry = peersRef.current[remoteUid];
    if (!entry || !me?.uid) return;
    try {
      const offer = await entry.pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
      await entry.pc.setLocalDescription(offer);
      await set(ref(rtdb, `group_calls/${cid}/signals/${remoteUid}/${me.uid}`), {
        type: 'offer',
        sdp: offer.sdp,
        at: Date.now(),
      });
    } catch {}
  };

  const syncVideoTrackToAllPeers = async (cid: string, track: MediaStreamTrack | null, streamForAdd?: MediaStream | null) => {
    const uids = Object.keys(peersRef.current);
    for (const remoteUid of uids) {
      const entry = peersRef.current[remoteUid];
      if (!entry) continue;
      const vSender = entry.pc.getSenders().find((s) => s.track?.kind === 'video' || (!s.track && s.dtmf === null));
      if (track) {
        if (vSender) {
          await vSender.replaceTrack(track).catch(() => {});
          await renegotiatePeer(cid, remoteUid);
        } else if (streamForAdd) {
          entry.pc.addTrack(track, streamForAdd);
          await renegotiatePeer(cid, remoteUid);
        }
      } else if (vSender && vSender.track) {
        await vSender.replaceTrack(null).catch(() => {});
      }
    }
  };

  const drainQueuedCandidates = async (remoteUid: string) => {
    const entry = peersRef.current[remoteUid];
    if (!entry || !entry.pc.remoteDescription) return;
    while (entry.queuedCandidates.length > 0) {
      const c = entry.queuedCandidates.shift();
      if (c) await entry.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
  };

  const closePeer = (remoteUid: string) => {
    const entry = peersRef.current[remoteUid];
    if (!entry) return;
    try { entry.pc.close(); } catch {}
    if (entry.audioEl) {
      try { entry.audioEl.pause(); entry.audioEl.remove(); } catch {}
    }
    delete peersRef.current[remoteUid];
    setRemoteVideoMap((prev) => {
      const next = { ...prev };
      delete next[remoteUid];
      return next;
    });
  };

  const createOrGetPeer = async (cid: string, remoteUid: string, isInitiator: boolean): Promise<PeerMeshEntry> => {
    if (peersRef.current[remoteUid]) return peersRef.current[remoteUid];

    const pc = new RTCPeerConnection(ICE_SERVERS);
    const entry: PeerMeshEntry = { uid: remoteUid, pc, queuedCandidates: [] };
    peersRef.current[remoteUid] = entry;

    try {
      pc.addTransceiver('audio', { direction: 'sendrecv' });
      pc.addTransceiver('video', { direction: 'sendrecv' });
    } catch {}

    const audioTrack = localAudioStreamRef.current?.getAudioTracks()[0];
    if (audioTrack && localAudioStreamRef.current) {
      const aSender = pc.getSenders().find((s) => s.track?.kind === 'audio' || s.dtmf !== null);
      if (aSender) await aSender.replaceTrack(audioTrack).catch(() => {});
      else pc.addTrack(audioTrack, localAudioStreamRef.current);
    }

    const vTrack = getCurrentOutgoingVideoTrack();
    if (vTrack) {
      const srcStream = localScreenStreamRef.current || localCamStreamRef.current || new MediaStream([vTrack]);
      const vSender = pc.getSenders().find((s) => s.track?.kind === 'video' || (!s.track && s.dtmf === null));
      if (vSender) await vSender.replaceTrack(vTrack).catch(() => {});
      else pc.addTrack(vTrack, srcStream);
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && activeChatRef.current && me?.uid) {
        set(push(ref(rtdb, `group_calls/${cid}/candidates/${remoteUid}/${me.uid}`)), {
          candidate: ev.candidate.toJSON(),
          at: Date.now(),
        }).catch(() => {});
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams?.[0] || new MediaStream([ev.track]);
      if (ev.track.kind === 'audio') {
        if (!entry.audioEl) {
          const audio = document.createElement('audio');
          audio.autoplay = true;
          (audio as any).playsInline = true;
          audio.style.display = 'none';
          document.body.appendChild(audio);
          entry.audioEl = audio;
        }
        entry.audioEl.srcObject = stream;
        entry.audioEl.play().catch(() => {});
      } else if (ev.track.kind === 'video') {
        const vOnly = new MediaStream(stream.getVideoTracks().length ? stream.getVideoTracks() : [ev.track]);
        entry.videoStream = vOnly;
        setRemoteVideoMap((prev) => ({ ...prev, [remoteUid]: vOnly }));
      }
    };

    if (isInitiator && me?.uid) {
      try {
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
        await pc.setLocalDescription(offer);
        await set(ref(rtdb, `group_calls/${cid}/signals/${remoteUid}/${me.uid}`), {
          type: 'offer',
          sdp: offer.sdp,
          at: Date.now(),
        });
      } catch {}
    }

    return entry;
  };

  useEffect(() => {
    if (!activeGroupCall || !me?.uid) return;
    const cid = activeGroupCall.chatId;
    if (activeChatRef.current === cid) return;

    let cancelled = false;
    activeChatRef.current = cid;
    const wantVideo = Boolean(activeGroupCall.initialVideo);
    setStatusText('Подключение к группе...');
    setDurationSec(0);
    setMicMuted(false);
    setCamOn(wantVideo);

    const startMesh = async () => {
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: clearVoiceConfig.echoCancel,
            noiseSuppression: clearVoiceConfig.enabled,
            autoGainControl: clearVoiceConfig.autoGain,
          },
          video: false,
        });
        if (cancelled) {
          audioStream.getTracks().forEach((t) => t.stop());
          return;
        }
        localAudioStreamRef.current = audioStream;

        if (wantVideo) {
          try {
            const camStream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: false,
            });
            if (!cancelled) {
              localCamStreamRef.current = camStream;
              setLocalVideoStream(new MediaStream(camStream.getVideoTracks()));
            } else {
              camStream.getTracks().forEach((t) => t.stop());
            }
          } catch {
            setCamOn(false);
          }
        }

        const roomRef = ref(rtdb, `group_calls/${cid}`);
        await update(roomRef, {
          active: true,
          chatId: cid,
          chatName: activeGroupCall.chatName || 'Групповой звонок',
        });

        const myAva = me.avatar && !me.avatar.startsWith('data:') ? me.avatar : '';
        const myData: GroupParticipant = {
          uid: me.uid,
          nick: me.nick || 'Пользователь',
          avatar: myAva,
          isMuted: false,
          isCamOn: wantVideo && !!localCamStreamRef.current,
          isScreenOn: false,
          handRaised: false,
          joinedAt: Date.now(),
        };

        const myPartRef = ref(rtdb, `group_calls/${cid}/participants/${me.uid}`);
        const mySigRef = ref(rtdb, `group_calls/${cid}/signals/${me.uid}`);
        const myCandRef = ref(rtdb, `group_calls/${cid}/candidates/${me.uid}`);

        await set(myPartRef, myData);
        onDisconnect(myPartRef).remove().catch(() => {});
        onDisconnect(mySigRef).remove().catch(() => {});
        onDisconnect(myCandRef).remove().catch(() => {});

        const snap = await get(ref(rtdb, `group_calls/${cid}/participants`));
        const existing = snap.val() || {};
        if (!cancelled) setParticipants(existing);

        for (const pUid of Object.keys(existing)) {
          if (pUid !== me.uid && !cancelled) {
            await createOrGetPeer(cid, pUid, true);
          }
        }

        const partsRef = ref(rtdb, `group_calls/${cid}/participants`);
        const uAdd = onChildAdded(partsRef, (s) => {
          const p = s.val() as GroupParticipant;
          if (!p?.uid) return;
          setParticipants((prev) => ({ ...prev, [p.uid]: p }));
        });
        const uChg = onChildChanged(partsRef, (s) => {
          const p = s.val() as GroupParticipant;
          if (!p?.uid) return;
          setParticipants((prev) => ({ ...prev, [p.uid]: p }));
        });
        const uRem = onChildRemoved(partsRef, (s) => {
          const pUid = s.val()?.uid || s.key;
          if (!pUid || pUid === me.uid) return;
          closePeer(pUid);
          setParticipants((prev) => {
            const next = { ...prev };
            delete next[pUid];
            return next;
          });
        });

        const handleSignal = async (fromUid: string | null, sig: any) => {
          if (!fromUid || fromUid === me.uid || !sig?.type || !sig?.sdp) return;
          if (sig.type === 'offer') {
            const entry = await createOrGetPeer(cid, fromUid, false);
            const polite = me.uid < fromUid;
            const offerCollision = entry.pc.signalingState !== 'stable';
            if (offerCollision && !polite) return;
            try {
              if (offerCollision) {
                await entry.pc.setLocalDescription({ type: 'rollback' } as any);
              }
              await entry.pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: sig.sdp }));
              await drainQueuedCandidates(fromUid);
              const ans = await entry.pc.createAnswer();
              await entry.pc.setLocalDescription(ans);
              await set(ref(rtdb, `group_calls/${cid}/signals/${fromUid}/${me.uid}`), {
                type: 'answer',
                sdp: ans.sdp,
                at: Date.now(),
              });
            } catch {}
          } else if (sig.type === 'answer') {
            const entry = peersRef.current[fromUid];
            if (entry && (entry.pc.signalingState === 'have-local-offer' || !entry.pc.currentRemoteDescription)) {
              try {
                await entry.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: sig.sdp }));
                await drainQueuedCandidates(fromUid);
              } catch {}
            }
          }
        };

        const sigAdd = onChildAdded(mySigRef, (s) => handleSignal(s.key, s.val()));
        const sigChg = onChildChanged(mySigRef, (s) => handleSignal(s.key, s.val()));

        const handleCandNode = (fromUid: string | null, candsObj: any) => {
          if (!fromUid || !candsObj || typeof candsObj !== 'object') return;
          Object.values(candsObj).forEach((item: any) => {
            const cand = item?.candidate;
            if (!cand) return;
            const entry = peersRef.current[fromUid];
            if (!entry || !entry.pc.remoteDescription) {
              if (entry) entry.queuedCandidates.push(cand);
              return;
            }
            entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          });
        };
        const candAdd = onChildAdded(myCandRef, (s) => handleCandNode(s.key, s.val()));
        const candChg = onChildChanged(myCandRef, (s) => handleCandNode(s.key, s.val()));

        unsubRef.current.push(uAdd, uChg, uRem, sigAdd, sigChg, candAdd, candChg);

        setStatusText('В эфире');
        durationTimerRef.current = setInterval(() => setDurationSec((s) => s + 1), 1000);

        // Native WebRTC receiver audioLevel + local sender audioLevel + connection signal bars
        vadTimerRef.current = setInterval(async () => {
          const nextSpeak: Record<string, boolean> = {};
          const nextBars: Record<string, number> = {};
          let localLvl = 0;

          for (const [rUid, entry] of Object.entries(peersRef.current)) {
            const rec = entry.pc.getReceivers().find((r) => r.track?.kind === 'audio');
            if (rec && typeof rec.getSynchronizationSources === 'function') {
              const srcs = rec.getSynchronizationSources();
              if (srcs?.[0] && typeof srcs[0].audioLevel === 'number') {
                nextSpeak[rUid] = srcs[0].audioLevel > 0.032;
              }
            }
            try {
              const stats = await entry.pc.getStats();
              let rtt = 0;
              stats.forEach((st: any) => {
                if (st.type === 'candidate-pair' && st.state === 'succeeded' && typeof st.currentRoundTripTime === 'number') {
                  rtt = st.currentRoundTripTime * 1000;
                }
              });
              nextBars[rUid] = rtt > 350 ? 1 : rtt > 200 ? 2 : rtt > 110 ? 3 : 4;
            } catch {
              nextBars[rUid] = 4;
            }
          }

          if (!micMutedRef.current) {
            const firstEntry = Object.values(peersRef.current)[0];
            const aSender = firstEntry?.pc.getSenders().find((s) => s.track?.kind === 'audio');
            if (aSender) {
              try {
                const st = await aSender.getStats();
                st.forEach((rep: any) => {
                  if (rep.type === 'media-source' && typeof rep.audioLevel === 'number') {
                    localLvl = Math.max(localLvl, rep.audioLevel);
                  }
                });
              } catch {}
            }
          }
          nextSpeak[me.uid] = !micMutedRef.current && localLvl > 0.032;
          setSpeakingMap(nextSpeak);
          setBarsMap(nextBars);
        }, 180);
      } catch (e: any) {
        showToast('Ошибка группового звонка', e?.message || 'Нет доступа к микрофону', 'error');
        cleanupGroupCall(true);
      }
    };

    startMesh();

    const onUnload = () => { cleanupGroupCall(true); };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [activeChatId, me?.uid]);

  if (!activeGroupCall || !me) return null;

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    localAudioStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    update(ref(rtdb, `group_calls/${activeChatId}/participants/${me.uid}`), { isMuted: next }).catch(() => {});
  };

  const toggleCamera = async () => {
    const next = !camOn;
    try {
      if (next) {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        localCamStreamRef.current = s;
        const vt = s.getVideoTracks()[0];
        if (!screenOn && vt) {
          setLocalVideoStream(new MediaStream([vt]));
          await syncVideoTrackToAllPeers(activeChatId, vt, s);
        }
        setCamOn(true);
        await update(ref(rtdb, `group_calls/${activeChatId}/participants/${me.uid}`), { isCamOn: true });
      } else {
        localCamStreamRef.current?.getTracks().forEach((t) => t.stop());
        localCamStreamRef.current = null;
        if (!screenOn) {
          setLocalVideoStream(null);
          await syncVideoTrackToAllPeers(activeChatId, null);
        }
        setCamOn(false);
        await update(ref(rtdb, `group_calls/${activeChatId}/participants/${me.uid}`), { isCamOn: false });
      }
    } catch (e: any) {
      showToast('Камера недоступна', e?.message || '', 'error');
    }
  };

  const stopScreenShare = async () => {
    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenStreamRef.current = null;
    setScreenOn(false);
    const camTrack = camOn ? localCamStreamRef.current?.getVideoTracks()[0] || null : null;
    setLocalVideoStream(camTrack ? new MediaStream([camTrack]) : null);
    await syncVideoTrackToAllPeers(activeChatId, camTrack, localCamStreamRef.current);
    await update(ref(rtdb, `group_calls/${activeChatId}/participants/${me.uid}`), {
      isScreenOn: false,
      isCamOn: !!camTrack,
    }).catch(() => {});
  };

  const startScreenShareWithSource = async (sourceId: string) => {
    setScreenPickerList(null);
    try {
      let scrStream: MediaStream;
      if (shareAudio) {
        try {
          scrStream = await (navigator.mediaDevices as any).getUserMedia({
            audio: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId } },
            video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId } },
          });
        } catch {
          scrStream = await (navigator.mediaDevices as any).getUserMedia({
            audio: false,
            video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId } },
          });
        }
      } else {
        scrStream = await (navigator.mediaDevices as any).getUserMedia({
          audio: false,
          video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId } },
        });
      }
      localScreenStreamRef.current = scrStream;
      const vt = scrStream.getVideoTracks()[0];
      if (!vt) return;
      setScreenOn(true);
      setLocalVideoStream(new MediaStream([vt]));
      await syncVideoTrackToAllPeers(activeChatId, vt, scrStream);
      await update(ref(rtdb, `group_calls/${activeChatId}/participants/${me.uid}`), { isScreenOn: true });
      vt.onended = () => { stopScreenShare(); };
    } catch (e: any) {
      showToast('Ошибка показа экрана', e?.message || '', 'error');
    }
  };

  const toggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    update(ref(rtdb, `group_calls/${activeChatId}/participants/${me.uid}`), { handRaised: next }).catch(() => {});
  };

  const otherUids = Object.keys(participants).filter((u) => u !== me.uid);
  const allUids = [me.uid, ...otherUids];
  const visibleUids = spotlightUid && allUids.includes(spotlightUid) ? [spotlightUid] : allUids;

  if (minimized) {
    return (
      <div
        onMouseDown={(e) => {
          pipDragRef.current = { dx: e.clientX - pipPos.x, dy: e.clientY - pipPos.y };
          const onMove = (mv: MouseEvent) => {
            if (!pipDragRef.current) return;
            setPipPos({
              x: Math.max(8, Math.min(window.innerWidth - 290, mv.clientX - pipDragRef.current.dx)),
              y: Math.max(34, Math.min(window.innerHeight - 90, mv.clientY - pipDragRef.current.dy)),
            });
          };
          const onUp = () => {
            pipDragRef.current = null;
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
          };
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
        }}
        style={{
          position: 'fixed', left: pipPos.x, top: pipPos.y, zIndex: 1392,
          background: appTheme.glassStrong, border: `1px solid ${appTheme.accent}`,
          borderRadius: 999, padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 9,
          cursor: 'grab', boxShadow: '0 10px 30px rgba(0,0,0,0.55)', backdropFilter: 'blur(18px)',
        }}
      >
        <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'rgba(52,211,153,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#34d399' }}>
          <Users size={15} />
        </div>
        <div onClick={() => setMinimized(false)} style={{ cursor: 'pointer', minWidth: 90 }}>
          <div style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {activeGroupCall.chatName}
          </div>
          <div style={{ color: '#34d399', fontSize: 11, fontWeight: 700 }}>
            {allUids.length} уч. · {formatDuration(durationSec)}
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); toggleMic(); }}
          style={{ border: 'none', background: micMuted ? '#ef4444' : 'rgba(255,255,255,0.1)', color: '#fff', borderRadius: '50%', width: 26, height: 26, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          {micMuted ? <MicOff size={12} /> : <Mic size={12} />}
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); cleanupGroupCall(true); }}
          style={{ border: 'none', background: '#ef4444', color: '#fff', borderRadius: '50%', width: 26, height: 26, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <PhoneOff size={12} />
        </button>
      </div>
    );
  }

  const cols = visibleUids.length <= 1 ? 1 : visibleUids.length <= 4 ? 2 : 3;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(6, 11, 20, 0.9)', backdropFilter: 'blur(22px)', zIndex: 1392, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 880, maxWidth: '94vw', maxHeight: '90vh', background: appTheme.glassStrong, border: `1px solid ${appTheme.border}`, borderRadius: 22, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <FramedAvatar uri={activeGroupCall.avatar} name={activeGroupCall.chatName} size={36} />
            <div>
              <div style={{ color: appTheme.text, fontWeight: 800, fontSize: 15 }}>{activeGroupCall.chatName}</div>
              <div style={{ color: appTheme.accent, fontSize: 12 }}>
                {statusText} · {allUids.length} участн. · {formatDuration(durationSec)}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => setClearVoiceConfig({ ...clearVoiceConfig, enabled: !clearVoiceConfig.enabled })}
              style={{ background: clearVoiceConfig.enabled ? 'rgba(52,211,153,0.16)' : 'rgba(255,255,255,0.06)', color: clearVoiceConfig.enabled ? '#34d399' : appTheme.textSub, border: 'none', borderRadius: 999, padding: '4px 10px', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
            >
              🎙️ ClearVoice {clearVoiceConfig.enabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              title="Свернуть в мини-окно"
              style={{ background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: 9, color: appTheme.text, padding: 7, cursor: 'pointer', display: 'flex' }}
            >
              <Minimize2 size={16} />
            </button>
          </div>
        </div>

        {/* Mesh Participants Grid */}
        <div
          style={{
            flex: 1,
            minHeight: 280,
            maxHeight: '58vh',
            overflowY: 'auto',
            display: 'grid',
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gap: 10,
          }}
        >
          {visibleUids.map((uid) => {
            const isLocal = uid === me.uid;
            const p = isLocal
              ? { uid: me.uid, nick: `${me.nick} (Вы)`, avatar: me.avatar, isMuted: micMuted, isCamOn: camOn, isScreenOn: screenOn, handRaised }
              : participants[uid] || { uid, nick: usersMap[uid]?.nick || 'Участник', avatar: usersMap[uid]?.avatar };
            const stream = isLocal ? localVideoStream : remoteVideoMap[uid] || null;
            const hasVideo = Boolean(stream && (p.isCamOn || p.isScreenOn));
            const isSpeaking = Boolean(speakingMap[uid]);
            const sigBars = barsMap[uid] ?? 4;

            return (
              <div
                key={uid}
                onDoubleClick={() => setSpotlightUid((cur) => (cur === uid ? null : uid))}
                style={{
                  position: 'relative',
                  minHeight: spotlightUid ? 360 : 185,
                  borderRadius: 16,
                  overflow: 'hidden',
                  background: '#0c1320',
                  border: `2px solid ${isSpeaking ? '#4ade80' : 'rgba(255,255,255,0.08)'}`,
                  boxShadow: isSpeaking ? '0 0 18px rgba(74,222,128,0.28)' : 'none',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'border-color 0.14s ease, box-shadow 0.14s ease',
                }}
              >
                {hasVideo && stream ? (
                  <video
                    autoPlay
                    playsInline
                    muted
                    ref={(el) => {
                      if (el && el.srcObject !== stream) {
                        el.srcObject = stream;
                        el.play().catch(() => {});
                      }
                    }}
                    style={{ width: '100%', height: '100%', objectFit: p.isScreenOn ? 'contain' : 'cover', background: '#000' }}
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                    <div className={isSpeaking ? 'tg-vad-ring' : undefined} style={{ borderRadius: '50%' }}>
                      <FramedAvatar uri={p.avatar || usersMap[uid]?.avatar} name={p.nick || '?'} size={68} frameId={usersMap[uid]?.steamFrame} />
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setSpotlightUid((cur) => (cur === uid ? null : uid))}
                  title={spotlightUid === uid ? 'Вернуть сетку' : 'Закрепить участника'}
                  style={{ position: 'absolute', top: 8, right: 8, width: 28, height: 28, borderRadius: 8, border: 'none', background: 'rgba(0,0,0,0.52)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  {spotlightUid === uid ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                </button>

                {!isLocal && (
                  <div title={`Сигнал: ${sigBars}/4`} style={{ position: 'absolute', top: 10, left: 10, display: 'inline-flex', alignItems: 'flex-end', gap: 2, height: 12, background: 'rgba(0,0,0,0.45)', padding: '3px 5px', borderRadius: 6 }}>
                    {[1, 2, 3, 4].map((b) => (
                      <span key={b} style={{ width: 2.5, height: 3 + b * 2, borderRadius: 1, background: b <= sigBars ? '#4ade80' : 'rgba(255,255,255,0.22)' }} />
                    ))}
                  </div>
                )}

                <div style={{ position: 'absolute', left: 8, right: 8, bottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, background: 'rgba(8,14,24,0.72)', borderRadius: 10, padding: '5px 9px' }}>
                  <span style={{ color: '#fff', fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.handRaised ? '✋ ' : ''}{p.nick || usersMap[uid]?.nick || 'Участник'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {p.isScreenOn && <span style={{ fontSize: 10.5, color: appTheme.accent, fontWeight: 700 }}>Экран</span>}
                    {p.isMuted ? <MicOff size={14} color="#ef4444" /> : <Mic size={14} color={isSpeaking ? '#4ade80' : '#9fb1c4'} />}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Screen Picker for Group Call */}
        {screenPickerList && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8, background: 'rgba(0,0,0,0.28)', borderRadius: 12, padding: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: appTheme.text, fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={shareAudio} onChange={(e) => setShareAudio(e.target.checked)} />
                <span>Транслировать звук системы (экран)</span>
              </label>
              <button type="button" onClick={() => setScreenPickerList(null)} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, fontSize: 12, cursor: 'pointer' }}>
                Отмена
              </button>
            </div>
            <div style={{ maxHeight: 170, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {screenPickerList.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => startScreenShareWithSource(s.id)}
                  style={{ background: 'rgba(255,255,255,0.06)', border: `1px solid ${appTheme.border}`, borderRadius: 10, padding: 6, cursor: 'pointer', color: appTheme.text, fontSize: 10.5 }}
                >
                  {s.thumbnail && <img src={s.thumbnail} alt="" style={{ width: '100%', height: 58, objectFit: 'cover', borderRadius: 6, marginBottom: 4 }} />}
                  <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Controls Bar */}
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 14 }}>
          <button
            type="button"
            onClick={toggleMic}
            title={micMuted ? 'Включить микрофон' : 'Выключить микрофон'}
            style={{ width: 48, height: 48, borderRadius: '50%', border: 'none', background: micMuted ? '#ef4444' : 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {micMuted ? <MicOff size={20} /> : <Mic size={20} />}
          </button>
          <button
            type="button"
            onClick={toggleCamera}
            title={camOn ? 'Выключить камеру' : 'Включить камеру'}
            style={{ width: 48, height: 48, borderRadius: '50%', border: 'none', background: camOn ? appTheme.accent : 'rgba(255,255,255,0.1)', color: camOn ? '#0e1621' : '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {camOn ? <Video size={20} /> : <VideoOff size={20} />}
          </button>
          <button
            type="button"
            onClick={async () => {
              if (screenOn) {
                await stopScreenShare();
                return;
              }
              const list = await desktopBridge.getScreenSources(['screen', 'window']);
              if (list.length === 0) return showToast('Источники не найдены', undefined, 'error');
              setScreenPickerList(list);
            }}
            title="Демонстрация экрана в группе"
            style={{ width: 48, height: 48, borderRadius: '50%', border: 'none', background: screenOn ? appTheme.accent : 'rgba(255,255,255,0.1)', color: screenOn ? '#0e1621' : '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Monitor size={20} />
          </button>
          <button
            type="button"
            onClick={toggleHand}
            title="Поднять руку"
            style={{ width: 48, height: 48, borderRadius: '50%', border: 'none', background: handRaised ? '#fbbf24' : 'rgba(255,255,255,0.1)', color: handRaised ? '#000' : '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <Hand size={20} />
          </button>
          <button
            type="button"
            onClick={() => cleanupGroupCall(true)}
            title="Выйти из группового звонка"
            style={{ width: 52, height: 48, borderRadius: 999, border: 'none', background: '#ef4444', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <PhoneOff size={20} />
          </button>
        </div>
      </div>
    </div>
  );
};

export const LiveGroupCallBanner: React.FC<{ chatId: string; chatName: string; avatar?: string }> = ({ chatId, chatName, avatar }) => {
  const { usersMap, appTheme, activeGroupCall, startGroupCall } = useApp();
  const [groupParticipants, setGroupParticipants] = useState<GroupParticipant[]>([]);
  const [isActive, setIsActive] = useState(false);

  useEffect(() => {
    return onValue(ref(rtdb, `group_calls/${chatId}`), (snap) => {
      const val = snap.val();
      const parts = val?.participants ? (Object.values(val.participants) as GroupParticipant[]) : [];
      setGroupParticipants(parts);
      setIsActive(Boolean(val?.active && parts.length > 0));
    });
  }, [chatId]);

  const isInThisCall = activeGroupCall?.chatId === chatId;
  if (!isActive && !isInThisCall) return null;

  return (
    <div style={{ padding: '7px 14px', background: 'rgba(16,185,129,0.12)', borderBottom: `1px solid ${appTheme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <Volume2 size={16} color="#34d399" />
        <span style={{ color: appTheme.text, fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap' }}>
          Групповой звонок · {groupParticipants.length} уч.
        </span>
        <div style={{ display: 'flex', gap: 4, overflow: 'hidden' }}>
          {groupParticipants.slice(0, 5).map((p) => (
            <span key={p.uid} style={{ fontSize: 11, color: appTheme.textSub, background: 'rgba(255,255,255,0.08)', padding: '2px 7px', borderRadius: 999, whiteSpace: 'nowrap' }}>
              {p.handRaised ? '✋ ' : ''}{usersMap[p.uid]?.nick || p.nick || 'Участник'}{p.isMuted ? ' 🔇' : ''}
            </span>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => startGroupCall({ chatId, chatName, avatar, initialVideo: false })}
        style={{
          border: 'none', borderRadius: 9, background: isInThisCall ? appTheme.accent : '#22c55e',
          color: '#0e1621', padding: '5px 12px', fontSize: 12, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap',
        }}
      >
        {isInThisCall ? 'В эфире' : 'Войти'}
      </button>
    </div>
  );
};
