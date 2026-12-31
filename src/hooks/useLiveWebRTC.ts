import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export type RtcStatus = 'idle' | 'advertising' | 'connecting' | 'live' | 'fallback';

export type IceAuthMode = 'ephemeral_hmac' | 'static_env' | 'stun_only';
export type IceCandidateRouteType = 'relay' | 'srflx' | 'prflx' | 'host' | 'unknown';
export type PeerCallPhase = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed';

export interface RtcIceConfigResult {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  authMode: IceAuthMode;
  ttlSeconds: number;
}

interface CachedIceConfig extends RtcIceConfigResult {
  expiresAtMs: number;
}

let cachedIceConfig: CachedIceConfig | null = null;
let inFlightIceFetch: Promise<RtcIceConfigResult> | null = null;

function isPeerConnectionClosed(pc: RTCPeerConnection): boolean {
  return pc.signalingState === 'closed';
}

/**
 * Fetches ICE (STUN/TURN) server configuration from the authenticated backend.
 * TURN credentials are never hardcoded in frontend source code.
 */
export async function fetchRtcIceConfiguration(
  getAuthToken?: () => Promise<string | null>,
  options?: { forceRefresh?: boolean }
): Promise<RtcIceConfigResult> {
  const now = Date.now();
  if (
    !options?.forceRefresh &&
    cachedIceConfig &&
    cachedIceConfig.expiresAtMs > now + 30_000
  ) {
    return {
      iceServers: cachedIceConfig.iceServers,
      turnConfigured: cachedIceConfig.turnConfigured,
      authMode: cachedIceConfig.authMode,
      ttlSeconds: cachedIceConfig.ttlSeconds,
    };
  }

  if (inFlightIceFetch && !options?.forceRefresh) {
    return inFlightIceFetch;
  }

  const fallback: RtcIceConfigResult = {
    iceServers: DEFAULT_STUN_SERVERS,
    turnConfigured: false,
    authMode: 'stun_only',
    ttlSeconds: 300,
  };

  if (!getAuthToken) {
    return fallback;
  }

  const promise = (async (): Promise<RtcIceConfigResult> => {
    try {
      const token = await getAuthToken();
      if (!token) return fallback;
      const res = await fetch('/api/rtc/ice-servers', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });
      if (!res.ok) return fallback;
      const data = (await res.json()) as Partial<RtcIceConfigResult>;
      const servers =
        Array.isArray(data.iceServers) && data.iceServers.length > 0
          ? data.iceServers
          : DEFAULT_STUN_SERVERS;
      const ttlSeconds =
        typeof data.ttlSeconds === 'number' && Number.isFinite(data.ttlSeconds)
          ? Math.max(60, Math.min(86_400, data.ttlSeconds))
          : 300;
      const authMode: IceAuthMode =
        data.authMode === 'ephemeral_hmac' || data.authMode === 'static_env'
          ? data.authMode
          : 'stun_only';
      const result: RtcIceConfigResult = {
        iceServers: servers,
        turnConfigured: Boolean(data.turnConfigured),
        authMode,
        ttlSeconds,
      };
      cachedIceConfig = {
        ...result,
        expiresAtMs: Date.now() + ttlSeconds * 1000,
      };
      return result;
    } catch {
      return fallback;
    } finally {
      inFlightIceFetch = null;
    }
  })();

  inFlightIceFetch = promise;
  return promise;
}

export function clearRtcIceConfigCache() {
  cachedIceConfig = null;
}

export function formatMediaPermissionError(err: unknown, mode: 'audio' | 'video'): string {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const deviceLabel = mode === 'video' ? 'camera and microphone' : 'microphone';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `Permission denied for ${deviceLabel}. Allow access in your browser settings and try again.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${deviceLabel} was detected on this device.`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `Your ${deviceLabel} is currently in use by another app or tab.`;
  }
  if (name === 'OverconstrainedError') {
    return `Selected camera mode is not supported on this device.`;
  }
  return `Unable to access your ${deviceLabel}. Check device permissions and try again.`;
}

function isLikelyMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

async function detectCanSwitchCamera(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return isLikelyMobileDevice();
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoInputs = devices.filter((d) => d.kind === 'videoinput');
    if (videoInputs.length > 1) return true;
    // Mobile browsers often withhold full device list until permission is granted
    return isLikelyMobileDevice();
  } catch {
    return isLikelyMobileDevice();
  }
}

