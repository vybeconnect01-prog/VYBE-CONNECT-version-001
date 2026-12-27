export type ConcreteVideoQualityTier =
  | '360p'
  | '480p'
  | '720p'
  | '1080p'
  | '1440p'
  | '2160p';

export type VideoQualityPreference = 'auto' | ConcreteVideoQualityTier;

export interface VideoRendition {
  quality: ConcreteVideoQualityTier;
  label: string;
  url: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  bitrateKbps?: number;
  mimeType?: string;
}

export interface VideoQualityTierSpec {
  tier: ConcreteVideoQualityTier;
  label: string;
  shortLabel: string;
  shortEdge: number;
  longEdge: number;
  h264Level: string;
  crf: number;
  audioBitrate: string;
  approxBitrateKbps: number;
}

export const VIDEO_QUALITY_TIERS: readonly ConcreteVideoQualityTier[] = [
  '360p',
  '480p',
  '720p',
  '1080p',
  '1440p',
  '2160p',
] as const;

export const VIDEO_QUALITY_SPECS: Record<ConcreteVideoQualityTier, VideoQualityTierSpec> = {
  '360p': {
    tier: '360p',
    label: '360p',
    shortLabel: '360p',
    shortEdge: 360,
    longEdge: 640,
    h264Level: '3.0',
    crf: 28,
    audioBitrate: '96k',
    approxBitrateKbps: 650,
  },
  '480p': {
    tier: '480p',
    label: '480p',
    shortLabel: '480p',
    shortEdge: 480,
    longEdge: 854,
    h264Level: '3.1',
    crf: 26,
    audioBitrate: '96k',
    approxBitrateKbps: 1100,
  },
  '720p': {
    tier: '720p',
    label: '720p HD',
    shortLabel: '720p',
    shortEdge: 720,
    longEdge: 1280,
    h264Level: '3.1',
    crf: 23,
    audioBitrate: '128k',
    approxBitrateKbps: 2600,
  },
  '1080p': {
    tier: '1080p',
    label: '1080p Full HD',
    shortLabel: '1080p',
    shortEdge: 1080,
    longEdge: 1920,
    h264Level: '4.1',
    crf: 22,
    audioBitrate: '128k',
    approxBitrateKbps: 5200,
  },
  '1440p': {
    tier: '1440p',
    label: '1440p QHD',
    shortLabel: '1440p',
    shortEdge: 1440,
    longEdge: 2560,
    h264Level: '5.0',
    crf: 21,
    audioBitrate: '160k',
    approxBitrateKbps: 9500,
  },
  '2160p': {
    tier: '2160p',
    label: '2160p 4K',
    shortLabel: '4K',
    shortEdge: 2160,
    longEdge: 3840,
    h264Level: '5.1',
    crf: 20,
    audioBitrate: '192k',
    approxBitrateKbps: 18000,
  },
};

export function isConcreteQualityTier(value: unknown): value is ConcreteVideoQualityTier {
  return (
    typeof value === 'string' &&
    (VIDEO_QUALITY_TIERS as readonly string[]).includes(value)
  );
}

export function isVideoQualityPreference(value: unknown): value is VideoQualityPreference {
  return value === 'auto' || isConcreteQualityTier(value);
}

export function getQualityTierIndex(tier: ConcreteVideoQualityTier): number {
  return VIDEO_QUALITY_TIERS.indexOf(tier);
}

export function getQualityLabel(tier: VideoQualityPreference): string {
  if (tier === 'auto') return 'Auto';
  return VIDEO_QUALITY_SPECS[tier].label;
}

export function getQualityShortLabel(tier: VideoQualityPreference): string {
  if (tier === 'auto') return 'Auto';
  return VIDEO_QUALITY_SPECS[tier].shortLabel;
}

/**
 * Determine the highest genuine quality tier represented by a video's actual pixel dimensions.
 * Works identically for landscape (3840x2160) and portrait (2160x3840) videos.
 * Never upscales or falsely claims 4K for lower-resolution footage.
 */
export function detectQualityTierFromDimensions(
  width?: number | null,
  height?: number | null
): ConcreteVideoQualityTier | undefined {
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return undefined;
  }
  const shortEdge = Math.min(width, height);
  const longEdge = Math.max(width, height);
  // Require genuine UHD pixel counts (small tolerance for 2px even-rounding or slight crop)
  if (shortEdge >= 2100 && longEdge >= 3200) return '2160p';
  if (shortEdge >= 1400 && longEdge >= 2100) return '1440p';
  if (shortEdge >= 1040 && longEdge >= 1500) return '1080p';
  if (shortEdge >= 680 && longEdge >= 960) return '720p';
  if (shortEdge >= 460) return '480p';
  return '360p';
}

/**
 * Returns every concrete quality tier <= the video's true source resolution.
 * Never returns a tier higher than the source video.
 */
