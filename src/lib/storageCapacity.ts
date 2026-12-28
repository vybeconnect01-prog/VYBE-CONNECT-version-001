/**
 * Vybe Connect — Scalable Storage Capacity Model (200 TB initial -> 1 PB future).
 *
 * Pure, zero-dependency helpers shared by server telemetry, admin analytics, and tests.
 * Keeps Firebase Storage, Firestore, and Railway intact — models gradual GCS lifecycle
 * tiering, Cloud CDN caching savings, and future-compatible partitioned object paths
 * without migrating existing media or adding infrastructure cost today.
 */

export type StorageClassTier = 'standard' | 'nearline' | 'coldline' | 'archive';

export const BYTES_PER_GB = 1000 ** 3; // SI GB (matches cloud storage billing TB/PB labels)
export const BYTES_PER_GIB = 1024 ** 3;
export const BYTES_PER_TB = 1000 ** 4;
export const BYTES_PER_PB = 1000 ** 5;

export const STORAGE_TARGET_INITIAL_TB = 200;
export const STORAGE_TARGET_FUTURE_PB = 1;
export const STORAGE_TARGET_FUTURE_TB = STORAGE_TARGET_FUTURE_PB * 1000;

/**
 * Representative Google Cloud Storage / Firebase Storage baseline rates (USD, US regional).
 * Actual billing varies by bucket location (regional vs dual/multi-region) and volume commitments.
 */
export const STORAGE_TIER_RATES_USD_PER_GB_MONTH: Record<StorageClassTier, number> = {
  standard: 0.02, // Regional GCS Standard (Firebase multi-region default is ~$0.026/GB)
  nearline: 0.01, // Min 30-day retention
  coldline: 0.004, // Min 90-day retention
  archive: 0.0012, // Min 365-day retention
};

export const FIREBASE_DEFAULT_STANDARD_RATE_USD_PER_GB = 0.026;
export const DIRECT_STORAGE_EGRESS_USD_PER_GB = 0.12;
export const CDN_CACHED_EGRESS_USD_PER_GB = 0.08;

/**
 * Target steady-state data temperature mix for mature short-video social libraries:
 * - Hot (0-30d active feeds & avatars/thumbs): 25% Standard
 * - Warm (31-90d recent catalog): 30% Nearline
 * - Cold (91-365d long-tail library): 30% Coldline
 * - Archive (>365d original masters / rarely watched): 15% Archive
 */
export const DEFAULT_LIFECYCLE_TIER_MIX: Record<StorageClassTier, number> = {
  standard: 0.25,
  nearline: 0.3,
  coldline: 0.3,
  archive: 0.15,
};

export interface TierCostBreakdown {
  totalTb: number;
  allStandardMonthlyUsd: number;
  firebaseDefaultMonthlyUsd: number;
  tieredMonthlyUsd: number;
  monthlySavingsUsd: number;
  monthlySavingsPercent: number;
  annualTieredUsd: number;
  tiers: Array<{
    tier: StorageClassTier;
    sharePercent: number;
    tb: number;
    monthlyUsd: number;
  }>;
}

export interface EgressCostComparison {
  monthlyEgressTb: number;
  cacheHitRatio: number;
  directOnlyMonthlyUsd: number;
  withCdnMonthlyUsd: number;
  monthlySavingsUsd: number;
}

export interface StorageCapacityPlan {
  currentBytes: number;
  currentGb: number;
  observedDailyUploadBytes: number;
  initialTargetTb: number;
  initialTargetBytes: number;
  initialTargetUsagePercent: number;
  futureTargetPb: number;
  futureTargetTb: number;
  futureTargetBytes: number;
  futureTargetUsagePercent: number;
  estimatedDaysToInitialTarget: number | null;
  estimatedDaysToFutureTarget: number | null;
  recommendedPhase: 'phase_1_foundation' | 'phase_2_scale_200tb' | 'phase_3_expand_1pb';
  lifecyclePolicyEnabled: boolean;
  tierMix: Record<StorageClassTier, number>;
  initialTargetCost: TierCostBreakdown;
  futureTargetCost: TierCostBreakdown;
  sampleEgressAt200Tb: EgressCostComparison;
  shardingScheme: string;
}

