import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Film,
  Flag,
  FolderOpen,
  Gift,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldBan,
  Smartphone,
  SwitchCamera,
  Trash2,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Zap,
  Coins,
  Crown,
  Eye,
  Footprints,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { notificationFeedback } from '../lib/notificationFeedback';
import { useNotificationPreferences } from '../hooks/useNotificationPreferences';
import { VerifiedBadge } from './VerifiedBadge';
import { UserAvatar } from './UserAvatar';
import { subscribeLivePeerAvatar } from '../lib/avatarRegistry';
import { usePeerCallWebRTC } from '../hooks/useLiveWebRTC';
import { isOfficialVybeAccount } from '../utils/verification';
import { isFakeOrSeededChatThread } from '../utils/chatIntegrity';
import { DEFAULT_ECONOMY_CONFIG, formatVc, vcToUsd } from '../data/giftCatalogue';
import {
  AppSection,
  CallMode,
  DirectMessageItem,
  DirectMessageThread,
  EconomyConfig,
  InboxNotification,
  UserProfile,
  UserSubscriptionState,
  WalletState,
} from '../types/vybe';
import { getInitials } from '../utils/formatters';
import {
  classifyChatAttachment,
  formatFileSize,
  isAudioFileNameOrMime,
  uploadMediaWithFallback,
} from '../lib/mediaUpload';
import {
  claimAudioFocus,
  clearMediaSession,
  createInAppBufferPlayer,
  getPersistedVolume,
  hardenInAppMediaElement,
  isInAppDecodableMediaUrl,
  releaseAudioFocus,
} from '../lib/mediaPlaybackManager';
import {
  computeSharedSafetyNumber,
  decryptDmBinaryAttachment,
  E2EE_VERSION,
  encryptDmBinaryAttachment,
  fetchPeerE2eeKey,
  PeerE2eeKeyBundle,
} from '../lib/e2ee';
import {
  computeThreadUnreadCount,
  getE2eeErrorLabel,
  isQuarantinedE2eeMessage,
} from '../lib/inboxUnread';
import { VybePremiumBadge } from './VybePremiumBadge';

export interface ChatMessageAttachmentMeta {
  mediaUrl?: string;
  mimeType?: string;
  fileName?: string;
  fileSize?: number;
  durationSec?: number;
  clientRequestId?: string;
  e2eeVersion?: string;
  e2eeSenderPubJwk?: string;
  e2eeIv?: string;
  e2eeMac?: string;
}

interface PendingChatAttachment {
  id: string;
  file: File;
  kind: 'image' | 'video' | 'voice' | 'file';
  previewUrl: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

interface VoiceNoteDraft {
  blob: Blob;
  url: string;
  mimeType: string;
  durationSec: number;
}

function getSafeMediaHref(url?: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/api/media/private/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('data:video/')
  ) {
    return trimmed;
  }
  return null;
}

