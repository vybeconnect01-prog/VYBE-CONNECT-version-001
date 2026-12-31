import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from './firebase';
import {
  ConcreteVideoQualityTier,
  VideoRendition,
  detectQualityTierFromDimensions,
  sanitizeVideoRenditions,
} from '../utils/videoQuality';

export const MAX_CHAT_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_SERVER_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_VIDEO_UPLOAD_BYTES = 500 * 1024 * 1024;
const FIREBASE_STORAGE_ENABLED =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_STORAGE_ENABLED) !== 'false';
const FIREBASE_STALL_TIMEOUT_MS = 45_000;

export type MediaUploadStage =
  | 'idle'
  | 'preparing'
  | 'uploading'
  | 'processing'
  | 'verifying'
  | 'ready'
  | 'error';

export type MediaUploadFolder =
  | 'videos'
  | 'images'
  | 'avatars'
  | 'covers'
  | 'thumbnails'
  | 'audio'
  | 'artwork'
  | 'models3d'
  | 'documents';

const BLOCKED_ATTACHMENT_EXTS = new Set([
  '.html',
  '.htm',
  '.svg',
  '.js',
  '.mjs',
  '.cjs',
  '.php',
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.apk',
  '.dmg',
  '.dll',
]);

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif']);
const ALLOWED_VIDEO_EXTS = new Set([
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.3gp',
  '.3g2',
  '.mkv',
  '.ogv',
  '.avi',
  '.ts',
  '.mpeg',
  '.mpg',
]);
const ALLOWED_AUDIO_EXTS = new Set([
  '.webm',
  '.weba',
  '.m4a',
  '.mp4',
  '.ogg',
  '.oga',
  '.mp3',
  '.wav',
  '.aac',
  '.opus',
  '.flac',
]);
const ALLOWED_DOC_EXTS = new Set([
  '.pdf',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.zip',
]);

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
]);

const EXT_FALLBACK_MIMES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.3gp': 'video/3gpp',
  '.3g2': 'video/3gpp2',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/opus',
  '.flac': 'audio/flac',
};

export function getFileExtension(fileName?: string): string {
  if (!fileName) return '';
  const clean = fileName.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx) : '';
}

export function isAudioFileNameOrMime(mimeType?: string, fileName?: string): boolean {
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (cleanMime.startsWith('audio/')) return true;
  const ext = getFileExtension(fileName);
  return ALLOWED_AUDIO_EXTS.has(ext) && ext !== '.mp4' && ext !== '.webm';
}

export function classifyStudioMedia(
  file: File | Blob,
  fileName?: string
): { kind: 'video' | 'photo' | 'unsupported'; mimeType: string; error?: string } {
  const rawMime = (file.type || '').split(';')[0].trim().toLowerCase();
  const ext = getFileExtension(fileName || (file instanceof File ? file.name : ''));

  if (file.size <= 0) {
    return { kind: 'unsupported', mimeType: rawMime, error: 'Selected file is empty (0 bytes).' };
  }
  if (ext && BLOCKED_ATTACHMENT_EXTS.has(ext)) {
    return {
      kind: 'unsupported',
      mimeType: rawMime,
      error: `File format ${ext} is not supported.`,
    };
  }
  if (rawMime.startsWith('video/') || ALLOWED_VIDEO_EXTS.has(ext)) {
    return {
      kind: 'video',
      mimeType:
        rawMime && rawMime !== 'application/octet-stream'
          ? rawMime
          : EXT_FALLBACK_MIMES[ext] || 'video/mp4',
    };
  }
  if ((rawMime.startsWith('image/') && rawMime !== 'image/svg+xml') || ALLOWED_IMAGE_EXTS.has(ext)) {
    return {
      kind: 'photo',
      mimeType:
        rawMime && rawMime !== 'application/octet-stream'
          ? rawMime
          : EXT_FALLBACK_MIMES[ext] || 'image/jpeg',
    };
  }
  return {
    kind: 'unsupported',
    mimeType: rawMime,
    error: 'Please choose an MP4, MOV, WebM, 3GP video or JPG, PNG, WebP photo.',
  };
}

export function classifyChatAttachment(
  file: File | Blob,
  fileName?: string
): {
  valid: boolean;
  kind: 'image' | 'video' | 'voice' | 'file';
  error?: string;
} {
  const mime = (file.type || '').split(';')[0].trim().toLowerCase();
  const ext = getFileExtension(fileName || (file instanceof File ? file.name : ''));

  if (file.size <= 0) {
    return { valid: false, kind: 'file', error: 'Selected file is empty.' };
  }
  if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
    return {
      valid: false,
      kind: 'file',
      error: 'File exceeds the 25 MB maximum upload limit.',
    };
  }
  if (ext && BLOCKED_ATTACHMENT_EXTS.has(ext)) {
    return {
      valid: false,
      kind: 'file',
      error: `File type ${ext} is blocked for security reasons.`,
    };
  }
  if (mime === 'image/svg+xml' || mime === 'text/html' || mime === 'application/javascript') {
    return {
      valid: false,
      kind: 'file',
      error: `MIME type ${mime} is blocked for security reasons.`,
    };
  }

  if (mime.startsWith('image/') && mime !== 'image/svg+xml') {
    return { valid: true, kind: 'image' };
  }
  if (mime.startsWith('audio/')) {
    return { valid: true, kind: 'voice' };
  }
  if (mime.startsWith('video/')) {
    return { valid: true, kind: 'video' };
  }
  if (ALLOWED_DOC_MIMES.has(mime)) {
    return { valid: true, kind: 'file' };
  }

  if (ALLOWED_IMAGE_EXTS.has(ext)) {
    return { valid: true, kind: 'image' };
  }
  if (ALLOWED_VIDEO_EXTS.has(ext)) {
    return { valid: true, kind: 'video' };
  }
  if (ALLOWED_AUDIO_EXTS.has(ext)) {
    return { valid: true, kind: 'voice' };
  }
  if (ALLOWED_DOC_EXTS.has(ext)) {
    return { valid: true, kind: 'file' };
  }

  return {
    valid: false,
    kind: 'file',
    error:
      'Unsupported file format. Supported: JPG, PNG, WebP, MP4, WebM, MOV, MP3/M4A/OGG, PDF, Office docs, TXT, CSV, ZIP.',
  };
}