export function getEligibleQualityTiers(
  sourceWidth?: number | null,
  sourceHeight?: number | null
): ConcreteVideoQualityTier[] {
  const maxTier = detectQualityTierFromDimensions(sourceWidth, sourceHeight);
  if (!maxTier) return [];
  const maxIdx = getQualityTierIndex(maxTier);
  return VIDEO_QUALITY_TIERS.slice(0, maxIdx + 1);
}

/**
 * Computes H.264 level required for the given output frame dimensions.
 */
export function selectH264LevelForDimensions(width?: number, height?: number): string {
  const tier = detectQualityTierFromDimensions(width, height) || '720p';
  return VIDEO_QUALITY_SPECS[tier].h264Level;
}

/**
 * Checks whether a rendition URL is safe to play in the browser video element.
 */
function isSafeRenditionUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:') || /^(javascript|vbscript|file|data):/i.test(trimmed)) {
    return false;
  }
  return (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/api/media/') ||
    /^https:\/\//i.test(trimmed) ||
    /^http:\/\//i.test(trimmed)
  );
}

/**
 * Validates and deduplicates rendition records, strictly stripping any fake/upscaled tier
 * above the video's true source dimensions.
 */
export function sanitizeVideoRenditions(
  raw: unknown,
  sourceWidth?: number | null,
  sourceHeight?: number | null
): VideoRendition[] {
  if (!Array.isArray(raw)) return [];
  const maxSourceTier = detectQualityTierFromDimensions(sourceWidth, sourceHeight);
  const maxSourceIdx = maxSourceTier ? getQualityTierIndex(maxSourceTier) : VIDEO_QUALITY_TIERS.length - 1;
  const byTier = new Map<ConcreteVideoQualityTier, VideoRendition>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<VideoRendition>;
    if (!isConcreteQualityTier(rec.quality)) continue;
    if (!isSafeRenditionUrl(rec.url)) continue;

    const claimedIdx = getQualityTierIndex(rec.quality);
    if (claimedIdx > maxSourceIdx) continue;

    // If rendition specifies its own dimensions, enforce honesty against claimed tier
    if (typeof rec.width === 'number' && typeof rec.height === 'number' && rec.width > 0 && rec.height > 0) {
      const actualTier = detectQualityTierFromDimensions(rec.width, rec.height);
      if (actualTier && getQualityTierIndex(actualTier) < claimedIdx) continue;
    }

    const spec = VIDEO_QUALITY_SPECS[rec.quality];
    byTier.set(rec.quality, {
      quality: rec.quality,
      label: spec.label,
      url: rec.url.trim(),
      width: typeof rec.width === 'number' && rec.width > 0 ? Math.round(rec.width) : undefined,
      height: typeof rec.height === 'number' && rec.height > 0 ? Math.round(rec.height) : undefined,
      sizeBytes: typeof rec.sizeBytes === 'number' && rec.sizeBytes > 0 ? Math.round(rec.sizeBytes) : undefined,
      bitrateKbps: typeof rec.bitrateKbps === 'number' && rec.bitrateKbps > 0 ? Math.round(rec.bitrateKbps) : spec.approxBitrateKbps,
      mimeType: typeof rec.mimeType === 'string' && rec.mimeType.startsWith('video/') ? rec.mimeType : 'video/mp4',
    });
  }

  return VIDEO_QUALITY_TIERS.filter((t) => byTier.has(t)).map((t) => byTier.get(t)!);
}

/**
 * Resolves the concrete selectable options for a post's quality menu.
 * Always includes real available renditions sorted low -> high, and if no separate renditions
 * exist yet, exposes only the verified source tier matching the video's true dimensions.
 */
export function resolveAvailableQualityOptions(params: {
  primaryUrl?: string | null;
  renditions?: VideoRendition[] | null;
  width?: number | null;
  height?: number | null;
  sourceWidth?: number | null;
  sourceHeight?: number | null;
}): VideoRendition[] {
  const refW = params.sourceWidth ?? params.width;
  const refH = params.sourceHeight ?? params.height;
  const sanitized = sanitizeVideoRenditions(params.renditions, refW, refH);
  const primary = params.primaryUrl && isSafeRenditionUrl(params.primaryUrl) ? params.primaryUrl.trim() : null;

  if (sanitized.length > 0) {
    // Also include the true source tier pointing at primaryUrl if it wasn't explicitly listed
    const sourceTier = detectQualityTierFromDimensions(params.width ?? refW, params.height ?? refH);
    if (primary && sourceTier && !sanitized.some((r) => r.quality === sourceTier)) {
      const spec = VIDEO_QUALITY_SPECS[sourceTier];
      return sanitizeVideoRenditions(
        [
          ...sanitized,
          {
            quality: sourceTier,
            label: spec.label,
            url: primary,
            width: params.width ?? undefined,
            height: params.height ?? undefined,
            bitrateKbps: spec.approxBitrateKbps,
            mimeType: 'video/mp4',
          },
        ],
        refW,
        refH
      );
    }
    return sanitized;
  }

  if (!primary) return [];
  const detectedTier = detectQualityTierFromDimensions(params.width ?? refW, params.height ?? refH);
  if (!detectedTier) return [];
  const spec = VIDEO_QUALITY_SPECS[detectedTier];
  return [
    {
      quality: detectedTier,
      label: spec.label,
      url: primary,
      width: params.width ?? refW ?? undefined,
      height: params.height ?? refH ?? undefined,
      bitrateKbps: spec.approxBitrateKbps,
      mimeType: 'video/mp4',
    },
  ];
}

