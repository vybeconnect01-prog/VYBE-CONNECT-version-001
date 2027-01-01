import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Disc3,
  Eye,
  EyeOff,
  Flag,
  Heart,
  History,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Repeat2,
  Search,
  Settings2,
  Share2,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AppRefreshPill, VYBE_STATUS_TONES } from './AppRefreshShell';
import {
  recoverPostMediaUrl,
  requestPrivateMediaStreamUrl,
  resolveFirebaseStorageDownloadUrl,
} from '../lib/mediaUpload';
import {
  isSlowOrConstrainedNetwork,
  markFirstVideoReady,
  recordVideoBufferEvent,
} from '../lib/perfMonitor';
import { recordDiagnosticEvent } from '../lib/selfHealing';
import {
  comparePostsNewestFirst,
  comparePostsTrendingTop,
} from '../utils/postTimestamp';
import {
  buildScopedMediaId,
  claimAudioFocus,
  clearMediaSession,
  getPersistedVolume,
  getSectionPausedState,
  getSectionPlaybackTimestamp,
  getSectionQualityPreference,
  hardenInAppMediaElement,
  normalizePlaybackScope,
  pauseAndReleaseMediaElement,
  registerMediaElement,
  releaseAudioFocus,
  resetSectionPlayback,
  setActiveFeedVideoId,
  setPersistedVolume,
  setSectionPausedState,
  setSectionPlaybackTimestamp,
  setSectionQualityPreference,
  setSectionScrollTop,
  stopAllPlayback,
  subscribeVolumeChange,
  unlockInAppAudioSync,
  unregisterMediaElement,
} from '../lib/mediaPlaybackManager';
import {
  VideoQualityPreference,
  VideoRendition,
  getQualityLabel,
  getQualityShortLabel,
  readBrowserNetworkHint,
  resolveAvailableQualityOptions,
  resolveRenditionForPreference,
} from '../utils/videoQuality';
import { classifyVideoUrl } from '../utils/videoUrl';
import { VIBE_THEMES } from '../data/seedData';
import {
  AppSection,
  FeedMode,
  GiftTier,
  LiveChatMessage,
  StoredPlatformSound,
  UserSubscriptionState,
  VybePost,
} from '../types/vybe';
import { LiveStreamView } from './LiveStreamView';
import { MotionCanvas } from './MotionCanvas';
import { VybePremiumBadge } from './VybePremiumBadge';
import { VerifiedBadge } from './VerifiedBadge';
import { UserAvatar } from './UserAvatar';
import { VybeLogo } from './VybeLogo';
import { subscribeLivePeerAvatar } from '../lib/avatarRegistry';
import { isOfficialVybeAccount } from '../utils/verification';

interface HeartBurst {
  id: string;
  x: number;
  y: number;
}

export interface FeedAudioTarget {
  soundName?: string;
  soundId?: string;
  soundUrl?: string;
  sourceLabel: 'Original Sound' | 'Vybe Studio';
  sourceName: string;
  coverUrl?: string;
  postId?: string;
  authorHandle?: string;
  authorAvatarUrl?: string;
  isStudioAudio: boolean;
}

const EMPTY_BURSTS: HeartBurst[] = [];

interface FeedViewProps {
  posts: VybePost[];
  feedMode: FeedMode;
  playbackScope?: string;
  activePostId: string;
  soundEnabled: boolean;
  unreadCount?: number;
  pendingFriendRequestsCount?: number;
  followedHandles?: string[];
  liveHostUid?: string;
  liveHostHandle: string;
  liveHostInitials: string;
  liveHostVerified?: boolean;
  liveTitle: string;
  liveCategory: string;
  liveAllowGifts: boolean;
  giftsVisible?: boolean;
  giftCatalog?: GiftTier[];
  liveDiamonds: number;
  liveViewerCount: number;
  liveFollowed: boolean;
  coins: number;
  liveMessages: LiveChatMessage[];
  ws?: WebSocket | null;
  userHandle?: string;
  currentUserAvatarUrl?: string;
  dataSaverEnabled?: boolean;
  onTrackWatchSeconds?: (postId: string, seconds: number) => void;
  onCompleteWatch?: (postId: string) => void;
  onNotInterestedPost?: (post: VybePost) => void;
  onHideCreator?: (post: VybePost) => void;
  onBlockAccount?: (post: VybePost) => void;
  onOpenDiscoveryPreferences?: () => void;
  onOpenWatchHistory?: () => void;
  hasMoreForYou?: boolean;
  loadingMoreForYou?: boolean;
  onLoadMoreForYou?: () => void;
  onSwitchFeedMode: (mode: FeedMode) => void;
  onActivePostChange: (postId: string) => void;
  onActivePostPausedChange?: (paused: boolean) => void;
  externalPaused?: boolean;
  onToggleSound: () => void;
  onToggleLike: (postId: string) => void;
  onDoubleTapLike: (postId: string) => void;
  onToggleSave: (postId: string) => void;
  onToggleFollow: (postId: string) => void;
  onOpenCreatorProfile?: (post: VybePost) => void;
  onOpenComments: (postId: string) => void;
  onOpenGiftTray: (recipientHandle: string, isLive: boolean) => void;
  onSendQuickGift: (recipientHandle: string, giftId: string, isLive: boolean) => void;
  onOpenTopUp: () => void;
  onSharePost: (postId: string) => void;
  onToggleRepost?: (postId: string) => void;
  onReportTarget: (targetType: 'video' | 'stream', targetId: string) => void;
  onHashtagClick: (tag: string) => void;
  onOpenDiscover: () => void;
  onOpenFriends?: () => void;
  onOpenNotifications?: () => void;
  onOpenHub: () => void;
  onToggleLiveFollow: () => void;
  onSendLiveChat: (text: string) => void;
  storedSounds?: StoredPlatformSound[];
  onUploadPhoneMusic?: (file: File) => void;
  onOpenMusicDiscover?: (soundName?: string, target?: FeedAudioTarget) => void;
  onRegisterView?: (postId: string) => void;
  onPromoteVideo?: (postId: string) => void;
  premiumState?: UserSubscriptionState | null;
  getAuthToken?: () => Promise<string | null>;
  onOpenPremium?: () => void;
  onNavigateSection?: (section: AppSection) => void;
  newVybesCount?: number;
  onRefreshNewVybes?: () => void;
  isRefreshing?: boolean;
  feedLoadState?: 'loading' | 'cached' | 'refreshing' | 'loaded' | 'empty' | 'error';
  refreshError?: string | null;
  onRefreshFeed?: () => void | Promise<unknown>;
  onDismissRefreshError?: () => void;
  savedScrollTop?: number;
  onScrollPositionChange?: (scrollTop: number) => void;
  onRecoveredMediaUrl?: (
    postId: string,
    patch: { mediaUrl?: string; posterUrl?: string; storagePath?: string; videoStatus?: 'ready' | 'failed' }
  ) => void;
}

interface ManagedFeedVideoProps {
  postId: string;
  playbackScope: string;
  src: string;
  posterUrl?: string;
  mediaId?: string;
  storagePath?: string;
  videoStatus?: 'processing' | 'ready' | 'failed';
  themeAccent?: string;
  isActive: boolean;
  isNext?: boolean;
  shouldPreloadNext?: boolean;
  isTrendingHeader?: boolean;
  isPaused: boolean;
  soundEnabled: boolean;
  videoVolume?: number;
  hasAttachedAudio?: boolean;
  dataSaverEnabled?: boolean;
  isMarkedUnavailable?: boolean;
  onFirstFrameReady?: (postId: string) => void;
  width?: number;
  height?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  maxQuality?: VideoRendition['quality'];
  renditions?: VideoRendition[];
  qualityPreference?: VideoQualityPreference;
  onQualityPreferenceChange?: (quality: VideoQualityPreference) => void;
  onToggleSound?: () => void;
  onAutoplayMutedChange?: (muted: boolean) => void;
  getAuthToken?: () => Promise<string | null>;
  onTrackWatchSeconds?: (postId: string, seconds: number) => void;
  onCompleteWatch?: (postId: string) => void;
  onMediaError: (postId: string) => void;
  onMarkUnavailable: (postId: string, unavailable: boolean) => void;
  onRecoveredMediaUrl?: (
    postId: string,
    patch: { mediaUrl?: string; posterUrl?: string; storagePath?: string; videoStatus?: 'ready' | 'failed' }
  ) => void;
}

const INITIAL_LOAD_TIMEOUT_MS = 12_000;
const STALL_BUFFER_TIMEOUT_MS = 15_000;

function formatClipTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function escapePostSelectorId(id: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(id);
  }
  return id.replace(/["\\]/g, '\\$&');
}

async function diagnoseVideoLoadError(
  resolvedUrl: string | null,
  rawSrc: string,
  mediaErrorCode?: number,
  storagePath?: string
): Promise<string> {
  const classification = classifyVideoUrl(rawSrc, storagePath);
  if (!classification.playable && classification.reason) {
    return classification.reason;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'No internet connection. Tap Retry when you are back online.';
  }
  const probeTarget = resolvedUrl || rawSrc;
  const isSameOriginMedia =
    probeTarget.startsWith('/uploads/') || probeTarget.startsWith('/api/media/');
  if (isSameOriginMedia && typeof fetch === 'function') {
    try {
      const res = await fetch(probeTarget, { method: 'HEAD', cache: 'no-store' });
      if (res.status === 404) {
        return 'Video file is unavailable or was removed from storage.';
      }
      if (res.status === 401 || res.status === 403) {
        return 'Sign in with an authorized account to watch this private video.';
      }
      if (res.status >= 500) {
        return 'Server error loading this video. Tap Retry in a moment.';
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct && !ct.startsWith('video/')) {
        return 'Video file could not be streamed from storage (invalid response type).';
      }
      if (mediaErrorCode === 4) {
        return 'Video format unsupported on this device.';
      }
    } catch {
      return 'Network error while reaching video storage. Tap Retry.';
    }
  }
  if (mediaErrorCode === 2) {
    return 'Network interrupted while streaming video. Tap Retry.';
  }
  if (mediaErrorCode === 3) {
    return 'Video decoding failed on this device. Tap Retry.';
  }
  if (mediaErrorCode === 4) {
    return 'Video format unsupported on this device.';
  }
  return 'Video could not be loaded. Tap Retry.';
}

const ManagedFeedVideo = React.memo(function ManagedFeedVideo({
  postId,
  playbackScope,
  src,
  posterUrl,
  mediaId,
  storagePath,
  videoStatus,
  themeAccent = '#A020F0',
  isActive,
  isNext = false,
  shouldPreloadNext = false,
  isTrendingHeader = false,
  isPaused,
  soundEnabled,
  videoVolume = 1,
  hasAttachedAudio = false,
  dataSaverEnabled = false,
  isMarkedUnavailable = false,
  onFirstFrameReady,
  width,
  height,
  sourceWidth,
  sourceHeight,
  renditions,
  qualityPreference = 'auto',
  onQualityPreferenceChange,
  onToggleSound,
  onAutoplayMutedChange,
  getAuthToken,
  onTrackWatchSeconds,
  onCompleteWatch,
  onMediaError,
  onMarkUnavailable,
  onRecoveredMediaUrl,
}: ManagedFeedVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const errorSeqRef = useRef(0);
  const recoveryAttemptedRef = useRef(false);
  const autoRetryDoneRef = useRef(false);
  const autoRetryTimerRef = useRef<number | null>(null);
  const watchdogTimerRef = useRef<number | null>(null);
  const renditionPollDoneRef = useRef<string | null>(null);
  const lastStallCountedAtRef = useRef(0);
  const qualitySwitchSnapshotRef = useRef<{
    currentTime: number;
    wasPlaying: boolean;
    muted: boolean;
    volume: number;
  } | null>(null);
  const lastAppliedMediaUrlRef = useRef<string | null>(null);
  const onRecoveredMediaUrlRef = useRef(onRecoveredMediaUrl);
  const onMarkUnavailableRef = useRef(onMarkUnavailable);
  const onMediaErrorRef = useRef(onMediaError);
  const getAuthTokenRef = useRef(getAuthToken);
  onRecoveredMediaUrlRef.current = onRecoveredMediaUrl;
  onMarkUnavailableRef.current = onMarkUnavailable;
  onMediaErrorRef.current = onMediaError;
  getAuthTokenRef.current = getAuthToken;

  const isActiveRef = useRef(isActive);
  const isPausedRef = useRef(isPaused);
  isActiveRef.current = isActive;
  isPausedRef.current = isPaused;

  const [fetchedRenditions, setFetchedRenditions] = useState<VideoRendition[] | null>(null);
  const [fetchedDims, setFetchedDims] = useState<{
    width?: number;
    height?: number;
    sourceWidth?: number;
    sourceHeight?: number;
  } | null>(null);
  const [stallCount, setStallCount] = useState(0);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [progressCurrentSec, setProgressCurrentSec] = useState(0);
  const [progressDurationSec, setProgressDurationSec] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubPreviewSec, setScrubPreviewSec] = useState<number | null>(null);
  const isScrubbingRef = useRef(false);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const effectiveWidth = fetchedDims?.width ?? width;
  const effectiveHeight = fetchedDims?.height ?? height;
  const effectiveSourceWidth = fetchedDims?.sourceWidth ?? sourceWidth ?? effectiveWidth;
  const effectiveSourceHeight = fetchedDims?.sourceHeight ?? sourceHeight ?? effectiveHeight;
  const effectiveRenditions = useMemo(() => {
    const merged: VideoRendition[] = [];
    const seen = new Set<string>();
    for (const list of [fetchedRenditions, renditions]) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (item?.quality && !seen.has(item.quality)) {
          seen.add(item.quality);
          merged.push(item);
        }
      }
    }
    return merged.length > 0 ? merged : undefined;
  }, [fetchedRenditions, renditions]);

  const qualityOptions = useMemo(
    () =>
      resolveAvailableQualityOptions({
        primaryUrl: src,
        renditions: effectiveRenditions,
        width: effectiveWidth,
        height: effectiveHeight,
        sourceWidth: effectiveSourceWidth,
        sourceHeight: effectiveSourceHeight,
      }),
    [src, effectiveRenditions, effectiveWidth, effectiveHeight, effectiveSourceWidth, effectiveSourceHeight]
  );

  const viewportMaxDim = useMemo(() => {
    if (typeof window === 'undefined') return undefined;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    return Math.round(Math.max(window.innerWidth || 0, window.innerHeight || 0) * dpr);
  }, []);

  const selectedRendition = useMemo(
    () =>
      resolveRenditionForPreference({
        options: qualityOptions,
        preference: qualityPreference,
        dataSaverEnabled,
        network: readBrowserNetworkHint(),
        viewportMaxDim,
        stallCount,
      }),
    [qualityOptions, qualityPreference, dataSaverEnabled, viewportMaxDim, stallCount]
  );

  const desiredSourceUrl =
    selectedRendition?.url && !src.startsWith('/api/media/private/')
      ? selectedRendition.url
      : src;

  const initialClassification = classifyVideoUrl(desiredSourceUrl, storagePath);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() => {
    if (videoStatus === 'failed' || isMarkedUnavailable || !initialClassification.playable) return null;
    return desiredSourceUrl &&
      !desiredSourceUrl.startsWith('/api/media/private/') &&
      !desiredSourceUrl.startsWith('blob:')
      ? desiredSourceUrl
      : null;
  });
  const [resolvedPoster, setResolvedPoster] = useState<string | undefined>(() =>
    posterUrl && !posterUrl.startsWith('/api/media/private/') && !posterUrl.startsWith('blob:')
      ? posterUrl
      : undefined
  );
  const [retryNonce, setRetryNonce] = useState(0);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [autoplayMuted, setAutoplayMuted] = useState(false);

  useEffect(() => {
    onAutoplayMutedChange?.(autoplayMuted);
  }, [autoplayMuted, onAutoplayMutedChange]);
  const [videoError, setVideoError] = useState<string | null>(() => {
    if (videoStatus === 'failed' || isMarkedUnavailable) {
      return 'Video file is unavailable or was removed from storage.';
    }
    if (!initialClassification.playable) {
      return initialClassification.reason || 'Video could not be loaded. Tap Retry.';
    }
    return null;
  });
  const scopedMediaId = buildScopedMediaId(playbackScope, postId);
  const initialSeekPendingRef = useRef<number>(
    (() => {
      const saved = getSectionPlaybackTimestamp(playbackScope, postId);
      return saved > 0.25 ? saved : 0;
    })()
  );
  const hasAppliedInitialSeekRef = useRef<boolean>(false);

  const watchRef = useRef<{ lastTime: number; pendingSec: number; totalSec: number; completed: boolean }>({
    lastTime: 0,
    pendingSec: 0,
    totalSec: 0,
    completed: false,
  });

  const applyInitialPlaybackTimestamp = useCallback(
    (el: HTMLVideoElement | null) => {
      if (!el) return;
      if (el.readyState < 1) return;
      const pendingQuality = qualitySwitchSnapshotRef.current;
      if (pendingQuality) {
        qualitySwitchSnapshotRef.current = null;
        hasAppliedInitialSeekRef.current = true;
        initialSeekPendingRef.current = 0;
        try {
          const maxSeek =
            Number.isFinite(el.duration) && el.duration > 0.5
              ? Math.max(0, el.duration - 0.15)
              : pendingQuality.currentTime;
          const target = Math.max(0, Math.min(pendingQuality.currentTime, maxSeek));
          if (target > 0.05) {
            el.currentTime = target;
            watchRef.current.lastTime = target;
          }
          el.muted = pendingQuality.muted;
          el.volume = pendingQuality.muted ? 0 : pendingQuality.volume;
          if (pendingQuality.wasPlaying && isActiveRef.current && !isPausedRef.current) {
            void el.play().catch(() => {});
          }
        } catch {
          // Ignore seek errors on non-seekable streams
        }
        return;
      }
      if (hasAppliedInitialSeekRef.current) return;
      const pending = initialSeekPendingRef.current;
      hasAppliedInitialSeekRef.current = true;
      initialSeekPendingRef.current = 0;
      try {
        if (pending > 0.25) {
          const maxSeek =
            Number.isFinite(el.duration) && el.duration > 0.5
              ? Math.max(0, el.duration - 0.15)
              : pending;
          const target = Math.min(pending, maxSeek);
          el.currentTime = target;
          watchRef.current.lastTime = target;
        } else {
          el.currentTime = 0;
          watchRef.current.lastTime = 0;
        }
      } catch {
        // Ignore seek failures before stream metadata supports seeking
      }
    },
    []
  );

  const clearWatchdog = useCallback(() => {
    if (watchdogTimerRef.current !== null) {
      window.clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  }, []);

  const armWatchdog = useCallback(
    (timeoutMs: number, reasonFallback: string) => {
      clearWatchdog();
      if (typeof window === 'undefined') return;
      watchdogTimerRef.current = window.setTimeout(() => {
        watchdogTimerRef.current = null;
        const el = videoRef.current;
        if (!isActiveRef.current || isPausedRef.current) return;
        if (el && el.readyState >= 2 && !el.paused && el.currentTime > 0) {
          setHasFirstFrame(true);
          setIsBuffering(false);
          return;
        }
        setIsBuffering(false);
        setVideoError(reasonFallback);
        if (el) {
          pauseAndReleaseMediaElement(el);
        }
      }, timeoutMs);
    },
    [clearWatchdog]
  );

  // Set inline playback vendor attributes for older Android WebViews / mobile browsers
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.setAttribute('webkit-playsinline', 'true');
    el.setAttribute('x5-playsinline', 'true');
    el.setAttribute('x5-video-player-type', 'h5');
    el.setAttribute('controlslist', 'nodownload noplaybackrate noremoteplayback');
    el.setAttribute('disableremoteplayback', 'true');
  }, [resolvedSrc]);

  // Reset recovery & initial seek state whenever the source post or playback scope changes
  useEffect(() => {
    recoveryAttemptedRef.current = false;
    autoRetryDoneRef.current = false;
    qualitySwitchSnapshotRef.current = null;
    lastAppliedMediaUrlRef.current = null;
    setStallCount(0);
    setQualityMenuOpen(false);
    setFetchedRenditions(null);
    setFetchedDims(null);
    setProgressCurrentSec(0);
    setProgressDurationSec(0);
    setIsScrubbing(false);
    setScrubPreviewSec(null);
    isScrubbingRef.current = false;
    const saved = getSectionPlaybackTimestamp(playbackScope, postId);
    initialSeekPendingRef.current = saved > 0.25 ? saved : 0;
    hasAppliedInitialSeekRef.current = false;
    clearWatchdog();
    if (autoRetryTimerRef.current !== null) {
      window.clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    }
  }, [postId, playbackScope, src, clearWatchdog]);

  // Close quality popover whenever this slide loses focus
  useEffect(() => {
    if (!isActive && qualityMenuOpen) {
      setQualityMenuOpen(false);
    }
  }, [isActive, qualityMenuOpen]);

  // Fetch freshly generated background renditions once for active videos with a mediaId
  useEffect(() => {
    if (!isActive || !mediaId || src.startsWith('/api/media/private/')) return;
    if ((effectiveRenditions?.length ?? 0) >= 2) return;
    if (renditionPollDoneRef.current === `${postId}:${mediaId}`) return;
    if (typeof fetch !== 'function') return;
    renditionPollDoneRef.current = `${postId}:${mediaId}`;
    let cancelled = false;
    void fetch(`/api/media/renditions/${encodeURIComponent(mediaId)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (Array.isArray(data.renditions) && data.renditions.length > 0) {
          setFetchedRenditions(data.renditions as VideoRendition[]);
        }
        if (data.width || data.height || data.sourceWidth || data.sourceHeight) {
          setFetchedDims({
            width: typeof data.width === 'number' ? data.width : undefined,
            height: typeof data.height === 'number' ? data.height : undefined,
            sourceWidth: typeof data.sourceWidth === 'number' ? data.sourceWidth : undefined,
            sourceHeight: typeof data.sourceHeight === 'number' ? data.sourceHeight : undefined,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isActive, mediaId, postId, src, effectiveRenditions]);

  // Clear pending retry and watchdog timers on unmount
  useEffect(() => {
    return () => {
      clearWatchdog();
      if (autoRetryTimerRef.current !== null) {
        window.clearTimeout(autoRetryTimerRef.current);
        autoRetryTimerRef.current = null;
      }
    };
  }, [clearWatchdog]);

  // Resolve playback URL (validates direct playability and prevents infinite spinners on webpage links)
  // Uses callback refs so unrelated parent re-renders NEVER reset playback or flash spinners.
  useEffect(() => {
    let cancelled = false;

    // Skip mounting/probing permanently unavailable videos while scrolling unless user explicitly hits Retry
    if ((videoStatus === 'failed' || isMarkedUnavailable) && retryNonce === 0) {
      setResolvedSrc(null);
      setIsBuffering(false);
      setVideoError('Video file is unavailable or was removed from storage.');
      return;
    }

    const targetUrl = desiredSourceUrl || src;
    const classification = classifyVideoUrl(targetUrl, storagePath);
    const hasRecoverableStoragePath = Boolean(
      storagePath && (storagePath.startsWith('vybe-uploads/') || storagePath.startsWith('vybe-chat/'))
    );

    if (!classification.playable && !(hasRecoverableStoragePath && (classification.kind === 'missing' || classification.kind === 'expired_blob'))) {
      setResolvedSrc(null);
      setHasFirstFrame(false);
      setIsBuffering(false);
      setVideoError(
        classification.reason || 'This video link cannot be played directly in the feed.'
      );
      if (classification.kind !== 'external_webpage') {
        onMarkUnavailableRef.current(postId, true);
      }
      return;
    }

    // Preserve exact playback position, pause state, and audio controls when switching quality tiers on the same video
    const el = videoRef.current;
    const isQualitySwap = Boolean(
      lastAppliedMediaUrlRef.current &&
        lastAppliedMediaUrlRef.current !== targetUrl &&
        retryNonce === 0 &&
        el &&
        el.readyState >= 1
    );
    if (isQualitySwap && el) {
      qualitySwitchSnapshotRef.current = {
        currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
        wasPlaying: !el.paused && isActiveRef.current && !isPausedRef.current,
        muted: el.muted,
        volume: Number.isFinite(el.volume) ? el.volume : 1,
      };
      setVideoError(null);
      setIsBuffering(true);
    } else {
      setVideoError(null);
      setHasFirstFrame(false);
      setIsBuffering(Boolean(isActiveRef.current && !isPausedRef.current));
    }

    if (!targetUrl || targetUrl.startsWith('blob:')) {
      if (hasRecoverableStoragePath && storagePath) {
        void resolveFirebaseStorageDownloadUrl(storagePath).then((recoveredUrl) => {
          if (cancelled) return;
          if (recoveredUrl) {
            lastAppliedMediaUrlRef.current = recoveredUrl;
            setResolvedSrc(recoveredUrl);
            onMarkUnavailableRef.current(postId, false);
            onRecoveredMediaUrlRef.current?.(postId, {
              mediaUrl: recoveredUrl,
              storagePath,
              videoStatus: 'ready',
            });
          } else {
            setResolvedSrc(null);
            setIsBuffering(false);
            setVideoError(
              classification.reason || 'Video file is unavailable or was removed from storage.'
            );
            onMarkUnavailableRef.current(postId, true);
          }
        });
        return () => {
          cancelled = true;
        };
      }
      setResolvedSrc(null);
      setIsBuffering(false);
      setVideoError(
        classification.reason || 'Video file is unavailable or was removed from storage.'
      );
      onMarkUnavailableRef.current(postId, true);
      return;
    }
    if (targetUrl.startsWith('/api/media/private/')) {
      setResolvedSrc(null);
      void requestPrivateMediaStreamUrl(targetUrl, getAuthTokenRef.current).then((signedUrl) => {
        if (cancelled) return;
        if (!signedUrl) {
          setIsBuffering(false);
          setVideoError('Sign in with an authorized account to watch this private video.');
          return;
        }
        const finalUrl = retryNonce > 0 ? `${signedUrl}&_r=${retryNonce}` : signedUrl;
        lastAppliedMediaUrlRef.current = targetUrl;
        setResolvedSrc(finalUrl);
      });
      return () => {
        cancelled = true;
      };
    }

    lastAppliedMediaUrlRef.current = targetUrl;
    if (retryNonce > 0 && targetUrl.startsWith('/uploads/')) {
      const sep = targetUrl.includes('?') ? '&' : '?';
      setResolvedSrc(`${targetUrl}${sep}_r=${Date.now()}_${retryNonce}`);
    } else {
      setResolvedSrc(targetUrl);
    }

    return () => {
      cancelled = true;
    };
  }, [src, desiredSourceUrl, postId, retryNonce, storagePath, videoStatus, isMarkedUnavailable]);

  // Resolve poster URL when private
  useEffect(() => {
    let cancelled = false;
    if (!posterUrl || posterUrl.startsWith('blob:')) {
      setResolvedPoster(undefined);
      return;
    }
    if (!posterUrl.startsWith('/api/media/private/')) {
      setResolvedPoster(posterUrl);
      return;
    }
    setResolvedPoster(undefined);
    void requestPrivateMediaStreamUrl(posterUrl, getAuthTokenRef.current).then((signedUrl) => {
      if (!cancelled && signedUrl) setResolvedPoster(signedUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [posterUrl, retryNonce]);

  useEffect(() => {
    const syncVideoAudio = (masterVol: number) => {
      const el = videoRef.current;
      if (!el) return;
      const clipVol = Number.isFinite(videoVolume) ? Math.max(0, Math.min(1, videoVolume)) : 1;
      const effectiveVol = Math.max(0, Math.min(1, masterVol * clipVol));
      const shouldMute = !soundEnabled || !isActive || effectiveVol === 0;
      el.volume = shouldMute ? 0 : effectiveVol;
      el.muted = shouldMute;
      if (shouldMute || !el.muted) {
        setAutoplayMuted(false);
      }
    };
    syncVideoAudio(getPersistedVolume());
    return subscribeVolumeChange((nextVol) => syncVideoAudio(nextVol));
  }, [soundEnabled, isActive, videoVolume]);

  // Register this <video> element with the centralized playback controller using a section-scoped ID
  useEffect(() => {
    const el = videoRef.current;
    const focusId = scopedMediaId;
    const stopThisVideo = () => {
      clearWatchdog();
      setIsBuffering(false);
      if (el) {
        if (
          hasAppliedInitialSeekRef.current &&
          el.readyState >= 1 &&
          Number.isFinite(el.currentTime) &&
          el.currentTime > 0
        ) {
          setSectionPlaybackTimestamp(playbackScope, postId, el.currentTime);
        }
        pauseAndReleaseMediaElement(el);
      }
    };
    registerMediaElement(focusId, el, stopThisVideo, 'feed_video');
    return () => {
      clearWatchdog();
      if (
        el &&
        hasAppliedInitialSeekRef.current &&
        el.readyState >= 1 &&
        Number.isFinite(el.currentTime) &&
        el.currentTime > 0
      ) {
        setSectionPlaybackTimestamp(playbackScope, postId, el.currentTime);
      }
      unregisterMediaElement(focusId);
      pauseAndReleaseMediaElement(el, { releaseSource: true });
    };
  }, [postId, playbackScope, scopedMediaId, resolvedSrc, clearWatchdog]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const focusId = scopedMediaId;
    const stopThisVideo = () => {
      clearWatchdog();
      setIsBuffering(false);
      if (
        hasAppliedInitialSeekRef.current &&
        el.readyState >= 1 &&
        Number.isFinite(el.currentTime) &&
        el.currentTime > 0
      ) {
        setSectionPlaybackTimestamp(playbackScope, postId, el.currentTime);
      }
      pauseAndReleaseMediaElement(el);
    };

    if (isActive && !isPaused && resolvedSrc && !videoError) {
      setActiveFeedVideoId(postId, playbackScope);
      claimAudioFocus(
        focusId,
        stopThisVideo,
        hasAttachedAudio ? { preserveIds: ['home-bg-audio'] } : undefined
      );
      const masterVol = getPersistedVolume();
      const clipVol = Number.isFinite(videoVolume) ? Math.max(0, Math.min(1, videoVolume)) : 1;
      const clampedVol = Math.max(0, Math.min(1, masterVol * clipVol));
      const shouldMute = !soundEnabled || clampedVol === 0;
      el.muted = shouldMute;
      el.volume = shouldMute ? 0 : clampedVol;
      if (shouldMute) {
        setAutoplayMuted(false);
      }
      if (el.readyState >= 1) {
        applyInitialPlaybackTimestamp(el);
      }
      if (el.readyState >= 2) {
        setHasFirstFrame(true);
        setIsBuffering(false);
        clearWatchdog();
      } else {
        setIsBuffering(true);
        armWatchdog(
          INITIAL_LOAD_TIMEOUT_MS,
          'This video is taking too long to load. Check your connection and tap Retry.'
        );
      }
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (!el.muted) {
              setAutoplayMuted(false);
            }
          })
          .catch(() => {
            // If unmuted autoplay was blocked before user gesture, retry muted and offer one-tap unmute
            if (!el.muted) {
              el.muted = true;
              setAutoplayMuted(true);
              void el.play().catch(() => {
                clearWatchdog();
                setIsBuffering(false);
              });
            } else {
              clearWatchdog();
              setIsBuffering(false);
            }
          });
      }
    } else {
      clearWatchdog();
      releaseAudioFocus(focusId);
      setIsBuffering(false);
      if (
        hasAppliedInitialSeekRef.current &&
        el.readyState >= 1 &&
        Number.isFinite(el.currentTime) &&
        el.currentTime > 0
      ) {
        setSectionPlaybackTimestamp(playbackScope, postId, el.currentTime);
      }
      pauseAndReleaseMediaElement(el);
    }
    return () => {
      clearWatchdog();
      releaseAudioFocus(focusId);
    };
  }, [postId, playbackScope, scopedMediaId, isActive, isPaused, resolvedSrc, soundEnabled, videoVolume, hasAttachedAudio, videoError, armWatchdog, clearWatchdog, applyInitialPlaybackTimestamp]);

  // Pause playback immediately if browser tab or mobile app moves to the background
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVis = () => {
      const el = videoRef.current;
      if (!el) return;
      if (document.hidden) {
        clearWatchdog();
        pauseAndReleaseMediaElement(el);
      }
    };
    document.addEventListener('visibilitychange', handleVis);
    return () => document.removeEventListener('visibilitychange', handleVis);
  }, [clearWatchdog]);

  return (
    <>
      {/* Underlying gradient or poster frame prevents blank/black flashes before first decoded frame */}
      {!hasFirstFrame && (
        resolvedPoster ? (
          <img
            src={resolvedPoster}
            alt=""
            aria-hidden="true"
            loading={isActive || isNext ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={isActive ? 'high' : 'low'}
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none touch-pan-y"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none select-none"
            style={{
              background: `linear-gradient(160deg, #0D0D16 0%, ${themeAccent}38 52%, #090910 100%)`,
            }}
          />
        )
      )}
      {resolvedSrc && (
        <video
          ref={(node) => {
            if (node) hardenInAppMediaElement(node);
            videoRef.current = node;
          }}
          data-feed-video="true"
          data-playback-scope={playbackScope}
          data-post-id={postId}
          src={resolvedSrc}
          poster={resolvedPoster}
          preload={
            isActive
              ? dataSaverEnabled
                ? 'metadata'
                : 'auto'
              : isNext
              ? dataSaverEnabled || isSlowOrConstrainedNetwork()
                ? 'none'
                : shouldPreloadNext
                ? 'auto'
                : 'metadata'
              : 'none'
          }
          loop
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload noplaybackrate noremoteplayback"
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          muted={!soundEnabled || !isActive || (videoVolume ?? 1) === 0}
          onLoadStart={() => {
            if (isActive && !isPaused) {
              setIsBuffering(true);
              armWatchdog(
                INITIAL_LOAD_TIMEOUT_MS,
                'This video is taking too long to load. Check your connection and tap Retry.'
              );
            }
          }}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            applyInitialPlaybackTimestamp(el);
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setProgressDurationSec(el.duration);
              setProgressCurrentSec(Number.isFinite(el.currentTime) ? el.currentTime : 0);
              clearWatchdog();
            }
            if (el.readyState >= 2) {
              setHasFirstFrame(true);
              setIsBuffering(false);
              setVideoError(null);
              if (isActive) {
                markFirstVideoReady();
                onFirstFrameReady?.(postId);
              }
            }
          }}
          onLoadedData={() => {
            applyInitialPlaybackTimestamp(videoRef.current);
            clearWatchdog();
            setHasFirstFrame(true);
            setIsBuffering(false);
            setVideoError(null);
            if (isActive) {
              markFirstVideoReady();
              onFirstFrameReady?.(postId);
            }
          }}
          onCanPlay={() => {
            applyInitialPlaybackTimestamp(videoRef.current);
            clearWatchdog();
            setIsBuffering(false);
            if (isActive) {
              markFirstVideoReady();
              onFirstFrameReady?.(postId);
            }
          }}
          onWaiting={() => {
            if (isActive && !isPaused) {
              setIsBuffering(true);
              recordVideoBufferEvent();
              if (qualityPreference === 'auto' && qualityOptions.length > 1) {
                const now = Date.now();
                if (now - lastStallCountedAtRef.current > 4500) {
                  lastStallCountedAtRef.current = now;
                  setStallCount((prev) => Math.min(5, prev + 1));
                }
              }
              armWatchdog(
                STALL_BUFFER_TIMEOUT_MS,
                'Playback stalled due to a slow or interrupted stream. Tap Retry.'
              );
            }
          }}
          onStalled={() => {
            if (isActive && !isPaused && !hasFirstFrame) {
              if (qualityPreference === 'auto' && qualityOptions.length > 1) {
                const now = Date.now();
                if (now - lastStallCountedAtRef.current > 4500) {
                  lastStallCountedAtRef.current = now;
                  setStallCount((prev) => Math.min(5, prev + 1));
                }
              }
              armWatchdog(
                STALL_BUFFER_TIMEOUT_MS,
                'Video stream stalled before playback could start. Tap Retry.'
              );
            }
          }}
          onSuspend={() => {
            if (videoRef.current && videoRef.current.readyState >= 2) {
              clearWatchdog();
              setIsBuffering(false);
            }
          }}
          onAbort={() => {
            clearWatchdog();
            setIsBuffering(false);
          }}
          onPlaying={() => {
            clearMediaSession();
            clearWatchdog();
            setHasFirstFrame(true);
            setIsBuffering(false);
            setVideoError(null);
          }}
          onTimeUpdate={(e) => {
            if (isPaused || !isActive) return;
            const cur = e.currentTarget.currentTime;
            const dur = e.currentTarget.duration;
            if (!isScrubbingRef.current && Number.isFinite(cur) && cur >= 0) {
              setProgressCurrentSec(cur);
            }
            if (Number.isFinite(dur) && dur > 0 && Math.abs(dur - progressDurationSec) > 0.25) {
              setProgressDurationSec(dur);
            }
            if (hasAppliedInitialSeekRef.current && cur > 0) {
              setSectionPlaybackTimestamp(playbackScope, postId, cur);
            }
            if (!hasFirstFrame && cur > 0) setHasFirstFrame(true);
            const rec = watchRef.current;
            const delta = cur - rec.lastTime;
            if (delta > 0 && delta < 3) {
              rec.pendingSec += delta;
              rec.totalSec += delta;
            }
            rec.lastTime = cur;
            if (onTrackWatchSeconds && rec.pendingSec >= 5) {
              const flush = Math.floor(rec.pendingSec);
              rec.pendingSec -= flush;
              onTrackWatchSeconds(postId, flush);
            }
            if (
              !rec.completed &&
              onCompleteWatch &&
              ((Number.isFinite(dur) && dur > 0 && cur / dur >= 0.8) || rec.totalSec >= 12)
            ) {
              rec.completed = true;
              onCompleteWatch(postId);
            }
          }}
          onError={(e) => {
            clearWatchdog();
            setIsBuffering(false);
            const code = e.currentTarget.error?.code;
            const seq = ++errorSeqRef.current;
            const currentFailedSrc = resolvedSrc || src;

            // Step 1: Attempt automatic recovery once before showing unavailable UI
            if (!recoveryAttemptedRef.current) {
              recoveryAttemptedRef.current = true;
              const tryRecovery = async (): Promise<boolean> => {
                // 1a) Refresh Firebase Storage download URL via storagePath
                if (storagePath && (storagePath.startsWith('vybe-uploads/') || storagePath.startsWith('vybe-chat/'))) {
                  const freshUrl = await resolveFirebaseStorageDownloadUrl(storagePath);
                  if (errorSeqRef.current !== seq) return true;
                  if (freshUrl && freshUrl !== currentFailedSrc) {
                    setVideoError(null);
                    setIsBuffering(true);
                    setResolvedSrc(freshUrl);
                    onMarkUnavailableRef.current(postId, false);
                    onRecoveredMediaUrlRef.current?.(postId, {
                      mediaUrl: freshUrl,
                      storagePath,
                      videoStatus: 'ready',
                    });
                    return true;
                  }
                }
                // 1b) Ask server to restore from SQLite durability mirror or relink media_assets
                if (src.startsWith('/uploads/') || mediaId || storagePath) {
                  const rec = await recoverPostMediaUrl({
                    postId,
                    mediaUrl: src,
                    mediaId,
                    storagePath,
                  });
                  if (errorSeqRef.current !== seq) return true;
                  if (rec?.recovered && rec.mediaUrl) {
                    const sep = rec.mediaUrl.includes('?') ? '&' : '?';
                    const cacheSafe = rec.mediaUrl.startsWith('/uploads/')
                      ? `${rec.mediaUrl}${sep}_rec=${Date.now()}`
                      : rec.mediaUrl;
                    setVideoError(null);
                    setIsBuffering(true);
                    setResolvedSrc(cacheSafe);
                    if (rec.posterUrl) setResolvedPoster(rec.posterUrl);
                    onMarkUnavailableRef.current(postId, false);
                    onRecoveredMediaUrlRef.current?.(postId, {
                      mediaUrl: rec.mediaUrl,
                      posterUrl: rec.posterUrl,
                      storagePath: rec.storagePath,
                      videoStatus: 'ready',
                    });
                    return true;
                  }
                }
                return false;
              };

              void tryRecovery().then((didRecover) => {
                if (didRecover) {
                  recordDiagnosticEvent({
                    category: 'video_playback',
                    severity: 'info',
                    component: 'FeedVideoPlayer',
                    message: 'Recovered video playback URL automatically',
                    recoveryStatus: 'recovered',
                    recoveryAction: 'media_url_auto_recovery',
                    reportToServer: false,
                  });
                  return;
                }
                if (errorSeqRef.current !== seq) return;
                // Step 2: Diagnose exact failure reason
                void diagnoseVideoLoadError(resolvedSrc, src, code, storagePath).then((friendlyMsg) => {
                  if (errorSeqRef.current !== seq) return;
                  const isPermanent404 =
                    friendlyMsg.includes('unavailable or was removed') ||
                    friendlyMsg.includes('expired temporary link') ||
                    friendlyMsg.includes('external webpage');
                  // Step 3: 1 bounded auto-retry on transient network failure only
                  if (!isPermanent404 && code === 2 && !autoRetryDoneRef.current && isActiveRef.current) {
                    autoRetryDoneRef.current = true;
                    setIsBuffering(true);
                    recordDiagnosticEvent({
                      category: 'video_playback',
                      severity: 'warning',
                      component: 'FeedVideoPlayer',
                      message: `Transient media error code=${code ?? 'unknown'}; retrying once`,
                      recoveryStatus: 'recovering',
                      recoveryAction: 'bounded_video_retry',
                      reportToServer: false,
                    });
                    autoRetryTimerRef.current = window.setTimeout(() => {
                      if (errorSeqRef.current === seq) {
                        setRetryNonce((n) => n + 1);
                      }
                    }, 1200);
                    return;
                  }
                  recordDiagnosticEvent({
                    category: 'video_playback',
                    severity: isPermanent404 ? 'warning' : 'error',
                    component: 'FeedVideoPlayer',
                    message: friendlyMsg || `Playback failed (code=${code ?? 'unknown'})`,
                    recoveryStatus: 'failed',
                    recoveryAction: isPermanent404 ? 'marked_unavailable' : 'user_retry_prompted',
                  });
                  setVideoError(friendlyMsg);
                  if (isPermanent404) {
                    setResolvedSrc(null);
                    onMarkUnavailableRef.current(postId, true);
                  }
                });
              });
              return;
            }

            void diagnoseVideoLoadError(resolvedSrc, src, code, storagePath).then((friendlyMsg) => {
              if (errorSeqRef.current !== seq) return;
              const isPermanent404 =
                friendlyMsg.includes('unavailable or was removed') ||
                friendlyMsg.includes('expired temporary link') ||
                friendlyMsg.includes('external webpage');
              setVideoError(friendlyMsg);
              if (isPermanent404) {
                setResolvedSrc(null);
                onMarkUnavailableRef.current(postId, true);
              }
            });
            if (!src) {
              onMediaErrorRef.current(postId);
            }
          }}
          className={`absolute inset-0 w-full h-full object-cover pointer-events-none select-none touch-pan-y transition-opacity duration-150 ${
            hasFirstFrame ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      {isActive && !isPaused && (!hasFirstFrame || isBuffering) && !videoError && (
        <div
          aria-hidden="true"
          data-testid="feed-video-buffering"
          className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none"
        >
          <div className="w-9 h-9 rounded-full border-2 border-vybeCyan border-t-transparent animate-spin bg-black/35" />
        </div>
      )}
      {isActive && videoError && (
        <div
          data-testid="feed-video-error"
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-15 flex flex-col items-center justify-center bg-black/75 p-6 text-center touch-pan-y"
        >
          <p className="text-xs font-bold text-white max-w-[260px] mb-3 leading-relaxed">
            {videoError}
          </p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              errorSeqRef.current += 1;
              recoveryAttemptedRef.current = false;
              autoRetryDoneRef.current = false;
              onMarkUnavailable(postId, false);
              setVideoError(null);
              setHasFirstFrame(false);
              setIsBuffering(true);
              setRetryNonce((n) => n + 1);
            }}
            className="px-4 py-2 rounded-full bg-vybeCyan text-black text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5 hover:brightness-110 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Video
          </button>
        </div>
      )}
      {isActive && !videoError && !isPaused && (autoplayMuted || !soundEnabled) && (
        <button
          type="button"
          data-testid="feed-tap-for-sound"
          onClick={(e) => {
            e.stopPropagation();
            unlockInAppAudioSync();
            const el = videoRef.current;
            if (el) {
              const currentMaster = getPersistedVolume();
              const nextMaster = currentMaster > 0.02 ? currentMaster : 0.9;
              if (currentMaster <= 0.02) {
                setPersistedVolume(nextMaster);
              }
              const clipVol = Number.isFinite(videoVolume) && videoVolume > 0 ? Math.min(1, videoVolume) : 1;
              const targetVol = Math.max(0.05, Math.min(1, nextMaster * clipVol));
              el.muted = false;
              el.volume = targetVol;
              void el.play().catch(() => {});
            }
            setAutoplayMuted(false);
            if (!soundEnabled) {
              onToggleSound?.();
            }
          }}
          aria-label="Tap to unmute video"
          className={`absolute right-3 z-25 px-3 py-1.5 rounded-full bg-black/70 border border-white/20 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-black/85 active:scale-95 transition backdrop-blur-sm shadow-lg ${
            isTrendingHeader
              ? 'top-[max(122px,calc(env(safe-area-inset-top)+118px))]'
              : 'top-[max(84px,calc(env(safe-area-inset-top)+78px))]'
          }`}
        >
          <VolumeX className="w-3.5 h-3.5 text-vybeCyan" />
          <span>Tap for sound</span>
        </button>
      )}
      {isActive && !videoError && resolvedSrc && qualityOptions.length > 0 && onQualityPreferenceChange && (
        <div
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className={`absolute right-3 z-25 flex flex-col items-end ${
            isTrendingHeader
              ? (autoplayMuted || !soundEnabled) && !isPaused
                ? 'top-[max(160px,calc(env(safe-area-inset-top)+156px))]'
                : 'top-[max(122px,calc(env(safe-area-inset-top)+118px))]'
              : (autoplayMuted || !soundEnabled) && !isPaused
              ? 'top-[max(122px,calc(env(safe-area-inset-top)+116px))]'
              : 'top-[max(84px,calc(env(safe-area-inset-top)+78px))]'
          }`}
        >
          <button
            type="button"
            data-testid="video-quality-toggle"
            aria-label={`Video quality: ${qualityPreference === 'auto' ? `Auto (${getQualityLabel(selectedRendition?.quality ?? qualityOptions[qualityOptions.length - 1].quality)})` : getQualityLabel(selectedRendition?.quality ?? qualityPreference)}`}
            aria-expanded={qualityMenuOpen}
            onClick={(e) => {
              e.stopPropagation();
              setQualityMenuOpen((prev) => !prev);
            }}
            className="px-2.5 py-1 rounded-full bg-black/65 border border-white/20 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-black/85 active:scale-95 transition backdrop-blur-sm shadow-md"
          >
            <SlidersHorizontal className="w-3 h-3 text-vybeCyan" />
            <span>
              {qualityPreference === 'auto'
                ? selectedRendition
                  ? `Auto · ${getQualityShortLabel(selectedRendition.quality)}`
                  : 'Auto'
                : getQualityShortLabel(selectedRendition?.quality ?? qualityPreference)}
            </span>
          </button>
          {qualityMenuOpen && (
            <div
              role="menu"
              data-testid="video-quality-menu"
              className="mt-1.5 min-w-[148px] rounded-xl bg-black/90 border border-white/15 backdrop-blur-md shadow-xl p-1 flex flex-col gap-0.5"
            >
              <button
                type="button"
                role="menuitemradio"
                aria-checked={qualityPreference === 'auto'}
                onClick={(e) => {
                  e.stopPropagation();
                  setStallCount(0);
                  onQualityPreferenceChange('auto');
                  setQualityMenuOpen(false);
                }}
                className={`w-full px-2.5 py-1.5 rounded-lg text-left text-[11px] font-semibold flex items-center justify-between gap-2 cursor-pointer transition ${
                  qualityPreference === 'auto'
                    ? 'bg-vybeCyan/20 text-vybeCyan'
                    : 'text-zinc-100 hover:bg-white/10'
                }`}
              >
                <span>
                  Auto
                  {selectedRendition && qualityPreference === 'auto'
                    ? ` (${getQualityShortLabel(selectedRendition.quality)})`
                    : ''}
                </span>
                {qualityPreference === 'auto' && <Check className="w-3 h-3 shrink-0" />}
              </button>
              {[...qualityOptions].reverse().map((opt) => {
                const isSelected = qualityPreference === opt.quality;
                return (
                  <button
                    key={opt.quality}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    onClick={(e) => {
                      e.stopPropagation();
                      setStallCount(0);
                      onQualityPreferenceChange(opt.quality);
                      setQualityMenuOpen(false);
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-left text-[11px] font-semibold flex items-center justify-between gap-2 cursor-pointer transition ${
                      isSelected
                        ? 'bg-vybeCyan/20 text-vybeCyan'
                        : 'text-zinc-100 hover:bg-white/10'
                    }`}
                  >
                    <span>{getQualityLabel(opt.quality)}</span>
                    {isSelected && <Check className="w-3 h-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {isActive && !videoError && resolvedSrc && progressDurationSec > 0.25 && (
        <div
          data-testid="feed-video-progress"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-x-0 bottom-0 z-25 px-3 pt-4 pb-1 select-none touch-none"
        >
          {isScrubbing && scrubPreviewSec !== null && (
            <div className="mb-1.5 flex justify-center pointer-events-none">
              <span className="px-2.5 py-0.5 rounded-full bg-black/75 border border-white/15 text-[11px] font-mono tabular-nums font-bold text-white backdrop-blur-sm">
                {formatClipTime(scrubPreviewSec)} / {formatClipTime(progressDurationSec)}
              </span>
            </div>
          )}
          <div
            ref={progressBarRef}
            role="slider"
            tabIndex={0}
            aria-label="Video playback progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(progressDurationSec)}
            aria-valuenow={Math.round(scrubPreviewSec ?? progressCurrentSec)}
            onPointerDown={(e) => {
              e.stopPropagation();
              const bar = progressBarRef.current;
              const el = videoRef.current;
              if (!bar || !el || !Number.isFinite(progressDurationSec) || progressDurationSec <= 0) return;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore browsers without pointer capture
              }
              const rect = bar.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              const targetSec = ratio * progressDurationSec;
              isScrubbingRef.current = true;
              setIsScrubbing(true);
              setScrubPreviewSec(targetSec);
            }}
            onPointerMove={(e) => {
              if (!isScrubbingRef.current) return;
              e.stopPropagation();
              const bar = progressBarRef.current;
              if (!bar || progressDurationSec <= 0) return;
              const rect = bar.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              setScrubPreviewSec(ratio * progressDurationSec);
            }}
            onPointerUp={(e) => {
              if (!isScrubbingRef.current) return;
              e.stopPropagation();
              const bar = progressBarRef.current;
              const el = videoRef.current;
              const finalSec = (() => {
                if (bar && progressDurationSec > 0) {
                  const rect = bar.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                  return ratio * progressDurationSec;
                }
                return scrubPreviewSec ?? progressCurrentSec;
              })();
              isScrubbingRef.current = false;
              setIsScrubbing(false);
              setScrubPreviewSec(null);
              if (el && Number.isFinite(finalSec)) {
                try {
                  el.currentTime = finalSec;
                  watchRef.current.lastTime = finalSec;
                  setProgressCurrentSec(finalSec);
                  setSectionPlaybackTimestamp(playbackScope, postId, finalSec);
                } catch {
                  // ignore non-seekable streams
                }
              }
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            }}
            onPointerCancel={() => {
              isScrubbingRef.current = false;
              setIsScrubbing(false);
              setScrubPreviewSec(null);
            }}
            onKeyDown={(e) => {
              const el = videoRef.current;
              if (!el || progressDurationSec <= 0) return;
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                e.stopPropagation();
                const delta = e.key === 'ArrowRight' ? 5 : -5;
                const target = Math.max(0, Math.min(progressDurationSec, el.currentTime + delta));
                try {
                  el.currentTime = target;
                  watchRef.current.lastTime = target;
                  setProgressCurrentSec(target);
                  setSectionPlaybackTimestamp(playbackScope, postId, target);
                } catch {
                  // ignore
                }
              }
            }}
            className={`relative w-full flex items-center cursor-pointer transition-all ${
              isScrubbing ? 'h-4' : 'h-2 hover:h-3'
            }`}
          >
            <div className="relative w-full h-[2.5px] rounded-full bg-white/25 overflow-visible">
              <div
                className="h-full rounded-full bg-vybeCyan"
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(100, ((scrubPreviewSec ?? progressCurrentSec) / progressDurationSec) * 100)
                  )}%`,
                }}
              />
              <span
                aria-hidden="true"
                className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full bg-white shadow transition-opacity ${
                  isScrubbing ? 'w-3 h-3 opacity-100' : 'w-2 h-2 opacity-0 hover:opacity-100'
                }`}
                style={{
                  left: `${Math.max(
                    0,
                    Math.min(100, ((scrubPreviewSec ?? progressCurrentSec) / progressDurationSec) * 100)
                  )}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
});

interface FeedPostSlideProps {
  post: VybePost;
  playbackScope: string;
  idx: number;
  distanceFromActive: number;
  isNext?: boolean;
  shouldPreloadNext?: boolean;
  isTrendingHeader?: boolean;
  isSentinelActive?: boolean;
  onFirstFrameReady?: (postId: string) => void;
  isPaused: boolean;
  soundEnabled: boolean;
  bursts: HeartBurst[];
  imageFailed: boolean;
  avatarFailed: boolean;
  currentUserAvatarUrl?: string;
  dataSaverEnabled?: boolean;
  qualityPreference?: VideoQualityPreference;
  onQualityPreferenceChange?: (quality: VideoQualityPreference) => void;
  onSingleClick: (e: React.MouseEvent<HTMLElement>, postId: string) => void;
  onDoubleClick: (e: React.MouseEvent<HTMLElement>, postId: string) => void;
  onMediaError: (postId: string) => void;
  onAvatarError: (postId: string) => void;
  onTrackWatchSeconds?: (postId: string, seconds: number) => void;
  onCompleteWatch?: (postId: string) => void;
  onToggleFollow: (postId: string) => void;
  onOpenCreatorProfile?: (post: VybePost) => void;
  onToggleLike: (postId: string) => void;
  onOpenComments: (postId: string) => void;
  onSharePost: (postId: string) => void;
  onToggleRepost?: (postId: string) => void;
  onToggleSave: (postId: string) => void;
  matchedSound?: StoredPlatformSound;
  masterVolume: number;
  onMasterVolumeChange: (vol: number) => void;
  onOpenMusic: (soundName?: string, target?: FeedAudioTarget) => void;
  onToggleSound: () => void;
  onReportVideo: (postId: string) => void;
  onNotInterestedPost?: (post: VybePost) => void;
  onHideCreator?: (post: VybePost) => void;
  onBlockAccount?: (post: VybePost) => void;
  onOpenDiscoveryPreferences?: () => void;
  onOpenWatchHistory?: () => void;
  onHashtagClick: (tag: string) => void;
  onPromoteVideo?: (postId: string) => void;
  getAuthToken?: () => Promise<string | null>;
  showOwnPremiumBadge?: boolean;
  isVideoUnavailable?: boolean;
  onMarkVideoUnavailable: (postId: string, unavailable: boolean) => void;
  onRecoveredMediaUrl?: (
    postId: string,
    patch: { mediaUrl?: string; posterUrl?: string; storagePath?: string; videoStatus?: 'ready' | 'failed' }
  ) => void;
}

const FeedPostSlide = React.memo(function FeedPostSlide({
  post,
  playbackScope,
  idx,
  distanceFromActive,
  isNext = false,
  shouldPreloadNext = false,
  isTrendingHeader = false,
  isSentinelActive = false,
  onFirstFrameReady,
  isPaused,
  soundEnabled,
  bursts,
  imageFailed,
  avatarFailed,
  currentUserAvatarUrl,
  dataSaverEnabled = false,
  qualityPreference = 'auto',
  onQualityPreferenceChange,
  onSingleClick,
  onDoubleClick,
  onMediaError,
  onAvatarError,
  onTrackWatchSeconds,
  onCompleteWatch,
  onToggleFollow,
  onOpenCreatorProfile,
  onToggleLike,
  onOpenComments,
  onSharePost,
  onToggleRepost,
  onToggleSave,
  matchedSound,
  masterVolume,
  onMasterVolumeChange,
  onOpenMusic,
  onToggleSound,
  onReportVideo,
  onNotInterestedPost,
  onHideCreator,
  onBlockAccount,
  onOpenDiscoveryPreferences,
  onOpenWatchHistory,
  onHashtagClick,
  onPromoteVideo,
  getAuthToken,
  showOwnPremiumBadge = false,
  isVideoUnavailable = false,
  onMarkVideoUnavailable,
  onRecoveredMediaUrl,
}: FeedPostSlideProps) {
  const [volumeSliderOpen, setVolumeSliderOpen] = useState(false);
  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const [slideAutoplayMuted, setSlideAutoplayMuted] = useState(false);
  const postMenuRef = useRef<HTMLDivElement | null>(null);
  const isActive = distanceFromActive === 0 && !isSentinelActive;
  const inMediaWindow = distanceFromActive <= 1;

  useEffect(() => {
    if (!isActive && postMenuOpen) {
      setPostMenuOpen(false);
    }
  }, [isActive, postMenuOpen]);

  useEffect(() => {
    if (!postMenuOpen) return;
    const handleOutside = (ev: MouseEvent | TouchEvent) => {
      if (postMenuRef.current && !postMenuRef.current.contains(ev.target as Node)) {
        setPostMenuOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPostMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [postMenuOpen]);
  const showPhoto = Boolean(post.mediaUrl || (post.mediaType === 'video' && post.storagePath)) && !imageFailed;
  const resolvedCreatorAvatarUrl = post.isMine
    ? currentUserAvatarUrl || post.authorAvatarUrl
    : post.authorAvatarUrl;
  const theme = VIBE_THEMES[post.themeIndex % VIBE_THEMES.length];

  const audioMeta = useMemo<FeedAudioTarget>(() => {
    const rawSound = (post.sound || '').trim();
    const isStudio = Boolean(
      matchedSound ||
        post.soundId ||
        post.soundUrl ||
        (rawSound && !/^original sound/i.test(rawSound))
    );
    const title = matchedSound?.title || rawSound || `Original Sound — ${post.handle}`;
    const sourceName =
      matchedSound?.artist ||
      matchedSound?.uploaderHandle ||
      post.handle ||
      post.authorName ||
      'Vybe Creator';
    const coverUrl = matchedSound?.coverUrl || resolvedCreatorAvatarUrl || undefined;
    return {
      soundName: title,
      soundId: post.soundId || matchedSound?.id,
      soundUrl: post.soundUrl || matchedSound?.audioUrl,
      sourceLabel: isStudio ? 'Vybe Studio' : 'Original Sound',
      sourceName,
      coverUrl,
      postId: post.id,
      authorHandle: post.handle,
      authorAvatarUrl: resolvedCreatorAvatarUrl,
      isStudioAudio: isStudio,
    };
  }, [matchedSound, post.authorName, post.handle, post.id, post.sound, post.soundId, post.soundUrl, resolvedCreatorAvatarUrl]);
  const isAudioActivelyPlaying =
    isActive && !isPaused && soundEnabled && masterVolume > 0 && !slideAutoplayMuted;

  return (
    <article
      data-post-id={post.id}
      onClick={(e) => onSingleClick(e, post.id)}
      onDoubleClick={(e) => onDoubleClick(e, post.id)}
      className={`feed-snap-item flex flex-col justify-end overflow-hidden select-none cursor-pointer bg-obsidian ${
        distanceFromActive > 1 ? '[content-visibility:auto]' : ''
      }`}
    >
      {/* Visual Backdrop: Windowed Video, Async-Decoded Image, or Windowed MotionCanvas */}
      {showPhoto ? (
        post.mediaType === 'video' ? (
          inMediaWindow && (post.mediaUrl || post.storagePath) ? (
            <ManagedFeedVideo
              postId={post.id}
              playbackScope={playbackScope}
              src={post.mediaUrl || ''}
              posterUrl={post.posterUrl}
              mediaId={post.mediaId}
              storagePath={post.storagePath}
              videoStatus={post.videoStatus}
              themeAccent={theme.accent}
              isActive={isActive}
              isNext={isNext}
              shouldPreloadNext={shouldPreloadNext}
              isTrendingHeader={isTrendingHeader}
              isPaused={isPaused}
              soundEnabled={soundEnabled}
              videoVolume={post.videoVolume}
              hasAttachedAudio={Boolean(post.soundUrl || post.soundId)}
              dataSaverEnabled={dataSaverEnabled}
              isMarkedUnavailable={isVideoUnavailable}
              onFirstFrameReady={onFirstFrameReady}
              width={post.width}
              height={post.height}
              sourceWidth={post.sourceWidth}
              sourceHeight={post.sourceHeight}
              maxQuality={post.maxQuality}
              renditions={post.renditions}
              qualityPreference={qualityPreference}
              onQualityPreferenceChange={onQualityPreferenceChange}
              onToggleSound={onToggleSound}
              onAutoplayMutedChange={setSlideAutoplayMuted}
              getAuthToken={getAuthToken}
              onTrackWatchSeconds={onTrackWatchSeconds}
              onCompleteWatch={onCompleteWatch}
              onMediaError={onMediaError}
              onMarkUnavailable={onMarkVideoUnavailable}
              onRecoveredMediaUrl={onRecoveredMediaUrl}
            />
          ) : post.posterUrl && !post.posterUrl.startsWith('/api/media/private/') ? (
            <img
              src={post.posterUrl}
              alt={`${post.authorName} — ${post.visualTag}`}
              loading="lazy"
              decoding="async"
              draggable={false}
              onDragStart={(e) => e.preventDefault()}
              className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none touch-pan-y"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 w-full h-full pointer-events-none select-none"
              style={{
                background: `linear-gradient(160deg, #10101B 0%, ${theme.accent}33 50%, #10101B 100%)`,
              }}
            />
          )
        ) : (
          <img
            src={post.mediaUrl}
            alt={`${post.authorName} — ${post.visualTag}`}
            referrerPolicy="no-referrer"
            loading={distanceFromActive <= 2 ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={isActive ? 'high' : 'low'}
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onError={() => onMediaError(post.id)}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none touch-pan-y"
          />
        )
      ) : inMediaWindow ? (
        <MotionCanvas
          mode="feed"
          themeIndex={post.themeIndex}
          seedOffset={idx}
          paused={isPaused}
          active={isActive}
          className="absolute inset-0 w-full h-full"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 w-full h-full"
          style={{
            background: `linear-gradient(160deg, #10101B 0%, ${theme.accent}2E 50%, #10101B 100%)`,
          }}
        />
      )}

      {/* Top & Bottom Contrast Scrim */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none bg-gradient-to-t from-black/75 via-transparent to-black/25"
      />

      {/* Promoted / Private Badges */}
      {(post.isPromoted || post.isPrivate) && (
        <div
          className={`absolute left-3 z-20 flex items-center gap-1.5 pointer-events-none ${
            isTrendingHeader
              ? 'top-[max(122px,calc(env(safe-area-inset-top)+118px))]'
              : 'top-[max(84px,calc(env(safe-area-inset-top)+78px))]'
          }`}
        >
          {post.isPromoted && (
            <div className="px-2 py-0.5 rounded bg-black/60 text-[10px] font-semibold text-vybeCyan inline-flex items-center gap-1">
              <Sparkles className="w-2.5 h-2.5 text-vybeCyan" />
              <span>Promoted</span>
            </div>
          )}
          {post.isPrivate && (
            <div className="px-2 py-0.5 rounded bg-black/65 border border-white/15 text-[10px] font-semibold text-zinc-100 inline-flex items-center gap-1">
              <Lock className="w-2.5 h-2.5 text-vybeCyan" />
              <span>Private · Only You</span>
            </div>
          )}
        </div>
      )}

      {/* Double-tap heart bursts */}
      {bursts.map((b) => (
        <div
          key={b.id}
          className="heart-burst absolute z-40 text-6xl drop-shadow-[0_0_20px_rgba(255,42,133,0.9)]"
          style={{ left: `${b.x}px`, top: `${b.y}px` }}
        >
          💖
        </div>
      ))}

      {/* Subtle Paused Play Indicator (no dark overlay or dimming) */}
      {isPaused && (
        <div
          aria-hidden="true"
          data-testid="feed-paused-indicator"
          className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none select-none"
        >
          <Play className="w-10 h-10 text-white/85 fill-white/75 ml-0.5 transition-opacity duration-150" />
        </div>
      )}

      {/* Right Vertical Video Action Stack */}
      <div
        data-testid="video-action-rail"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute right-2.5 bottom-[max(16px,env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-3"
      >
        {/* 1. Creator Profile & Follow */}
        <div className="relative mb-1.5 flex flex-col items-center">
          <button
            type="button"
            data-testid="rail-action-profile"
            data-creator-trigger="true"
            onClick={(e) => {
              e.stopPropagation();
              onOpenCreatorProfile?.(post);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label={`Open ${post.handle} profile`}
            title={`View ${post.handle} profile`}
            className="w-11 h-11 rounded-full border-2 border-white bg-black/60 overflow-hidden shadow-lg block cursor-pointer transition hover:scale-105 active:scale-95"
          >
            <UserAvatar
              key={post.authorUid || post.id}
              uid={post.authorUid}
              handle={post.handle}
              name={post.authorName}
              src={resolvedCreatorAvatarUrl}
              sizeClass="w-full h-full"
              loading={inMediaWindow ? 'eager' : 'lazy'}
              onLoadError={() => onAvatarError(post.id)}
            />
          </button>
          {!post.isMine && (
            <button
              type="button"
              data-testid="rail-follow-button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFollow(post.id);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              aria-label={
                post.followed ? `Unfollow ${post.handle}` : `Follow ${post.handle}`
              }
              title={post.followed ? 'Following' : 'Follow'}
              className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full flex items-center justify-center shadow-md border border-black/60 transition active:scale-90 cursor-pointer ${
                post.followed ? 'bg-white text-black' : 'bg-rose-500 text-white'
              }`}
            >
              {post.followed ? (
                <Check className="w-3 h-3 stroke-[3]" />
              ) : (
                <Plus className="w-3 h-3 stroke-[3]" />
              )}
            </button>
          )}
        </div>

        {/* 2. Like */}
        <button
          type="button"
          data-testid="rail-action-like"
          onClick={() => onToggleLike(post.id)}
          aria-label={post.liked ? 'Unlike Vybe' : 'Like Vybe'}
          className="flex flex-col items-center gap-0.5 cursor-pointer group"
        >
          <div
            className={`w-10 h-10 flex items-center justify-center transition active:scale-75 ${
              post.liked ? 'text-rose-500' : 'text-white group-hover:scale-105'
            }`}
          >
            <Heart
              className={`w-7 h-7 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${
                post.liked ? 'fill-rose-500' : ''
              }`}
            />
          </div>
          <span className="text-[11px] font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] font-mono tabular-nums">
            {post.likes.toLocaleString()}
          </span>
        </button>

        {/* 3. Comments */}
        <button
          type="button"
          data-testid="rail-action-comments"
          onClick={() => onOpenComments(post.id)}
          aria-label="Open comments"
          className="flex flex-col items-center gap-0.5 cursor-pointer group"
        >
          <div className="w-10 h-10 flex items-center justify-center text-white group-hover:scale-105 active:scale-90 transition">
            <MessageCircle className="w-7 h-7 fill-white/10 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
          </div>
          <span className="text-[11px] font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] font-mono tabular-nums">
            {post.comments.length.toLocaleString()}
          </span>
        </button>

        {/* 4. Save / Bookmark */}
        <button
          type="button"
          data-testid="rail-action-save"
          onClick={() => onToggleSave(post.id)}
          aria-label={post.saved ? 'Unsave Vybe' : 'Save Vybe'}
          className="flex flex-col items-center gap-0.5 cursor-pointer group"
        >
          <div className="w-10 h-10 flex items-center justify-center text-white group-hover:scale-105 active:scale-90 transition">
            <Bookmark
              className={`w-7 h-7 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${
                post.saved ? 'fill-white text-white' : ''
              }`}
            />
          </div>
          <span className="text-[11px] font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] font-mono tabular-nums">
            {typeof post.saves === 'number' && post.saves > 0
              ? post.saves.toLocaleString()
              : post.saved
              ? 'Saved'
              : 'Save'}
          </span>
        </button>

        {/* 5. Share */}
        <button
          type="button"
          data-testid="rail-action-share"
          onClick={() => onSharePost(post.id)}
          aria-label="Share Vybe"
          className="flex flex-col items-center gap-0.5 cursor-pointer group"
        >
          <div className="w-10 h-10 flex items-center justify-center text-white group-hover:scale-105 active:scale-90 transition">
            <Share2 className="w-7 h-7 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" />
          </div>
          <span className="text-[11px] font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] font-mono tabular-nums">
            {post.shares.toLocaleString()}
          </span>
        </button>

        {/* 6. Floating Spinning Music Disc */}
        <button
          type="button"
          data-testid="rail-action-audio"
          data-spinning={isAudioActivelyPlaying ? 'true' : 'false'}
          onClick={(e) => {
            e.stopPropagation();
            onOpenMusic(audioMeta.soundName, audioMeta);
          }}
          aria-label={`Open sound details: ${audioMeta.soundName}`}
          title={`${audioMeta.soundName} (${audioMeta.sourceLabel})`}
          className="mt-1 flex flex-col items-center cursor-pointer group"
        >
          <div
            className="relative w-11 h-11 rounded-full p-1.5 bg-gradient-to-tr from-zinc-950 via-zinc-700 to-zinc-950 border-2 border-white/80 shadow-[0_3px_14px_rgba(0,0,0,0.9)] flex items-center justify-center overflow-hidden transition group-hover:scale-105 active:scale-95 animate-spin-slow"
            style={{ animationPlayState: isAudioActivelyPlaying ? 'running' : 'paused' }}
          >
            {audioMeta.coverUrl ? (
              <>
                <img
                  src={audioMeta.coverUrl}
                  alt={audioMeta.soundName || 'Audio artwork'}
                  className="w-full h-full rounded-full object-cover"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute w-2.5 h-2.5 rounded-full bg-obsidian border border-white/75"
                />
              </>
            ) : (
              <Disc3 className="w-6 h-6 text-white" />
            )}
          </div>
        </button>
      </div>

      {/* Bottom-Left Creator Info, Caption, Audio Information & Hashtags */}
      <div className="relative z-10 pl-3.5 pr-16 pb-[max(14px,env(safe-area-inset-bottom))] pt-6">
        <div className="flex items-center gap-1.5 mb-0.5">
          <button
            type="button"
            data-creator-trigger="true"
            onClick={(e) => {
              e.stopPropagation();
              onOpenCreatorProfile?.(post);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label={`Open ${post.handle} profile`}
            className="font-display font-extrabold text-sm text-white hover:text-vybeCyan transition drop-shadow cursor-pointer text-left"
          >
            {post.handle}
          </button>
          {isOfficialVybeAccount({ uid: post.authorUid, handle: post.handle }) && (
            <VerifiedBadge size="sm" isOfficial />
          )}
          {post.isMine && showOwnPremiumBadge && (
            <VybePremiumBadge active showBadge size="xs" />
          )}
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-zinc-300/90 tabular-nums drop-shadow">
            <Eye className="w-3 h-3 text-white/80" />
            {(post.views ?? 0).toLocaleString()}
          </span>
          <button
            type="button"
            onClick={() => onReportVideo(post.id)}
            aria-label={`Report ${post.handle} video`}
            title="Report content"
            className="p-0.5 text-zinc-400/80 hover:text-rose-400 transition cursor-pointer"
          >
            <Flag className="w-3 h-3" />
          </button>
          <div
            ref={postMenuRef}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="relative"
          >
            <button
              type="button"
              data-testid="feed-post-more-button"
              aria-label={`More options for ${post.handle} video`}
              aria-expanded={postMenuOpen}
              onClick={() => setPostMenuOpen((prev) => !prev)}
              className="p-0.5 text-zinc-300/85 hover:text-vybeCyan transition cursor-pointer"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
            {postMenuOpen && (
              <div
                role="menu"
                data-testid="feed-post-more-menu"
                className="absolute bottom-7 left-0 z-40 min-w-[196px] rounded-2xl bg-black/92 border border-white/15 backdrop-blur-md shadow-[0_10px_28px_rgba(0,0,0,0.65)] p-1.5 flex flex-col gap-0.5"
              >
                {onToggleRepost && !post.isPrivate && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPostMenuOpen(false);
                      onToggleRepost(post.id);
                    }}
                    className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-zinc-100 hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                  >
                    <Repeat2 className={`w-3.5 h-3.5 ${post.reposted ? 'text-vybeCyan' : 'text-zinc-300'}`} />
                    <span>{post.reposted ? 'Remove repost' : 'Repost'}</span>
                  </button>
                )}
                {!post.isMine && onNotInterestedPost && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPostMenuOpen(false);
                      onNotInterestedPost(post);
                    }}
                    className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-zinc-100 hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                  >
                    <EyeOff className="w-3.5 h-3.5 text-zinc-300" />
                    <span>Not interested</span>
                  </button>
                )}
                {!post.isMine && onHideCreator && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPostMenuOpen(false);
                      onHideCreator(post);
                    }}
                    className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-zinc-100 hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                  >
                    <EyeOff className="w-3.5 h-3.5 text-amber-300" />
                    <span className="truncate">Hide {post.handle}</span>
                  </button>
                )}
                {!post.isMine && onBlockAccount && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPostMenuOpen(false);
                      onBlockAccount(post);
                    }}
                    className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-rose-300 hover:bg-rose-500/15 flex items-center gap-2 cursor-pointer transition"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span className="truncate">Block {post.handle}</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setPostMenuOpen(false);
                    onReportVideo(post.id);
                  }}
                  className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-rose-300 hover:bg-rose-500/15 flex items-center gap-2 cursor-pointer transition"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Report video</span>
                </button>
                {(onOpenDiscoveryPreferences || onOpenWatchHistory) && (
                  <div className="my-0.5 h-px bg-white/10" />
                )}
                {onOpenDiscoveryPreferences && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPostMenuOpen(false);
                      onOpenDiscoveryPreferences();
                    }}
                    className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-zinc-200 hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                  >
                    <Settings2 className="w-3.5 h-3.5 text-vybeCyan" />
                    <span>Feed preferences</span>
                  </button>
                )}
                {onOpenWatchHistory && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPostMenuOpen(false);
                      onOpenWatchHistory();
                    }}
                    className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-zinc-200 hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                  >
                    <History className="w-3.5 h-3.5 text-zinc-300" />
                    <span>Watch history</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <p className="text-[12px] text-zinc-100 leading-snug mb-1.5 line-clamp-2 max-w-[315px] drop-shadow">
          {post.caption}
        </p>

        {/* Hashtag Links */}
        {post.hashtags.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 max-w-[315px] mb-1.5">
            {post.hashtags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onHashtagClick(tag);
                }}
                className="text-[11px] font-semibold text-white/90 hover:text-vybeCyan transition cursor-pointer drop-shadow"
              >
                {tag}
              </button>
            ))}
            {post.isMine && onPromoteVideo && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPromoteVideo(post.id);
                }}
                className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-bold text-white hover:bg-white/25 transition cursor-pointer inline-flex items-center gap-1"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>Promote</span>
              </button>
            )}
          </div>
        )}

        {/* Clickable Audio Information Bar + In-App Mute/Volume Controls */}
        <div
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center gap-1.5 max-w-[320px]"
        >
          <div className="inline-flex items-center bg-black/55 backdrop-blur-sm border border-white/12 rounded-full overflow-hidden max-w-[260px]">
            <button
              type="button"
              data-testid="feed-audio-info-button"
              onClick={() => onOpenMusic(audioMeta.soundName, audioMeta)}
              title={`Open ${audioMeta.soundName} (${audioMeta.sourceLabel})`}
              className="flex items-center gap-1.5 pl-1.5 pr-2 py-1 text-left text-white hover:text-vybeCyan transition cursor-pointer min-w-0"
            >
              <span className="w-5 h-5 rounded-full overflow-hidden bg-zinc-800 border border-white/25 flex items-center justify-center shrink-0">
                {audioMeta.coverUrl ? (
                  <img
                    src={audioMeta.coverUrl}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Music2 className="w-3 h-3 text-white" />
                )}
              </span>
              <span className="flex flex-col min-w-0 leading-tight">
                <span className="text-[10px] font-bold text-white truncate max-w-[140px]">
                  {audioMeta.soundName}
                </span>
                <span className="text-[9px] text-zinc-300 truncate max-w-[140px]">
                  {audioMeta.sourceName} · {audioMeta.sourceLabel}
                </span>
              </span>
            </button>

            <button
              type="button"
              data-testid="feed-audio-mute-toggle"
              onClick={(e) => {
                e.stopPropagation();
                unlockInAppAudioSync();
                if (!soundEnabled && isActive) {
                  if (masterVolume <= 0.02) {
                    onMasterVolumeChange(0.9);
                  }
                  const videoNode = document.querySelector<HTMLVideoElement>(
                    `video[data-feed-video="true"][data-playback-scope="${playbackScope}"][data-post-id="${post.id}"]`
                  );
                  if (videoNode) {
                    const effectiveVol = Math.max(
                      0.1,
                      Math.min(
                        1,
                        (masterVolume > 0.02 ? masterVolume : 0.9) *
                          (typeof post.videoVolume === 'number' && post.videoVolume > 0
                            ? post.videoVolume
                            : 1)
                      )
                    );
                    videoNode.muted = false;
                    videoNode.volume = effectiveVol;
                    if (!isPaused) {
                      void videoNode.play().catch(() => {});
                    }
                  }
                }
                onToggleSound();
              }}
              aria-label={soundEnabled && masterVolume > 0 ? 'Mute sound' : 'Turn sound on'}
              title={soundEnabled && masterVolume > 0 ? 'Mute sound' : 'Turn sound on'}
              className="px-2 py-1.5 flex items-center justify-center border-l border-white/12 text-white hover:text-vybeCyan transition cursor-pointer shrink-0"
            >
              {soundEnabled && masterVolume > 0 ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-zinc-300" />
              )}
            </button>

            <button
              type="button"
              data-testid="feed-audio-volume-toggle"
              onClick={(e) => {
                e.stopPropagation();
                setVolumeSliderOpen((v) => !v);
              }}
              aria-label="Adjust in-app volume"
              title="Volume"
              className="pr-2 pl-1 py-1.5 flex items-center justify-center text-[10px] font-mono tabular-nums text-zinc-200 hover:text-white transition cursor-pointer shrink-0"
            >
              {Math.round((soundEnabled ? masterVolume : 0) * 100)}%
            </button>
          </div>

          {volumeSliderOpen && (
            <div
              data-testid="feed-audio-volume-slider-wrap"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75 border border-white/15 backdrop-blur-sm"
            >
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={soundEnabled ? masterVolume : 0}
                aria-label="In-app video volume"
                onChange={(e) => {
                  const next = Math.max(0, Math.min(1, Number(e.target.value)));
                  unlockInAppAudioSync();
                  onMasterVolumeChange(next);
                  if (next > 0 && !soundEnabled) {
                    onToggleSound();
                  } else if (next === 0 && soundEnabled) {
                    onToggleSound();
                  }
                }}
                className="w-20 h-1 accent-white cursor-pointer"
              />
            </div>
          )}

          {post.hashtags.length === 0 && post.isMine && onPromoteVideo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPromoteVideo(post.id);
              }}
              className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-bold text-white hover:bg-white/25 transition cursor-pointer inline-flex items-center gap-1"
            >
              <Sparkles className="w-2.5 h-2.5" />
              <span>Promote</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
});

export function FeedView({
  posts,
  feedMode,
  playbackScope,
  activePostId,
  soundEnabled,
  pendingFriendRequestsCount = 0,
  followedHandles = [],
  liveHostUid,
  liveHostHandle,
  liveHostInitials,
  liveHostVerified = false,
  liveTitle,
  liveCategory,
  liveAllowGifts,
  giftsVisible = false,
  giftCatalog,
  liveDiamonds,
  liveViewerCount,
  liveFollowed,
  coins,
  liveMessages,
  ws,
  userHandle,
  currentUserAvatarUrl,
  dataSaverEnabled = false,
  onTrackWatchSeconds,
  onCompleteWatch,
  onNotInterestedPost,
  onHideCreator,
  onBlockAccount,
  onOpenDiscoveryPreferences,
  onOpenWatchHistory,
  hasMoreForYou = false,
  loadingMoreForYou = false,
  onLoadMoreForYou,
  onSwitchFeedMode,
  onActivePostChange,
  onActivePostPausedChange,
  externalPaused = false,
  onToggleSound,
  onToggleLike,
  onDoubleTapLike,
  onToggleSave,
  onToggleFollow,
  onOpenCreatorProfile,
  onOpenComments,
  onOpenGiftTray,
  onSendQuickGift,
  onOpenTopUp,
  onSharePost,
  onToggleRepost,
  onReportTarget,
  onHashtagClick,
  onOpenDiscover,
  onOpenFriends,
  onToggleLiveFollow,
  onSendLiveChat,
  storedSounds = [],
  onUploadPhoneMusic,
  onOpenMusicDiscover,
  onRegisterView,
  onPromoteVideo,
  premiumState = null,
  getAuthToken,
  onNavigateSection,
  newVybesCount = 0,
  onRefreshNewVybes,
  isRefreshing = false,
  feedLoadState = 'loaded',
  refreshError = null,
  onRefreshFeed,
  onDismissRefreshError,
  savedScrollTop = 0,
  onScrollPositionChange,
  onRecoveredMediaUrl,
}: FeedViewProps) {
  const showOwnPremiumBadge = Boolean(
    premiumState?.entitlements?.isActive && premiumState?.preferences?.showBadge !== false
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const musicUploadInputRef = useRef<HTMLInputElement | null>(null);
  const viewedPostsRef = useRef<Set<string>>(new Set());
  const lastObservedPostIdRef = useRef<string | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ postId: string; at: number } | null>(null);
  const lastDoubleTapAtRef = useRef<number>(0);
  const restoredScrollRef = useRef(false);
  const pullStartYRef = useRef<number | null>(null);
  const pullStartXRef = useRef<number | null>(null);
  const pullActiveRef = useRef(false);

  const resolvedScope = normalizePlaybackScope(playbackScope || feedMode);
  const prevScopeRef = useRef<string>(resolvedScope);

  const [trendingSort, setTrendingSort] = useState<'latest' | 'top'>('latest');
  const prevTrendingSortRef = useRef<'latest' | 'top'>('latest');
  const [bursts, setBursts] = useState<Record<string, HeartBurst[]>>({});
  const [pausedPosts, setPausedPosts] = useState<Record<string, boolean>>({});
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [unavailableVideos, setUnavailableVideos] = useState<Record<string, boolean>>({});
  const [readyVideoPostId, setReadyVideoPostId] = useState<string | null>(null);
  const [isSentinelVisible, setIsSentinelVisible] = useState(false);
  const handleFirstFrameReady = useCallback((postId: string) => {
    setReadyVideoPostId((prev) => (prev === postId ? prev : postId));
  }, []);
  const [pullDistance, setPullDistance] = useState(0);
  const [qualityPrefsByScope, setQualityPrefsByScope] = useState<Record<string, VideoQualityPreference>>({});
  const [masterVolume, setMasterVolume] = useState<number>(() => getPersistedVolume());

  useEffect(() => {
    return subscribeVolumeChange((nextVol) => setMasterVolume(nextVol));
  }, []);

  const handleMasterVolumeChange = useCallback((nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setPersistedVolume(clamped);
    setMasterVolume(clamped);
  }, []);

  const soundLookup = useMemo(() => {
    const byId = new Map<string, StoredPlatformSound>();
    const byLabel = new Map<string, StoredPlatformSound>();
    for (const s of storedSounds) {
      if (s.moderationStatus === 'removed') continue;
      if (s.id) byId.set(s.id, s);
      if (s.label) byLabel.set(s.label.toLowerCase(), s);
      if (s.title) byLabel.set(s.title.toLowerCase(), s);
    }
    return { byId, byLabel };
  }, [storedSounds]);

  const activeQualityPreference: VideoQualityPreference =
    qualityPrefsByScope[resolvedScope] ?? getSectionQualityPreference(resolvedScope);

  const handleQualityPreferenceChange = useCallback(
    (nextQuality: VideoQualityPreference) => {
      setSectionQualityPreference(resolvedScope, nextQuality);
      setQualityPrefsByScope((prev) => ({ ...prev, [resolvedScope]: nextQuality }));
    },
    [resolvedScope]
  );

  const isPostPausedInScope = useCallback(
    (postId: string) => {
      const scopedKey = `${resolvedScope}:${postId}`;
      if (pausedPosts[scopedKey] !== undefined) return Boolean(pausedPosts[scopedKey]);
      return getSectionPausedState(resolvedScope, postId);
    },
    [pausedPosts, resolvedScope]
  );

  const PULL_TRIGGER_PX = 68;
  const PULL_MAX_PX = 96;

  const triggerManualRefresh = useCallback(() => {
    if (isRefreshing || !onRefreshFeed) return;
    void Promise.resolve(onRefreshFeed()).then((res) => {
      if (res !== false) {
        containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }, [isRefreshing, onRefreshFeed]);

  const handleFeedTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (feedMode === 'live' || isRefreshing || !onRefreshFeed) return;
      const el = containerRef.current;
      if (!el || el.scrollTop > 2) {
        pullStartYRef.current = null;
        pullStartXRef.current = null;
        pullActiveRef.current = false;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      pullStartYRef.current = touch.clientY;
      pullStartXRef.current = touch.clientX;
      pullActiveRef.current = false;
    },
    [feedMode, isRefreshing, onRefreshFeed]
  );

  const handleFeedTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (pullStartYRef.current === null || feedMode === 'live' || isRefreshing) return;
      const el = containerRef.current;
      if (!el || el.scrollTop > 2) {
        pullStartYRef.current = null;
        pullStartXRef.current = null;
        pullActiveRef.current = false;
        setPullDistance(0);
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      const dy = touch.clientY - pullStartYRef.current;
      const dx =
        pullStartXRef.current !== null ? touch.clientX - pullStartXRef.current : 0;
      if (Math.abs(dx) > Math.abs(dy)) {
        if (pullActiveRef.current) {
          pullActiveRef.current = false;
          setPullDistance(0);
        }
        return;
      }
      if (dy > 8) {
        pullActiveRef.current = true;
        const damped = Math.min(PULL_MAX_PX, Math.round(dy * 0.55));
        setPullDistance(damped);
      } else if (pullActiveRef.current) {
        setPullDistance(0);
      }
    },
    [feedMode, isRefreshing]
  );

  const handleFeedTouchEnd = useCallback(() => {
    const shouldRefresh = pullActiveRef.current && pullDistance >= PULL_TRIGGER_PX;
    pullStartYRef.current = null;
    pullStartXRef.current = null;
    pullActiveRef.current = false;
    setPullDistance(0);
    if (shouldRefresh && !isRefreshing && onRefreshFeed) {
      void Promise.resolve(onRefreshFeed()).then((res) => {
        if (res !== false) {
          containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }
  }, [pullDistance, isRefreshing, onRefreshFeed]);

  const handleMarkVideoUnavailable = useCallback((postId: string, unavailable: boolean) => {
    setUnavailableVideos((prev) => {
      if (Boolean(prev[postId]) === unavailable) return prev;
      return { ...prev, [postId]: unavailable };
    });
  }, []);

  useEffect(() => {
    if (feedMode === 'live' || externalPaused) {
      onActivePostPausedChange?.(true);
    } else {
      onActivePostPausedChange?.(isPostPausedInScope(activePostId));
    }
  }, [feedMode, externalPaused, activePostId, isPostPausedInScope, onActivePostPausedChange]);

  useEffect(() => {
    if (feedMode === 'live' || !activePostId || !onRegisterView) return;
    if (viewedPostsRef.current.has(activePostId)) return;
    viewedPostsRef.current.add(activePostId);
    onRegisterView(activePostId);
  }, [activePostId, feedMode, onRegisterView]);

  const handleTriggerPhoneMusicUpload = useCallback(() => {
    if (musicUploadInputRef.current) {
      musicUploadInputRef.current.value = '';
      musicUploadInputRef.current.click();
    } else {
      onToggleSound();
    }
  }, [onToggleSound]);

  const handlePhoneMusicFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadPhoneMusic?.(file);
    }
  };

  const prevFeedModeRef = useRef<FeedMode>(feedMode);

  const normalizedFollowedSet = useMemo(() => {
    const out = new Set<string>();
    for (const h of followedHandles) {
      const clean = h.trim().toLowerCase().replace(/^@+/, '');
      if (clean) out.add(clean);
    }
    return out;
  }, [followedHandles]);

  const visiblePosts = useMemo(() => {
    const seenIds = new Set<string>();
    const deduped = posts.filter((p) => {
      if (!p?.id || seenIds.has(p.id)) return false;
      seenIds.add(p.id);
      return true;
    });

    if (feedMode === 'following') {
      return deduped
        .filter((p) => {
          if (p.isMine) return false;
          const cleanHandle = p.handle.trim().toLowerCase().replace(/^@+/, '');
          return Boolean(p.followed || normalizedFollowedSet.has(cleanHandle));
        })
        .sort(comparePostsNewestFirst);
    }

    if (feedMode === 'trending') {
      if (trendingSort === 'latest') {
        return [...deduped].sort(comparePostsNewestFirst);
      }
      const now = Date.now();
      return [...deduped].sort((a, b) => comparePostsTrendingTop(a, b, now));
    }

    return deduped;
  }, [posts, feedMode, trendingSort, normalizedFollowedSet]);

  const activeIndex = useMemo(() => {
    const idx = visiblePosts.findIndex((p) => p.id === activePostId);
    return idx === -1 ? 0 : idx;
  }, [visiblePosts, activePostId]);

  // Restore exact scroll offset once when mounting or returning to a playback scope
  useEffect(() => {
    if (prevScopeRef.current !== resolvedScope) {
      prevScopeRef.current = resolvedScope;
      restoredScrollRef.current = false;
      lastObservedPostIdRef.current = null;
      setActiveFeedVideoId(null);
      stopAllPlayback(feedMode === 'live' ? 'live-stream' : undefined);
    }
    if (restoredScrollRef.current || feedMode === 'live') return;
    const container = containerRef.current;
    if (!container) return;
    if (savedScrollTop > 0) {
      container.scrollTo({ top: savedScrollTop, behavior: 'auto' });
      lastObservedPostIdRef.current = activePostId;
    } else {
      container.scrollTo({ top: 0, behavior: 'auto' });
    }
    restoredScrollRef.current = true;
  }, [resolvedScope, feedMode, savedScrollTop, activePostId]);

  // Reset scroll cleanly ONLY when switching feed modes (outside retained Feed position) or when active post leaves view
  useEffect(() => {
    const modeChanged = prevFeedModeRef.current !== feedMode;
    const trendingSortChanged =
      feedMode === 'trending' && prevTrendingSortRef.current !== trendingSort;
    prevFeedModeRef.current = feedMode;
    prevTrendingSortRef.current = trendingSort;
    if (feedMode === 'live' || visiblePosts.length === 0) return;
    const stillVisible = visiblePosts.some((p) => p.id === activePostId);
    if ((modeChanged && feedMode !== 'foryou') || trendingSortChanged || !stillVisible) {
      const firstId = visiblePosts[0].id;
      lastObservedPostIdRef.current = firstId;
      if (activePostId !== firstId) {
        onActivePostChange(firstId);
      }
      containerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [feedMode, trendingSort, visiblePosts, activePostId, onActivePostChange]);

  // Auto-load next For You recommendation page as viewer nears bottom
  useEffect(() => {
    if (
      feedMode === 'foryou' &&
      hasMoreForYou &&
      !loadingMoreForYou &&
      onLoadMoreForYou &&
      visiblePosts.length > 0 &&
      activeIndex >= visiblePosts.length - 2
    ) {
      onLoadMoreForYou();
    }
  }, [feedMode, hasMoreForYou, loadingMoreForYou, onLoadMoreForYou, visiblePosts.length, activeIndex]);

  // Keep live Firestore profile pictures bound by creator Firebase UID for the active and adjacent Feed videos.
  const activeCreatorWindowKey = useMemo(() => {
    if (feedMode === 'live' || visiblePosts.length === 0) return '';
    const uids = new Set<string>();
    for (let i = Math.max(0, activeIndex - 1); i <= Math.min(visiblePosts.length - 1, activeIndex + 1); i++) {
      const authorUid = String(visiblePosts[i]?.authorUid || '').trim();
      if (authorUid) uids.add(authorUid);
    }
    return Array.from(uids).sort().join('|');
  }, [feedMode, visiblePosts, activeIndex]);

  useEffect(() => {
    if (!activeCreatorWindowKey) return;
    const unsubs = activeCreatorWindowKey
      .split('|')
      .filter(Boolean)
      .map((uid) => subscribeLivePeerAvatar(uid));
    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [activeCreatorWindowKey]);

  // Programmatically scroll ONLY when activePostId changed outside touch/scroll IntersectionObserver
  // (e.g., jumping to a post from Discover/Profile or changing feedMode), preventing scroll-fight lag.
  useEffect(() => {
    if (feedMode === 'live' || !activePostId) return;
    if (lastObservedPostIdRef.current === activePostId) return;
    if (restoredScrollRef.current && savedScrollTop > 0) {
      const container = containerRef.current;
      if (container && Math.abs(container.scrollTop - savedScrollTop) < 8) {
        lastObservedPostIdRef.current = activePostId;
        return;
      }
    }
    const container = containerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(
      `[data-post-id="${escapePostSelectorId(activePostId)}"]`
    );
    if (target) {
      target.scrollIntoView({ behavior: 'auto' });
    }
  }, [activePostId, feedMode, savedScrollTop]);

  const visiblePostIdsKey = useMemo(
    () => visiblePosts.map((p) => p.id).join('|'),
    [visiblePosts]
  );

  // Stop all feed playback whenever switching into Live mode, pausing externally, or unmounting FeedView
  useEffect(() => {
    if (feedMode === 'live' || externalPaused) {
      setActiveFeedVideoId(null);
      stopAllPlayback(feedMode === 'live' ? 'live-stream' : undefined);
    }
  }, [feedMode, externalPaused]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      setActiveFeedVideoId(null);
      stopAllPlayback();
    };
  }, []);

  useEffect(() => {
    if (tapTimerRef.current) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
    }
  }, [activePostId, feedMode]);

  useEffect(() => {
    if (feedMode === 'live') return;
    const container = containerRef.current;
    if (!container) return;

    const items = container.querySelectorAll<HTMLElement>('[data-post-id]');
    const sentinel = container.querySelector<HTMLElement>('[data-sentinel-slide="load-more"]');
    if (items.length === 0 && !sentinel) return;

    const ratios = new Map<string, number>();
    let sentinelRatio = 0;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target.getAttribute('data-sentinel-slide') === 'load-more') {
            sentinelRatio = entry.isIntersecting ? entry.intersectionRatio : 0;
            continue;
          }
          const id = entry.target.getAttribute('data-post-id');
          if (!id) continue;
          if (entry.isIntersecting) {
            ratios.set(id, entry.intersectionRatio);
          } else {
            ratios.delete(id);
          }
        }

        if (sentinelRatio >= 0.55) {
          setIsSentinelVisible(true);
          setActiveFeedVideoId(null);
          return;
        }

        let bestId: string | null = null;
        let bestRatio = 0;
        ratios.forEach((ratio, id) => {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = id;
          }
        });

        if (bestId && bestRatio >= 0.55) {
          setIsSentinelVisible(false);
          if (bestId !== lastObservedPostIdRef.current) {
            lastObservedPostIdRef.current = bestId;
            setActiveFeedVideoId(bestId, resolvedScope);
            onActivePostChange(bestId);
          }
        } else if (lastObservedPostIdRef.current && (ratios.get(lastObservedPostIdRef.current) ?? 0) < 0.35) {
          // Immediately pause the departing video while scrolling past it before the next slide locks in
          setActiveFeedVideoId(null);
        }
      },
      { root: container, threshold: [0, 0.25, 0.5, 0.6, 0.85, 1] }
    );

    items.forEach((el) => observer.observe(el));
    if (sentinel) observer.observe(sentinel);
    return () => {
      ratios.clear();
      setIsSentinelVisible(false);
      observer.disconnect();
    };
  }, [feedMode, resolvedScope, visiblePostIdsKey, hasMoreForYou, onActivePostChange]);

  const scrollByStep = useCallback(
    (direction: -1 | 1) => {
      const container = containerRef.current;
      if (!container) return;
      const currentIndex = visiblePosts.findIndex((p) => p.id === activePostId);
      const nextIndex = Math.max(
        0,
        Math.min(
          visiblePosts.length - 1,
          (currentIndex === -1 ? 0 : currentIndex) + direction
        )
      );
      const nextPost = visiblePosts[nextIndex];
      if (nextPost) {
        const target = container.querySelector<HTMLElement>(
          `[data-post-id="${escapePostSelectorId(nextPost.id)}"]`
        );
        target?.scrollIntoView({ behavior: 'smooth' });
      }
    },
    [visiblePosts, activePostId]
  );

  useEffect(() => {
    if (feedMode === 'live') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) return;
      if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        scrollByStep(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollByStep(-1);
      } else if ((e.key === ' ' || e.key === 'k' || e.key === 'K') && activePostId && !isSentinelVisible) {
        if (tag === 'BUTTON' || tag === 'A') return;
        e.preventDefault();
        const scopedKey = `${resolvedScope}:${activePostId}`;
        setPausedPosts((prev) => {
          const current =
            prev[scopedKey] !== undefined
              ? Boolean(prev[scopedKey])
              : getSectionPausedState(resolvedScope, activePostId);
          const next = !current;
          setSectionPausedState(resolvedScope, activePostId, next);
          return { ...prev, [scopedKey]: next };
        });
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        unlockInAppAudioSync();
        onToggleSound();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [feedMode, scrollByStep, activePostId, isSentinelVisible, resolvedScope, onToggleSound]);

  const triggerDoubleTapHeart = useCallback(
    (currentTarget: HTMLElement, clientX: number, clientY: number, postId: string) => {
      const now = Date.now();
      if (now - lastDoubleTapAtRef.current < 320) return;
      lastDoubleTapAtRef.current = now;
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      const rect = currentTarget.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const burstId = `${now}-${Math.random().toString(36).slice(2, 6)}`;

      setBursts((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] ?? []), { id: burstId, x, y }],
      }));
      onDoubleTapLike(postId);

      window.setTimeout(() => {
        setBursts((prev) => ({
          ...prev,
          [postId]: (prev[postId] ?? []).filter((b) => b.id !== burstId),
        }));
      }, 900);
    },
    [onDoubleTapLike]
  );

  const handleStageDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>, postId: string) => {
      if ((e.target as HTMLElement).closest('button, a, [data-creator-trigger="true"]')) return;
      lastTapRef.current = null;
      triggerDoubleTapHeart(e.currentTarget, e.clientX, e.clientY, postId);
    },
    [triggerDoubleTapHeart]
  );

  const handleStageSingleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>, postId: string) => {
      if ((e.target as HTMLElement).closest('button, a, [data-creator-trigger="true"]')) return;
      const now = Date.now();
      const prevTap = lastTapRef.current;
      if (prevTap && prevTap.postId === postId && now - prevTap.at < 260) {
        lastTapRef.current = null;
        triggerDoubleTapHeart(e.currentTarget, e.clientX, e.clientY, postId);
        return;
      }
      lastTapRef.current = { postId, at: now };
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      tapTimerRef.current = window.setTimeout(() => {
        lastTapRef.current = null;
        const scopedKey = `${resolvedScope}:${postId}`;
        setPausedPosts((prev) => {
          const current =
            prev[scopedKey] !== undefined
              ? Boolean(prev[scopedKey])
              : getSectionPausedState(resolvedScope, postId);
          const next = !current;
          setSectionPausedState(resolvedScope, postId, next);
          return { ...prev, [scopedKey]: next };
        });
        tapTimerRef.current = null;
      }, 240);
    },
    [resolvedScope, triggerDoubleTapHeart]
  );

  const handleMediaError = useCallback((postId: string) => {
    setFailedImages((prev) => (prev[postId] ? prev : { ...prev, [postId]: true }));
  }, []);

  const handleAvatarError = useCallback((postId: string) => {
    setFailedAvatars((prev) => (prev[postId] ? prev : { ...prev, [postId]: true }));
  }, []);

  const handleOpenMusic = useCallback(
    (soundName?: string, target?: FeedAudioTarget) => {
      if (onOpenMusicDiscover) {
        onOpenMusicDiscover(soundName, target);
      } else {
        handleTriggerPhoneMusicUpload();
      }
    },
    [onOpenMusicDiscover, handleTriggerPhoneMusicUpload]
  );

  const handleReportVideo = useCallback(
    (postId: string) => {
      onReportTarget('video', postId);
    },
    [onReportTarget]
  );

  const handleSwitchFeedMode = useCallback(
    (mode: FeedMode) => {
      if (containerRef.current && feedMode !== 'live') {
        setSectionScrollTop(resolvedScope, containerRef.current.scrollTop);
      }
      setActiveFeedVideoId(null);
      stopAllPlayback(mode === 'live' ? 'live-stream' : undefined);
      // When entering a different non-Feed section (Trending / Following), start fresh at 0:00
      if (mode !== feedMode && mode !== 'foryou' && mode !== 'live') {
        const targetScope = normalizePlaybackScope(mode);
        resetSectionPlayback(targetScope);
        setPausedPosts((prev) => {
          const next: Record<string, boolean> = {};
          const prefix = `${targetScope}:`;
          for (const [k, v] of Object.entries(prev)) {
            if (!k.startsWith(prefix)) next[k] = v;
          }
          return next;
        });
      }
      onSwitchFeedMode(mode);
    },
    [feedMode, resolvedScope, onSwitchFeedMode]
  );

  const tabs: { id: FeedMode; label: string }[] = [
    { id: 'foryou', label: 'For You' },
    { id: 'following', label: 'Following' },
    { id: 'trending', label: 'Trending' },
    { id: 'live', label: 'Live Now' },
  ];

  return (
    <section className="relative w-full h-full bg-obsidian overflow-hidden overscroll-x-none touch-pan-y">
      <input
        ref={musicUploadInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac"
        onChange={handlePhoneMusicFileChange}
        className="hidden"
        aria-label="Upload music from your phone"
      />
      {/* Floating Transparent Home Feed Header (no dark container backdrop) */}
      <header className="absolute top-0 inset-x-0 z-30 bg-transparent px-3.5 pt-[max(10px,env(safe-area-inset-top))] pb-1 pointer-events-none touch-pan-y overscroll-x-none">
        {/* Row 1: VYBE CONNECT wordmark (non-clickable) + Search & Friends */}
        <div className="flex items-center justify-between gap-2 pb-1">
          <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0 select-none pointer-events-none drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
            <VybeLogo size="xs" rounded="md" />
            <span className="font-display font-extrabold italic text-sm tracking-tight text-white">
              VYBE
            </span>
            <span className="font-display font-extrabold text-xs tracking-wide text-vybeCyan">
              CONNECT
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0 pointer-events-auto">
            {onRefreshFeed && feedMode !== 'live' && (
              <button
                type="button"
                onClick={triggerManualRefresh}
                disabled={isRefreshing}
                aria-label={isRefreshing ? 'Refreshing feed' : 'Refresh feed'}
                title={isRefreshing ? 'Refreshing feed' : 'Refresh feed'}
                className="w-10 h-10 rounded-full hover:bg-white/15 flex items-center justify-center text-white hover:text-vybeCyan transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-vybeCyan' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenDiscover}
              aria-label="Search users"
              title="Search users"
              className="w-10 h-10 rounded-full hover:bg-white/15 flex items-center justify-center text-white hover:text-vybeCyan transition cursor-pointer drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
            >
              <Search className="w-4.5 h-4.5" />
            </button>

            <button
              type="button"
              onClick={() => (onOpenFriends ? onOpenFriends() : onNavigateSection?.('friends'))}
              aria-label={
                pendingFriendRequestsCount > 0
                  ? `Open Friends (${pendingFriendRequestsCount} pending friend requests)`
                  : 'Open Friends'
              }
              title="Friends"
              className="relative w-10 h-10 rounded-full hover:bg-white/15 flex items-center justify-center text-white hover:text-vybeCyan transition cursor-pointer shrink-0 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
            >
              <UserPlus className="w-4.5 h-4.5" />
              {pendingFriendRequestsCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-vybePink text-white text-[9px] font-extrabold flex items-center justify-center leading-none border border-black/40 font-mono tabular-nums">
                  {pendingFriendRequestsCount > 9 ? '9+' : pendingFriendRequestsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Row 2: For You | Following | Trending | Live Now */}
        <div className="flex items-center justify-between gap-1 pointer-events-auto">
          {tabs.map((tab) => {
            const active = feedMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSwitchFeedMode(tab.id)}
                className={`relative flex-1 min-h-[36px] py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap text-center drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] ${
                  active ? 'text-white' : 'text-zinc-200/85 hover:text-white'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-8 h-[2.5px] rounded-full bg-vybeCyan shadow-[0_0_8px_rgba(0,240,255,0.65)]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Trending ranking mode toggle: Latest (newest-first default) | Top (engagement score) */}
        {feedMode === 'trending' && (
          <div className="flex justify-center pt-1 pb-0.5 pointer-events-auto">
            <div
              role="group"
              aria-label="Trending sort order"
              className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-black/55 border border-white/15 backdrop-blur-md shadow-[0_4px_14px_rgba(0,0,0,0.45)]"
            >
              <button
                type="button"
                aria-pressed={trendingSort === 'latest'}
                onClick={() => setTrendingSort('latest')}
                className={`px-3 py-1 min-h-[28px] rounded-full text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                  trendingSort === 'latest'
                    ? 'bg-vybeCyan text-obsidian'
                    : 'text-zinc-200 hover:text-white'
                }`}
              >
                Latest
              </button>
              <button
                type="button"
                aria-pressed={trendingSort === 'top'}
                onClick={() => setTrendingSort('top')}
                className={`px-3 py-1 min-h-[28px] rounded-full text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                  trendingSort === 'top'
                    ? 'bg-vybeCyan text-obsidian'
                    : 'text-zinc-200 hover:text-white'
                }`}
              >
                Top Engaged
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Full-Screen Stage Area */}
      <div className="relative w-full h-full overflow-hidden">
        {feedMode !== 'live' && (
          <AppRefreshPill
            pullDistance={pullDistance}
            isRefreshing={isRefreshing}
            label="feed"
            className={
              feedMode === 'trending'
                ? '!top-[max(122px,calc(env(safe-area-inset-top)+118px))] !z-30'
                : '!top-[max(84px,calc(env(safe-area-inset-top)+78px))] !z-30'
            }
          />
        )}

        {feedMode !== 'live' && refreshError && (
          <div
            className={`absolute inset-x-3 z-30 flex justify-center ${
              feedMode === 'trending'
                ? 'top-[max(124px,calc(env(safe-area-inset-top)+120px))]'
                : 'top-[max(86px,calc(env(safe-area-inset-top)+80px))]'
            }`}
          >
            <div
              role="alert"
              className={`max-w-sm w-full px-3.5 py-2.5 rounded-2xl border backdrop-blur-md text-xs flex items-center justify-between gap-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.5)] ${VYBE_STATUS_TONES.error}`}
            >
              <span className="leading-snug flex-1">{refreshError}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {onRefreshFeed && (
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={triggerManualRefresh}
                    className="px-2.5 py-1 rounded-full bg-rose-500/30 hover:bg-rose-500/45 text-white font-bold text-[11px] cursor-pointer transition disabled:opacity-50"
                  >
                    Retry
                  </button>
                )}
                {onDismissRefreshError && (
                  <button
                    type="button"
                    onClick={onDismissRefreshError}
                    aria-label="Dismiss error"
                    className="px-1.5 py-1 text-rose-200/80 hover:text-white text-xs font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {feedMode !== 'live' && !isRefreshing && !refreshError && newVybesCount > 0 && onRefreshNewVybes && (
          <div
            className={`absolute left-1/2 -translate-x-1/2 z-30 ${
              feedMode === 'trending'
                ? 'top-[max(120px,calc(env(safe-area-inset-top)+116px))]'
                : 'top-[max(76px,calc(env(safe-area-inset-top)+72px))]'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onRefreshNewVybes();
                containerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
              }}
              className="px-4 py-1.5 rounded-full bg-vybeCyan text-obsidian font-display font-extrabold text-[11px] shadow-[0_6px_22px_rgba(0,240,255,0.45)] inline-flex items-center gap-1.5 cursor-pointer hover:brightness-110 active:scale-95 transition"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{newVybesCount} New Vybe{newVybesCount === 1 ? '' : 's'} available</span>
            </button>
          </div>
        )}

        {/* Desktop Up/Down Quick Stepper */}
        {feedMode !== 'live' && visiblePosts.length > 1 && (
          <div className="hidden lg:flex flex-col gap-2 absolute left-3 top-1/2 -translate-y-1/2 z-30">
            <button
              type="button"
              onClick={() => scrollByStep(-1)}
              aria-label="Previous Vybe"
              className="w-10 h-10 rounded-full glass flex items-center justify-center text-zinc-200 hover:text-vybeCyan transition cursor-pointer"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => scrollByStep(1)}
              aria-label="Next Vybe"
              className="w-10 h-10 rounded-full glass flex items-center justify-center text-zinc-200 hover:text-vybeCyan transition cursor-pointer"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
        )}

        {feedMode === 'live' ? (
          <LiveStreamView
            ws={ws}
            roomId="global-live"
            userHandle={userHandle}
            liveHostUid={liveHostUid}
            liveHostHandle={liveHostHandle}
            liveHostInitials={liveHostInitials}
            liveHostVerified={liveHostVerified}
            liveTitle={liveTitle}
            liveCategory={liveCategory}
            liveAllowGifts={liveAllowGifts}
            giftsVisible={giftsVisible}
            giftCatalog={giftCatalog}
            liveDiamonds={liveDiamonds}
            liveViewerCount={liveViewerCount}
            liveFollowed={liveFollowed}
            coins={coins}
            messages={liveMessages}
            onToggleFollow={onToggleLiveFollow}
            onExitLive={() => handleSwitchFeedMode('foryou')}
            onOpenGiftTray={onOpenGiftTray}
            onSendQuickGift={onSendQuickGift}
            onOpenTopUp={onOpenTopUp}
            onSendChat={onSendLiveChat}
            onReportStream={() => onReportTarget('stream', liveHostHandle)}
          />
        ) : (
          <div
            key={resolvedScope}
            ref={containerRef}
            data-playback-scope={resolvedScope}
            onScroll={(e) => {
              const scrollTop = e.currentTarget.scrollTop;
              setSectionScrollTop(resolvedScope, scrollTop);
              onScrollPositionChange?.(scrollTop);
            }}
            onTouchStart={handleFeedTouchStart}
            onTouchMove={handleFeedTouchMove}
            onTouchEnd={handleFeedTouchEnd}
            onTouchCancel={handleFeedTouchEnd}
            className="feed-snap-container no-scrollbar overflow-x-hidden overscroll-x-none touch-pan-y"
          >
            {visiblePosts.length === 0 ? (
              feedLoadState === 'loading' || isRefreshing ? (
                <div
                  className="h-full w-full flex flex-col justify-end p-6 gap-3 animate-pulse bg-obsidian"
                  aria-label="Loading feed"
                >
                  <div className="h-5 w-40 rounded-full bg-white/10" />
                  <div className="h-4 w-64 rounded-full bg-white/10" />
                  <div className="h-3 w-48 rounded-full bg-white/5" />
                </div>
              ) : feedLoadState === 'error' || refreshError ? (
                <div className="h-full w-full flex flex-col items-center justify-center p-8 text-center">
                  <div className="text-4xl mb-3" aria-hidden="true">
                    ⚠️
                  </div>
                  <h3 className="font-display font-bold text-base text-white">
                    Unable to load feed right now
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1 max-w-[260px]">
                    {refreshError || 'Check your connection and try refreshing.'}
                  </p>
                  {onRefreshFeed && (
                    <button
                      type="button"
                      onClick={() => void onRefreshFeed()}
                      className="mt-4 px-5 py-2.5 min-h-[44px] rounded-full bg-vybePurple text-white font-bold text-xs cursor-pointer hover:brightness-110 transition"
                    >
                      Retry Feed
                    </button>
                  )}
                </div>
              ) : (
                <div className="h-full w-full flex flex-col items-center justify-center p-8 text-center">
                  <div className="text-4xl mb-3" aria-hidden="true">
                    {feedMode === 'following' ? '👥' : feedMode === 'trending' ? '🔥' : '🔭'}
                  </div>
                  <h3 className="font-display font-bold text-base text-white">
                    {feedMode === 'following'
                      ? 'No followed creator videos yet'
                      : feedMode === 'trending'
                      ? 'No trending videos right now'
                      : 'No Vybes here yet'}
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1 max-w-[260px]">
                    {feedMode === 'following'
                      ? 'Follow creators from For You or Search to see their videos appear here.'
                      : feedMode === 'trending'
                      ? 'Check back shortly or browse For You for fresh creator videos.'
                      : 'Check back soon or create your own Vybe to get started.'}
                  </p>
                  {feedMode !== 'foryou' && (
                    <button
                      type="button"
                      onClick={() => handleSwitchFeedMode('foryou')}
                      className="mt-4 px-5 py-2.5 min-h-[44px] rounded-full bg-vybePurple text-white font-bold text-xs cursor-pointer hover:brightness-110 transition"
                    >
                      Explore For You
                    </button>
                  )}
                </div>
              )
            ) : (
              visiblePosts.map((post, idx) => (
                <FeedPostSlide
                  key={`${resolvedScope}:${post.id}`}
                  post={post}
                  playbackScope={resolvedScope}
                  idx={idx}
                  distanceFromActive={Math.abs(idx - activeIndex)}
                  isNext={idx === activeIndex + 1}
                  shouldPreloadNext={idx === activeIndex + 1 && readyVideoPostId === activePostId}
                  isTrendingHeader={feedMode === 'trending'}
                  isSentinelActive={isSentinelVisible}
                  onFirstFrameReady={handleFirstFrameReady}
                  isPaused={externalPaused || isPostPausedInScope(post.id)}
                  soundEnabled={soundEnabled}
                  bursts={bursts[post.id] ?? EMPTY_BURSTS}
                  imageFailed={Boolean(failedImages[post.id])}
                  avatarFailed={Boolean(failedAvatars[post.id])}
                  currentUserAvatarUrl={currentUserAvatarUrl}
                  dataSaverEnabled={dataSaverEnabled}
                  qualityPreference={activeQualityPreference}
                  onQualityPreferenceChange={handleQualityPreferenceChange}
                  getAuthToken={getAuthToken}
                  onSingleClick={handleStageSingleClick}
                  onDoubleClick={handleStageDoubleClick}
                  onMediaError={handleMediaError}
                  onAvatarError={handleAvatarError}
                  onTrackWatchSeconds={onTrackWatchSeconds}
                  onCompleteWatch={onCompleteWatch}
                  onToggleFollow={onToggleFollow}
                  onOpenCreatorProfile={onOpenCreatorProfile}
                  onToggleLike={onToggleLike}
                  onOpenComments={onOpenComments}
                  onSharePost={onSharePost}
                  onToggleRepost={onToggleRepost}
                  onToggleSave={onToggleSave}
                  matchedSound={
                    (post.soundId ? soundLookup.byId.get(post.soundId) : undefined) ||
                    (post.sound ? soundLookup.byLabel.get(post.sound.toLowerCase()) : undefined)
                  }
                  masterVolume={masterVolume}
                  onMasterVolumeChange={handleMasterVolumeChange}
                  onOpenMusic={handleOpenMusic}
                  onToggleSound={onToggleSound}
                  onReportVideo={handleReportVideo}
                  onNotInterestedPost={onNotInterestedPost}
                  onHideCreator={onHideCreator}
                  onBlockAccount={onBlockAccount}
                  onOpenDiscoveryPreferences={onOpenDiscoveryPreferences}
                  onOpenWatchHistory={onOpenWatchHistory}
                  onHashtagClick={onHashtagClick}
                  onPromoteVideo={onPromoteVideo}
                  showOwnPremiumBadge={showOwnPremiumBadge}
                  isVideoUnavailable={Boolean(unavailableVideos[post.id])}
                  onMarkVideoUnavailable={handleMarkVideoUnavailable}
                  onRecoveredMediaUrl={onRecoveredMediaUrl}
                />
              ))
            )}
            {feedMode === 'foryou' && visiblePosts.length > 0 && hasMoreForYou && onLoadMoreForYou && (
              <div
                data-sentinel-slide="load-more"
                className="feed-snap-item flex flex-col items-center justify-center p-6 text-center bg-obsidian"
              >
                <Sparkles className="w-8 h-8 text-vybeCyan mb-2" />
                <h3 className="font-display font-bold text-base text-white">
                  Load More Personalized Vybes
                </h3>
                <p className="text-xs text-zinc-400 mt-1 max-w-xs">
                  Fetch the next ranked page of videos based on your watch signals and interests.
                </p>
                <button
                  type="button"
                  disabled={loadingMoreForYou}
                  onClick={onLoadMoreForYou}
                  className="mt-4 px-5 py-2.5 min-h-[44px] rounded-full bg-vybePurple text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer hover:brightness-110 transition disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingMoreForYou ? 'animate-spin' : ''}`} />
                  <span>{loadingMoreForYou ? 'Loading...' : 'Load More For You'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