export function formatFileSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface MediaUploadResult {
  url: string;
  verifiedPlaybackUrl?: string;
  mediaId?: string;
  storagePath?: string;
  originalStoragePath?: string;
  posterUrl?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  maxQuality?: ConcreteVideoQualityTier;
  renditions?: VideoRendition[];
  videoCodec?: string;
  audioCodec?: string;
  transcoded?: boolean;
  deduplicated?: boolean;
  videoStatus?: 'processing' | 'ready' | 'failed';
  sha256?: string;
  storageProvider?: string;
  privateEncrypted?: boolean;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  storageBacked: boolean;
}

export async function computeSha256Hex(file: Blob): Promise<string | undefined> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return undefined;
  try {
    if (file.size > 48 * 1024 * 1024) return undefined;
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return undefined;
  }
}

export async function compressImageFile(
  file: File | Blob,
  options?: {
    maxWidth?: number;
    maxHeight?: number;
    quality?: number;
    fileName?: string;
  }
): Promise<{ file: File | Blob; fileName: string; width?: number; height?: number }> {
  const originalName =
    options?.fileName || (file instanceof File ? file.name : 'image.jpg') || 'image.jpg';
  const rawMime = (file.type || '').split(';')[0].trim().toLowerCase();
  if (
    typeof document === 'undefined' ||
    rawMime === 'image/gif' ||
    rawMime === 'image/svg+xml' ||
    file.size < 90 * 1024
  ) {
    return { file, fileName: originalName };
  }

  const maxWidth = options?.maxWidth ?? 1280;
  const maxHeight = options?.maxHeight ?? 1920;
  const quality = options?.quality ?? 0.84;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load error'));
      el.src = objectUrl;
    });
    const ratio = Math.min(1, maxWidth / (img.naturalWidth || maxWidth), maxHeight / (img.naturalHeight || maxHeight));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, fileName: originalName, width: img.naturalWidth, height: img.naturalHeight };
    }
    ctx.drawImage(img, 0, 0, width, height);

    const outBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
    });
    if (!outBlob || outBlob.size === 0 || outBlob.size >= file.size * 0.96) {
      return { file, fileName: originalName, width: img.naturalWidth, height: img.naturalHeight };
    }
    const cleanOutName = originalName.replace(/\.[^.]+$/, '') + '.jpg';
    const compressed =
      typeof File !== 'undefined'
        ? new File([outBlob], cleanOutName, { type: 'image/jpeg' })
        : outBlob;
    return { file: compressed, fileName: cleanOutName, width, height };
  } catch {
    return { file, fileName: originalName };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function requestPrivateMediaStreamUrl(
  privateUrl: string,
  getAuthToken?: () => Promise<string | null>
): Promise<string | null> {
  if (!privateUrl || !privateUrl.startsWith('/api/media/private/')) return null;
  if (!getAuthToken) return null;
  const token = await getAuthToken().catch(() => null);
  if (!token) return null;
  try {
    const cleanPath = privateUrl.split('?')[0];
    const res = await fetch('/api/media/stream-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ url: cleanPath }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { url?: string };
    return typeof data.url === 'string' && data.url.startsWith('/api/media/private/')
      ? data.url
      : null;
  } catch {
    return null;
  }
}

export async function verifyUploadedVideoUrl(
  url: string,
  options?: {
    isPrivate?: boolean;
    verifiedPlaybackUrl?: string;
    getAuthToken?: () => Promise<string | null>;
  }
): Promise<{
  ok: boolean;
  playableUrl?: string;
  contentType?: string;
  sizeBytes?: number;
  supportsRange?: boolean;
  error?: string;
}> {
  if (!url || url.startsWith('blob:') || url.startsWith('javascript:')) {
    return { ok: false, error: 'Video URL is temporary or invalid (must be stored permanently).' };
  }
  let targetUrl = options?.verifiedPlaybackUrl || url;
  if ((options?.isPrivate || targetUrl.startsWith('/api/media/private/')) && !targetUrl.includes('?st=')) {
    const signed = await requestPrivateMediaStreamUrl(targetUrl, options?.getAuthToken);
    if (!signed) {
      return { ok: false, error: 'Could not obtain authorized stream URL to verify private video.' };
    }
    targetUrl = signed;
  }

  // External permanent Firebase Storage HTTPS URLs don't always allow browser fetch Range CORS probes unless bucket CORS is set;
  // verify cleanly via fetch HEAD/Range if same-origin or treat verified downloadURL from Firebase Storage as reachable.
  const isRemoteHttps = /^https:\/\//i.test(targetUrl);
  try {
    const sep = targetUrl.includes('?') ? '&' : '?';
    const probeUrl = `${targetUrl}${sep}_v=${Date.now()}`;
    const res = await fetch(probeUrl, {
      method: 'GET',
      headers: { Range: 'bytes=0-15' },
      cache: 'no-store',
    });
    if (res.status !== 200 && res.status !== 206) {
      return {
        ok: false,
        error: `Uploaded video playback verification failed (HTTP ${res.status}).`,
      };
    }
    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (contentType && !contentType.startsWith('video/') && !contentType.startsWith('application/octet-stream')) {
      return {
        ok: false,
        error: `Storage returned unexpected content type (${contentType || 'unknown'}) instead of video/mp4.`,
      };
    }
    const acceptRanges = (res.headers.get('accept-ranges') || '').toLowerCase();
    const contentRange = res.headers.get('content-range') || '';
    const totalMatch = /\/(\d+)$/.exec(contentRange);
    const contentLength = Number(res.headers.get('content-length') || 0);
    const sizeBytes = totalMatch ? Number(totalMatch[1]) : contentLength;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) {
      return { ok: false, error: 'Uploaded video returned 0 bytes during playback check.' };
    }
    return {
      ok: true,
      playableUrl: targetUrl,
      contentType: contentType || 'video/mp4',
      sizeBytes: Number.isFinite(sizeBytes) && sizeBytes > 0 ? sizeBytes : buf.byteLength,
      supportsRange: res.status === 206 || acceptRanges.includes('bytes'),
    };
  } catch {
    if (isRemoteHttps) {
      // Remote Firebase Storage signed token URL may reject CORS fetch while <video> element streams fine.
      return { ok: true, playableUrl: targetUrl, contentType: 'video/mp4', supportsRange: true };
    }
    return { ok: false, error: 'Network error verifying uploaded video playback stream.' };
  }
}

export async function extractVideoPoster(fileOrUrl: File | Blob): Promise<{
  posterUrl?: string;
  posterBlob?: Blob;
  durationSec?: number;
  width?: number;
  height?: number;
}> {
  if (typeof document === 'undefined') return {};
  const objectUrl = URL.createObjectURL(fileOrUrl);
  const video = document.createElement('video');
  try {
    const result = await new Promise<{
      posterUrl?: string;
      posterBlob?: Blob;
      durationSec?: number;
      width?: number;
      height?: number;
    }>((resolve) => {
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.src = objectUrl;

      const timeout = window.setTimeout(() => {
        resolve({
          durationSec:
            Number.isFinite(video.duration) && video.duration > 0
              ? Math.round(video.duration)
              : undefined,
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
        });
      }, 2800);

      const cleanup = () => window.clearTimeout(timeout);

      video.onloadeddata = () => {
        const seekTarget =
          video.duration && Number.isFinite(video.duration)
            ? Math.min(0.4, video.duration * 0.25)
            : 0.2;
        try {
          video.currentTime = seekTarget;
        } catch {
          cleanup();
          resolve({
            durationSec: Math.round(video.duration || 0),
            width: video.videoWidth || undefined,
            height: video.videoHeight || undefined,
          });
        }
      };

      video.onseeked = () => {
        try {
          const w = Math.min(540, video.videoWidth || 360);
          const h = Math.round((w * (video.videoHeight || 640)) / (video.videoWidth || 360));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const posterUrl = canvas.toDataURL('image/jpeg', 0.8);
            canvas.toBlob(
              (posterBlob) => {
                cleanup();
                resolve({
                  posterUrl,
                  posterBlob: posterBlob || undefined,
                  durationSec: Number.isFinite(video.duration)
                    ? Math.round(video.duration)
                    : undefined,
                  width: video.videoWidth || undefined,
                  height: video.videoHeight || undefined,
                });
              },
              'image/jpeg',
              0.8
            );
            return;
          }
        } catch {
          // Canvas tainted or unavailable
        }
        cleanup();
        resolve({
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
        });
      };

      video.onerror = () => {
        cleanup();
        resolve({});
      };
    });
    return result;
  } finally {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore decoder cleanup error
    }
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressImageToDataUrl(
  file: File,
  maxWidth = 960,
  quality = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(typeof reader.result === 'string' ? reader.result : '');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Image load error'));
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });
}

