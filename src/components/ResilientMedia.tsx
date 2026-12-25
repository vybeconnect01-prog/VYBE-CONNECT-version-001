import React, { useEffect, useState } from 'react';
import { Film, ImageOff } from 'lucide-react';
import { resolveFirebaseStorageDownloadUrl } from '../lib/mediaUpload';
import { isDirectlyPlayableVideoUrl } from '../utils/videoUrl';

interface ResilientPostMediaProps {
  mediaUrl?: string;
  posterUrl?: string;
  mediaType?: 'image' | 'video';
  storagePath?: string;
  videoStatus?: 'processing' | 'ready' | 'failed';
  alt: string;
  className?: string;
  fallbackIconClassName?: string;
  preferVideoElement?: boolean;
}

function isPublicRenderableUrl(url?: string): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('/api/media/private/')) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('data:image/')
  );
}

/**
 * Lightweight resilient media preview for grid cards (Profile, Creator Profile, Insights,
 * Recommendations, Sounds Discover). Prevents broken boxes, avoids wasteful video decoders
 * when a poster exists, skips blob:/private URLs, and attempts one Firebase Storage URL
 * refresh if storagePath is present.
 */
export const ResilientPostMedia = React.memo(function ResilientPostMedia({
  mediaUrl,
  posterUrl,
  mediaType,
  storagePath,
  videoStatus,
  alt,
  className = 'absolute inset-0 w-full h-full object-cover pointer-events-none',
  fallbackIconClassName = 'w-5 h-5 text-white/40',
  preferVideoElement = false,
}: ResilientPostMediaProps) {
  const safePoster = isPublicRenderableUrl(posterUrl) ? posterUrl : undefined;
  const safeMedia = isPublicRenderableUrl(mediaUrl)
    ? mediaType === 'video'
      ? isDirectlyPlayableVideoUrl(mediaUrl, storagePath)
        ? mediaUrl
        : undefined
      : mediaUrl
    : undefined;

  const [resolvedUrl, setResolvedUrl] = useState<string | undefined>(() => {
    if (mediaType === 'video') {
      if (safePoster) return safePoster;
      if (videoStatus === 'failed') return undefined;
      return safeMedia;
    }
    return safeMedia || safePoster;
  });
  const [renderAsVideo, setRenderAsVideo] = useState<boolean>(
    () => Boolean(mediaType === 'video' && !safePoster && safeMedia && videoStatus !== 'failed')
  );
  const [attemptedRecovery, setAttemptedRecovery] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setAttemptedRecovery(false);
    if (mediaType === 'video') {
      if (safePoster && !preferVideoElement) {
        setResolvedUrl(safePoster);
        setRenderAsVideo(false);
      } else if (safeMedia && videoStatus !== 'failed') {
        setResolvedUrl(safeMedia);
        setRenderAsVideo(true);
      } else if (safePoster) {
        setResolvedUrl(safePoster);
        setRenderAsVideo(false);
      } else {
        setResolvedUrl(undefined);
        setRenderAsVideo(false);
      }
    } else {
      setResolvedUrl(safeMedia || safePoster);
      setRenderAsVideo(false);
    }
  }, [mediaType, safeMedia, safePoster, videoStatus, preferVideoElement]);

  const handleError = () => {
    // If poster failed on a video, try direct video element once if video is marked ready
    if (mediaType === 'video' && !renderAsVideo && safeMedia && videoStatus !== 'failed' && resolvedUrl === safePoster) {
      setResolvedUrl(safeMedia);
      setRenderAsVideo(true);
      return;
    }
    // Attempt one Firebase Storage URL refresh when storagePath exists
    if (!attemptedRecovery && storagePath && storagePath.startsWith('vybe-uploads/')) {
      setAttemptedRecovery(true);
      void resolveFirebaseStorageDownloadUrl(storagePath).then((refreshed) => {
        if (refreshed && refreshed !== resolvedUrl) {
          setResolvedUrl(refreshed);
          setRenderAsVideo(mediaType === 'video');
          setFailed(false);
        } else {
          setFailed(true);
        }
      });
      return;
    }
    setFailed(true);
  };

  if (failed || !resolvedUrl) {
    return (
      <div
        aria-hidden="true"
        className="absolute inset-0 w-full h-full flex items-center justify-center bg-black/30 pointer-events-none"
      >
        {mediaType === 'video' ? (
          <Film className={fallbackIconClassName} />
        ) : (
          <ImageOff className={fallbackIconClassName} />
        )}
      </div>
    );
  }

  if (renderAsVideo) {
    return (
      <video
        src={resolvedUrl}
        poster={safePoster}
        muted
        playsInline
        disablePictureInPicture
        disableRemotePlayback
        controlsList="nodownload noplaybackrate noremoteplayback"
        preload="metadata"
        draggable={false}
        onError={handleError}
        className={className}
      />
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={handleError}
      className={className}
    />
  );
});
