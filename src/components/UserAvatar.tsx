import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'lucide-react';
import {
  getResolvedAvatarFromRegistry,
  requestUserAvatarFromFirestore,
  sanitizeAvatarUrl,
  setLocalAvatarOverrideByUid,
  subscribeAvatarRegistry,
} from '../lib/avatarRegistry';

interface AvatarOverride {
  url: string;
  version: number;
}

const handleAvatarOverrides = new Map<string, AvatarOverride>();
const listeners = new Set<() => void>();

function normalizeHandleKey(handle?: string | null): string | null {
  const cleaned = String(handle || '').trim().replace(/^@+/, '').toLowerCase();
  return cleaned ? `handle:${cleaned}` : null;
}

export function appendAvatarCacheBuster(url: string, version?: number): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  if (!version) return trimmed;
  try {
    const cleaned = trimmed.replace(/([?&])v=\d+(&|$)/, (_, sep, trail) => (trail === '&' ? sep : ''));
    const joiner = cleaned.includes('?') ? '&' : '?';
    return `${cleaned}${joiner}v=${version}`;
  } catch {
    return trimmed;
  }
}

export function notifyAvatarUpdated(
  identity: { uid?: string | null; handle?: string | null },
  avatarUrl: string
): void {
  const trimmed = String(avatarUrl || '').trim();
  const version = Date.now();
  const bustedUrl = trimmed ? appendAvatarCacheBuster(trimmed, version) : '';

  const cleanUid = String(identity.uid || '').trim();
  if (cleanUid) {
    setLocalAvatarOverrideByUid(cleanUid, bustedUrl, version);
  }

  // Only keep handle override when no UID is provided so we never overwrite another UID's photo.
  const handleKey = !cleanUid ? normalizeHandleKey(identity.handle) : null;
  if (handleKey) {
    handleAvatarOverrides.set(handleKey, { url: bustedUrl, version });
  }

  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

export function getReactiveAvatarUrl(
  identity: { uid?: string | null; handle?: string | null },
  fallbackUrl?: string | null
): string {
  const cleanUid = String(identity.uid || '').trim();
  if (cleanUid) {
    return getResolvedAvatarFromRegistry(cleanUid, fallbackUrl).url;
  }
  const handleKey = normalizeHandleKey(identity.handle);
  if (handleKey) {
    const override = handleAvatarOverrides.get(handleKey);
    if (override) return override.url;
  }
  return sanitizeAvatarUrl(fallbackUrl);
}

export interface UserAvatarProps {
  uid?: string | null;
  handle?: string | null;
  name?: string | null;
  src?: string | null;
  alt?: string;
  sizeClass?: string;
  className?: string;
  imgClassName?: string;
  iconClassName?: string;
  isOnline?: boolean;
  showOnlineDot?: boolean;
  onlineDotClassName?: string;
  loading?: 'eager' | 'lazy';
  onLoadError?: () => void;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  uid,
  handle,
  name,
  src,
  alt,
  sizeClass = 'w-10 h-10',
  className = '',
  imgClassName = '',
  iconClassName = 'w-1/2 h-1/2',
  isOnline = false,
  showOnlineDot = false,
  onlineDotClassName = 'w-2.5 h-2.5 -bottom-0.5 -right-0.5',
  loading = 'lazy',
  onLoadError,
  onClick,
}) => {
  const [tick, setTick] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const retriedUidRef = React.useRef<string>('');

  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    listeners.add(bump);
    const unsubRegistry = subscribeAvatarRegistry(bump);
    return () => {
      listeners.delete(bump);
      unsubRegistry();
    };
  }, []);

  const resolution = useMemo(() => {
    const cleanUid = String(uid || '').trim();
    if (cleanUid) {
      return getResolvedAvatarFromRegistry(cleanUid, src);
    }
    const handleKey = normalizeHandleKey(handle);
    if (handleKey) {
      const override = handleAvatarOverrides.get(handleKey);
      if (override) {
        return { url: override.url, shouldFetch: false };
      }
    }
    return { url: sanitizeAvatarUrl(src), shouldFetch: false };
    // `tick` triggers recomputation when Firestore or local uploads update an avatar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, handle, src, tick]);

  useEffect(() => {
    if (resolution.shouldFetch && uid) {
      requestUserAvatarFromFirestore(uid);
    }
  }, [resolution.shouldFetch, uid]);

  useEffect(() => {
    retriedUidRef.current = '';
  }, [uid]);

  useEffect(() => {
    setImgFailed(false);
  }, [resolution.url, uid]);

  const handleImageError = () => {
    const cleanUid = String(uid || '').trim();
    if (cleanUid && retriedUidRef.current !== cleanUid) {
      retriedUidRef.current = cleanUid;
      requestUserAvatarFromFirestore(cleanUid, { force: true });
    }
    setImgFailed(true);
    onLoadError?.();
  };

  const displayAlt = alt || name || handle || 'User avatar';
  const showImage = Boolean(resolution.url) && !imgFailed;

  return (
    <div
      onClick={onClick}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full select-none ${sizeClass} ${className}`}
    >
      {showImage ? (
        <img
          src={resolution.url}
          alt={displayAlt}
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={handleImageError}
          className={`h-full w-full rounded-full object-cover ${imgClassName}`}
        />
      ) : (
        <div
          role="img"
          aria-label={displayAlt}
          className={`flex h-full w-full items-center justify-center rounded-full bg-zinc-800/95 text-zinc-400 border border-white/10 ${imgClassName}`}
        >
          <User className={`${iconClassName} shrink-0`} aria-hidden="true" />
        </div>
      )}
      {showOnlineDot && (
        <span
          title={isOnline ? 'Online' : 'Offline'}
          className={`absolute rounded-full border-2 border-[#050507] ${
            isOnline ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]' : 'bg-zinc-600'
          } ${onlineDotClassName}`}
        />
      )}
    </div>
  );
};