export function resolveCacheControlForFolder(
  folder?: MediaUploadFolder,
  visibility: 'public' | 'private' = 'public'
): string {
  if (visibility === 'private' || folder === 'documents') {
    return 'private, max-age=0, no-store';
  }
  return 'public, max-age=31536000, immutable';
}

async function uploadFileResumableToFirebase(params: {
  file: File | Blob;
  objectPath: string;
  contentType: string;
  folder?: MediaUploadFolder;
  visibility?: 'public' | 'private';
  onProgress?: (pct: number) => void;
  progressBase?: number;
  progressSpan?: number;
}): Promise<{ url: string; storagePath: string }> {
  const {
    file,
    objectPath,
    contentType,
    folder,
    visibility = 'public',
    onProgress,
    progressBase = 16,
    progressSpan = 72,
  } = params;

  const storageRef = ref(storage, objectPath);
  const cleanContentType = (contentType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  const url = await new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, file, {
      contentType: cleanContentType || 'application/octet-stream',
      cacheControl: resolveCacheControlForFolder(folder, visibility),
    });

    let lastBytes = -1;
    let stallTimer: number | null = null;
    const resetStallTimer = () => {
      if (stallTimer !== null) window.clearTimeout(stallTimer);
      stallTimer = window.setTimeout(() => {
        try {
          task.cancel();
        } catch {
          // ignore cancel race
        }
        reject(new Error('Cloud upload stalled due to network inactivity. Please retry.'));
      }, FIREBASE_STALL_TIMEOUT_MS);
    };
    resetStallTimer();

    task.on(
      'state_changed',
      (snap) => {
        if (snap.bytesTransferred !== lastBytes) {
          lastBytes = snap.bytesTransferred;
          resetStallTimer();
        }
        const ratio = snap.totalBytes > 0 ? snap.bytesTransferred / snap.totalBytes : 0.4;
        const pct = Math.round(progressBase + ratio * progressSpan);
        onProgress?.(Math.min(progressBase + progressSpan, pct));
      },
      (err) => {
        if (stallTimer !== null) window.clearTimeout(stallTimer);
        reject(err);
      },
      async () => {
        if (stallTimer !== null) window.clearTimeout(stallTimer);
        try {
          const dl = await getDownloadURL(task.snapshot.ref);
          resolve(dl);
        } catch (e) {
          reject(e);
        }
      }
    );
  });

  return { url, storagePath: objectPath };
}

