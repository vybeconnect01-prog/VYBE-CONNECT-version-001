import React, { useEffect, useMemo, useState } from 'react';

interface AvatarOverride {
  url: string;
  version: number;
}

const avatarOverrides = new Map<string, AvatarOverride>();
const listeners = new Set<() => void>();

function normalizeHandleKey(handle?: string | null): string | null {
  const cleaned = String(handle || '').trim().replace(/^@+/, '').toLowerCase();
  return cleaned ? `handle:${cleaned}` : null;
}

function normalizeUidKey(uid?: string | null): string | null {
  const cleaned = String(uid || '').trim();
  return cleaned ? `uid:${cleaned}` : null;
}

export function appendAvatarCacheBuster(url: string, version?: number): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  if (!version) return trimmed;
  try {
    const hasQuery = trimmed.includes('?');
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
  if (!trimmed) return;
  const version = Date.now();
  const bustedUrl = appendAvatarCacheBuster(trimmed, version);
  const entry: AvatarOverride = { url: bustedUrl, version };

  const uidKey = normalizeUidKey(identity.uid);
  const handleKey = normalizeHandleKey(identity.handle);
  if (uidKey) avatarOverrides.set(uidKey, entry);
  if (handleKey) avatarOverrides.set(handleKey, entry);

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
  const uidKey = normalizeUidKey(identity.uid);
  const handleKey = normalizeHandleKey(identity.handle);
  const override = (uidKey ? avatarOverrides.get(uidKey) : undefined) || (handleKey ? avatarOverrides.get(handleKey) : undefined);
  if (override?.url) return override.url;
  return String(fallbackUrl || '').trim();
}

function getInitials(name?: string | null, handle?: string | null): string {
  const source = String(name || handle || 'VC').replace(/^@+/, '').trim();
  if (!source) return 'VC';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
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
  isOnline?: boolean;
  showOnlineDot?: boolean;
  onlineDotClassName?: string;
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
  isOnline = false,
  showOnlineDot = false,
  onlineDotClassName = 'w-2.5 h-2.5 -bottom-0.5 -right-0.5',
  onClick,
}) => {
  const [, setTick] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, []);

  const resolvedUrl = useMemo(
    () => getReactiveAvatarUrl({ uid, handle }, src),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, handle, src, listeners.size]
  );

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  const initials = useMemo(() => getInitials(name, handle), [name, handle]);
  const displayAlt = alt || name || handle || 'User avatar';

  return (
    <div
      onClick={onClick}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full select-none ${sizeClass} ${className}`}
    >
      {resolvedUrl && !imgFailed ? (
        <img
          src={resolvedUrl}
          alt={displayAlt}
          onError={() => setImgFailed(true)}
          className={`h-full w-full rounded-full object-cover ${imgClassName}`}
        />
      ) : (
        <div
          aria-label={displayAlt}
          className={`flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-slate-800 via-slate-900 to-cyan-950 font-bold text-cyan-300 border border-white/10 text-[0.75em] ${imgClassName}`}
        >
          {initials}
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