export function recommendStorageTier(
  ageDays: number,
  options?: { isFrequentlyAccessed?: boolean; isHotAsset?: boolean }
): StorageClassTier {
  if (options?.isFrequentlyAccessed || options?.isHotAsset) {
    return 'standard';
  }
  const safeAge = Number.isFinite(ageDays) ? Math.max(0, ageDays) : 0;
  if (safeAge <= 30) return 'standard';
  if (safeAge <= 90) return 'nearline';
  if (safeAge <= 365) return 'coldline';
  return 'archive';
}

export function computeTieredStorageCost(
  totalTb: number,
  tierMix: Record<StorageClassTier, number> = DEFAULT_LIFECYCLE_TIER_MIX
): TierCostBreakdown {
  const safeTb = Number.isFinite(totalTb) && totalTb > 0 ? totalTb : 0;
  const totalGb = safeTb * 1000;
  const tiers: StorageClassTier[] = ['standard', 'nearline', 'coldline', 'archive'];
  const weightSum = tiers.reduce((sum, t) => sum + Math.max(0, tierMix[t] ?? 0), 0) || 1;

  const breakdown = tiers.map((tier) => {
    const share = Math.max(0, tierMix[tier] ?? 0) / weightSum;
    const tb = Math.round(safeTb * share * 100) / 100;
    const monthlyUsd = Math.round(totalGb * share * STORAGE_TIER_RATES_USD_PER_GB_MONTH[tier] * 100) / 100;
    return {
      tier,
      sharePercent: Math.round(share * 1000) / 10,
      tb,
      monthlyUsd,
    };
  });

  const tieredMonthlyUsd =
    Math.round(breakdown.reduce((sum, b) => sum + b.monthlyUsd, 0) * 100) / 100;
  const allStandardMonthlyUsd =
    Math.round(totalGb * STORAGE_TIER_RATES_USD_PER_GB_MONTH.standard * 100) / 100;
  const firebaseDefaultMonthlyUsd =
    Math.round(totalGb * FIREBASE_DEFAULT_STANDARD_RATE_USD_PER_GB * 100) / 100;
  const monthlySavingsUsd = Math.round((firebaseDefaultMonthlyUsd - tieredMonthlyUsd) * 100) / 100;
  const monthlySavingsPercent =
    firebaseDefaultMonthlyUsd > 0
      ? Math.round((monthlySavingsUsd / firebaseDefaultMonthlyUsd) * 1000) / 10
      : 0;

  return {
    totalTb: safeTb,
    allStandardMonthlyUsd,
    firebaseDefaultMonthlyUsd,
    tieredMonthlyUsd,
    monthlySavingsUsd,
    monthlySavingsPercent,
    annualTieredUsd: Math.round(tieredMonthlyUsd * 12 * 100) / 100,
    tiers: breakdown,
  };
}

export function computeEgressComparison(
  monthlyEgressTb: number,
  cacheHitRatio = 0.8
): EgressCostComparison {
  const safeTb = Number.isFinite(monthlyEgressTb) && monthlyEgressTb > 0 ? monthlyEgressTb : 0;
  const safeHit = Math.max(0, Math.min(0.98, cacheHitRatio));
  const totalGb = safeTb * 1000;
  const directOnlyMonthlyUsd = Math.round(totalGb * DIRECT_STORAGE_EGRESS_USD_PER_GB * 100) / 100;
  const withCdnMonthlyUsd =
    Math.round(
      totalGb * (safeHit * CDN_CACHED_EGRESS_USD_PER_GB + (1 - safeHit) * DIRECT_STORAGE_EGRESS_USD_PER_GB) * 100
    ) / 100;
  return {
    monthlyEgressTb: safeTb,
    cacheHitRatio: safeHit,
    directOnlyMonthlyUsd,
    withCdnMonthlyUsd,
    monthlySavingsUsd: Math.round((directOnlyMonthlyUsd - withCdnMonthlyUsd) * 100) / 100,
  };
}

/**
 * Generates a future-compatible object key partitioned by UTC YYYY/MM and content hash prefix
 * so lifecycle rules, multi-bucket routing, and shard analytics scale smoothly to 200 TB -> 1 PB.
 * Does NOT alter or migrate existing `vybe-uploads/{folder}/{uid}/...` objects.
 */