async function uploadToServerMediaEndpoint(params: {
  file: File | Blob;
  fileName?: string;
  token: string;
  visibility?: 'public' | 'private';
  threadId?: string;
  recipientHandle?: string;
  e2eeEncrypted?: boolean;
  isVideo?: boolean;
  onProgress?: (pct: number) => void;
  onStage?: (stage: MediaUploadStage) => void;
}): Promise<{
  ok: boolean;
  mediaId?: string;
  url?: string;
  verifiedPlaybackUrl?: string;
  storagePath?: string;
  originalStoragePath?: string;
  posterUrl?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  durationSec?: number;
  width?: number;
  height?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  maxQuality?: ConcreteVideoQualityTier;
  renditions?: VideoRendition[];
  videoCodec?: string;
  audioCodec?: string;
  transcoded?: boolean;
  deduplicated?: boolean;
  videoStatus?: 'processing' | 'ready' | 'failed';
  sha256?: string;
  storageProvider?: string;
  privateEncrypted?: boolean;
  storageBacked?: boolean;
  error?: string;
  status?: number;
}> {
  const {
    file,
    fileName,
    token,
    visibility,
    threadId,
    recipientHandle,
    e2eeEncrypted,
    isVideo,
    onProgress,
    onStage,
  } = params;
  if (typeof XMLHttpRequest === 'undefined') {
    return { ok: false, error: 'Upload transport unavailable in this environment.' };
  }

  return new Promise((resolve) => {
    try {
      const ext = getFileExtension(fileName || (file instanceof File ? file.name : ''));
      const resolvedMime =
        (file.type && file.type !== 'application/octet-stream' ? file.type : '') ||
        EXT_FALLBACK_MIMES[ext] ||
        'application/octet-stream';
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/media/upload', true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Content-Type', resolvedMime);
      if (fileName) {
        xhr.setRequestHeader(
          'X-File-Name',
          fileName.replace(/[^a-zA-Z0-9._\-() ]/g, '_').slice(0, 120)
        );
      }
      if (visibility) {
        xhr.setRequestHeader('X-Media-Visibility', visibility);
      }
      if (threadId) {
        xhr.setRequestHeader('X-Thread-Id', threadId.slice(0, 80));
      }
      if (recipientHandle) {
        xhr.setRequestHeader('X-Recipient-Handle', recipientHandle.slice(0, 60));
      }
      if (e2eeEncrypted) {
        xhr.setRequestHeader('X-E2EE-Encrypted', 'true');
      }

      onStage?.('uploading');
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const ceiling = isVideo ? 78 : 94;
          const pct = Math.round(15 + (ev.loaded / ev.total) * (ceiling - 15));
          onProgress?.(Math.min(ceiling, pct));
        }
      };

      xhr.upload.onload = () => {
        if (isVideo) {
          onStage?.('processing');
          onProgress?.(84);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as {
              mediaId?: string;
              url?: string;
              verifiedPlaybackUrl?: string;
              storagePath?: string;
              originalStoragePath?: string;
              posterUrl?: string;
              fileName?: string;
              mimeType?: string;
              sizeBytes?: number;
              durationSec?: number;
              width?: number;
              height?: number;
              sourceWidth?: number;
              sourceHeight?: number;
              maxQuality?: ConcreteVideoQualityTier;
              renditions?: VideoRendition[];
              videoCodec?: string;
              audioCodec?: string;
              transcoded?: boolean;
              deduplicated?: boolean;
              videoStatus?: 'processing' | 'ready' | 'failed';
              sha256?: string;
              storageProvider?: string;
              privateEncrypted?: boolean;
              storageBacked?: boolean;
            };
            if (parsed.url && !parsed.url.startsWith('blob:') && parsed.storageBacked !== false) {
              onProgress?.(isVideo ? 92 : 100);
              const sw = parsed.sourceWidth ?? parsed.width;
              const sh = parsed.sourceHeight ?? parsed.height;
              const cleanRenditions = sanitizeVideoRenditions(parsed.renditions, sw, sh);
              resolve({
                ok: true,
                mediaId: parsed.mediaId,
                url: parsed.url,
                verifiedPlaybackUrl: parsed.verifiedPlaybackUrl || parsed.url,
                storagePath: parsed.storagePath,
                originalStoragePath: parsed.originalStoragePath,
                posterUrl: parsed.posterUrl,
                fileName: parsed.fileName || fileName,
                mimeType: parsed.mimeType || file.type || 'application/octet-stream',
                sizeBytes: parsed.sizeBytes ?? file.size,
                durationSec: parsed.durationSec,
                width: parsed.width,
                height: parsed.height,
                sourceWidth: sw,
                sourceHeight: sh,
                maxQuality: detectQualityTierFromDimensions(sw, sh) ?? parsed.maxQuality,
                renditions: cleanRenditions.length > 0 ? cleanRenditions : undefined,
                videoCodec: parsed.videoCodec,
                audioCodec: parsed.audioCodec,
                transcoded: parsed.transcoded,
                deduplicated: parsed.deduplicated,
                videoStatus: parsed.videoStatus ?? 'ready',
                sha256: parsed.sha256,
                storageProvider: parsed.storageProvider || 'vybe_persistent_server',
                privateEncrypted: parsed.privateEncrypted,
                storageBacked: true,
              });
              return;
            }
          } catch {
            // invalid JSON
          }
        }
        let serverError = `Upload failed (HTTP ${xhr.status})`;
        try {
          const errJson = JSON.parse(xhr.responseText) as { error?: string };
          if (errJson?.error) serverError = errJson.error;
        } catch {
          // ignore
        }
        resolve({ ok: false, error: serverError, status: xhr.status });
      };

      xhr.onerror = () =>
        resolve({
          ok: false,
          error: 'Network error while uploading file. Please check your connection and retry.',
        });
      xhr.onabort = () =>
        resolve({ ok: false, error: 'Upload was interrupted before completing. Please retry.' });
      xhr.ontimeout = () =>
        resolve({
          ok: false,
          error: 'Upload or video conversion timed out. Try a shorter clip or retry.',
        });
      xhr.timeout = isVideo ? 180_000 : 60_000;
      xhr.send(file);
    } catch {
      resolve({ ok: false, error: 'Could not initialize file upload.' });
    }
  });
}