export interface NetworkInfoHint {
  effectiveType?: string;
  downlinkMbps?: number;
  saveData?: boolean;
}

export function readBrowserNetworkHint(): NetworkInfoHint {
  if (typeof navigator === 'undefined') return {};
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; downlink?: number; saveData?: boolean };
  };
  const conn = nav.connection;
  if (!conn) return {};
  return {
    effectiveType: typeof conn.effectiveType === 'string' ? conn.effectiveType : undefined,
    downlinkMbps: typeof conn.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : undefined,
    saveData: Boolean(conn.saveData),
  };
}

/**
 * Selects the optimal available tier for Auto mode considering Data Saver, connection speed,
 * viewport pixel budget, and repeated playback stalls.
 */
export function pickAutoQualityTier(params: {
  availableTiers: ConcreteVideoQualityTier[];
  dataSaverEnabled?: boolean;
  network?: NetworkInfoHint;
  viewportMaxDim?: number;
  stallCount?: number;
}): ConcreteVideoQualityTier | null {
  const sorted = VIDEO_QUALITY_TIERS.filter((t) => params.availableTiers.includes(t));
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];

  const net = params.network ?? readBrowserNetworkHint();
  const effectiveType = (net.effectiveType || '').toLowerCase();
  const downlink = net.downlinkMbps;
  const saveData = Boolean(params.dataSaverEnabled || net.saveData);

  let targetMax: ConcreteVideoQualityTier = '1080p';
  if (saveData || effectiveType === 'slow-2g' || effectiveType === '2g') {
    targetMax = '360p';
  } else if (effectiveType === '3g' || (typeof downlink === 'number' && downlink > 0 && downlink < 2.2)) {
    targetMax = '480p';
  } else if (typeof downlink === 'number' && downlink >= 2.2 && downlink < 6) {
    targetMax = '720p';
  } else if (typeof downlink === 'number' && downlink >= 6 && downlink < 14) {
    targetMax = '1080p';
  } else if (typeof downlink === 'number' && downlink >= 14 && downlink < 25) {
    targetMax = '1440p';
  } else if (typeof downlink === 'number' && downlink >= 25) {
    targetMax = '2160p';
  }

  // Cap target by screen pixel budget so phones don't waste bandwidth fetching invisible 4K pixels
  if (typeof params.viewportMaxDim === 'number' && params.viewportMaxDim > 0 && !saveData) {
    const screenCap: ConcreteVideoQualityTier =
      params.viewportMaxDim >= 2000
        ? '2160p'
        : params.viewportMaxDim >= 1350
        ? '1440p'
        : params.viewportMaxDim >= 1000
        ? '1080p'
        : params.viewportMaxDim >= 640
        ? '720p'
        : '480p';
    if (getQualityTierIndex(screenCap) < getQualityTierIndex(targetMax)) {
      targetMax = screenCap;
    }
  }

  let targetIdx = getQualityTierIndex(targetMax);
  // Step down one tier per repeated stall event
  const stalls = Math.max(0, Math.floor(params.stallCount ?? 0));
  if (stalls > 0) {
    targetIdx = Math.max(0, targetIdx - stalls);
  }

  // Pick the highest available tier <= targetIdx; otherwise fall back to the lowest available
  let chosen = sorted[0];
  for (const tier of sorted) {
    if (getQualityTierIndex(tier) <= targetIdx) {
      chosen = tier;
    }
  }
  return chosen;
}

export function resolveRenditionForPreference(params: {
  options: VideoRendition[];
  preference: VideoQualityPreference;
  dataSaverEnabled?: boolean;
  network?: NetworkInfoHint;
  viewportMaxDim?: number;
  stallCount?: number;
}): VideoRendition | null {
  if (params.options.length === 0) return null;
  if (params.preference !== 'auto') {
    const exact = params.options.find((o) => o.quality === params.preference);
    if (exact) return exact;
    // If requested tier isn't available (e.g. switching to a 720p clip while pref is 1080p),
    // pick the highest tier <= preference (never upscale!).
    const prefIdx = getQualityTierIndex(params.preference);
    let best = params.options[0];
    for (const opt of params.options) {
      if (getQualityTierIndex(opt.quality) <= prefIdx) {
        best = opt;
      }
    }
    return best;
  }

  const autoTier = pickAutoQualityTier({
    availableTiers: params.options.map((o) => o.quality),
    dataSaverEnabled: params.dataSaverEnabled,
    network: params.network,
    viewportMaxDim: params.viewportMaxDim,
    stallCount: params.stallCount,
  });
  return params.options.find((o) => o.quality === autoTier) || params.options[0];
}