export function buildPartitionedObjectPath(params: {
  folder: string;
  uid: string;
  fileName: string;
  sha256?: string;
  nowMs?: number;
  version?: 'v1' | 'v2';
}): string {
  const now = new Date(params.nowMs ?? Date.now());
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const cleanFolder = String(params.folder || 'other')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '') || 'other';
  const cleanUid = String(params.uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const cleanName = String(params.fileName || `vybe_${now.getTime()}`)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 72);
  const hashPrefix = params.sha256 ? `${params.sha256.replace(/[^a-fA-F0-9]/g, '').slice(0, 10)}_` : '';

  if (params.version === 'v2') {
    return `vybe-uploads/v2/${cleanFolder}/${yyyy}/${mm}/${cleanUid}/${now.getTime()}_${hashPrefix}${cleanName}`;
  }
  return `vybe-uploads/${cleanFolder}/${cleanUid}/${now.getTime()}_${hashPrefix}${cleanName}`;
}

export function buildStorageCapacityPlan(input: {
  currentBytes: number;
  observedDailyUploadBytes: number;
  initialTargetTb?: number;
  futureTargetPb?: number;
  tierMix?: Record<StorageClassTier, number>;
}): StorageCapacityPlan {
  const currentBytes = Math.max(0, Number.isFinite(input.currentBytes) ? input.currentBytes : 0);
  const observedDailyUploadBytes = Math.max(
    0,
    Number.isFinite(input.observedDailyUploadBytes) ? input.observedDailyUploadBytes : 0
  );
  const initialTargetTb = Math.max(
    1,
    Number.isFinite(input.initialTargetTb) ? Number(input.initialTargetTb) : STORAGE_TARGET_INITIAL_TB
  );
  const futureTargetPb = Math.max(
    initialTargetTb / 1000,
    Number.isFinite(input.futureTargetPb) ? Number(input.futureTargetPb) : STORAGE_TARGET_FUTURE_PB
  );
  const futureTargetTb = Math.round(futureTargetPb * 1000 * 100) / 100;
  const initialTargetBytes = initialTargetTb * BYTES_PER_TB;
  const futureTargetBytes = futureTargetTb * BYTES_PER_TB;
  const tierMix = input.tierMix ?? DEFAULT_LIFECYCLE_TIER_MIX;

  const estimatedDaysToInitialTarget =
    observedDailyUploadBytes > 0 && currentBytes < initialTargetBytes
      ? Math.ceil((initialTargetBytes - currentBytes) / observedDailyUploadBytes)
      : observedDailyUploadBytes > 0 && currentBytes >= initialTargetBytes
      ? 0
      : null;

  const estimatedDaysToFutureTarget =
    observedDailyUploadBytes > 0 && currentBytes < futureTargetBytes
      ? Math.ceil((futureTargetBytes - currentBytes) / observedDailyUploadBytes)
      : observedDailyUploadBytes > 0 && currentBytes >= futureTargetBytes
      ? 0
      : null;

  const currentTb = currentBytes / BYTES_PER_TB;
  const recommendedPhase: StorageCapacityPlan['recommendedPhase'] =
    currentTb >= initialTargetTb
      ? 'phase_3_expand_1pb'
      : currentTb >= 10
      ? 'phase_2_scale_200tb'
      : 'phase_1_foundation';

  return {
    currentBytes,
    currentGb: Math.round((currentBytes / BYTES_PER_GB) * 10000) / 10000,
    observedDailyUploadBytes,
    initialTargetTb,
    initialTargetBytes,
    initialTargetUsagePercent: Math.round((currentBytes / initialTargetBytes) * 1_000_000) / 10_000,
    futureTargetPb,
    futureTargetTb,
    futureTargetBytes,
    futureTargetUsagePercent: Math.round((currentBytes / futureTargetBytes) * 1_000_000) / 10_000,
    estimatedDaysToInitialTarget,
    estimatedDaysToFutureTarget,
    recommendedPhase,
    lifecyclePolicyEnabled: false, // Requires explicit admin approval before activating GCS rules
    tierMix,
    initialTargetCost: computeTieredStorageCost(initialTargetTb, tierMix),
    futureTargetCost: computeTieredStorageCost(futureTargetTb, tierMix),
    sampleEgressAt200Tb: computeEgressComparison(200, 0.8),
    shardingScheme: 'vybe-uploads/v2/{folder}/{yyyy}/{mm}/{uid}/{timestamp}_{sha10}_{file}',
  };
}