async function registerCloudAssetOnServer(
  token: string,
  payload: {
    url: string;
    storagePath: string;
    posterUrl?: string;
    posterStoragePath?: string;
    kind: 'video' | 'image' | 'audio' | 'file';
    visibility: 'public' | 'private';
    category: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    sha256?: string;
    durationSec?: number;
    width?: number;
    height?: number;
    sourceWidth?: number;
    sourceHeight?: number;
    maxQuality?: ConcreteVideoQualityTier;
  }
): Promise<{ mediaId?: string; maxQuality?: ConcreteVideoQualityTier } | null> {
  try {
    const res = await fetch('/api/media/register-cloud', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return (await res.json()) as { mediaId?: string; maxQuality?: ConcreteVideoQualityTier };
  } catch {
    return null;
  }
}

export async function uploadMediaWithFallback(params: {
  file: File | Blob;
  folder: MediaUploadFolder;
  uid: string | null;
  fileName?: string;
  authToken?: string | null;
  getAuthToken?: (options?: { forceRefresh?: boolean }) => Promise<string | null>;
  preferServerUpload?: boolean;
  requirePersistent?: boolean;
  throwOnServerError?: boolean;
  visibility?: 'public' | 'private';
  threadId?: string;
  recipientHandle?: string;
  e2eeEncrypted?: boolean;
  compressImage?: boolean;
  onProgress?: (pct: number) => void;
  onStage?: (stage: MediaUploadStage) => void;
}): Promise<MediaUploadResult> {
  const {
    file,
    folder,
    uid,
    fileName,
    authToken,
    getAuthToken,
    preferServerUpload = false,
    requirePersistent = false,
    throwOnServerError = false,
    visibility = 'public',
    threadId,
    recipientHandle,
    e2eeEncrypted,
    compressImage = true,
    onProgress,
    onStage,
  } = params;

  let workingFile: File | Blob = file;
  let workingName = fileName || (file instanceof File ? file.name : '') || `vybe_${Date.now()}`;
  const ext = getFileExtension(workingName);
  const isDocument = folder === 'documents';
  const isModel3d =
    folder === 'models3d' || Boolean(workingName && /\.(glb|gltf)$/i.test(workingName));
  const isAudio =
    folder === 'audio' || (!isModel3d && !isDocument && isAudioFileNameOrMime(file.type, workingName));
  const isVideo =
    !isModel3d &&
    !isDocument &&
    !isAudio &&
    !e2eeEncrypted &&
    (file.type.startsWith('video/') || ALLOWED_VIDEO_EXTS.has(ext) || folder === 'videos');
  const isImage =
    !isModel3d &&
    !isDocument &&
    !isAudio &&
    !isVideo &&
    !e2eeEncrypted &&
    (file.type.startsWith('image/') ||
      ALLOWED_IMAGE_EXTS.has(ext) ||
      folder === 'images' ||
      folder === 'avatars' ||
      folder === 'covers' ||
      folder === 'thumbnails' ||
      folder === 'artwork');

  if (workingFile.size <= 0) {
    onStage?.('error');
    throw new Error('Selected file is empty (0 bytes).');
  }

  const maxAllowedBytes = isVideo ? MAX_VIDEO_UPLOAD_BYTES : MAX_CHAT_ATTACHMENT_BYTES;
  if (workingFile.size > maxAllowedBytes) {
    onStage?.('error');
    const limitMb = Math.round(maxAllowedBytes / (1024 * 1024));
    throw new Error(
      isVideo
        ? `Video exceeds the ${limitMb} MB maximum upload limit.`
        : `File exceeds the ${limitMb} MB maximum upload limit.`
    );
  }

  onStage?.('preparing');
  onProgress?.(6);

  let compressedWidth: number | undefined;
  let compressedHeight: number | undefined;
  if (isImage && compressImage) {
    const maxW = folder === 'avatars' ? 512 : folder === 'covers' ? 1440 : 1280;
    const maxH = folder === 'avatars' ? 512 : folder === 'covers' ? 720 : 1920;
    const quality = folder === 'avatars' || folder === 'thumbnails' ? 0.82 : 0.85;
    const compressed = await compressImageFile(workingFile, {
      maxWidth: maxW,
      maxHeight: maxH,
      quality,
      fileName: workingName,
    });
    workingFile = compressed.file;
    workingName = compressed.fileName;
    compressedWidth = compressed.width;
    compressedHeight = compressed.height;
    onProgress?.(12);
  }

  let clientPosterUrl: string | undefined;
  let clientPosterBlob: Blob | undefined;
  let clientDurationSec: number | undefined;
  let clientWidth: number | undefined = compressedWidth;
  let clientHeight: number | undefined = compressedHeight;

  if (isVideo) {
    const meta = await extractVideoPoster(workingFile);
    clientPosterUrl = meta.posterUrl;
    clientPosterBlob = meta.posterBlob;
    clientDurationSec = meta.durationSec;
    clientWidth = meta.width;
    clientHeight = meta.height;
    onProgress?.(14);
  }

  const sha256 = await computeSha256Hex(workingFile);
  const rawFileMime = (workingFile.type || '').split(';')[0].trim().toLowerCase();
  const resolvedMime =
    (rawFileMime && rawFileMime !== 'application/octet-stream' ? rawFileMime : '') ||
    EXT_FALLBACK_MIMES[getFileExtension(workingName)] ||
    (isVideo ? 'video/mp4' : isImage ? 'image/jpeg' : isAudio ? 'audio/mpeg' : 'application/octet-stream');

  let resolvedToken =
    authToken || (getAuthToken ? await getAuthToken().catch(() => null) : null);
  if (!resolvedToken && uid && getAuthToken) {
    resolvedToken = await getAuthToken({ forceRefresh: true }).catch(() => null);
  }

  // 1) Primary enterprise durable storage: Firebase Storage Resumable Upload for public cloud media
  const useCloudPrimary =
    Boolean(uid) &&
    FIREBASE_STORAGE_ENABLED &&
    !preferServerUpload &&
    visibility !== 'private' &&
    !e2eeEncrypted;

  if (useCloudPrimary && uid) {
    const cleanName = (workingName || `vybe_${Date.now()}`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 72);
    const hashPrefix = sha256 ? `${sha256.slice(0, 10)}_` : '';
    const objectPath = `vybe-uploads/${folder}/${uid}/${Date.now()}_${hashPrefix}${cleanName}`;

    onStage?.('uploading');
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const mainUploaded = await uploadFileResumableToFirebase({
          file: workingFile,
          objectPath,
          contentType: resolvedMime,
          folder,
          visibility,
          onProgress,
          progressBase: 16,
          progressSpan: isVideo ? 72 : 80,
        });

        let permanentPosterUrl = clientPosterUrl;
        let posterStoragePath: string | undefined;
        if (isVideo && clientPosterBlob) {
          try {
            const thumbPath = `vybe-uploads/thumbnails/${uid}/${Date.now()}_${hashPrefix}poster.jpg`;
            const uploadedThumb = await uploadFileResumableToFirebase({
              file: clientPosterBlob,
              objectPath: thumbPath,
              contentType: 'image/jpeg',
              folder: 'thumbnails',
              visibility: 'public',
            });
            permanentPosterUrl = uploadedThumb.url;
            posterStoragePath = uploadedThumb.storagePath;
          } catch {
            // Non-fatal; keep client preview poster fallback if thumbnail upload skipped
          }
        }

        let mediaId: string | undefined;
        const detectedQuality = isVideo
          ? detectQualityTierFromDimensions(clientWidth, clientHeight)
          : undefined;
        if (resolvedToken) {
          const registered = await registerCloudAssetOnServer(resolvedToken, {
            url: mainUploaded.url,
            storagePath: mainUploaded.storagePath,
            posterUrl: permanentPosterUrl && permanentPosterUrl.startsWith('https://') ? permanentPosterUrl : undefined,
            posterStoragePath,
            kind: isVideo ? 'video' : isImage ? 'image' : isAudio ? 'audio' : 'file',
            visibility: 'public',
            category: folder,
            originalName: workingName,
            mimeType: resolvedMime,
            sizeBytes: workingFile.size,
            sha256,
            durationSec: clientDurationSec,
            width: clientWidth,
            height: clientHeight,
            sourceWidth: isVideo ? clientWidth : undefined,
            sourceHeight: isVideo ? clientHeight : undefined,
            maxQuality: detectedQuality,
          });
          mediaId = registered?.mediaId;
        }

        const originalRendition =
          isVideo && detectedQuality
            ? sanitizeVideoRenditions(
                [
                  {
                    quality: detectedQuality,
                    label: detectedQuality === '2160p' ? '2160p 4K' : detectedQuality,
                    url: mainUploaded.url,
                    width: clientWidth,
                    height: clientHeight,
                    sizeBytes: workingFile.size,
                    mimeType: resolvedMime,
                  },
                ],
                clientWidth,
                clientHeight
              )
            : undefined;

        onProgress?.(100);
        onStage?.('ready');
        return {
          url: mainUploaded.url,
          verifiedPlaybackUrl: mainUploaded.url,
          mediaId,
          storagePath: mainUploaded.storagePath,
          posterUrl: permanentPosterUrl,
          durationSec: clientDurationSec,
          width: clientWidth,
          height: clientHeight,
          sourceWidth: isVideo ? clientWidth : undefined,
          sourceHeight: isVideo ? clientHeight : undefined,
          maxQuality: detectedQuality,
          renditions: originalRendition && originalRendition.length > 0 ? originalRendition : undefined,
          sha256,
          videoStatus: 'ready',
          fileName: workingName,
          mimeType: resolvedMime,
          fileSize: workingFile.size,
          storageBacked: true,
          storageProvider: 'firebase_storage',
        };
      } catch (err) {
        lastErr = err;
        if (attempt === 0) {
          await new Promise((r) => window.setTimeout(r, 700));
        }
      }
    }

    if (lastErr) {
      console.warn('Primary Firebase Storage upload failed, attempting server fallback:', lastErr);
    }
  }

  // 2) Server Persistent Media Pipeline (used for private AES-256-GCM chat media, FFmpeg transcoding, or cloud fallback)
  if (resolvedToken) {
    if (isVideo && workingFile.size > MAX_SERVER_VIDEO_UPLOAD_BYTES) {
      onStage?.('error');
      const serverLimitMb = Math.round(MAX_SERVER_VIDEO_UPLOAD_BYTES / (1024 * 1024));
      throw new Error(
        `Cloud upload failed and this video exceeds the ${serverLimitMb} MB server fallback limit. Check your connection and retry direct upload (supports up to 500 MB).`
      );
    }
    let serverResult = await uploadToServerMediaEndpoint({
      file: workingFile,
      fileName: workingName,
      token: resolvedToken,
      visibility,
      threadId,
      recipientHandle,
      e2eeEncrypted,
      isVideo,
      onProgress,
      onStage,
    });

    if (!serverResult.ok && serverResult.status === 401 && getAuthToken) {
      const refreshedToken = await getAuthToken({ forceRefresh: true }).catch(() => null);
      if (refreshedToken && refreshedToken !== resolvedToken) {
        resolvedToken = refreshedToken;
        serverResult = await uploadToServerMediaEndpoint({
          file: workingFile,
          fileName: workingName,
          token: refreshedToken,
          visibility,
          threadId,
          recipientHandle,
          e2eeEncrypted,
          isVideo,
          onProgress,
          onStage,
        });
      }
    }

    if (serverResult.ok && serverResult.url && serverResult.storageBacked) {
      let verifiedPlayableUrl = serverResult.verifiedPlaybackUrl || serverResult.url;
      if (isVideo) {
        if (serverResult.videoStatus !== 'ready') {
          onStage?.('error');
          throw new Error('Server video processing did not finish cleanly. Please retry.');
        }
        onStage?.('verifying');
        onProgress?.(95);
        const check = await verifyUploadedVideoUrl(serverResult.url, {
          isPrivate: visibility === 'private',
          verifiedPlaybackUrl: serverResult.verifiedPlaybackUrl,
          getAuthToken: getAuthToken || (async () => resolvedToken),
        });
        if (!check.ok) {
          onStage?.('error');
          throw new Error(check.error || 'Uploaded video failed playback verification.');
        }
        verifiedPlayableUrl = check.playableUrl || verifiedPlayableUrl;
      }

      const finalWidth = serverResult.width ?? clientWidth;
      const finalHeight = serverResult.height ?? clientHeight;
      const finalSourceWidth = serverResult.sourceWidth ?? finalWidth;
      const finalSourceHeight = serverResult.sourceHeight ?? finalHeight;
      const finalMaxQuality =
        detectQualityTierFromDimensions(finalSourceWidth, finalSourceHeight) ??
        serverResult.maxQuality;
      const finalRenditions = sanitizeVideoRenditions(
        serverResult.renditions,
        finalSourceWidth,
        finalSourceHeight
      );

      onProgress?.(100);
      onStage?.('ready');
      return {
        url: serverResult.url,
        verifiedPlaybackUrl: verifiedPlayableUrl,
        mediaId: serverResult.mediaId,
        storagePath: serverResult.storagePath,
        originalStoragePath: serverResult.originalStoragePath,
        posterUrl: serverResult.posterUrl || clientPosterUrl,
        durationSec: serverResult.durationSec ?? clientDurationSec,
        width: finalWidth,
        height: finalHeight,
        sourceWidth: finalSourceWidth,
        sourceHeight: finalSourceHeight,
        maxQuality: finalMaxQuality,
        renditions: finalRenditions.length > 0 ? finalRenditions : undefined,
        videoCodec: serverResult.videoCodec,
        audioCodec: serverResult.audioCodec,
        transcoded: serverResult.transcoded,
        deduplicated: serverResult.deduplicated,
        videoStatus: serverResult.videoStatus ?? 'ready',
        sha256: serverResult.sha256 || sha256,
        storageProvider: serverResult.storageProvider || 'vybe_persistent_server',
        privateEncrypted: Boolean(serverResult.privateEncrypted),
        fileName: serverResult.fileName || workingName,
        mimeType: serverResult.mimeType || resolvedMime,
        fileSize: serverResult.sizeBytes ?? workingFile.size,
        storageBacked: true,
      };
    }

    if (requirePersistent || visibility === 'private' || throwOnServerError) {
      onStage?.('error');
      throw new Error(serverResult.error || 'Persistent media upload failed. Please retry.');
    }
  } else if (requirePersistent || visibility === 'private') {
    onStage?.('error');
    throw new Error(
      uid
        ? 'Your session token could not be refreshed right now. Please check your connection and retry upload.'
        : 'Please sign in so your media can be uploaded to persistent storage.'
    );
  }

  if (requirePersistent) {
    onStage?.('error');
    throw new Error(
      'Could not verify persistent media upload. Temporary browser storage is disabled for posts.'
    );
  }

  // Non-post local preview fallback (only when requirePersistent is false and not signed in)
  onProgress?.(85);
  let fallbackUrl: string;
  if (isImage && workingFile instanceof File) {
    try {
      fallbackUrl = await compressImageToDataUrl(workingFile);
    } catch {
      fallbackUrl = URL.createObjectURL(workingFile);
    }
  } else {
    fallbackUrl = URL.createObjectURL(workingFile);
  }

  onProgress?.(100);
  onStage?.('ready');
  return {
    url: fallbackUrl,
    posterUrl: clientPosterUrl,
    durationSec: clientDurationSec,
    width: clientWidth,
    height: clientHeight,
    fileName: workingName,
    mimeType: resolvedMime,
    fileSize: workingFile.size,
    storageBacked: false,
  };
}