function sendWsSafe(ws: WebSocket | null, payload: Record<string, unknown>): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function useLiveWebRTC(params: {
  ws: WebSocket | null;
  roomId: string;
  role: 'host' | 'viewer';
  enabled: boolean;
  localStream?: MediaStream | null;
  getAuthToken?: () => Promise<string | null>;
}) {
  const { ws, roomId, role, enabled, localStream, getAuthToken } = params;
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [rtcStatus, setRtcStatus] = useState<RtcStatus>('idle');
  const hostPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const viewerPeerRef = useRef<RTCPeerConnection | null>(null);
  const hostPeerIdRef = useRef<string | null>(null);
  const iceConfigRef = useRef<RTCConfiguration>({
    iceServers: DEFAULT_STUN_SERVERS,
    iceCandidatePoolSize: 10,
  });

  const closeAllPeers = useCallback(() => {
    for (const pc of hostPeersRef.current.values()) {
      pc.close();
    }
    hostPeersRef.current.clear();
    if (viewerPeerRef.current) {
      viewerPeerRef.current.close();
      viewerPeerRef.current = null;
    }
    setRemoteStream(null);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void fetchRtcIceConfiguration(getAuthToken).then((cfg) => {
      if (!active) return;
      iceConfigRef.current = {
        iceServers: cfg.iceServers,
        iceCandidatePoolSize: 10,
      };
    });
    return () => {
      active = false;
    };
  }, [enabled, getAuthToken]);

  useEffect(() => {
    if (!enabled || !ws) {
      closeAllPeers();
      setRtcStatus('idle');
      return;
    }

    const sendWs = (payload: Record<string, unknown>) => {
      sendWsSafe(ws, payload);
    };

    const handleHostMessage = async (msg: {
      type?: string;
      fromPeerId?: string;
      payload?: Record<string, unknown>;
    }) => {
      if (!localStream) return;
      if (msg.type === 'rtc:viewer-join' && msg.fromPeerId) {
        const viewerId = msg.fromPeerId;
        hostPeersRef.current.get(viewerId)?.close();
        const pc = new RTCPeerConnection(iceConfigRef.current);
        hostPeersRef.current.set(viewerId, pc);

        localStream.getTracks().forEach((track) => {
          pc.addTrack(track, localStream);
        });

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sendWs({
              type: 'rtc:ice-candidate',
              roomId,
              toPeerId: viewerId,
              payload: { candidate: e.candidate.toJSON() },
            });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setRtcStatus('live');
          } else if (
            pc.connectionState === 'failed' ||
            pc.connectionState === 'closed'
          ) {
            hostPeersRef.current.delete(viewerId);
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'rtc:offer',
          roomId,
          toPeerId: viewerId,
          payload: { sdp: offer },
        });
      } else if (msg.type === 'rtc:answer' && msg.fromPeerId && msg.payload?.sdp) {
        const pc = hostPeersRef.current.get(msg.fromPeerId);
        if (pc) {
          await pc.setRemoteDescription(
            new RTCSessionDescription(msg.payload.sdp as RTCSessionDescriptionInit)
          );
          setRtcStatus('live');
        }
      } else if (
        msg.type === 'rtc:ice-candidate' &&
        msg.fromPeerId &&
        msg.payload?.candidate
      ) {
        const pc = hostPeersRef.current.get(msg.fromPeerId);
        if (pc) {
          await pc.addIceCandidate(
            new RTCIceCandidate(msg.payload.candidate as RTCIceCandidateInit)
          );
        }
      }
    };

    const handleViewerMessage = async (msg: {
      type?: string;
      fromPeerId?: string;
      hostPeerId?: string | null;
      payload?: Record<string, unknown>;
    }) => {
      if (msg.type === 'rtc:welcome' || msg.type === 'rtc:host-ready') {
        if (msg.hostPeerId) {
          hostPeerIdRef.current = msg.hostPeerId;
          setRtcStatus('connecting');
          sendWs({ type: 'rtc:viewer-join', roomId });
        } else {
          setRtcStatus('fallback');
        }
      } else if (msg.type === 'rtc:host-left' || msg.type === 'live:end') {
        if (viewerPeerRef.current) {
          viewerPeerRef.current.close();
          viewerPeerRef.current = null;
        }
        setRemoteStream(null);
        setRtcStatus('fallback');
      } else if (msg.type === 'rtc:offer' && msg.fromPeerId && msg.payload?.sdp) {
        hostPeerIdRef.current = msg.fromPeerId;
        viewerPeerRef.current?.close();
        const pc = new RTCPeerConnection(iceConfigRef.current);
        viewerPeerRef.current = pc;

        const inboundStream = new MediaStream();
        pc.ontrack = (ev) => {
          ev.streams.forEach((s) => {
            s.getTracks().forEach((t) => {
              if (!inboundStream.getTracks().some((existing) => existing.id === t.id)) {
                inboundStream.addTrack(t);
              }
            });
          });
          if (
            ev.streams.length === 0 &&
            ev.track &&
            !inboundStream.getTracks().some((existing) => existing.id === ev.track.id)
          ) {
            inboundStream.addTrack(ev.track);
          }
          setRemoteStream(inboundStream);
          setRtcStatus('live');
        };

        pc.onicecandidate = (e) => {
          if (e.candidate && hostPeerIdRef.current) {
            sendWs({
              type: 'rtc:ice-candidate',
              roomId,
              toPeerId: hostPeerIdRef.current,
              payload: { candidate: e.candidate.toJSON() },
            });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setRtcStatus('live');
          } else if (
            pc.connectionState === 'disconnected' ||
            pc.connectionState === 'failed'
          ) {
            setRemoteStream(null);
            setRtcStatus('fallback');
          }
        };

        await pc.setRemoteDescription(
          new RTCSessionDescription(msg.payload.sdp as RTCSessionDescriptionInit)
        );
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWs({
          type: 'rtc:answer',
          roomId,
          toPeerId: msg.fromPeerId,
          payload: { sdp: answer },
        });
      } else if (msg.type === 'rtc:ice-candidate' && msg.payload?.candidate) {
        if (viewerPeerRef.current) {
          await viewerPeerRef.current.addIceCandidate(
            new RTCIceCandidate(msg.payload.candidate as RTCIceCandidateInit)
          );
        }
      }
    };

    const onMessage = (ev: MessageEvent) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (role === 'host') {
          void handleHostMessage(msg);
        } else {
          void handleViewerMessage(msg);
        }
      } catch {
        // ignore non-RTC events
      }
    };

    ws.addEventListener('message', onMessage);

    if (role === 'host' && localStream) {
      setRtcStatus('advertising');
      sendWs({ type: 'rtc:host-ready', roomId });
    } else if (role === 'viewer') {
      setRtcStatus('connecting');
      sendWs({ type: 'rtc:viewer-join', roomId });
      const fallbackTimer = window.setTimeout(() => {
        setRtcStatus((curr) => (curr === 'connecting' ? 'fallback' : curr));
      }, 2500);
      return () => {
        window.clearTimeout(fallbackTimer);
        ws.removeEventListener('message', onMessage);
        closeAllPeers();
      };
    }

    return () => {
      ws.removeEventListener('message', onMessage);
      closeAllPeers();
    };
  }, [enabled, ws, roomId, role, localStream, closeAllPeers]);

  return { remoteStream, rtcStatus };
}

