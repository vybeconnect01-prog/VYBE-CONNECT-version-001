export type VideoUrlKind =
  | 'direct_firebase'
  | 'direct_same_origin'
  | 'direct_private'
  | 'direct_https'
  | 'external_webpage'
  | 'expired_blob'
  | 'missing'
  | 'invalid';

export interface VideoUrlClassification {
  playable: boolean;
  kind: VideoUrlKind;
  reason?: string;
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|ogv|ogg)(?:$|[?#])/i;

const EXTERNAL_WEBPAGE_HOST_PATTERNS: RegExp[] = [
  /(^|\.)tiktok\.com$/i,
  /(^|\.)vm\.tiktok\.com$/i,
  /(^|\.)vt\.tiktok\.com$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)instagr\.am$/i,
  /(^|\.)youtube\.com$/i,
  /(^|\.)youtu\.be$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)fb\.watch$/i,
  /(^|\.)fb\.com$/i,
  /(^|\.)twitter\.com$/i,
  /(^|\.)x\.com$/i,
  /(^|\.)threads\.net$/i,
  /(^|\.)snapchat\.com$/i,
  /(^|\.)vimeo\.com$/i,
  /(^|\.)dailymotion\.com$/i,
  /(^|\.)reddit\.com$/i,
];

const FIREBASE_STORAGE_HOST_RE =
  /^(?:firebasestorage\.googleapis\.com|storage\.googleapis\.com|[a-z0-9-]+\.firebasestorage\.app)$/i;

/**
 * Distinguishes directly playable video file/stream URLs (Firebase Storage download URLs,
 * same-origin /uploads and /api/media streams, direct HTTPS video files) from external
 * social-media sharing webpages (TikTok, Instagram, YouTube, etc.) or expired blob links.
 */
export function classifyVideoUrl(
  rawUrl?: string | null,
  storagePath?: string | null
): VideoUrlClassification {
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  const hasFirebaseStoragePath = Boolean(
    storagePath &&
      (storagePath.startsWith('vybe-uploads/') || storagePath.startsWith('vybe-chat/'))
  );

  if (!url) {
    if (hasFirebaseStoragePath) {
      return { playable: true, kind: 'direct_firebase' };
    }
    return {
      playable: false,
      kind: 'missing',
      reason: 'Video file is unavailable or was removed from storage.',
    };
  }

  if (url.startsWith('blob:')) {
    return {
      playable: false,
      kind: 'expired_blob',
      reason: 'This video was saved with an expired temporary link and needs to be re-uploaded.',
    };
  }

  if (/^(javascript|vbscript|file):/i.test(url) || /^data:(?!video\/)/i.test(url)) {
    return {
      playable: false,
      kind: 'invalid',
      reason: 'This video link uses an unsupported address format.',
    };
  }

  if (url.startsWith('/api/media/private/')) {
    return { playable: true, kind: 'direct_private' };
  }

  if (url.startsWith('/uploads/') || url.startsWith('/api/media/')) {
    return { playable: true, kind: 'direct_same_origin' };
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      playable: false,
      kind: 'invalid',
      reason: 'This video URL is malformed and cannot be played.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      playable: false,
      kind: 'invalid',
      reason: 'Only secure HTTP/HTTPS video streams can be played.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isFirebaseHost = FIREBASE_STORAGE_HOST_RE.test(host);
  if (isFirebaseHost) {
    return { playable: true, kind: 'direct_firebase' };
  }

  const hasDirectVideoExt = DIRECT_VIDEO_EXT_RE.test(`${parsed.pathname}${parsed.search}`);
  const isExternalShareHost = EXTERNAL_WEBPAGE_HOST_PATTERNS.some((re) => re.test(host));
  if (isExternalShareHost && !hasDirectVideoExt) {
    return {
      playable: false,
      kind: 'external_webpage',
      reason:
        'This post links to an external webpage instead of a direct video file. Please upload the video directly to play it in the feed.',
    };
  }

  if (hasDirectVideoExt) {
    return { playable: true, kind: 'direct_https' };
  }

  // Known non-media HTML pages (e.g. paths ending in .html/.htm/.php) must never hang a <video> spinner
  if (/\.(html?|php|aspx?|jsp)(?:$|[?#])/i.test(parsed.pathname)) {
    return {
      playable: false,
      kind: 'external_webpage',
      reason: 'This link points to a webpage rather than a directly playable video file.',
    };
  }

  // Allow other HTTPS streams cautiously (the watchdog timeout will catch non-video responses cleanly)
  return { playable: true, kind: 'direct_https' };
}

export function isDirectlyPlayableVideoUrl(rawUrl?: string | null, storagePath?: string | null): boolean {
  return classifyVideoUrl(rawUrl, storagePath).playable;
}