const DOWNLOAD_URL_CACHE_TTL_MS = 30 * 60 * 1000;
const DOWNLOAD_URL_CACHE_MAX = 300;
const downloadUrlCache = new Map<string, { url: string; expiresAt: number }>();
const downloadUrlInFlight = new Map<string, Promise<string | null>>();

export function clearFirebaseDownloadUrlCache(): void {
  downloadUrlCache.clear();
  downloadUrlInFlight.clear();
}

/**
 * Safely refresh a Firebase Storage download URL from an existing storage object path.
 * Deduplicates concurrent lookups and caches valid URLs (bounded TTL) to minimize Class B reads.
 * Never creates or deletes objects; returns null if the object is genuinely missing or unauthorized.
 */
export async function resolveFirebaseStorageDownloadUrl(
  storagePath?: string
): Promise<string | null> {
  const clean = typeof storagePath === 'string' ? storagePath.trim().replace(/^\/+/, '') : '';
  if (!clean || clean.includes('..')) return null;
  if (!clean.startsWith('vybe-uploads/') && !clean.startsWith('vybe-chat/')) return null;

  const cached = downloadUrlCache.get(clean);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }
  if (cached) {
    downloadUrlCache.delete(clean);
  }

  const existingPromise = downloadUrlInFlight.get(clean);
  if (existingPromise) {
    return existingPromise;
  }

  const pending = getDownloadURL(ref(storage, clean))
    .then((dl) => {
      const validUrl = typeof dl === 'string' && dl.startsWith('https://') ? dl : null;
      if (validUrl) {
        if (downloadUrlCache.size >= DOWNLOAD_URL_CACHE_MAX) {
          const oldest = downloadUrlCache.keys().next().value;
          if (oldest !== undefined) downloadUrlCache.delete(oldest);
        }
        downloadUrlCache.set(clean, {
          url: validUrl,
          expiresAt: Date.now() + DOWNLOAD_URL_CACHE_TTL_MS,
        });
      }
      return validUrl;
    })
    .catch(() => null)
    .finally(() => {
      downloadUrlInFlight.delete(clean);
    });

  downloadUrlInFlight.set(clean, pending);
  return pending;
}

/**
 * Ask the server to attempt non-destructive media recovery (e.g., SQLite durability mirror restore
 * or linked media_assets URL lookup) before declaring a post's media unavailable.
 */
export async function recoverPostMediaUrl(params: {
  postId?: string;
  mediaUrl?: string;
  mediaId?: string;
  storagePath?: string;
}): Promise<{
  recovered: boolean;
  mediaUrl?: string;
  posterUrl?: string;
  storagePath?: string;
  videoStatus?: 'ready' | 'failed';
} | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch('/api/media/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    return (await res.json()) as {
      recovered: boolean;
      mediaUrl?: string;
      posterUrl?: string;
      storagePath?: string;
      videoStatus?: 'ready' | 'failed';
    };
  } catch {
    return null;
  }
}