export interface UsePeerCallWebRTCParams {
  ws: WebSocket | null;
  callId: string | null;
  role: 'caller' | 'callee';
  mode: 'audio' | 'video';
  active: boolean;
  accepted: boolean;
  initialLocalStream?: MediaStream | null;
  getAuthToken?: () => Promise<string | null>;
  onRemoteAccepted?: (payload: {
    acceptedByUid?: string;
    session?: Record<string, unknown>;
  }) => void;
  onRemoteEnded?: (payload: {
    status?: string;
    endedByUid?: string;
    reason?: string;
    session?: Record<string, unknown>;
  }) => void;
  onRemotePeerDisconnected?: () => void;
  onCallError?: (error: { code?: string; error: string }) => void;
}

/**
 * Real 1-to-1 authenticated WebRTC calling hook for Inbox calls and Discover Video Lounge.
 * Uses the existing authenticated Express/WebSocket signaling channel (/ws) and
 * backend-issued STUN/TURN configuration (/api/rtc/ice-servers).
 */
export function usePeerCallWebRTC(params: UsePeerCallWebRTCParams) {
  const {
    ws,
    callId,
    role,
    mode,
    active,
    accepted,
    initialLocalStream = null,
    getAuthToken,
    onRemoteAccepted,
    onRemoteEnded,
    onRemotePeerDisconnected,
    onCallError,
  } = params;

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasRemoteAudio, setHasRemoteAudio] = useState(false);
  const [hasLocalVideo, setHasLocalVideo] = useState(false);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState | 'new'>('new');
  const [callPhase, setCallPhase] = useState<PeerCallPhase>('idle');
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [remoteCameraOn, setRemoteCameraOn] = useState(mode === 'video');
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(mode === 'video');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const [iceAuthMode, setIceAuthMode] = useState<IceAuthMode>('stun_only');
  const [iceCandidateType, setIceCandidateType] = useState<IceCandidateRouteType>('unknown');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const ownsLocalStreamRef = useRef<boolean>(false);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingSignalsRef = useRef<Array<{ type?: string; callId?: string; payload?: Record<string, unknown> }>>([]);
  const makingOfferRef = useRef<boolean>(false);
  const ignoreOfferRef = useRef<boolean>(false);
  const isSettingRemoteAnswerPendingRef = useRef<boolean>(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const initialOfferSentRef = useRef<boolean>(false);
  const isMutedRef = useRef<boolean>(false);
  const isCameraOnRef = useRef<boolean>(mode === 'video');
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const modeRef = useRef<'audio' | 'video'>(mode);
  const wsRef = useRef<WebSocket | null>(ws);
  const callIdRef = useRef<string | null>(callId);
  const roleRef = useRef<'caller' | 'callee'>(role);
  const iceRestartAttemptsRef = useRef<number>(0);

  const onRemoteAcceptedRef = useRef(onRemoteAccepted);
  const onRemoteEndedRef = useRef(onRemoteEnded);
  const onRemotePeerDisconnectedRef = useRef(onRemotePeerDisconnected);
  const onCallErrorRef = useRef(onCallError);
  const getAuthTokenRef = useRef(getAuthToken);

  onRemoteAcceptedRef.current = onRemoteAccepted;
  onRemoteEndedRef.current = onRemoteEnded;
  onRemotePeerDisconnectedRef.current = onRemotePeerDisconnected;
  onCallErrorRef.current = onCallError;
  getAuthTokenRef.current = getAuthToken;
  wsRef.current = ws;
  callIdRef.current = callId;
  roleRef.current = role;
  modeRef.current = mode;

  useEffect(() => {
    setRemoteCameraOn(mode === 'video');
    setIsCameraOn(mode === 'video');
    isCameraOnRef.current = mode === 'video';
  }, [mode, callId]);

  useEffect(() => {
    let mounted = true;
    void detectCanSwitchCamera().then((res) => {
      if (mounted) setCanSwitchCamera(res);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const syncRemoteTrackFlags = useCallback(() => {
    const stream = remoteStreamRef.current;
    if (!stream) {
      setHasRemoteVideo(false);
      setHasRemoteAudio(false);
      return;
    }
    const liveVideo = stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
    const anyVideo = stream.getVideoTracks().some((t) => t.readyState === 'live');
    const anyAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
    setHasRemoteVideo(liveVideo || anyVideo);
    setHasRemoteAudio(anyAudio);
  }, []);

  const stopReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const closePeerConnection = useCallback(() => {
    stopReconnectTimer();
    const pc = pcRef.current;
    pcRef.current = null;
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.onnegotiationneeded = null;
      try {
        pc.close();
      } catch {
        // ignore already closed
      }
    }
    pendingIceRef.current = [];
    pendingSignalsRef.current = [];
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    isSettingRemoteAnswerPendingRef.current = false;
    initialOfferSentRef.current = false;
    iceRestartAttemptsRef.current = 0;
    remoteStreamRef.current = null;
    setRemoteStream(null);
    setHasRemoteVideo(false);
    setHasRemoteAudio(false);
    setConnectionState('new');
    setIceCandidateType('unknown');
  }, [stopReconnectTimer]);

  const stopLocalMedia = useCallback(() => {
    const stream = localStreamRef.current;
    localStreamRef.current = null;
    if (stream && ownsLocalStreamRef.current) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
    }
    ownsLocalStreamRef.current = false;
    setLocalStream(null);
    setHasLocalVideo(false);
  }, []);

  const cleanup = useCallback(() => {
    closePeerConnection();
    stopLocalMedia();
    setCallPhase('idle');
    setMediaError(null);
    setRemoteMuted(false);
    setIsMuted(false);
    isMutedRef.current = false;
  }, [closePeerConnection, stopLocalMedia]);

  const inspectActiveCandidateRoute = useCallback(async (pc: RTCPeerConnection) => {
    try {
      const stats = await pc.getStats();
      let selectedLocalId = '';
      stats.forEach((report) => {
        if (report.type === 'transport' && typeof report.selectedCandidatePairId === 'string') {
          const pair = stats.get(report.selectedCandidatePairId);
          if (pair && typeof pair.localCandidateId === 'string') {
            selectedLocalId = pair.localCandidateId;
          }
        }
      });
      if (!selectedLocalId) {
        stats.forEach((report) => {
          if (
            report.type === 'candidate-pair' &&
            (report.nominated || report.selected) &&
            report.state === 'succeeded' &&
            typeof report.localCandidateId === 'string'
          ) {
            selectedLocalId = report.localCandidateId;
          }
        });
      }
      if (selectedLocalId) {
        const localCand = stats.get(selectedLocalId);
        const cType = String(localCand?.candidateType || '');
        if (
          cType === 'relay' ||
          cType === 'srflx' ||
          cType === 'prflx' ||
          cType === 'host'
        ) {
          setIceCandidateType(cType);
        }
      }
    } catch {
      // ignore stats errors on older browsers
    }
  }, []);

  const emitCallState = useCallback((mutedVal: boolean, cameraOnVal: boolean) => {
    const cid = callIdRef.current;
    if (!cid) return;
    sendWsSafe(wsRef.current, {
      type: 'call:state',
      callId: cid,
      payload: {
        muted: mutedVal,
        cameraOn: cameraOnVal,
      },
    });
  }, []);

  const attachLocalTracksToPc = useCallback((pc: RTCPeerConnection, stream: MediaStream) => {
    const senders = pc.getSenders();
    for (const track of stream.getTracks()) {
      const existingSender = senders.find((s) => s.track?.kind === track.kind);
      if (existingSender) {
        if (existingSender.track?.id !== track.id) {
          void existingSender.replaceTrack(track).catch(() => {});
        }
      } else {
        try {
          pc.addTrack(track, stream);
        } catch {
          // ignore duplicate addTrack races
        }
      }
    }
  }, []);

  const acquireLocalMedia = useCallback(
    async (overrideMode?: 'audio' | 'video'): Promise<MediaStream | null> => {
      const targetMode = overrideMode ?? modeRef.current;
      if (localStreamRef.current) {
        const hasAudio = localStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live');
        const hasVideo = localStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live');
        if (hasAudio && (targetMode === 'audio' || hasVideo)) {
          setHasLocalVideo(hasVideo);
          if (pcRef.current) {
            attachLocalTracksToPc(pcRef.current, localStreamRef.current);
          }
          return localStreamRef.current;
        }
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setMediaError('Camera and microphone access is unavailable in this browser.');
        return null;
      }

      setMediaError(null);
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video:
              targetMode === 'video'
                ? {
                    facingMode: { ideal: facingModeRef.current },
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                  }
                : false,
          });
        } catch (primaryErr) {
          if (targetMode !== 'video') {
            throw primaryErr;
          }
          // Try audio-only fallback if camera fails or is busy
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
              video: false,
            });
            setMediaError(
              `${formatMediaPermissionError(primaryErr, 'video')} Continuing with audio only.`
            );
          } catch {
            throw primaryErr;
          }
        }

        // Apply current mute / camera toggles
        stream.getAudioTracks().forEach((t) => {
          t.enabled = !isMutedRef.current;
        });
        stream.getVideoTracks().forEach((t) => {
          t.enabled = isCameraOnRef.current;
        });

        localStreamRef.current = stream;
        ownsLocalStreamRef.current = true;
        setLocalStream(stream);
        setHasLocalVideo(stream.getVideoTracks().some((t) => t.readyState === 'live'));
        void detectCanSwitchCamera().then((res) => setCanSwitchCamera(res));

        if (pcRef.current) {
          attachLocalTracksToPc(pcRef.current, stream);
        }
        return stream;
      } catch (err) {
        const message = formatMediaPermissionError(err, targetMode);
        setMediaError(message);
        setHasLocalVideo(false);
        return null;
      }
    },
    [attachLocalTracksToPc]
  );

  // Allow reusing an already-open local preview stream if matching tracks exist
  useEffect(() => {
    if (!active || !initialLocalStream || localStreamRef.current) return;
    const hasAudio = initialLocalStream.getAudioTracks().some((t) => t.readyState === 'live');
    const hasVideo = initialLocalStream.getVideoTracks().some((t) => t.readyState === 'live');
    if (hasAudio && (mode === 'audio' || hasVideo)) {
      localStreamRef.current = initialLocalStream;
      ownsLocalStreamRef.current = false;
      setLocalStream(initialLocalStream);
      setHasLocalVideo(hasVideo);
    }
  }, [active, initialLocalStream, mode]);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription) return;
    const queued = pendingIceRef.current.splice(0, pendingIceRef.current.length);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale ICE candidates
      }
    }
  }, []);

  const createAndSendOffer = useCallback(
    async (pc: RTCPeerConnection, options?: { iceRestart?: boolean }) => {
      const cid = callIdRef.current;
      if (!cid || isPeerConnectionClosed(pc)) return;
      try {
        makingOfferRef.current = true;
        const offer = await pc.createOffer(
          options?.iceRestart ? { iceRestart: true } : undefined
        );
        if (isPeerConnectionClosed(pc)) return;
        await pc.setLocalDescription(offer);
        if (pc.localDescription) {
          sendWsSafe(wsRef.current, {
            type: 'call:offer',
            callId: cid,
            payload: { sdp: pc.localDescription.toJSON() },
          });
        }
      } catch {
        // ignore transient negotiation errors during teardown
      } finally {
        makingOfferRef.current = false;
      }
    },
    []
  );

  const sendIceRestart = useCallback(async () => {
    const pc = pcRef.current;
    const cid = callIdRef.current;
    if (!pc || !cid || isPeerConnectionClosed(pc)) return;
    if (iceRestartAttemptsRef.current >= 4) {
      setCallPhase('failed');
      return;
    }
    iceRestartAttemptsRef.current += 1;
    setCallPhase('reconnecting');
    if (roleRef.current === 'caller') {
      await createAndSendOffer(pc, { iceRestart: true });
    } else {
      sendWsSafe(wsRef.current, {
        type: 'call:renegotiate',
        callId: cid,
        payload: { reason: 'ice_restart' },
      });
    }
  }, [createAndSendOffer]);

  const toggleMute = useCallback(() => {
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    emitCallState(nextMuted, isCameraOnRef.current);
  }, [emitCallState]);

  const toggleCamera = useCallback(async () => {
    const nextCam = !isCameraOnRef.current;
    isCameraOnRef.current = nextCam;
    setIsCameraOn(nextCam);

    const stream = localStreamRef.current;
    if (stream && stream.getVideoTracks().length > 0) {
      stream.getVideoTracks().forEach((t) => {
        t.enabled = nextCam;
      });
      setHasLocalVideo(nextCam && stream.getVideoTracks().some((t) => t.readyState === 'live'));
    } else if (nextCam && modeRef.current === 'video') {
      await acquireLocalMedia('video');
    }
    emitCallState(isMutedRef.current, nextCam);
  }, [acquireLocalMedia, emitCallState]);

  const switchCamera = useCallback(async () => {
    if (modeRef.current !== 'video') return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    const nextFacing: 'user' | 'environment' =
      facingModeRef.current === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      const newTrack = nextStream.getVideoTracks()[0];
      if (!newTrack) {
        nextStream.getTracks().forEach((t) => t.stop());
        return;
      }
      newTrack.enabled = isCameraOnRef.current;
      facingModeRef.current = nextFacing;
      setFacingMode(nextFacing);

      const currentStream = localStreamRef.current;
      const oldTracks = currentStream ? [...currentStream.getVideoTracks()] : [];

      if (pcRef.current) {
        const videoSender = pcRef.current
          .getSenders()
          .find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newTrack);
        } else if (currentStream) {
          pcRef.current.addTrack(newTrack, currentStream);
        }
      }

      if (currentStream) {
        oldTracks.forEach((t) => {
          currentStream.removeTrack(t);
          t.stop();
        });
        currentStream.addTrack(newTrack);
        const updated = new MediaStream(currentStream.getTracks());
        localStreamRef.current = updated;
        setLocalStream(updated);
      } else {
        localStreamRef.current = nextStream;
        ownsLocalStreamRef.current = true;
        setLocalStream(nextStream);
      }
      setHasLocalVideo(isCameraOnRef.current);
      setMediaError(null);
    } catch (err) {
      setMediaError(formatMediaPermissionError(err, 'video'));
    }
  }, []);

  // Global call lifecycle listener (works even while ringing before accepted=true)
  useEffect(() => {
    if (!active || !ws || !callId) return;

    const handleLifecycleMessage = (ev: MessageEvent) => {
      let msg: {
        type?: string;
        callId?: string;
        code?: string;
        error?: string;
        payload?: Record<string, unknown>;
      };
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (!msg.type) return;
      if (msg.callId && msg.callId !== callId) return;

      if (msg.type === 'call:accepted' && msg.callId === callId) {
        onRemoteAcceptedRef.current?.({
          acceptedByUid:
            typeof msg.payload?.acceptedByUid === 'string'
              ? msg.payload.acceptedByUid
              : undefined,
          session:
            msg.payload?.session && typeof msg.payload.session === 'object'
              ? (msg.payload.session as Record<string, unknown>)
              : undefined,
        });
      } else if (msg.type === 'call:ended' && msg.callId === callId) {
        onRemoteEndedRef.current?.({
          status:
            typeof msg.payload?.status === 'string' ? msg.payload.status : 'ended',
          endedByUid:
            typeof msg.payload?.endedByUid === 'string'
              ? msg.payload.endedByUid
              : undefined,
          reason:
            typeof msg.payload?.reason === 'string' ? msg.payload.reason : undefined,
          session:
            msg.payload?.session && typeof msg.payload.session === 'object'
              ? (msg.payload.session as Record<string, unknown>)
              : undefined,
        });
      } else if (msg.type === 'call:peer-disconnected' && msg.callId === callId) {
        setCallPhase((prev) => (prev === 'connected' ? 'reconnecting' : prev));
        onRemotePeerDisconnectedRef.current?.();
      } else if (msg.type === 'call:error' && (!msg.callId || msg.callId === callId)) {
        if (msg.error) {
          onCallErrorRef.current?.({ code: msg.code, error: msg.error });
        }
      } else if (msg.type === 'call:state' && msg.callId === callId && msg.payload) {
        if (typeof msg.payload.muted === 'boolean') {
          setRemoteMuted(msg.payload.muted);
        }
        if (typeof msg.payload.cameraOn === 'boolean') {
          setRemoteCameraOn(msg.payload.cameraOn);
        }
      }
    };

    ws.addEventListener('message', handleLifecycleMessage);
    return () => {
      ws.removeEventListener('message', handleLifecycleMessage);
    };
  }, [active, ws, callId]);

  // PeerConnection + SDP / ICE exchange (starts once accepted === true)
  useEffect(() => {
    if (!active || !accepted || !ws || !callId) {
      closePeerConnection();
      if (!active) {
        stopLocalMedia();
        setCallPhase('idle');
      }
      return;
    }

    let cancelled = false;
    setCallPhase('connecting');

    const processSignalMessage = async (msg: {
      type?: string;
      callId?: string;
      payload?: Record<string, unknown>;
    }) => {
      if (msg.callId !== callId) return;
      const pc = pcRef.current;
      if (!pc) {
        if (
          msg.type === 'call:offer' ||
          msg.type === 'call:answer' ||
          msg.type === 'call:ice-candidate' ||
          msg.type === 'call:renegotiate'
        ) {
          pendingSignalsRef.current.push(msg);
        }
        return;
      }
      if (isPeerConnectionClosed(pc)) return;

      if ((msg.type === 'call:offer' || msg.type === 'call:answer') && msg.payload?.sdp) {
        const description = msg.payload.sdp as RTCSessionDescriptionInit;
        const polite = roleRef.current === 'callee';
        try {
          const readyForOffer =
            !makingOfferRef.current &&
            (pc.signalingState === 'stable' || isSettingRemoteAnswerPendingRef.current);
          const offerCollision = description.type === 'offer' && !readyForOffer;
          ignoreOfferRef.current = !polite && offerCollision;
          if (ignoreOfferRef.current) return;

          isSettingRemoteAnswerPendingRef.current = description.type === 'answer';
          await pc.setRemoteDescription(new RTCSessionDescription(description));
          isSettingRemoteAnswerPendingRef.current = false;

          await flushPendingIce(pc);

          if (description.type === 'offer') {
            // Ensure local tracks exist before generating answer
            if (!localStreamRef.current) {
              await acquireLocalMedia(modeRef.current);
            }
            if (localStreamRef.current && !isPeerConnectionClosed(pc)) {
              attachLocalTracksToPc(pc, localStreamRef.current);
            }
            if (!isPeerConnectionClosed(pc)) {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              if (pc.localDescription) {
                sendWsSafe(wsRef.current, {
                  type: 'call:answer',
                  callId,
                  payload: { sdp: pc.localDescription.toJSON() },
                });
              }
            }
          }
        } catch {
          isSettingRemoteAnswerPendingRef.current = false;
        }
      } else if (msg.type === 'call:ice-candidate' && msg.payload?.candidate) {
        const candidate = msg.payload.candidate as RTCIceCandidateInit;
        try {
          if (pc.remoteDescription && pc.remoteDescription.type) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } else {
            pendingIceRef.current.push(candidate);
          }
        } catch {
          if (!ignoreOfferRef.current) {
            // ignore late or incompatible candidate
          }
        }
      } else if (msg.type === 'call:renegotiate' && roleRef.current === 'caller') {
        await createAndSendOffer(pc, { iceRestart: true });
      }
    };

    const handleSignalMessage = (ev: MessageEvent) => {
      let msg: {
        type?: string;
        callId?: string;
        payload?: Record<string, unknown>;
      };
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      void processSignalMessage(msg);
    };

    ws.addEventListener('message', handleSignalMessage);

    const setupConnection = async () => {
      const iceCfg = await fetchRtcIceConfiguration(getAuthTokenRef.current);
      if (cancelled) return;
      setTurnConfigured(iceCfg.turnConfigured);
      setIceAuthMode(iceCfg.authMode);

      const pc = new RTCPeerConnection({
        iceServers: iceCfg.iceServers,
        iceCandidatePoolSize: 10,
      });
      pcRef.current = pc;

      const inbound = new MediaStream();
      remoteStreamRef.current = inbound;

      pc.ontrack = (ev) => {
        if (cancelled) return;
        const tracksToAdd: MediaStreamTrack[] = [];
        if (ev.streams && ev.streams.length > 0) {
          ev.streams.forEach((s) => s.getTracks().forEach((t) => tracksToAdd.push(t)));
        } else if (ev.track) {
          tracksToAdd.push(ev.track);
        }
        tracksToAdd.forEach((t) => {
          if (!inbound.getTracks().some((existing) => existing.id === t.id)) {
            inbound.addTrack(t);
            t.onmute = () => syncRemoteTrackFlags();
            t.onunmute = () => syncRemoteTrackFlags();
            t.onended = () => syncRemoteTrackFlags();
          }
        });
        setRemoteStream(new MediaStream(inbound.getTracks()));
        syncRemoteTrackFlags();
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && callIdRef.current === callId) {
          sendWsSafe(wsRef.current, {
            type: 'call:ice-candidate',
            callId,
            payload: { candidate: ev.candidate.toJSON() },
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (cancelled) return;
        const state = pc.connectionState;
        setConnectionState(state);
        if (state === 'connected') {
          stopReconnectTimer();
          iceRestartAttemptsRef.current = 0;
          setCallPhase('connected');
          void inspectActiveCandidateRoute(pc);
          emitCallState(isMutedRef.current, isCameraOnRef.current);
        } else if (state === 'disconnected') {
          setCallPhase('reconnecting');
          stopReconnectTimer();
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!cancelled && pcRef.current === pc && pc.connectionState === 'disconnected') {
              void sendIceRestart();
            }
          }, 3000);
        } else if (state === 'failed') {
          if (iceRestartAttemptsRef.current < 3) {
            void sendIceRestart();
          } else {
            setCallPhase('failed');
          }
        } else if (state === 'connecting' || state === 'new') {
          setCallPhase((prev) => (prev === 'connected' ? prev : 'connecting'));
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (cancelled) return;
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          stopReconnectTimer();
          setCallPhase('connected');
          void inspectActiveCandidateRoute(pc);
        } else if (pc.iceConnectionState === 'failed') {
          if (iceRestartAttemptsRef.current < 3) {
            void sendIceRestart();
          } else {
            setCallPhase('failed');
          }
        }
      };

      // Acquire local media before initial offer so audio/video transceivers are negotiated up front
      const media = await acquireLocalMedia(modeRef.current);
      if (cancelled || pcRef.current !== pc) return;

      if (media) {
        attachLocalTracksToPc(pc, media);
      } else {
        // Still allow receiving remote media if user denied local hardware
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
          if (modeRef.current === 'video') {
            pc.addTransceiver('video', { direction: 'recvonly' });
          }
        } catch {
          // ignore
        }
      }

      emitCallState(isMutedRef.current, isCameraOnRef.current);

      const earlySignals = pendingSignalsRef.current.splice(0, pendingSignalsRef.current.length);
      for (const queuedMsg of earlySignals) {
        if (cancelled || pcRef.current !== pc) return;
        await processSignalMessage(queuedMsg);
      }

      if (roleRef.current === 'caller' && !initialOfferSentRef.current) {
        initialOfferSentRef.current = true;
        await createAndSendOffer(pc);
      }
    };

    void setupConnection();

    // Recover gracefully on network change or mobile/Android PWA tab foregrounding
    const onOnline = () => {
      const pc = pcRef.current;
      if (
        pc &&
        !isPeerConnectionClosed(pc) &&
        (pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.iceConnectionState === 'disconnected' ||
          pc.iceConnectionState === 'failed')
      ) {
        void sendIceRestart();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const pc = pcRef.current;
      if (
        pc &&
        !isPeerConnectionClosed(pc) &&
        (pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.iceConnectionState === 'disconnected' ||
          pc.iceConnectionState === 'failed')
      ) {
        void sendIceRestart();
      }
    };

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      ws.removeEventListener('message', handleSignalMessage);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      closePeerConnection();
    };
  }, [
    active,
    accepted,
    ws,
    callId,
    acquireLocalMedia,
    attachLocalTracksToPc,
    closePeerConnection,
    createAndSendOffer,
    emitCallState,
    flushPendingIce,
    inspectActiveCandidateRoute,
    sendIceRestart,
    stopLocalMedia,
    stopReconnectTimer,
    syncRemoteTrackFlags,
  ]);

  // Ensure tracks are always stopped when unmounting
  useEffect(() => {
    return () => {
      closePeerConnection();
      stopLocalMedia();
    };
  }, [closePeerConnection, stopLocalMedia]);

  return {
    localStream,
    remoteStream,
    hasRemoteVideo,
    hasRemoteAudio,
    hasLocalVideo,
    connectionState,
    callPhase,
    remoteMuted,
    remoteCameraOn,
    isMuted,
    isCameraOn,
    facingMode,
    canSwitchCamera,
    mediaError,
    turnConfigured,
    iceAuthMode,
    iceCandidateType,
    acquireLocalMedia,
    toggleMute,
    toggleCamera,
    switchCamera,
    sendIceRestart,
    cleanup,
  };
}