function formatRelativeLastSeen(iso?: string): string {
  if (!iso) return 'Offline';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Offline';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function useResolvedPrivateMedia(params: {
  mediaUrl?: string;
  uid?: string | null;
  isMe: boolean;
  e2eeSenderPubJwk?: string;
  peerPublicKeyJwk?: string;
  getAuthToken?: () => Promise<string | null>;
}): { resolvedUrl: string | null; loading: boolean; error: boolean } {
  const { mediaUrl, uid, isMe, e2eeSenderPubJwk, peerPublicKeyJwk, getAuthToken } = params;
  const safeHref = getSafeMediaHref(mediaUrl);
  const isPrivateApi = Boolean(safeHref && safeHref.startsWith('/api/media/private/'));
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(isPrivateApi);
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    if (!isPrivateApi || !safeHref) {
      setObjectUrl(null);
      setLoading(false);
      setError(false);
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(false);

    void (async () => {
      try {
        const token = getAuthToken ? await getAuthToken() : null;
        if (!token) throw new Error('Auth required');
        const res = await fetch(safeHref, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error('Access denied');
        const isE2ee = res.headers.get('x-e2ee-encrypted') === '1';
        const rawBuf = await res.arrayBuffer();
        let finalBlob: Blob;
        if (isE2ee && uid) {
          const dec = await decryptDmBinaryAttachment({
            myUid: uid,
            encryptedBytes: rawBuf,
            isMe,
            e2eeSenderPubJwk,
            peerPublicKeyJwk,
          });
          finalBlob = new Blob([dec.bytes as unknown as BlobPart], { type: dec.mimeType });
        } else {
          finalBlob = new Blob([rawBuf], {
            type: res.headers.get('content-type') || 'application/octet-stream',
          });
        }
        createdUrl = URL.createObjectURL(finalBlob);
        if (active) {
          setObjectUrl(createdUrl);
          setLoading(false);
        } else {
          URL.revokeObjectURL(createdUrl);
        }
      } catch {
        if (active) {
          setError(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [isPrivateApi, safeHref, uid, isMe, e2eeSenderPubJwk, peerPublicKeyJwk, getAuthToken]);

  return {
    resolvedUrl: isPrivateApi ? objectUrl : safeHref,
    loading,
    error,
  };
}

function ResolvedMediaContent({
  msg,
  uid,
  peerPublicKeyJwk,
  getAuthToken,
  onOpenImage,
}: {
  msg: DirectMessageItem;
  uid?: string | null;
  peerPublicKeyJwk?: string;
  getAuthToken?: () => Promise<string | null>;
  onOpenImage: (info: { url: string; caption?: string }) => void;
}) {
  const { resolvedUrl, loading, error } = useResolvedPrivateMedia({
    mediaUrl: msg.mediaUrl,
    uid,
    isMe: msg.isMe,
    e2eeSenderPubJwk: msg.e2eeSenderPubJwk,
    peerPublicKeyJwk,
    getAuthToken,
  });

  const isAudioAttachment =
    msg.messageType === 'voice' ||
    (msg.messageType === 'file' && isAudioFileNameOrMime(msg.mimeType, msg.fileName || msg.text));

  const isVideoAttachment =
    msg.messageType === 'video' ||
    (msg.messageType === 'file' &&
      (String(msg.mimeType || '').toLowerCase().startsWith('video/') ||
        /\.(mp4|mov|webm|m4v|3gp|mkv)$/i.test(msg.fileName || msg.text || '')));

  if (isAudioAttachment) {
    if (loading) {
      return (
        <div className="flex items-center gap-2 text-xs opacity-80">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Decrypting audio...</span>
        </div>
      );
    }
    return (
      <VoiceMessagePlayer
        messageId={msg.id}
        mediaUrl={resolvedUrl || undefined}
        durationSec={msg.durationSec}
        fallbackText={
          error
            ? 'Encrypted audio (key unavailable)'
            : msg.fileName || (msg.text !== '[voice]' ? msg.text : 'Voice note')
        }
        isMe={msg.isMe}
      />
    );
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs opacity-80 py-1">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>Decrypting media...</span>
      </div>
    );
  }

  if (error || !resolvedUrl) {
    return (
      <div className="text-xs opacity-80">
        {error ? '[Encrypted attachment — peer key changed]' : msg.fileName || msg.text}
      </div>
    );
  }

  if (msg.messageType === 'image') {
    return (
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={() =>
            onOpenImage({
              url: resolvedUrl,
              caption: msg.text && msg.text !== '[image]' ? msg.text : undefined,
            })
          }
          aria-label="View full image"
          className="block rounded-xl overflow-hidden bg-black/30 cursor-pointer hover:opacity-95 transition"
        >
          <img
            src={resolvedUrl}
            alt={msg.fileName || 'Shared photo'}
            loading="lazy"
            className="max-h-64 w-full object-cover rounded-xl"
          />
        </button>
        {msg.text && msg.text !== '[image]' && (
          <p className="text-xs leading-snug">{msg.text}</p>
        )}
      </div>
    );
  }

  if (isVideoAttachment) {
    return (
      <div className="space-y-1.5">
        <video
          ref={(node) => {
            if (node) hardenInAppMediaElement(node);
          }}
          src={resolvedUrl}
          controls
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload noplaybackrate noremoteplayback"
          preload="metadata"
          onPlay={(e) => {
            const videoEl = e.currentTarget;
            videoEl.volume = getPersistedVolume();
            clearMediaSession();
            claimAudioFocus(`chat-video-${msg.id}`, () => {
              if (!videoEl.paused) videoEl.pause();
            });
          }}
          onPause={() => {
            clearMediaSession();
            releaseAudioFocus(`chat-video-${msg.id}`);
          }}
          onEnded={() => {
            clearMediaSession();
            releaseAudioFocus(`chat-video-${msg.id}`);
          }}
          className="rounded-xl max-h-64 w-full bg-black"
        />
        {msg.text && msg.text !== '[video]' && msg.text !== msg.fileName && (
          <p className="text-xs leading-snug">{msg.text}</p>
        )}
      </div>
    );
  }

  const extBadge = (msg.fileName || msg.text || '')
    .split('.')
    .pop()
    ?.toUpperCase()
    .slice(0, 6);

  return (
    <div className="space-y-1.5">
      <a
        href={resolvedUrl}
        download={msg.fileName || 'attachment'}
        className={`flex items-center gap-2.5 p-2 rounded-xl transition ${
          msg.isMe
            ? 'bg-black/25 hover:bg-black/35 text-white'
            : 'bg-surface hover:bg-white/10 text-zinc-100'
        }`}
      >
        <div className="w-9 h-9 rounded-lg bg-vybePink/20 text-vybePink flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold truncate">{msg.fileName || msg.text}</div>
          <div className="text-[10px] opacity-80 flex items-center gap-1.5">
            {extBadge && <span>{extBadge}</span>}
            {msg.fileSize ? <span>· {formatFileSize(msg.fileSize)}</span> : null}
          </div>
        </div>
        <Download className="w-4 h-4 shrink-0 opacity-80" />
      </a>
      {msg.text && msg.fileName && msg.text !== msg.fileName && (
        <p className="text-xs leading-snug">{msg.text}</p>
      )}
    </div>
  );
}

function formatDurationClock(sec?: number): string {
  const safe = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function VoiceMessagePlayer({
  messageId,
  mediaUrl,
  durationSec,
  fallbackText,
  isMe,
}: {
  messageId: string;
  mediaUrl?: string;
  durationSec?: number;
  fallbackText: string;
  isMe: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bufferPlayerRef = useRef(createInAppBufferPlayer());
  const usingBufferRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [total, setTotal] = useState(durationSec ?? 0);
  const [audioFailed, setAudioFailed] = useState(false);

  const safeUrl = getSafeMediaHref(mediaUrl);
  const focusId = `chat-voice-${messageId}`;

  useEffect(() => {
    setTotal(durationSec ?? 0);
  }, [durationSec]);

  useEffect(() => {
    if (!playing || !usingBufferRef.current) return;
    const timer = window.setInterval(() => {
      const t = bufferPlayerRef.current.getCurrentTime();
      const d = bufferPlayerRef.current.getDuration();
      setElapsed(t);
      if (Number.isFinite(d) && d > 0) setTotal(d);
    }, 150);
    return () => window.clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => {
      if (!usingBufferRef.current) setElapsed(el.currentTime || 0);
    };
    const onMeta = () => {
      if (!usingBufferRef.current && Number.isFinite(el.duration) && el.duration > 0) {
        setTotal(el.duration);
      }
    };
    const onEnd = () => {
      setPlaying(false);
      setElapsed(0);
      clearMediaSession();
      releaseAudioFocus(focusId);
    };
    const onErr = () => {
      setPlaying(false);
      setAudioFailed(true);
      clearMediaSession();
      releaseAudioFocus(focusId);
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('ended', onEnd);
    el.addEventListener('error', onErr);
    return () => {
      usingBufferRef.current = false;
      bufferPlayerRef.current.stop();
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('ended', onEnd);
      el.removeEventListener('error', onErr);
      releaseAudioFocus(focusId);
    };
  }, [safeUrl, focusId]);

  const stopVoicePlayback = () => {
    usingBufferRef.current = false;
    bufferPlayerRef.current.stop();
    const el = audioRef.current;
    if (el && !el.paused) el.pause();
    clearMediaSession();
    setPlaying(false);
  };

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!safeUrl) return;
    try {
      if (playing) {
        stopVoicePlayback();
        releaseAudioFocus(focusId);
      } else {
        claimAudioFocus(focusId, () => {
          stopVoicePlayback();
        });
        const vol = getPersistedVolume();
        const fallbackToHtmlAudio = () => {
          usingBufferRef.current = false;
          if (!el) {
            setPlaying(false);
            setAudioFailed(true);
            releaseAudioFocus(focusId);
            return;
          }
          clearMediaSession();
          el.volume = vol;
          void el
            .play()
            .then(() => {
              clearMediaSession();
              setPlaying(true);
            })
            .catch(() => {
              setPlaying(false);
              setAudioFailed(true);
              releaseAudioFocus(focusId);
            });
        };

        if (isInAppDecodableMediaUrl(safeUrl)) {
          if (el && !el.paused) el.pause();
          usingBufferRef.current = true;
          setPlaying(true);
          bufferPlayerRef.current.play({
            url: safeUrl,
            offsetSec: 0,
            loop: false,
            volume: vol,
            onEnded: () => {
              usingBufferRef.current = false;
              setPlaying(false);
              setElapsed(0);
              clearMediaSession();
              releaseAudioFocus(focusId);
            },
            onFallback: fallbackToHtmlAudio,
          });
        } else {
          fallbackToHtmlAudio();
        }
      }
    } catch {
      stopVoicePlayback();
      setAudioFailed(true);
      releaseAudioFocus(focusId);
    }
  };

  const pct = total > 0 ? Math.min(100, Math.round((elapsed / total) * 100)) : 0;

  if (!safeUrl || audioFailed) {
    return (
      <div className="flex items-center gap-2 min-w-[170px]">
        <div
          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
            isMe ? 'bg-white/20 text-white' : 'bg-vybePink/20 text-vybePink'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate">{fallbackText || 'Voice note'}</div>
          {durationSec ? (
            <div className="text-[10px] opacity-80 font-mono tabular-nums">
              {formatDurationClock(durationSec)}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 min-w-[195px] max-w-[260px]">
      <audio
        ref={(node) => {
          if (node) hardenInAppMediaElement(node);
          audioRef.current = node;
        }}
        src={safeUrl}
        playsInline
        controlsList="nodownload noplaybackrate noremoteplayback"
        preload="metadata"
        className="hidden"
      />
      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition ${
          isMe
            ? 'bg-white text-vybePurple hover:scale-105'
            : 'bg-vybePink text-white hover:brightness-110'
        }`}
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="h-1.5 w-full rounded-full bg-black/30 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              isMe ? 'bg-white' : 'bg-vybePink'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] opacity-85 font-mono tabular-nums">
          <span>{playing ? formatDurationClock(elapsed) : fallbackText && fallbackText !== '[voice]' ? fallbackText : 'Voice note'}</span>
          <span>{formatDurationClock(total)}</span>
        </div>
      </div>
    </div>
  );
}

interface InboxViewProps {
  user: UserProfile;
  uid?: string | null;
  notifications: InboxNotification[];
  threads: DirectMessageThread[];
  giftsVisible?: boolean;
  wallet?: WalletState;
  economyConfig?: EconomyConfig;
  premiumState?: UserSubscriptionState | null;
  ws?: WebSocket | null;
  incomingInboxCall?: {
    callId: string;
    mode: 'audio' | 'video';
    callType?: Exclude<CallMode, 'discover_video'>;
    caller: { uid: string; handle: string; name: string; avatarUrl?: string };
    autoAccept?: boolean;
    session?: Record<string, unknown>;
  } | null;
  onClearIncomingInboxCall?: () => void;
  getAuthToken?: () => Promise<string | null>;
  onWalletSync?: (wallet: WalletState, options?: { final?: boolean }) => void;
  onOpenWallet?: () => void;
  onShowToast?: (message: string, icon?: string) => void;
  onOpenPremium?: () => void;
  onNavigateSection?: (section: AppSection) => void;
  onMarkAllRead: () => void;
  onMarkNotificationRead?: (notification: InboxNotification) => void;
  onDeleteNotification?: (notification: InboxNotification) => void;
  onClearReadNotifications?: () => void;
  onOpenNotificationTarget?: (notification: InboxNotification) => void;
  onSendDirectMessage: (
    threadId: string,
    text: string,
    messageType: DirectMessageItem['messageType'],
    meta?: ChatMessageAttachmentMeta
  ) => void | Promise<void>;
  onMarkThreadRead: (threadId: string) => void;
  onActiveThreadChange?: (threadId: string | null) => void;
  onBlockThread: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void;
  onReportThread: (handle: string) => void;
  onOpenCreate: () => void;
  onOpenMatch: () => void;
  onRetryDecryptThread?: (threadId: string) => void | Promise<void>;
  onRetryFailedMessage?: (threadId: string, clientRequestId: string) => void | Promise<void>;
  onDiscardFailedMessage?: (threadId: string, clientRequestId: string) => void;
  requestedDrawerMode?: { mode: 'none' | 'activity' | 'system' | 'profile_views' | 'all'; seq: number };
  requestedThreadTarget?: { threadId: string; seq: number } | null;
  onSendGiftToUser?: (target: { uid?: string; handle: string; name?: string }) => void;
  onOpenCreatorProfile?: (target: {
    uid?: string;
    handle: string;
    name?: string;
    avatarUrl?: string;
  }) => void;
  e2eeKeyRefreshNonce?: number;
  systemPermission?: NotificationPermission | 'unsupported';
  onSyncSystemNotifications?: () => void;
  selfOnline?: boolean;
  selfInvisible?: boolean;
  onTogglePresenceVisibility?: () => void;
  presenceMap?: Record<string, { online: boolean; lastSeenAt?: string }>;
}

export function InboxView({
  user,
  uid = null,
  notifications,
  threads,
  giftsVisible = false,
  wallet,
  economyConfig = DEFAULT_ECONOMY_CONFIG,
  premiumState = null,
  ws = null,
  incomingInboxCall = null,
  onClearIncomingInboxCall,
  getAuthToken,
  onWalletSync,
  onOpenWallet,
  onShowToast,
  onOpenPremium,
  onNavigateSection,
  onMarkAllRead,
  onMarkNotificationRead,
  onDeleteNotification,
  onClearReadNotifications,
  onOpenNotificationTarget,
  onSendDirectMessage,
  onMarkThreadRead,
  onActiveThreadChange,
  onBlockThread,
  onDeleteThread,
  onReportThread,
  onOpenCreate,
  onOpenMatch,
  onRetryDecryptThread,
  onRetryFailedMessage,
  onDiscardFailedMessage,
  requestedDrawerMode,
  requestedThreadTarget = null,
  onSendGiftToUser,
  onOpenCreatorProfile,
  e2eeKeyRefreshNonce = 0,
  systemPermission = 'default',
  onSyncSystemNotifications,
  selfOnline = false,
  selfInvisible = false,
  onTogglePresenceVisibility,
  presenceMap = {},
}: InboxViewProps) {
  const isPremiumActive = Boolean(premiumState?.entitlements?.isActive);
  const showPremiumBadge =
    isPremiumActive && premiumState?.preferences?.showBadge !== false;
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(
    () => requestedThreadTarget?.threadId ?? null
  );
  const [deleteTargetThread, setDeleteTargetThread] =
    useState<DirectMessageThread | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const [drawerMode, setDrawerMode] = useState<'none' | 'activity' | 'system' | 'profile_views' | 'all'>(() =>
    requestedThreadTarget?.threadId ? 'none' : requestedDrawerMode?.mode ?? 'none'
  );
  const [notifFilterTab, setNotifFilterTab] = useState<'all' | 'unread' | 'read' | 'profile_views'>('all');

  useEffect(() => {
    if (!requestedDrawerMode || requestedDrawerMode.seq === 0) return;
    if (requestedThreadTarget?.threadId && requestedDrawerMode.mode === 'none') {
      return;
    }
    setSelectedThreadId(null);
    setDrawerMode(requestedDrawerMode.mode);
  }, [requestedDrawerMode?.seq, requestedDrawerMode?.mode, requestedThreadTarget?.threadId]);

  const { prefs: notifPrefs, toggleConversationMute } = useNotificationPreferences();

  useEffect(() => {
    onActiveThreadChange?.(selectedThreadId);
    notificationFeedback.setActiveConversationThread(selectedThreadId);
    return () => {
      notificationFeedback.setActiveConversationThread(null);
    };
  }, [selectedThreadId, onActiveThreadChange]);

  useEffect(() => {
    if (!requestedThreadTarget) return;
    if (!requestedThreadTarget.threadId) {
      setSelectedThreadId(null);
      return;
    }
    setDrawerMode('none');
    setSelectedThreadId(requestedThreadTarget.threadId);
    onMarkThreadRead(requestedThreadTarget.threadId);
  }, [requestedThreadTarget?.seq, requestedThreadTarget?.threadId]);

  const [threadFilter, setThreadFilter] = useState<'all' | 'groups' | 'requests'>(
    'all'
  );
  const [inboxSearchOpen, setInboxSearchOpen] = useState(false);
  const [inboxSearchQuery, setInboxSearchQuery] = useState('');
  const inboxSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadSearchQuery, setThreadSearchQuery] = useState('');
  const threadSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [replyText, setReplyText] = useState('');
  const draftBufferPlayerRef = useRef(createInAppBufferPlayer());
  const draftUsingBufferRef = useRef(false);

  useEffect(() => {
    setThreadSearchOpen(false);
    setThreadSearchQuery('');
  }, [selectedThreadId]);

  useEffect(() => {
    const player = draftBufferPlayerRef.current;
    return () => {
      draftUsingBufferRef.current = false;
      player.stop();
    };
  }, []);

  // Media / Document Picker & Upload State
  const [attachmentSheetOpen, setAttachmentSheetOpen] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<PendingChatAttachment[]>([]);
  const pendingAttachmentsRef = useRef<PendingChatAttachment[]>([]);
  pendingAttachmentsRef.current = pendingAttachments;
  const [composerError, setComposerError] = useState<string | null>(null);
  const [uploadingState, setUploadingState] = useState<{
    active: boolean;
    progress: number;
    label: string;
  }>({ active: false, progress: 0, label: '' });
  const isSendingRef = useRef(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption?: string } | null>(
    null
  );

  const mediaLibraryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraCaptureInputRef = useRef<HTMLInputElement | null>(null);
  const videoRecordInputRef = useRef<HTMLInputElement | null>(null);
  const documentPickerInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!selectedThreadId) return;
    const timer = window.setTimeout(() => {
      messageInputRef.current?.focus();
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [selectedThreadId]);

  // Voice Note Long-Press Recording & Preview State
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const isRecordingVoiceRef = useRef(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recordingStartMsRef = useRef<number>(0);
  const recordingTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceCancelledRef = useRef(false);
  const sendHoldTimerRef = useRef<number | null>(null);
  const sendPressActiveRef = useRef(false);
  const sendLongPressTriggeredRef = useRef(false);
  const suppressNextSendClickRef = useRef(false);

  const [voiceDraft, setVoiceDraft] = useState<VoiceNoteDraft | null>(null);
  const voiceDraftRef = useRef<VoiceNoteDraft | null>(null);
  voiceDraftRef.current = voiceDraft;
  const [isPlayingDraft, setIsPlayingDraft] = useState(false);
  const [draftPlayTime, setDraftPlayTime] = useState(0);
  const draftAudioRef = useRef<HTMLAudioElement | null>(null);

  const [callMenuOpen, setCallMenuOpen] = useState(false);
  const [pendingCallConsent, setPendingCallConsent] = useState<{
    callType: Exclude<CallMode, 'discover_video'>;
    label: string;
    rateVcPerMin: number;
    thread: DirectMessageThread;
  } | null>(null);
  const [callStarting, setCallStarting] = useState(false);
  const [activeCall, setActiveCall] = useState<{
    mode: 'audio' | 'video';
    callType: Exclude<CallMode, 'discover_video'>;
    label: string;
    rateVcPerMin: number;
    sessionId: string | null;
    vcCharged: number;
    thread: DirectMessageThread;
    role: 'caller' | 'callee';
    accepted: boolean;
    status: 'ringing_out' | 'ringing_in' | 'connecting' | 'connected';
    durationSec: number;
  } | null>(null);
  const [callSpeakerOn, setCallSpeakerOn] = useState(true);
  const localCallVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteCallVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteCallAudioRef = useRef<HTMLAudioElement | null>(null);
  const callSessionIdRef = useRef<string | null>(null);
  const activeCallRef = useRef(activeCall);
  const ringTimeoutRef = useRef<number | null>(null);
  const lastCallHeartbeatSecRef = useRef<number>(0);
  const callHeartbeatInFlightRef = useRef<boolean>(false);
  const callEndedSummarySentRef = useRef<string | null>(null);

  activeCallRef.current = activeCall;

  const availableBalanceVc = wallet
    ? wallet.purchasedCoins + (wallet.bonusCoins ?? 0)
    : 0;

  const inboxCallTiers: {
    callType: Exclude<CallMode, 'discover_video'>;
    mode: 'audio' | 'video';
    label: string;
    subtitle: string;
    rateVcPerMin: number;
  }[] = [
    {
      callType: 'voice',
      mode: 'audio',
      label: 'Voice Call',
      subtitle: 'Crystal audio · 70% creator share',
      rateVcPerMin: economyConfig.voiceCallRateVcPerMin ?? 0.5,
    },
    {
      callType: 'video_standard',
      mode: 'video',
      label: 'Standard Video',
      subtitle: '720p HD 1-on-1 · 70% creator share',
      rateVcPerMin: economyConfig.standardVideoRateVcPerMin ?? 2,
    },
    {
      callType: 'video_premium',
      mode: 'video',
      label: 'Premium Video (HD)',
      subtitle: '1080p Studio · 70% creator share',
      rateVcPerMin: economyConfig.premiumVideoRateVcPerMin ?? 3,
    },
    {
      callType: 'video_vip',
      mode: 'video',
      label: 'VIP Video (Ultra HD)',
      subtitle: 'Priority 4K link · 70% creator share',
      rateVcPerMin: economyConfig.vipVideoRateVcPerMin ?? 5,
    },
  ];

  const postCallSummaryOnce = (
    call: {
      mode: 'audio' | 'video';
      label: string;
      sessionId: string | null;
      thread: DirectMessageThread;
      role: 'caller' | 'callee';
      durationSec: number;
    },
    outcome: 'ended' | 'unanswered' | 'rejected'
  ) => {
    if (call.role !== 'caller') return;
    if (call.sessionId && callEndedSummarySentRef.current === call.sessionId) return;
    if (call.sessionId) callEndedSummarySentRef.current = call.sessionId;
    const mins = Math.floor(call.durationSec / 60);
    const secs = String(call.durationSec % 60).padStart(2, '0');
    const summary =
      outcome === 'ended' && call.durationSec > 0
        ? `${call.mode === 'video' ? '📹' : '📞'} ${call.label} · ${mins}:${secs}`
        : outcome === 'rejected'
        ? `${call.mode === 'video' ? '📹' : '📞'} ${call.label} declined (0 VC charged)`
        : `${call.mode === 'video' ? '📹' : '📞'} ${call.label} unanswered (0 VC charged)`;
    onSendDirectMessage(call.thread.id, summary, 'text');
  };

  const clearRingTimer = () => {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
  };

  const peerCall = usePeerCallWebRTC({
    ws,
    callId: activeCall?.sessionId ?? null,
    role: activeCall?.role ?? 'caller',
    mode: activeCall?.mode ?? 'audio',
    active: Boolean(activeCall?.sessionId),
    accepted: Boolean(activeCall?.accepted),
    getAuthToken,
    onRemoteAccepted: () => {
      clearRingTimer();
      setActiveCall((prev) =>
        prev && prev.sessionId === callSessionIdRef.current
          ? { ...prev, accepted: true, status: prev.status === 'connected' ? 'connected' : 'connecting' }
          : prev
      );
    },
    onRemoteEnded: ({ status, reason }) => {
      clearRingTimer();
      const current = activeCallRef.current;
      if (current) {
        const outcome: 'ended' | 'unanswered' | 'rejected' =
          status === 'rejected' || reason === 'rejected'
            ? 'rejected'
            : status === 'unanswered' || reason === 'unanswered'
            ? 'unanswered'
            : 'ended';
        postCallSummaryOnce(current, outcome);
        if (outcome === 'rejected') {
          onShowToast?.(`${current.thread.name} declined the call (0 VC charged).`, '📵');
        } else if (outcome === 'unanswered') {
          onShowToast?.('Call unanswered (0 VC charged).', '📵');
        } else {
          onShowToast?.('Call ended.', '📞');
        }
      }
      callSessionIdRef.current = null;
      setActiveCall(null);
    },
    onRemotePeerDisconnected: () => {
      onShowToast?.('Peer connection interrupted. Attempting to reconnect...', '📡');
    },
    onCallError: ({ code, error }) => {
      onShowToast?.(error, '⚠️');
      if (code === 'FORBIDDEN' || code === 'NOT_FOUND' || code === 'CALL_ENDED') {
        clearRingTimer();
        callSessionIdRef.current = null;
        setActiveCall(null);
      }
    },
  });

  // Clean up media, timers, and voice draft on unmount
  useEffect(() => {
    return () => {
      clearRingTimer();
      if (callSessionIdRef.current && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'call:hangup',
            callId: callSessionIdRef.current,
          })
        );
      }
      if (sendHoldTimerRef.current) window.clearTimeout(sendHoldTimerRef.current);
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (voiceStreamRef.current) {
        voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      for (const att of pendingAttachmentsRef.current) {
        if (att.previewUrl.startsWith('blob:')) URL.revokeObjectURL(att.previewUrl);
      }
      if (voiceDraftRef.current?.url.startsWith('blob:')) {
        URL.revokeObjectURL(voiceDraftRef.current.url);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Promote activeCall status to 'connected' only when WebRTC peer connection truly connects
  useEffect(() => {
    if (!activeCall || !activeCall.accepted) return;
    if (peerCall.callPhase === 'connected' && activeCall.status !== 'connected') {
      setActiveCall((prev) => (prev ? { ...prev, status: 'connected' } : prev));
    }
  }, [activeCall?.accepted, activeCall?.status, peerCall.callPhase]);

  // Accept or display incoming Inbox call handed off from App global signaling listener
  useEffect(() => {
    if (!incomingInboxCall) return;
    const { callId, mode, callType, caller, autoAccept } = incomingInboxCall;
    const fallbackThread: DirectMessageThread = {
      id: `dm-call-${caller.uid || caller.handle.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`,
      peerUid: caller.uid,
      name: caller.name || caller.handle,
      handle: caller.handle,
      initials: getInitials(caller.name || caller.handle),
      avatarUrl: caller.avatarUrl,
      preview: '',
      time: 'Now',
      unread: false,
      messages: [],
    };
    const matchedThread: DirectMessageThread =
      threads.find(
        (t) =>
          (caller.uid && t.peerUid === caller.uid) ||
          t.handle.toLowerCase() === caller.handle.toLowerCase()
      ) ?? fallbackThread;

    const resolvedCallType: Exclude<CallMode, 'discover_video'> =
      callType ?? (mode === 'video' ? 'video_standard' : 'voice');
    const tier =
      inboxCallTiers.find((t) => t.callType === resolvedCallType) ?? inboxCallTiers[0];

    setDrawerMode('none');
    if (threads.some((t) => t.id === matchedThread.id)) {
      setSelectedThreadId(matchedThread.id);
    }
    callSessionIdRef.current = callId;
    lastCallHeartbeatSecRef.current = 0;
    callHeartbeatInFlightRef.current = false;
    setCallSpeakerOn(true);
    setActiveCall({
      mode,
      callType: tier.callType,
      label: tier.label,
      rateVcPerMin: tier.rateVcPerMin,
      sessionId: callId,
      vcCharged: 0,
      thread: matchedThread,
      role: 'callee',
      accepted: Boolean(autoAccept),
      status: autoAccept ? 'connecting' : 'ringing_in',
      durationSec: 0,
    });
    onClearIncomingInboxCall?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingInboxCall]);

  // Call duration timer runs strictly while WebRTC is connected
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'connected' || peerCall.callPhase !== 'connected') {
      return;
    }
    const interval = window.setInterval(() => {
      setActiveCall((prev) =>
        prev && prev.status === 'connected'
          ? { ...prev, durationSec: prev.durationSec + 1 }
          : prev
      );
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeCall?.status, peerCall.callPhase]);

  // Progressive server-authoritative heartbeat billing every 5s (caller only, strictly when connected)
  useEffect(() => {
    if (
      !activeCall ||
      activeCall.role !== 'caller' ||
      activeCall.status !== 'connected' ||
      peerCall.callPhase !== 'connected'
    ) {
      return;
    }
    const sid = activeCall.sessionId;
    if (!sid || !getAuthToken) return;
    const elapsed = activeCall.durationSec;
    if (elapsed <= 0 || elapsed - lastCallHeartbeatSecRef.current < 5 || callHeartbeatInFlightRef.current) {
      return;
    }
    callHeartbeatInFlightRef.current = true;
    void getAuthToken()
      .then(async (token) => {
        if (!token || callSessionIdRef.current !== sid) return;
        const res = await fetch(`/api/calls/${encodeURIComponent(sid)}/heartbeat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            elapsedSeconds: elapsed,
            idempotencyKey: `${sid}_hb_${elapsed}`,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          insufficientBalance?: boolean;
          session?: { totalChargedVc?: number };
          wallet?: WalletState;
          error?: string;
        };
        if (data.wallet && onWalletSync) {
          onWalletSync(data.wallet);
        }
        lastCallHeartbeatSecRef.current = elapsed;
        if (!res.ok || data.insufficientBalance) {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'call:hangup', callId: sid, payload: { elapsedSeconds: elapsed } }));
          }
          peerCall.cleanup();
          callSessionIdRef.current = null;
          setActiveCall(null);
          onShowToast?.(
            data.error || 'Call automatically ended at 0 VC balance.',
            '🪙'
          );
          return;
        }
        if (typeof data.session?.totalChargedVc === 'number') {
          setActiveCall((prev) =>
            prev ? { ...prev, vcCharged: data.session!.totalChargedVc! } : prev
          );
        }
      })
      .finally(() => {
        callHeartbeatInFlightRef.current = false;
      });
  }, [activeCall?.role, activeCall?.status, activeCall?.durationSec, activeCall?.sessionId, peerCall.callPhase, getAuthToken, onWalletSync, onShowToast, ws]);

  // Bind local, remote video, and remote audio elements (playsInline for Android/iOS)
  useEffect(() => {
    if (localCallVideoRef.current) {
      if (activeCall?.mode === 'video' && peerCall.isCameraOn && peerCall.localStream) {
        localCallVideoRef.current.srcObject = peerCall.localStream;
        void localCallVideoRef.current.play().catch(() => {});
      } else {
        localCallVideoRef.current.srcObject = null;
      }
    }
  }, [activeCall?.mode, peerCall.isCameraOn, peerCall.localStream]);

  useEffect(() => {
    if (remoteCallVideoRef.current) {
      if (
        activeCall?.mode === 'video' &&
        peerCall.remoteStream &&
        peerCall.hasRemoteVideo &&
        peerCall.remoteCameraOn
      ) {
        remoteCallVideoRef.current.srcObject = peerCall.remoteStream;
        void remoteCallVideoRef.current.play().catch(() => {});
      } else {
        remoteCallVideoRef.current.srcObject = null;
      }
    }
  }, [activeCall?.mode, peerCall.remoteStream, peerCall.hasRemoteVideo, peerCall.remoteCameraOn]);

  useEffect(() => {
    const audioEl = remoteCallAudioRef.current;
    if (!audioEl) return;
    if (peerCall.remoteStream) {
      audioEl.srcObject = peerCall.remoteStream;
      audioEl.muted = !callSpeakerOn;
      void audioEl.play().catch(() => {});
    } else {
      audioEl.srcObject = null;
    }
  }, [peerCall.remoteStream, callSpeakerOn]);

  const requestCallWithConsent = (
    callType: Exclude<CallMode, 'discover_video'>,
    thread: DirectMessageThread
  ) => {
    setCallMenuOpen(false);
    const tier =
      inboxCallTiers.find((t) => t.callType === callType) ?? inboxCallTiers[0];
    setPendingCallConsent({
      callType: tier.callType,
      label: tier.label,
      rateVcPerMin: tier.rateVcPerMin,
      thread,
    });
  };

  const startCall = async (
    callType: Exclude<CallMode, 'discover_video'>,
    thread: DirectMessageThread
  ) => {
    const tier =
      inboxCallTiers.find((t) => t.callType === callType) ?? inboxCallTiers[0];
    const mode = tier.mode;
    setCallMenuOpen(false);
    setPendingCallConsent(null);

    if (wallet && availableBalanceVc <= 0) {
      onShowToast?.(
        `Your balance is 0 VC. Top up Vybe Coins to start a ${tier.label}.`,
        '🪙'
      );
      return;
    }

    if (!getAuthToken) {
      onShowToast?.('Please sign in to place a live call.', '🔒');
      return;
    }

    setCallStarting(true);
    let sessionId: string | null = null;
    try {
      const token = await getAuthToken();
      if (!token) {
        onShowToast?.('Please sign in to place a live call.', '🔒');
        return;
      }
      const res = await fetch('/api/calls/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          callType: tier.callType,
          recipientUid: thread.peerUid || undefined,
          recipientHandle: thread.handle,
          autoConnect: false,
          consentConfirmed: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        session?: { id: string };
        wallet?: WalletState;
        error?: string;
      };
      if (!res.ok || !data.session?.id) {
        onShowToast?.(data.error || 'Unable to start call.', '⚠️');
        if (data.wallet && onWalletSync) onWalletSync(data.wallet);
        return;
      }
      sessionId = data.session.id;
      if (data.wallet && onWalletSync) onWalletSync(data.wallet);
    } catch {
      onShowToast?.('Network error while starting call.', '⚠️');
      return;
    } finally {
      setCallStarting(false);
    }

    clearRingTimer();
    callSessionIdRef.current = sessionId;
    lastCallHeartbeatSecRef.current = 0;
    callHeartbeatInFlightRef.current = false;
    setCallSpeakerOn(true);
    setActiveCall({
      mode,
      callType: tier.callType,
      label: tier.label,
      rateVcPerMin: tier.rateVcPerMin,
      sessionId,
      vcCharged: 0,
      thread,
      role: 'caller',
      accepted: false,
      status: 'ringing_out',
      durationSec: 0,
    });

    // Acquire mic/camera early so permission issues surface immediately while ringing
    void peerCall.acquireLocalMedia(mode);

    // 45-second unanswered ring timeout (0 VC charged)
    ringTimeoutRef.current = window.setTimeout(() => {
      const current = activeCallRef.current;
      if (current && current.sessionId === sessionId && current.status === 'ringing_out') {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'call:cancel', callId: sessionId }));
        }
        if (getAuthToken) {
          void getAuthToken().then(async (token) => {
            if (!token) return;
            await fetch(`/api/calls/${encodeURIComponent(sessionId!)}/end`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                status: 'unanswered',
                elapsedSeconds: 0,
                idempotencyKey: `${sessionId}_end_unanswered_0`,
              }),
            }).catch(() => {});
          });
        }
        postCallSummaryOnce(current, 'unanswered');
        peerCall.cleanup();
        callSessionIdRef.current = null;
        setActiveCall(null);
        onShowToast?.('No answer after 45s (0 VC charged).', '📵');
      }
    }, 45_000);
  };

  const acceptIncomingCall = async () => {
    if (!activeCall || activeCall.status !== 'ringing_in' || !activeCall.sessionId) return;
    const sid = activeCall.sessionId;
    try {
      if (getAuthToken) {
        const token = await getAuthToken();
        if (token) {
          const res = await fetch(`/api/calls/${encodeURIComponent(sid)}/accept`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
          });
          if (!res.ok) {
            const data = (await res.json().catch(() => ({}))) as { error?: string };
            onShowToast?.(data.error || 'Could not accept call.', '⚠️');
            peerCall.cleanup();
            callSessionIdRef.current = null;
            setActiveCall(null);
            return;
          }
        }
      }
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'call:accept', callId: sid }));
      }
      setActiveCall((prev) =>
        prev && prev.sessionId === sid
          ? { ...prev, accepted: true, status: 'connecting' }
          : prev
      );
    } catch {
      onShowToast?.('Failed to accept call.', '⚠️');
    }
  };

  const declineIncomingCall = () => {
    if (!activeCall) return;
    const sid = activeCall.sessionId;
    clearRingTimer();
    if (sid && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'call:reject', callId: sid }));
    }
    if (sid && getAuthToken) {
      void getAuthToken().then(async (token) => {
        if (!token) return;
        await fetch(`/api/calls/${encodeURIComponent(sid)}/end`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            status: 'rejected',
            elapsedSeconds: 0,
            idempotencyKey: `${sid}_end_rejected_0`,
          }),
        }).catch(() => {});
      });
    }
    peerCall.cleanup();
    callSessionIdRef.current = null;
    setActiveCall(null);
  };

  const toggleCallMute = () => {
    peerCall.toggleMute();
  };

  const toggleCallCamera = async () => {
    if (!activeCall) return;
    if (activeCall.mode === 'audio') {
      requestCallWithConsent('video_standard', activeCall.thread);
      return;
    }
    await peerCall.toggleCamera();
  };

  const endCall = () => {
    if (!activeCall) return;
    if (activeCall.status === 'ringing_in') {
      declineIncomingCall();
      return;
    }
    const callSnapshot = activeCall;
    const { sessionId, durationSec, status } = callSnapshot;
    const finalStatus: 'ended' | 'unanswered' =
      status === 'connected' ? 'ended' : 'unanswered';

    clearRingTimer();
    if (sessionId && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: status === 'ringing_out' ? 'call:cancel' : 'call:hangup',
          callId: sessionId,
          payload: { elapsedSeconds: durationSec },
        })
      );
    }
    peerCall.cleanup();
    callSessionIdRef.current = null;
    setActiveCall(null);

    if (sessionId && getAuthToken) {
      void getAuthToken().then(async (token) => {
        if (!token) return;
        const res = await fetch(`/api/calls/${encodeURIComponent(sessionId)}/end`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            status: finalStatus,
            elapsedSeconds: durationSec,
            idempotencyKey: `${sessionId}_end_${finalStatus}_${durationSec}`,
          }),
        }).catch(() => null);
        if (res && res.ok) {
          const data = (await res.json()) as { wallet?: WalletState };
          if (data.wallet && onWalletSync) {
            onWalletSync(data.wallet, { final: true });
          }
        }
      });
    }

    postCallSummaryOnce(callSnapshot, finalStatus);
  };

  const activeThread = threads.find((t) => t.id === selectedThreadId) ?? null;

  const resolveThreadPresence = (thread: DirectMessageThread) => {
    if (thread.isGroup) {
      return { online: false, lastSeenAt: undefined as string | undefined };
    }
    const live = thread.peerUid ? presenceMap[thread.peerUid] : undefined;
    return {
      online: live ? Boolean(live.online) : Boolean(thread.isOnline),
      lastSeenAt: live?.lastSeenAt || thread.lastSeenAt,
    };
  };

  const activePresence = activeThread ? resolveThreadPresence(activeThread) : null;

  const [peerKeyBundle, setPeerKeyBundle] = useState<PeerE2eeKeyBundle | null>(null);
  const [safetyNumber, setSafetyNumber] = useState<string | null>(null);

  useEffect(() => {
    if (!activeThread || activeThread.isGroup || !uid || !getAuthToken) {
      setPeerKeyBundle(null);
      setSafetyNumber(null);
      return;
    }
    let active = true;
    void (async () => {
      const bundle = await fetchPeerE2eeKey(
        activeThread.handle,
        getAuthToken,
        e2eeKeyRefreshNonce > 0,
        activeThread.peerUid
      );
      if (!active) return;
      setPeerKeyBundle(bundle);
      if (bundle?.publicKeyJwk) {
        try {
          const sn = await computeSharedSafetyNumber(uid, bundle.publicKeyJwk);
          if (active) setSafetyNumber(sn);
        } catch {
          if (active) setSafetyNumber(null);
        }
      } else {
        setSafetyNumber(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeThread?.id, activeThread?.peerUid, activeThread?.handle, activeThread?.isGroup, uid, getAuthToken, e2eeKeyRefreshNonce]);

  useEffect(() => {
    if (!activeThread || activeThread.isGroup || !activeThread.peerUid) return;
    return subscribeLivePeerAvatar(activeThread.peerUid);
  }, [activeThread?.id, activeThread?.peerUid, activeThread?.isGroup]);

  const socialActivity = notifications.filter(
    (n) =>
      n.category === 'social' ||
      n.category === 'creator' ||
      n.category === 'profile_view' ||
      (giftsVisible && n.category === 'gift')
  );
  const profileViewNotifs = notifications.filter((n) => n.category === 'profile_view');
  const systemNotifs = notifications.filter(
    (n) =>
      n.category === 'system' ||
      n.category === 'security' ||
      n.category === 'wallet' ||
      n.category === 'account'
  );

  const seenActivityPopupIdsRef = useRef<Set<string | number>>(new Set());
  // Surface new Activity & New Follower alerts as lightweight non-blocking popups
  useEffect(() => {
    const unread = socialActivity.filter((n) => n.unread);
    if (unread.length === 0) return;
    if (seenActivityPopupIdsRef.current.size === 0) {
      // Seed initially loaded unread alerts so mounting Chat doesn't spam old popups
      for (const n of unread) seenActivityPopupIdsRef.current.add(n.id);
      return;
    }
    const fresh = unread.find((n) => !seenActivityPopupIdsRef.current.has(n.id));
    if (fresh) {
      seenActivityPopupIdsRef.current.add(fresh.id);
      const isFollowAlert = fresh.text.toLowerCase().includes('follow');
      onShowToast?.(fresh.text, isFollowAlert ? '👤' : '✨');
    }
  }, [socialActivity, onShowToast]);

  const normalizedInboxQuery = inboxSearchQuery.trim().toLowerCase();
  const visibleThreads = threads.filter((t) => {
    if (isFakeOrSeededChatThread(t)) return false;
    if (threadFilter === 'groups' && !t.isGroup) return false;
    if (threadFilter === 'requests' && !t.isRequest) return false;
    if (threadFilter === 'all' && t.isRequest) return false;
    if (normalizedInboxQuery) {
      return (
        t.name.toLowerCase().includes(normalizedInboxQuery) ||
        t.handle.toLowerCase().includes(normalizedInboxQuery) ||
        (t.preview || '').toLowerCase().includes(normalizedInboxQuery)
      );
    }
    return true;
  });

  const handleOpenThread = (threadId: string) => {
    setDrawerMode('none');
    setSelectedThreadId(threadId);
    onMarkThreadRead(threadId);
  };

  const startThreadLongPress = (thread: DirectMessageThread) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setDeleteTargetThread(thread);
    }, 550);
  };

  const cancelThreadLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleWaveHi = (e: React.MouseEvent, thread: DirectMessageThread) => {
    e.stopPropagation();
    void onSendDirectMessage(thread.id, '👋 Hey!', 'text');
    handleOpenThread(thread.id);
  };

  useEffect(() => {
    if (!selectedThreadId) return;
    const t = window.setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [selectedThreadId, activeThread?.messages.length]);

  const discardVoiceDraft = () => {
    draftUsingBufferRef.current = false;
    draftBufferPlayerRef.current.stop();
    if (draftAudioRef.current) {
      draftAudioRef.current.pause();
      draftAudioRef.current.currentTime = 0;
    }
    clearMediaSession();
    setIsPlayingDraft(false);
    setDraftPlayTime(0);
    setVoiceDraft((prev) => {
      if (prev?.url.startsWith('blob:')) URL.revokeObjectURL(prev.url);
      return null;
    });
  };

  const clearPendingAttachments = () => {
    setPendingAttachments((prev) => {
      for (const item of prev) {
        if (item.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
  };

  const removePendingAttachment = (attId: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((a) => a.id === attId);
      if (target?.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((a) => a.id !== attId);
    });
  };

  const handleFilesChosen = (files: FileList | null) => {
    setAttachmentSheetOpen(false);
    if (!files || files.length === 0) return;
    setComposerError(null);
    const nextValid: PendingChatAttachment[] = [];
    const errors: string[] = [];

    Array.from(files)
      .slice(0, 10)
      .forEach((file) => {
        const validation = classifyChatAttachment(file, file.name);
        if (!validation.valid) {
          errors.push(`${file.name}: ${validation.error || 'Unsupported file'}`);
          return;
        }
        nextValid.push({
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          kind: validation.kind,
          previewUrl: URL.createObjectURL(file),
          fileName: file.name || `vybe_${validation.kind}`,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
        });
      });

    if (errors.length > 0) {
      const errMsg = errors[0];
      setComposerError(errMsg);
      onShowToast?.(errMsg, '⚠️');
    }
    if (nextValid.length > 0) {
      setPendingAttachments((prev) => [...prev, ...nextValid].slice(0, 10));
    }
  };

  const cleanupRecordingStream = () => {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    isRecordingVoiceRef.current = false;
    setIsRecordingVoice(false);
  };

  const stopVoiceRecording = (cancel = false) => {
    voiceCancelledRef.current = cancel;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupRecordingStream();
      }
    } else {
      cleanupRecordingStream();
    }
  };

  const startVoiceRecording = async () => {
    if (!activeThread || isRecordingVoiceRef.current || uploadingState.active) return;
    setComposerError(null);
    discardVoiceDraft();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      const msg = 'Voice recording is not supported on this browser or device.';
      setComposerError(msg);
      onShowToast?.(msg, '🎙️');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!sendPressActiveRef.current) {
        // User released finger while mic permission prompt was pending
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      voiceCancelledRef.current = false;

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const chosenMime = mimeCandidates.find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      recordingStartMsRef.current = Date.now();
      setRecordingSeconds(0);
      isRecordingVoiceRef.current = true;
      setIsRecordingVoice(true);

      recordingTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartMsRef.current) / 1000);
        setRecordingSeconds(elapsed);
      }, 250);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        cleanupRecordingStream();
        const errTxt = 'Microphone recording failed. Please try again.';
        setComposerError(errTxt);
        onShowToast?.(errTxt, '⚠️');
      };

      recorder.onstop = () => {
        const elapsedSec = Math.max(
          1,
          Math.round((Date.now() - recordingStartMsRef.current) / 1000)
        );
        const chunks = [...voiceChunksRef.current];
        const mime = recorder.mimeType || chosenMime || 'audio/webm';
        const cancelled = voiceCancelledRef.current;
        cleanupRecordingStream();

        if (cancelled) {
          return;
        }
        const blob = new Blob(chunks, { type: mime });
        if (blob.size <= 0) {
          const msg = 'Recording was too short. Hold the pink send button while speaking.';
          setComposerError(msg);
          onShowToast?.(msg, '🎙️');
          return;
        }
        const previewUrl = URL.createObjectURL(blob);
        setVoiceDraft({
          blob,
          url: previewUrl,
          mimeType: blob.type || mime,
          durationSec: elapsedSec,
        });
      };

      recorder.start(200);
    } catch (err) {
      cleanupRecordingStream();
      const name = err instanceof DOMException ? err.name : '';
      const msg =
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'Microphone permission denied. Allow microphone access to record voice notes.'
          : name === 'NotFoundError' || name === 'DevicesNotFoundError'
          ? 'No microphone was found on this device.'
          : 'Could not access microphone for voice recording.';
      setComposerError(msg);
      onShowToast?.(msg, '🎙️');
    }
  };

  useEffect(() => {
    const handleGlobalRelease = () => {
      if (!sendPressActiveRef.current && !isRecordingVoiceRef.current) return;
      sendPressActiveRef.current = false;
      if (sendHoldTimerRef.current) {
        window.clearTimeout(sendHoldTimerRef.current);
        sendHoldTimerRef.current = null;
      }
      if (isRecordingVoiceRef.current) {
        suppressNextSendClickRef.current = true;
        stopVoiceRecording(false);
      }
    };
    window.addEventListener('pointerup', handleGlobalRelease);
    window.addEventListener('pointercancel', handleGlobalRelease);
    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
    };
  }, []);

  const handleSendVoiceDraft = async () => {
    if (!activeThread || !voiceDraft || isSendingRef.current) return;
    isSendingRef.current = true;
    setComposerError(null);
    setUploadingState({ active: true, progress: 10, label: 'Uploading voice note...' });

    try {
      const ext = voiceDraft.mimeType.includes('mp4')
        ? 'm4a'
        : voiceDraft.mimeType.includes('ogg')
        ? 'ogg'
        : 'webm';
      const uploadName = `voice_note_${Date.now()}.${ext}`;
      let uploadBlob: Blob = voiceDraft.blob;
      let e2eeMeta: Partial<ChatMessageAttachmentMeta> = {};
      let e2eeEncrypted = false;

      if (!activeThread.isGroup && uid && peerKeyBundle?.publicKeyJwk) {
        const enc = await encryptDmBinaryAttachment({
          myUid: uid,
          peerPublicKeyJwk: peerKeyBundle.publicKeyJwk,
          fileOrBlob: voiceDraft.blob,
          fileName: uploadName,
          mimeType: voiceDraft.mimeType,
        });
        uploadBlob = enc.encryptedBlob;
        e2eeEncrypted = true;
        e2eeMeta = {
          e2eeVersion: E2EE_VERSION,
          e2eeSenderPubJwk: enc.e2eeSenderPubJwk,
          e2eeIv: enc.e2eeIv,
        };
      }

      const uploaded = await uploadMediaWithFallback({
        file: uploadBlob,
        folder: 'audio',
        uid,
        fileName: uploadName,
        getAuthToken,
        preferServerUpload: true,
        throwOnServerError: true,
        visibility: 'private',
        threadId: activeThread.id,
        recipientHandle: activeThread.handle,
        e2eeEncrypted,
        onProgress: (pct) =>
          setUploadingState({
            active: true,
            progress: pct,
            label: e2eeEncrypted ? 'Encrypting & uploading voice note...' : 'Uploading voice note...',
          }),
      });

      await onSendDirectMessage(activeThread.id, 'Voice note', 'voice', {
        mediaUrl: uploaded.url,
        mimeType: voiceDraft.mimeType,
        fileName: uploaded.fileName || uploadName,
        fileSize: voiceDraft.blob.size,
        durationSec: voiceDraft.durationSec,
        ...e2eeMeta,
      });

      discardVoiceDraft();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice note upload failed. Retry?';
      setComposerError(msg);
      onShowToast?.(msg, '⚠️');
    } finally {
      isSendingRef.current = false;
      setUploadingState({ active: false, progress: 0, label: '' });
    }
  };

  useEffect(() => {
    if (!isPlayingDraft || !draftUsingBufferRef.current) return;
    const timer = window.setInterval(() => {
      setDraftPlayTime(draftBufferPlayerRef.current.getCurrentTime());
    }, 120);
    return () => window.clearInterval(timer);
  }, [isPlayingDraft]);

  const toggleDraftAudioPlayback = async () => {
    const el = draftAudioRef.current;
    if (!voiceDraft) return;
    try {
      if (isPlayingDraft) {
        draftUsingBufferRef.current = false;
        draftBufferPlayerRef.current.stop();
        if (el) el.pause();
        clearMediaSession();
        setIsPlayingDraft(false);
      } else {
        const vol = getPersistedVolume();
        const fallbackToHtml = () => {
          draftUsingBufferRef.current = false;
          if (!el) {
            setIsPlayingDraft(false);
            return;
          }
          clearMediaSession();
          el.volume = vol;
          void el
            .play()
            .then(() => {
              clearMediaSession();
              setIsPlayingDraft(true);
            })
            .catch(() => setIsPlayingDraft(false));
        };
        if (isInAppDecodableMediaUrl(voiceDraft.url)) {
          if (el) el.pause();
          draftUsingBufferRef.current = true;
          setIsPlayingDraft(true);
          draftBufferPlayerRef.current.play({
            url: voiceDraft.url,
            offsetSec: 0,
            loop: false,
            volume: vol,
            onEnded: () => {
              draftUsingBufferRef.current = false;
              setIsPlayingDraft(false);
              setDraftPlayTime(0);
              clearMediaSession();
            },
            onFallback: fallbackToHtml,
          });
        } else {
          fallbackToHtml();
        }
      }
    } catch {
      draftUsingBufferRef.current = false;
      draftBufferPlayerRef.current.stop();
      setIsPlayingDraft(false);
    }
  };

  const handleReplySubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (suppressNextSendClickRef.current) {
      suppressNextSendClickRef.current = false;
      return;
    }
    if (!activeThread || isSendingRef.current || isRecordingVoiceRef.current) return;

    const trimmed = replyText.trim();
    const attachmentsToSend = [...pendingAttachments];
    if (!trimmed && attachmentsToSend.length === 0) return;

    isSendingRef.current = true;
    setComposerError(null);

    try {
      if (attachmentsToSend.length > 0) {
        const failedIds: string[] = [];
        let captionRemaining = trimmed;

        for (let i = 0; i < attachmentsToSend.length; i += 1) {
          const item = attachmentsToSend[i];
          setUploadingState({
            active: true,
            progress: 10,
            label: `Uploading ${i + 1}/${attachmentsToSend.length}: ${item.fileName}`,
          });
          try {
            const folder =
              item.kind === 'image'
                ? 'images'
                : item.kind === 'video'
                ? 'videos'
                : item.kind === 'voice'
                ? 'audio'
                : 'documents';
            let uploadPayload: File | Blob = item.file;
            let e2eeMeta: Partial<ChatMessageAttachmentMeta> = {};
            let e2eeEncrypted = false;

            if (!activeThread.isGroup && uid && peerKeyBundle?.publicKeyJwk) {
              const enc = await encryptDmBinaryAttachment({
                myUid: uid,
                peerPublicKeyJwk: peerKeyBundle.publicKeyJwk,
                fileOrBlob: item.file,
                fileName: item.fileName,
                mimeType: item.mimeType,
              });
              uploadPayload = enc.encryptedBlob;
              e2eeEncrypted = true;
              e2eeMeta = {
                e2eeVersion: E2EE_VERSION,
                e2eeSenderPubJwk: enc.e2eeSenderPubJwk,
                e2eeIv: enc.e2eeIv,
              };
            }

            const uploaded = await uploadMediaWithFallback({
              file: uploadPayload,
              folder,
              uid,
              fileName: item.fileName,
              getAuthToken,
              preferServerUpload: true,
              throwOnServerError: true,
              visibility: 'private',
              threadId: activeThread.id,
              recipientHandle: activeThread.handle,
              e2eeEncrypted,
              onProgress: (pct) =>
                setUploadingState({
                  active: true,
                  progress: pct,
                  label: e2eeEncrypted
                    ? `Encrypting & uploading ${i + 1}/${attachmentsToSend.length}: ${item.fileName}`
                    : `Uploading ${i + 1}/${attachmentsToSend.length}: ${item.fileName}`,
                }),
            });

            const msgText =
              i === 0 && captionRemaining
                ? captionRemaining
                : item.kind === 'file'
                ? item.fileName
                : item.kind === 'image'
                ? '[image]'
                : item.kind === 'video'
                ? '[video]'
                : 'Voice note';
            if (i === 0) captionRemaining = '';

            await onSendDirectMessage(activeThread.id, msgText, item.kind, {
              mediaUrl: uploaded.url,
              mimeType: item.mimeType,
              fileName: uploaded.fileName || item.fileName,
              fileSize: item.fileSize,
              durationSec: uploaded.durationSec,
              ...e2eeMeta,
            });
            removePendingAttachment(item.id);
          } catch (uploadErr) {
            failedIds.push(item.id);
            const reason =
              uploadErr instanceof Error ? uploadErr.message : `Failed to upload ${item.fileName}`;
            setComposerError(reason);
            onShowToast?.(reason, '⚠️');
          }
        }
        if (failedIds.length === 0) {
          setReplyText('');
        }
      } else if (trimmed) {
        await onSendDirectMessage(activeThread.id, trimmed, 'text');
        setReplyText('');
      }
    } finally {
      isSendingRef.current = false;
      setUploadingState({ active: false, progress: 0, label: '' });
    }
  };

  const callOverlays = (
    <>
      {/* Pre-Call Rate & Explicit Consent Modal */}
      {pendingCallConsent && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Paid Call Rate"
        >
          <div className="max-w-sm w-full rounded-2xl bg-surface border border-white/15 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins className="w-5 h-5 text-vybeCyan shrink-0" />
                <h3 className="font-display font-extrabold text-base text-white">
                  {pendingCallConsent.label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingCallConsent(null)}
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-obsidian border border-white/10 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-400">Calling:</span>
                <strong className="text-white">{pendingCallConsent.thread.handle}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Caller Rate:</span>
                <strong className="text-vybeCyan font-mono">
                  {pendingCallConsent.rateVcPerMin} VC/min ($
                  {vcToUsd(pendingCallConsent.rateVcPerMin, economyConfig).toFixed(3)}/min)
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Creator Revenue Share:</span>
                <strong className="text-emerald-300">70% Creator / 30% Vybe</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Your Coin Balance:</span>
                <strong className="text-white font-mono">
                  {formatVc(availableBalanceVc)} VC
                </strong>
              </div>
            </div>

            <p className="text-[11px] text-zinc-300 leading-relaxed">
              Billing starts only after {pendingCallConsent.thread.name} answers. Unanswered,
              rejected, or failed calls cost 0 VC, and the recipient pays nothing. Call
              auto-stops cleanly if your balance hits 0 VC.
            </p>

            {wallet && availableBalanceVc <= 0 ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingCallConsent(null);
                    if (onOpenWallet) onOpenWallet();
                    else onNavigateSection?.('wallet');
                  }}
                  className="flex-1 min-h-[40px] px-4 py-2 rounded-xl bg-amber-400 text-obsidian font-extrabold text-xs cursor-pointer"
                >
                  Deposit Coins in Wallet →
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCallConsent(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-white/10 text-white font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={callStarting}
                  onClick={() =>
                    void startCall(
                      pendingCallConsent.callType,
                      pendingCallConsent.thread
                    )
                  }
                  className="flex-1 min-h-[40px] px-4 py-2 rounded-xl bg-vybePurple text-white font-extrabold text-xs hover:brightness-110 disabled:opacity-60 cursor-pointer"
                >
                  {callStarting
                    ? 'Connecting...'
                    : `Agree & Call (${pendingCallConsent.rateVcPerMin} VC/min)`}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCallConsent(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-white/10 text-white font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active Audio / Video Call Overlay (Genuine 1-to-1 WebRTC — independent of activeThread) */}
      {activeCall && (
        <div
          className="fixed inset-0 z-50 bg-obsidian/95 backdrop-blur-xl flex flex-col justify-between p-5 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`${activeCall.label} with ${activeCall.thread.name}`}
        >
          {/* Remote Audio Stream (unlocked with playsInline for mobile/Android browsers) */}
          <audio ref={remoteCallAudioRef} autoPlay playsInline className="hidden" />

          <div className="relative z-20 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-card/90 border border-white/10 text-[11px] font-bold text-vybeCyan">
              {activeCall.mode === 'video' ? (
                <Video className="w-3.5 h-3.5" />
              ) : (
                <Phone className="w-3.5 h-3.5" />
              )}
              <span>
                {activeCall.label} · {activeCall.rateVcPerMin} VC/min
              </span>
            </span>
            <span className="text-xs font-mono tabular-nums text-zinc-200 px-2.5 py-1 rounded-full bg-black/50">
              {activeCall.status === 'ringing_in'
                ? 'Incoming (0 VC)...'
                : activeCall.status === 'ringing_out'
                ? 'Ringing (0 VC)...'
                : activeCall.status === 'connecting' || peerCall.callPhase === 'connecting'
                ? 'Connecting...'
                : peerCall.callPhase === 'reconnecting'
                ? 'Reconnecting...'
                : peerCall.callPhase === 'failed'
                ? 'Failed'
                : `${Math.floor(activeCall.durationSec / 60)}:${String(
                    activeCall.durationSec % 60
                  ).padStart(2, '0')}${
                    activeCall.role === 'caller' ? ` · -${formatVc(activeCall.vcCharged)} VC` : ''
                  }${peerCall.iceCandidateType === 'relay' ? ' · TURN' : ''}`}
            </span>
          </div>

          <div className="relative flex-1 my-5 rounded-3xl overflow-hidden bg-gradient-to-b from-card via-surface to-obsidian border border-white/10 flex flex-col items-center justify-center p-6 text-center">
            {/* Genuine Remote Video Stream */}
            {activeCall.mode === 'video' &&
              peerCall.remoteStream &&
              peerCall.hasRemoteVideo &&
              peerCall.remoteCameraOn && (
                <video
                  ref={remoteCallVideoRef}
                  autoPlay
                  playsInline
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}

            {/* Subtle scrim when remote video is active */}
            {activeCall.mode === 'video' &&
              peerCall.remoteStream &&
              peerCall.hasRemoteVideo &&
              peerCall.remoteCameraOn && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/65 pointer-events-none"
                />
              )}

            {/* Avatar fallback ONLY when audio call, ringing, connecting, or remote camera off */}
            {!(
              activeCall.mode === 'video' &&
              peerCall.remoteStream &&
              peerCall.hasRemoteVideo &&
              peerCall.remoteCameraOn
            ) && (
              <div className="relative z-10 flex flex-col items-center">
                <div className="relative mb-4">
                  <div
                    className={`w-28 h-28 rounded-full p-1 vybe-gradient-bg ${
                      activeCall.status === 'ringing_out' ||
                      activeCall.status === 'ringing_in' ||
                      activeCall.status === 'connecting'
                        ? 'animate-pulse'
                        : ''
                    }`}
                  >
                    <UserAvatar
                      uid={activeCall.thread.peerUid}
                      handle={activeCall.thread.handle}
                      name={activeCall.thread.name}
                      src={activeCall.thread.avatarUrl}
                      sizeClass="w-full h-full"
                      iconClassName="w-12 h-12"
                    />
                  </div>
                </div>
                <h2 className="font-display font-extrabold text-xl text-white">
                  {activeCall.thread.name}
                </h2>
                <p className="text-xs text-zinc-300 mt-1 max-w-xs">
                  {activeCall.status === 'ringing_in'
                    ? `Incoming ${activeCall.mode === 'video' ? 'video' : 'voice'} call from ${activeCall.thread.handle}`
                    : activeCall.status === 'ringing_out'
                    ? `Ringing ${activeCall.thread.handle} · Billing starts only if answered`
                    : peerCall.callPhase === 'failed'
                    ? 'Could not establish WebRTC connection.'
                    : peerCall.callPhase === 'reconnecting'
                    ? 'Reconnecting peer media...'
                    : activeCall.status === 'connecting'
                    ? 'Establishing secure WebRTC connection...'
                    : activeCall.mode === 'video' && !peerCall.remoteCameraOn
                    ? `${activeCall.thread.name} turned their camera off`
                    : `${activeCall.thread.handle} · ${activeCall.rateVcPerMin} VC/min${
                        activeCall.role === 'caller' ? ` · ${formatVc(availableBalanceVc)} VC left` : ''
                      }`}
                </p>
              </div>
            )}

            {/* Remote name & status overlay when remote video fills frame */}
            {activeCall.mode === 'video' &&
              peerCall.remoteStream &&
              peerCall.hasRemoteVideo &&
              peerCall.remoteCameraOn && (
                <div className="absolute bottom-4 left-4 z-10 text-left bg-black/55 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10">
                  <div className="font-display font-bold text-sm text-white">
                    {activeCall.thread.name}
                  </div>
                  <div className="text-[11px] text-vybeCyan flex items-center gap-1.5">
                    <span>{activeCall.thread.handle}</span>
                    {peerCall.remoteMuted && (
                      <span className="inline-flex items-center gap-1 text-amber-200">
                        <MicOff className="w-3 h-3" /> Muted
                      </span>
                    )}
                  </div>
                </div>
              )}

            {peerCall.remoteMuted &&
              !(activeCall.mode === 'video' && peerCall.hasRemoteVideo && peerCall.remoteCameraOn) && (
                <div className="relative z-10 mt-3 px-3 py-1 rounded-full bg-black/60 border border-amber-400/35 text-[11px] text-amber-200 inline-flex items-center gap-1.5">
                  <MicOff className="w-3.5 h-3.5" />
                  <span>{activeCall.thread.name} is muted</span>
                </div>
              )}

            {peerCall.mediaError && (
              <div className="relative z-10 mt-3 px-3 py-1.5 rounded-xl bg-black/75 border border-amber-400/40 text-[11px] text-amber-200 max-w-xs">
                {peerCall.mediaError}
              </div>
            )}

            {peerCall.callPhase === 'failed' && (
              <div className="relative z-10 mt-3 flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs text-rose-300">
                  <WifiOff className="w-4 h-4" />
                  Connection lost
                </span>
                <button
                  type="button"
                  onClick={() => void peerCall.sendIceRestart()}
                  className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                >
                  Reconnect
                </button>
              </div>
            )}

            {/* Local Self-View PIP during Video Call */}
            {activeCall.mode === 'video' && peerCall.isCameraOn && (
              <div className="absolute bottom-4 right-4 z-20 w-24 h-36 sm:w-28 sm:h-40 rounded-2xl overflow-hidden bg-black/80 border border-white/25 shadow-2xl flex items-center justify-center">
                {peerCall.hasLocalVideo && peerCall.localStream ? (
                  <video
                    ref={localCallVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${
                      peerCall.facingMode === 'user' ? 'scale-x-[-1]' : ''
                    }`}
                  />
                ) : (
                  <div className="text-[11px] font-bold text-zinc-400 px-2">
                    Camera off
                  </div>
                )}
              </div>
            )}
          </div>

          {activeCall.status === 'ringing_in' ? (
            <div className="flex items-center justify-center gap-6 pb-2">
              <button
                type="button"
                onClick={declineIncomingCall}
                aria-label="Decline call"
                className="w-15 h-15 rounded-full bg-rose-500 hover:brightness-110 text-white flex items-center justify-center shadow-[0_0_25px_rgba(244,63,94,0.4)] cursor-pointer transition"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={() => void acceptIncomingCall()}
                aria-label="Accept call"
                className="w-15 h-15 rounded-full bg-emerald-500 hover:brightness-110 text-white flex items-center justify-center shadow-[0_0_25px_rgba(16,185,129,0.45)] cursor-pointer transition"
              >
                {activeCall.mode === 'video' ? (
                  <Video className="w-6 h-6" />
                ) : (
                  <Phone className="w-6 h-6" />
                )}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-3 sm:gap-4 pb-2">
              <button
                type="button"
                onClick={toggleCallMute}
                aria-label={peerCall.isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`w-13 h-13 rounded-full flex items-center justify-center transition cursor-pointer ${
                  peerCall.isMuted
                    ? 'bg-white text-obsidian'
                    : 'bg-white/12 text-white hover:bg-white/20'
                }`}
              >
                {peerCall.isMuted ? (
                  <MicOff className="w-5 h-5" />
                ) : (
                  <Mic className="w-5 h-5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void toggleCallCamera()}
                aria-label={
                  activeCall.mode === 'video' && peerCall.isCameraOn
                    ? 'Turn camera off'
                    : 'Turn camera on'
                }
                className={`w-13 h-13 rounded-full flex items-center justify-center transition cursor-pointer ${
                  activeCall.mode === 'video' && peerCall.isCameraOn
                    ? 'bg-white/12 text-white hover:bg-white/20'
                    : 'bg-white text-obsidian'
                }`}
              >
                {activeCall.mode === 'video' && peerCall.isCameraOn ? (
                  <Video className="w-5 h-5" />
                ) : (
                  <VideoOff className="w-5 h-5" />
                )}
              </button>

              {activeCall.mode === 'video' && peerCall.canSwitchCamera && (
                <button
                  type="button"
                  onClick={() => void peerCall.switchCamera()}
                  aria-label="Switch camera"
                  className="w-13 h-13 rounded-full bg-white/12 text-white hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
                >
                  <SwitchCamera className="w-5 h-5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setCallSpeakerOn((s) => !s)}
                aria-label={callSpeakerOn ? 'Mute speaker' : 'Enable speaker'}
                className={`w-13 h-13 rounded-full flex items-center justify-center transition cursor-pointer ${
                  callSpeakerOn
                    ? 'bg-vybeCyan/20 text-vybeCyan border border-vybeCyan/40'
                    : 'bg-white/12 text-zinc-300'
                }`}
              >
                {callSpeakerOn ? (
                  <Volume2 className="w-5 h-5" />
                ) : (
                  <VolumeX className="w-5 h-5" />
                )}
              </button>

              <button
                type="button"
                onClick={endCall}
                aria-label="End call"
                className="w-15 h-13 rounded-full bg-rose-500 hover:brightness-110 text-white flex items-center justify-center shadow-[0_0_25px_rgba(244,63,94,0.4)] cursor-pointer transition"
              >
                <PhoneOff className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );

  /* 1. ACTIVE CHAT ROOM VIEW */
  if (activeThread) {
    return (
      <section className="w-full h-full min-h-0 bg-[radial-gradient(ellipse_at_top_right,rgba(160,32,240,0.18),transparent_48%),radial-gradient(ellipse_at_bottom_left,rgba(0,240,255,0.10),transparent_48%),#10101B] flex flex-col">
        <div className="max-w-3xl w-full mx-auto h-full min-h-0 flex flex-col bg-obsidian/70 lg:border-x lg:border-vybePurple/25">
          {/* Chat Header */}
          <header className="relative shrink-0 px-4 py-3 bg-[#17132A]/95 backdrop-blur-md border-b border-vybePurple/30 flex items-center justify-between gap-3">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-gradient-to-r from-vybeCyan/60 via-vybePurple/75 to-vybePink/60"
            />
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedThreadId(null)}
                aria-label="Back to Inbox"
                className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-vybePurple/25 border border-white/10 hover:border-vybePurple/40 flex items-center justify-center text-white hover:text-vybeCyan cursor-pointer shrink-0 transition"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              {!activeThread.isGroup && onOpenCreatorProfile ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenCreatorProfile({
                      uid: activeThread.peerUid,
                      handle: activeThread.handle,
                      name: activeThread.name,
                      avatarUrl: activeThread.avatarUrl,
                    })
                  }
                  aria-label={`View ${activeThread.name}'s profile`}
                  title={`View ${activeThread.handle}'s profile`}
                  className="relative w-10 h-10 rounded-full p-[2px] vybe-gradient-bg shrink-0 cursor-pointer hover:opacity-95 transition focus:outline-none focus:ring-2 focus:ring-vybeCyan/60 shadow-[0_0_12px_rgba(160,32,240,0.35)]"
                >
                  <UserAvatar
                    uid={activeThread.peerUid}
                    handle={activeThread.handle}
                    name={activeThread.name}
                    src={activeThread.avatarUrl}
                    sizeClass="w-full h-full"
                  />
                  {activePresence && (
                    <span
                      aria-label={activePresence.online ? 'Online' : 'Offline'}
                      data-presence={activePresence.online ? 'online' : 'offline'}
                      title={
                        activePresence.online
                          ? 'Online now'
                          : activePresence.lastSeenAt
                          ? `Offline · Last seen ${formatRelativeLastSeen(activePresence.lastSeenAt)}`
                          : 'Offline'
                      }
                      className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#17132A] ${
                        activePresence.online
                          ? 'bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.75)]'
                          : 'bg-zinc-500'
                      }`}
                    />
                  )}
                </button>
              ) : (
                <div className="relative w-10 h-10 rounded-full shrink-0">
                  {activeThread.isGroup && !activeThread.avatarUrl ? (
                    <div className="w-full h-full rounded-full vybe-gradient-bg p-0.5 shadow-[0_0_12px_rgba(160,32,240,0.35)]">
                      <div className="w-full h-full rounded-full bg-[#1C1733] flex items-center justify-center text-xs font-bold text-white">
                        <Users className="w-4 h-4 text-vybeCyan" />
                      </div>
                    </div>
                  ) : (
                    <div className="w-full h-full rounded-full p-[2px] vybe-gradient-bg">
                      <UserAvatar
                        uid={activeThread.peerUid}
                        handle={activeThread.handle}
                        name={activeThread.name}
                        src={activeThread.avatarUrl}
                        sizeClass="w-full h-full"
                      />
                    </div>
                  )}
                  {!activeThread.isGroup && activePresence && (
                    <span
                      aria-label={activePresence.online ? 'Online' : 'Offline'}
                      data-presence={activePresence.online ? 'online' : 'offline'}
                      title={
                        activePresence.online
                          ? 'Online now'
                          : activePresence.lastSeenAt
                          ? `Offline · Last seen ${formatRelativeLastSeen(activePresence.lastSeenAt)}`
                          : 'Offline'
                      }
                      className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-surface ${
                        activePresence.online
                          ? 'bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.75)]'
                          : 'bg-zinc-500'
                      }`}
                    />
                  )}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-1 min-w-0">
                  {!activeThread.isGroup && onOpenCreatorProfile ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreatorProfile({
                          uid: activeThread.peerUid,
                          handle: activeThread.handle,
                          name: activeThread.name,
                          avatarUrl: activeThread.avatarUrl,
                        })
                      }
                      title={`View ${activeThread.handle}'s profile`}
                      className="text-sm font-bold text-white hover:text-vybeCyan transition truncate cursor-pointer text-left"
                    >
                      {activeThread.name}
                    </button>
                  ) : (
                    <span className="text-sm font-bold text-white truncate">
                      {activeThread.name}
                    </span>
                  )}
                  {!activeThread.isGroup &&
                    isOfficialVybeAccount({
                      uid: activeThread.peerUid,
                      handle: activeThread.handle,
                    }) && <VerifiedBadge size="sm" isOfficial />}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 truncate">
                  {!activeThread.isGroup && activePresence && (
                    <span
                      className={`inline-flex items-center gap-1 shrink-0 font-semibold ${
                        activePresence.online ? 'text-blue-400' : 'text-zinc-500'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          activePresence.online ? 'bg-blue-500' : 'bg-zinc-500'
                        }`}
                      />
                      <span>
                        {activePresence.online
                          ? 'Active now'
                          : activePresence.lastSeenAt
                          ? `Offline · ${formatRelativeLastSeen(activePresence.lastSeenAt)}`
                          : 'Offline'}
                      </span>
                    </span>
                  )}
                  {!activeThread.isGroup && onOpenCreatorProfile ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreatorProfile({
                          uid: activeThread.peerUid,
                          handle: activeThread.handle,
                          name: activeThread.name,
                          avatarUrl: activeThread.avatarUrl,
                        })
                      }
                      className="truncate hover:text-vybeCyan transition cursor-pointer"
                    >
                      {`· ${activeThread.handle}`}
                    </button>
                  ) : (
                    <span className="truncate">
                      {!activeThread.isGroup ? `· ${activeThread.handle}` : activeThread.handle}
                    </span>
                  )}
                </div>
                <div className="text-[10px] flex items-center gap-1 mt-0.5 truncate">
                  <Lock
                    className={`w-2.5 h-2.5 shrink-0 ${
                      !activeThread.isGroup && safetyNumber ? 'text-emerald-400' : 'text-zinc-400'
                    }`}
                  />
                  {activeThread.isGroup ? (
                    <span className="text-zinc-400">
                      Group chat · Transport encrypted (not E2EE)
                    </span>
                  ) : safetyNumber ? (
                    <span className="text-emerald-300 font-semibold">
                      End-to-End Encrypted · Safety #{safetyNumber}
                    </span>
                  ) : (
                    <span className="text-zinc-400">
                      Server-encrypted private media · Peer E2EE key pending
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="relative flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setThreadSearchOpen((open) => {
                    const next = !open;
                    if (!next) setThreadSearchQuery('');
                    else window.setTimeout(() => threadSearchInputRef.current?.focus(), 40);
                    return next;
                  });
                }}
                aria-label={threadSearchOpen ? 'Close message search' : 'Search in conversation'}
                title="Search messages"
                className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                  threadSearchOpen
                    ? 'bg-vybeCyan/20 text-vybeCyan border border-vybeCyan/40'
                    : 'hover:bg-white/10 text-zinc-200 hover:text-vybeCyan'
                }`}
              >
                {threadSearchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
              </button>

              {giftsVisible && onSendGiftToUser && !activeThread.isGroup && (
                <button
                  type="button"
                  onClick={() =>
                    onSendGiftToUser({
                      uid: activeThread.peerUid,
                      handle: activeThread.handle,
                      name: activeThread.name,
                    })
                  }
                  aria-label={`Send virtual gift to ${activeThread.handle}`}
                  title="Send Gift"
                  className="w-9 h-9 rounded-full hover:bg-vybePink/15 flex items-center justify-center text-vybePink hover:brightness-110 transition cursor-pointer"
                >
                  <Gift className="w-4.5 h-4.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setCallMenuOpen((o) => !o)}
                aria-label={`Call ${activeThread.name}`}
                title="Audio or Video call"
                className={`w-9 h-9 rounded-full flex items-center justify-center border transition cursor-pointer ${
                  callMenuOpen
                    ? 'vybe-gradient-bg text-white border-white/20 shadow-[0_0_14px_rgba(160,32,240,0.4)]'
                    : 'bg-vybeCyan/12 border-vybeCyan/30 text-vybeCyan hover:bg-vybeCyan/20'
                }`}
              >
                <Smartphone className="w-4.5 h-4.5" />
              </button>

              {callMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setCallMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 top-11 z-40 w-64 rounded-2xl bg-surface border border-white/15 shadow-2xl p-2 space-y-1">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Creator Calls (70% Creator Share)
                    </div>
                    {inboxCallTiers.map((tier) => (
                      <button
                        key={tier.callType}
                        type="button"
                        onClick={() => requestCallWithConsent(tier.callType, activeThread)}
                        className="w-full px-2.5 py-2 rounded-xl hover:bg-white/10 flex items-center justify-between gap-2 text-left cursor-pointer transition"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-7 h-7 rounded-full bg-vybeCyan/15 text-vybeCyan flex items-center justify-center shrink-0">
                            {tier.callType === 'voice' ? (
                              <Phone className="w-3.5 h-3.5" />
                            ) : tier.callType === 'video_vip' ? (
                              <Crown className="w-3.5 h-3.5 text-amber-300" />
                            ) : tier.callType === 'video_premium' ? (
                              <Sparkles className="w-3.5 h-3.5 text-vybePurple" />
                            ) : (
                              <Video className="w-3.5 h-3.5" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {tier.label}
                            </div>
                            <div className="text-[10px] text-zinc-400 truncate">
                              {tier.subtitle}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono">
                          <div className="text-[11px] font-extrabold text-vybeCyan">
                            {tier.rateVcPerMin} VC/m
                          </div>
                          <div className="text-[9px] text-zinc-400">
                            ${vcToUsd(tier.rateVcPerMin, economyConfig).toFixed(3)}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  const isMuted = Boolean(notifPrefs.mutedConversations[activeThread.id]);
                  void toggleConversationMute(activeThread.id, !isMuted);
                }}
                aria-label={
                  notifPrefs.mutedConversations[activeThread.id]
                    ? `Unmute ${activeThread.handle}`
                    : `Mute ${activeThread.handle}`
                }
                title={
                  notifPrefs.mutedConversations[activeThread.id]
                    ? 'Unmute conversation notifications'
                    : 'Mute conversation notifications'
                }
                data-testid="chat-mute-conversation-btn"
                className={`w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer transition ${
                  notifPrefs.mutedConversations[activeThread.id]
                    ? 'text-amber-300'
                    : 'text-zinc-400 hover:text-vybeCyan'
                }`}
              >
                {notifPrefs.mutedConversations[activeThread.id] ? (
                  <BellOff className="w-4 h-4" />
                ) : (
                  <Bell className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onReportThread(activeThread.handle)}
                aria-label={`Report ${activeThread.handle}`}
                title="Report user"
                className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-vybeCyan cursor-pointer"
              >
                <Flag className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  onBlockThread(activeThread.id);
                  setSelectedThreadId(null);
                }}
                aria-label={`Block ${activeThread.handle}`}
                title="Block user"
                className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-red-400 cursor-pointer"
              >
                <ShieldBan className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* In-Conversation Message Search Bar */}
          {threadSearchOpen && (
            <div className="shrink-0 px-3 py-2 bg-[#17132A]/95 border-b border-vybePurple/30 flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-vybeCyan absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={threadSearchInputRef}
                  type="text"
                  value={threadSearchQuery}
                  onChange={(e) => setThreadSearchQuery(e.target.value)}
                  placeholder="Search messages in this chat..."
                  aria-label="Search messages in this conversation"
                  className="w-full bg-[#1F1A36] border border-vybePurple/35 focus:border-vybeCyan rounded-full pl-8 pr-8 py-1.5 text-xs text-white placeholder-zinc-400 focus:outline-none transition"
                />
                {threadSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setThreadSearchQuery('');
                      threadSearchInputRef.current?.focus();
                    }}
                    aria-label="Clear message search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {threadSearchQuery.trim() && (
                <span className="text-[11px] font-mono tabular-nums text-vybeCyan shrink-0">
                  {activeThread.messages.filter((m) => {
                    const qLower = threadSearchQuery.trim().toLowerCase();
                    return (
                      m.text.toLowerCase().includes(qLower) ||
                      (m.fileName || '').toLowerCase().includes(qLower) ||
                      m.sender.toLowerCase().includes(qLower)
                    );
                  }).length}{' '}
                  found
                </span>
              )}
            </div>
          )}

          {/* Messages Stream */}
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-3 bg-[radial-gradient(circle_at_15%_20%,rgba(160,32,240,0.12),transparent_42%),radial-gradient(circle_at_85%_75%,rgba(255,42,133,0.10),transparent_42%),radial-gradient(circle_at_50%_50%,rgba(0,240,255,0.05),transparent_55%)]">
            {activeThread.messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10">
                <div className="w-14 h-14 rounded-2xl vybe-gradient-bg flex items-center justify-center text-2xl mb-3 shadow-[0_8px_24px_rgba(160,32,240,0.38)]">
                  👋
                </div>
                <div className="text-sm font-extrabold text-white">
                  Say hi to <span className="text-vybeCyan">{activeThread.name}</span>
                </div>
                <p className="text-xs text-zinc-300 mt-1 max-w-[240px]">
                  Send text, photos, videos, documents, or hold the pink arrow for voice notes.
                </p>
              </div>
            ) : threadSearchQuery.trim() &&
              activeThread.messages.filter((m) => {
                const qLower = threadSearchQuery.trim().toLowerCase();
                return (
                  m.text.toLowerCase().includes(qLower) ||
                  (m.fileName || '').toLowerCase().includes(qLower) ||
                  m.sender.toLowerCase().includes(qLower)
                );
              }).length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-1.5">
                <Search className="w-6 h-6 text-zinc-500" />
                <div className="text-xs font-bold text-zinc-200">
                  No messages match &ldquo;{threadSearchQuery.trim()}&rdquo;
                </div>
                <button
                  type="button"
                  onClick={() => setThreadSearchQuery('')}
                  className="text-[11px] font-semibold text-vybeCyan hover:underline cursor-pointer"
                >
                  Clear search
                </button>
              </div>
            ) : (
              activeThread.messages
                .filter((m) => {
                  const qLower = threadSearchQuery.trim().toLowerCase();
                  if (!qLower) return true;
                  return (
                    m.text.toLowerCase().includes(qLower) ||
                    (m.fileName || '').toLowerCase().includes(qLower) ||
                    m.sender.toLowerCase().includes(qLower)
                  );
                })
                .map((msg) => {
                const msgSenderUid =
                  !msg.isMe
                    ? msg.senderUid || (!activeThread.isGroup ? activeThread.peerUid : undefined)
                    : undefined;
                const msgSenderHandle =
                  !msg.isMe
                    ? msg.sender || (!activeThread.isGroup ? activeThread.handle : undefined)
                    : undefined;
                const msgSenderName = !activeThread.isGroup ? activeThread.name : msg.sender;
                const msgSenderAvatarFallback = !activeThread.isGroup
                  ? activeThread.avatarUrl
                  : undefined;

                if (msg.isMe) {
                  return (
                    <div key={msg.id} className="flex flex-col items-end">
                      <div className="px-3.5 py-2.5 rounded-2xl rounded-br-sm max-w-[82%] text-xs leading-relaxed vybe-gradient-bg border border-white/15 text-white font-semibold shadow-[0_6px_22px_rgba(160,32,240,0.34)]">
                        {isQuarantinedE2eeMessage(msg) &&
                        msg.messageType !== 'voice' &&
                        msg.messageType !== 'image' &&
                        msg.messageType !== 'video' &&
                        msg.messageType !== 'file' ? (
                          <div className="space-y-2">
                            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold opacity-90">
                              <Lock className="w-3.5 h-3.5 shrink-0" />
                              <span>{getE2eeErrorLabel(msg.e2eeErrorReason)}</span>
                            </div>
                            {onRetryDecryptThread && (
                              <button
                                type="button"
                                onClick={() => void onRetryDecryptThread(activeThread.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[10px] font-bold text-white cursor-pointer transition"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Sync keys &amp; retry</span>
                              </button>
                            )}
                          </div>
                        ) : msg.messageType === 'voice' ||
                        msg.messageType === 'image' ||
                        msg.messageType === 'video' ||
                        msg.messageType === 'file' ? (
                          <ResolvedMediaContent
                            msg={msg}
                            uid={uid}
                            peerPublicKeyJwk={peerKeyBundle?.publicKeyJwk}
                            getAuthToken={getAuthToken}
                            onOpenImage={setLightboxImage}
                          />
                        ) : (
                          <span>{msg.text}</span>
                        )}
                      </div>
                      <span className="text-[10px] text-zinc-500 mt-1 px-1 inline-flex items-center gap-1.5 flex-wrap">
                        {msg.e2eeEncrypted && !isQuarantinedE2eeMessage(msg) && (
                          <Lock className="w-2.5 h-2.5 text-emerald-400" />
                        )}
                        <span>{msg.time}</span>
                        {msg.uploadStatus === 'uploading' ? (
                          <Loader2 className="w-3 h-3 animate-spin text-zinc-400" aria-label="Sending" />
                        ) : msg.uploadStatus === 'failed' ? (
                          <span className="inline-flex items-center gap-1.5 text-rose-400 font-semibold">
                            <span title={msg.errorMessage || 'Message failed to send'}>Failed</span>
                            {msg.clientRequestId && onRetryFailedMessage && (
                              <button
                                type="button"
                                onClick={() => void onRetryFailedMessage(activeThread.id, msg.clientRequestId!)}
                                className="underline text-vybeCyan hover:text-white cursor-pointer"
                              >
                                Retry
                              </button>
                            )}
                            {msg.clientRequestId && onDiscardFailedMessage && (
                              <button
                                type="button"
                                onClick={() => onDiscardFailedMessage(activeThread.id, msg.clientRequestId!)}
                                className="underline text-zinc-400 hover:text-rose-300 cursor-pointer"
                              >
                                Discard
                              </button>
                            )}
                          </span>
                        ) : msg.deliveryStatus === 'read' || msg.readStatus ? (
                          <span className="inline-flex items-center gap-0.5 text-vybeCyan font-semibold" title="Read">
                            <CheckCheck className="w-3 h-3" />
                            <span>Read</span>
                          </span>
                        ) : msg.deliveryStatus === 'delivered' ? (
                          <span className="inline-flex items-center gap-0.5 text-zinc-300" title="Delivered">
                            <CheckCheck className="w-3 h-3" />
                            <span>Delivered</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-zinc-500" title="Sent">
                            <Check className="w-3 h-3" />
                            <span>Sent</span>
                          </span>
                        )}
                      </span>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-end gap-2 justify-start">
                    {onOpenCreatorProfile && msgSenderHandle ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCreatorProfile({
                            uid: msgSenderUid,
                            handle: msgSenderHandle,
                            name: msgSenderName,
                            avatarUrl: msgSenderAvatarFallback,
                          })
                        }
                        aria-label={`View ${msgSenderName || msgSenderHandle}'s profile`}
                        className="mb-5 shrink-0 rounded-full cursor-pointer hover:opacity-90 transition focus:outline-none focus:ring-2 focus:ring-vybeCyan/60"
                      >
                        <UserAvatar
                          uid={msgSenderUid}
                          handle={msgSenderHandle}
                          name={msgSenderName}
                          src={msgSenderAvatarFallback}
                          sizeClass="w-7 h-7"
                        />
                      </button>
                    ) : (
                      <UserAvatar
                        uid={msgSenderUid}
                        handle={msgSenderHandle}
                        name={msgSenderName}
                        src={msgSenderAvatarFallback}
                        sizeClass="w-7 h-7"
                        className="mb-5 shrink-0"
                      />
                    )}
                    <div className="flex flex-col items-start max-w-[78%] min-w-0">
                      <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-sm text-xs leading-relaxed bg-[#1F1A36] border border-vybePurple/30 text-zinc-100 max-w-full shadow-[0_4px_14px_rgba(0,0,0,0.32)]">
                        {activeThread.isGroup && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-bold text-vybeCyan mb-1">
                            {onOpenCreatorProfile && msgSenderHandle ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenCreatorProfile({
                                    uid: msgSenderUid,
                                    handle: msgSenderHandle,
                                    name: msgSenderName,
                                    avatarUrl: msgSenderAvatarFallback,
                                  })
                                }
                                className="hover:underline cursor-pointer"
                              >
                                {msg.sender}
                              </button>
                            ) : (
                              <span>{msg.sender}</span>
                            )}
                            {isOfficialVybeAccount({ uid: msg.senderUid, handle: msg.sender }) && (
                              <VerifiedBadge size="xs" isOfficial />
                            )}
                          </div>
                        )}

                        {isQuarantinedE2eeMessage(msg) &&
                        msg.messageType !== 'voice' &&
                        msg.messageType !== 'image' &&
                        msg.messageType !== 'video' &&
                        msg.messageType !== 'file' ? (
                          <div className="space-y-2">
                            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold opacity-90">
                              <Lock className="w-3.5 h-3.5 shrink-0" />
                              <span>{getE2eeErrorLabel(msg.e2eeErrorReason)}</span>
                            </div>
                            {onRetryDecryptThread && (
                              <button
                                type="button"
                                onClick={() => void onRetryDecryptThread(activeThread.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[10px] font-bold text-white cursor-pointer transition"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Sync keys &amp; retry</span>
                              </button>
                            )}
                          </div>
                        ) : msg.messageType === 'voice' ||
                        msg.messageType === 'image' ||
                        msg.messageType === 'video' ||
                        msg.messageType === 'file' ? (
                          <ResolvedMediaContent
                            msg={msg}
                            uid={uid}
                            peerPublicKeyJwk={peerKeyBundle?.publicKeyJwk}
                            getAuthToken={getAuthToken}
                            onOpenImage={setLightboxImage}
                          />
                        ) : (
                          <span>{msg.text}</span>
                        )}
                      </div>
                      <span className="text-[10px] text-zinc-500 mt-1 px-1 inline-flex items-center gap-1.5 flex-wrap">
                        {msg.e2eeEncrypted && !isQuarantinedE2eeMessage(msg) && (
                          <Lock className="w-2.5 h-2.5 text-emerald-400" />
                        )}
                        <span>{msg.time}</span>
                      </span>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Composer Dock (Staged Previews / Errors / Recording / Preview / Clean 3-Control Input Row) */}
          <div className="relative shrink-0 p-3 border-t border-vybePurple/30 bg-[#17132A]/95 backdrop-blur-md space-y-2 pb-4 lg:pb-3">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-vybeCyan/55 via-vybePurple/70 to-vybePink/55"
            />
            {/* Hidden Native Device / Browser Pickers */}
            <input
              ref={mediaLibraryInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFilesChosen(e.target.files);
                e.currentTarget.value = '';
              }}
            />
            <input
              ref={cameraCaptureInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                handleFilesChosen(e.target.files);
                e.currentTarget.value = '';
              }}
            />
            <input
              ref={videoRecordInputRef}
              type="file"
              accept="video/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                handleFilesChosen(e.target.files);
                e.currentTarget.value = '';
              }}
            />
            <input
              ref={documentPickerInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,application/pdf,text/plain,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/zip"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFilesChosen(e.target.files);
                e.currentTarget.value = '';
              }}
            />

            {composerError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-200"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="truncate">{composerError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setComposerError(null)}
                  aria-label="Dismiss error"
                  className="text-rose-300 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {uploadingState.active && (
              <div className="px-3 py-2 rounded-xl bg-card border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-200">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-vybePink shrink-0" />
                    <span className="truncate">{uploadingState.label}</span>
                  </span>
                  <span className="font-mono tabular-nums text-vybeCyan shrink-0">
                    {uploadingState.progress}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-vybePink transition-all"
                    style={{ width: `${uploadingState.progress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Selected Media & Document Preview Tray */}
            {pendingAttachments.length > 0 && (
              <div className="p-2.5 rounded-2xl bg-card border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-zinc-300">
                    {pendingAttachments.length}{' '}
                    {pendingAttachments.length === 1 ? 'attachment' : 'attachments'} ready
                  </span>
                  <button
                    type="button"
                    onClick={clearPendingAttachments}
                    disabled={uploadingState.active}
                    className="text-[11px] font-semibold text-zinc-400 hover:text-rose-300 cursor-pointer disabled:opacity-50"
                  >
                    Cancel all
                  </button>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {pendingAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="relative shrink-0 rounded-xl bg-surface border border-white/10 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => removePendingAttachment(att.id)}
                        disabled={uploadingState.active}
                        aria-label={`Remove ${att.fileName}`}
                        className="absolute top-1 right-1 z-10 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-rose-500 cursor-pointer transition"
                      >
                        <X className="w-3 h-3" />
                      </button>

                      {att.kind === 'image' ? (
                        <img
                          src={att.previewUrl}
                          alt={att.fileName}
                          className="w-16 h-16 object-cover"
                        />
                      ) : att.kind === 'video' ? (
                        <div className="relative w-16 h-16 bg-black">
                          <video
                            src={att.previewUrl}
                            muted
                            playsInline
                            className="w-full h-full object-cover opacity-85"
                          />
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <Film className="w-4 h-4 text-white drop-shadow" />
                          </div>
                        </div>
                      ) : (
                        <div className="w-36 h-16 px-2.5 py-2 flex items-center gap-2 pr-6">
                          <div className="w-8 h-8 rounded-lg bg-vybePink/15 text-vybePink flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-white truncate">
                              {att.fileName}
                            </div>
                            <div className="text-[10px] text-zinc-400 truncate">
                              {att.fileName.split('.').pop()?.toUpperCase() || 'FILE'} ·{' '}
                              {formatFileSize(att.fileSize)}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Active Voice Recording Live Bar */}
            {isRecordingVoice && (
              <div
                aria-live="polite"
                className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-2xl bg-vybePink/15 border border-vybePink/40"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-vybePink animate-pulse shrink-0" />
                  <span className="text-xs font-bold text-white">Recording voice note</span>
                  <div className="flex items-center gap-0.5 h-4" aria-hidden="true">
                    {[10, 16, 8, 14, 12, 16, 9].map((h, idx) => (
                      <span
                        key={idx}
                        className="w-0.5 rounded-full bg-vybePink animate-pulse"
                        style={{
                          height: `${h}px`,
                          animationDelay: `${idx * 90}ms`,
                        }}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-mono tabular-nums text-vybePink font-bold">
                    {formatDurationClock(recordingSeconds)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => stopVoiceRecording(true)}
                  className="px-2.5 py-1 rounded-full bg-black/40 hover:bg-black/60 text-[11px] font-bold text-zinc-200 cursor-pointer shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Voice Note Audio Preview Bar (Requires Explicit Send or Discard) */}
            {!isRecordingVoice && voiceDraft && (
              <div className="flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-card border border-vybePink/40">
                <audio
                  ref={(node) => {
                    if (node) hardenInAppMediaElement(node);
                    draftAudioRef.current = node;
                  }}
                  src={voiceDraft.url}
                  playsInline
                  controlsList="nodownload noplaybackrate noremoteplayback"
                  preload="metadata"
                  onTimeUpdate={(e) => setDraftPlayTime(e.currentTarget.currentTime || 0)}
                  onEnded={() => {
                    setIsPlayingDraft(false);
                    setDraftPlayTime(0);
                    clearMediaSession();
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => void toggleDraftAudioPlayback()}
                  aria-label={isPlayingDraft ? 'Pause recording preview' : 'Play recording preview'}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0"
                >
                  {isPlayingDraft ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4 ml-0.5" />
                  )}
                </button>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-white truncate">Voice note preview</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {isPlayingDraft
                        ? formatDurationClock(draftPlayTime)
                        : formatDurationClock(voiceDraft.durationSec)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-vybePink transition-all"
                      style={{
                        width: `${
                          voiceDraft.durationSec > 0
                            ? Math.min(100, Math.round((draftPlayTime / voiceDraft.durationSec) * 100))
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={discardVoiceDraft}
                  disabled={uploadingState.active}
                  aria-label="Discard voice note"
                  title="Discard voice note"
                  className="w-9 h-9 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSendVoiceDraft()}
                  disabled={uploadingState.active}
                  aria-label="Send voice note"
                  title="Send voice note"
                  className="w-10 h-10 rounded-full bg-vybePink text-white flex items-center justify-center cursor-pointer hover:brightness-110 transition shrink-0 shadow-[0_4px_16px_rgba(255,46,147,0.35)] disabled:opacity-50"
                >
                  {uploadingState.active ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}

            {/* Final 3-Control Composer: Camera (Left) | Input (Middle) | Pink Send Arrow (Right) */}
            <form onSubmit={(e) => void handleReplySubmit(e)} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAttachmentSheetOpen(true)}
                disabled={uploadingState.active || isRecordingVoice}
                aria-label="Attach photo, video, camera or document"
                title="Attach media or document"
                className="w-10 h-10 rounded-full bg-vybeCyan/12 border border-vybeCyan/35 flex items-center justify-center text-vybeCyan hover:bg-vybeCyan/20 hover:border-vybeCyan/60 cursor-pointer shrink-0 transition disabled:opacity-50"
              >
                <Camera className="w-4.5 h-4.5" />
              </button>

              <input
                ref={messageInputRef}
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onFocus={() => {
                  window.setTimeout(() => {
                    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                  }, 220);
                }}
                disabled={uploadingState.active}
                placeholder={
                  isRecordingVoice
                    ? 'Release pink arrow to stop...'
                    : `Message ${activeThread.name}...`
                }
                className="flex-1 min-w-0 bg-[#1F1A36] border border-vybePurple/35 rounded-full px-4 py-2.5 text-xs text-white placeholder-zinc-400 focus:outline-none focus:border-vybeCyan focus:ring-2 focus:ring-vybeCyan/20 transition"
              />

              <button
                type="submit"
                disabled={uploadingState.active || Boolean(voiceDraft)}
                aria-label="Send message or hold to record voice note"
                title="Tap to send · Hold to record voice note"
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  if (uploadingState.active || voiceDraft) return;
                  sendPressActiveRef.current = true;
                  sendLongPressTriggeredRef.current = false;
                  if (sendHoldTimerRef.current) window.clearTimeout(sendHoldTimerRef.current);
                  sendHoldTimerRef.current = window.setTimeout(() => {
                    sendLongPressTriggeredRef.current = true;
                    void startVoiceRecording();
                  }, 380);
                }}
                onPointerUp={() => {
                  sendPressActiveRef.current = false;
                  if (sendHoldTimerRef.current) {
                    window.clearTimeout(sendHoldTimerRef.current);
                    sendHoldTimerRef.current = null;
                  }
                  if (sendLongPressTriggeredRef.current || isRecordingVoiceRef.current) {
                    suppressNextSendClickRef.current = true;
                    if (isRecordingVoiceRef.current) {
                      stopVoiceRecording(false);
                    }
                  }
                }}
                onPointerCancel={() => {
                  sendPressActiveRef.current = false;
                  if (sendHoldTimerRef.current) {
                    window.clearTimeout(sendHoldTimerRef.current);
                    sendHoldTimerRef.current = null;
                  }
                  if (isRecordingVoiceRef.current) {
                    suppressNextSendClickRef.current = true;
                    stopVoiceRecording(false);
                  }
                }}
                className={`w-10 h-10 rounded-full vybe-gradient-bg border border-white/15 text-white font-extrabold flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 transition shrink-0 select-none touch-none shadow-[0_4px_18px_rgba(255,42,133,0.42)] disabled:opacity-50 ${
                  isRecordingVoice ? 'ring-4 ring-vybePink/40 scale-105' : ''
                }`}
              >
                {uploadingState.active ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Media & Document Attachment Sheet */}
        {attachmentSheetOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Choose attachment source"
            onClick={() => setAttachmentSheetOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-surface border border-white/15 p-5 shadow-2xl animate-slide-up space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display font-extrabold text-sm text-white">
                    Share to {activeThread.name}
                  </h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Select photos, videos, camera capture, or documents up to 25 MB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachmentSheetOpen(false)}
                  aria-label="Close attachment menu"
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-zinc-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => mediaLibraryInputRef.current?.click()}
                  className="p-3.5 rounded-2xl bg-card border border-white/10 hover:border-vybeCyan/50 flex flex-col items-start gap-2 text-left cursor-pointer transition"
                >
                  <span className="w-9 h-9 rounded-xl bg-vybeCyan/15 text-vybeCyan flex items-center justify-center">
                    <ImageIcon className="w-4.5 h-4.5" />
                  </span>
                  <div>
                    <div className="text-xs font-bold text-white">Photos & Videos</div>
                    <div className="text-[10px] text-zinc-400">Pick from gallery</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => cameraCaptureInputRef.current?.click()}
                  className="p-3.5 rounded-2xl bg-card border border-white/10 hover:border-vybePink/50 flex flex-col items-start gap-2 text-left cursor-pointer transition"
                >
                  <span className="w-9 h-9 rounded-xl bg-vybePink/15 text-vybePink flex items-center justify-center">
                    <Camera className="w-4.5 h-4.5" />
                  </span>
                  <div>
                    <div className="text-xs font-bold text-white">Take Photo</div>
                    <div className="text-[10px] text-zinc-400">Capture with camera</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => videoRecordInputRef.current?.click()}
                  className="p-3.5 rounded-2xl bg-card border border-white/10 hover:border-vybePurple/60 flex flex-col items-start gap-2 text-left cursor-pointer transition"
                >
                  <span className="w-9 h-9 rounded-xl bg-vybePurple/20 text-purple-300 flex items-center justify-center">
                    <Video className="w-4.5 h-4.5" />
                  </span>
                  <div>
                    <div className="text-xs font-bold text-white">Record Video</div>
                    <div className="text-[10px] text-zinc-400">Capture clip</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => documentPickerInputRef.current?.click()}
                  className="p-3.5 rounded-2xl bg-card border border-white/10 hover:border-vybeCyan/50 flex flex-col items-start gap-2 text-left cursor-pointer transition"
                >
                  <span className="w-9 h-9 rounded-xl bg-white/10 text-zinc-100 flex items-center justify-center">
                    <FolderOpen className="w-4.5 h-4.5" />
                  </span>
                  <div>
                    <div className="text-xs font-bold text-white">Documents</div>
                    <div className="text-[10px] text-zinc-400">PDF, Office, TXT, ZIP</div>
                  </div>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setAttachmentSheetOpen(false)}
                className="w-full py-2.5 min-h-[40px] rounded-xl bg-white/8 hover:bg-white/15 text-xs font-bold text-zinc-200 cursor-pointer transition"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Image Preview Lightbox */}
        {lightboxImage && (
          <div
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Image preview"
            onClick={() => setLightboxImage(null)}
          >
            <div className="w-full max-w-2xl flex items-center justify-between mb-3">
              <span className="text-xs text-zinc-300 truncate pr-4">
                {lightboxImage.caption || 'Photo'}
              </span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close image preview"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.caption || 'Shared media'}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[82vh] max-w-full rounded-2xl object-contain"
            />
          </div>
        )}

        {callOverlays}
      </section>
    );
  }

  /* 2. UNIFIED NOTIFICATION CENTER SUB-VIEW */
  if (drawerMode !== 'none') {
    const baseItems =
      drawerMode === 'activity'
        ? socialActivity
        : drawerMode === 'system'
        ? systemNotifs
        : drawerMode === 'profile_views'
        ? profileViewNotifs
        : notifications;
    const items =
      notifFilterTab === 'unread'
        ? baseItems.filter((n) => n.unread)
        : notifFilterTab === 'read'
        ? baseItems.filter((n) => !n.unread)
        : notifFilterTab === 'profile_views'
        ? notifications.filter((n) => n.category === 'profile_view')
        : baseItems;
    const hasReadInList = items.some((n) => !n.unread);
    const hasUnreadInList = items.some((n) => n.unread);

    const renderCategoryIcon = (n: InboxNotification) => {
      if (n.category === 'profile_view') return <Eye className="w-3.5 h-3.5 text-vybeCyan" />;
      if (n.category === 'gift') return <Gift className="w-3.5 h-3.5 text-pink-400" />;
      if (n.category === 'creator') return <Coins className="w-3.5 h-3.5 text-amber-400" />;
      if (n.category === 'wallet') return <Wallet className="w-3.5 h-3.5 text-emerald-400" />;
      if (n.category === 'security') return <ShieldCheck className="w-3.5 h-3.5 text-vybeCyan" />;
      if (n.category === 'account') return <Lock className="w-3.5 h-3.5 text-purple-300" />;
      if (n.category === 'dm') return <MessageCircle className="w-3.5 h-3.5 text-blue-400" />;
      if (n.category === 'system') return <Bell className="w-3.5 h-3.5 text-vybeCyan" />;
      return <Zap className="w-3.5 h-3.5 text-fuchsia-400" />;
    };

    const drawerTitle =
      drawerMode === 'activity'
        ? 'Activity & new followers'
        : drawerMode === 'system'
        ? 'System & wallet alerts'
        : drawerMode === 'profile_views'
        ? 'Profile views'
        : 'Notifications';

    return (
      <section className="w-full h-full bg-obsidian overflow-y-auto no-scrollbar pb-24 lg:pb-8">
        <div className="max-w-2xl mx-auto px-4 pt-4">
          <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3 gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setDrawerMode('none');
                  setNotifFilterTab('all');
                }}
                aria-label="Back to Inbox"
                className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="font-display font-extrabold text-lg text-white truncate">
                {drawerTitle}
              </h1>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {hasReadInList && onClearReadNotifications && (
                <button
                  type="button"
                  onClick={onClearReadNotifications}
                  className="text-xs font-semibold text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Clear read</span>
                </button>
              )}
              {hasUnreadInList && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="text-xs font-semibold text-vybeCyan inline-flex items-center gap-1 cursor-pointer hover:brightness-110 transition"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Mark all read</span>
                </button>
              )}
            </div>
          </div>

          {/* Filter Tabs: All | Unread | Read | Profile Views */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-3 mb-2 border-b border-white/5">
            {(
              [
                { id: 'all', label: 'All', count: baseItems.length },
                {
                  id: 'unread',
                  label: 'Unread',
                  count: baseItems.filter((n) => n.unread).length,
                },
                {
                  id: 'read',
                  label: 'Read',
                  count: baseItems.filter((n) => !n.unread).length,
                },
                {
                  id: 'profile_views',
                  label: 'Profile Views',
                  count: profileViewNotifs.length,
                },
              ] as const
            ).map((tab) => {
              const active = notifFilterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setNotifFilterTab(tab.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'vybe-gradient-bg text-white shadow-sm'
                      : 'bg-white/[0.06] text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                        active ? 'bg-black/25 text-white' : 'bg-white/10 text-zinc-300'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {drawerMode === 'system' && (
            <div className="mb-4 rounded-2xl border border-vybeCyan/25 bg-card px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">
                  {systemPermission === 'granted'
                    ? 'Device System Notifications Active'
                    : systemPermission === 'denied'
                    ? 'System Alerts Blocked in Browser Settings'
                    : 'Receive System Notifications on Your Device'}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  {systemPermission === 'granted'
                    ? 'Live alerts, messages, and platform security updates push to your system.'
                    : 'Allow notifications to receive real-time alerts straight from the system.'}
                </div>
              </div>
              {onSyncSystemNotifications && (
                <button
                  type="button"
                  onClick={onSyncSystemNotifications}
                  className="px-3 py-1.5 min-h-[34px] rounded-xl vybe-gradient-bg text-white text-[11px] font-extrabold shrink-0 cursor-pointer hover:brightness-110 transition"
                >
                  {systemPermission === 'granted' ? 'Sync System' : 'Enable Alerts'}
                </button>
              )}
            </div>
          )}

          {items.length === 0 ? (
            <div className="py-16 text-center">
              <div className="w-12 h-12 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-3 text-zinc-500">
                {notifFilterTab === 'profile_views' || drawerMode === 'profile_views' ? (
                  <Footprints className="w-5 h-5" />
                ) : (
                  <Bell className="w-5 h-5" />
                )}
              </div>
              <p className="text-sm font-bold text-white">No notifications here</p>
              <p className="text-xs text-zinc-500 mt-1">
                {notifFilterTab === 'unread'
                  ? 'You are all caught up.'
                  : notifFilterTab === 'profile_views' || drawerMode === 'profile_views'
                  ? 'When signed-in users view your profile, they will appear here.'
                  : 'New alerts for your activity, messages, wallet, and account will appear here.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/8">
              {items.map((n) => {
                const isNavigable = Boolean(
                  onOpenNotificationTarget ||
                    n.threadId ||
                    n.deepLink ||
                    n.senderHandle ||
                    n.senderUid
                );
                return (
                  <div
                    key={n.serverId || n.id}
                    onClick={() => {
                      if (n.unread && onMarkNotificationRead) {
                        onMarkNotificationRead(n);
                      }
                      if (onOpenNotificationTarget) {
                        onOpenNotificationTarget(n);
                      } else if (n.threadId) {
                        handleOpenThread(n.threadId);
                      } else if (n.senderHandle && onOpenCreatorProfile) {
                        onOpenCreatorProfile({
                          uid: n.senderUid,
                          handle: n.senderHandle,
                          name: n.senderName,
                          avatarUrl: n.senderAvatarUrl,
                        });
                      }
                    }}
                    className={`py-3 px-2 flex items-start justify-between gap-3 rounded-xl transition ${
                      n.unread ? 'bg-vybeCyan/[0.04]' : ''
                    } ${isNavigable ? 'cursor-pointer hover:bg-white/[0.05]' : ''}`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="relative shrink-0 mt-0.5">
                        {n.senderName || n.senderHandle || n.senderAvatarUrl ? (
                          <UserAvatar
                            name={n.senderName || n.senderHandle || 'Vybe'}
                            src={n.senderAvatarUrl}
                            sizeClass="w-10 h-10"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-card border border-white/10 flex items-center justify-center">
                            {renderCategoryIcon(n)}
                          </div>
                        )}
                        <span className="w-5 h-5 rounded-full bg-obsidian border border-white/15 flex items-center justify-center absolute -bottom-0.5 -right-0.5">
                          {renderCategoryIcon(n)}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        {n.title && (
                          <div className="text-xs font-extrabold text-white truncate">
                            {n.title}
                          </div>
                        )}
                        <p
                          className={`text-xs leading-relaxed ${
                            n.unread ? 'text-zinc-100 font-semibold' : 'text-zinc-400'
                          }`}
                        >
                          {n.text}
                        </p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          {n.senderHandle && (
                            <span className="text-[10px] font-semibold text-vybeCyan/90">
                              {n.senderHandle.startsWith('@') ? n.senderHandle : `@${n.senderHandle}`}
                            </span>
                          )}
                          <span className="text-[10px] text-zinc-500 font-mono">
                            {n.time}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1.5 shrink-0 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {n.unread && (
                        <>
                          <span className="w-2 h-2 rounded-full bg-vybeCyan mr-0.5" />
                          {onMarkNotificationRead && (
                            <button
                              type="button"
                              aria-label="Mark as read"
                              title="Mark as read"
                              onClick={() => onMarkNotificationRead(n)}
                              className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-vybeCyan cursor-pointer transition"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                      {onDeleteNotification && (
                        <button
                          type="button"
                          aria-label="Delete notification"
                          title="Delete notification"
                          onClick={() => onDeleteNotification(n)}
                          className="w-7 h-7 rounded-full hover:bg-red-500/15 flex items-center justify-center text-zinc-500 hover:text-red-400 cursor-pointer transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {callOverlays}
      </section>
    );
  }

  /* 3. MAIN INBOX LIST */
  return (
    <section className="w-full h-full overflow-y-auto no-scrollbar bg-[#07070E] pb-24 lg:pb-8">
      <div className="max-w-2xl mx-auto">
        {/* Top Header: Add Friends | Inbox ● Active ▾ | Search */}
        <header className="sticky top-0 z-20 bg-[#07070E]/95 backdrop-blur-md px-4 pt-3.5 pb-3 flex items-center justify-between border-b border-white/[0.06]">
          <button
            type="button"
            onClick={onOpenMatch}
            aria-label="Find friends and creators"
            className="w-10 h-10 -ml-1.5 rounded-full hover:bg-white/10 flex items-center justify-center text-white transition cursor-pointer shrink-0"
          >
            <UserPlus className="w-6 h-6 stroke-[1.8]" />
          </button>

          <button
            type="button"
            onClick={() => onTogglePresenceVisibility?.()}
            className="flex items-center gap-2.5 cursor-pointer group"
            title={
              selfInvisible
                ? 'Your active status is hidden (Offline). Tap to appear online.'
                : selfOnline
                ? 'Active now (visible to contacts). Tap to go invisible.'
                : 'Connecting...'
            }
          >
            <span className="font-display font-extrabold text-[20px] tracking-tight text-white">
              Inbox
            </span>
            {showPremiumBadge && (
              <VybePremiumBadge active={isPremiumActive} showBadge size="xs" />
            )}
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1C1C2B] border border-white/10">
              <span
                data-self-presence={selfOnline && !selfInvisible ? 'online' : 'offline'}
                className={`w-2.5 h-2.5 rounded-full ${
                  selfOnline && !selfInvisible
                    ? 'bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.75)]'
                    : 'bg-zinc-500'
                }`}
              />
              <span className="text-xs font-semibold text-zinc-200">
                {selfOnline && !selfInvisible ? 'Active' : 'Offline'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-300" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setInboxSearchOpen((open) => {
                const next = !open;
                if (!next) setInboxSearchQuery('');
                else window.setTimeout(() => inboxSearchInputRef.current?.focus(), 40);
                return next;
              });
            }}
            aria-label={inboxSearchOpen ? 'Close inbox search' : 'Search conversations'}
            className={`w-10 h-10 -mr-1.5 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
              inboxSearchOpen
                ? 'bg-white/15 text-vybeCyan'
                : 'hover:bg-white/10 text-white'
            }`}
          >
            {inboxSearchOpen ? (
              <X className="w-5 h-5" />
            ) : (
              <Search className="w-6 h-6 stroke-[1.8]" />
            )}
          </button>
        </header>

        {/* Inline Conversation Search Bar */}
        {inboxSearchOpen && (
          <div className="px-4 pt-3 pb-1">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inboxSearchInputRef}
                type="search"
                value={inboxSearchQuery}
                onChange={(e) => setInboxSearchQuery(e.target.value)}
                placeholder="Search chats..."
                aria-label="Search conversations"
                className="w-full h-10 pl-10 pr-9 rounded-full bg-[#161622] border border-white/10 focus:border-vybeCyan/50 outline-none text-sm text-white placeholder:text-zinc-500"
              />
              {inboxSearchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setInboxSearchQuery('');
                    inboxSearchInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Conversations List */}
        <div className="px-3 mt-2 space-y-0.5">
          {visibleThreads.length === 0 ? (
            <div className="py-16 px-4 flex flex-col items-center justify-center text-center">
              <div className="w-14 h-14 rounded-2xl vybe-gradient-bg flex items-center justify-center text-white mb-3 shadow-[0_8px_24px_rgba(160,32,240,0.35)]">
                <MessageCircle className="w-6 h-6" />
              </div>
              <div className="text-sm font-bold text-white">
                {normalizedInboxQuery
                  ? 'No matching chats'
                  : threadFilter !== 'all'
                  ? 'No matching conversations'
                  : 'No messages yet'}
              </div>
              <p className="text-xs text-zinc-400 mt-1 max-w-[260px]">
                {normalizedInboxQuery
                  ? `No conversations match "${inboxSearchQuery.trim()}".`
                  : threadFilter !== 'all'
                  ? 'Switch back to All chats to see your conversations.'
                  : 'Start a conversation or discover creators to connect with on Vybe Connect.'}
              </p>
              {normalizedInboxQuery ? (
                <button
                  type="button"
                  onClick={() => setInboxSearchQuery('')}
                  className="mt-4 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer transition"
                >
                  Clear search
                </button>
              ) : (
                threadFilter === 'all' && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={onOpenMatch}
                      className="px-4 py-2 rounded-xl vybe-gradient-bg text-white text-xs font-bold shadow cursor-pointer hover:opacity-95 transition"
                    >
                      Start a chat
                    </button>
                    {onNavigateSection && (
                      <button
                        type="button"
                        onClick={() => onNavigateSection('discover')}
                        className="px-4 py-2 rounded-xl bg-card border border-white/12 text-zinc-100 text-xs font-bold cursor-pointer hover:bg-white/10 transition"
                      >
                        Discover users
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
          ) : (
            visibleThreads.map((thread) => {
              const peerPresence = resolveThreadPresence(thread);
              const rowUnread = computeThreadUnreadCount(thread);
              return (
              <div
                key={thread.id}
                onClick={() => {
                  if (longPressTriggeredRef.current) {
                    longPressTriggeredRef.current = false;
                    return;
                  }
                  handleOpenThread(thread.id);
                }}
                onTouchStart={() => startThreadLongPress(thread)}
                onTouchEnd={cancelThreadLongPress}
                onTouchMove={cancelThreadLongPress}
                onTouchCancel={cancelThreadLongPress}
                onMouseDown={() => startThreadLongPress(thread)}
                onMouseUp={cancelThreadLongPress}
                onMouseLeave={cancelThreadLongPress}
                onContextMenu={(e) => {
                  e.preventDefault();
                  cancelThreadLongPress();
                  setDeleteTargetThread(thread);
                }}
                role="button"
                tabIndex={0}
                title="Tap to open · Hold to delete"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenThread(thread.id);
                  }
                }}
                className={`w-full py-3 px-2 rounded-2xl flex items-center justify-between gap-3 transition cursor-pointer select-none ${
                  rowUnread > 0
                    ? 'bg-white/[0.04] hover:bg-white/[0.08]'
                    : 'hover:bg-white/[0.04] active:bg-white/[0.08]'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {/* Avatar + Blue/Grey Online Presence Dot */}
                  {!thread.isGroup && onOpenCreatorProfile ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        cancelThreadLongPress();
                        onOpenCreatorProfile({
                          uid: thread.peerUid,
                          handle: thread.handle,
                          name: thread.name,
                          avatarUrl: thread.avatarUrl,
                        });
                      }}
                      onTouchStart={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      aria-label={`View ${thread.name}'s profile`}
                      title={`View ${thread.handle}'s profile`}
                      className={`relative w-12 h-12 rounded-full shrink-0 cursor-pointer hover:opacity-95 transition focus:outline-none focus:ring-2 focus:ring-vybeCyan/60 ${
                        rowUnread > 0 ? 'p-[2px] vybe-gradient-bg shadow-[0_0_12px_rgba(255,42,133,0.32)]' : ''
                      }`}
                    >
                      <UserAvatar
                        uid={thread.peerUid}
                        handle={thread.handle}
                        name={thread.name}
                        src={thread.avatarUrl}
                        sizeClass={rowUnread > 0 ? 'w-full h-full' : 'w-12 h-12'}
                      />
                      <span
                        aria-label={peerPresence.online ? 'Online' : 'Offline'}
                        data-presence={peerPresence.online ? 'online' : 'offline'}
                        title={
                          peerPresence.online
                            ? 'Online now'
                            : peerPresence.lastSeenAt
                            ? `Offline · Last seen ${formatRelativeLastSeen(peerPresence.lastSeenAt)}`
                            : 'Offline'
                        }
                        className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-[2.5px] border-obsidian ${
                          peerPresence.online
                            ? 'bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.75)]'
                            : 'bg-zinc-500'
                        }`}
                      />
                    </button>
                  ) : (
                    <div className="relative w-12 h-12 rounded-full shrink-0">
                      {thread.isGroup && !thread.avatarUrl ? (
                        <div className="w-full h-full rounded-full bg-card border border-white/10 flex items-center justify-center text-xs font-bold text-white">
                          <Users className="w-5 h-5 text-vybeCyan" />
                        </div>
                      ) : (
                        <UserAvatar
                          uid={thread.peerUid}
                          handle={thread.handle}
                          name={thread.name}
                          src={thread.avatarUrl}
                          sizeClass="w-12 h-12"
                        />
                      )}
                      {!thread.isGroup && (
                        <span
                          aria-label={peerPresence.online ? 'Online' : 'Offline'}
                          data-presence={peerPresence.online ? 'online' : 'offline'}
                          title={
                            peerPresence.online
                              ? 'Online now'
                              : peerPresence.lastSeenAt
                              ? `Offline · Last seen ${formatRelativeLastSeen(peerPresence.lastSeenAt)}`
                              : 'Offline'
                          }
                          className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-[2.5px] border-obsidian ${
                            peerPresence.online
                              ? 'bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.75)]'
                              : 'bg-zinc-500'
                          }`}
                        />
                      )}
                    </div>
                  )}

                  {/* Contact Name & Preview */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {!thread.isGroup && onOpenCreatorProfile ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            cancelThreadLongPress();
                            onOpenCreatorProfile({
                              uid: thread.peerUid,
                              handle: thread.handle,
                              name: thread.name,
                              avatarUrl: thread.avatarUrl,
                            });
                          }}
                          onTouchStart={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          title={`View ${thread.handle}'s profile`}
                          className={`text-[15px] truncate hover:text-vybeCyan transition cursor-pointer text-left ${
                            rowUnread > 0
                              ? 'font-bold text-white'
                              : 'font-semibold text-zinc-100'
                          }`}
                        >
                          {thread.name}
                        </button>
                      ) : (
                        <span
                          className={`text-[15px] truncate ${
                            rowUnread > 0
                              ? 'font-bold text-white'
                              : 'font-semibold text-zinc-100'
                          }`}
                        >
                          {thread.name}
                        </span>
                      )}
                      {!thread.isGroup &&
                        isOfficialVybeAccount({
                          uid: thread.peerUid,
                          handle: thread.handle,
                        }) && <VerifiedBadge size="sm" isOfficial />}
                      {thread.isGroup && (
                        <span className="text-[10px] text-vybeCyan font-semibold">
                          Group
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs truncate mt-0.5 ${
                        rowUnread > 0 ? 'text-white font-semibold' : 'text-zinc-400'
                      }`}
                    >
                      {thread.preview}
                      {thread.time && !thread.needsWave ? ` · ${thread.time}` : ''}
                    </p>
                  </div>
                </div>

                {/* Right Unread Count + Quick Action */}
                <div className="flex items-center gap-2 shrink-0">
                  {rowUnread > 0 && (
                    <span
                      aria-label={`${rowUnread} unread messages`}
                      data-unread-count={rowUnread}
                      className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-vybePink text-white text-[10px] font-extrabold leading-none flex items-center justify-center shadow-[0_0_10px_rgba(255,46,147,0.45)] tabular-nums"
                    >
                      {rowUnread > 99 ? '99+' : rowUnread}
                    </span>
                  )}
                  {thread.needsWave && (
                    <button
                      type="button"
                      onClick={(e) => handleWaveHi(e, thread)}
                      aria-label={`Say hi to ${thread.name}`}
                      title="Say hi"
                      className="w-10 h-10 rounded-full bg-card border border-white/10 hover:border-vybeCyan/50 hover:bg-surface flex items-center justify-center text-lg transition cursor-pointer"
                    >
                      👋
                    </button>
                  )}
                </div>
              </div>
              );
            })
          )}
        </div>
      </div>

      {/* Long-Press Delete Chat Confirmation Modal */}
      {deleteTargetThread && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Delete chat confirmation"
          onClick={() => setDeleteTargetThread(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-surface border border-white/15 p-5 shadow-2xl animate-slide-up space-y-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display font-extrabold text-sm text-white truncate">
                  Delete chat with {deleteTargetThread.name}?
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  This removes the conversation from your Inbox.
                </p>
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTargetThread(null)}
                className="flex-1 py-2.5 min-h-[42px] rounded-xl bg-white/8 hover:bg-white/15 text-xs font-bold text-zinc-200 cursor-pointer transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deleteTargetThread.id;
                  setDeleteTargetThread(null);
                  onDeleteThread(id);
                }}
                className="flex-1 py-2.5 min-h-[42px] rounded-xl bg-rose-500 hover:brightness-110 text-xs font-extrabold text-white cursor-pointer transition"
              >
                Delete Chat
              </button>
            </div>
          </div>
        </div>
      )}
      {callOverlays}
    </section>
  );
}
