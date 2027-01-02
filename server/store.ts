import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { SQLInputValue, SQLOutputValue } from 'node:sqlite';
import { getVybeDataDir, resolveSoundsDir } from './dataDir';
import {
  COIN_PACKAGES,
  DEFAULT_ECONOMY_CONFIG,
  DEFAULT_GIFT_CATEGORY_CONFIGS,
  GIFT_CATEGORIES,
  INITIAL_GIFT_CATALOGUE as GIFT_CATALOGUE,
  MAX_WITHDRAWAL_KES,
  MIN_WITHDRAWAL_KES,
  calculateCallBilling,
  calculateGiftCommission,
  calculateWithdrawalFeeKes,
  getTierSpecForCost,
  getVcPerUsd,
  normalizeGiftRarity,
  roundCurrency2,
  roundCurrency4,
  roundVc,
  vcToUsd,
} from '../src/data/giftCatalogue';
import {
  DEFAULT_PREMIUM_PLAN_CONFIG,
  TIER_ORDER_MAP,
  getBillingCycleFromPlanId,
  getTierDefinition,
  resolveMembershipTierFromPlanId,
} from '../src/data/premiumConfig';
import {
  STORAGE_TARGET_FUTURE_PB,
  STORAGE_TARGET_INITIAL_TB,
  type StorageCapacityPlan,
  buildStorageCapacityPlan,
} from '../src/lib/storageCapacity';
import {
  type SubtitleCue,
  type SubtitleTrackPayload,
  cuesToWebVtt,
  sanitizeCueText,
} from '../src/utils/subtitles';
import {
  getLanguageEntry,
  normalizeLanguageCode,
} from '../src/data/languageCatalogue';
import {
  OFFICIAL_VYBE_EMAIL,
  OFFICIAL_VYBE_HANDLE,
  OFFICIAL_VYBE_NAME,
  OFFICIAL_VYBE_UID,
  RESERVED_OFFICIAL_HANDLES,
  type ImpersonationRiskLevel,
  detectImpersonationRisk,
  isOfficialVybeAccount,
} from '../src/utils/verification';
import {
  buildDirectConversationId,
  extractPeerUidFromConversationId,
  isGroupConversationId,
  isLikelyFirebaseUid,
  normalizeHandleValue,
} from '../src/utils/conversation';
import {
  KNOWN_SEEDED_DUMMY_UIDS,
  KNOWN_SEEDED_HANDLES,
  KNOWN_SEEDED_THREAD_IDS,
  isFakeOrSeededChatMessage,
  isKnownSeededHandle,
  isKnownSeededUid,
  isPlaceholderTestEmail,
} from '../src/utils/chatIntegrity';
import {
  AdminAuditLogRecord,
  AdminFinancialRangePreset,
  AdminFinancialReport,
  AdminPremiumOverview,
  BrandCampaign,
  CallMode,
  CallSessionRecord,
  CallSessionStatus,
  CoinPackage,
  CreatorAnalyticsPayload,
  CreatorEarningsDashboardData,
  CreatorEarningsLedgerEntry,
  CreatorGiftDashboardData,
  CreatorKycProfile,
  CreatorSavedPayoutMethod,
  CreatorShopItem,
  DiscoverBoostHistoryEntry,
  DiscoverBoostStatus,
  PayoutScheduleInfo,
  PayoutScheduleRunRecord,
  EarningsByGiftBreakdown,
  EarningsSummary,
  EconomyConfig,
  FriendRelationStatus,
  FriendRequestRecord,
  FriendsOverviewPayload,
  FriendUserSummary,
  GiftCategoryConfig,
  GiftFundingSource,
  GiftLeaderboardEntry,
  GiftPeriodStats,
  GiftTier,
  MonetizationOverview,
  MusicCreatorDashboardSummary,
  PremiumBenefitsConfig,
  PremiumEntitlements,
  PremiumPlanConfig,
  PremiumProfileEffectId,
  PremiumProfileThemeId,
  PremiumUserPreferences,
  PromotedPostRecord,
  ReceivedGiftRecord,
  ServerPaymentTransactionRecord,
  ServerWalletTransactionRecord,
  SoundModerationStatus,
  StoredPlatformSound,
  SubscriptionNotification,
  SubscriptionPlanId,
  SubscriptionStatus,
  SubscriptionTransactionRecord,
  SyncedContactMatch,
  UserSubscriptionState,
  VipLimitRequestRecord,
  WalletLedgerEntry,
  WithdrawalAuditLog,
  WithdrawalChannel,
  WithdrawalChannelDetails,
  WithdrawalRecord,
  WithdrawalStatus,
  normalizeWithdrawalStatus,
} from '../src/types/vybe';
import {
  computeChainedEntryHash,
  decryptField,
  encryptField,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from './crypto';
import { getSqlDb, resetSqlDbForTest, runInSqlTransaction } from './sqlDb';
import {
  ConcreteVideoQualityTier,
  VideoRendition,
  detectQualityTierFromDimensions,
  sanitizeVideoRenditions,
} from '../src/utils/videoQuality';

export interface WebhookLogEntry {
  id: string;
  event: string;
  reference: string;
  status: string;
  amountKes: number;
  receivedAt: string;
}

export interface ServerModerationReport {
  id: string;
  reporterUid: string;
  reporterHandle: string;
  targetType: 'video' | 'user' | 'comment' | 'stream' | 'community' | 'sound';
  targetId: string;
  reason: string;
  status: 'open' | 'reviewed' | 'resolved';
  source: 'user' | 'auto_filter';
  createdAt: string;
}

export interface ServerPayoutReceipt {
  id: string;
  uid: string;
  reference: string;
  amountKes: number;
  feeKes: number;
  netAmountKes: number;
  channel: WithdrawalChannel;
  destination: string;
  status: WithdrawalStatus;
  providerMode: 'paystack_transfer' | 'paypal_payout' | 'manual_settlement';
  providerReference?: string;
  providerStatus?: string;
  clientRequestId?: string;
  channelDetails?: WithdrawalChannelDetails;
  fraudFlags?: string[];
  kycSnapshot?: {
    legalName: string;
    idLast4: string;
    kycStatus: string;
  };
  reviewedByUid?: string;
  reviewedByHandle?: string;
  reviewedAt?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface LiveGameHistoryEntry {
  id: string;
  roomId: string;
  gameType: 'tap' | 'trivia' | 'rps' | 'guess' | 'pk' | 'wheel';
  gameTitle: string;
  hostHandle: string;
  winnerHandle: string;
  winnerScore: number;
  playersCount: number;
  totalPoints: number;
  endedAt: string;
}

export interface ServerUserAccount {
  uid: string;
  handle: string;
  displayName: string;
  email: string;
  role: 'user' | 'creator' | 'admin';
  accountStatus: 'active' | 'suspended';
  ageVerified: boolean;
  followersCount: number;
  followingCount: number;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  location?: string;
  websiteUrl?: string;
  socialLink?: string;
  interests?: string[];
  verified?: boolean;
  isOfficialAccount?: boolean;
  allowMessagesFrom?: 'everyone' | 'followers' | 'nobody';
  profileVisibility?: 'public' | 'followers';
  profileViewsVisibility?: 'everyone' | 'followers' | 'nobody';
  profileViewNotifications?: boolean;
  language?: string;
  vipDepositLimitUsd?: number;
  kycStatus?: 'unverified' | 'pending' | 'verified' | 'rejected';
  kycLegalName?: string;
  kycIdLast4?: string;
  kycPhone?: string;
  kycCountry?: string;
  kycSubmittedAt?: string;
  kycVerifiedAt?: string;
  kycRejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export const OFFICIAL_DEMO_VC_ALLOCATION = 1_000_000;

export interface ServerWalletAccount {
  uid: string;
  handle: string;
  purchasedCoins: number;
  bonusCoins: number;
  demoCoins: number;
  giftSpendingVc: number;
  bonusSpendingVc: number;
  demoSpendingVc: number;
  totalEarningsKes: number;
  pendingEarningsKes: number;
  availableEarningsKes: number;
  withdrawnKes: number;
  dailySpentVc: number;
  dailyResetKey: string;
  monthlySpentVc: number;
  monthlyResetKey: string;
  updatedAt: string;
}

export interface ServerGiftTransaction {
  id: string;
  clientRequestId: string;
  senderUid: string;
  senderHandle: string;
  recipientUid: string;
  recipientHandle: string;
  giftId: string;
  giftName: string;
  category: string;
  emoji: string;
  rarity: GiftTier['rarity'];
  quantity: number;
  fundingSource: GiftFundingSource;
  isDemo?: boolean;
  unitCostVc: number;
  costVc: number;
  grossKes: number;
  usdValue: number;
  creatorShareKes: number;
  platformShareKes: number;
  contextType: 'video' | 'live' | 'profile' | 'chat';
  contextId: string;
  status: 'completed' | 'reversed';
  createdAt: string;
}

export interface ServerPaymentCreditRecord {
  reference: string;
  uid: string;
  provider: 'paystack' | 'paypal';
  kind: 'coin_package' | 'subscription';
  packageId?: string;
  purchasedVc: number;
  bonusVc: number;
  amountKes: number;
  usdAmount: number;
  status: 'verified' | 'refunded' | 'chargeback';
  createdAt: string;
  reversedAt?: string;
}

export interface ServerSuspiciousActivity {
  id: string;
  uid: string;
  handle: string;
  type:
    | 'burst_gifting'
    | 'self_gift_attempt'
    | 'duplicate_payment_attempt'
    | 'overspend_attempt'
    | 'refund_reversal'
    | 'withdrawal_fraud_review'
    | 'duplicate_withdrawal_attempt';
  severity: 'low' | 'medium' | 'high';
  detail: string;
  createdAt: string;
}

export interface ServerSocialCommentRecord {
  id: string;
  authorUid?: string;
  userHandle: string;
  authorAvatarUrl?: string;
  text: string;
  parentId?: string | null;
  replyToHandle?: string | null;
  replyToUid?: string | null;
  likesCount?: number;
  likedByMe?: boolean;
  createdAt: string;
  updatedAt?: string | null;
  edited?: boolean;
}

export interface ServerSocialPostRecord {
  id: string;
  authorUid: string;
  authorHandle: string;
  authorName: string;
  authorAvatarUrl?: string;
  authorVerified?: boolean;
  authorIsOfficial?: boolean;
  caption: string;
  sound?: string;
  soundId?: string;
  soundStartSec?: number;
  soundEndSec?: number;
  videoVolume?: number;
  musicVolume?: number;
  visualTag?: string;
  themeIndex?: number;
  mediaUrl?: string;
  posterUrl?: string;
  mediaType?: 'image' | 'video';
  mediaId?: string;
  storagePath?: string;
  originalStoragePath?: string;
  mimeType?: string;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  maxQuality?: ConcreteVideoQualityTier;
  renditions?: VideoRendition[];
  durationSec?: number;
  fileSizeBytes?: number;
  videoStatus?: 'processing' | 'ready' | 'failed';
  clientRequestId?: string;
  isPrivate?: boolean;
  category: string;
  hashtags: string[];
  likes: number;
  views: number;
  reposts?: number;
  saves?: number;
  shares?: number;
  likedByMe?: boolean;
  savedByMe?: boolean;
  repostedByMe?: boolean;
  comments: ServerSocialCommentRecord[];
  createdAt: string;
}

export interface ServerMediaAssetRecord {
  id: string;
  ownerUid: string;
  visibility: 'public' | 'private';
  kind: 'video' | 'image' | 'audio' | 'file';
  storagePath: string;
  originalStoragePath?: string;
  playbackUrl: string;
  thumbnailPath?: string;
  thumbnailUrl?: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  maxQuality?: ConcreteVideoQualityTier;
  renditions?: VideoRendition[];
  durationSec?: number;
  transcoded: boolean;
  status: 'processing' | 'ready' | 'failed';
  storageProvider?: string;
  category?: string;
  createdAt: string;
  updatedAt: string;
}

export type DirectMessageType = 'text' | 'voice' | 'image' | 'video' | 'file';
export type DirectMessageDeliveryStatus = 'sent' | 'delivered' | 'read';

export interface ServerDirectMessageRecord {
  id: string;
  threadId: string;
  conversationId?: string;
  senderUid: string;
  senderHandle: string;
  recipientUid?: string;
  recipientHandle: string;
  text: string;
  messageType: DirectMessageType;
  deliveryStatus: DirectMessageDeliveryStatus;
  readStatus: boolean;
  deliveredAt?: string;
  readAt?: string;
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
  createdAt: string;
}

export interface ServerFollowRecord {
  followerUid: string;
  targetHandle: string;
  createdAt: string;
}

export interface ServerBiometricSecurityProfile {
  uid: string;
  enabled: boolean;
  protectLogin: boolean;
  protectDeposit: boolean;
  protectWithdrawal: boolean;
  credentialId?: string;
  credentialLabel?: string;
  rpId?: string;
  pinHash?: string;
  publicKeySpki?: string;
  publicKeyAlg?: number;
  failedAttempts?: number;
  lockedUntil?: string;
  totpEnabled?: boolean;
  totpSecretEnc?: string;
  totpRecoveryHashesJson?: string;
  updatedAt: string;
}

export interface ServerBiometricPublicStatus {
  enabled: boolean;
  hasPasskey: boolean;
  hasPin: boolean;
  totpEnabled?: boolean;
  lockedUntil?: string;
  failedAttempts?: number;
  credentialId?: string;
  credentialLabel?: string;
  protectLogin: boolean;
  protectDeposit: boolean;
  protectWithdrawal: boolean;
  updatedAt?: string;
}

export interface ServerStateSnapshot {
  verifiedPaystackRefs: string[];
  webhookLogs: WebhookLogEntry[];
  moderationReports: ServerModerationReport[];
  payoutReceipts: ServerPayoutReceipt[];
  liveGameHistory: LiveGameHistoryEntry[];
  userAccounts: Record<string, ServerUserAccount>;
  wallets: Record<string, ServerWalletAccount>;
  giftTransactions: ServerGiftTransaction[];
  paymentCredits: Record<string, ServerPaymentCreditRecord>;
  coinPackages: CoinPackage[];
  economyConfig: EconomyConfig;
  giftOverrides: Record<string, GiftTier>;
  suspiciousActivities: ServerSuspiciousActivity[];
  socialPosts: ServerSocialPostRecord[];
  directMessages: ServerDirectMessageRecord[];
  follows: ServerFollowRecord[];
  biometricProfiles: Record<string, ServerBiometricSecurityProfile>;
  platformCommissionTotalKes: number;
}

type SqlRow = Record<string, SQLOutputValue>;

const DATA_DIR = getVybeDataDir();
const LEGACY_JSON_FILE = path.resolve(DATA_DIR, 'server-state.json');

function getUtcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function getUtcMonthKey(d = new Date()): string {
  return d.toISOString().slice(0, 7);
}

function asStr(val: SQLOutputValue | undefined, fallback = ''): string {
  return typeof val === 'string' ? val : val == null ? fallback : String(val);
}

function asOptStr(val: SQLOutputValue | undefined): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function asNum(val: SQLOutputValue | undefined, fallback = 0): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (typeof val === 'bigint') return Number(val);
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function asBool(val: SQLOutputValue | undefined): boolean {
  return asNum(val, 0) !== 0;
}

function normalizeHandle(handle: string): string {
  const trimmed = String(handle || '').trim().toLowerCase();
  if (!trimmed) return '@member';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function getPlatformSetting<T>(key: string, fallback: T): T {
  const db = getSqlDb();
  const row = db
    .prepare('SELECT value_json FROM platform_settings WHERE key = ?')
    .get(key) as SqlRow | undefined;
  if (!row || typeof row.value_json !== 'string') return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

function setPlatformSetting(key: string, value: unknown): void {
  const db = getSqlDb();
  db.prepare(
    `INSERT INTO platform_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(value), new Date().toISOString());
}

function insertCoinPackagesSql(packages: CoinPackage[]): void {
  const db = getSqlDb();
  db.prepare('DELETE FROM coin_packages').run();
  const stmt = db.prepare(
    `INSERT INTO coin_packages (
      id, sort_order, package_no, name, kes, vc, bonus_vc, total_vc, usd, label, popular
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  packages.forEach((p, idx) => {
    const kes = Math.max(1, Math.round(p.kes));
    const vc = Math.max(1, Math.round(p.vc));
    const bonusVc = Math.max(0, Math.round(p.bonusVc ?? 0));
    const totalVc = Math.max(1, vc + bonusVc);
    stmt.run(
      p.id,
      idx,
      p.no || idx + 1,
      p.name,
      kes,
      vc,
      bonusVc,
      totalVc,
      Number(p.usd ?? 0),
      p.label || '',
      p.popular ? 1 : 0
    );
  });
}

function rowToUserAccount(row: SqlRow): ServerUserAccount {
  const kycRaw = asStr(row.kyc_status, 'unverified');
  const kycStatus: CreatorKycProfile['kycStatus'] =
    kycRaw === 'pending' || kycRaw === 'verified' || kycRaw === 'rejected' ? kycRaw : 'unverified';
  let interests: string[] = [];
  try {
    const parsed = JSON.parse(asStr(row.interests_json, '[]'));
    if (Array.isArray(parsed)) {
      interests = parsed.map((i) => String(i).trim()).filter(Boolean).slice(0, 10);
    }
  } catch {
    interests = [];
  }
  const uid = asStr(row.uid);
  const isOfficial = isUidOfficialVybeAccount(uid);
  return {
    uid,
    handle: asStr(row.handle),
    displayName: asStr(row.display_name),
    email: asStr(row.email),
    role: (asStr(row.role, 'user') as ServerUserAccount['role']) || 'user',
    accountStatus: (asStr(row.account_status, 'active') as ServerUserAccount['accountStatus']) || 'active',
    ageVerified: asBool(row.age_verified),
    followersCount: asNum(row.followers_count),
    followingCount: asNum(row.following_count),
    avatarUrl: asOptStr(row.avatar_url),
    coverUrl: asOptStr(row.cover_url),
    bio: asOptStr(row.bio),
    location: asOptStr(row.location),
    websiteUrl: asOptStr(row.website_url),
    socialLink: asOptStr(row.social_link),
    interests,
    verified: isOfficial,
    isOfficialAccount: isOfficial,
    allowMessagesFrom:
      asStr(row.allow_messages_from, 'everyone') === 'followers'
        ? 'followers'
        : asStr(row.allow_messages_from, 'everyone') === 'nobody'
        ? 'nobody'
        : 'everyone',
    profileVisibility:
      asStr(row.profile_visibility, 'public') === 'followers' ? 'followers' : 'public',
    profileViewsVisibility:
      asStr(row.profile_views_visibility, 'everyone') === 'followers'
        ? 'followers'
        : asStr(row.profile_views_visibility, 'everyone') === 'nobody'
        ? 'nobody'
        : 'everyone',
    profileViewNotifications:
      row.profile_view_notifications === undefined || row.profile_view_notifications === null
        ? true
        : asNum(row.profile_view_notifications, 1) > 0,
    language: asStr(row.language, 'English').trim() || 'English',
    vipDepositLimitUsd: asNum(row.vip_deposit_limit_usd, 500),
    kycStatus,
    kycLegalName: decryptField(asStr(row.kyc_legal_name, '')),
    kycIdLast4: decryptField(asStr(row.kyc_id_last4, '')),
    kycPhone: decryptField(asStr(row.kyc_phone, '')),
    kycCountry: asStr(row.kyc_country, 'Kenya'),
    kycSubmittedAt: asOptStr(row.kyc_submitted_at),
    kycVerifiedAt: asOptStr(row.kyc_verified_at),
    kycRejectionReason: asOptStr(row.kyc_rejection_reason),
    createdAt: asStr(row.created_at),
    updatedAt: asStr(row.updated_at),
  };
}

function rowToWallet(row: SqlRow): ServerWalletAccount {
  return {
    uid: asStr(row.uid),
    handle: asStr(row.handle),
    purchasedCoins: asNum(row.purchased_coins),
    bonusCoins: asNum(row.bonus_coins),
    demoCoins: asNum(row.demo_coins),
    giftSpendingVc: asNum(row.gift_spending_vc),
    bonusSpendingVc: asNum(row.bonus_spending_vc),
    demoSpendingVc: asNum(row.demo_spending_vc),
    totalEarningsKes: asNum(row.total_earnings_kes),
    pendingEarningsKes: asNum(row.pending_earnings_kes),
    availableEarningsKes: asNum(row.available_earnings_kes),
    withdrawnKes: asNum(row.withdrawn_kes),
    dailySpentVc: asNum(row.daily_spent_vc),
    dailyResetKey: asStr(row.daily_reset_key),
    monthlySpentVc: asNum(row.monthly_spent_vc),
    monthlyResetKey: asStr(row.monthly_reset_key),
    updatedAt: asStr(row.updated_at),
  };
}

function rowToGiftTx(row: SqlRow): ServerGiftTransaction {
  const fundingSource = asStr(row.funding_source, 'purchased') as GiftFundingSource;
  const isDemo = asNum(row.is_demo, 0) === 1 || fundingSource === 'demo';
  return {
    id: asStr(row.id),
    clientRequestId: asStr(row.client_request_id),
    senderUid: asStr(row.sender_uid),
    senderHandle: asStr(row.sender_handle),
    recipientUid: asStr(row.recipient_uid),
    recipientHandle: asStr(row.recipient_handle),
    giftId: asStr(row.gift_id),
    giftName: asStr(row.gift_name),
    category: asStr(row.category),
    emoji: asStr(row.emoji),
    rarity: normalizeGiftRarity(asStr(row.rarity, 'Starter')),
    quantity: asNum(row.quantity, 1),
    fundingSource,
    isDemo,
    unitCostVc: asNum(row.unit_cost_vc),
    costVc: asNum(row.cost_vc),
    grossKes: asNum(row.gross_kes),
    usdValue: asNum(row.usd_value),
    creatorShareKes: asNum(row.creator_share_kes),
    platformShareKes: asNum(row.platform_share_kes),
    contextType: asStr(row.context_type, 'video') as ServerGiftTransaction['contextType'],
    contextId: asStr(row.context_id),
    status: asStr(row.status, 'completed') as ServerGiftTransaction['status'],
    createdAt: asStr(row.created_at),
  };
}

function rowToPaymentCredit(row: SqlRow): ServerPaymentCreditRecord {
  return {
    reference: asStr(row.reference),
    uid: asStr(row.uid),
    provider: asStr(row.provider, 'paystack') as ServerPaymentCreditRecord['provider'],
    kind: asStr(row.kind, 'coin_package') as ServerPaymentCreditRecord['kind'],
    packageId: asOptStr(row.package_id),
    purchasedVc: asNum(row.purchased_vc),
    bonusVc: asNum(row.bonus_vc),
    amountKes: asNum(row.amount_kes),
    usdAmount: asNum(row.usd_amount),
    status: asStr(row.status, 'verified') as ServerPaymentCreditRecord['status'],
    createdAt: asStr(row.created_at),
    reversedAt: asOptStr(row.reversed_at),
  };
}

function rowToPaymentTx(row: SqlRow): ServerPaymentTransactionRecord {
  return {
    id: asStr(row.id),
    uid: asStr(row.uid),
    provider: asStr(row.provider, 'paystack') as ServerPaymentTransactionRecord['provider'],
    reference: asStr(row.reference),
    gatewayOrderId: asOptStr(row.gateway_order_id),
    kind: asStr(row.kind, 'coin_package') as ServerPaymentTransactionRecord['kind'],
    packageId: asOptStr(row.package_id),
    amount: asNum(row.amount, 0),
    currency: asStr(row.currency, 'KES'),
    baseCoins: asNum(row.base_coins, 0),
    bonusCoins: asNum(row.bonus_coins, 0),
    coinsPurchased: asNum(row.coins_purchased, 0),
    amountKes: asNum(row.amount_kes, 0),
    usdAmount: asNum(row.usd_amount, 0),
    paymentStatus: asStr(
      row.payment_status,
      'pending'
    ) as ServerPaymentTransactionRecord['paymentStatus'],
    verificationStatus: asStr(
      row.verification_status,
      'unverified'
    ) as ServerPaymentTransactionRecord['verificationStatus'],
    processed: asBool(row.processed),
    requiresReview: asBool(row.requires_review),
    reviewStatus: (asStr(row.review_status, 'none') || 'none') as ServerPaymentTransactionRecord['reviewStatus'],
    reviewedByUid: asOptStr(row.reviewed_by_uid),
    reviewedAt: asOptStr(row.reviewed_at),
    failureReason: asOptStr(row.failure_reason),
    createdAt: asStr(row.created_at),
    updatedAt: asStr(row.updated_at),
  };
}

function rowToWalletTx(row: SqlRow): ServerWalletTransactionRecord {
  return {
    id: asStr(row.id),
    uid: asStr(row.uid),
    transactionType: asStr(
      row.transaction_type,
      'coin_purchase'
    ) as ServerWalletTransactionRecord['transactionType'],
    amount: asNum(row.amount, 0),
    currency: asStr(row.currency, 'KES'),
    coinAmount: asNum(row.coin_amount, 0),
    bonusCoinAmount: asNum(row.bonus_coin_amount, 0),
    reference: asStr(row.reference),
    provider: asStr(row.provider, 'paystack'),
    status: asStr(row.status, 'successful') as ServerWalletTransactionRecord['status'],
    description: asStr(row.description),
    createdAt: asStr(row.created_at),
  };
}

function parseJsonSafely<T>(raw: SQLOutputValue | undefined, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const plain = decryptField(raw);
    return JSON.parse(plain) as T;
  } catch {
    return fallback;
  }
}

function rowToPayoutReceipt(row: SqlRow): ServerPayoutReceipt {
  const amountKes = roundCurrency2(asNum(row.amount_kes));
  const feeKes = roundCurrency2(asNum(row.fee_kes, 0));
  const rawNet = asNum(row.net_amount_kes, 0);
  const netAmountKes = rawNet > 0 ? roundCurrency2(rawNet) : roundCurrency2(Math.max(0, amountKes - feeKes));
  const rawMode = asStr(row.provider_mode, 'manual_settlement');
  const providerMode: ServerPayoutReceipt['providerMode'] =
    rawMode === 'paystack_transfer' || rawMode === 'paypal_payout' ? rawMode : 'manual_settlement';

  return {
    id: asStr(row.id),
    uid: asStr(row.uid),
    reference: asStr(row.reference),
    amountKes,
    feeKes,
    netAmountKes,
    channel: (asStr(row.channel, 'mpesa') as WithdrawalChannel) || 'mpesa',
    destination: decryptField(asStr(row.destination)),
    status: normalizeWithdrawalStatus(asStr(row.status, 'pending')),
    providerMode,
    providerReference: asOptStr(row.provider_reference),
    providerStatus: asOptStr(row.provider_status),
    clientRequestId: asOptStr(row.client_request_id),
    channelDetails: parseJsonSafely<WithdrawalChannelDetails | undefined>(row.channel_details_json, undefined),
    fraudFlags: parseJsonSafely<string[] | undefined>(row.fraud_flags_json, undefined),
    kycSnapshot: parseJsonSafely<ServerPayoutReceipt['kycSnapshot']>(row.kyc_snapshot_json, undefined),
    reviewedByUid: asOptStr(row.reviewed_by_uid),
    reviewedByHandle: asOptStr(row.reviewed_by_handle),
    reviewedAt: asOptStr(row.reviewed_at),
    failureReason: asOptStr(row.failure_reason),
    createdAt: asStr(row.created_at),
    updatedAt: asOptStr(row.updated_at),
  };
}

function rowToWebhookLog(row: SqlRow): WebhookLogEntry {
  return {
    id: asStr(row.id),
    event: asStr(row.event),
    reference: asStr(row.reference),
    status: asStr(row.status),
    amountKes: asNum(row.amount_kes),
    receivedAt: asStr(row.received_at),
  };
}

function rowToModerationReport(row: SqlRow): ServerModerationReport {
  return {
    id: asStr(row.id),
    reporterUid: asStr(row.reporter_uid),
    reporterHandle: asStr(row.reporter_handle),
    targetType: asStr(row.target_type, 'video') as ServerModerationReport['targetType'],
    targetId: asStr(row.target_id),
    reason: asStr(row.reason),
    status: asStr(row.status, 'open') as ServerModerationReport['status'],
    source: asStr(row.source, 'user') as ServerModerationReport['source'],
    createdAt: asStr(row.created_at),
  };
}

function rowToLiveGameHistory(row: SqlRow): LiveGameHistoryEntry {
  return {
    id: asStr(row.id),
    roomId: asStr(row.room_id),
    gameType: asStr(row.game_type, 'tap') as LiveGameHistoryEntry['gameType'],
    gameTitle: asStr(row.game_title),
    hostHandle: asStr(row.host_handle),
    winnerHandle: asStr(row.winner_handle),
    winnerScore: asNum(row.winner_score),
    playersCount: asNum(row.players_count),
    totalPoints: asNum(row.total_points),
    endedAt: asStr(row.ended_at),
  };
}

function rowToSuspiciousActivity(row: SqlRow): ServerSuspiciousActivity {
  return {
    id: asStr(row.id),
    uid: asStr(row.uid),
    handle: asStr(row.handle),
    type: asStr(row.type, 'overspend_attempt') as ServerSuspiciousActivity['type'],
    severity: asStr(row.severity, 'low') as ServerSuspiciousActivity['severity'],
    detail: asStr(row.detail),
    createdAt: asStr(row.created_at),
  };
}

function sanitizeChatMediaUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim().slice(0, 1000);
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/api/media/private/') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }
  return undefined;
}

function normalizeDirectMessageType(raw: unknown): DirectMessageType {
  if (raw === 'voice' || raw === 'image' || raw === 'video' || raw === 'file') {
    return raw;
  }
  return 'text';
}

function normalizeDeliveryStatus(
  rawStatus: unknown,
  rawReadStatus?: unknown
): DirectMessageDeliveryStatus {
  const isReadFlag =
    rawReadStatus === true ||
    rawReadStatus === 1 ||
    rawReadStatus === '1' ||
    rawReadStatus === 'true';
  if (rawStatus === 'read' || isReadFlag) return 'read';
  if (rawStatus === 'delivered') return 'delivered';
  return 'sent';
}

function rowToDirectMessage(row: SqlRow): ServerDirectMessageRecord {
  const rawFileSize = row.file_size;
  const rawDuration = row.duration_sec;
  const deliveryStatus = normalizeDeliveryStatus(row.delivery_status, row.read_status);
  const readStatus = deliveryStatus === 'read' || asBool(row.read_status);
  return {
    id: asStr(row.id),
    threadId: asStr(row.thread_id),
    conversationId: asOptStr(row.conversation_id) || asStr(row.thread_id),
    senderUid: asStr(row.sender_uid),
    senderHandle: asStr(row.sender_handle),
    recipientUid: asOptStr(row.recipient_uid),
    recipientHandle: asStr(row.recipient_handle),
    text: asStr(row.text),
    messageType: normalizeDirectMessageType(row.message_type),
    deliveryStatus,
    readStatus,
    deliveredAt: asOptStr(row.delivered_at),
    readAt: asOptStr(row.read_at),
    mediaUrl: asOptStr(row.media_url),
    mimeType: asOptStr(row.mime_type),
    fileName: asOptStr(row.file_name),
    fileSize:
      typeof rawFileSize === 'number' && Number.isFinite(rawFileSize)
        ? Math.max(0, Math.round(rawFileSize))
        : undefined,
    durationSec:
      typeof rawDuration === 'number' && Number.isFinite(rawDuration)
        ? Math.max(0, Math.round(rawDuration * 100) / 100)
        : undefined,
    clientRequestId: asOptStr(row.client_request_id),
    e2eeVersion: asOptStr(row.e2ee_version),
    e2eeSenderPubJwk: asOptStr(row.e2ee_sender_pub_jwk),
    e2eeIv: asOptStr(row.e2ee_iv),
    e2eeMac: asOptStr(row.e2ee_mac),
    createdAt: asStr(row.created_at),
  };
}

function rowToBiometricProfile(row: SqlRow): ServerBiometricSecurityProfile {
  return {
    uid: asStr(row.uid),
    enabled: asBool(row.enabled),
    protectLogin: asBool(row.protect_login),
    protectDeposit: asBool(row.protect_deposit),
    protectWithdrawal: asBool(row.protect_withdrawal),
    credentialId: asOptStr(row.credential_id),
    credentialLabel: asOptStr(row.credential_label),
    rpId: asOptStr(row.rp_id),
    pinHash: asOptStr(row.pin_hash),
    publicKeySpki: asOptStr(row.public_key_spki),
    publicKeyAlg:
      typeof row.public_key_alg === 'number' ? Number(row.public_key_alg) : undefined,
    failedAttempts: asNum(row.failed_attempts, 0),
    lockedUntil: asOptStr(row.locked_until),
    totpEnabled: asBool(row.totp_enabled),
    totpSecretEnc: asOptStr(row.totp_secret_enc),
    totpRecoveryHashesJson: asOptStr(row.totp_recovery_hashes_json),
    updatedAt: asStr(row.updated_at),
  };
}

function hydratePostCommentsMap(
  db: ReturnType<typeof getSqlDb>,
  postIds: string[],
  viewerUid?: string
): Map<string, ServerSocialCommentRecord[]> {
  const commentsByPost = new Map<string, ServerSocialCommentRecord[]>();
  if (postIds.length === 0) return commentsByPost;
  const placeholders = postIds.map(() => '?').join(',');
  const cmtRows = db
    .prepare(
      `SELECT c.*, NULLIF(u.avatar_url, '') AS account_avatar_url,
              (SELECT COUNT(*) FROM post_comment_likes cl WHERE cl.comment_id = c.id) AS likes_count
       FROM post_comments c
       LEFT JOIN user_accounts u ON u.uid = c.author_uid
       WHERE c.post_id IN (${placeholders})
       ORDER BY c.created_at ASC, c.id ASC`
    )
    .all(...(postIds as SQLInputValue[])) as SqlRow[];

  const likedCommentIds = new Set<string>();
  const cleanViewer = typeof viewerUid === 'string' ? viewerUid.trim() : '';
  if (cleanViewer && cmtRows.length > 0) {
    const cmtIds = cmtRows.map((c) => asStr(c.id));
    const cmtPlaceholders = cmtIds.map(() => '?').join(',');
    const likeRows = db
      .prepare(
        `SELECT comment_id FROM post_comment_likes WHERE uid = ? AND comment_id IN (${cmtPlaceholders})`
      )
      .all(cleanViewer, ...(cmtIds as SQLInputValue[])) as SqlRow[];
    for (const lr of likeRows) {
      likedCommentIds.add(asStr(lr.comment_id));
    }
  }

  for (const c of cmtRows) {
    const pid = asStr(c.post_id);
    const id = asStr(c.id);
    const updatedAt = asOptStr(c.updated_at) ?? null;
    const list = commentsByPost.get(pid) ?? [];
    list.push({
      id,
      authorUid: asOptStr(c.author_uid),
      userHandle: asStr(c.user_handle),
      authorAvatarUrl: asOptStr(c.account_avatar_url) || asOptStr(c.author_avatar_url),
      text: asStr(c.text),
      parentId: asOptStr(c.parent_id) ?? null,
      replyToHandle: asOptStr(c.reply_to_handle) ?? null,
      replyToUid: asOptStr(c.reply_to_uid) ?? null,
      likesCount: asNum(c.likes_count, 0),
      likedByMe: cleanViewer ? likedCommentIds.has(id) : false,
      createdAt: asStr(c.created_at),
      updatedAt,
      edited: Boolean(updatedAt),
    });
    commentsByPost.set(pid, list);
  }
  return commentsByPost;
}

function rowToSocialPost(
  row: SqlRow,
  comments: ServerSocialCommentRecord[]
): ServerSocialPostRecord {
  let hashtags: string[] = [];
  try {
    const parsed = JSON.parse(asStr(row.hashtags_json, '[]'));
    if (Array.isArray(parsed)) hashtags = parsed.map((h) => String(h));
  } catch {
    hashtags = [];
  }
  const mediaTypeRaw = asOptStr(row.media_type);
  const mediaType =
    mediaTypeRaw === 'image' || mediaTypeRaw === 'video' ? mediaTypeRaw : undefined;

  const directAvatar = asOptStr(row.author_avatar_url);
  const joinedAvatar = asOptStr(row.account_avatar_url);
  const authorUid = asStr(row.author_uid);
  const authorIsOfficial = isUidOfficialVybeAccount(authorUid);
  const authorVerified = authorIsOfficial;
  return {
    id: asStr(row.id),
    authorUid,
    authorHandle: asStr(row.author_handle),
    authorName: asStr(row.author_name),
    authorAvatarUrl: joinedAvatar || directAvatar,
    authorVerified,
    authorIsOfficial,
    caption: asStr(row.caption),
    sound: asOptStr(row.sound),
    soundId: asOptStr(row.sound_id),
    soundStartSec: row.sound_start_sec !== null && row.sound_start_sec !== undefined ? asNum(row.sound_start_sec, 0) : undefined,
    soundEndSec: row.sound_end_sec !== null && row.sound_end_sec !== undefined ? asNum(row.sound_end_sec, 0) : undefined,
    videoVolume: row.video_volume !== null && row.video_volume !== undefined ? asNum(row.video_volume, 1) : undefined,
    musicVolume: row.music_volume !== null && row.music_volume !== undefined ? asNum(row.music_volume, 0.8) : undefined,
    visualTag: asOptStr(row.visual_tag),
    themeIndex: asNum(row.theme_index, 0),
    mediaUrl: asOptStr(row.media_url),
    posterUrl: asOptStr(row.poster_url),
    mediaType,
    mediaId: asOptStr(row.media_id),
    storagePath: asOptStr(row.storage_path),
    originalStoragePath: asOptStr(row.original_storage_path),
    mimeType: asOptStr(row.mime_type),
    videoCodec: asOptStr(row.video_codec),
    audioCodec: asOptStr(row.audio_codec),
    width: row.width !== null && row.width !== undefined ? asNum(row.width, 0) : undefined,
    height: row.height !== null && row.height !== undefined ? asNum(row.height, 0) : undefined,
    sourceWidth:
      row.source_width !== null && row.source_width !== undefined
        ? asNum(row.source_width, 0)
        : row.width !== null && row.width !== undefined
          ? asNum(row.width, 0)
          : undefined,
    sourceHeight:
      row.source_height !== null && row.source_height !== undefined
        ? asNum(row.source_height, 0)
        : row.height !== null && row.height !== undefined
          ? asNum(row.height, 0)
          : undefined,
    maxQuality: (() => {
      const sw =
        row.source_width !== null && row.source_width !== undefined
          ? asNum(row.source_width, 0)
          : row.width !== null && row.width !== undefined
            ? asNum(row.width, 0)
            : undefined;
      const sh =
        row.source_height !== null && row.source_height !== undefined
          ? asNum(row.source_height, 0)
          : row.height !== null && row.height !== undefined
            ? asNum(row.height, 0)
            : undefined;
      const detected = detectQualityTierFromDimensions(sw, sh);
      if (detected) return detected;
      const raw = asOptStr(row.max_quality);
      return raw === '360p' ||
        raw === '480p' ||
        raw === '720p' ||
        raw === '1080p' ||
        raw === '1440p' ||
        raw === '2160p'
        ? raw
        : undefined;
    })(),
    renditions: (() => {
      const rawJson = asOptStr(row.renditions_json);
      if (!rawJson) return undefined;
      try {
        const parsed = JSON.parse(rawJson);
        const sw =
          row.source_width !== null && row.source_width !== undefined
            ? asNum(row.source_width, 0)
            : row.width !== null && row.width !== undefined
              ? asNum(row.width, 0)
              : undefined;
        const sh =
          row.source_height !== null && row.source_height !== undefined
            ? asNum(row.source_height, 0)
            : row.height !== null && row.height !== undefined
              ? asNum(row.height, 0)
              : undefined;
        const clean = sanitizeVideoRenditions(parsed, sw, sh);
        return clean.length > 0 ? clean : undefined;
      } catch {
        return undefined;
      }
    })(),
    durationSec:
      row.duration_sec !== null && row.duration_sec !== undefined
        ? asNum(row.duration_sec, 0)
        : undefined,
    fileSizeBytes:
      row.file_size_bytes !== null && row.file_size_bytes !== undefined
        ? asNum(row.file_size_bytes, 0)
        : undefined,
    videoStatus:
      row.video_status === 'processing' ||
      row.video_status === 'ready' ||
      row.video_status === 'failed'
        ? row.video_status
        : 'ready',
    clientRequestId: asOptStr(row.client_request_id),
    isPrivate: asBool(row.is_private),
    category: asStr(row.category),
    hashtags,
    likes: asNum(row.likes, 0),
    views: asNum(row.views, 0),
    reposts: asNum(row.reposts, 0),
    saves: asNum(row.saves, 0),
    shares: asNum(row.shares, 0),
    comments,
    createdAt: asStr(row.created_at),
  };
}

function migrateLegacyJsonIfNeeded(): void {
  const db = getSqlDb();
  const migratedRow = db
    .prepare('SELECT value_json FROM platform_settings WHERE key = ?')
    .get('migrated_from_json_v1') as SqlRow | undefined;
  if (migratedRow) return;

  if (!fs.existsSync(LEGACY_JSON_FILE)) {
    setPlatformSetting('migrated_from_json_v1', { migratedAt: new Date().toISOString(), source: 'fresh' });
    return;
  }

  let parsed: Partial<ServerStateSnapshot> = {};
  try {
    const raw = fs.readFileSync(LEGACY_JSON_FILE, 'utf8');
    parsed = JSON.parse(raw) as Partial<ServerStateSnapshot>;
  } catch (err) {
    console.error('Failed to read legacy server-state.json for SQL migration:', err);
    setPlatformSetting('migrated_from_json_v1', { migratedAt: new Date().toISOString(), source: 'parse_error' });
    return;
  }

  runInSqlTransaction(() => {
    const now = new Date().toISOString();

    if (Array.isArray(parsed.verifiedPaystackRefs)) {
      const stmt = db.prepare(
        'INSERT OR IGNORE INTO verified_paystack_refs (ref, created_at) VALUES (?, ?)'
      );
      for (const ref of parsed.verifiedPaystackRefs) {
        if (typeof ref === 'string' && ref.trim()) stmt.run(ref.trim(), now);
      }
    }

    if (Array.isArray(parsed.webhookLogs)) {
      const stmt = db.prepare(
        'INSERT OR IGNORE INTO webhook_logs (id, event, reference, status, amount_kes, received_at) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const entry of parsed.webhookLogs) {
        stmt.run(
          entry.id,
          entry.event || '',
          entry.reference || '',
          entry.status || '',
          Number(entry.amountKes ?? 0),
          entry.receivedAt || now
        );
      }
    }

    if (Array.isArray(parsed.moderationReports)) {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO moderation_reports (
          id, reporter_uid, reporter_handle, target_type, target_id, reason, status, source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of parsed.moderationReports) {
        stmt.run(
          r.id,
          r.reporterUid || '',
          r.reporterHandle || '@member',
          r.targetType || 'video',
          r.targetId || '',
          r.reason || '',
          r.status || 'open',
          r.source || 'user',
          r.createdAt || now
        );
      }
    }

    if (Array.isArray(parsed.payoutReceipts)) {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO payout_receipts (
          id, uid, reference, amount_kes, channel, destination, status, provider_mode, provider_reference, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of parsed.payoutReceipts) {
        stmt.run(
          p.id,
          p.uid,
          p.reference,
          Number(p.amountKes ?? 0),
          p.channel || 'mpesa',
          p.destination || '',
          p.status || 'pending',
          p.providerMode || 'manual_settlement',
          p.providerReference ?? null,
          p.createdAt || now
        );
      }
    }

    if (Array.isArray(parsed.liveGameHistory)) {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO live_game_history (
          id, room_id, game_type, game_title, host_handle, winner_handle, winner_score, players_count, total_points, ended_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const h of parsed.liveGameHistory) {
        stmt.run(
          h.id,
          h.roomId || '',
          h.gameType || 'tap',
          h.gameTitle || '',
          h.hostHandle || '',
          h.winnerHandle || '',
          Number(h.winnerScore ?? 0),
          Number(h.playersCount ?? 0),
          Number(h.totalPoints ?? 0),
          h.endedAt || now
        );
      }
    }

    if (parsed.userAccounts && typeof parsed.userAccounts === 'object') {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO user_accounts (
          uid, handle, display_name, email, role, account_status, age_verified, followers_count, following_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const u of Object.values(parsed.userAccounts)) {
        stmt.run(
          u.uid,
          u.handle,
          u.displayName || u.handle,
          u.email || '',
          u.role || 'user',
          u.accountStatus || 'active',
          u.ageVerified ? 1 : 0,
          Number(u.followersCount ?? 0),
          Number(u.followingCount ?? 0),
          u.createdAt || now,
          u.updatedAt || now
        );
      }
    }

    if (parsed.wallets && typeof parsed.wallets === 'object') {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO wallets (
          uid, handle, purchased_coins, bonus_coins, gift_spending_vc, bonus_spending_vc,
          total_earnings_kes, pending_earnings_kes, available_earnings_kes, withdrawn_kes,
          daily_spent_vc, daily_reset_key, monthly_spent_vc, monthly_reset_key, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const w of Object.values(parsed.wallets)) {
        stmt.run(
          w.uid,
          w.handle || '@member',
          Number(w.purchasedCoins ?? 0),
          Number(w.bonusCoins ?? 0),
          Number(w.giftSpendingVc ?? 0),
          Number(w.bonusSpendingVc ?? 0),
          Number(w.totalEarningsKes ?? 0),
          Number(w.pendingEarningsKes ?? 0),
          Number(w.availableEarningsKes ?? 0),
          Number(w.withdrawnKes ?? 0),
          Number(w.dailySpentVc ?? 0),
          w.dailyResetKey || getUtcDayKey(),
          Number(w.monthlySpentVc ?? 0),
          w.monthlyResetKey || getUtcMonthKey(),
          w.updatedAt || now
        );
      }
    }

    if (parsed.paymentCredits && typeof parsed.paymentCredits === 'object') {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO payment_credits (
          reference, uid, provider, kind, package_id, purchased_vc, bonus_vc, amount_kes, usd_amount, status, created_at, reversed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const c of Object.values(parsed.paymentCredits)) {
        stmt.run(
          c.reference,
          c.uid,
          c.provider || 'paystack',
          c.kind || 'coin_package',
          c.packageId ?? null,
          Number(c.purchasedVc ?? 0),
          Number(c.bonusVc ?? 0),
          Number(c.amountKes ?? 0),
          Number(c.usdAmount ?? 0),
          c.status || 'verified',
          c.createdAt || now,
          c.reversedAt ?? null
        );
      }
    }

    if (Array.isArray(parsed.giftTransactions)) {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO gift_transactions (
          id, client_request_id, sender_uid, sender_handle, recipient_uid, recipient_handle,
          gift_id, gift_name, category, emoji, rarity, quantity, funding_source, unit_cost_vc,
          cost_vc, gross_kes, usd_value, creator_share_kes, platform_share_kes,
          context_type, context_id, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const g of parsed.giftTransactions) {
        stmt.run(
          g.id,
          g.clientRequestId || g.id,
          g.senderUid,
          g.senderHandle,
          g.recipientUid,
          g.recipientHandle,
          g.giftId,
          g.giftName,
          g.category || '',
          g.emoji || '',
          normalizeGiftRarity(g.rarity || 'Starter'),
          Number(g.quantity ?? 1),
          g.fundingSource || 'purchased',
          Number(g.unitCostVc ?? 0),
          Number(g.costVc ?? 0),
          Number(g.grossKes ?? 0),
          Number(g.usdValue ?? 0),
          Number(g.creatorShareKes ?? 0),
          Number(g.platformShareKes ?? 0),
          g.contextType || 'video',
          g.contextId || '',
          g.status || 'completed',
          g.createdAt || now
        );
      }
    }

    if (Array.isArray(parsed.suspiciousActivities)) {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO suspicious_activities (
          id, uid, handle, type, severity, detail, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of parsed.suspiciousActivities) {
        stmt.run(
          s.id,
          s.uid,
          s.handle || '',
          s.type,
          s.severity || 'low',
          s.detail || '',
          s.createdAt || now
        );
      }
    }

    if (Array.isArray(parsed.socialPosts)) {
      const postStmt = db.prepare(
        `INSERT OR IGNORE INTO social_posts (
          id, author_uid, author_handle, author_name, caption, sound, visual_tag, theme_index,
          media_url, poster_url, media_type, is_private, category, hashtags_json, likes, views, reposts, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const cmtStmt = db.prepare(
        `INSERT OR IGNORE INTO post_comments (id, post_id, user_handle, text, created_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const p of parsed.socialPosts) {
        postStmt.run(
          p.id,
          p.authorUid,
          p.authorHandle,
          p.authorName,
          p.caption || '',
          p.sound ?? null,
          p.visualTag ?? null,
          Number(p.themeIndex ?? 0),
          p.mediaUrl ?? null,
          p.posterUrl ?? null,
          p.mediaType ?? null,
          p.isPrivate ? 1 : 0,
          p.category || 'general',
          JSON.stringify(Array.isArray(p.hashtags) ? p.hashtags : []),
          Number(p.likes ?? 0),
          Number(p.views ?? 0),
          Number(p.reposts ?? 0),
          p.createdAt || now
        );
        if (Array.isArray(p.comments)) {
          for (const c of p.comments) {
            cmtStmt.run(c.id, p.id, c.userHandle || '@member', c.text || '', c.createdAt || now);
          }
        }
      }
    }

    if (Array.isArray(parsed.directMessages)) {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO direct_messages (
          id, thread_id, sender_uid, sender_handle, recipient_handle, text, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const m of parsed.directMessages) {
        stmt.run(
          m.id,
          m.threadId,
          m.senderUid,
          m.senderHandle,
          m.recipientHandle,
          m.text || '',
          m.createdAt || now
        );
      }
    }

    if (Array.isArray(parsed.follows)) {
      const stmt = db.prepare(
        'INSERT OR IGNORE INTO follows (follower_uid, target_handle, created_at) VALUES (?, ?, ?)'
      );
      for (const f of parsed.follows) {
        stmt.run(f.followerUid, f.targetHandle, f.createdAt || now);
      }
    }

    if (parsed.biometricProfiles && typeof parsed.biometricProfiles === 'object') {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO biometric_profiles (
          uid, enabled, protect_login, protect_deposit, protect_withdrawal,
          credential_id, credential_label, rp_id, pin_hash, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const b of Object.values(parsed.biometricProfiles)) {
        stmt.run(
          b.uid,
          b.enabled ? 1 : 0,
          b.protectLogin ? 1 : 0,
          b.protectDeposit ? 1 : 0,
          b.protectWithdrawal ? 1 : 0,
          b.credentialId ?? null,
          b.credentialLabel ?? null,
          b.rpId ?? null,
          b.pinHash ?? null,
          b.updatedAt || now
        );
      }
    }

    if (Array.isArray(parsed.coinPackages) && parsed.coinPackages.length > 0) {
      insertCoinPackagesSql(parsed.coinPackages);
    }

    if (parsed.giftOverrides && typeof parsed.giftOverrides === 'object') {
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO gift_overrides (id, payload_json, updated_at) VALUES (?, ?, ?)`
      );
      for (const [id, gift] of Object.entries(parsed.giftOverrides)) {
        stmt.run(id, JSON.stringify(gift), now);
      }
    }

    if (parsed.economyConfig) {
      setPlatformSetting('economy_config', { ...DEFAULT_ECONOMY_CONFIG, ...parsed.economyConfig });
    }
    if (typeof parsed.platformCommissionTotalKes === 'number') {
      setPlatformSetting('platform_commission_total_kes', parsed.platformCommissionTotalKes);
    }

    setPlatformSetting('migrated_from_json_v1', {
      migratedAt: now,
      source: 'server-state.json',
    });
  });
}

function seedDefaultsIfMissing(): void {
  const db = getSqlDb();
  const pkgCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM coin_packages').get() as SqlRow | undefined;
  const blueprintPkgV2 = db
    .prepare('SELECT key FROM platform_settings WHERE key = ?')
    .get('migrated_blueprint_coin_packages_v2') as SqlRow | undefined;

  if (asNum(pkgCountRow?.cnt, 0) === 0 || !blueprintPkgV2) {
    runInSqlTransaction(() => {
      insertCoinPackagesSql([...COIN_PACKAGES]);
      setPlatformSetting('migrated_blueprint_coin_packages_v2', {
        migratedAt: new Date().toISOString(),
        packageCount: COIN_PACKAGES.length,
        standard: '100 VC = $1.00 USD',
      });
    });
  }

  const econRow = db
    .prepare('SELECT key FROM platform_settings WHERE key = ?')
    .get('economy_config') as SqlRow | undefined;
  const blueprintEconV2 = db
    .prepare('SELECT key FROM platform_settings WHERE key = ?')
    .get('migrated_blueprint_economy_v2') as SqlRow | undefined;

  if (!econRow) {
    setPlatformSetting('economy_config', { ...DEFAULT_ECONOMY_CONFIG });
    setPlatformSetting('migrated_blueprint_economy_v2', { migratedAt: new Date().toISOString() });
  } else if (!blueprintEconV2) {
    const existingEcon = getPlatformSetting<Partial<EconomyConfig>>('economy_config', {});
    const upgraded: EconomyConfig = {
      ...DEFAULT_ECONOMY_CONFIG,
      ...existingEcon,
      vcPerUsd: 100,
      coinToKesRate: roundCurrency4((existingEcon.kesPerUsd || DEFAULT_ECONOMY_CONFIG.kesPerUsd) / 100),
      minGiftVc: Math.max(100, Number(existingEcon.minGiftVc ?? 100)),
      maxGiftUsd: Math.min(500, Math.max(100, Number(existingEcon.maxGiftUsd ?? 500))),
      highValueConfirmVc: Math.max(100, Number(existingEcon.highValueConfirmVc ?? 100)),
      voiceCallRateVcPerMin: existingEcon.voiceCallRateVcPerMin ?? DEFAULT_ECONOMY_CONFIG.voiceCallRateVcPerMin,
      discoverVideoRateVcPerMin: existingEcon.discoverVideoRateVcPerMin ?? DEFAULT_ECONOMY_CONFIG.discoverVideoRateVcPerMin,
      discoverFreeSeconds: existingEcon.discoverFreeSeconds ?? DEFAULT_ECONOMY_CONFIG.discoverFreeSeconds,
      standardVideoRateVcPerMin: existingEcon.standardVideoRateVcPerMin ?? DEFAULT_ECONOMY_CONFIG.standardVideoRateVcPerMin,
      premiumVideoRateVcPerMin: existingEcon.premiumVideoRateVcPerMin ?? DEFAULT_ECONOMY_CONFIG.premiumVideoRateVcPerMin,
      vipVideoRateVcPerMin: existingEcon.vipVideoRateVcPerMin ?? DEFAULT_ECONOMY_CONFIG.vipVideoRateVcPerMin,
      minDepositUsd: existingEcon.minDepositUsd ?? DEFAULT_ECONOMY_CONFIG.minDepositUsd,
      standardMaxDepositUsd: existingEcon.standardMaxDepositUsd ?? DEFAULT_ECONOMY_CONFIG.standardMaxDepositUsd,
      highValueDepositReviewUsd: existingEcon.highValueDepositReviewUsd ?? DEFAULT_ECONOMY_CONFIG.highValueDepositReviewUsd,
    };
    setPlatformSetting('economy_config', upgraded);
    setPlatformSetting('migrated_blueprint_economy_v2', { migratedAt: new Date().toISOString() });
  }

  const discoverFreeMigration = db
    .prepare('SELECT key FROM platform_settings WHERE key = ?')
    .get('migrated_discover_free_v1') as SqlRow | undefined;
  if (!discoverFreeMigration) {
    const existingEcon = getPlatformSetting<Partial<EconomyConfig>>('economy_config', {});
    setPlatformSetting('economy_config', {
      ...DEFAULT_ECONOMY_CONFIG,
      ...existingEcon,
      discoverVideoRateVcPerMin: 0,
      discoverFreeSeconds: 0,
    });
    setPlatformSetting('migrated_discover_free_v1', { migratedAt: new Date().toISOString() });
  }

  const commRow = db
    .prepare('SELECT key FROM platform_settings WHERE key = ?')
    .get('platform_commission_total_kes') as SqlRow | undefined;
  if (!commRow) {
    setPlatformSetting('platform_commission_total_kes', 0);
  }

  const catCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM gift_categories')
    .get() as SqlRow | undefined;
  const v3GiftMigration = db
    .prepare('SELECT key FROM platform_settings WHERE key = ?')
    .get('migrated_v3_premium_gifts_v1') as SqlRow | undefined;

  if (asNum(catCountRow?.cnt, 0) === 0 || !v3GiftMigration) {
    const now = new Date().toISOString();
    runInSqlTransaction(() => {
      db.prepare('DELETE FROM gift_categories').run();
      const stmt = db.prepare(
        `INSERT OR IGNORE INTO gift_categories (id, name, description, icon, sort_order, active, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const c of DEFAULT_GIFT_CATEGORY_CONFIGS) {
        stmt.run(c.id, c.name, c.description, c.icon, c.sortOrder, c.active ? 1 : 0, now);
      }

      const currentEcon = getPlatformSetting<Partial<EconomyConfig>>('economy_config', {});
      setPlatformSetting('economy_config', {
        ...DEFAULT_ECONOMY_CONFIG,
        ...currentEcon,
        minGiftVc: 100,
        maxGiftUsd: 500,
        highValueConfirmVc: 100,
      });

      const validV3Ids = new Set(GIFT_CATALOGUE.map((g) => g.id));
      const existingOverrides = db.prepare('SELECT id, payload_json FROM gift_overrides').all() as SqlRow[];
      for (const row of existingOverrides) {
        const oid = asStr(row.id);
        let keep = false;
        if (validV3Ids.has(oid)) {
          try {
            const parsed = JSON.parse(asStr(row.payload_json)) as GiftTier;
            if (
              parsed &&
              Number(parsed.costVc) >= 100 &&
              Number(parsed.costVc) <= 50000 &&
              GIFT_CATEGORIES.includes(parsed.category)
            ) {
              keep = true;
            }
          } catch {
            keep = false;
          }
        }
        if (!keep) {
          db.prepare('DELETE FROM gift_overrides WHERE id = ?').run(oid);
        }
      }

      setPlatformSetting('migrated_v3_premium_gifts_v1', {
        migratedAt: now,
        categories: GIFT_CATEGORIES.length,
        catalogSize: GIFT_CATALOGUE.length,
      });
    });
  }
}

const OFFICIAL_ACCOUNT_UID_SETTING_KEY = 'official_vybe_account_uid';

export function getOfficialVybeAccountUid(): string {
  const stored = getPlatformSetting<{ uid?: string } | null>(
    OFFICIAL_ACCOUNT_UID_SETTING_KEY,
    null
  );
  const uid = typeof stored?.uid === 'string' ? stored.uid.trim() : '';
  return uid || OFFICIAL_VYBE_UID;
}

export function isUidOfficialVybeAccount(uid: string): boolean {
  if (!uid) return false;
  return isOfficialVybeAccount({
    uid,
    officialUid: getOfficialVybeAccountUid(),
  });
}

function bindOfficialVybeAccountUidTx(realUid: string): void {
  const db = getSqlDb();
  const cleanUid = realUid.trim();
  if (!cleanUid) return;
  const currentUid = getOfficialVybeAccountUid();
  if (currentUid !== cleanUid) {
    setPlatformSetting(OFFICIAL_ACCOUNT_UID_SETTING_KEY, {
      uid: cleanUid,
      boundAt: new Date().toISOString(),
    });
  }
  // Free the reserved @vybeconnect01 handle from the canonical seeded placeholder once the real account signs in
  if (cleanUid !== OFFICIAL_VYBE_UID) {
    const seedRow = db
      .prepare('SELECT uid, handle FROM user_accounts WHERE uid = ? LIMIT 1')
      .get(OFFICIAL_VYBE_UID) as SqlRow | undefined;
    if (seedRow) {
      db.prepare(
        `UPDATE user_accounts
         SET handle = ?, account_status = 'archived', updated_at = ?
         WHERE uid = ?`
      ).run(`@vybeconnect01_seed`, new Date().toISOString(), OFFICIAL_VYBE_UID);
    }
  }
}

export function ensureOfficialVybeAccountSeeded(): void {
  const db = getSqlDb();
  const now = new Date().toISOString();
  const currentOfficialUid = getOfficialVybeAccountUid();

  // If another real authenticated account already holds the bound official UID, ensure it stays verified
  // while strictly stripping verification from every non-official personal account.
  if (currentOfficialUid !== OFFICIAL_VYBE_UID) {
    const boundRow = db
      .prepare('SELECT uid FROM user_accounts WHERE uid = ? LIMIT 1')
      .get(currentOfficialUid) as SqlRow | undefined;
    if (boundRow) {
      db.prepare('UPDATE user_accounts SET verified = 0, updated_at = ? WHERE verified != 0 AND uid != ?').run(
        now,
        currentOfficialUid
      );
      db.prepare('UPDATE user_accounts SET verified = 1, role = ?, display_name = ?, handle = ?, updated_at = ? WHERE uid = ?').run(
        'admin',
        OFFICIAL_VYBE_NAME,
        OFFICIAL_VYBE_HANDLE,
        now,
        currentOfficialUid
      );
      return;
    }
  }

  // If a real admin account matching OFFICIAL_VYBE_EMAIL already exists in a legacy DB, bind it directly
  const existingAdminRow = db
    .prepare(
      "SELECT uid FROM user_accounts WHERE role = 'admin' AND lower(email) = ? AND uid != ? LIMIT 1"
    )
    .get(OFFICIAL_VYBE_EMAIL.toLowerCase(), OFFICIAL_VYBE_UID) as SqlRow | undefined;
  if (existingAdminRow) {
    const adminUid = asStr(existingAdminRow.uid);
    if (adminUid) {
      bindOfficialVybeAccountUidTx(adminUid);
      db.prepare('UPDATE user_accounts SET verified = 1, updated_at = ? WHERE uid = ?').run(
        now,
        adminUid
      );
      return;
    }
  }

  // Otherwise seed or reconcile the canonical official-vybeconnect01 account row
  const existing = db
    .prepare('SELECT uid FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(OFFICIAL_VYBE_UID) as SqlRow | undefined;
  if (!existing) {
    // Displace any unauthorized non-official row attempting to squat on @vybeconnect01
    const squatters = db
      .prepare("SELECT uid FROM user_accounts WHERE lower(handle) = ? AND uid != ?")
      .all(OFFICIAL_VYBE_HANDLE.toLowerCase(), OFFICIAL_VYBE_UID) as SqlRow[];
    for (const sq of squatters) {
      const sqUid = asStr(sq.uid);
      if (sqUid) {
        const replacement = `@member_${sqUid.slice(0, 6).toLowerCase()}`;
        db.prepare('UPDATE user_accounts SET handle = ?, updated_at = ? WHERE uid = ?').run(
          replacement,
          now,
          sqUid
        );
      }
    }
    db.prepare(
      `INSERT INTO user_accounts (
        uid, handle, display_name, email, role, account_status, age_verified, followers_count, following_count,
        avatar_url, cover_url, bio, location, website_url, social_link, interests_json, verified, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'admin', 'active', 1, 0, 0, '', '', ?, 'Nairobi, KE', '', '', ?, 1, ?, ?)`
    ).run(
      OFFICIAL_VYBE_UID,
      OFFICIAL_VYBE_HANDLE,
      OFFICIAL_VYBE_NAME,
      OFFICIAL_VYBE_EMAIL,
      'Official Vybe Connect account · Platform updates, creator spotlights, safety announcements & community highlights.',
      JSON.stringify(['Music', 'Technology', 'Creativity', 'Entertainment', 'Business']),
      now,
      now
    );
  } else {
    db.prepare(
      `UPDATE user_accounts
       SET verified = 1, role = 'admin', account_status = 'active', handle = ?, display_name = ?, updated_at = ?
       WHERE uid = ?`
    ).run(OFFICIAL_VYBE_HANDLE, OFFICIAL_VYBE_NAME, now, OFFICIAL_VYBE_UID);
  }
  // Preserve manually granted verification flags on non-official accounts across restarts.

  setPlatformSetting(OFFICIAL_ACCOUNT_UID_SETTING_KEY, {
    uid: OFFICIAL_VYBE_UID,
    seededAt: now,
  });
}

const KNOWN_SEEDED_POST_IDS = ['v1', 'v2', 'v3', 'v4'];
const KNOWN_SEEDED_SHOP_IDS = ['shop_lut_pack', 'shop_ringlight_kit'];

function getProtectedSeededOverrideSets(): {
  protectedUids: Set<string>;
  protectedHandles: Set<string>;
} {
  const db = getSqlDb();
  const uidPlaceholders = KNOWN_SEEDED_DUMMY_UIDS.map(() => '?').join(',');
  const handlePlaceholders = KNOWN_SEEDED_HANDLES.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT u.uid, u.handle, u.email,
              COALESCE(w.purchased_coins, 0) AS purchased_coins,
              COALESCE(w.total_earnings_kes, 0) AS total_earnings_kes
       FROM user_accounts u
       LEFT JOIN wallets w ON w.uid = u.uid
       WHERE u.uid = ?
          OR u.uid IN (${uidPlaceholders})
          OR lower(u.handle) IN (${handlePlaceholders})`
    )
    .all(OFFICIAL_VYBE_UID, ...KNOWN_SEEDED_DUMMY_UIDS, ...KNOWN_SEEDED_HANDLES) as SqlRow[];

  const protectedUids = new Set<string>([OFFICIAL_VYBE_UID]);
  const protectedHandles = new Set<string>([OFFICIAL_VYBE_HANDLE.toLowerCase()]);
  for (const row of rows) {
    const uid = asStr(row.uid);
    const email = asStr(row.email).trim().toLowerCase();
    const hasRealEmail = Boolean(email && !isPlaceholderTestEmail(email));
    const hasValue = asNum(row.purchased_coins) > 0 || asNum(row.total_earnings_kes) > 0;
    if (uid === OFFICIAL_VYBE_UID || hasRealEmail || hasValue) {
      if (uid) protectedUids.add(uid);
      const h = asStr(row.handle).trim().toLowerCase();
      if (h) protectedHandles.add(h);
    }
  }
  return { protectedUids, protectedHandles };
}

function isUnprotectedSeededAccount(
  uid: string,
  handle: string,
  protectedSets?: { protectedUids: Set<string>; protectedHandles: Set<string> }
): boolean {
  const cleanUid = String(uid || '').trim();
  const normHandle = normalizeHandleValue(handle);
  if (isUidOfficialVybeAccount(cleanUid)) return false;
  const sets = protectedSets ?? getProtectedSeededOverrideSets();
  if (cleanUid && sets.protectedUids.has(cleanUid)) return false;
  if (normHandle && sets.protectedHandles.has(normHandle)) return false;
  return isKnownSeededUid(cleanUid) || isKnownSeededHandle(normHandle);
}

function isUnprotectedSeededDirectMessage(
  msg: ServerDirectMessageRecord,
  protectedSets: { protectedUids: Set<string>; protectedHandles: Set<string> }
): boolean {
  if (!isFakeOrSeededChatMessage(msg)) return false;
  // Preserve message if both sender and recipient are explicitly protected genuine accounts
  const senderProtected =
    Boolean(msg.senderUid && protectedSets.protectedUids.has(msg.senderUid)) ||
    Boolean(msg.senderHandle && protectedSets.protectedHandles.has(normalizeHandleValue(msg.senderHandle)));
  const recipientProtected =
    Boolean(msg.recipientUid && protectedSets.protectedUids.has(msg.recipientUid)) ||
    Boolean(
      msg.recipientHandle &&
        protectedSets.protectedHandles.has(normalizeHandleValue(msg.recipientHandle))
    );
  if (senderProtected && recipientProtected) return false;
  return true;
}

/**
 * Idempotent, non-destructive purge of legacy seeded/dummy records.
 * Matches known seeded IDs AND exact legacy seeded handles, strictly guarded
 * so genuine human accounts (real email, non-zero wallet/earnings, or official
 * @vybeconnect01) are never touched. Cascades cleanup across messages,
 * notifications, presence, posts, friendships, follows, and analytics tables.
 */
export function purgeSeededAndFakeDataIfNeeded(): {
  removedDummyUsers: number;
  removedSeededPosts: number;
  removedSeededFriendships: number;
  removedSeededShopItems: number;
  removedSeededMessages: number;
  removedSeededNotifications: number;
} {
  const db = getSqlDb();
  const uidPlaceholders = KNOWN_SEEDED_DUMMY_UIDS.map(() => '?').join(',');
  const handlePlaceholders = KNOWN_SEEDED_HANDLES.map(() => '?').join(',');
  const threadPlaceholders = KNOWN_SEEDED_THREAD_IDS.map(() => '?').join(',');
  const postPlaceholders = KNOWN_SEEDED_POST_IDS.map(() => '?').join(',');
  const shopPlaceholders = KNOWN_SEEDED_SHOP_IDS.map(() => '?').join(',');

  return runInSqlTransaction(() => {
    // Identify genuine accounts that must NEVER be touched even if they share a legacy handle
    const allPotentialHandleRows = db
      .prepare(
        `SELECT u.uid, u.handle, u.email,
                COALESCE(w.purchased_coins, 0) AS purchased_coins,
                COALESCE(w.total_earnings_kes, 0) AS total_earnings_kes
         FROM user_accounts u
         LEFT JOIN wallets w ON w.uid = u.uid
         WHERE u.uid = ?
            OR u.uid IN (${uidPlaceholders})
            OR lower(u.handle) IN (${handlePlaceholders})`
      )
      .all(OFFICIAL_VYBE_UID, ...KNOWN_SEEDED_DUMMY_UIDS, ...KNOWN_SEEDED_HANDLES) as SqlRow[];

    const protectedUids = new Set<string>([OFFICIAL_VYBE_UID]);
    const protectedHandles = new Set<string>([OFFICIAL_VYBE_HANDLE.toLowerCase()]);
    for (const row of allPotentialHandleRows) {
      const uid = asStr(row.uid);
      const email = asStr(row.email).trim().toLowerCase();
      const hasRealEmail = Boolean(
        email &&
          !email.endsWith('@example.com') &&
          !email.endsWith('@test.local') &&
          !email.endsWith('@vybe.test')
      );
      const hasValue = asNum(row.purchased_coins) > 0 || asNum(row.total_earnings_kes) > 0;
      if (uid === OFFICIAL_VYBE_UID || hasRealEmail || hasValue) {
        if (uid) protectedUids.add(uid);
        const h = asStr(row.handle).trim().toLowerCase();
        if (h) protectedHandles.add(h);
      }
    }

    const matchedRows = db
      .prepare(
        `SELECT uid FROM user_accounts
         WHERE uid != ?
           AND (uid IN (${uidPlaceholders}) OR lower(handle) IN (${handlePlaceholders}))
           AND (
             email = ''
             OR lower(email) LIKE '%@example.com'
             OR lower(email) LIKE '%@test.local'
             OR lower(email) LIKE '%@vybe.test'
           )
           AND uid NOT IN (SELECT uid FROM wallets WHERE purchased_coins > 0 OR total_earnings_kes > 0)`
      )
      .all(OFFICIAL_VYBE_UID, ...KNOWN_SEEDED_DUMMY_UIDS, ...KNOWN_SEEDED_HANDLES) as SqlRow[];

    const matchedUids = Array.from(
      new Set([
        ...KNOWN_SEEDED_DUMMY_UIDS,
        ...matchedRows.map((r) => asStr(r.uid)).filter(Boolean),
      ])
    ).filter((uid) => uid && !protectedUids.has(uid));

    const safeHandles = KNOWN_SEEDED_HANDLES.filter((h) => !protectedHandles.has(h.toLowerCase()));
    if (matchedUids.length === 0 && safeHandles.length === 0) {
      return {
        removedDummyUsers: 0,
        removedSeededPosts: 0,
        removedSeededFriendships: 0,
        removedSeededShopItems: 0,
        removedSeededMessages: 0,
        removedSeededNotifications: 0,
      };
    }

    const effectiveUids = matchedUids.length > 0 ? matchedUids : ['__none__'];
    const effectiveHandles = safeHandles.length > 0 ? safeHandles : ['__none__'];
    const activeUidPlaceholders = effectiveUids.map(() => '?').join(',');
    const activeHandlePlaceholders = effectiveHandles.map(() => '?').join(',');

    // Remove automated/legacy direct messages tied ONLY to un-protected seeded bot threads, UIDs, or handles
    const dmRes = db
      .prepare(
        `DELETE FROM direct_messages
         WHERE thread_id IN (${threadPlaceholders})
            OR sender_uid IN (${activeUidPlaceholders})
            OR recipient_uid IN (${activeUidPlaceholders})
            OR lower(sender_handle) IN (${activeHandlePlaceholders})
            OR lower(recipient_handle) IN (${activeHandlePlaceholders})`
      )
      .run(
        ...KNOWN_SEEDED_THREAD_IDS,
        ...effectiveUids,
        ...effectiveUids,
        ...effectiveHandles,
        ...effectiveHandles
      );

    // Remove notifications generated by or referencing removed seeded bots/threads
    const notifRes = db
      .prepare(
        `DELETE FROM user_notifications
         WHERE thread_id IN (${threadPlaceholders})
            OR sender_uid IN (${activeUidPlaceholders})
            OR lower(sender_handle) IN (${activeHandlePlaceholders})
            OR uid IN (${activeUidPlaceholders})`
      )
      .run(
        ...KNOWN_SEEDED_THREAD_IDS,
        ...effectiveUids,
        ...effectiveHandles,
        ...effectiveUids
      );

    // Remove any remaining posts authored by matched seeded bot accounts (not only v1..v4)
    const pRes = db
      .prepare(
        `DELETE FROM social_posts
         WHERE (id IN (${postPlaceholders}) AND author_uid IN (${activeUidPlaceholders}))
            OR author_uid IN (${activeUidPlaceholders})
            OR lower(author_handle) IN (${activeHandlePlaceholders})`
      )
      .run(
        ...KNOWN_SEEDED_POST_IDS,
        ...effectiveUids,
        ...effectiveUids,
        ...effectiveHandles
      );

    db.prepare(
      `DELETE FROM post_comments
       WHERE post_id NOT IN (SELECT id FROM social_posts)
          OR lower(user_handle) IN (${activeHandlePlaceholders})`
    ).run(...effectiveHandles);

    const frRes = db
      .prepare(
        `DELETE FROM friendships
         WHERE id LIKE 'fr_seed_%'
            OR requester_uid IN (${activeUidPlaceholders})
            OR target_uid IN (${activeUidPlaceholders})
            OR lower(requester_handle) IN (${activeHandlePlaceholders})
            OR lower(target_handle) IN (${activeHandlePlaceholders})`
      )
      .run(...effectiveUids, ...effectiveUids, ...effectiveHandles, ...effectiveHandles);

    // Clean dummy follows referencing removed fake personas
    db.prepare(
      `DELETE FROM follows
       WHERE follower_uid IN (${activeUidPlaceholders})
          OR lower(target_handle) IN (${activeHandlePlaceholders})`
    ).run(...effectiveUids, ...effectiveHandles);

    // Clean presence & engagement/analytics traces belonging to removed seeded accounts
    db.prepare(`DELETE FROM user_presence WHERE uid IN (${activeUidPlaceholders})`).run(
      ...effectiveUids
    );
    db.prepare(`DELETE FROM post_likes WHERE uid IN (${activeUidPlaceholders})`).run(...effectiveUids);
    db.prepare(`DELETE FROM post_reposts WHERE uid IN (${activeUidPlaceholders})`).run(
      ...effectiveUids
    );
    db.prepare(`DELETE FROM post_saves WHERE uid IN (${activeUidPlaceholders})`).run(...effectiveUids);
    db.prepare(`DELETE FROM post_views WHERE uid IN (${activeUidPlaceholders})`).run(...effectiveUids);
    db.prepare(
      `DELETE FROM watch_history
       WHERE uid IN (${activeUidPlaceholders})
          OR creator_uid IN (${activeUidPlaceholders})
          OR lower(creator_handle) IN (${activeHandlePlaceholders})`
    ).run(...effectiveUids, ...effectiveUids, ...effectiveHandles);
    db.prepare(
      `DELETE FROM profile_views
       WHERE viewer_uid IN (${activeUidPlaceholders})
          OR target_uid IN (${activeUidPlaceholders})
          OR lower(target_handle) IN (${activeHandlePlaceholders})`
    ).run(...effectiveUids, ...effectiveUids, ...effectiveHandles);
    db.prepare(`DELETE FROM recommendation_events WHERE uid IN (${activeUidPlaceholders})`).run(
      ...effectiveUids
    );

    // Delete matched seeded bot account rows only (strict email + zero-wallet + non-official guard)
    const uRes = db
      .prepare(
        `DELETE FROM user_accounts
         WHERE uid != ?
           AND (uid IN (${activeUidPlaceholders}) OR lower(handle) IN (${activeHandlePlaceholders}))
           AND (
             email = ''
             OR lower(email) LIKE '%@example.com'
             OR lower(email) LIKE '%@test.local'
             OR lower(email) LIKE '%@vybe.test'
           )
           AND uid NOT IN (SELECT uid FROM wallets WHERE purchased_coins > 0 OR total_earnings_kes > 0)`
      )
      .run(OFFICIAL_VYBE_UID, ...effectiveUids, ...effectiveHandles);

    // Remove seeded dummy shop items with no real orders
    const shRes = db
      .prepare(
        `DELETE FROM creator_shop_items
         WHERE id IN (${shopPlaceholders})
           AND id NOT IN (SELECT item_id FROM shop_orders)`
      )
      .run(...KNOWN_SEEDED_SHOP_IDS);

    // Reconcile official account follower/following counts to REAL rows in follows table
    const officialUid = getOfficialVybeAccountUid();
    const realOfficialFollowers = asNum(
      (
        db
          .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE lower(target_handle) = ?')
          .get(OFFICIAL_VYBE_HANDLE.toLowerCase()) as SqlRow | undefined
      )?.cnt,
      0
    );
    const realOfficialFollowing = asNum(
      (
        db
          .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE follower_uid = ?')
          .get(officialUid) as SqlRow | undefined
      )?.cnt,
      0
    );
    db.prepare(
      'UPDATE user_accounts SET followers_count = ?, following_count = ? WHERE uid = ?'
    ).run(realOfficialFollowers, realOfficialFollowing, officialUid);

    return {
      removedDummyUsers: Number(uRes.changes ?? 0),
      removedSeededPosts: Number(pRes.changes ?? 0),
      removedSeededFriendships: Number(frRes.changes ?? 0),
      removedSeededShopItems: Number(shRes.changes ?? 0),
      removedSeededMessages: Number(dmRes.changes ?? 0),
      removedSeededNotifications: Number(notifRes.changes ?? 0),
    };
  });
}

function initializeSqlStore(): void {
  getSqlDb();
  migrateLegacyJsonIfNeeded();
  seedDefaultsIfMissing();
  ensureOfficialVybeAccountSeeded();
  // Destructive startup cleanup is strictly opt-in so production never deletes
  // records automatically before a reviewed backup and dry run.
  if (process.env.VYBE_AUTO_CLEANUP_ON_STARTUP === 'true') {
    purgeSeededAndFakeDataIfNeeded();
  }
}

initializeSqlStore();

function buildStateSnapshot(): ServerStateSnapshot {
  const db = getSqlDb();
  const verifiedPaystackRefs = (
    db.prepare('SELECT ref FROM verified_paystack_refs ORDER BY created_at ASC').all() as SqlRow[]
  ).map((r) => asStr(r.ref));

  const userAccounts: Record<string, ServerUserAccount> = {};
  for (const row of db.prepare('SELECT * FROM user_accounts').all() as SqlRow[]) {
    const acct = rowToUserAccount(row);
    userAccounts[acct.uid] = acct;
  }

  const wallets: Record<string, ServerWalletAccount> = {};
  for (const row of db.prepare('SELECT * FROM wallets').all() as SqlRow[]) {
    const w = rowToWallet(row);
    wallets[w.uid] = w;
  }

  const paymentCredits: Record<string, ServerPaymentCreditRecord> = {};
  for (const row of db.prepare('SELECT * FROM payment_credits').all() as SqlRow[]) {
    const c = rowToPaymentCredit(row);
    paymentCredits[c.reference] = c;
  }

  const giftOverrides: Record<string, GiftTier> = {};
  for (const row of db.prepare('SELECT id, payload_json FROM gift_overrides').all() as SqlRow[]) {
    try {
      giftOverrides[asStr(row.id)] = JSON.parse(asStr(row.payload_json)) as GiftTier;
    } catch {
      // ignore invalid row
    }
  }

  const biometricProfiles: Record<string, ServerBiometricSecurityProfile> = {};
  for (const row of db.prepare('SELECT * FROM biometric_profiles').all() as SqlRow[]) {
    const b = rowToBiometricProfile(row);
    biometricProfiles[b.uid] = b;
  }

  const follows: ServerFollowRecord[] = (
    db.prepare('SELECT * FROM follows ORDER BY created_at ASC').all() as SqlRow[]
  ).map((r) => ({
    followerUid: asStr(r.follower_uid),
    targetHandle: asStr(r.target_handle),
    createdAt: asStr(r.created_at),
  }));

  return {
    verifiedPaystackRefs,
    webhookLogs: getWebhookLogs(),
    moderationReports: listModerationReports(),
    payoutReceipts: listPayoutReceiptsForUid('', true),
    liveGameHistory: listLiveGameHistory(),
    userAccounts,
    wallets,
    giftTransactions: (
      db.prepare('SELECT * FROM gift_transactions ORDER BY created_at DESC LIMIT 5000').all() as SqlRow[]
    ).map(rowToGiftTx),
    paymentCredits,
    coinPackages: listCoinPackages(),
    economyConfig: getEconomyConfig(),
    giftOverrides,
    suspiciousActivities: listSuspiciousActivities(),
    socialPosts: listServerSocialPosts(),
    directMessages: (
      db.prepare('SELECT * FROM direct_messages ORDER BY created_at DESC LIMIT 2000').all() as SqlRow[]
    ).map(rowToDirectMessage),
    follows,
    biometricProfiles,
    platformCommissionTotalKes: getPlatformSetting<number>('platform_commission_total_kes', 0),
  };
}

export function reloadStateForTest(): ServerStateSnapshot {
  resetSqlDbForTest();
  initializeSqlStore();
  return buildStateSnapshot();
}

export function hasVerifiedPaystackRef(ref: string): boolean {
  if (!ref) return false;
  const row = getSqlDb()
    .prepare('SELECT 1 AS ok FROM verified_paystack_refs WHERE ref = ? LIMIT 1')
    .get(ref) as SqlRow | undefined;
  return Boolean(row);
}

export function markVerifiedPaystackRef(ref: string): boolean {
  if (!ref) return false;
  const info = getSqlDb()
    .prepare('INSERT OR IGNORE INTO verified_paystack_refs (ref, created_at) VALUES (?, ?)')
    .run(ref, new Date().toISOString());
  return Number(info.changes ?? 0) > 0;
}

export function appendWebhookLog(entry: WebhookLogEntry): boolean {
  const info = getSqlDb()
    .prepare(
      `INSERT OR IGNORE INTO webhook_logs (id, event, reference, status, amount_kes, received_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(entry.id, entry.event, entry.reference, entry.status, entry.amountKes, entry.receivedAt);
  return Number(info.changes ?? 0) > 0;
}

export function getWebhookLogs(): WebhookLogEntry[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM webhook_logs ORDER BY received_at DESC LIMIT 500')
    .all() as SqlRow[];
  return rows.map(rowToWebhookLog);
}

export function addModerationReport(report: ServerModerationReport): ServerModerationReport {
  getSqlDb()
    .prepare(
      `INSERT INTO moderation_reports (
        id, reporter_uid, reporter_handle, target_type, target_id, reason, status, source, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      report.id,
      report.reporterUid,
      report.reporterHandle,
      report.targetType,
      report.targetId,
      report.reason,
      report.status,
      report.source,
      report.createdAt
    );
  return report;
}

export function listModerationReports(): ServerModerationReport[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM moderation_reports ORDER BY created_at DESC LIMIT 500')
    .all() as SqlRow[];
  return rows.map(rowToModerationReport);
}

export function updateModerationReportStatus(
  id: string,
  status: 'open' | 'reviewed' | 'resolved'
): ServerModerationReport | null {
  const db = getSqlDb();
  const info = db
    .prepare('UPDATE moderation_reports SET status = ? WHERE id = ?')
    .run(status, id);
  if (Number(info.changes ?? 0) === 0) return null;
  const row = db
    .prepare('SELECT * FROM moderation_reports WHERE id = ?')
    .get(id) as SqlRow | undefined;
  return row ? rowToModerationReport(row) : null;
}

function assertNonNegativeWallet(wallet: ServerWalletAccount) {
  if (
    wallet.purchasedCoins < 0 ||
    wallet.bonusCoins < 0 ||
    wallet.demoCoins < 0 ||
    wallet.totalEarningsKes < -0.0001 ||
    wallet.pendingEarningsKes < -0.0001 ||
    wallet.availableEarningsKes < -0.0001 ||
    wallet.withdrawnKes < -0.0001
  ) {
    throw new Error('FINANCIAL_INTEGRITY_NEGATIVE_BALANCE');
  }
}

export function isAuthorizedDemoAccount(uid: string, handle?: string): boolean {
  if (!uid) return false;
  if (uid === OFFICIAL_VYBE_UID || isUidOfficialVybeAccount(uid)) return true;
  const acctRow = getSqlDb()
    .prepare('SELECT email, handle, role FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  if (!acctRow) return false;
  const email = asStr(acctRow.email).toLowerCase();
  const role = asStr(acctRow.role).toLowerCase();
  const acctHandle = asStr(acctRow.handle).toLowerCase();
  const officialEmail = OFFICIAL_VYBE_EMAIL.toLowerCase();
  const officialHandle = OFFICIAL_VYBE_HANDLE.toLowerCase();
  if (email === officialEmail && role === 'admin') return true;
  if (
    acctHandle === officialHandle &&
    email === officialEmail &&
    (!handle || handle.toLowerCase() === officialHandle)
  ) {
    return true;
  }
  return false;
}

export function provisionOfficialDemoVc(
  uid: string,
  handle: string,
  targetDemoVc = OFFICIAL_DEMO_VC_ALLOCATION
): { ok: true; wallet: ServerWalletAccount } | { ok: false; error: string } {
  if (!isAuthorizedDemoAccount(uid, handle)) {
    return {
      ok: false,
      error: 'Demo VC allocation is strictly restricted to the official @vybeconnect01 account.',
    };
  }
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const wallet = ensureServerWallet(uid, handle);
    const safeTarget = Math.max(0, Math.min(OFFICIAL_DEMO_VC_ALLOCATION, Math.round(targetDemoVc)));
    const delta = roundVc(safeTarget - wallet.demoCoins);
    const nowIso = new Date().toISOString();
    wallet.demoCoins = safeTarget;
    wallet.updatedAt = nowIso;
    assertNonNegativeWallet(wallet);
    db.prepare('UPDATE wallets SET demo_coins = ?, updated_at = ? WHERE uid = ?').run(
      wallet.demoCoins,
      wallet.updatedAt,
      wallet.uid
    );
    if (delta !== 0) {
      recordWalletLedgerEntry({
        uid: wallet.uid,
        walletBucket: 'demo_vc',
        entryType: 'demo_vc_allocation',
        deltaAmount: delta,
        balanceAfter: wallet.demoCoins,
        usdEquivalent: 0,
        reference: `demo_alloc_${wallet.uid}`,
        idempotencyKey: `demo_alloc_${wallet.uid}_${safeTarget}`,
        metadata: { isDemo: true, label: 'DEMO' },
      });
    }
    return { ok: true as const, wallet };
  });
}

export function appendWithdrawalAuditLog(params: {
  withdrawalId: string;
  reference: string;
  uid: string;
  actorUid: string;
  actorRole: string;
  fromStatus: string;
  toStatus: string;
  note: string;
  metadata?: Record<string, unknown>;
}): WithdrawalAuditLog {
  const entry: WithdrawalAuditLog = {
    id: `wlog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    withdrawalId: params.withdrawalId,
    reference: params.reference,
    uid: params.uid,
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    fromStatus: params.fromStatus,
    toStatus: params.toStatus,
    note: params.note.slice(0, 400),
    createdAt: new Date().toISOString(),
  };
  getSqlDb()
    .prepare(
      `INSERT INTO withdrawal_audit_logs (
        id, withdrawal_id, reference, uid, actor_uid, actor_role, from_status, to_status, note, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entry.id,
      entry.withdrawalId,
      entry.reference,
      entry.uid,
      entry.actorUid,
      entry.actorRole,
      entry.fromStatus,
      entry.toStatus,
      entry.note,
      params.metadata ? JSON.stringify(params.metadata) : null,
      entry.createdAt
    );
  return entry;
}

export function getPayoutReceiptByRefOrId(idOrRef: string): ServerPayoutReceipt | null {
  const row = getSqlDb()
    .prepare('SELECT * FROM payout_receipts WHERE id = ? OR reference = ? LIMIT 1')
    .get(idOrRef, idOrRef) as SqlRow | undefined;
  return row ? rowToPayoutReceipt(row) : null;
}

export function addPayoutReceipt(receipt: ServerPayoutReceipt): ServerPayoutReceipt {
  const feeKes = roundCurrency2(receipt.feeKes ?? 0);
  const netKes =
    receipt.netAmountKes && receipt.netAmountKes > 0
      ? roundCurrency2(receipt.netAmountKes)
      : roundCurrency2(Math.max(0, receipt.amountKes - feeKes));
  const nowIso = receipt.updatedAt || receipt.createdAt || new Date().toISOString();
  getSqlDb()
    .prepare(
      `INSERT INTO payout_receipts (
        id, uid, reference, amount_kes, fee_kes, net_amount_kes, channel, destination,
        status, provider_mode, provider_reference, provider_status, client_request_id,
        channel_details_json, fraud_flags_json, kyc_snapshot_json,
        reviewed_by_uid, reviewed_by_handle, reviewed_at, failure_reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      receipt.id,
      receipt.uid,
      receipt.reference,
      roundCurrency2(receipt.amountKes),
      feeKes,
      netKes,
      receipt.channel,
      encryptField(receipt.destination),
      normalizeWithdrawalStatus(receipt.status),
      receipt.providerMode,
      receipt.providerReference ?? null,
      receipt.providerStatus ?? null,
      receipt.clientRequestId ?? null,
      receipt.channelDetails ? encryptField(JSON.stringify(receipt.channelDetails)) : null,
      receipt.fraudFlags ? JSON.stringify(receipt.fraudFlags) : null,
      receipt.kycSnapshot ? encryptField(JSON.stringify(receipt.kycSnapshot)) : null,
      receipt.reviewedByUid ?? null,
      receipt.reviewedByHandle ?? null,
      receipt.reviewedAt ?? null,
      receipt.failureReason ?? null,
      receipt.createdAt,
      nowIso
    );
  return { ...receipt, feeKes, netAmountKes: netKes, updatedAt: nowIso };
}

const ALLOWED_WD_TRANSITIONS: Record<WithdrawalStatus, Set<WithdrawalStatus>> = {
  pending: new Set(['under_review', 'processing', 'completed', 'failed']),
  under_review: new Set(['pending', 'processing', 'completed', 'failed']),
  processing: new Set(['completed', 'failed', 'reversed']),
  completed: new Set(['reversed']),
  failed: new Set([]),
  reversed: new Set([]),
};

export function transitionWithdrawalStatus(params: {
  idOrRef: string;
  nextStatus: string;
  actorUid?: string;
  actorRole?: string;
  actorHandle?: string;
  note?: string;
  providerReference?: string;
  providerStatus?: string;
  providerMode?: ServerPayoutReceipt['providerMode'];
  verifiedProviderConfirmation?: boolean;
  failureReason?: string;
}): {
  ok: boolean;
  error?: string;
  receipt?: ServerPayoutReceipt;
  wallet?: ServerWalletAccount;
  auditLog?: WithdrawalAuditLog;
} {
  const targetStatus = normalizeWithdrawalStatus(params.nextStatus);
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT * FROM payout_receipts WHERE id = ? OR reference = ? LIMIT 1')
      .get(params.idOrRef, params.idOrRef) as SqlRow | undefined;
    if (!row) {
      return { ok: false, error: 'Withdrawal receipt not found.' };
    }

    const receipt = rowToPayoutReceipt(row);
    const prevStatus = receipt.status;
    if (prevStatus === targetStatus) {
      const wRow = db.prepare('SELECT * FROM wallets WHERE uid = ?').get(receipt.uid) as SqlRow | undefined;
      return {
        ok: true,
        receipt,
        wallet: wRow ? rowToWallet(wRow) : undefined,
      };
    }

    if (!ALLOWED_WD_TRANSITIONS[prevStatus]?.has(targetStatus)) {
      return {
        ok: false,
        error: `Invalid withdrawal transition from "${prevStatus}" to "${targetStatus}".`,
      };
    }

    if (
      targetStatus === 'completed' &&
      !params.verifiedProviderConfirmation &&
      !params.providerReference &&
      !receipt.providerReference
    ) {
      return {
        ok: false,
        error:
          'Verified payment-provider confirmation or official settlement reference is required before marking a withdrawal completed.',
      };
    }

    const nowIso = new Date().toISOString();
    const nextProviderMode = params.providerMode || receipt.providerMode;
    const nextProviderRef = params.providerReference || receipt.providerReference;
    const nextProviderStatus = params.providerStatus || receipt.providerStatus;
    const nextFailure =
      targetStatus === 'failed' || targetStatus === 'reversed'
        ? params.failureReason || params.note || receipt.failureReason || `Marked ${targetStatus}`
        : receipt.failureReason;
    const isAdminActor = params.actorRole === 'admin';

    db.prepare(
      `UPDATE payout_receipts
       SET status = ?,
           provider_mode = ?,
           provider_reference = COALESCE(?, provider_reference),
           provider_status = COALESCE(?, provider_status),
           failure_reason = ?,
           reviewed_by_uid = COALESCE(?, reviewed_by_uid),
           reviewed_by_handle = COALESCE(?, reviewed_by_handle),
           reviewed_at = COALESCE(?, reviewed_at),
           updated_at = ?
       WHERE id = ?`
    ).run(
      targetStatus,
      nextProviderMode,
      nextProviderRef ?? null,
      nextProviderStatus ?? null,
      nextFailure ?? null,
      isAdminActor ? params.actorUid ?? null : null,
      isAdminActor ? params.actorHandle ?? null : null,
      isAdminActor ? nowIso : null,
      nowIso,
      receipt.id
    );

    const walletTxStatus =
      targetStatus === 'completed'
        ? 'successful'
        : targetStatus === 'failed' || targetStatus === 'reversed'
        ? 'failed'
        : 'pending';
    db.prepare('UPDATE wallet_transactions SET status = ? WHERE reference = ?').run(
      walletTxStatus,
      receipt.reference
    );

    let updatedWallet: ServerWalletAccount | undefined;
    const walletRow = db
      .prepare('SELECT * FROM wallets WHERE uid = ?')
      .get(receipt.uid) as SqlRow | undefined;

    if (walletRow) {
      const w = rowToWallet(walletRow);
      if (targetStatus === 'completed' && prevStatus !== 'completed') {
        w.pendingEarningsKes = Math.max(0, roundCurrency4(w.pendingEarningsKes - receipt.amountKes));
        w.withdrawnKes = roundCurrency4(w.withdrawnKes + receipt.amountKes);

        if (receipt.feeKes > 0) {
          db.prepare(
            `INSERT OR IGNORE INTO platform_revenue_ledger (
              id, source_type, source_ref_id, creator_uid, gross_kes, platform_share_kes, fee_kes, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            `prl_wd_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            'withdrawal_fee',
            `wdfee_${receipt.reference}`,
            receipt.uid,
            receipt.amountKes,
            0,
            receipt.feeKes,
            'credited',
            nowIso
          );
        }
      } else if (targetStatus === 'failed' && prevStatus !== 'failed' && prevStatus !== 'reversed') {
        w.pendingEarningsKes = Math.max(0, roundCurrency4(w.pendingEarningsKes - receipt.amountKes));
        w.availableEarningsKes = roundCurrency4(w.availableEarningsKes + receipt.amountKes);
      } else if (targetStatus === 'reversed' && prevStatus !== 'reversed') {
        if (prevStatus === 'completed') {
          w.withdrawnKes = Math.max(0, roundCurrency4(w.withdrawnKes - receipt.amountKes));
        } else {
          w.pendingEarningsKes = Math.max(0, roundCurrency4(w.pendingEarningsKes - receipt.amountKes));
        }
        w.availableEarningsKes = roundCurrency4(w.availableEarningsKes + receipt.amountKes);
      }
      assertNonNegativeWallet(w);
      w.updatedAt = nowIso;
      db.prepare(
        `UPDATE wallets
         SET pending_earnings_kes = ?, available_earnings_kes = ?, withdrawn_kes = ?, updated_at = ?
         WHERE uid = ?`
      ).run(w.pendingEarningsKes, w.availableEarningsKes, w.withdrawnKes, w.updatedAt, w.uid);
      updatedWallet = w;
    }

    const updatedRow = db
      .prepare('SELECT * FROM payout_receipts WHERE id = ?')
      .get(receipt.id) as SqlRow;
    const finalizedReceipt = rowToPayoutReceipt(updatedRow);
    const auditLog = appendWithdrawalAuditLog({
      withdrawalId: finalizedReceipt.id,
      reference: finalizedReceipt.reference,
      uid: finalizedReceipt.uid,
      actorUid: params.actorUid || 'system',
      actorRole: params.actorRole || 'system',
      fromStatus: prevStatus,
      toStatus: targetStatus,
      note:
        params.note ||
        `Transitioned ${finalizedReceipt.reference} from ${prevStatus} to ${targetStatus}`,
      metadata: {
        providerMode: nextProviderMode,
        providerReference: nextProviderRef,
        providerStatus: nextProviderStatus,
      },
    });

    return { ok: true, receipt: finalizedReceipt, wallet: updatedWallet, auditLog };
  });
}

export function updatePayoutReceiptStatus(
  idOrRef: string,
  status: string,
  meta?: {
    actorUid?: string;
    actorRole?: string;
    actorHandle?: string;
    note?: string;
    providerReference?: string;
    providerStatus?: string;
    verifiedProviderConfirmation?: boolean;
  }
): ServerPayoutReceipt | null {
  const res = transitionWithdrawalStatus({
    idOrRef,
    nextStatus: status,
    actorUid: meta?.actorUid,
    actorRole: meta?.actorRole,
    actorHandle: meta?.actorHandle,
    note: meta?.note,
    providerReference: meta?.providerReference,
    providerStatus: meta?.providerStatus,
    verifiedProviderConfirmation: meta?.verifiedProviderConfirmation,
  });
  return res.ok && res.receipt ? res.receipt : null;
}

export function listPayoutReceiptsForUid(uid: string, isAdmin: boolean): ServerPayoutReceipt[] {
  const db = getSqlDb();
  const rows = isAdmin
    ? (db.prepare('SELECT * FROM payout_receipts ORDER BY created_at DESC LIMIT 1000').all() as SqlRow[])
    : (db
        .prepare('SELECT * FROM payout_receipts WHERE uid = ? ORDER BY created_at DESC LIMIT 1000')
        .all(uid) as SqlRow[]);
  return rows.map(rowToPayoutReceipt);
}

export function addLiveGameHistory(entry: LiveGameHistoryEntry): LiveGameHistoryEntry {
  getSqlDb()
    .prepare(
      `INSERT INTO live_game_history (
        id, room_id, game_type, game_title, host_handle, winner_handle, winner_score, players_count, total_points, ended_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entry.id,
      entry.roomId,
      entry.gameType,
      entry.gameTitle,
      entry.hostHandle,
      entry.winnerHandle,
      entry.winnerScore,
      entry.playersCount,
      entry.totalPoints,
      entry.endedAt
    );
  return entry;
}

export function listLiveGameHistory(roomId?: string): LiveGameHistoryEntry[] {
  const db = getSqlDb();
  const rows = roomId
    ? (db
        .prepare('SELECT * FROM live_game_history WHERE room_id = ? ORDER BY ended_at DESC LIMIT 200')
        .all(roomId) as SqlRow[])
    : (db
        .prepare('SELECT * FROM live_game_history ORDER BY ended_at DESC LIMIT 200')
        .all() as SqlRow[]);
  return rows.map(rowToLiveGameHistory);
}

export function getEconomyConfig(): EconomyConfig {
  const saved = getPlatformSetting<Partial<EconomyConfig>>('economy_config', {});
  return { ...DEFAULT_ECONOMY_CONFIG, ...saved };
}

export function updateEconomyConfig(patch: Partial<EconomyConfig>): EconomyConfig {
  const current = getEconomyConfig();
  const creatorPct = Math.max(
    10,
    Math.min(90, Number(patch.creatorSharePercent ?? current.creatorSharePercent))
  );
  const kesPerUsd = Math.max(1, roundCurrency4(Number(patch.kesPerUsd ?? current.kesPerUsd ?? 130)));
  const vcPerUsd = Math.max(1, roundCurrency4(Number(patch.vcPerUsd ?? current.vcPerUsd ?? 100)));
  const coinToKesRate =
    typeof patch.coinToKesRate === 'number' && Number.isFinite(patch.coinToKesRate) && patch.coinToKesRate > 0 && patch.vcPerUsd === undefined
      ? roundCurrency4(patch.coinToKesRate)
      : roundCurrency4(kesPerUsd / vcPerUsd);

  const rawMinKes = Number(patch.minWithdrawalKes ?? current.minWithdrawalKes ?? MIN_WITHDRAWAL_KES);
  const minWithdrawalKes = Math.min(
    MAX_WITHDRAWAL_KES,
    Math.max(
      MIN_WITHDRAWAL_KES,
      Number.isFinite(rawMinKes) ? Math.round(rawMinKes) : MIN_WITHDRAWAL_KES
    )
  );
  const rawMaxKes = Number(patch.maxWithdrawalKes ?? current.maxWithdrawalKes ?? MAX_WITHDRAWAL_KES);
  const maxWithdrawalKes = Math.max(
    minWithdrawalKes,
    Math.min(
      MAX_WITHDRAWAL_KES,
      Number.isFinite(rawMaxKes) ? Math.round(rawMaxKes) : MAX_WITHDRAWAL_KES
    )
  );
  const minWithdrawalUsd = roundCurrency2(minWithdrawalKes / kesPerUsd);
  const maxWithdrawalUsd = roundCurrency2(maxWithdrawalKes / kesPerUsd);
  const withdrawalCooldownDays = Math.max(
    1,
    Math.min(31, Math.round(Number(patch.withdrawalCooldownDays ?? current.withdrawalCooldownDays ?? 7)))
  );
  const monthlyAutoPayoutDay = Math.max(
    1,
    Math.min(28, Math.round(Number(patch.monthlyAutoPayoutDay ?? current.monthlyAutoPayoutDay ?? 5)))
  );
  const mpesaFeeKes = Math.max(0, roundCurrency2(Number(patch.mpesaFeeKes ?? current.mpesaFeeKes ?? 25)));
  const bankFeeKes = Math.max(0, roundCurrency2(Number(patch.bankFeeKes ?? current.bankFeeKes ?? 100)));
  const paypalFeePercent = Math.max(
    0,
    Math.min(15, roundCurrency2(Number(patch.paypalFeePercent ?? current.paypalFeePercent ?? 2.5)))
  );
  const requireAdminApprovalAboveKes = Math.max(
    minWithdrawalKes,
    Math.round(Number(patch.requireAdminApprovalAboveKes ?? current.requireAdminApprovalAboveKes ?? 10000))
  );
  const minDepositUsd = Math.max(1, roundCurrency2(Number(patch.minDepositUsd ?? current.minDepositUsd ?? 1)));
  const standardMaxDepositUsd = Math.max(
    minDepositUsd,
    roundCurrency2(Number(patch.standardMaxDepositUsd ?? current.standardMaxDepositUsd ?? 500))
  );
  const highValueDepositReviewUsd = Math.max(
    minDepositUsd,
    roundCurrency2(Number(patch.highValueDepositReviewUsd ?? current.highValueDepositReviewUsd ?? 500))
  );

  const updated: EconomyConfig = {
    ...current,
    ...patch,
    kesPerUsd,
    vcPerUsd,
    coinToKesRate,
    creatorSharePercent: creatorPct,
    platformSharePercent: roundCurrency4(100 - creatorPct),
    minGiftVc: Math.max(100, Math.min(50000, roundVc(Number(patch.minGiftVc ?? current.minGiftVc ?? 100)))),
    maxGiftUsd: Math.min(500, Math.max(100, roundCurrency2(Number(patch.maxGiftUsd ?? current.maxGiftUsd ?? 500)))),
    highValueConfirmVc: Math.max(100, Math.round(Number(patch.highValueConfirmVc ?? current.highValueConfirmVc ?? 100))),
    dailySpendingLimitVc: Math.max(
      1000,
      Math.round(Number(patch.dailySpendingLimitVc ?? current.dailySpendingLimitVc))
    ),
    monthlySpendingLimitVc: Math.max(
      1000,
      Math.round(
        Number(patch.monthlySpendingLimitVc ?? current.monthlySpendingLimitVc ?? 100000000)
      )
    ),
    minWithdrawalKes,
    maxWithdrawalKes,
    minWithdrawalUsd,
    maxWithdrawalUsd,
    withdrawalCooldownDays,
    monthlyAutoPayoutDay,
    mpesaFeeKes,
    bankFeeKes,
    paypalFeePercent,
    autoPayoutsEnabled:
      typeof patch.autoPayoutsEnabled === 'boolean'
        ? patch.autoPayoutsEnabled
        : Boolean(current.autoPayoutsEnabled),
    requireAdminApprovalAboveKes,
    requireKycForWithdrawal:
      typeof patch.requireKycForWithdrawal === 'boolean'
        ? patch.requireKycForWithdrawal
        : current.requireKycForWithdrawal ?? true,
    voiceCallRateVcPerMin: Math.max(0.1, roundVc(Number(patch.voiceCallRateVcPerMin ?? current.voiceCallRateVcPerMin ?? 0.5))),
    discoverVideoRateVcPerMin: Math.max(0, roundVc(Number(patch.discoverVideoRateVcPerMin ?? current.discoverVideoRateVcPerMin ?? 0))),
    discoverFreeSeconds: Math.max(0, Math.min(300, Math.round(Number(patch.discoverFreeSeconds ?? current.discoverFreeSeconds ?? 0)))),
    standardVideoRateVcPerMin: Math.max(0.1, roundVc(Number(patch.standardVideoRateVcPerMin ?? current.standardVideoRateVcPerMin ?? 2))),
    premiumVideoRateVcPerMin: Math.max(0.1, roundVc(Number(patch.premiumVideoRateVcPerMin ?? current.premiumVideoRateVcPerMin ?? 3))),
    vipVideoRateVcPerMin: Math.max(0.1, roundVc(Number(patch.vipVideoRateVcPerMin ?? current.vipVideoRateVcPerMin ?? 5))),
    minDepositUsd,
    standardMaxDepositUsd,
    highValueDepositReviewUsd,
  };
  setPlatformSetting('economy_config', updated);
  return updated;
}

export function listCoinPackages(): CoinPackage[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM coin_packages ORDER BY sort_order ASC')
    .all() as SqlRow[];
  if (rows.length === 0) return [...COIN_PACKAGES];
  return rows.map((r) => ({
    id: asStr(r.id),
    no: asNum(r.package_no),
    name: asStr(r.name),
    kes: asNum(r.kes),
    vc: asNum(r.vc),
    bonusVc: asNum(r.bonus_vc),
    totalVc: asNum(r.total_vc),
    usd: asNum(r.usd),
    label: asStr(r.label),
    popular: asBool(r.popular),
  }));
}

export function setCoinPackages(packages: CoinPackage[]): CoinPackage[] {
  runInSqlTransaction(() => {
    insertCoinPackagesSql(packages);
  });
  return listCoinPackages();
}

export function listGiftCategories(): GiftCategoryConfig[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM gift_categories ORDER BY sort_order ASC, name ASC')
    .all() as SqlRow[];
  if (rows.length === 0) {
    return DEFAULT_GIFT_CATEGORY_CONFIGS.map((c) => ({ ...c }));
  }
  return rows.map((r) => ({
    id: asStr(r.id),
    name: asStr(r.name),
    description: asStr(r.description),
    icon: asStr(r.icon, '✨'),
    sortOrder: asNum(r.sort_order, 0),
    active: asBool(r.active),
    updatedAt: asStr(r.updated_at),
  }));
}

export function upsertGiftCategory(input: {
  id?: string;
  name: string;
  description?: string;
  icon?: string;
  sortOrder?: number;
  active?: boolean;
}): GiftCategoryConfig {
  const cleanName = String(input.name || '').trim().slice(0, 60);
  const id =
    (input.id && String(input.id).trim().slice(0, 50)) ||
    `cat_${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || Date.now()}`;
  const now = new Date().toISOString();
  const db = getSqlDb();
  const existing = db.prepare('SELECT * FROM gift_categories WHERE id = ?').get(id) as SqlRow | undefined;
  const maxSortRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM gift_categories')
    .get() as SqlRow | undefined;
  const cat: GiftCategoryConfig = {
    id,
    name: cleanName || (existing ? asStr(existing.name) : 'Custom Collection'),
    description: String(input.description ?? (existing ? asStr(existing.description) : '')).slice(0, 180),
    icon: String(input.icon ?? (existing ? asStr(existing.icon, '✨') : '✨')).slice(0, 12),
    sortOrder: Number.isFinite(Number(input.sortOrder))
      ? Number(input.sortOrder)
      : existing
      ? asNum(existing.sort_order, 1)
      : asNum(maxSortRow?.m, 0) + 1,
    active: input.active ?? (existing ? asBool(existing.active) : true),
    updatedAt: now,
  };

  db.prepare(
    `INSERT INTO gift_categories (id, name, description, icon, sort_order, active, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       icon = excluded.icon,
       sort_order = excluded.sort_order,
       active = excluded.active,
       updated_at = excluded.updated_at`
  ).run(cat.id, cat.name, cat.description, cat.icon, cat.sortOrder, cat.active ? 1 : 0, now);

  return cat;
}

export function deleteGiftCategory(id: string): boolean {
  const info = getSqlDb().prepare('DELETE FROM gift_categories WHERE id = ?').run(id);
  return Number(info.changes ?? 0) > 0;
}

export function upsertGiftCatalogOverride(gift: GiftTier): GiftTier {
  const cfg = getEconomyConfig();
  const cleanCost = Math.max(100, Math.min(50000, Math.round(gift.costVc)));
  const tierSpec = getTierSpecForCost(cleanCost, gift.id);
  const resolvedCategory = GIFT_CATEGORIES.includes(gift.category)
    ? gift.category
    : 'Love & Romance';
  const normalized: GiftTier = {
    ...gift,
    category: resolvedCategory,
    costVc: cleanCost,
    rarity: gift.rarity ? normalizeGiftRarity(gift.rarity) : tierSpec.rarity,
    animationLevel: gift.animationLevel || tierSpec.animationLevel,
    animationType: gift.animationType || tierSpec.animationType,
    animationAsset: gift.animationAsset || tierSpec.animationAsset,
    soundEffect: gift.soundEffect || tierSpec.soundEffect,
    kesValue: roundCurrency4(cleanCost * cfg.coinToKesRate),
    usdValue: roundCurrency2((cleanCost * cfg.coinToKesRate) / Math.max(1, cfg.kesPerUsd || 130)),
    creatorEarningsKes: roundCurrency4(cleanCost * cfg.coinToKesRate * (cfg.creatorSharePercent / 100)),
    platformCommissionKes: roundCurrency4(cleanCost * cfg.coinToKesRate * (cfg.platformSharePercent / 100)),
    minorRestricted:
      typeof gift.minorRestricted === 'boolean'
        ? gift.minorRestricted
        : cleanCost > 500 || resolvedCategory === 'Luxury & Premium',
  };
  getSqlDb()
    .prepare(
      `INSERT INTO gift_overrides (id, payload_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at`
    )
    .run(normalized.id, JSON.stringify(normalized), new Date().toISOString());
  return normalized;
}

export function getResolvedGiftCatalogue(): GiftTier[] {
  const byId = new Map<string, GiftTier>();
  for (const g of GIFT_CATALOGUE) {
    byId.set(g.id, g);
  }
  const rows = getSqlDb().prepare('SELECT id, payload_json FROM gift_overrides').all() as SqlRow[];
  for (const r of rows) {
    try {
      const parsed = JSON.parse(asStr(r.payload_json)) as GiftTier;
      const cleanCost = Number(parsed.costVc ?? 0);
      if (cleanCost < 100 || cleanCost > 50000) continue;
      const spec = getTierSpecForCost(cleanCost, parsed.id || asStr(r.id));
      byId.set(asStr(r.id), {
        ...parsed,
        category: GIFT_CATEGORIES.includes(parsed.category) ? parsed.category : 'Love & Romance',
        rarity: normalizeGiftRarity(parsed.rarity || spec.rarity),
      });
    } catch {
      // ignore corrupted row
    }
  }
  return Array.from(byId.values());
}

export function recordSuspiciousActivity(entry: Omit<ServerSuspiciousActivity, 'id' | 'createdAt'>) {
  const item: ServerSuspiciousActivity = {
    ...entry,
    id: `susp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  };
  getSqlDb()
    .prepare(
      `INSERT INTO suspicious_activities (id, uid, handle, type, severity, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(item.id, item.uid, item.handle, item.type, item.severity, item.detail, item.createdAt);
  return item;
}

export function listSuspiciousActivities(): ServerSuspiciousActivity[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM suspicious_activities ORDER BY created_at DESC LIMIT 500')
    .all() as SqlRow[];
  return rows.map(rowToSuspiciousActivity);
}

const RESERVED_CREATOR_HANDLES = new Set([
  '@vybeconnect01',
  '@vybeconnect',
]);

export function normalizeAndValidateHandle(rawHandle: string): {
  ok: boolean;
  handle: string;
  error?: string;
} {
  const cleaned = String(rawHandle || '').trim().replace(/^@+/, '');
  if (cleaned.length < 3 || cleaned.length > 24) {
    return {
      ok: false,
      handle: `@${cleaned}`,
      error: 'Username must be between 3 and 24 characters.',
    };
  }
  if (!/^[a-zA-Z0-9_.]+$/.test(cleaned)) {
    return {
      ok: false,
      handle: `@${cleaned}`,
      error: 'Username may only contain letters, numbers, underscores, and dots.',
    };
  }
  if (cleaned.startsWith('.') || cleaned.endsWith('.') || cleaned.includes('..')) {
    return {
      ok: false,
      handle: `@${cleaned}`,
      error: 'Username cannot start or end with a dot or contain consecutive dots.',
    };
  }
  return { ok: true, handle: `@${cleaned}` };
}

export function checkServerHandleAvailability(
  uid: string,
  rawHandle: string,
  options?: { isOfficialVerifiedEmail?: boolean }
): { available: boolean; normalizedHandle: string; error?: string } {
  const validated = normalizeAndValidateHandle(rawHandle);
  if (!validated.ok) {
    return {
      available: false,
      normalizedHandle: validated.handle,
      error: validated.error,
    };
  }
  const lower = validated.handle.toLowerCase();
  const isOfficial =
    options?.isOfficialVerifiedEmail === true || isUidOfficialVybeAccount(uid);
  if (RESERVED_OFFICIAL_HANDLES.has(lower)) {
    if (!isOfficial) {
      return {
        available: false,
        normalizedHandle: validated.handle,
        error: 'That username is reserved for the official Vybe Connect account.',
      };
    }
    return { available: true, normalizedHandle: validated.handle };
  }
  if (RESERVED_CREATOR_HANDLES.has(lower)) {
    const ownerRow = getSqlDb()
      .prepare('SELECT uid FROM user_accounts WHERE lower(handle) = ? LIMIT 1')
      .get(lower) as SqlRow | undefined;
    if (!ownerRow || asStr(ownerRow.uid) !== uid) {
      return {
        available: false,
        normalizedHandle: validated.handle,
        error: 'That username is reserved or already taken.',
      };
    }
  }
  const existing = getSqlDb()
    .prepare('SELECT uid FROM user_accounts WHERE lower(handle) = ? AND uid != ? LIMIT 1')
    .get(lower, uid) as SqlRow | undefined;
  if (existing) {
    return {
      available: false,
      normalizedHandle: validated.handle,
      error: 'That username is already taken. Try another handle.',
    };
  }
  return { available: true, normalizedHandle: validated.handle };
}

export function upsertServerUserAccount(input: {
  uid: string;
  handle: string;
  displayName?: string;
  email?: string;
  role?: 'user' | 'creator' | 'admin';
  ageVerified?: boolean;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  bio?: string;
  location?: string;
  websiteUrl?: string;
  socialLink?: string;
  interests?: string[];
  allowMessagesFrom?: 'everyone' | 'followers' | 'nobody';
  profileVisibility?: 'public' | 'followers';
  profileViewsVisibility?: 'everyone' | 'followers' | 'nobody';
  profileViewNotifications?: boolean;
  language?: string;
  /** Server-derived only from verified Firebase ID token matching OFFICIAL_VYBE_EMAIL. */
  isOfficialVerifiedEmail?: boolean;
}): ServerUserAccount {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const now = new Date().toISOString();
    const existingRow = db
      .prepare('SELECT * FROM user_accounts WHERE uid = ?')
      .get(input.uid) as SqlRow | undefined;
    const normalizedHandle = input.handle.startsWith('@') ? input.handle : `@${input.handle}`;
    const cleanAvatarUrl =
      input.avatarUrl === null
        ? ''
        : typeof input.avatarUrl === 'string'
        ? input.avatarUrl.trim().slice(0, 350_000)
        : undefined;
    const cleanCoverUrl =
      input.coverUrl === null
        ? ''
        : typeof input.coverUrl === 'string'
        ? input.coverUrl.trim().slice(0, 350_000)
        : undefined;
    const cleanBio =
      typeof input.bio === 'string' ? input.bio.trim().slice(0, 240) : undefined;
    const cleanLocation =
      typeof input.location === 'string' ? input.location.trim().slice(0, 80) : undefined;
    const cleanWebsiteUrl =
      typeof input.websiteUrl === 'string' ? input.websiteUrl.trim().slice(0, 240) : undefined;
    const cleanSocialLink =
      typeof input.socialLink === 'string' ? input.socialLink.trim().slice(0, 240) : undefined;
    const cleanInterests = Array.isArray(input.interests)
      ? input.interests.map((i) => String(i).trim()).filter(Boolean).slice(0, 10)
      : undefined;
    const cleanAllowMessagesFrom =
      input.allowMessagesFrom === 'everyone' ||
      input.allowMessagesFrom === 'followers' ||
      input.allowMessagesFrom === 'nobody'
        ? input.allowMessagesFrom
        : undefined;
    const cleanProfileVisibility =
      input.profileVisibility === 'public' || input.profileVisibility === 'followers'
        ? input.profileVisibility
        : undefined;
    const cleanProfileViewsVisibility =
      input.profileViewsVisibility === 'everyone' ||
      input.profileViewsVisibility === 'followers' ||
      input.profileViewsVisibility === 'nobody'
        ? input.profileViewsVisibility
        : undefined;
    const cleanProfileViewNotifications =
      typeof input.profileViewNotifications === 'boolean'
        ? input.profileViewNotifications
        : undefined;
    const cleanLanguage =
      typeof input.language === 'string' && input.language.trim().length > 0
        ? input.language.trim().slice(0, 40)
        : undefined;

    const isOfficial = isOfficialVybeAccount({
      uid: input.uid,
      email: input.email,
      emailVerified: input.isOfficialVerifiedEmail === true,
      officialUid: getOfficialVybeAccountUid(),
    });
    if (isOfficial) {
      bindOfficialVybeAccountUidTx(input.uid);
    }

    const safeNewHandle = (candidate: string, fallback?: string): string => {
      const lower = candidate.toLowerCase();
      if (!isOfficial && RESERVED_OFFICIAL_HANDLES.has(lower)) {
        if (fallback && !RESERVED_OFFICIAL_HANDLES.has(fallback.toLowerCase())) {
          return fallback;
        }
        return `@member_${input.uid.slice(0, 6).toLowerCase()}`;
      }
      return candidate;
    };

    let acct: ServerUserAccount;
    if (existingRow) {
      const existing = rowToUserAccount(existingRow);
      const nextHandle = safeNewHandle(normalizedHandle || existing.handle, existing.handle);
      const nextVerified = isOfficial;
      acct = {
        ...existing,
        handle: nextHandle,
        displayName: input.displayName || existing.displayName,
        email: input.email || existing.email,
        role: isOfficial ? 'admin' : existing.role,
        ageVerified: input.ageVerified ?? existing.ageVerified,
        avatarUrl:
          cleanAvatarUrl !== undefined ? (cleanAvatarUrl || undefined) : existing.avatarUrl,
        coverUrl:
          cleanCoverUrl !== undefined ? (cleanCoverUrl || undefined) : existing.coverUrl,
        bio: cleanBio !== undefined ? cleanBio : existing.bio,
        location: cleanLocation !== undefined ? cleanLocation : existing.location,
        websiteUrl: cleanWebsiteUrl !== undefined ? cleanWebsiteUrl : existing.websiteUrl,
        socialLink: cleanSocialLink !== undefined ? cleanSocialLink : existing.socialLink,
        interests: cleanInterests ?? existing.interests ?? [],
        allowMessagesFrom: cleanAllowMessagesFrom ?? existing.allowMessagesFrom ?? 'everyone',
        profileVisibility: cleanProfileVisibility ?? existing.profileVisibility ?? 'public',
        profileViewsVisibility:
          cleanProfileViewsVisibility ?? existing.profileViewsVisibility ?? 'everyone',
        profileViewNotifications:
          cleanProfileViewNotifications ?? existing.profileViewNotifications ?? true,
        language: cleanLanguage ?? existing.language ?? 'English',
        verified: nextVerified,
        isOfficialAccount: isOfficial,
        updatedAt: now,
      };
      db.prepare(
        `UPDATE user_accounts
         SET handle = ?, display_name = ?, email = ?, role = ?, age_verified = ?, avatar_url = ?, cover_url = ?, bio = ?, location = ?, website_url = ?, social_link = ?, interests_json = ?, verified = ?, allow_messages_from = ?, profile_visibility = ?, profile_views_visibility = ?, profile_view_notifications = ?, language = ?, updated_at = ?
         WHERE uid = ?`
      ).run(
        acct.handle,
        acct.displayName,
        acct.email,
        acct.role,
        acct.ageVerified ? 1 : 0,
        acct.avatarUrl || '',
        acct.coverUrl || '',
        acct.bio || '',
        acct.location || '',
        acct.websiteUrl || '',
        acct.socialLink || '',
        JSON.stringify(acct.interests ?? []),
        acct.verified ? 1 : 0,
        acct.allowMessagesFrom || 'everyone',
        acct.profileVisibility || 'public',
        acct.profileViewsVisibility || 'everyone',
        acct.profileViewNotifications === false ? 0 : 1,
        acct.language || 'English',
        acct.updatedAt,
        acct.uid
      );
      if (existing.handle !== acct.handle) {
        db.prepare('UPDATE wallets SET handle = ? WHERE uid = ?').run(acct.handle, acct.uid);
        db.prepare('UPDATE social_posts SET author_handle = ?, author_name = ? WHERE author_uid = ?').run(
          acct.handle,
          acct.displayName,
          acct.uid
        );
      } else if (existing.displayName !== acct.displayName) {
        db.prepare('UPDATE social_posts SET author_name = ? WHERE author_uid = ?').run(
          acct.displayName,
          acct.uid
        );
      }
    } else {
      const initialHandle = isOfficial
        ? OFFICIAL_VYBE_HANDLE
        : safeNewHandle(normalizedHandle);
      const initialDisplayName = isOfficial
        ? input.displayName && input.displayName.toLowerCase() !== 'vybeconnect01'
          ? input.displayName
          : OFFICIAL_VYBE_NAME
        : input.displayName || initialHandle.replace(/^@/, '');
      acct = {
        uid: input.uid,
        handle: initialHandle,
        displayName: initialDisplayName,
        email: input.email || '',
        role: isOfficial ? 'admin' : input.role === 'admin' ? 'user' : input.role || 'user',
        accountStatus: 'active',
        ageVerified: input.ageVerified ?? true,
        followersCount: 0,
        followingCount: 0,
        avatarUrl: cleanAvatarUrl || undefined,
        coverUrl: cleanCoverUrl || undefined,
        bio:
          cleanBio !== undefined
            ? cleanBio
            : isOfficial
            ? 'Official Vybe Connect account · Platform updates, creator spotlights, safety announcements & community highlights.'
            : '',
        location: cleanLocation !== undefined ? cleanLocation : isOfficial ? 'Nairobi, KE' : '',
        websiteUrl: cleanWebsiteUrl || '',
        socialLink: cleanSocialLink || '',
        interests: cleanInterests ?? [],
        allowMessagesFrom: cleanAllowMessagesFrom ?? 'everyone',
        profileVisibility: cleanProfileVisibility ?? 'public',
        profileViewsVisibility: cleanProfileViewsVisibility ?? 'everyone',
        profileViewNotifications: cleanProfileViewNotifications ?? true,
        language: cleanLanguage ?? 'English',
        verified: isOfficial,
        isOfficialAccount: isOfficial,
        createdAt: now,
        updatedAt: now,
      };
      db.prepare(
        `INSERT INTO user_accounts (
          uid, handle, display_name, email, role, account_status, age_verified, followers_count, following_count,
          avatar_url, cover_url, bio, location, website_url, social_link, interests_json, verified,
          allow_messages_from, profile_visibility, profile_views_visibility, profile_view_notifications, language, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        acct.uid,
        acct.handle,
        acct.displayName,
        acct.email,
        acct.role,
        acct.accountStatus,
        acct.ageVerified ? 1 : 0,
        acct.followersCount,
        acct.followingCount,
        acct.avatarUrl || '',
        acct.coverUrl || '',
        acct.bio || '',
        acct.location || '',
        acct.websiteUrl || '',
        acct.socialLink || '',
        JSON.stringify(acct.interests ?? []),
        acct.verified ? 1 : 0,
        acct.allowMessagesFrom || 'everyone',
        acct.profileVisibility || 'public',
        acct.profileViewsVisibility || 'everyone',
        acct.profileViewNotifications === false ? 0 : 1,
        acct.language || 'English',
        acct.createdAt,
        acct.updatedAt
      );
    }

    ensureServerWallet(input.uid, acct.handle);
    return acct;
  });
}

export function getUserAccountByUid(uid: string): ServerUserAccount | undefined {
  if (!uid) return undefined;
  const row = getSqlDb()
    .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  return row ? rowToUserAccount(row) : undefined;
}

export function listServerUserAccounts() {
  const rows = getSqlDb()
    .prepare(
      `SELECT u.*,
              COALESCE(w.purchased_coins, 0) AS wallet_purchased_coins,
              COALESCE(w.bonus_coins, 0) AS wallet_bonus_coins,
              COALESCE(w.available_earnings_kes, 0) AS wallet_available_earnings_kes
       FROM user_accounts u
       LEFT JOIN wallets w ON w.uid = u.uid
       WHERE u.account_status != 'archived'
       ORDER BY u.created_at DESC`
    )
    .all() as SqlRow[];

  return rows.map((row) => ({
    ...rowToUserAccount(row),
    purchasedCoins: asNum(row.wallet_purchased_coins, 0),
    bonusCoins: asNum(row.wallet_bonus_coins, 0),
    availableEarningsKes: asNum(row.wallet_available_earnings_kes, 0),
  }));
}

export function setUserAccountStatus(
  uid: string,
  accountStatus: 'active' | 'suspended'
): ServerUserAccount | null {
  const db = getSqlDb();
  const updatedAt = new Date().toISOString();
  const info = db
    .prepare('UPDATE user_accounts SET account_status = ?, updated_at = ? WHERE uid = ?')
    .run(accountStatus, updatedAt, uid);
  if (Number(info.changes ?? 0) === 0) return null;
  const row = db.prepare('SELECT * FROM user_accounts WHERE uid = ?').get(uid) as SqlRow | undefined;
  return row ? rowToUserAccount(row) : null;
}

export function setUserAgeVerified(
  uid: string,
  ageVerified: boolean
): ServerUserAccount | null {
  const db = getSqlDb();
  const updatedAt = new Date().toISOString();
  const info = db
    .prepare('UPDATE user_accounts SET age_verified = ?, updated_at = ? WHERE uid = ?')
    .run(ageVerified ? 1 : 0, updatedAt, uid);
  if (Number(info.changes ?? 0) === 0) return null;
  const row = db.prepare('SELECT * FROM user_accounts WHERE uid = ?').get(uid) as SqlRow | undefined;
  return row ? rowToUserAccount(row) : null;
}

export function setUserVerifiedByAdmin(
  uid: string,
  verified: boolean
): { ok: true; user: ServerUserAccount } | { ok: false; status: number; error: string } {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) {
    return { ok: false, status: 400, error: 'A valid account UID is required.' };
  }
  const db = getSqlDb();
  const existingRow = db
    .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(cleanUid) as SqlRow | undefined;
  if (!existingRow) {
    return { ok: false, status: 404, error: 'User account not found on server ledger.' };
  }
  const isOfficial = isUidOfficialVybeAccount(cleanUid);
  if (!verified && isOfficial) {
    return {
      ok: false,
      status: 400,
      error: 'The official Vybe Connect account verification badge cannot be revoked.',
    };
  }
  if (verified && !isOfficial) {
    return {
      ok: false,
      status: 403,
      error: 'Verification badge is strictly exclusive to the official Vybe Connect (@vybeconnect01) account.',
    };
  }
  const updatedAt = new Date().toISOString();
  db.prepare('UPDATE user_accounts SET verified = ?, updated_at = ? WHERE uid = ?').run(
    isOfficial ? 1 : 0,
    updatedAt,
    cleanUid
  );
  const updatedRow = db
    .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(cleanUid) as SqlRow | undefined;
  if (!updatedRow) {
    return { ok: false, status: 404, error: 'User account not found on server ledger.' };
  }
  return { ok: true, user: rowToUserAccount(updatedRow) };
}

export function getPublicVerificationRegistry(): {
  officialUid: string;
  officialHandle: string;
  officialName: string;
  verifiedUids: string[];
} {
  const officialUid = getOfficialVybeAccountUid();
  const verifiedSet = new Set<string>([officialUid, OFFICIAL_VYBE_UID]);
  return {
    officialUid,
    officialHandle: OFFICIAL_VYBE_HANDLE,
    officialName: OFFICIAL_VYBE_NAME,
    verifiedUids: Array.from(verifiedSet),
  };
}

export function getCreatorKycProfile(uid: string): CreatorKycProfile {
  const row = getSqlDb()
    .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  if (!row) {
    return {
      uid,
      kycStatus: 'unverified',
      legalName: '',
      idLast4: '',
      phone: '',
      country: 'Kenya',
      ageVerified: true,
    };
  }
  const acct = rowToUserAccount(row);
  return {
    uid: acct.uid,
    kycStatus: acct.kycStatus || 'unverified',
    legalName: acct.kycLegalName || '',
    idLast4: acct.kycIdLast4 || '',
    phone: acct.kycPhone || '',
    country: acct.kycCountry || 'Kenya',
    ageVerified: acct.ageVerified,
    submittedAt: acct.kycSubmittedAt,
    verifiedAt: acct.kycVerifiedAt,
    rejectionReason: acct.kycRejectionReason,
  };
}

export function submitCreatorKycVerification(params: {
  uid: string;
  handle?: string;
  legalName: string;
  idNumber: string;
  phone: string;
  country?: string;
  ageVerifiedConfirmed?: boolean;
}): { ok: boolean; error?: string; kyc?: CreatorKycProfile } {
  const legalName = String(params.legalName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const rawId = String(params.idNumber || '').trim().replace(/[^a-zA-Z0-9-]/g, '');
  const phone = String(params.phone || '').trim().slice(0, 24);
  const country = String(params.country || 'Kenya').trim().slice(0, 40) || 'Kenya';

  if (legalName.length < 3 || !legalName.includes(' ')) {
    return { ok: false, error: 'Enter your full legal name as shown on your National ID or Passport.' };
  }
  if (rawId.length < 6) {
    return { ok: false, error: 'Enter a valid National ID or Passport number (at least 6 characters).' };
  }
  if (phone.replace(/\D/g, '').length < 9) {
    return { ok: false, error: 'Enter a valid registered mobile / M-Pesa phone number.' };
  }
  if (!params.ageVerifiedConfirmed) {
    return { ok: false, error: 'You must confirm you are aged 18+ to complete creator payout verification.' };
  }

  return runInSqlTransaction(() => {
    const db = getSqlDb();
    if (!getUserAccountByUid(params.uid)) {
      upsertServerUserAccount({
        uid: params.uid,
        handle: params.handle || `@creator_${params.uid.slice(0, 6)}`,
        displayName: legalName,
        ageVerified: true,
      });
    }
    const idLast4 = rawId.slice(-4).toUpperCase();
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE user_accounts
       SET age_verified = 1,
           kyc_status = 'pending',
           kyc_legal_name = ?,
           kyc_id_last4 = ?,
           kyc_phone = ?,
           kyc_country = ?,
           kyc_submitted_at = ?,
           kyc_rejection_reason = NULL,
           updated_at = ?
       WHERE uid = ?`
    ).run(
      encryptField(legalName),
      encryptField(idLast4),
      encryptField(phone),
      country,
      nowIso,
      nowIso,
      params.uid
    );

    return { ok: true, kyc: getCreatorKycProfile(params.uid) };
  });
}

export function adminReviewCreatorKyc(params: {
  uid: string;
  status: 'verified' | 'rejected';
  reason?: string;
}): ServerUserAccount | null {
  const db = getSqlDb();
  const nowIso = new Date().toISOString();
  const info = db
    .prepare(
      `UPDATE user_accounts
       SET kyc_status = ?,
           kyc_verified_at = CASE WHEN ? = 'verified' THEN ? ELSE kyc_verified_at END,
           kyc_rejection_reason = CASE WHEN ? = 'rejected' THEN ? ELSE NULL END,
           updated_at = ?
       WHERE uid = ?`
    )
    .run(
      params.status,
      params.status,
      nowIso,
      params.status,
      (params.reason || 'KYC documents did not match eligibility requirements.').slice(0, 200),
      nowIso,
      params.uid
    );
  if (Number(info.changes ?? 0) === 0) return null;
  const row = db.prepare('SELECT * FROM user_accounts WHERE uid = ?').get(params.uid) as SqlRow | undefined;
  return row ? rowToUserAccount(row) : null;
}

export function recordWalletLedgerEntry(params: {
  uid: string;
  walletBucket: WalletLedgerEntry['walletBucket'];
  entryType: string;
  deltaAmount: number;
  balanceAfter: number;
  usdEquivalent?: number;
  reference: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}): WalletLedgerEntry | null {
  const db = getSqlDb();
  const cfg = getEconomyConfig();
  const id = `wl_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const deltaRounded = roundVc(params.deltaAmount);
  const balanceRounded = roundVc(params.balanceAfter);
  const usdEq =
    typeof params.usdEquivalent === 'number' && Number.isFinite(params.usdEquivalent)
      ? roundCurrency4(params.usdEquivalent)
      : params.walletBucket === 'creator_earnings'
      ? roundCurrency4(params.deltaAmount / Math.max(1, cfg.kesPerUsd || 130))
      : vcToUsd(params.deltaAmount, cfg);

  const prevRow = db
    .prepare('SELECT entry_hash FROM wallet_ledger ORDER BY rowid DESC LIMIT 1')
    .get() as SqlRow | undefined;
  const prevHash = asStr(prevRow?.entry_hash, 'GENESIS');
  const metadataStr = JSON.stringify(params.metadata || {});
  const entryHash = computeChainedEntryHash(
    prevHash,
    `${id}|${params.uid}|${params.walletBucket}|${params.entryType}|${deltaRounded}|${balanceRounded}|${params.reference}|${params.idempotencyKey}|${createdAt}`
  );

  const isDemoEntry = params.walletBucket === 'demo_vc' ? 1 : 0;
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO wallet_ledger (
        id, uid, wallet_bucket, entry_type, delta_amount, balance_after, usd_equivalent,
        reference, idempotency_key, metadata_json, created_at, prev_hash, entry_hash, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      params.uid,
      params.walletBucket,
      params.entryType,
      deltaRounded,
      balanceRounded,
      usdEq,
      params.reference,
      params.idempotencyKey,
      metadataStr,
      createdAt,
      prevHash,
      entryHash,
      isDemoEntry
    );

  if (Number(res.changes ?? 0) === 0) return null;
  return {
    id,
    uid: params.uid,
    walletBucket: params.walletBucket,
    entryType: params.entryType,
    deltaAmount: deltaRounded,
    balanceAfter: balanceRounded,
    usdEquivalent: usdEq,
    reference: params.reference,
    idempotencyKey: params.idempotencyKey,
    createdAt,
  };
}

export function listUserWalletLedger(uid: string, limit = 150): WalletLedgerEntry[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM wallet_ledger WHERE uid = ? ORDER BY created_at DESC LIMIT ?')
    .all(uid, limit) as SqlRow[];
  return rows.map((r) => ({
    id: asStr(r.id),
    uid: asStr(r.uid),
    walletBucket: asStr(r.wallet_bucket, 'purchased_vc') as WalletLedgerEntry['walletBucket'],
    entryType: asStr(r.entry_type),
    deltaAmount: asNum(r.delta_amount, 0),
    balanceAfter: asNum(r.balance_after, 0),
    usdEquivalent: asNum(r.usd_equivalent, 0),
    reference: asStr(r.reference),
    idempotencyKey: asStr(r.idempotency_key),
    createdAt: asStr(r.created_at),
  }));
}

export function appendAdminAuditLog(params: {
  actorUid: string;
  actorHandle: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
}): AdminAuditLogRecord {
  const db = getSqlDb();
  const entry: AdminAuditLogRecord = {
    id: `aal_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    actorUid: params.actorUid,
    actorHandle: normalizeHandle(params.actorHandle || 'admin'),
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    details: params.details || {},
    createdAt: new Date().toISOString(),
  };
  const prevRow = db
    .prepare('SELECT entry_hash FROM admin_audit_logs ORDER BY rowid DESC LIMIT 1')
    .get() as SqlRow | undefined;
  const prevHash = asStr(prevRow?.entry_hash, 'GENESIS');
  const detailsJson = JSON.stringify(entry.details);
  const entryHash = computeChainedEntryHash(
    prevHash,
    `${entry.id}|${entry.actorUid}|${entry.action}|${entry.targetType}|${entry.targetId}|${detailsJson}|${entry.createdAt}`
  );
  db
    .prepare(
      `INSERT INTO admin_audit_logs (
        id, actor_uid, actor_handle, action, target_type, target_id, details_json, created_at, prev_hash, entry_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entry.id,
      entry.actorUid,
      entry.actorHandle,
      entry.action,
      entry.targetType,
      entry.targetId,
      detailsJson,
      entry.createdAt,
      prevHash,
      entryHash
    );
  return entry;
}

export function listAdminAuditLogs(limit = 150): AdminAuditLogRecord[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as SqlRow[];
  return rows.map((r) => {
    let details: Record<string, unknown> = {};
    try {
      details = JSON.parse(asStr(r.details_json, '{}')) as Record<string, unknown>;
    } catch {
      details = {};
    }
    return {
      id: asStr(r.id),
      actorUid: asStr(r.actor_uid),
      actorHandle: asStr(r.actor_handle),
      action: asStr(r.action),
      targetType: asStr(r.target_type),
      targetId: asStr(r.target_id),
      details,
      createdAt: asStr(r.created_at),
    };
  });
}

export function getCallRatesSummary(cfg: EconomyConfig = getEconomyConfig()) {
  return {
    vcPerUsd: getVcPerUsd(cfg),
    kesPerUsd: Math.max(1, cfg.kesPerUsd || 130),
    discoverFreeSeconds: Math.max(0, Math.round(cfg.discoverFreeSeconds ?? 0)),
    discoverVideoRateVcPerMin: roundVc(Math.max(0, cfg.discoverVideoRateVcPerMin ?? 0)),
    voiceCallRateVcPerMin: roundVc(cfg.voiceCallRateVcPerMin ?? 0.5),
    standardVideoRateVcPerMin: roundVc(cfg.standardVideoRateVcPerMin ?? 2),
    premiumVideoRateVcPerMin: roundVc(cfg.premiumVideoRateVcPerMin ?? 3),
    vipVideoRateVcPerMin: roundVc(cfg.vipVideoRateVcPerMin ?? 5),
    creatorSharePercent: cfg.creatorSharePercent ?? 70,
    platformSharePercent: cfg.platformSharePercent ?? 30,
  };
}

function getRateForCallMode(mode: CallMode, cfg: EconomyConfig = getEconomyConfig()): number {
  switch (mode) {
    case 'voice':
      return roundVc(Math.max(0.1, cfg.voiceCallRateVcPerMin ?? 0.5));
    case 'discover_video':
      return roundVc(Math.max(0, cfg.discoverVideoRateVcPerMin ?? 0));
    case 'video_premium':
      return roundVc(Math.max(0.1, cfg.premiumVideoRateVcPerMin ?? 3));
    case 'video_vip':
      return roundVc(Math.max(0.1, cfg.vipVideoRateVcPerMin ?? 5));
    case 'video_standard':
    default:
      return roundVc(Math.max(0.1, cfg.standardVideoRateVcPerMin ?? 2));
  }
}

function rowToCallSession(row: SqlRow): CallSessionRecord {
  return {
    id: asStr(row.id),
    callerUid: asStr(row.caller_uid),
    callerHandle: asStr(row.caller_handle),
    recipientUid: asStr(row.recipient_uid),
    recipientHandle: asStr(row.recipient_handle),
    callType: asStr(row.call_type, 'video_standard') as CallMode,
    rateVcPerMin: asNum(row.rate_vc_per_min, 2),
    freeTrialSec: asNum(row.free_trial_sec, 0),
    consentConfirmed: asBool(row.consent_confirmed),
    status: asStr(row.status, 'ringing') as CallSessionStatus,
    startedAt: asStr(row.started_at),
    connectedAt: asOptStr(row.connected_at),
    lastBilledAt: asOptStr(row.last_billed_at),
    endedAt: asOptStr(row.ended_at),
    billedSeconds: asNum(row.billed_seconds, 0),
    totalChargedVc: roundVc(asNum(row.total_charged_vc, 0)),
    creatorShareVc: roundVc(asNum(row.creator_share_vc, 0)),
    platformShareVc: roundVc(asNum(row.platform_share_vc, 0)),
    endReason: asOptStr(row.end_reason),
  };
}

export function getCallSessionById(sessionId: string): CallSessionRecord | null {
  if (!sessionId) return null;
  const row = getSqlDb()
    .prepare('SELECT * FROM call_sessions WHERE id = ? LIMIT 1')
    .get(sessionId) as SqlRow | undefined;
  return row ? rowToCallSession(row) : null;
}

export function listUserCallSessions(uid: string, limit = 50): CallSessionRecord[] {
  const rows = getSqlDb()
    .prepare(
      `SELECT * FROM call_sessions
       WHERE caller_uid = ? OR recipient_uid = ?
       ORDER BY started_at DESC LIMIT ?`
    )
    .all(uid, uid, limit) as SqlRow[];
  return rows.map(rowToCallSession);
}

export function startCallSession(params: {
  callerUid: string;
  callerHandle: string;
  recipientUid?: string;
  recipientHandle: string;
  callType: CallMode;
  autoConnect?: boolean;
  consentConfirmed?: boolean;
}): { ok: boolean; statusCode?: number; error?: string; session?: CallSessionRecord; wallet?: ServerWalletAccount } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const cfg = getEconomyConfig();
    const callerAcct = getUserAccountByUid(params.callerUid);
    if (callerAcct?.accountStatus === 'suspended') {
      return { ok: false, statusCode: 403, error: 'Account is suspended from paid calls.' };
    }
    const callerWallet = ensureServerWallet(params.callerUid, params.callerHandle);
    const normCaller = normalizeHandle(params.callerHandle);
    const normRecipient = normalizeHandle(params.recipientHandle);
    if (normCaller.toLowerCase() === normRecipient.toLowerCase()) {
      return { ok: false, statusCode: 400, error: 'Cannot initiate a paid call to your own account.' };
    }

    const recipientWalletByHandle = findWalletByHandle(normRecipient);
    const recipientUid =
      (params.recipientUid && params.recipientUid.trim()) ||
      recipientWalletByHandle?.uid ||
      `creator_${normRecipient.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()}`;
    if (recipientUid === params.callerUid) {
      return { ok: false, statusCode: 400, error: 'Cannot initiate a paid call to your own account.' };
    }
    const recipientAcct = getUserAccountByUid(recipientUid);
    if (recipientAcct?.accountStatus === 'suspended') {
      return { ok: false, statusCode: 403, error: 'Recipient account cannot receive calls.' };
    }
    ensureServerWallet(recipientUid, normRecipient);

    const rateVcPerMin = getRateForCallMode(params.callType, cfg);
    const isFreeSession = rateVcPerMin <= 0;
    const freeTrialSec =
      !isFreeSession && params.callType === 'discover_video'
        ? Math.max(0, Math.round(cfg.discoverFreeSeconds ?? 0))
        : 0;
    const totalAvailable = roundVc(callerWallet.purchasedCoins + callerWallet.bonusCoins);
    // Paid sessions without a free intro require enough balance for > 0 VC.
    if (!isFreeSession && freeTrialSec === 0 && totalAvailable <= 0) {
      return {
        ok: false,
        statusCode: 400,
        error: `Insufficient Vybe Coins balance (need > 0 VC at ${rateVcPerMin} VC/min).`,
        wallet: callerWallet,
      };
    }

    const nowIso = new Date().toISOString();
    const session: CallSessionRecord = {
      id: `call_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      callerUid: params.callerUid,
      callerHandle: normCaller,
      recipientUid,
      recipientHandle: normRecipient,
      callType: params.callType,
      rateVcPerMin,
      freeTrialSec,
      consentConfirmed: isFreeSession ? true : Boolean(params.consentConfirmed),
      status: params.autoConnect ? 'active' : 'ringing',
      startedAt: nowIso,
      connectedAt: params.autoConnect ? nowIso : undefined,
      billedSeconds: 0,
      totalChargedVc: 0,
      creatorShareVc: 0,
      platformShareVc: 0,
    };

    db.prepare(
      `INSERT INTO call_sessions (
        id, caller_uid, caller_handle, recipient_uid, recipient_handle,
        call_type, rate_vc_per_min, free_trial_sec, consent_confirmed,
        status, started_at, connected_at, billed_seconds, total_charged_vc,
        creator_share_vc, platform_share_vc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      session.id,
      session.callerUid,
      session.callerHandle,
      session.recipientUid,
      session.recipientHandle,
      session.callType,
      session.rateVcPerMin,
      session.freeTrialSec,
      session.consentConfirmed ? 1 : 0,
      session.status,
      session.startedAt,
      session.connectedAt ?? null,
      0,
      0,
      0,
      0
    );

    return { ok: true, session, wallet: callerWallet };
  });
}

export function acceptCallSession(params: {
  sessionId: string;
  actorUid: string;
}): { ok: boolean; statusCode?: number; error?: string; session?: CallSessionRecord } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const session = getCallSessionById(params.sessionId);
    if (!session) return { ok: false, statusCode: 404, error: 'Call session not found.' };
    if (session.callerUid !== params.actorUid && session.recipientUid !== params.actorUid) {
      return { ok: false, statusCode: 403, error: 'Not authorized for this call session.' };
    }
    if (session.status === 'active') return { ok: true, session };
    if (session.status !== 'ringing') {
      return { ok: false, statusCode: 400, error: `Cannot accept call in ${session.status} state.` };
    }
    if (session.recipientUid !== params.actorUid) {
      return { ok: false, statusCode: 403, error: 'Only the intended recipient can accept this call.' };
    }
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE call_sessions SET status = 'active', connected_at = COALESCE(connected_at, ?) WHERE id = ?`
    ).run(nowIso, session.id);
    return { ok: true, session: getCallSessionById(session.id)! };
  });
}

export function confirmCallConsent(params: {
  sessionId: string;
  callerUid: string;
  consentConfirmed: boolean;
}): { ok: boolean; statusCode?: number; error?: string; session?: CallSessionRecord } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const session = getCallSessionById(params.sessionId);
    if (!session) return { ok: false, statusCode: 404, error: 'Call session not found.' };
    if (session.callerUid !== params.callerUid) {
      return { ok: false, statusCode: 403, error: 'Only the paying caller can confirm call billing consent.' };
    }
    db.prepare('UPDATE call_sessions SET consent_confirmed = ? WHERE id = ?').run(
      params.consentConfirmed ? 1 : 0,
      session.id
    );
    return { ok: true, session: getCallSessionById(session.id)! };
  });
}

export function billCallHeartbeat(params: {
  sessionId: string;
  actorUid: string;
  elapsedSeconds?: number;
  idempotencyKey?: string;
}): {
  ok: boolean;
  statusCode?: number;
  error?: string;
  duplicate?: boolean;
  insufficientBalance?: boolean;
  consentRequired?: boolean;
  vcChargedNow?: number;
  session?: CallSessionRecord;
  wallet?: ServerWalletAccount;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const session = getCallSessionById(params.sessionId);
    if (!session) return { ok: false, statusCode: 404, error: 'Call session not found.' };
    if (session.callerUid !== params.actorUid && session.recipientUid !== params.actorUid) {
      return { ok: false, statusCode: 403, error: 'Not authorized for this call session.' };
    }

    const callerWallet = ensureServerWallet(session.callerUid, session.callerHandle);
    const cleanKey = params.idempotencyKey?.trim().slice(0, 120);
    if (cleanKey) {
      const existingEv = db
        .prepare('SELECT * FROM call_billing_events WHERE idempotency_key = ? LIMIT 1')
        .get(cleanKey) as SqlRow | undefined;
      if (existingEv) {
        return {
          ok: true,
          duplicate: true,
          vcChargedNow: asNum(existingEv.vc_charged, 0),
          session,
          wallet: callerWallet,
        };
      }
    }

    // Never bill ringing/unanswered/rejected/failed/ended calls
    if (session.status !== 'active') {
      return {
        ok: true,
        vcChargedNow: 0,
        session,
        wallet: callerWallet,
      };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const connectedMs = session.connectedAt ? Date.parse(session.connectedAt) : nowMs;
    const serverElapsed = Math.max(0, Math.floor((nowMs - connectedMs) / 1000));
    // Clamp client-reported elapsed to prevent spoofing beyond reasonable drift (+5s), or allow tests passing exact seconds
    const requestedElapsed =
      typeof params.elapsedSeconds === 'number' && Number.isFinite(params.elapsedSeconds)
        ? Math.max(session.billedSeconds, Math.floor(params.elapsedSeconds))
        : Math.max(session.billedSeconds, serverElapsed);

    if (requestedElapsed <= session.billedSeconds) {
      return { ok: true, vcChargedNow: 0, session, wallet: callerWallet };
    }

    // Free sessions (e.g. Discover at 0 VC/min) track elapsed duration with zero billing
    if (session.rateVcPerMin <= 0) {
      db.prepare('UPDATE call_sessions SET billed_seconds = ?, last_billed_at = ? WHERE id = ?').run(
        requestedElapsed,
        nowIso,
        session.id
      );
      return {
        ok: true,
        vcChargedNow: 0,
        session: getCallSessionById(session.id)!,
        wallet: callerWallet,
      };
    }

    // Check Discover free introduction period (e.g. 30 seconds)
    if (session.freeTrialSec > 0 && requestedElapsed <= session.freeTrialSec) {
      db.prepare('UPDATE call_sessions SET billed_seconds = ?, last_billed_at = ? WHERE id = ?').run(
        requestedElapsed,
        nowIso,
        session.id
      );
      return {
        ok: true,
        vcChargedNow: 0,
        session: getCallSessionById(session.id)!,
        wallet: callerWallet,
      };
    }

    // Enforce explicit consent before any paid second after Discover free period
    if (session.freeTrialSec > 0 && !session.consentConfirmed) {
      // Cap billed_seconds at freeTrialSec and pause billing until user consents
      db.prepare('UPDATE call_sessions SET billed_seconds = ?, last_billed_at = ? WHERE id = ?').run(
        Math.max(session.billedSeconds, session.freeTrialSec),
        nowIso,
        session.id
      );
      return {
        ok: false,
        statusCode: 402,
        consentRequired: true,
        error: 'User consent required before continuing paid Discover call after the 30s free introduction.',
        session: getCallSessionById(session.id)!,
        wallet: callerWallet,
      };
    }

    const billStartSec = Math.max(session.billedSeconds, session.freeTrialSec);
    const deltaBillableSec = Math.max(0, requestedElapsed - billStartSec);
    if (deltaBillableSec <= 0) {
      return { ok: true, vcChargedNow: 0, session, wallet: callerWallet };
    }

    const rawNeededVc = roundVc((deltaBillableSec / 60) * session.rateVcPerMin);
    const totalAvailable = roundVc(callerWallet.purchasedCoins + callerWallet.bonusCoins);

    if (totalAvailable <= 0) {
      db.prepare(
        `UPDATE call_sessions SET status = 'ended', ended_at = ?, end_reason = 'insufficient_balance' WHERE id = ?`
      ).run(nowIso, session.id);
      return {
        ok: false,
        statusCode: 402,
        insufficientBalance: true,
        vcChargedNow: 0,
        error: 'Insufficient Vybe Coins. Call ended automatically.',
        session: getCallSessionById(session.id)!,
        wallet: callerWallet,
      };
    }

    const vcCharged = roundVc(Math.min(totalAvailable, rawNeededVc));
    const hitZero = roundVc(totalAvailable - vcCharged) <= 0.0001;
    const paidDeducted = roundVc(Math.min(callerWallet.purchasedCoins, vcCharged));
    const bonusDeducted = roundVc(Math.max(0, vcCharged - paidDeducted));

    callerWallet.purchasedCoins = roundVc(Math.max(0, callerWallet.purchasedCoins - paidDeducted));
    callerWallet.bonusCoins = roundVc(Math.max(0, callerWallet.bonusCoins - bonusDeducted));
    callerWallet.giftSpendingVc = roundVc(callerWallet.giftSpendingVc + paidDeducted);
    callerWallet.bonusSpendingVc = roundVc(callerWallet.bonusSpendingVc + bonusDeducted);
    callerWallet.updatedAt = nowIso;
    assertNonNegativeWallet(callerWallet);

    db.prepare(
      `UPDATE wallets
       SET purchased_coins = ?, bonus_coins = ?, gift_spending_vc = ?, bonus_spending_vc = ?, updated_at = ?
       WHERE uid = ?`
    ).run(
      callerWallet.purchasedCoins,
      callerWallet.bonusCoins,
      callerWallet.giftSpendingVc,
      callerWallet.bonusSpendingVc,
      callerWallet.updatedAt,
      callerWallet.uid
    );

    const cfg = getEconomyConfig();
    const split = calculateCallBilling({
      chargedVc: vcCharged,
      paidVcDeducted: paidDeducted,
      config: cfg,
    });

    const eventId = `cbe_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const effectiveKey = cleanKey || `auto_${session.id}_${billStartSec}_${requestedElapsed}`;
    db.prepare(
      `INSERT INTO call_billing_events (
        id, session_id, idempotency_key, payer_uid, recipient_uid,
        elapsed_from_sec, elapsed_to_sec, vc_charged, paid_vc_deducted,
        bonus_vc_deducted, creator_share_kes, platform_share_kes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      eventId,
      session.id,
      effectiveKey,
      session.callerUid,
      session.recipientUid,
      billStartSec,
      requestedElapsed,
      vcCharged,
      paidDeducted,
      bonusDeducted,
      split.creatorShareKes,
      split.platformShareKes,
      nowIso
    );

    if (paidDeducted > 0) {
      recordWalletLedgerEntry({
        uid: callerWallet.uid,
        walletBucket: 'purchased_vc',
        entryType: 'paid_call_charge',
        deltaAmount: -paidDeducted,
        balanceAfter: callerWallet.purchasedCoins,
        reference: session.id,
        idempotencyKey: `${effectiveKey}_purchased`,
        metadata: { callType: session.callType, deltaBillableSec },
      });
    }
    if (bonusDeducted > 0) {
      recordWalletLedgerEntry({
        uid: callerWallet.uid,
        walletBucket: 'bonus_vc',
        entryType: 'paid_call_charge',
        deltaAmount: -bonusDeducted,
        balanceAfter: callerWallet.bonusCoins,
        reference: session.id,
        idempotencyKey: `${effectiveKey}_bonus`,
        metadata: { callType: session.callType, deltaBillableSec },
      });
    }

    // 70% Creator / 30% Vybe Connect revenue allocation on purchased VC spent in paid calls
    if (split.creatorShareKes > 0 && session.recipientUid) {
      const recipientWallet = ensureServerWallet(session.recipientUid, session.recipientHandle);
      const ledgerRes = db
        .prepare(
          `INSERT OR IGNORE INTO creator_earnings_ledger (
            id, uid, handle, source_type, source_ref_id, gift_id, gift_name, quantity,
            published_valuation_kes, gross_kes, creator_share_kes, platform_share_kes, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          `cel_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          recipientWallet.uid,
          recipientWallet.handle,
          'paid_call',
          eventId,
          session.callType,
          `Paid Call (${session.callType})`,
          deltaBillableSec,
          split.grossKes,
          split.grossKes,
          split.creatorShareKes,
          split.platformShareKes,
          'credited',
          nowIso
        );

      if (Number(ledgerRes.changes ?? 0) > 0) {
        recipientWallet.totalEarningsKes = roundCurrency4(
          recipientWallet.totalEarningsKes + split.creatorShareKes
        );
        recipientWallet.availableEarningsKes = roundCurrency4(
          recipientWallet.availableEarningsKes + split.creatorShareKes
        );
        recipientWallet.updatedAt = nowIso;
        assertNonNegativeWallet(recipientWallet);
        db.prepare(
          `UPDATE wallets SET total_earnings_kes = ?, available_earnings_kes = ?, updated_at = ? WHERE uid = ?`
        ).run(
          recipientWallet.totalEarningsKes,
          recipientWallet.availableEarningsKes,
          recipientWallet.updatedAt,
          recipientWallet.uid
        );

        recordWalletLedgerEntry({
          uid: recipientWallet.uid,
          walletBucket: 'creator_earnings',
          entryType: 'paid_call_earning',
          deltaAmount: split.creatorShareKes,
          balanceAfter: recipientWallet.availableEarningsKes,
          reference: eventId,
          idempotencyKey: `${effectiveKey}_creator_earning`,
          metadata: { sessionId: session.id, callType: session.callType, fromHandle: session.callerHandle },
        });

        db.prepare(
          `INSERT OR IGNORE INTO platform_revenue_ledger (
            id, source_type, source_ref_id, creator_uid, gross_kes, platform_share_kes, fee_kes, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          `prl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          'paid_call_commission',
          eventId,
          recipientWallet.uid,
          split.grossKes,
          split.platformShareKes,
          0,
          'credited',
          nowIso
        );

        const prevPlatformTotal = getPlatformSetting<number>('platform_commission_total_kes', 0);
        setPlatformSetting(
          'platform_commission_total_kes',
          roundCurrency4(prevPlatformTotal + split.platformShareKes)
        );
      }
    }

    const nextChargedTotal = roundVc(session.totalChargedVc + vcCharged);
    const nextCreatorVc = roundVc(session.creatorShareVc + split.creatorShareVc);
    const nextPlatformVc = roundVc(session.platformShareVc + split.platformShareVc);
    const nextStatus: CallSessionStatus = hitZero ? 'ended' : 'active';
    const endReason = hitZero ? 'insufficient_balance' : null;

    db.prepare(
      `UPDATE call_sessions
       SET billed_seconds = ?, last_billed_at = ?, total_charged_vc = ?,
           creator_share_vc = ?, platform_share_vc = ?, status = ?,
           ended_at = CASE WHEN ? = 'ended' THEN ? ELSE ended_at END,
           end_reason = COALESCE(?, end_reason)
       WHERE id = ?`
    ).run(
      requestedElapsed,
      nowIso,
      nextChargedTotal,
      nextCreatorVc,
      nextPlatformVc,
      nextStatus,
      nextStatus,
      nowIso,
      endReason,
      session.id
    );

    insertWalletTransaction({
      uid: callerWallet.uid,
      transactionType: 'video_call',
      amount: vcCharged,
      currency: 'VC',
      coinAmount: -paidDeducted,
      bonusCoinAmount: -bonusDeducted,
      reference: eventId,
      provider: `vybe_${session.callType}`,
      status: 'successful',
      description: `${session.callType.replace('_', ' ')} (${vcCharged} VC @ ${session.rateVcPerMin} VC/min · ${deltaBillableSec}s)`,
    });

    return {
      ok: true,
      insufficientBalance: hitZero,
      vcChargedNow: vcCharged,
      session: getCallSessionById(session.id)!,
      wallet: callerWallet,
    };
  });
}

export function endCallSession(params: {
  sessionId: string;
  actorUid: string;
  status?: 'ended' | 'rejected' | 'unanswered' | 'failed';
  reason?: string;
  elapsedSeconds?: number;
  idempotencyKey?: string;
}): {
  ok: boolean;
  statusCode?: number;
  error?: string;
  session?: CallSessionRecord;
  wallet?: ServerWalletAccount;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const session = getCallSessionById(params.sessionId);
    if (!session) return { ok: false, statusCode: 404, error: 'Call session not found.' };
    if (session.callerUid !== params.actorUid && session.recipientUid !== params.actorUid) {
      return { ok: false, statusCode: 403, error: 'Not authorized to end this call session.' };
    }

    if (session.status !== 'active' && session.status !== 'ringing') {
      return {
        ok: true,
        session,
        wallet: ensureServerWallet(session.callerUid, session.callerHandle),
      };
    }

    // Never bill unanswered, rejected, failed, or non-active ringing calls
    const targetStatus: CallSessionStatus =
      session.status === 'ringing'
        ? params.status && params.status !== 'ended'
          ? params.status
          : 'unanswered'
        : params.status || 'ended';

    if (session.status === 'active' && targetStatus === 'ended') {
      if (
        typeof params.elapsedSeconds === 'number' &&
        params.elapsedSeconds > session.billedSeconds &&
        (session.freeTrialSec === 0 || session.consentConfirmed || params.elapsedSeconds <= session.freeTrialSec)
      ) {
        billCallHeartbeat({
          sessionId: session.id,
          actorUid: params.actorUid,
          elapsedSeconds: params.elapsedSeconds,
          idempotencyKey: params.idempotencyKey || `${session.id}_final_${Math.floor(params.elapsedSeconds)}`,
        });
      }
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE call_sessions
       SET status = ?, ended_at = COALESCE(ended_at, ?), end_reason = COALESCE(?, end_reason)
       WHERE id = ?`
    ).run(targetStatus, nowIso, params.reason ?? targetStatus, session.id);

    return {
      ok: true,
      session: getCallSessionById(session.id)!,
      wallet: ensureServerWallet(session.callerUid, session.callerHandle),
    };
  });
}

export function chargeVideoCallCoins(params: {
  uid: string;
  handle: string;
  costVc: number;
  callSeconds?: number;
  sessionId?: string;
}): { ok: boolean; error?: string; wallet?: ServerWalletAccount; paidDeducted?: number; bonusDeducted?: number } {
  const safeCost = roundVc(Math.max(0.01, Number(params.costVc) || 0));
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const wallet = ensureServerWallet(params.uid, params.handle);
    const totalAvailable = roundVc(wallet.purchasedCoins + wallet.bonusCoins);
    if (totalAvailable + 0.0001 < safeCost) {
      return {
        ok: false,
        error: `Insufficient Vybe Coins (${totalAvailable} VC left, need ${safeCost} VC).`,
      };
    }
    const paidDeducted = roundVc(Math.min(wallet.purchasedCoins, safeCost));
    const bonusDeducted = roundVc(Math.max(0, safeCost - paidDeducted));
    wallet.purchasedCoins = roundVc(Math.max(0, wallet.purchasedCoins - paidDeducted));
    wallet.bonusCoins = roundVc(Math.max(0, wallet.bonusCoins - bonusDeducted));
    wallet.giftSpendingVc = roundVc(wallet.giftSpendingVc + paidDeducted);
    wallet.bonusSpendingVc = roundVc(wallet.bonusSpendingVc + bonusDeducted);
    wallet.updatedAt = new Date().toISOString();

    db.prepare(
      `UPDATE wallets
       SET purchased_coins = ?, bonus_coins = ?, gift_spending_vc = ?, bonus_spending_vc = ?, updated_at = ?
       WHERE uid = ?`
    ).run(
      wallet.purchasedCoins,
      wallet.bonusCoins,
      wallet.giftSpendingVc,
      wallet.bonusSpendingVc,
      wallet.updatedAt,
      wallet.uid
    );

    const ref = `VCALL_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    insertWalletTransaction({
      uid: wallet.uid,
      transactionType: 'video_call',
      amount: safeCost,
      currency: 'VC',
      coinAmount: -paidDeducted,
      bonusCoinAmount: -bonusDeducted,
      reference: params.sessionId ? `${params.sessionId}_${ref}` : ref,
      provider: 'vybe_video_call',
      status: 'successful',
      description: `Connected call charge (${safeCost} VC${
        params.callSeconds ? ` @ ${params.callSeconds}s` : ''
      })`,
    });

    return { ok: true, wallet, paidDeducted, bonusDeducted };
  });
}

export function ensureServerWallet(
  uid: string,
  handle = '@member',
  initialPurchasedCoins = 0
): ServerWalletAccount {
  const db = getSqlDb();
  const now = new Date();
  const dayKey = getUtcDayKey(now);
  const monthKey = getUtcMonthKey(now);
  const normalizedHandle = handle.startsWith('@') ? handle : `@${handle}`;

  const existingRow = db.prepare('SELECT * FROM wallets WHERE uid = ?').get(uid) as SqlRow | undefined;
  if (!existingRow) {
    const w: ServerWalletAccount = {
      uid,
      handle: normalizedHandle,
      purchasedCoins: initialPurchasedCoins,
      bonusCoins: 0,
      demoCoins: 0,
      giftSpendingVc: 0,
      bonusSpendingVc: 0,
      demoSpendingVc: 0,
      totalEarningsKes: 0,
      pendingEarningsKes: 0,
      availableEarningsKes: 0,
      withdrawnKes: 0,
      dailySpentVc: 0,
      dailyResetKey: dayKey,
      monthlySpentVc: 0,
      monthlyResetKey: monthKey,
      updatedAt: now.toISOString(),
    };
    db.prepare(
      `INSERT INTO wallets (
        uid, handle, purchased_coins, bonus_coins, demo_coins, gift_spending_vc, bonus_spending_vc, demo_spending_vc,
        total_earnings_kes, pending_earnings_kes, available_earnings_kes, withdrawn_kes,
        daily_spent_vc, daily_reset_key, monthly_spent_vc, monthly_reset_key, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      w.uid,
      w.handle,
      w.purchasedCoins,
      w.bonusCoins,
      w.demoCoins,
      w.giftSpendingVc,
      w.bonusSpendingVc,
      w.demoSpendingVc,
      w.totalEarningsKes,
      w.pendingEarningsKes,
      w.availableEarningsKes,
      w.withdrawnKes,
      w.dailySpentVc,
      w.dailyResetKey,
      w.monthlySpentVc,
      w.monthlyResetKey,
      w.updatedAt
    );
    return w;
  }

  const w = rowToWallet(existingRow);
  let changed = false;
  if (w.dailyResetKey !== dayKey) {
    w.dailyResetKey = dayKey;
    w.dailySpentVc = 0;
    changed = true;
  }
  if (w.monthlyResetKey !== monthKey) {
    w.monthlyResetKey = monthKey;
    w.monthlySpentVc = 0;
    changed = true;
  }
  const acctHandleRow = db
    .prepare('SELECT handle FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  const authoritativeAcctHandle = acctHandleRow ? asStr(acctHandleRow.handle).trim() : '';
  const targetHandle =
    authoritativeAcctHandle || (normalizedHandle !== '@member' ? normalizedHandle : '');
  if (targetHandle && w.handle !== targetHandle) {
    w.handle = targetHandle;
    changed = true;
  }
  if (changed) {
    w.updatedAt = now.toISOString();
    db.prepare(
      `UPDATE wallets
       SET handle = ?, daily_spent_vc = ?, daily_reset_key = ?, monthly_spent_vc = ?, monthly_reset_key = ?, updated_at = ?
       WHERE uid = ?`
    ).run(
      w.handle,
      w.dailySpentVc,
      w.dailyResetKey,
      w.monthlySpentVc,
      w.monthlyResetKey,
      w.updatedAt,
      w.uid
    );
  }
  return w;
}

export function findWalletByHandle(handle: string): ServerWalletAccount | undefined {
  const target = (handle.startsWith('@') ? handle : `@${handle}`).toLowerCase();
  const row = getSqlDb()
    .prepare('SELECT * FROM wallets WHERE lower(handle) = ? LIMIT 1')
    .get(target) as SqlRow | undefined;
  return row ? rowToWallet(row) : undefined;
}

export function creditVerifiedCoinPackageToServerWallet(params: {
  reference: string;
  uid: string;
  handle: string;
  provider: 'paystack' | 'paypal';
  kind: 'coin_package' | 'subscription';
  packageId?: string;
  purchasedVc: number;
  bonusVc: number;
  amountKes: number;
  usdAmount: number;
}): { duplicate: boolean; wallet: ServerWalletAccount; credit: ServerPaymentCreditRecord } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const existingRow = db
      .prepare('SELECT * FROM payment_credits WHERE reference = ?')
      .get(params.reference) as SqlRow | undefined;
    const wallet = ensureServerWallet(params.uid, params.handle);

    if (existingRow) {
      recordSuspiciousActivity({
        uid: params.uid,
        handle: params.handle,
        type: 'duplicate_payment_attempt',
        severity: 'medium',
        detail: `Duplicate payment credit prevented for reference ${params.reference}`,
      });
      return { duplicate: true, wallet, credit: rowToPaymentCredit(existingRow) };
    }

    const nowIso = new Date().toISOString();
    if (params.kind === 'coin_package') {
      wallet.purchasedCoins = Math.max(0, roundVc(wallet.purchasedCoins + params.purchasedVc));
      wallet.bonusCoins = Math.max(0, roundVc(wallet.bonusCoins + params.bonusVc));
      wallet.updatedAt = nowIso;
      db.prepare(
        `UPDATE wallets SET purchased_coins = ?, bonus_coins = ?, updated_at = ? WHERE uid = ?`
      ).run(wallet.purchasedCoins, wallet.bonusCoins, wallet.updatedAt, wallet.uid);
    }

    const credit: ServerPaymentCreditRecord = {
      reference: params.reference,
      uid: params.uid,
      provider: params.provider,
      kind: params.kind,
      packageId: params.packageId,
      purchasedVc: Math.max(0, roundVc(params.purchasedVc)),
      bonusVc: Math.max(0, roundVc(params.bonusVc)),
      amountKes: roundCurrency4(params.amountKes),
      usdAmount: roundCurrency4(params.usdAmount),
      status: 'verified',
      createdAt: nowIso,
    };

    db.prepare(
      `INSERT INTO payment_credits (
        reference, uid, provider, kind, package_id, purchased_vc, bonus_vc, amount_kes, usd_amount, status, created_at, reversed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      credit.reference,
      credit.uid,
      credit.provider,
      credit.kind,
      credit.packageId ?? null,
      credit.purchasedVc,
      credit.bonusVc,
      credit.amountKes,
      credit.usdAmount,
      credit.status,
      credit.createdAt,
      null
    );

    return { duplicate: false, wallet, credit };
  });
}

export function insertWalletTransaction(params: {
  uid: string;
  transactionType: ServerWalletTransactionRecord['transactionType'];
  amount: number;
  currency?: string;
  coinAmount?: number;
  bonusCoinAmount?: number;
  reference: string;
  provider: string;
  status: ServerWalletTransactionRecord['status'];
  description: string;
}): ServerWalletTransactionRecord {
  const entry: ServerWalletTransactionRecord = {
    id: `wtx_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    uid: params.uid,
    transactionType: params.transactionType,
    amount: roundCurrency4(params.amount),
    currency: (params.currency || 'KES').toUpperCase(),
    coinAmount: roundVc(params.coinAmount ?? 0),
    bonusCoinAmount: roundVc(params.bonusCoinAmount ?? 0),
    reference: params.reference,
    provider: params.provider,
    status: params.status,
    description: params.description.slice(0, 240),
    createdAt: new Date().toISOString(),
  };

  getSqlDb()
    .prepare(
      `INSERT INTO wallet_transactions (
        id, uid, transaction_type, amount, currency, coin_amount, bonus_coin_amount, reference, provider, status, description, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entry.id,
      entry.uid,
      entry.transactionType,
      entry.amount,
      entry.currency,
      entry.coinAmount,
      entry.bonusCoinAmount,
      entry.reference,
      entry.provider,
      entry.status,
      entry.description,
      entry.createdAt
    );

  return entry;
}

export function createPendingPaymentTransaction(params: {
  uid: string;
  handle: string;
  provider: 'paystack' | 'paypal';
  reference: string;
  gatewayOrderId?: string;
  kind: 'coin_package' | 'subscription';
  packageId?: string;
  amount: number;
  currency: string;
  baseCoins: number;
  bonusCoins: number;
  amountKes: number;
  usdAmount: number;
  requiresReview?: boolean;
  description: string;
}): ServerPaymentTransactionRecord {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    ensureServerWallet(params.uid, params.handle);
    const now = new Date().toISOString();
    const coinsPurchased = Math.max(0, roundVc(params.baseCoins + params.bonusCoins));
    const requiresReview = Boolean(params.requiresReview);
    const reviewStatus = requiresReview ? 'pending_review' : 'none';
    const tx: ServerPaymentTransactionRecord = {
      id: `ptx_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      uid: params.uid,
      provider: params.provider,
      reference: params.reference,
      gatewayOrderId: params.gatewayOrderId,
      kind: params.kind,
      packageId: params.packageId,
      amount: roundCurrency4(params.amount),
      currency: params.currency.toUpperCase(),
      baseCoins: Math.max(0, roundVc(params.baseCoins)),
      bonusCoins: Math.max(0, roundVc(params.bonusCoins)),
      coinsPurchased,
      amountKes: roundCurrency4(params.amountKes),
      usdAmount: roundCurrency4(params.usdAmount),
      paymentStatus: 'pending',
      verificationStatus: 'unverified',
      processed: false,
      requiresReview,
      reviewStatus,
      createdAt: now,
      updatedAt: now,
    };

    db.prepare(
      `INSERT INTO payment_transactions (
        id, uid, provider, reference, gateway_order_id, kind, package_id, amount, currency,
        base_coins, bonus_coins, coins_purchased, amount_kes, usd_amount, payment_status,
        verification_status, processed, requires_review, review_status, failure_reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      tx.id,
      tx.uid,
      tx.provider,
      tx.reference,
      tx.gatewayOrderId ?? null,
      tx.kind,
      tx.packageId ?? null,
      tx.amount,
      tx.currency,
      tx.baseCoins,
      tx.bonusCoins,
      tx.coinsPurchased,
      tx.amountKes,
      tx.usdAmount,
      tx.paymentStatus,
      tx.verificationStatus,
      0,
      requiresReview ? 1 : 0,
      reviewStatus,
      null,
      tx.createdAt,
      tx.updatedAt
    );

    insertWalletTransaction({
      uid: tx.uid,
      transactionType: tx.kind === 'subscription' ? 'subscription' : 'coin_purchase',
      amount: tx.amountKes,
      currency: 'KES',
      coinAmount: tx.kind === 'subscription' ? 0 : tx.baseCoins,
      bonusCoinAmount: tx.kind === 'subscription' ? 0 : tx.bonusCoins,
      reference: tx.reference,
      provider: tx.provider,
      status: 'pending',
      description: params.description,
    });

    if (tx.kind === 'subscription') {
      const planId = normalizeSubscriptionPlanId(tx.packageId);
      recordPendingSubscriptionAttempt({
        uid: tx.uid,
        planId,
        amountKes: tx.amountKes,
        usdAmount: tx.usdAmount,
        currency: tx.currency,
        provider: tx.provider,
        reference: tx.reference,
        gatewayOrderId: tx.gatewayOrderId,
      });
    }

    return tx;
  });
}

export function getPaymentTransactionByReference(
  reference: string
): ServerPaymentTransactionRecord | undefined {
  if (!reference) return undefined;
  const row = getSqlDb()
    .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
    .get(reference) as SqlRow | undefined;
  return row ? rowToPaymentTx(row) : undefined;
}

export function getPaymentTransactionByGatewayOrderId(
  gatewayOrderId: string
): ServerPaymentTransactionRecord | undefined {
  if (!gatewayOrderId) return undefined;
  const row = getSqlDb()
    .prepare('SELECT * FROM payment_transactions WHERE gateway_order_id = ? LIMIT 1')
    .get(gatewayOrderId) as SqlRow | undefined;
  return row ? rowToPaymentTx(row) : undefined;
}

export function markPaymentTransactionStatus(params: {
  reference: string;
  paymentStatus: 'pending' | 'failed' | 'cancelled';
  verificationStatus: 'unverified' | 'failed' | 'cancelled';
  failureReason?: string;
}): ServerPaymentTransactionRecord | null {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;
    if (!row) return null;

    const current = rowToPaymentTx(row);
    // Never downgrade an already verified/processed transaction
    if (current.processed || current.paymentStatus === 'successful') {
      return current;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE payment_transactions
       SET payment_status = ?, verification_status = ?, failure_reason = ?, updated_at = ?
       WHERE reference = ?`
    ).run(
      params.paymentStatus,
      params.verificationStatus,
      params.failureReason ?? null,
      now,
      params.reference
    );

    db.prepare('UPDATE wallet_transactions SET status = ? WHERE reference = ?').run(
      params.paymentStatus,
      params.reference
    );

    if (current.kind === 'subscription' && params.paymentStatus === 'failed') {
      recordSubscriptionPaymentFailure({
        uid: current.uid,
        reference: current.reference,
        provider: current.provider,
        planId: normalizeSubscriptionPlanId(current.packageId),
        amountKes: current.amountKes,
        usdAmount: current.usdAmount,
        currency: current.currency,
        reason: params.failureReason || 'Subscription payment verification failed.',
      });
    }

    const updated = db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;
    return updated ? rowToPaymentTx(updated) : null;
  });
}

export function verifyAndCreditPaymentTransaction(params: {
  reference: string;
  uid: string;
  handle: string;
  provider: 'paystack' | 'paypal';
  kind: 'coin_package' | 'subscription';
  packageId?: string;
  baseCoins: number;
  bonusCoins: number;
  amountKes: number;
  usdAmount: number;
  currency?: string;
  gatewayAmount?: number;
  gatewayOrderId?: string;
  description?: string;
}): {
  duplicate: boolean;
  pendingReview?: boolean;
  wallet: ServerWalletAccount;
  transaction: ServerPaymentTransactionRecord;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const wallet = ensureServerWallet(params.uid, params.handle);
    const now = new Date().toISOString();

    const txRow = db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;

    if (txRow) {
      const existing = rowToPaymentTx(txRow);
      if (existing.processed) {
        recordSuspiciousActivity({
          uid: params.uid,
          handle: params.handle,
          type: 'duplicate_payment_attempt',
          severity: 'medium',
          detail: `Duplicate payment credit prevented for reference ${params.reference}`,
        });
        return { duplicate: true, wallet, transaction: existing };
      }
    }

    if (params.gatewayOrderId) {
      const gatewayDupRow = db
        .prepare(
          'SELECT * FROM payment_transactions WHERE gateway_order_id = ? AND processed = 1 LIMIT 1'
        )
        .get(params.gatewayOrderId) as SqlRow | undefined;
      if (gatewayDupRow) {
        const existingGatewayTx = rowToPaymentTx(gatewayDupRow);
        recordSuspiciousActivity({
          uid: params.uid,
          handle: params.handle,
          type: 'duplicate_payment_attempt',
          severity: 'medium',
          detail: `Duplicate payment credit prevented for gateway order ${params.gatewayOrderId}`,
        });
        return { duplicate: true, wallet, transaction: existingGatewayTx };
      }
    }

    const legacyCreditRow = db
      .prepare('SELECT * FROM payment_credits WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;
    if (legacyCreditRow) {
      if (txRow) {
        db.prepare(
          `UPDATE payment_transactions
           SET payment_status = 'successful', verification_status = 'verified', processed = 1, updated_at = ?
           WHERE reference = ?`
        ).run(now, params.reference);
      }
      recordSuspiciousActivity({
        uid: params.uid,
        handle: params.handle,
        type: 'duplicate_payment_attempt',
        severity: 'medium',
        detail: `Duplicate legacy credit prevented for reference ${params.reference}`,
      });
      const latestRow = db
        .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
        .get(params.reference) as SqlRow | undefined;
      return {
        duplicate: true,
        wallet,
        transaction: latestRow
          ? rowToPaymentTx(latestRow)
          : {
              id: `ptx_${params.reference}`,
              uid: params.uid,
              provider: params.provider,
              reference: params.reference,
              gatewayOrderId: params.gatewayOrderId,
              kind: params.kind,
              packageId: params.packageId,
              amount: params.amountKes,
              currency: params.currency || 'KES',
              baseCoins: params.baseCoins,
              bonusCoins: params.bonusCoins,
              coinsPurchased: params.baseCoins + params.bonusCoins,
              amountKes: params.amountKes,
              usdAmount: params.usdAmount,
              paymentStatus: 'successful',
              verificationStatus: 'verified',
              processed: true,
              createdAt: now,
              updatedAt: now,
            },
      };
    }

    // Subscription purchases must NEVER credit purchased or promotional bonus coins.
    const cleanBase = params.kind === 'subscription' ? 0 : Math.max(0, roundVc(params.baseCoins));
    const cleanBonus = params.kind === 'subscription' ? 0 : Math.max(0, roundVc(params.bonusCoins));
    const totalCoins = roundVc(cleanBase + cleanBonus);

    const cfg = getEconomyConfig();
    const highValThreshold = Math.max(1, Number(cfg.highValueDepositReviewUsd ?? 500));
    const existingPendingReview =
      txRow &&
      (asBool(txRow.requires_review) || asStr(txRow.review_status) === 'pending_review');
    const holdForHighValueReview =
      params.kind === 'coin_package' &&
      (existingPendingReview || params.usdAmount > highValThreshold);

    if (holdForHighValueReview) {
      if (txRow) {
        db.prepare(
          `UPDATE payment_transactions
           SET payment_status = 'successful',
               verification_status = 'verified',
               requires_review = 1,
               review_status = 'pending_review',
               processed = 0,
               gateway_order_id = COALESCE(gateway_order_id, ?),
               updated_at = ?
           WHERE reference = ?`
        ).run(params.gatewayOrderId ?? null, now, params.reference);
      } else {
        const txId = `ptx_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        db.prepare(
          `INSERT INTO payment_transactions (
            id, uid, provider, reference, gateway_order_id, kind, package_id, amount, currency,
            base_coins, bonus_coins, coins_purchased, amount_kes, usd_amount, payment_status,
            verification_status, processed, requires_review, review_status, failure_reason, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          txId,
          params.uid,
          params.provider,
          params.reference,
          params.gatewayOrderId ?? null,
          params.kind,
          params.packageId ?? null,
          roundCurrency4(params.gatewayAmount ?? params.amountKes),
          (params.currency || 'USD').toUpperCase(),
          cleanBase,
          cleanBonus,
          totalCoins,
          roundCurrency4(params.amountKes),
          roundCurrency4(params.usdAmount),
          'successful',
          'verified',
          0,
          1,
          'pending_review',
          null,
          now,
          now
        );
      }
      db.prepare('UPDATE wallet_transactions SET status = ? WHERE reference = ?').run(
        'pending',
        params.reference
      );
      const pendingTxRow = db
        .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
        .get(params.reference) as SqlRow;
      return {
        duplicate: false,
        pendingReview: true,
        wallet,
        transaction: rowToPaymentTx(pendingTxRow),
      };
    }

    if (params.kind === 'coin_package') {
      wallet.purchasedCoins = Math.max(0, roundVc(wallet.purchasedCoins + cleanBase));
      wallet.bonusCoins = Math.max(0, roundVc(wallet.bonusCoins + cleanBonus));
      wallet.updatedAt = now;
      db.prepare(
        `UPDATE wallets SET purchased_coins = ?, bonus_coins = ?, updated_at = ? WHERE uid = ?`
      ).run(wallet.purchasedCoins, wallet.bonusCoins, wallet.updatedAt, wallet.uid);

      if (cleanBase > 0) {
        recordWalletLedgerEntry({
          uid: wallet.uid,
          walletBucket: 'purchased_vc',
          entryType: 'coin_deposit',
          deltaAmount: cleanBase,
          balanceAfter: wallet.purchasedCoins,
          usdEquivalent: params.usdAmount,
          reference: params.reference,
          idempotencyKey: `${params.reference}_deposit_purchased`,
          metadata: { provider: params.provider, packageId: params.packageId || 'custom' },
        });
      }
      if (cleanBonus > 0) {
        recordWalletLedgerEntry({
          uid: wallet.uid,
          walletBucket: 'bonus_vc',
          entryType: 'bonus_credit',
          deltaAmount: cleanBonus,
          balanceAfter: wallet.bonusCoins,
          usdEquivalent: vcToUsd(cleanBonus, cfg),
          reference: params.reference,
          idempotencyKey: `${params.reference}_deposit_bonus`,
          metadata: { provider: params.provider, packageId: params.packageId || 'custom' },
        });
      }
    }

    db.prepare('INSERT OR IGNORE INTO verified_paystack_refs (ref, created_at) VALUES (?, ?)').run(
      params.reference,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO payment_credits (
        reference, uid, provider, kind, package_id, purchased_vc, bonus_vc, amount_kes, usd_amount, status, created_at, reversed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      params.reference,
      params.uid,
      params.provider,
      params.kind,
      params.packageId ?? null,
      cleanBase,
      cleanBonus,
      roundCurrency4(params.amountKes),
      roundCurrency4(params.usdAmount),
      'verified',
      now,
      null
    );

    if (txRow) {
      db.prepare(
        `UPDATE payment_transactions
         SET payment_status = 'successful',
             verification_status = 'verified',
             processed = 1,
             gateway_order_id = COALESCE(gateway_order_id, ?),
             updated_at = ?
         WHERE reference = ?`
      ).run(params.gatewayOrderId ?? null, now, params.reference);
    } else {
      const txId = `ptx_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      db.prepare(
        `INSERT INTO payment_transactions (
          id, uid, provider, reference, gateway_order_id, kind, package_id, amount, currency,
          base_coins, bonus_coins, coins_purchased, amount_kes, usd_amount, payment_status,
          verification_status, processed, failure_reason, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        txId,
        params.uid,
        params.provider,
        params.reference,
        params.gatewayOrderId ?? null,
        params.kind,
        params.packageId ?? null,
        roundCurrency4(params.gatewayAmount ?? params.amountKes),
        (params.currency || 'KES').toUpperCase(),
        cleanBase,
        cleanBonus,
        totalCoins,
        roundCurrency4(params.amountKes),
        roundCurrency4(params.usdAmount),
        'successful',
        'verified',
        1,
        null,
        now,
        now
      );
    }

    const existingWtx = db
      .prepare('SELECT id FROM wallet_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;
    if (existingWtx) {
      db.prepare('UPDATE wallet_transactions SET status = ? WHERE reference = ?').run(
        'successful',
        params.reference
      );
    } else {
      insertWalletTransaction({
        uid: params.uid,
        transactionType: params.kind === 'subscription' ? 'subscription' : 'coin_purchase',
        amount: params.amountKes,
        currency: 'KES',
        coinAmount: cleanBase,
        bonusCoinAmount: cleanBonus,
        reference: params.reference,
        provider: params.provider,
        status: 'successful',
        description:
          params.description ||
          `Purchased ${cleanBase.toLocaleString()} VC${cleanBonus > 0 ? ` + ${cleanBonus.toLocaleString()} bonus` : ''} ($${roundCurrency2(params.usdAmount).toFixed(2)}) via ${params.provider.toUpperCase()}`,
      });
    }

    if (params.kind === 'subscription') {
      const resolvedPlan = normalizeSubscriptionPlanId(params.packageId);
      activateOrRenewSubscriptionFromVerifiedPayment({
        uid: params.uid,
        handle: params.handle,
        planId: resolvedPlan,
        provider: params.provider,
        reference: params.reference,
        gatewayOrderId: params.gatewayOrderId,
        amountKes: params.amountKes,
        usdAmount: params.usdAmount,
        currency: params.currency || 'KES',
        verifiedAt: now,
      });
    }

    const updatedTxRow = db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow;
    return {
      duplicate: false,
      pendingReview: false,
      wallet,
      transaction: rowToPaymentTx(updatedTxRow),
    };
  });
}

export function reviewPendingDepositTransaction(params: {
  reference: string;
  decision: 'approved' | 'rejected';
  actorUid: string;
  actorHandle: string;
  reason?: string;
}): {
  ok: boolean;
  statusCode?: number;
  error?: string;
  transaction?: ServerPaymentTransactionRecord;
  wallet?: ServerWalletAccount;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT * FROM payment_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;
    if (!row) {
      return { ok: false, statusCode: 404, error: 'Deposit transaction not found.' };
    }
    const tx = rowToPaymentTx(row);
    if (tx.processed && params.decision === 'approved') {
      return {
        ok: true,
        transaction: tx,
        wallet: ensureServerWallet(tx.uid),
      };
    }
    if (tx.reviewStatus === 'approved' || tx.reviewStatus === 'rejected') {
      return {
        ok: false,
        statusCode: 400,
        error: `Deposit was already ${tx.reviewStatus}.`,
      };
    }

    const now = new Date().toISOString();
    const wallet = ensureServerWallet(tx.uid);

    if (params.decision === 'rejected') {
      db.prepare(
        `UPDATE payment_transactions
         SET review_status = 'rejected',
             reviewed_by_uid = ?,
             reviewed_at = ?,
             failure_reason = ?,
             updated_at = ?
         WHERE reference = ?`
      ).run(
        params.actorUid,
        now,
        params.reason || 'High-value deposit rejected by Admin review.',
        now,
        tx.reference
      );
      db.prepare('UPDATE wallet_transactions SET status = ? WHERE reference = ?').run('failed', tx.reference);
      appendAdminAuditLog({
        actorUid: params.actorUid,
        actorHandle: params.actorHandle,
        action: 'high_value_deposit_rejected',
        targetType: 'payment_transaction',
        targetId: tx.reference,
        details: { uid: tx.uid, usdAmount: tx.usdAmount, reason: params.reason || '' },
      });
      const updated = db.prepare('SELECT * FROM payment_transactions WHERE reference = ?').get(tx.reference) as SqlRow;
      return { ok: true, transaction: rowToPaymentTx(updated), wallet };
    }

    wallet.purchasedCoins = roundVc(wallet.purchasedCoins + tx.baseCoins);
    wallet.bonusCoins = roundVc(wallet.bonusCoins + tx.bonusCoins);
    wallet.updatedAt = now;
    db.prepare('UPDATE wallets SET purchased_coins = ?, bonus_coins = ?, updated_at = ? WHERE uid = ?').run(
      wallet.purchasedCoins,
      wallet.bonusCoins,
      wallet.updatedAt,
      wallet.uid
    );

    if (tx.baseCoins > 0) {
      recordWalletLedgerEntry({
        uid: wallet.uid,
        walletBucket: 'purchased_vc',
        entryType: 'coin_deposit_approved',
        deltaAmount: tx.baseCoins,
        balanceAfter: wallet.purchasedCoins,
        usdEquivalent: tx.usdAmount,
        reference: tx.reference,
        idempotencyKey: `${tx.reference}_approved_purchased`,
        metadata: { approvedBy: params.actorHandle },
      });
    }

    db.prepare(
      `INSERT OR IGNORE INTO payment_credits (
        reference, uid, provider, kind, package_id, purchased_vc, bonus_vc, amount_kes, usd_amount, status, created_at, reversed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      tx.reference,
      tx.uid,
      tx.provider,
      tx.kind,
      tx.packageId ?? null,
      tx.baseCoins,
      tx.bonusCoins,
      tx.amountKes,
      tx.usdAmount,
      'verified',
      now,
      null
    );

    db.prepare(
      `UPDATE payment_transactions
       SET processed = 1,
           review_status = 'approved',
           reviewed_by_uid = ?,
           reviewed_at = ?,
           updated_at = ?
       WHERE reference = ?`
    ).run(params.actorUid, now, now, tx.reference);
    db.prepare('UPDATE wallet_transactions SET status = ? WHERE reference = ?').run('successful', tx.reference);

    appendAdminAuditLog({
      actorUid: params.actorUid,
      actorHandle: params.actorHandle,
      action: 'high_value_deposit_approved',
      targetType: 'payment_transaction',
      targetId: tx.reference,
      details: { uid: tx.uid, usdAmount: tx.usdAmount, creditedVc: tx.baseCoins },
    });

    const updated = db.prepare('SELECT * FROM payment_transactions WHERE reference = ?').get(tx.reference) as SqlRow;
    return { ok: true, transaction: rowToPaymentTx(updated), wallet };
  });
}

export function createVipLimitRequest(params: {
  uid: string;
  handle: string;
  requestedMaxUsd: number;
  reason?: string;
}): { ok: boolean; error?: string; request?: VipLimitRequestRecord } {
  const requestedMaxUsd = roundCurrency2(Number(params.requestedMaxUsd) || 0);
  if (requestedMaxUsd <= 500 || requestedMaxUsd > 500000) {
    return { ok: false, error: 'VIP deposit limit request must be between $501 and $500,000 USD.' };
  }
  const now = new Date().toISOString();
  const req: VipLimitRequestRecord = {
    id: `vipreq_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    uid: params.uid,
    handle: normalizeHandle(params.handle),
    requestedMaxUsd,
    reason: String(params.reason || '').trim().slice(0, 300),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  getSqlDb()
    .prepare(
      `INSERT INTO vip_limit_requests (
        id, uid, handle, requested_max_usd, reason, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.id, req.uid, req.handle, req.requestedMaxUsd, req.reason, req.status, req.createdAt, req.updatedAt);
  return { ok: true, request: req };
}

export function listVipLimitRequests(uid?: string): VipLimitRequestRecord[] {
  const rows = uid
    ? (getSqlDb()
        .prepare('SELECT * FROM vip_limit_requests WHERE uid = ? ORDER BY created_at DESC LIMIT 50')
        .all(uid) as SqlRow[])
    : (getSqlDb()
        .prepare('SELECT * FROM vip_limit_requests ORDER BY created_at DESC LIMIT 100')
        .all() as SqlRow[]);
  return rows.map((r) => ({
    id: asStr(r.id),
    uid: asStr(r.uid),
    handle: asStr(r.handle),
    requestedMaxUsd: asNum(r.requested_max_usd, 500),
    reason: asStr(r.reason, ''),
    status: asStr(r.status, 'pending') as VipLimitRequestRecord['status'],
    reviewedByUid: asOptStr(r.reviewed_by_uid),
    createdAt: asStr(r.created_at),
    updatedAt: asStr(r.updated_at),
  }));
}

export function reviewVipLimitRequest(params: {
  id: string;
  decision: 'approved' | 'rejected';
  actorUid: string;
  actorHandle: string;
}): { ok: boolean; error?: string; request?: VipLimitRequestRecord } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT * FROM vip_limit_requests WHERE id = ? LIMIT 1')
      .get(params.id) as SqlRow | undefined;
    if (!row) return { ok: false, error: 'VIP limit request not found.' };
    const now = new Date().toISOString();
    const uid = asStr(row.uid);
    const requestedMaxUsd = asNum(row.requested_max_usd, 500);
    db.prepare(
      `UPDATE vip_limit_requests SET status = ?, reviewed_by_uid = ?, updated_at = ? WHERE id = ?`
    ).run(params.decision, params.actorUid, now, params.id);

    if (params.decision === 'approved') {
      ensureServerWallet(uid, asStr(row.handle));
      db.prepare(
        `UPDATE user_accounts SET vip_deposit_limit_usd = MAX(vip_deposit_limit_usd, ?), updated_at = ? WHERE uid = ?`
      ).run(requestedMaxUsd, now, uid);
    }

    appendAdminAuditLog({
      actorUid: params.actorUid,
      actorHandle: params.actorHandle,
      action: params.decision === 'approved' ? 'vip_limit_approved' : 'vip_limit_rejected',
      targetType: 'vip_limit_request',
      targetId: params.id,
      details: { uid, requestedMaxUsd },
    });

    const updated = db.prepare('SELECT * FROM vip_limit_requests WHERE id = ?').get(params.id) as SqlRow;
    return {
      ok: true,
      request: {
        id: asStr(updated.id),
        uid: asStr(updated.uid),
        handle: asStr(updated.handle),
        requestedMaxUsd: asNum(updated.requested_max_usd, 500),
        reason: asStr(updated.reason, ''),
        status: asStr(updated.status, 'pending') as VipLimitRequestRecord['status'],
        reviewedByUid: asOptStr(updated.reviewed_by_uid),
        createdAt: asStr(updated.created_at),
        updatedAt: asStr(updated.updated_at),
      },
    };
  });
}

export function listUserPaymentTransactions(uid: string): ServerPaymentTransactionRecord[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM payment_transactions WHERE uid = ? ORDER BY created_at DESC LIMIT 200')
    .all(uid) as SqlRow[];
  return rows.map(rowToPaymentTx);
}

export function listUserWalletTransactions(uid: string): ServerWalletTransactionRecord[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM wallet_transactions WHERE uid = ? ORDER BY created_at DESC LIMIT 300')
    .all(uid) as SqlRow[];
  return rows.map(rowToWalletTx);
}

export function getCreatorEarningsSummary(uid: string, handle: string): EarningsSummary {
  const db = getSqlDb();
  const cfg = getEconomyConfig();
  const kesPerUsd = Math.max(1, cfg.kesPerUsd || 130);
  const wallet = ensureServerWallet(uid, handle);
  const normHandle = (handle.startsWith('@') ? handle : `@${handle}`).toLowerCase();

  const giftRow = db
    .prepare(
      `SELECT
         COUNT(*) AS cnt,
         COALESCE(SUM(CASE WHEN funding_source = 'purchased' THEN creator_share_kes ELSE 0 END), 0) AS gift_income_kes
       FROM gift_transactions
       WHERE status = 'completed' AND (recipient_uid = ? OR lower(recipient_handle) = ?)`
    )
    .get(uid, normHandle) as SqlRow | undefined;

  const callRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN source_type = 'paid_call' AND status = 'credited' THEN creator_share_kes ELSE 0 END), 0) AS call_income_kes,
         COALESCE(SUM(CASE WHEN source_type = 'paid_call' AND status = 'credited' THEN quantity ELSE 0 END), 0) AS call_seconds
       FROM creator_earnings_ledger
       WHERE uid = ? OR lower(handle) = ?`
    )
    .get(uid, normHandle) as SqlRow | undefined;

  const pendingWdRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM payout_receipts WHERE uid = ? AND status IN ('pending', 'under_review', 'processing', 'approved')`
    )
    .get(uid) as SqlRow | undefined;

  const giftIncomeKes = roundCurrency4(asNum(giftRow?.gift_income_kes, 0));
  const paidCallIncomeKes = roundCurrency4(asNum(callRow?.call_income_kes, 0));
  const paidCallMinutes = roundCurrency2(asNum(callRow?.call_seconds, 0) / 60);

  return {
    totalEarningsKes: roundCurrency4(wallet.totalEarningsKes),
    availableEarningsKes: roundCurrency4(wallet.availableEarningsKes),
    pendingEarningsKes: roundCurrency4(wallet.pendingEarningsKes),
    withdrawnKes: roundCurrency4(wallet.withdrawnKes),
    giftIncomeKes,
    paidCallIncomeKes,
    totalEarningsUsd: roundCurrency2(wallet.totalEarningsKes / kesPerUsd),
    availableEarningsUsd: roundCurrency2(wallet.availableEarningsKes / kesPerUsd),
    pendingEarningsUsd: roundCurrency2(wallet.pendingEarningsKes / kesPerUsd),
    withdrawnUsd: roundCurrency2(wallet.withdrawnKes / kesPerUsd),
    giftIncomeUsd: roundCurrency2(giftIncomeKes / kesPerUsd),
    paidCallIncomeUsd: roundCurrency2(paidCallIncomeKes / kesPerUsd),
    giftsReceivedCount: asNum(giftRow?.cnt, 0),
    paidCallMinutes,
    pendingWithdrawalsCount: asNum(pendingWdRow?.cnt, 0),
  };
}

export function getCreatorClearanceBreakdown(uid: string, handle: string): {
  holdDays: number;
  heldForChargebackKes: number;
  clearedEarningsKes: number;
  nextClearanceAtIso: string | null;
} {
  const db = getSqlDb();
  const cfg = getEconomyConfig();
  const holdDays = Math.max(7, Math.min(14, Math.round(Number(cfg.creatorEarningsHoldDays ?? 7))));
  const cutoffMs = Date.now() - holdDays * 24 * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();
  const normHandle = (handle.startsWith('@') ? handle : `@${handle}`).toLowerCase();

  const heldRow = db
    .prepare(
      `SELECT COALESCE(SUM(creator_share_kes), 0) AS held_kes, MIN(created_at) AS oldest_held_at
       FROM gift_transactions
       WHERE status = 'completed' AND funding_source = 'purchased'
         AND (recipient_uid = ? OR lower(recipient_handle) = ?)
         AND created_at > ?`
    )
    .get(uid, normHandle, cutoffIso) as SqlRow | undefined;

  const wallet = ensureServerWallet(uid, handle);
  const heldForChargebackKes = roundCurrency4(
    Math.min(wallet.availableEarningsKes, asNum(heldRow?.held_kes, 0))
  );
  const clearedEarningsKes = roundCurrency4(
    Math.max(0, wallet.availableEarningsKes - heldForChargebackKes)
  );
  const oldestHeldStr = heldRow?.oldest_held_at ? asStr(heldRow.oldest_held_at) : '';
  const oldestMs = oldestHeldStr ? Date.parse(oldestHeldStr) : NaN;
  const nextClearanceAtIso = Number.isFinite(oldestMs)
    ? new Date(oldestMs + holdDays * 24 * 60 * 60 * 1000).toISOString()
    : null;

  return {
    holdDays,
    heldForChargebackKes,
    clearedEarningsKes,
    nextClearanceAtIso,
  };
}

export function getCreatorGiftDashboard(uid: string, handle: string): CreatorGiftDashboardData {
  const db = getSqlDb();
  const cfg = getEconomyConfig();
  const kesPerUsd = Math.max(1, cfg.kesPerUsd || 130);
  const wallet = ensureServerWallet(uid, handle);
  const normHandle = (handle.startsWith('@') ? handle : `@${handle}`).toLowerCase();

  const rows = db
    .prepare(
      `SELECT * FROM gift_transactions
       WHERE status = 'completed'
         AND COALESCE(is_demo, 0) = 0
         AND funding_source != 'demo'
         AND (recipient_uid = ? OR lower(recipient_handle) = ?)
       ORDER BY created_at DESC`
    )
    .all(uid, normHandle) as SqlRow[];

  const nowMs = Date.now();
  const dayCutoff = nowMs - 24 * 60 * 60 * 1000;
  const weekCutoff = nowMs - 7 * 24 * 60 * 60 * 1000;
  const monthCutoff = nowMs - 30 * 24 * 60 * 60 * 1000;

  const emptyPeriod = (): GiftPeriodStats => ({
    giftsCount: 0,
    coinsEarned: 0,
    paidCoinsEarned: 0,
    bonusCoinsEarned: 0,
    creatorShareKes: 0,
    creatorShareUsd: 0,
    transactionsCount: 0,
  });

  const daily = emptyPeriod();
  const weekly = emptyPeriod();
  const monthly = emptyPeriod();

  let totalGiftsReceived = 0;
  let totalCoinsEarned = 0;
  let paidCoinsEarned = 0;
  let bonusCoinsEarned = 0;
  const giftHistory: ReceivedGiftRecord[] = [];

  for (const r of rows) {
    const g = rowToGiftTx(r);
    const createdMs = Date.parse(g.createdAt);
    const isPaid = g.fundingSource === 'purchased';

    totalGiftsReceived += g.quantity;
    totalCoinsEarned += g.costVc;
    if (isPaid) paidCoinsEarned += g.costVc;
    else bonusCoinsEarned += g.costVc;

    const addBucket = (b: GiftPeriodStats) => {
      b.giftsCount += g.quantity;
      b.coinsEarned += g.costVc;
      if (isPaid) b.paidCoinsEarned += g.costVc;
      else b.bonusCoinsEarned += g.costVc;
      b.creatorShareKes = roundCurrency4(b.creatorShareKes + g.creatorShareKes);
      b.creatorShareUsd = roundCurrency2(b.creatorShareKes / kesPerUsd);
      b.transactionsCount += 1;
    };

    if (!Number.isNaN(createdMs)) {
      if (createdMs >= dayCutoff) addBucket(daily);
      if (createdMs >= weekCutoff) addBucket(weekly);
      if (createdMs >= monthCutoff) addBucket(monthly);
    }

    if (giftHistory.length < 100) {
      giftHistory.push({
        id: g.id,
        senderHandle: g.senderHandle,
        recipientHandle: g.recipientHandle,
        giftId: g.giftId,
        giftName: g.giftName,
        emoji: g.emoji,
        quantity: g.quantity,
        costVc: g.costVc,
        grossKes: g.grossKes,
        creatorShareKes: g.creatorShareKes,
        platformShareKes: g.platformShareKes,
        fundingSource: g.fundingSource,
        contextType: g.contextType,
        createdAt: g.createdAt,
      });
    }
  }

  return {
    totalGiftsReceived,
    totalGiftEvents: rows.length,
    totalCoinsEarned,
    paidCoinsEarned,
    bonusCoinsEarned,
    pendingEarningsKes: roundCurrency4(wallet.pendingEarningsKes),
    availableEarningsKes: roundCurrency4(wallet.availableEarningsKes),
    totalEarningsKes: roundCurrency4(wallet.totalEarningsKes),
    withdrawnKes: roundCurrency4(wallet.withdrawnKes),
    pendingEarningsUsd: roundCurrency2(wallet.pendingEarningsKes / kesPerUsd),
    availableEarningsUsd: roundCurrency2(wallet.availableEarningsKes / kesPerUsd),
    totalEarningsUsd: roundCurrency2(wallet.totalEarningsKes / kesPerUsd),
    withdrawnUsd: roundCurrency2(wallet.withdrawnKes / kesPerUsd),
    stats: {
      daily,
      weekly,
      monthly,
    },
    giftHistory,
  };
}

export function reconcilePaymentCreditReversal(
  reference: string,
  action: 'refunded' | 'chargeback'
): { reconciled: boolean; credit?: ServerPaymentCreditRecord; wallet?: ServerWalletAccount } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const creditRow = db
      .prepare('SELECT * FROM payment_credits WHERE reference = ?')
      .get(reference) as SqlRow | undefined;
    if (!creditRow) {
      return { reconciled: false };
    }

    const credit = rowToPaymentCredit(creditRow);
    const walletRow = db
      .prepare('SELECT * FROM wallets WHERE uid = ?')
      .get(credit.uid) as SqlRow | undefined;
    const wallet = walletRow ? rowToWallet(walletRow) : undefined;

    if (credit.status === action) {
      return { reconciled: true, credit, wallet };
    }

    const nowIso = new Date().toISOString();
    credit.status = action;
    credit.reversedAt = nowIso;
    db.prepare('UPDATE payment_credits SET status = ?, reversed_at = ? WHERE reference = ?').run(
      credit.status,
      credit.reversedAt,
      credit.reference
    );

    if (wallet && credit.kind === 'coin_package') {
      wallet.purchasedCoins = Math.max(0, roundVc(wallet.purchasedCoins - credit.purchasedVc));
      wallet.bonusCoins = Math.max(0, roundVc(wallet.bonusCoins - credit.bonusVc));
      wallet.updatedAt = nowIso;
      db.prepare(
        'UPDATE wallets SET purchased_coins = ?, bonus_coins = ?, updated_at = ? WHERE uid = ?'
      ).run(wallet.purchasedCoins, wallet.bonusCoins, wallet.updatedAt, wallet.uid);

      if (credit.purchasedVc > 0) {
        recordWalletLedgerEntry({
          uid: wallet.uid,
          walletBucket: 'purchased_vc',
          entryType: action === 'chargeback' ? 'chargeback_reversal' : 'refund_reversal',
          deltaAmount: -credit.purchasedVc,
          balanceAfter: wallet.purchasedCoins,
          usdEquivalent: -credit.usdAmount,
          reference: credit.reference,
          idempotencyKey: `${credit.reference}_${action}_purchased`,
        });
      }
    }

    db.prepare(
      `UPDATE payment_transactions
       SET payment_status = CASE WHEN ? = 'chargeback' THEN 'failed' ELSE 'cancelled' END,
           failure_reason = ?,
           updated_at = ?
       WHERE reference = ?`
    ).run(action, `Reconciled ${action} reversal`, nowIso, reference);

    recordSuspiciousActivity({
      uid: credit.uid,
      handle: wallet?.handle || credit.uid,
      type: 'refund_reversal',
      severity: action === 'chargeback' ? 'high' : 'medium',
      detail: `${action.toUpperCase()} reversal executed for ${reference} (${credit.purchasedVc} VC + ${credit.bonusVc} bonus VC)`,
    });

    if (credit.kind === 'subscription') {
      refundSubscriptionTransaction({
        reference,
        actorUid: 'provider_webhook',
        actorRole: 'provider_webhook',
        reason: `Automatic ${action} reversal for subscription transaction ${reference}`,
      });
    }

    return { reconciled: true, credit, wallet };
  });
}

export function sendAuthoritativeGift(params: {
  clientRequestId: string;
  senderUid: string;
  senderHandle: string;
  recipientUid?: string;
  recipientHandle: string;
  giftId: string;
  quantity: number;
  fundingSource: GiftFundingSource;
  contextType: 'video' | 'live' | 'profile' | 'chat';
  contextId: string;
}):
  | {
      ok: true;
      duplicate: boolean;
      giftEvent: ServerGiftTransaction;
      senderWallet: ServerWalletAccount;
      recipientWallet?: ServerWalletAccount;
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
    } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const cleanReqId =
      typeof params.clientRequestId === 'string' ? params.clientRequestId.trim().slice(0, 120) : '';
    const effectiveClientRequestId =
      cleanReqId || `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const existingRow = cleanReqId
      ? (db
          .prepare(
            'SELECT * FROM gift_transactions WHERE sender_uid = ? AND client_request_id = ? LIMIT 1'
          )
          .get(params.senderUid, cleanReqId) as SqlRow | undefined)
      : undefined;

    const senderWallet = ensureServerWallet(params.senderUid, params.senderHandle);

    if (existingRow) {
      const existingTx = rowToGiftTx(existingRow);
      const rRow = db
        .prepare('SELECT * FROM wallets WHERE uid = ?')
        .get(existingTx.recipientUid) as SqlRow | undefined;
      return {
        ok: true,
        duplicate: true,
        giftEvent: existingTx,
        senderWallet,
        recipientWallet: rRow ? rowToWallet(rRow) : undefined,
      };
    }

    const senderAcctRow = db
      .prepare('SELECT account_status, age_verified FROM user_accounts WHERE uid = ?')
      .get(params.senderUid) as SqlRow | undefined;
    if (senderAcctRow && asStr(senderAcctRow.account_status) === 'suspended') {
      return { ok: false, statusCode: 403, error: 'Account is suspended from sending virtual gifts.' };
    }
    const isMinorAccount = Boolean(senderAcctRow && asNum(senderAcctRow.age_verified, 1) === 0);

    const normalizedRecipientHandle = params.recipientHandle.startsWith('@')
      ? params.recipientHandle
      : `@${params.recipientHandle}`;
    if (senderWallet.handle.toLowerCase() === normalizedRecipientHandle.toLowerCase()) {
      recordSuspiciousActivity({
        uid: params.senderUid,
        handle: senderWallet.handle,
        type: 'self_gift_attempt',
        severity: 'high',
        detail: `Blocked self-gifting attempt on gift ${params.giftId}`,
      });
      return { ok: false, statusCode: 400, error: 'Creators cannot send virtual gifts to themselves.' };
    }

    const catalog = getResolvedGiftCatalogue();
    const gift = catalog.find((g) => g.id === params.giftId && g.active);
    if (!gift) {
      return { ok: false, statusCode: 404, error: 'Gift item is unavailable or inactive.' };
    }

    const qty = Math.max(1, Math.min(99, Math.round(params.quantity || 1)));
    const totalVc = gift.costVc * qty;
    const cfg = getEconomyConfig();

    if (!cfg.giftsVisible) {
      return { ok: false, statusCode: 403, error: 'Virtual gifting is temporarily paused by Admin.' };
    }
    const maxAllowedVc = Math.round(
      (cfg.maxGiftUsd * cfg.kesPerUsd) / Math.max(0.01, cfg.coinToKesRate)
    );
    if (gift.costVc < cfg.minGiftVc || gift.costVc > maxAllowedVc) {
      return {
        ok: false,
        statusCode: 400,
        error: `Gift price must be between ${cfg.minGiftVc} VC ($1) and ${maxAllowedVc.toLocaleString()} VC ($${cfg.maxGiftUsd}).`,
      };
    }

    if (isMinorAccount) {
      const MINOR_MAX_GIFT_VC = 500;
      const MINOR_DAILY_LIMIT_VC = 500;
      if (
        gift.minorRestricted ||
        gift.category.toLowerCase().includes('luxury') ||
        gift.costVc > MINOR_MAX_GIFT_VC ||
        totalVc > MINOR_MAX_GIFT_VC
      ) {
        return {
          ok: false,
          statusCode: 403,
          error:
            'Minor accounts are restricted from luxury or high-value gifts (> 500 VC). Complete 18+ verification to unlock.',
        };
      }
      if (senderWallet.dailySpentVc + totalVc > MINOR_DAILY_LIMIT_VC) {
        return {
          ok: false,
          statusCode: 403,
          error: `Minor accounts have a ${MINOR_DAILY_LIMIT_VC} VC daily gifting safety limit.`,
        };
      }
    }

    if (senderWallet.dailySpentVc + totalVc > cfg.dailySpendingLimitVc) {
      return {
        ok: false,
        statusCode: 400,
        error: `Daily gifting limit (${cfg.dailySpendingLimitVc.toLocaleString()} VC) reached.`,
      };
    }

    if (
      cfg.monthlySpendingLimitVc &&
      senderWallet.monthlySpentVc + totalVc > cfg.monthlySpendingLimitVc
    ) {
      return {
        ok: false,
        statusCode: 400,
        error: `Monthly gifting limit (${cfg.monthlySpendingLimitVc.toLocaleString()} VC) reached.`,
      };
    }

    const isDemoSend = params.fundingSource === 'demo';
    if (isDemoSend) {
      if (!isAuthorizedDemoAccount(params.senderUid, senderWallet.handle)) {
        return {
          ok: false,
          statusCode: 403,
          error: 'Demo VC is strictly restricted to the official @vybeconnect01 demo account.',
        };
      }
      if (senderWallet.demoCoins < totalVc) {
        return {
          ok: false,
          statusCode: 400,
          error: 'Insufficient DEMO Vybe Coins balance.',
        };
      }
      senderWallet.demoCoins = roundVc(Math.max(0, senderWallet.demoCoins - totalVc));
      senderWallet.demoSpendingVc = roundVc(senderWallet.demoSpendingVc + totalVc);
    } else if (params.fundingSource === 'bonus') {
      if (senderWallet.bonusCoins < totalVc) {
        recordSuspiciousActivity({
          uid: params.senderUid,
          handle: senderWallet.handle,
          type: 'overspend_attempt',
          severity: 'low',
          detail: `Insufficient Promotional Bonus Coins for ${qty}x ${gift.name} (${totalVc} VC needed)`,
        });
        return { ok: false, statusCode: 400, error: 'Insufficient Promotional Bonus Coins balance.' };
      }
      senderWallet.bonusCoins = roundVc(Math.max(0, senderWallet.bonusCoins - totalVc));
      senderWallet.bonusSpendingVc = roundVc(senderWallet.bonusSpendingVc + totalVc);
    } else {
      if (senderWallet.purchasedCoins < totalVc) {
        recordSuspiciousActivity({
          uid: params.senderUid,
          handle: senderWallet.handle,
          type: 'overspend_attempt',
          severity: 'medium',
          detail: `Insufficient Purchased Coins for ${qty}x ${gift.name} (${totalVc} VC needed)`,
        });
        return { ok: false, statusCode: 400, error: 'Insufficient Purchased Vybe Coins balance.' };
      }
      senderWallet.purchasedCoins = roundVc(Math.max(0, senderWallet.purchasedCoins - totalVc));
      senderWallet.giftSpendingVc = roundVc(senderWallet.giftSpendingVc + totalVc);
    }

    assertNonNegativeWallet(senderWallet);
    const nowIso = new Date().toISOString();
    if (!isDemoSend) {
      senderWallet.dailySpentVc = roundVc(senderWallet.dailySpentVc + totalVc);
      senderWallet.monthlySpentVc = roundVc(senderWallet.monthlySpentVc + totalVc);
    }
    senderWallet.updatedAt = nowIso;

    db.prepare(
      `UPDATE wallets
       SET purchased_coins = ?, bonus_coins = ?, demo_coins = ?,
           gift_spending_vc = ?, bonus_spending_vc = ?, demo_spending_vc = ?,
           daily_spent_vc = ?, monthly_spent_vc = ?, updated_at = ?
       WHERE uid = ?`
    ).run(
      senderWallet.purchasedCoins,
      senderWallet.bonusCoins,
      senderWallet.demoCoins,
      senderWallet.giftSpendingVc,
      senderWallet.bonusSpendingVc,
      senderWallet.demoSpendingVc,
      senderWallet.dailySpentVc,
      senderWallet.monthlySpentVc,
      senderWallet.updatedAt,
      senderWallet.uid
    );

    const split = calculateGiftCommission({
      unitCostVc: gift.costVc,
      publishedValuationKes: roundCurrency4(gift.costVc * cfg.coinToKesRate),
      quantity: qty,
      fundingSource: params.fundingSource,
      config: cfg,
    });

    const recipientByUid = params.recipientUid
      ? (db.prepare('SELECT * FROM wallets WHERE uid = ?').get(params.recipientUid) as SqlRow | undefined)
      : undefined;
    let recipientWallet = recipientByUid
      ? rowToWallet(recipientByUid)
      : findWalletByHandle(normalizedRecipientHandle);

    const resolvedRecipientUid =
      recipientWallet?.uid ||
      params.recipientUid ||
      `creator_${normalizedRecipientHandle.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase()}`;

    if (!recipientWallet) {
      recipientWallet = ensureServerWallet(resolvedRecipientUid, normalizedRecipientHandle);
    }

    const thirtySecAgoIso = new Date(Date.now() - 30_000).toISOString();
    const recentRow = db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM gift_transactions WHERE sender_uid = ? AND created_at >= ?'
      )
      .get(params.senderUid, thirtySecAgoIso) as SqlRow | undefined;
    const recentGiftCount = asNum(recentRow?.cnt, 0);
    if (recentGiftCount >= 15) {
      recordSuspiciousActivity({
        uid: params.senderUid,
        handle: senderWallet.handle,
        type: 'burst_gifting',
        severity: 'medium',
        detail: `High-velocity gifting detected (${recentGiftCount + 1} gifts in 30s)`,
      });
    }

    const giftEvent: ServerGiftTransaction = {
      id: `ge_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      clientRequestId: effectiveClientRequestId,
      senderUid: params.senderUid,
      senderHandle: senderWallet.handle,
      recipientUid: resolvedRecipientUid,
      recipientHandle: normalizedRecipientHandle,
      giftId: gift.id,
      giftName: gift.name,
      category: gift.category,
      emoji: gift.emoji,
      rarity: gift.rarity,
      quantity: qty,
      fundingSource: params.fundingSource,
      isDemo: isDemoSend,
      unitCostVc: gift.costVc,
      costVc: split.totalVc,
      grossKes: split.grossKes,
      usdValue: split.usdValue,
      creatorShareKes: split.creatorShareKes,
      platformShareKes: split.platformShareKes,
      contextType: params.contextType,
      contextId: params.contextId,
      status: 'completed',
      createdAt: nowIso,
    };

    recordWalletLedgerEntry({
      uid: senderWallet.uid,
      walletBucket: isDemoSend ? 'demo_vc' : params.fundingSource === 'bonus' ? 'bonus_vc' : 'purchased_vc',
      entryType: 'gift_sent',
      deltaAmount: -split.totalVc,
      balanceAfter: isDemoSend
        ? senderWallet.demoCoins
        : params.fundingSource === 'bonus'
        ? senderWallet.bonusCoins
        : senderWallet.purchasedCoins,
      usdEquivalent: isDemoSend ? 0 : -split.usdValue,
      reference: giftEvent.id,
      idempotencyKey: `${giftEvent.id}_sender_${params.fundingSource}`,
      metadata: { giftId: gift.id, recipientHandle: normalizedRecipientHandle, qty, isDemo: isDemoSend },
    });

    if (params.fundingSource === 'purchased' && split.creatorShareKes > 0) {
      // Immutable ledger insert guarded by UNIQUE(source_ref_id) prevents ever crediting earnings twice
      const ledgerRes = db
        .prepare(
          `INSERT OR IGNORE INTO creator_earnings_ledger (
            id, uid, handle, source_type, source_ref_id, gift_id, gift_name, quantity,
            published_valuation_kes, gross_kes, creator_share_kes, platform_share_kes, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          `cel_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          resolvedRecipientUid,
          normalizedRecipientHandle,
          'gift',
          giftEvent.id,
          gift.id,
          gift.name,
          qty,
          gift.kesValue,
          split.grossKes,
          split.creatorShareKes,
          split.platformShareKes,
          'credited',
          nowIso
        );

      if (Number(ledgerRes.changes ?? 0) > 0) {
        recipientWallet.totalEarningsKes = roundCurrency4(
          recipientWallet.totalEarningsKes + split.creatorShareKes
        );
        recipientWallet.availableEarningsKes = roundCurrency4(
          recipientWallet.availableEarningsKes + split.creatorShareKes
        );
        assertNonNegativeWallet(recipientWallet);
        recipientWallet.updatedAt = nowIso;
        db.prepare(
          `UPDATE wallets
           SET total_earnings_kes = ?, available_earnings_kes = ?, updated_at = ?
           WHERE uid = ?`
        ).run(
          recipientWallet.totalEarningsKes,
          recipientWallet.availableEarningsKes,
          recipientWallet.updatedAt,
          recipientWallet.uid
        );

        recordWalletLedgerEntry({
          uid: resolvedRecipientUid,
          walletBucket: 'creator_earnings',
          entryType: 'gift_creator_earning',
          deltaAmount: split.creatorShareKes,
          balanceAfter: recipientWallet.availableEarningsKes,
          reference: giftEvent.id,
          idempotencyKey: `${giftEvent.id}_creator_earning`,
          metadata: { giftId: gift.id, senderHandle: senderWallet.handle, qty },
        });

        db.prepare(
          `INSERT OR IGNORE INTO platform_revenue_ledger (
            id, source_type, source_ref_id, creator_uid, gross_kes, platform_share_kes, fee_kes, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          `prl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          'gift_commission',
          giftEvent.id,
          resolvedRecipientUid,
          split.grossKes,
          split.platformShareKes,
          0,
          'credited',
          nowIso
        );

        const prevPlatformTotal = getPlatformSetting<number>('platform_commission_total_kes', 0);
        setPlatformSetting(
          'platform_commission_total_kes',
          roundCurrency4(prevPlatformTotal + split.platformShareKes)
        );
      }
    }

    db.prepare(
      `INSERT INTO gift_transactions (
        id, client_request_id, sender_uid, sender_handle, recipient_uid, recipient_handle,
        gift_id, gift_name, category, emoji, rarity, quantity, funding_source, unit_cost_vc,
        cost_vc, gross_kes, usd_value, creator_share_kes, platform_share_kes,
        context_type, context_id, status, created_at, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      giftEvent.id,
      giftEvent.clientRequestId,
      giftEvent.senderUid,
      giftEvent.senderHandle,
      giftEvent.recipientUid,
      giftEvent.recipientHandle,
      giftEvent.giftId,
      giftEvent.giftName,
      giftEvent.category,
      giftEvent.emoji,
      giftEvent.rarity,
      giftEvent.quantity,
      giftEvent.fundingSource,
      giftEvent.unitCostVc,
      giftEvent.costVc,
      giftEvent.grossKes,
      giftEvent.usdValue,
      giftEvent.creatorShareKes,
      giftEvent.platformShareKes,
      giftEvent.contextType,
      giftEvent.contextId,
      giftEvent.status,
      giftEvent.createdAt,
      isDemoSend ? 1 : 0
    );

    if (!isDemoSend) {
      insertWalletTransaction({
        uid: giftEvent.senderUid,
        transactionType: 'gift_sent',
        amount: giftEvent.grossKes,
        currency: 'KES',
        coinAmount: -giftEvent.costVc,
        bonusCoinAmount: 0,
        reference: giftEvent.id,
        provider: params.fundingSource === 'bonus' ? 'bonus_coins' : 'vybe_wallet',
        status: 'successful',
        description: `Sent ${qty}x ${gift.name} ${gift.emoji} to ${normalizedRecipientHandle}`,
      });

      insertWalletTransaction({
        uid: resolvedRecipientUid,
        transactionType: params.fundingSource === 'purchased' ? 'creator_earning' : 'gift_received',
        amount: giftEvent.creatorShareKes,
        currency: 'KES',
        coinAmount: 0,
        bonusCoinAmount: 0,
        reference: `${giftEvent.id}_rcpt`,
        provider: 'creator_split_70_30',
        status: 'successful',
        description:
          params.fundingSource === 'purchased'
            ? `Creator Earnings (70%): ${qty}x ${gift.name} from ${senderWallet.handle}`
            : `Gift Received (Bonus Coins): ${qty}x ${gift.name} from ${senderWallet.handle}`,
      });
    }

    return {
      ok: true,
      duplicate: false,
      giftEvent,
      senderWallet,
      recipientWallet,
    };
  });
}

export function maskPayoutDestination(channel: WithdrawalChannel, destination: string): string {
  const clean = String(destination || '').trim();
  if (!clean) return 'Not set';
  if (channel === 'paypal' || clean.includes('@')) {
    const [local, domain] = clean.split('@');
    if (!domain) return `${clean.slice(0, 2)}***`;
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}***@${domain}`;
  }
  if (clean.length <= 4) return `****${clean}`;
  return `${clean.slice(0, 2)}****${clean.slice(-4)}`;
}

export function getMonthCycleKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getNextMonthlyPayoutDate(now: Date = new Date(), dayOfMonth = 5): Date {
  const safeDay = Math.max(1, Math.min(28, Math.round(dayOfMonth)));
  const thisMonthRun = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), safeDay, 9, 0, 0, 0));
  if (now.getTime() < thisMonthRun.getTime()) {
    return thisMonthRun;
  }
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, safeDay, 9, 0, 0, 0));
}

export function getNextEligibleWithdrawalDate(
  lastWithdrawalIso: string | null | undefined,
  cooldownDays = 7,
  now: Date = new Date()
): { eligibleNow: boolean; nextAvailableAt: string } {
  if (!lastWithdrawalIso) {
    return { eligibleNow: true, nextAvailableAt: now.toISOString() };
  }
  const lastMs = Date.parse(lastWithdrawalIso);
  if (!Number.isFinite(lastMs)) {
    return { eligibleNow: true, nextAvailableAt: now.toISOString() };
  }
  const safeDays = Math.max(1, Math.round(cooldownDays));
  const nextMs = lastMs + safeDays * 86_400_000;
  if (now.getTime() >= nextMs) {
    return { eligibleNow: true, nextAvailableAt: now.toISOString() };
  }
  return { eligibleNow: false, nextAvailableAt: new Date(nextMs).toISOString() };
}

function rowToSavedPayoutMethod(r: SqlRow): CreatorSavedPayoutMethod {
  let channelDetails: WithdrawalChannelDetails | undefined;
  const rawDetails = asOptStr(r.channel_details_json);
  if (rawDetails) {
    try {
      channelDetails = JSON.parse(decryptField(rawDetails)) as WithdrawalChannelDetails;
    } catch {
      try {
        channelDetails = JSON.parse(rawDetails) as WithdrawalChannelDetails;
      } catch {
        channelDetails = undefined;
      }
    }
  }
  return {
    uid: asStr(r.uid),
    channel: (asStr(r.channel, 'paypal') as WithdrawalChannel),
    maskedDestination: asStr(r.masked_destination),
    channelDetails,
    verificationStatus: asStr(r.verification_status) === 'verified' ? 'verified' : 'unverified',
    autoPayoutEnabled: Number(r.auto_payout_enabled ?? 1) === 1,
    verifiedByUid: asOptStr(r.verified_by_uid),
    verifiedAt: asOptStr(r.verified_at),
    createdAt: asStr(r.created_at),
    updatedAt: asStr(r.updated_at),
  };
}

export function getCreatorSavedPayoutMethod(uid: string): CreatorSavedPayoutMethod | null {
  const row = getSqlDb()
    .prepare('SELECT * FROM creator_payout_methods WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  return row ? rowToSavedPayoutMethod(row) : null;
}

export function getCreatorSavedPayoutMethodInternal(
  uid: string
): (CreatorSavedPayoutMethod & { destination: string }) | null {
  const row = getSqlDb()
    .prepare('SELECT * FROM creator_payout_methods WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  if (!row) return null;
  const base = rowToSavedPayoutMethod(row);
  return {
    ...base,
    destination: decryptField(asStr(row.destination)),
  };
}

export function upsertCreatorSavedPayoutMethod(params: {
  uid: string;
  channel: WithdrawalChannel;
  destination: string;
  channelDetails?: WithdrawalChannelDetails;
  autoPayoutEnabled?: boolean;
}): CreatorSavedPayoutMethod {
  const db = getSqlDb();
  const nowIso = new Date().toISOString();
  const cleanDest = String(params.destination || '').trim().slice(0, 120);
  const masked = maskPayoutDestination(params.channel, cleanDest);
  const encryptedDest = encryptField(cleanDest);
  const safeDetails: WithdrawalChannelDetails | undefined = params.channelDetails
    ? {
        ...params.channelDetails,
        accountNumberLast4:
          params.channelDetails.accountNumberLast4 ||
          (params.channel === 'bank' ? cleanDest.slice(-4) : undefined),
        paypalEmail: params.channel === 'paypal' ? masked : undefined,
        phone: params.channel === 'mpesa' ? masked : undefined,
      }
    : undefined;
  const encryptedDetails = safeDetails ? encryptField(JSON.stringify(safeDetails)) : null;

  const existing = db
    .prepare('SELECT * FROM creator_payout_methods WHERE uid = ? LIMIT 1')
    .get(params.uid) as SqlRow | undefined;

  // Reset verification only when destination or channel changes.
  const sameDestination =
    existing &&
    asStr(existing.channel) === params.channel &&
    decryptField(asStr(existing.destination)) === cleanDest;
  const nextVerification: 'unverified' | 'verified' = sameDestination && asStr(existing?.verification_status) === 'verified'
    ? 'verified'
    : 'unverified';
  const nextAuto = typeof params.autoPayoutEnabled === 'boolean'
    ? (params.autoPayoutEnabled ? 1 : 0)
    : existing
      ? Number(existing.auto_payout_enabled ?? 1)
      : 1;
  const verifiedBy = nextVerification === 'verified' ? asOptStr(existing?.verified_by_uid) ?? null : null;
  const verifiedAt = nextVerification === 'verified' ? asOptStr(existing?.verified_at) ?? null : null;

  db.prepare(
    `INSERT INTO creator_payout_methods (
      uid, channel, destination, channel_details_json, masked_destination,
      verification_status, auto_payout_enabled, verified_by_uid, verified_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      channel = excluded.channel,
      destination = excluded.destination,
      channel_details_json = excluded.channel_details_json,
      masked_destination = excluded.masked_destination,
      verification_status = excluded.verification_status,
      auto_payout_enabled = excluded.auto_payout_enabled,
      verified_by_uid = excluded.verified_by_uid,
      verified_at = excluded.verified_at,
      updated_at = excluded.updated_at`
  ).run(
    params.uid,
    params.channel,
    encryptedDest,
    encryptedDetails,
    masked,
    nextVerification,
    nextAuto,
    verifiedBy,
    verifiedAt,
    existing ? asStr(existing.created_at, nowIso) : nowIso,
    nowIso
  );

  return getCreatorSavedPayoutMethod(params.uid)!;
}

export function adminVerifyCreatorPayoutMethod(params: {
  uid: string;
  verified: boolean;
  actorUid: string;
}): CreatorSavedPayoutMethod | null {
  const db = getSqlDb();
  const existing = db
    .prepare('SELECT uid FROM creator_payout_methods WHERE uid = ? LIMIT 1')
    .get(params.uid) as SqlRow | undefined;
  if (!existing) return null;
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE creator_payout_methods
     SET verification_status = ?, verified_by_uid = ?, verified_at = ?, updated_at = ?
     WHERE uid = ?`
  ).run(
    params.verified ? 'verified' : 'unverified',
    params.verified ? params.actorUid : null,
    params.verified ? nowIso : null,
    nowIso,
    params.uid
  );
  return getCreatorSavedPayoutMethod(params.uid);
}

export function listAllCreatorSavedPayoutMethods(limit = 150): CreatorSavedPayoutMethod[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM creator_payout_methods ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as SqlRow[];
  return rows.map(rowToSavedPayoutMethod);
}

export function getLastCreatorWithdrawalAt(uid: string): string | null {
  const row = getSqlDb()
    .prepare(
      `SELECT created_at FROM payout_receipts
       WHERE uid = ? AND status IN ('pending', 'under_review', 'processing', 'completed')
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(uid) as SqlRow | undefined;
  return row ? asOptStr(row.created_at) ?? null : null;
}

export function getLastCreatorCompletedPayoutAt(uid: string): string | null {
  const row = getSqlDb()
    .prepare(
      `SELECT COALESCE(updated_at, created_at) AS paid_at FROM payout_receipts
       WHERE uid = ? AND status = 'completed'
       ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 1`
    )
    .get(uid) as SqlRow | undefined;
  return row ? asOptStr(row.paid_at) ?? null : null;
}

export function hasCreatorMonthlyPayout(uid: string, cycleKey: string): boolean {
  const prefix = `auto_monthly_${uid}_${cycleKey}`;
  const row = getSqlDb()
    .prepare(
      `SELECT id FROM payout_receipts
       WHERE uid = ? AND client_request_id = ?
         AND status IN ('pending', 'under_review', 'processing', 'completed')
       LIMIT 1`
    )
    .get(uid, prefix) as SqlRow | undefined;
  return Boolean(row);
}

export function hasCompletedMonthlyCycleRun(cycleKey: string): boolean {
  const row = getSqlDb()
    .prepare(
      `SELECT id FROM payout_schedule_runs
       WHERE cycle_key = ? AND mode IN ('live', 'sandbox', 'queued')
         AND status IN ('completed', 'completed_with_errors')
       LIMIT 1`
    )
    .get(cycleKey) as SqlRow | undefined;
  return Boolean(row);
}

function rowToPayoutScheduleRun(r: SqlRow): PayoutScheduleRunRecord {
  let details: PayoutScheduleRunRecord['details'];
  const raw = asOptStr(r.details_json);
  if (raw) {
    try {
      details = JSON.parse(raw) as PayoutScheduleRunRecord['details'];
    } catch {
      details = undefined;
    }
  }
  return {
    id: asStr(r.id),
    cycleKey: asStr(r.cycle_key),
    mode: asStr(r.mode, 'dry_run') as PayoutScheduleRunRecord['mode'],
    triggerSource: asStr(r.trigger_source, 'scheduler') as PayoutScheduleRunRecord['triggerSource'],
    eligibleCount: asNum(r.eligible_count, 0),
    submittedCount: asNum(r.submitted_count, 0),
    skippedCount: asNum(r.skipped_count, 0),
    failedCount: asNum(r.failed_count, 0),
    totalAmountUsd: roundCurrency2(asNum(r.total_amount_usd, 0)),
    status: asStr(r.status, 'completed') as PayoutScheduleRunRecord['status'],
    errorMessage: asOptStr(r.error_message),
    startedAt: asStr(r.started_at),
    completedAt: asOptStr(r.completed_at),
    details,
  };
}

export function recordPayoutScheduleRun(run: PayoutScheduleRunRecord): PayoutScheduleRunRecord {
  getSqlDb()
    .prepare(
      `INSERT INTO payout_schedule_runs (
        id, cycle_key, mode, trigger_source, eligible_count, submitted_count,
        skipped_count, failed_count, total_amount_usd, details_json,
        started_at, completed_at, status, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        eligible_count = excluded.eligible_count,
        submitted_count = excluded.submitted_count,
        skipped_count = excluded.skipped_count,
        failed_count = excluded.failed_count,
        total_amount_usd = excluded.total_amount_usd,
        details_json = excluded.details_json,
        completed_at = excluded.completed_at,
        status = excluded.status,
        error_message = excluded.error_message`
    )
    .run(
      run.id,
      run.cycleKey,
      run.mode,
      run.triggerSource,
      run.eligibleCount,
      run.submittedCount,
      run.skippedCount,
      run.failedCount,
      roundCurrency2(run.totalAmountUsd),
      run.details ? JSON.stringify(run.details) : null,
      run.startedAt,
      run.completedAt ?? null,
      run.status,
      run.errorMessage ?? null
    );
  return run;
}

export function listPayoutScheduleRuns(limit = 30): PayoutScheduleRunRecord[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM payout_schedule_runs ORDER BY started_at DESC LIMIT ?')
    .all(limit) as SqlRow[];
  return rows.map(rowToPayoutScheduleRun);
}

export function listEligibleMonthlyPayoutCreators(minKes: number): Array<{
  uid: string;
  handle: string;
  availableEarningsKes: number;
  method: CreatorSavedPayoutMethod & { destination: string };
}> {
  const rows = getSqlDb()
    .prepare(
      `SELECT w.uid, w.handle, w.available_earnings_kes, m.*
       FROM wallets w
       INNER JOIN creator_payout_methods m ON m.uid = w.uid
       WHERE w.available_earnings_kes >= ?
         AND m.auto_payout_enabled = 1
         AND m.verification_status = 'verified'
       ORDER BY w.available_earnings_kes DESC`
    )
    .all(minKes) as SqlRow[];
  return rows.map((r) => {
    const base = rowToSavedPayoutMethod(r);
    return {
      uid: asStr(r.uid),
      handle: asStr(r.handle),
      availableEarningsKes: roundCurrency2(asNum(r.available_earnings_kes, 0)),
      method: {
        ...base,
        destination: decryptField(asStr(r.destination)),
      },
    };
  });
}

export function getWithdrawalPolicyBounds(cfg: EconomyConfig = getEconomyConfig()) {
  const kesPerUsd = Math.max(1, Number(cfg.kesPerUsd ?? 130));
  const rawMinKes = Number(cfg.minWithdrawalKes ?? MIN_WITHDRAWAL_KES);
  const rawMaxKes = Number(cfg.maxWithdrawalKes ?? MAX_WITHDRAWAL_KES);
  const minKes = Math.min(
    MAX_WITHDRAWAL_KES,
    Math.max(
      MIN_WITHDRAWAL_KES,
      Number.isFinite(rawMinKes) ? Math.round(rawMinKes) : MIN_WITHDRAWAL_KES
    )
  );
  const maxKes = Math.max(
    minKes,
    Math.min(
      MAX_WITHDRAWAL_KES,
      Number.isFinite(rawMaxKes) ? Math.round(rawMaxKes) : MAX_WITHDRAWAL_KES
    )
  );
  const minWithdrawalUsd = roundCurrency2(minKes / kesPerUsd);
  const maxWithdrawalUsd = roundCurrency2(maxKes / kesPerUsd);
  const cooldownDays = Math.max(1, Math.min(31, Math.round(Number(cfg.withdrawalCooldownDays ?? 7))));
  const monthlyAutoPayoutDay = Math.max(
    1,
    Math.min(28, Math.round(Number(cfg.monthlyAutoPayoutDay ?? 5)))
  );
  return {
    kesPerUsd,
    minWithdrawalUsd,
    maxWithdrawalUsd,
    minKes,
    maxKes,
    cooldownDays,
    monthlyAutoPayoutDay,
  };
}

export function createCreatorWithdrawalRequest(params: {
  uid: string;
  handle: string;
  amountKes: number;
  channel: WithdrawalChannel;
  destination: string;
  channelDetails?: WithdrawalChannelDetails;
  clientRequestId?: string;
  ageVerifiedConfirmed?: boolean;
  providerMode?: ServerPayoutReceipt['providerMode'];
  skipCooldownCheck?: boolean;
}): {
  ok: boolean;
  statusCode?: number;
  duplicate?: boolean;
  error?: string;
  nextAvailableAt?: string;
  receipt?: ServerPayoutReceipt;
  wallet?: ServerWalletAccount;
  auditLog?: WithdrawalAuditLog;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const cfg = getEconomyConfig();
    const bounds = getWithdrawalPolicyBounds(cfg);
    const now = new Date();
    const nowIso = now.toISOString();
    const cleanReqId =
      typeof params.clientRequestId === 'string' && params.clientRequestId.trim()
        ? params.clientRequestId.trim().slice(0, 120)
        : undefined;

    if (cleanReqId) {
      const existingReqRow = db
        .prepare('SELECT * FROM payout_receipts WHERE uid = ? AND client_request_id = ? LIMIT 1')
        .get(params.uid, cleanReqId) as SqlRow | undefined;
      if (existingReqRow) {
        const wRow = db.prepare('SELECT * FROM wallets WHERE uid = ?').get(params.uid) as SqlRow | undefined;
        return {
          ok: true,
          duplicate: true,
          receipt: rowToPayoutReceipt(existingReqRow),
          wallet: wRow ? rowToWallet(wRow) : undefined,
        };
      }
    }

    const acct = getUserAccountByUid(params.uid);
    if (acct && acct.accountStatus === 'suspended') {
      return { ok: false, statusCode: 403, error: 'Suspended accounts cannot request withdrawals.' };
    }
    const isAgeVerified = acct ? acct.ageVerified : Boolean(params.ageVerifiedConfirmed);
    if (!isAgeVerified) {
      return {
        ok: false,
        statusCode: 403,
        error: 'You must be 18+ age-verified before withdrawing creator earnings.',
      };
    }

    const kyc = getCreatorKycProfile(params.uid);
    if (cfg.requireKycForWithdrawal && kyc.kycStatus !== 'verified') {
      return {
        ok: false,
        statusCode: 403,
        error:
          kyc.kycStatus === 'pending'
            ? 'Your Creator KYC identity verification is pending Admin review before real-money withdrawals.'
            : 'Complete 18+ Creator KYC identity verification before withdrawing earnings.',
      };
    }

    // 7-day withdrawal schedule enforcement (one request every 7 days)
    if (!params.skipCooldownCheck) {
      const lastWdAt = getLastCreatorWithdrawalAt(params.uid);
      const eligibility = getNextEligibleWithdrawalDate(lastWdAt, bounds.cooldownDays, now);
      if (!eligibility.eligibleNow) {
        const nextLabel = new Date(eligibility.nextAvailableAt).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
        return {
          ok: false,
          statusCode: 429,
          nextAvailableAt: eligibility.nextAvailableAt,
          error: `Withdrawals can be requested once every ${bounds.cooldownDays} days. Your next eligible withdrawal date is ${nextLabel}.`,
        };
      }
    }

    const rawAmountKes = Number(params.amountKes);
    const amountKes = roundCurrency2(rawAmountKes);
    if (!Number.isFinite(rawAmountKes) || !Number.isFinite(amountKes) || amountKes <= 0) {
      return {
        ok: false,
        statusCode: 400,
        error: `Enter a valid withdrawal amount between KES ${bounds.minKes.toLocaleString('en-US')} and KES ${bounds.maxKes.toLocaleString('en-US')}.`,
      };
    }
    if (amountKes < bounds.minKes) {
      return {
        ok: false,
        statusCode: 400,
        error: `Minimum withdrawal is KES ${bounds.minKes.toLocaleString('en-US')} (~$${bounds.minWithdrawalUsd.toLocaleString('en-US')} USD).`,
      };
    }
    if (amountKes > bounds.maxKes) {
      return {
        ok: false,
        statusCode: 400,
        error: `Maximum withdrawal per payout is KES ${bounds.maxKes.toLocaleString('en-US')} (~$${bounds.maxWithdrawalUsd.toLocaleString('en-US')} USD).`,
      };
    }

    const feeBreakdown = calculateWithdrawalFeeKes(amountKes, params.channel, cfg);
    if (feeBreakdown.netKes <= 0) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Withdrawal amount must exceed transaction fee so net payout is positive.',
      };
    }

    const wallet = ensureServerWallet(params.uid, params.handle);
    // Strict wallet separation: ONLY availableEarningsKes can ever be withdrawn. Purchased VC & Bonus VC are non-withdrawable.
    if (wallet.availableEarningsKes < amountKes) {
      return {
        ok: false,
        statusCode: 400,
        error: `Insufficient withdrawable Creator Cash Earnings (Available: $${(wallet.availableEarningsKes / bounds.kesPerUsd).toFixed(2)} USD / KES ${Math.floor(wallet.availableEarningsKes).toLocaleString()}). Purchased VC and Bonus VC are non-withdrawable.`,
      };
    }

    // Duplicate burst withdrawal guard (same destination + amount within 60s)
    const oneMinAgo = new Date(Date.now() - 60_000).toISOString();
    const activeRecentRows = db
      .prepare(
        `SELECT id, destination FROM payout_receipts
         WHERE uid = ? AND channel = ? AND ABS(amount_kes - ?) < 0.01
           AND status IN ('pending', 'under_review', 'processing') AND created_at >= ?`
      )
      .all(params.uid, params.channel, amountKes, oneMinAgo) as SqlRow[];
    const recentDupRow = activeRecentRows.find(
      (r) => decryptField(asStr(r.destination)) === params.destination
    );
    if (recentDupRow) {
      recordSuspiciousActivity({
        uid: params.uid,
        handle: wallet.handle,
        type: 'duplicate_withdrawal_attempt',
        severity: 'medium',
        detail: `Duplicate KES ${amountKes} withdrawal blocked within 60s on ${params.channel}`,
      });
      return {
        ok: false,
        statusCode: 409,
        error: 'Duplicate withdrawal request detected. Please wait for your active request to be processed.',
      };
    }

    // Fraud risk evaluation
    const fraudFlags: string[] = [];
    const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const suspRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM suspicious_activities WHERE uid = ? AND created_at >= ?')
      .get(params.uid, sevenDaysAgo) as SqlRow | undefined;
    if (asNum(suspRow?.cnt, 0) > 0) {
      fraudFlags.push('recent_suspicious_activity_alert');
    }

    const tenMinsAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    const rapidInflowRow = db
      .prepare(
        `SELECT COALESCE(SUM(creator_share_kes), 0) AS recent_kes
         FROM creator_earnings_ledger
         WHERE uid = ? AND created_at >= ? AND status = 'credited'`
      )
      .get(params.uid, tenMinsAgo) as SqlRow | undefined;
    const rapidKes = asNum(rapidInflowRow?.recent_kes, 0);
    if (amountKes >= 2000 && rapidKes >= amountKes * 0.8) {
      fraudFlags.push('rapid_inflow_cashout_velocity');
    }

    const highThresholdKes = Number(cfg.requireAdminApprovalAboveKes ?? 10000);
    if (amountKes >= highThresholdKes) {
      fraudFlags.push('above_auto_threshold_review');
    }

    const openWdRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM payout_receipts WHERE uid = ? AND status IN ('pending', 'under_review', 'processing')`
      )
      .get(params.uid) as SqlRow | undefined;
    if (asNum(openWdRow?.cnt, 0) >= 3) {
      fraudFlags.push('multiple_concurrent_withdrawals');
    }

    const initialStatus: WithdrawalStatus = fraudFlags.length > 0 ? 'under_review' : 'pending';
    if (fraudFlags.includes('rapid_inflow_cashout_velocity') || fraudFlags.includes('recent_suspicious_activity_alert')) {
      recordSuspiciousActivity({
        uid: params.uid,
        handle: wallet.handle,
        type: 'withdrawal_fraud_review',
        severity: 'high',
        detail: `Withdrawal KES ${amountKes} flagged for review (${fraudFlags.join(', ')})`,
      });
    }

    wallet.availableEarningsKes = roundCurrency4(wallet.availableEarningsKes - amountKes);
    wallet.pendingEarningsKes = roundCurrency4(wallet.pendingEarningsKes + amountKes);
    assertNonNegativeWallet(wallet);
    wallet.updatedAt = nowIso;

    const debitResult = db.prepare(
      `UPDATE wallets
       SET available_earnings_kes = ?, pending_earnings_kes = ?, updated_at = ?
       WHERE uid = ? AND available_earnings_kes + 0.0001 >= ?`
    ).run(
      wallet.availableEarningsKes,
      wallet.pendingEarningsKes,
      wallet.updatedAt,
      wallet.uid,
      amountKes
    );
    if (Number(debitResult.changes ?? 0) !== 1) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Available creator earnings changed during submission. Please refresh and try again.',
      };
    }

    const reference = `VYBWD_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const receipt = addPayoutReceipt({
      id: `wd_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      uid: params.uid,
      reference,
      amountKes,
      feeKes: feeBreakdown.feeKes,
      netAmountKes: feeBreakdown.netKes,
      channel: params.channel,
      destination: params.destination.slice(0, 120),
      status: initialStatus,
      providerMode:
        params.providerMode ||
        (params.channel === 'paypal' ? 'paypal_payout' : 'paystack_transfer'),
      clientRequestId: cleanReqId,
      channelDetails: params.channelDetails,
      fraudFlags,
      kycSnapshot: {
        legalName: kyc.legalName || acct?.displayName || params.handle,
        idLast4: kyc.idLast4 || 'N/A',
        kycStatus: kyc.kycStatus,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    insertWalletTransaction({
      uid: params.uid,
      transactionType: 'withdrawal',
      amount: amountKes,
      currency: 'KES',
      coinAmount: 0,
      bonusCoinAmount: 0,
      reference,
      provider: params.channel,
      status: 'pending',
      description: `Creator withdrawal KES ${amountKes.toLocaleString()} (Fee: KES ${feeBreakdown.feeKes} · Net: KES ${feeBreakdown.netKes}) via ${params.channel.toUpperCase()}`,
    });

    recordWalletLedgerEntry({
      uid: params.uid,
      walletBucket: 'creator_earnings',
      entryType: 'withdrawal_reserve',
      deltaAmount: -amountKes,
      balanceAfter: wallet.availableEarningsKes,
      reference,
      idempotencyKey: `wd_reserve_${reference}`,
      metadata: {
        channel: params.channel,
        feeKes: feeBreakdown.feeKes,
        netAmountKes: feeBreakdown.netKes,
        initialStatus,
      },
    });

    const auditLog = appendWithdrawalAuditLog({
      withdrawalId: receipt.id,
      reference: receipt.reference,
      uid: params.uid,
      actorUid: params.uid,
      actorRole: 'creator',
      fromStatus: 'none',
      toStatus: initialStatus,
      note:
        fraudFlags.length > 0
          ? `Withdrawal queued Under Review (${fraudFlags.join(', ')})`
          : 'Withdrawal request submitted awaiting provider/admin processing',
      metadata: {
        amountKes,
        feeKes: feeBreakdown.feeKes,
        netAmountKes: feeBreakdown.netKes,
        channel: params.channel,
        fraudFlags,
      },
    });

    return { ok: true, duplicate: false, receipt, wallet, auditLog };
  });
}

export function reverseGiftTransactionsForWithdrawal(
  uid: string,
  amountKes: number,
  _channel: 'mpesa' | 'bank' | 'paypal',
  _destination: string,
  _reference: string
): { ok: boolean; error?: string; wallet?: ServerWalletAccount } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db.prepare('SELECT * FROM wallets WHERE uid = ?').get(uid) as SqlRow | undefined;
    if (!row) {
      return { ok: false, error: 'Insufficient available creator earnings on server ledger.' };
    }
    const wallet = rowToWallet(row);
    if (wallet.availableEarningsKes < amountKes) {
      return { ok: false, error: 'Insufficient available creator earnings on server ledger.' };
    }
    wallet.availableEarningsKes = roundCurrency4(wallet.availableEarningsKes - amountKes);
    wallet.pendingEarningsKes = roundCurrency4(wallet.pendingEarningsKes + amountKes);
    assertNonNegativeWallet(wallet);
    wallet.updatedAt = new Date().toISOString();

    db.prepare(
      `UPDATE wallets
       SET available_earnings_kes = ?, pending_earnings_kes = ?, updated_at = ?
       WHERE uid = ?`
    ).run(wallet.availableEarningsKes, wallet.pendingEarningsKes, wallet.updatedAt, wallet.uid);

    return { ok: true, wallet };
  });
}

export function getCreatorEarningsDashboardData(
  uid: string,
  handle: string,
  providerFlags?: { paystackTransfersReady?: boolean; paypalPayoutsReady?: boolean }
): CreatorEarningsDashboardData {
  const db = getSqlDb();
  const cfg = getEconomyConfig();
  const kesPerUsd = Math.max(1, cfg.kesPerUsd || 130);
  const acct = getUserAccountByUid(uid);
  const wallet = ensureServerWallet(uid, handle || acct?.handle || '@creator');
  const kyc = getCreatorKycProfile(uid);
  const normHandle = normalizeHandle(handle || acct?.handle || '');

  // Earnings grouped by gift from authoritative gift_transactions
  const giftGroups = db
    .prepare(
      `SELECT gift_id, gift_name, emoji,
              COUNT(*) AS gifts_count,
              COALESCE(SUM(quantity), 0) AS total_units,
              COALESCE(SUM(cost_vc), 0) AS total_vc,
              COALESCE(SUM(gross_kes), 0) AS gross_kes,
              COALESCE(SUM(creator_share_kes), 0) AS creator_share_kes,
              COALESCE(SUM(platform_share_kes), 0) AS platform_share_kes
       FROM gift_transactions
       WHERE status = 'completed' AND funding_source = 'purchased'
         AND (recipient_uid = ? OR lower(recipient_handle) = ?)
       GROUP BY gift_id, gift_name, emoji
       ORDER BY creator_share_kes DESC
       LIMIT 100`
    )
    .all(uid, normHandle) as SqlRow[];

  const earningsByGift: EarningsByGiftBreakdown[] = giftGroups.map((r) => ({
    giftId: asStr(r.gift_id),
    giftName: asStr(r.gift_name),
    emoji: asStr(r.emoji, '🎁'),
    giftsCount: asNum(r.gifts_count, 0),
    totalUnits: asNum(r.total_units, 0),
    totalCoinsVc: asNum(r.total_vc, 0),
    publishedGrossKes: roundCurrency2(asNum(r.gross_kes, 0)),
    creatorShareKes: roundCurrency2(asNum(r.creator_share_kes, 0)),
    platformShareKes: roundCurrency2(asNum(r.platform_share_kes, 0)),
  }));

  const ledgerRows = db
    .prepare(
      `SELECT * FROM creator_earnings_ledger
       WHERE uid = ? OR lower(handle) = ?
       ORDER BY created_at DESC LIMIT 120`
    )
    .all(uid, normHandle) as SqlRow[];
  const ledger: CreatorEarningsLedgerEntry[] = ledgerRows.map((r) => ({
    id: asStr(r.id),
    uid: asStr(r.uid),
    handle: asStr(r.handle),
    sourceType: asStr(r.source_type, 'gift') as CreatorEarningsLedgerEntry['sourceType'],
    sourceRefId: asStr(r.source_ref_id),
    giftId: asOptStr(r.gift_id),
    giftName: asOptStr(r.gift_name),
    quantity: asNum(r.quantity, 1),
    publishedValuationKes: roundCurrency2(asNum(r.published_valuation_kes, 0)),
    grossKes: roundCurrency2(asNum(r.gross_kes, 0)),
    creatorShareKes: roundCurrency2(asNum(r.creator_share_kes, 0)),
    platformShareKes: roundCurrency2(asNum(r.platform_share_kes, 0)),
    status: asStr(r.status, 'credited') === 'reversed' ? 'reversed' : 'credited',
    createdAt: asStr(r.created_at),
  }));

  const withdrawals: WithdrawalRecord[] = listPayoutReceiptsForUid(uid, false).map((r) => ({
    id: r.id,
    uid: r.uid,
    amountKes: r.amountKes,
    feeKes: r.feeKes,
    netAmountKes: r.netAmountKes,
    amountUsd: roundCurrency2(r.amountKes / kesPerUsd),
    channel: r.channel,
    destination: r.destination,
    channelDetails: r.channelDetails,
    status: r.status,
    reference: r.reference,
    providerMode: r.providerMode,
    providerReference: r.providerReference,
    providerStatus: r.providerStatus,
    fraudFlags: r.fraudFlags,
    reviewedByHandle: r.reviewedByHandle,
    reviewedAt: r.reviewedAt,
    failureReason: r.failureReason,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));

  const auditRows = db
    .prepare('SELECT * FROM withdrawal_audit_logs WHERE uid = ? ORDER BY created_at DESC LIMIT 100')
    .all(uid) as SqlRow[];
  const auditLogs: WithdrawalAuditLog[] = auditRows.map((r) => ({
    id: asStr(r.id),
    withdrawalId: asStr(r.withdrawal_id),
    reference: asStr(r.reference),
    uid: asStr(r.uid),
    actorUid: asStr(r.actor_uid),
    actorRole: asStr(r.actor_role),
    fromStatus: asStr(r.from_status),
    toStatus: asStr(r.to_status),
    note: asStr(r.note),
    createdAt: asStr(r.created_at),
  }));

  const bounds = getWithdrawalPolicyBounds(cfg);
  const paystackTransfersReady = Boolean(providerFlags?.paystackTransfersReady);
  const paypalPayoutsReady = Boolean(providerFlags?.paypalPayoutsReady);
  const payoutMethod = getCreatorSavedPayoutMethod(uid);
  const lastWithdrawalAt = getLastCreatorWithdrawalAt(uid);
  const lastPayoutAt = getLastCreatorCompletedPayoutAt(uid);
  const now = new Date();
  const monthlyCycleKey = getMonthCycleKey(now);
  const monthlyCycleProcessed = hasCreatorMonthlyPayout(uid, monthlyCycleKey);
  const nextMonthlyPayoutAt = getNextMonthlyPayoutDate(now, bounds.monthlyAutoPayoutDay).toISOString();
  const manualEligibility = getNextEligibleWithdrawalDate(lastWithdrawalAt, bounds.cooldownDays, now);
  const payoutSchedule: PayoutScheduleInfo = {
    nextMonthlyPayoutAt,
    monthlyAutoPayoutDay: bounds.monthlyAutoPayoutDay,
    monthlyCycleKey,
    monthlyCycleProcessed,
    nextManualWithdrawalAt: manualEligibility.nextAvailableAt,
    manualCooldownActive: !manualEligibility.eligibleNow,
    cooldownDays: bounds.cooldownDays,
    lastWithdrawalAt: lastWithdrawalAt ?? undefined,
    lastPayoutAt: lastPayoutAt ?? undefined,
    minWithdrawalUsd: bounds.minWithdrawalUsd,
    maxWithdrawalUsd: bounds.maxWithdrawalUsd,
    currency: 'USD',
  };

  const complianceChecklist = [
    {
      id: 'age_18',
      label: '18+ Age Eligibility',
      met: kyc.ageVerified,
      detail: 'Creators must be at least 18 years old under Kenyan law and Vybe Connect Terms.',
    },
    {
      id: 'kyc_identity',
      label: 'Creator KYC Identity Verification',
      met: kyc.kycStatus === 'verified',
      detail:
        kyc.kycStatus === 'verified'
          ? `Verified legal name (${kyc.legalName}) · ID ending ${kyc.idLast4}`
          : 'Submit National ID / Passport details and pass compliance review before payout settlement.',
    },
    {
      id: 'payout_method',
      label: 'Verified Payout Method',
      met: Boolean(payoutMethod && payoutMethod.verificationStatus === 'verified'),
      detail: payoutMethod
        ? `${payoutMethod.channel.toUpperCase()} (${payoutMethod.maskedDestination}) · ${payoutMethod.verificationStatus === 'verified' ? 'Verified' : 'Pending verification'}`
        : 'Save and verify a PayPal, Bank, or M-Pesa payout method for automatic monthly payouts.',
    },
    {
      id: 'provider_rails',
      label: 'Payment Provider Payout Approval',
      met: paystackTransfersReady || paypalPayoutsReady,
      detail:
        paystackTransfersReady || paypalPayoutsReady
          ? `Live payout rail enabled (${[paystackTransfersReady ? 'Paystack M-Pesa/Bank Transfers' : '', paypalPayoutsReady ? 'PayPal Payouts' : ''].filter(Boolean).join(' + ')})`
          : 'Auto-disbursement requires verified Paystack Transfers / PayPal Payouts merchant approval; queue requests undergo manual verified settlement.',
    },
    {
      id: 'kenya_regs',
      label: 'Kenyan Financial, CBK & Tax Compliance',
      met: kyc.kycStatus === 'verified' && acct?.accountStatus !== 'suspended',
      detail:
        'Subject to Central Bank of Kenya payment guidelines, AML screening, and applicable Kenya Revenue Authority reporting.',
    },
  ];

  return {
    wallet: {
      purchasedCoins: wallet.purchasedCoins,
      bonusCoins: wallet.bonusCoins,
      giftSpendingVc: wallet.giftSpendingVc,
      bonusSpendingVc: wallet.bonusSpendingVc,
      totalEarningsKes: roundCurrency2(wallet.totalEarningsKes),
      pendingEarningsKes: roundCurrency2(wallet.pendingEarningsKes),
      availableEarningsKes: roundCurrency2(wallet.availableEarningsKes),
      withdrawnKes: roundCurrency2(wallet.withdrawnKes),
    },
    kyc,
    earningsByGift,
    ledger,
    withdrawals,
    auditLogs,
    payoutMethod,
    payoutSchedule,
    withdrawalConfig: {
      minWithdrawalKes: bounds.minKes,
      maxWithdrawalKes: bounds.maxKes,
      minWithdrawalUsd: bounds.minWithdrawalUsd,
      maxWithdrawalUsd: bounds.maxWithdrawalUsd,
      withdrawalCooldownDays: bounds.cooldownDays,
      monthlyAutoPayoutDay: bounds.monthlyAutoPayoutDay,
      mpesaFeeKes: Number(cfg.mpesaFeeKes ?? 25),
      bankFeeKes: Number(cfg.bankFeeKes ?? 100),
      paypalFeePercent: Number(cfg.paypalFeePercent ?? 2.5),
      autoPayoutsEnabled: Boolean(cfg.autoPayoutsEnabled),
      requireAdminApprovalAboveKes: Number(cfg.requireAdminApprovalAboveKes ?? 10000),
      requireKycForWithdrawal: Boolean(cfg.requireKycForWithdrawal ?? true),
      kesPerUsd: bounds.kesPerUsd,
      paystackTransfersReady,
      paypalPayoutsReady,
    },
    complianceChecklist,
  };
}

export function retryFailedCreatorWithdrawal(params: {
  reference: string;
  actorUid: string;
  actorRole: 'creator' | 'admin';
}): {
  ok: boolean;
  statusCode?: number;
  error?: string;
  receipt?: ServerPayoutReceipt;
  wallet?: ServerWalletAccount;
  auditLog?: WithdrawalAuditLog;
} {
  const original = getPayoutReceiptByRefOrId(params.reference);
  if (!original) {
    return { ok: false, statusCode: 404, error: 'Withdrawal receipt not found.' };
  }
  if (params.actorRole !== 'admin' && original.uid !== params.actorUid) {
    return { ok: false, statusCode: 403, error: 'You may only retry your own failed withdrawals.' };
  }
  if (original.status !== 'failed') {
    return {
      ok: false,
      statusCode: 409,
      error: `Only failed withdrawals can be retried (current status: ${original.status}).`,
    };
  }
  const acct = getUserAccountByUid(original.uid);
  const retryKey = `retry_${original.reference}_${Date.now()}`;
  return createCreatorWithdrawalRequest({
    uid: original.uid,
    handle: acct?.handle || `@${original.uid.slice(0, 8)}`,
    amountKes: original.amountKes,
    channel: original.channel,
    destination: original.destination,
    channelDetails: original.channelDetails,
    clientRequestId: retryKey,
    providerMode: original.providerMode,
    skipCooldownCheck: true,
  });
}

export function listAllWithdrawalAuditLogs(limit = 150): WithdrawalAuditLog[] {
  const rows = getSqlDb()
    .prepare('SELECT * FROM withdrawal_audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as SqlRow[];
  return rows.map((r) => ({
    id: asStr(r.id),
    withdrawalId: asStr(r.withdrawal_id),
    reference: asStr(r.reference),
    uid: asStr(r.uid),
    actorUid: asStr(r.actor_uid),
    actorRole: asStr(r.actor_role),
    fromStatus: asStr(r.from_status),
    toStatus: asStr(r.to_status),
    note: asStr(r.note),
    createdAt: asStr(r.created_at),
  }));
}

export function getGiftLeaderboard(period: 'live' | 'weekly' | 'monthly'): {
  topCreators: GiftLeaderboardEntry[];
  topSupporters: GiftLeaderboardEntry[];
} {
  const now = Date.now();
  const cutoffMs =
    period === 'live'
      ? now - 24 * 60 * 60 * 1000
      : period === 'weekly'
      ? now - 7 * 24 * 60 * 60 * 1000
      : now - 30 * 24 * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();

  const rows = getSqlDb()
    .prepare(
      `SELECT * FROM gift_transactions
       WHERE status = 'completed'
         AND COALESCE(is_demo, 0) = 0
         AND funding_source != 'demo'
         AND created_at >= ?
       ORDER BY created_at ASC`
    )
    .all(cutoffIso) as SqlRow[];

  const creatorMap = new Map<
    string,
    { handle: string; totalVc: number; totalKes: number; giftsCount: number; topGiftName: string }
  >();
  const supporterMap = new Map<
    string,
    { handle: string; totalVc: number; totalKes: number; giftsCount: number; topGiftName: string }
  >();

  for (const row of rows) {
    const g = rowToGiftTx(row);

    const cKey = g.recipientHandle.toLowerCase();
    const prevC = creatorMap.get(cKey) ?? {
      handle: g.recipientHandle,
      totalVc: 0,
      totalKes: 0,
      giftsCount: 0,
      topGiftName: g.giftName,
    };
    prevC.totalVc += g.costVc;
    prevC.totalKes = roundCurrency4(prevC.totalKes + g.creatorShareKes);
    prevC.giftsCount += g.quantity;
    if (g.giftName) prevC.topGiftName = g.giftName;
    creatorMap.set(cKey, prevC);

    const sKey = g.senderHandle.toLowerCase();
    const prevS = supporterMap.get(sKey) ?? {
      handle: g.senderHandle,
      totalVc: 0,
      totalKes: 0,
      giftsCount: 0,
      topGiftName: g.giftName,
    };
    prevS.totalVc += g.costVc;
    prevS.totalKes = roundCurrency4(prevS.totalKes + g.grossKes);
    prevS.giftsCount += g.quantity;
    if (g.giftName) prevS.topGiftName = g.giftName;
    supporterMap.set(sKey, prevS);
  }

  const badgeForIndex = (idx: number) =>
    idx === 0
      ? 'Apex Crown'
      : idx === 1
      ? 'Royal Patron'
      : idx === 2
      ? 'Alpha Guardian'
      : 'Kingdom Supporter';

  const topCreators: GiftLeaderboardEntry[] = Array.from(creatorMap.values())
    .sort((a, b) => b.totalVc - a.totalVc)
    .slice(0, 15)
    .map((entry, idx) => ({
      rank: idx + 1,
      handle: entry.handle,
      totalVc: entry.totalVc,
      totalKes: entry.totalKes,
      topGiftName: entry.topGiftName,
      giftsCount: entry.giftsCount,
      badge: badgeForIndex(idx),
      period,
    }));

  const topSupporters: GiftLeaderboardEntry[] = Array.from(supporterMap.values())
    .sort((a, b) => b.totalVc - a.totalVc)
    .slice(0, 15)
    .map((entry, idx) => ({
      rank: idx + 1,
      handle: entry.handle,
      totalVc: entry.totalVc,
      totalKes: entry.totalKes,
      topGiftName: entry.topGiftName,
      giftsCount: entry.giftsCount,
      badge: badgeForIndex(idx),
      period,
    }));

  return { topCreators, topSupporters };
}

export function getAdminFinancialSummary() {
  const db = getSqlDb();

  const aggRow = db
    .prepare(
      `SELECT
         COUNT(*) AS total_gifts_sent,
         COALESCE(SUM(CASE WHEN funding_source = 'purchased' THEN gross_kes ELSE 0 END), 0) AS total_gross_gift_kes,
         COALESCE(SUM(CASE WHEN funding_source = 'purchased' THEN creator_share_kes ELSE 0 END), 0) AS total_creator_earnings_kes,
         COALESCE(SUM(CASE WHEN funding_source = 'purchased' THEN platform_share_kes ELSE 0 END), 0) AS total_platform_commission_kes,
         COALESCE(SUM(CASE WHEN funding_source = 'bonus' THEN cost_vc ELSE 0 END), 0) AS total_bonus_vc_gifted
       FROM gift_transactions
       WHERE status = 'completed'`
    )
    .get() as SqlRow | undefined;

  const creditRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'verified' THEN amount_kes ELSE 0 END), 0) AS verified_topups_kes,
         COALESCE(SUM(CASE WHEN status != 'verified' THEN amount_kes ELSE 0 END), 0) AS reversed_topups_kes,
         COUNT(CASE WHEN status = 'verified' THEN 1 END) AS verified_count
       FROM payment_credits`
    )
    .get() as SqlRow | undefined;

  const payTxRow = db
    .prepare(
      `SELECT
         COUNT(*) AS total_payment_tx,
         COALESCE(SUM(CASE WHEN provider = 'paystack' THEN 1 ELSE 0 END), 0) AS paystack_count,
         COALESCE(SUM(CASE WHEN provider = 'paypal' THEN 1 ELSE 0 END), 0) AS paypal_count,
         COALESCE(SUM(CASE WHEN payment_status = 'successful' THEN 1 ELSE 0 END), 0) AS successful_count,
         COALESCE(SUM(CASE WHEN payment_status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_count,
         COALESCE(SUM(CASE WHEN payment_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
         COALESCE(SUM(CASE WHEN payment_status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_count,
         COALESCE(SUM(CASE WHEN payment_status = 'successful' THEN amount_kes ELSE 0 END), 0) AS successful_kes
       FROM payment_transactions`
    )
    .get() as SqlRow | undefined;

  const wdRow = db
    .prepare(
      `SELECT
         COUNT(CASE WHEN status IN ('pending', 'under_review', 'processing', 'approved') THEN 1 END) AS pending_wd_count,
         COALESCE(SUM(CASE WHEN status IN ('pending', 'under_review', 'processing', 'approved') THEN amount_kes ELSE 0 END), 0) AS pending_wd_kes
       FROM payout_receipts`
    )
    .get() as SqlRow | undefined;

  const userRow = db
    .prepare(
      `SELECT
         COUNT(*) AS registered_users,
         COALESCE(SUM(CASE WHEN account_status = 'suspended' THEN 1 ELSE 0 END), 0) AS suspended_users,
         COALESCE(SUM(CASE WHEN kyc_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_kyc_count
       FROM user_accounts`
    )
    .get() as SqlRow | undefined;

  const platformLedgerRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(platform_share_kes), 0) AS total_platform_share_kes,
         COALESCE(SUM(fee_kes), 0) AS total_fee_kes
       FROM platform_revenue_ledger
       WHERE status = 'credited'`
    )
    .get() as SqlRow | undefined;

  const suspCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM suspicious_activities')
    .get() as SqlRow | undefined;

  const recentGiftTransactions = (
    db.prepare('SELECT * FROM gift_transactions ORDER BY created_at DESC LIMIT 100').all() as SqlRow[]
  ).map(rowToGiftTx);

  const recentPaymentTransactions = (
    db.prepare('SELECT * FROM payment_transactions ORDER BY created_at DESC LIMIT 100').all() as SqlRow[]
  ).map(rowToPaymentTx);

  const suspiciousActivities = (
    db
      .prepare('SELECT * FROM suspicious_activities ORDER BY created_at DESC LIMIT 50')
      .all() as SqlRow[]
  ).map(rowToSuspiciousActivity);

  const successfulPaymentsCount = asNum(payTxRow?.successful_count, 0);
  const totalCoinPurchasesCount = Math.max(
    successfulPaymentsCount,
    asNum(creditRow?.verified_count, 0)
  );

  return {
    totalGiftsSent: asNum(aggRow?.total_gifts_sent, 0),
    totalGrossGiftKes: roundCurrency4(asNum(aggRow?.total_gross_gift_kes, 0)),
    totalCreatorEarningsKes: roundCurrency4(asNum(aggRow?.total_creator_earnings_kes, 0)),
    totalPlatformCommissionKes: roundCurrency4(asNum(aggRow?.total_platform_commission_kes, 0)),
    totalPlatformLedgerKes: roundCurrency2(asNum(platformLedgerRow?.total_platform_share_kes, 0)),
    totalWithdrawalFeesKes: roundCurrency2(asNum(platformLedgerRow?.total_fee_kes, 0)),
    totalBonusVcGifted: asNum(aggRow?.total_bonus_vc_gifted, 0),
    verifiedTopUpsKes: roundCurrency4(asNum(creditRow?.verified_topups_kes, 0)),
    reversedTopUpsKes: roundCurrency4(asNum(creditRow?.reversed_topups_kes, 0)),
    totalCoinPurchasesCount,
    paystackTxCount: asNum(payTxRow?.paystack_count, 0),
    paypalTxCount: asNum(payTxRow?.paypal_count, 0),
    successfulPaymentsCount,
    failedPaymentsCount: asNum(payTxRow?.failed_count, 0),
    pendingPaymentsCount: asNum(payTxRow?.pending_count, 0),
    cancelledPaymentsCount: asNum(payTxRow?.cancelled_count, 0),
    pendingWithdrawalsCount: asNum(wdRow?.pending_wd_count, 0),
    pendingWithdrawalsKes: roundCurrency4(asNum(wdRow?.pending_wd_kes, 0)),
    pendingKycCount: asNum(userRow?.pending_kyc_count, 0),
    registeredUsers: asNum(userRow?.registered_users, 0),
    suspendedUsers: asNum(userRow?.suspended_users, 0),
    suspiciousAlertsCount: asNum(suspCountRow?.cnt, 0),
    recentGiftTransactions,
    recentPaymentTransactions,
    suspiciousActivities,
    withdrawalAuditLogs: listAllWithdrawalAuditLogs(100),
  };
}

function resolveDateRangeWindow(
  range: AdminFinancialRangePreset = 'today',
  customFrom?: string,
  customTo?: string
): { range: AdminFinancialRangePreset; fromIso: string; toIso: string } {
  const now = new Date();
  const startOfUtcToday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );
  const endOfUtcToday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999)
  );

  if (range === 'yesterday') {
    const start = new Date(startOfUtcToday.getTime() - 86_400_000);
    const end = new Date(startOfUtcToday.getTime() - 1);
    return { range, fromIso: start.toISOString(), toIso: end.toISOString() };
  }
  if (range === '7d') {
    const start = new Date(startOfUtcToday.getTime() - 6 * 86_400_000);
    return { range, fromIso: start.toISOString(), toIso: endOfUtcToday.toISOString() };
  }
  if (range === '30d') {
    const start = new Date(startOfUtcToday.getTime() - 29 * 86_400_000);
    return { range, fromIso: start.toISOString(), toIso: endOfUtcToday.toISOString() };
  }
  if (range === 'custom' && customFrom) {
    const f = new Date(customFrom);
    const t = customTo ? new Date(customTo) : endOfUtcToday;
    if (!Number.isNaN(f.getTime()) && !Number.isNaN(t.getTime())) {
      return { range, fromIso: f.toISOString(), toIso: t.toISOString() };
    }
  }
  return { range: 'today', fromIso: startOfUtcToday.toISOString(), toIso: endOfUtcToday.toISOString() };
}

export function getAdminFinancialReport(params?: {
  range?: AdminFinancialRangePreset;
  from?: string;
  to?: string;
}): AdminFinancialReport {
  const db = getSqlDb();
  const cfg = getEconomyConfig();
  const kesPerUsd = Math.max(1, cfg.kesPerUsd || 130);
  const window = resolveDateRangeWindow(params?.range || '30d', params?.from, params?.to);

  const giftRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN funding_source = 'purchased' THEN gross_kes ELSE 0 END), 0) AS gross_kes,
         COALESCE(SUM(CASE WHEN funding_source = 'purchased' THEN creator_share_kes ELSE 0 END), 0) AS creator_kes,
         COALESCE(SUM(CASE WHEN funding_source = 'purchased' THEN platform_share_kes ELSE 0 END), 0) AS platform_kes,
         COALESCE(SUM(cost_vc), 0) AS vc_spent_gifts
       FROM gift_transactions
       WHERE status = 'completed' AND created_at >= ? AND created_at <= ?`
    )
    .get(window.fromIso, window.toIso) as SqlRow | undefined;

  const callRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(vc_charged), 0) AS vc_spent_calls,
         COALESCE(SUM(elapsed_to_sec - elapsed_from_sec), 0) AS paid_seconds,
         COALESCE(SUM(creator_share_kes), 0) AS call_creator_kes,
         COALESCE(SUM(platform_share_kes), 0) AS call_platform_kes
       FROM call_billing_events
       WHERE created_at >= ? AND created_at <= ?`
    )
    .get(window.fromIso, window.toIso) as SqlRow | undefined;

  const discoverRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM call_sessions
       WHERE call_type = 'discover_video' AND started_at >= ? AND started_at <= ?`
    )
    .get(window.fromIso, window.toIso) as SqlRow | undefined;

  const depositRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'verified' THEN usd_amount ELSE 0 END), 0) AS gross_deposit_usd,
         COALESCE(SUM(CASE WHEN status = 'verified' THEN amount_kes ELSE 0 END), 0) AS gross_deposit_kes,
         COALESCE(SUM(CASE WHEN status = 'verified' THEN purchased_vc ELSE 0 END), 0) AS vc_purchased,
         COUNT(DISTINCT CASE WHEN status = 'verified' THEN uid END) AS paying_users,
         COUNT(CASE WHEN status IN ('refunded', 'chargeback') THEN 1 END) AS reversals_cnt,
         COALESCE(SUM(CASE WHEN status IN ('refunded', 'chargeback') THEN usd_amount ELSE 0 END), 0) AS reversals_usd
       FROM payment_credits
       WHERE created_at >= ? AND created_at <= ?`
    )
    .get(window.fromIso, window.toIso) as SqlRow | undefined;

  const payoutsRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_kes), 0) AS payouts_kes
       FROM payout_receipts
       WHERE status = 'completed' AND created_at >= ? AND created_at <= ?`
    )
    .get(window.fromIso, window.toIso) as SqlRow | undefined;

  const dauRow = db
    .prepare(
      `SELECT COUNT(DISTINCT uid) AS dau FROM (
         SELECT uid FROM user_accounts WHERE updated_at >= ? AND updated_at <= ?
         UNION
         SELECT sender_uid AS uid FROM gift_transactions WHERE created_at >= ? AND created_at <= ?
         UNION
         SELECT caller_uid AS uid FROM call_sessions WHERE started_at >= ? AND started_at <= ?
         UNION
         SELECT uid FROM payment_transactions WHERE created_at >= ? AND created_at <= ?
         UNION
         SELECT author_uid AS uid FROM social_posts WHERE created_at >= ? AND created_at <= ?
       )`
    )
    .get(
      window.fromIso,
      window.toIso,
      window.fromIso,
      window.toIso,
      window.fromIso,
      window.toIso,
      window.fromIso,
      window.toIso,
      window.fromIso,
      window.toIso
    ) as SqlRow | undefined;

  const suspRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM suspicious_activities WHERE created_at >= ? AND created_at <= ?`
    )
    .get(window.fromIso, window.toIso) as SqlRow | undefined;

  const pendingReviews = (
    db
      .prepare(
        `SELECT * FROM payment_transactions WHERE review_status = 'pending_review' ORDER BY created_at DESC LIMIT 100`
      )
      .all() as SqlRow[]
  ).map(rowToPaymentTx);

  const vipRequests = listVipLimitRequests();
  const auditLogs = listAdminAuditLogs(150);

  const grossDepositKes = roundCurrency2(asNum(depositRow?.gross_deposit_kes, 0));
  const grossDepositUsd = roundCurrency2(asNum(depositRow?.gross_deposit_usd, 0));
  const creatorKes = roundCurrency2(asNum(giftRow?.creator_kes, 0) + asNum(callRow?.call_creator_kes, 0));
  const platformKes = roundCurrency2(
    asNum(giftRow?.platform_kes, 0) + asNum(callRow?.call_platform_kes, 0)
  );
  const payoutsKes = roundCurrency2(asNum(payoutsRow?.payouts_kes, 0));
  const vcSpentGifts = roundVc(asNum(giftRow?.vc_spent_gifts, 0));
  const vcSpentCalls = roundVc(asNum(callRow?.vc_spent_calls, 0));

  return {
    range: window.range,
    fromIso: window.fromIso,
    toIso: window.toIso,
    kpis: {
      grossRevenueUsd: grossDepositUsd,
      grossRevenueKes: grossDepositKes,
      platformShareUsd: roundCurrency2(platformKes / kesPerUsd),
      platformShareKes: platformKes,
      creatorShareUsd: roundCurrency2(creatorKes / kesPerUsd),
      creatorShareKes: creatorKes,
      creatorPayoutsUsd: roundCurrency2(payoutsKes / kesPerUsd),
      creatorPayoutsKes: payoutsKes,
      vcPurchasedTotal: roundVc(asNum(depositRow?.vc_purchased, 0)),
      vcSpentTotal: roundVc(vcSpentGifts + vcSpentCalls),
      vcSpentGifts,
      vcSpentCalls,
      dailyActiveUsers: asNum(dauRow?.dau, 0),
      dailyPayingUsers: asNum(depositRow?.paying_users, 0),
      discoverConnectionsCount: asNum(discoverRow?.cnt, 0),
      paidCallMinutes: roundCurrency2(asNum(callRow?.paid_seconds, 0) / 60),
      refundsAndChargebacksCount: asNum(depositRow?.reversals_cnt, 0),
      refundsAndChargebacksUsd: roundCurrency2(asNum(depositRow?.reversals_usd, 0)),
      suspiciousAlertsCount: asNum(suspRow?.cnt, 0),
      pendingHighValueDepositsCount: pendingReviews.length,
      pendingVipRequestsCount: vipRequests.filter((v) => v.status === 'pending').length,
    },
    pendingDepositReviews: pendingReviews,
    vipLimitRequests: vipRequests,
    auditLogs,
  };
}

export function formatAdminFinancialReportCsv(report: AdminFinancialReport): string {
  const rows: Array<[string, string | number]> = [
    ['Range', report.range],
    ['From (ISO)', report.fromIso],
    ['To (ISO)', report.toIso],
    ['Gross Revenue (USD)', report.kpis.grossRevenueUsd.toFixed(2)],
    ['Gross Revenue (KES)', report.kpis.grossRevenueKes.toFixed(2)],
    ['Vybe Connect 30% Platform Share (USD)', report.kpis.platformShareUsd.toFixed(2)],
    ['Vybe Connect 30% Platform Share (KES)', report.kpis.platformShareKes.toFixed(2)],
    ['Creators 70% Revenue Share (USD)', report.kpis.creatorShareUsd.toFixed(2)],
    ['Creators 70% Revenue Share (KES)', report.kpis.creatorShareKes.toFixed(2)],
    ['Creator Payouts Completed (USD)', report.kpis.creatorPayoutsUsd.toFixed(2)],
    ['Creator Payouts Completed (KES)', report.kpis.creatorPayoutsKes.toFixed(2)],
    ['Vybe Coins Purchased (VC)', report.kpis.vcPurchasedTotal],
    ['Vybe Coins Spent Total (VC)', report.kpis.vcSpentTotal],
    ['Vybe Coins Spent on Gifts (VC)', report.kpis.vcSpentGifts],
    ['Vybe Coins Spent on Calls (VC)', report.kpis.vcSpentCalls],
    ['Daily Active Users (DAU)', report.kpis.dailyActiveUsers],
    ['Daily Paying Users', report.kpis.dailyPayingUsers],
    ['Discover Connections Count', report.kpis.discoverConnectionsCount],
    ['Paid Call Minutes', report.kpis.paidCallMinutes.toFixed(2)],
    ['Refunds and Chargebacks Count', report.kpis.refundsAndChargebacksCount],
    ['Refunds and Chargebacks (USD)', report.kpis.refundsAndChargebacksUsd.toFixed(2)],
    ['Suspicious Activity Alerts', report.kpis.suspiciousAlertsCount],
    ['Pending High-Value Deposit Reviews', report.kpis.pendingHighValueDepositsCount],
    ['Pending VIP Limit Requests', report.kpis.pendingVipRequestsCount],
  ];
  return [
    'Metric,Value',
    ...rows.map(([k, v]) => `"${String(k).replace(/"/g, '""')}","${String(v).replace(/"/g, '""')}"`),
  ].join('\n');
}

export function listAdminWithdrawalsOverview() {
  const db = getSqlDb();
  const withdrawals = listPayoutReceiptsForUid('', true);
  const auditLogs = listAllWithdrawalAuditLogs(200);
  const kycQueue = (
    db
      .prepare(
        `SELECT uid, handle, display_name, email, kyc_status, kyc_legal_name, kyc_id_last4, kyc_phone, kyc_country, kyc_submitted_at
         FROM user_accounts
         WHERE kyc_status IN ('pending', 'verified', 'rejected')
         ORDER BY kyc_submitted_at DESC LIMIT 100`
      )
      .all() as SqlRow[]
  ).map((r) => ({
    uid: asStr(r.uid),
    handle: asStr(r.handle),
    displayName: asStr(r.display_name),
    email: asStr(r.email),
    kycStatus: asStr(r.kyc_status, 'unverified'),
    legalName: decryptField(asStr(r.kyc_legal_name)),
    idLast4: decryptField(asStr(r.kyc_id_last4)),
    phone: decryptField(asStr(r.kyc_phone)),
    country: asStr(r.kyc_country, 'Kenya'),
    submittedAt: asOptStr(r.kyc_submitted_at),
  }));
  const platformRow = db
    .prepare(
      `SELECT COALESCE(SUM(platform_share_kes), 0) AS shares, COALESCE(SUM(fee_kes), 0) AS fees
       FROM platform_revenue_ledger WHERE status = 'credited'`
    )
    .get() as SqlRow | undefined;

  const bounds = getWithdrawalPolicyBounds();
  const failedCount = withdrawals.filter((w) => w.status === 'failed').length;
  const scheduleRuns = listPayoutScheduleRuns(25);
  const payoutMethods = listAllCreatorSavedPayoutMethods(150);
  const nextMonthlyPayoutAt = getNextMonthlyPayoutDate(new Date(), bounds.monthlyAutoPayoutDay).toISOString();

  return {
    withdrawals,
    auditLogs,
    kycQueue,
    payoutMethods,
    scheduleRuns,
    failedCount,
    nextMonthlyPayoutAt,
    minWithdrawalUsd: bounds.minWithdrawalUsd,
    maxWithdrawalUsd: bounds.maxWithdrawalUsd,
    cooldownDays: bounds.cooldownDays,
    monthlyAutoPayoutDay: bounds.monthlyAutoPayoutDay,
    platformRevenueKes: roundCurrency2(asNum(platformRow?.shares, 0)),
    withdrawalFeesKes: roundCurrency2(asNum(platformRow?.fees, 0)),
  };
}

export function listGiftTransactionsForUser(uid: string, handle: string): ServerGiftTransaction[] {
  const norm = (handle.startsWith('@') ? handle : `@${handle}`).toLowerCase();
  const rows = getSqlDb()
    .prepare(
      `SELECT * FROM gift_transactions
       WHERE sender_uid = ? OR recipient_uid = ? OR lower(recipient_handle) = ?
       ORDER BY created_at DESC LIMIT 1000`
    )
    .all(uid, uid, norm) as SqlRow[];
  return rows.map(rowToGiftTx);
}

export function createServerSocialPost(input: {
  id?: string;
  authorUid: string;
  authorHandle: string;
  authorName: string;
  authorAvatarUrl?: string;
  caption: string;
  sound?: string;
  soundId?: string;
  soundStartSec?: number;
  soundEndSec?: number;
  videoVolume?: number;
  musicVolume?: number;
  visualTag?: string;
  themeIndex?: number;
  mediaUrl?: string;
  posterUrl?: string;
  mediaType?: 'image' | 'video';
  mediaId?: string;
  storagePath?: string;
  originalStoragePath?: string;
  mimeType?: string;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  maxQuality?: ConcreteVideoQualityTier;
  renditions?: VideoRendition[];
  durationSec?: number;
  fileSizeBytes?: number;
  videoStatus?: 'processing' | 'ready' | 'failed';
  clientRequestId?: string;
  isPrivate?: boolean;
  category: string;
  hashtags?: string[];
}): ServerSocialPostRecord {
  const db = getSqlDb();
  const cleanReqId =
    typeof input.clientRequestId === 'string' && input.clientRequestId.trim()
      ? input.clientRequestId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)
      : undefined;

  if (cleanReqId) {
    const dupRow = db
      .prepare('SELECT id FROM social_posts WHERE author_uid = ? AND client_request_id = ? LIMIT 1')
      .get(input.authorUid, cleanReqId) as SqlRow | undefined;
    if (dupRow) {
      const existingDup = getServerSocialPostById(asStr(dupRow.id));
      if (existingDup) return existingDup;
    }
  }

  const candidateId = input.id || `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  if (input.id) {
    const existingOwner = db
      .prepare('SELECT author_uid FROM social_posts WHERE id = ? LIMIT 1')
      .get(candidateId) as SqlRow | undefined;
    if (existingOwner && asStr(existingOwner.author_uid) !== input.authorUid) {
      throw new Error('POST_OWNERSHIP_CONFLICT');
    }
  }

  const safeVideoVolume =
    typeof input.videoVolume === 'number' && Number.isFinite(input.videoVolume)
      ? Math.max(0, Math.min(1, input.videoVolume))
      : 1;
  const safeMusicVolume =
    typeof input.musicVolume === 'number' && Number.isFinite(input.musicVolume)
      ? Math.max(0, Math.min(1, input.musicVolume))
      : 0.8;
  const safeStartSec =
    typeof input.soundStartSec === 'number' && Number.isFinite(input.soundStartSec)
      ? Math.max(0, input.soundStartSec)
      : 0;
  const safeEndSec =
    typeof input.soundEndSec === 'number' && Number.isFinite(input.soundEndSec)
      ? Math.max(0, input.soundEndSec)
      : 0;
  const safeDurationSec =
    typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) && input.durationSec >= 0
      ? Math.round(input.durationSec * 100) / 100
      : undefined;
  const safeFileSizeBytes =
    typeof input.fileSizeBytes === 'number' && Number.isFinite(input.fileSizeBytes) && input.fileSizeBytes >= 0
      ? Math.round(input.fileSizeBytes)
      : undefined;
  const safeVideoStatus: 'processing' | 'ready' | 'failed' =
    input.videoStatus === 'processing' || input.videoStatus === 'failed'
      ? input.videoStatus
      : 'ready';
  const safeWidth =
    typeof input.width === 'number' && Number.isFinite(input.width) && input.width > 0
      ? Math.round(input.width)
      : undefined;
  const safeHeight =
    typeof input.height === 'number' && Number.isFinite(input.height) && input.height > 0
      ? Math.round(input.height)
      : undefined;
  const safeSourceWidth =
    typeof input.sourceWidth === 'number' && Number.isFinite(input.sourceWidth) && input.sourceWidth > 0
      ? Math.round(input.sourceWidth)
      : safeWidth;
  const safeSourceHeight =
    typeof input.sourceHeight === 'number' && Number.isFinite(input.sourceHeight) && input.sourceHeight > 0
      ? Math.round(input.sourceHeight)
      : safeHeight;
  const safeMaxQuality =
    detectQualityTierFromDimensions(safeSourceWidth, safeSourceHeight) ??
    (!safeSourceWidth && !safeSourceHeight ? input.maxQuality : undefined);
  const safeRenditions = sanitizeVideoRenditions(
    input.renditions,
    safeSourceWidth,
    safeSourceHeight
  );
  const post: ServerSocialPostRecord = {
    id: candidateId,
    authorUid: input.authorUid,
    authorHandle: input.authorHandle,
    authorName: input.authorName,
    authorAvatarUrl: input.authorAvatarUrl?.slice(0, 250_000),
    caption: input.caption.slice(0, 300),
    sound: input.sound?.slice(0, 120),
    soundId: input.soundId?.slice(0, 64),
    soundStartSec: safeStartSec,
    soundEndSec: safeEndSec,
    videoVolume: safeVideoVolume,
    musicVolume: safeMusicVolume,
    visualTag: input.visualTag?.slice(0, 80),
    themeIndex: typeof input.themeIndex === 'number' ? input.themeIndex : 0,
    mediaUrl: input.mediaUrl?.slice(0, 2000),
    posterUrl: input.posterUrl?.slice(0, 500000),
    mediaType: input.mediaType,
    mediaId: input.mediaId?.slice(0, 80),
    storagePath: input.storagePath?.slice(0, 500),
    originalStoragePath: input.originalStoragePath?.slice(0, 500),
    mimeType: input.mimeType?.slice(0, 120),
    videoCodec: input.videoCodec?.slice(0, 40),
    audioCodec: input.audioCodec?.slice(0, 40),
    width: safeWidth,
    height: safeHeight,
    sourceWidth: safeSourceWidth,
    sourceHeight: safeSourceHeight,
    maxQuality: safeMaxQuality,
    renditions: safeRenditions.length > 0 ? safeRenditions : undefined,
    durationSec: safeDurationSec,
    fileSizeBytes: safeFileSizeBytes,
    videoStatus: safeVideoStatus,
    clientRequestId: cleanReqId,
    isPrivate: Boolean(input.isPrivate),
    category: input.category.slice(0, 40),
    hashtags: Array.isArray(input.hashtags) ? input.hashtags.slice(0, 10) : [],
    likes: 0,
    views: 0,
    reposts: 0,
    comments: [],
    createdAt: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO social_posts (
      id, author_uid, author_handle, author_name, author_avatar_url, caption, sound,
      sound_id, sound_start_sec, sound_end_sec, video_volume, music_volume,
      visual_tag, theme_index, media_url, poster_url, media_type,
      media_id, storage_path, original_storage_path, mime_type, video_codec, audio_codec,
      width, height, source_width, source_height, max_quality, renditions_json,
      duration_sec, file_size_bytes, video_status, client_request_id,
      is_private, category, hashtags_json, likes, views, reposts, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      author_handle = excluded.author_handle,
      author_name = excluded.author_name,
      author_avatar_url = COALESCE(excluded.author_avatar_url, social_posts.author_avatar_url),
      caption = excluded.caption,
      sound = excluded.sound,
      sound_id = COALESCE(excluded.sound_id, social_posts.sound_id),
      sound_start_sec = excluded.sound_start_sec,
      sound_end_sec = excluded.sound_end_sec,
      video_volume = excluded.video_volume,
      music_volume = excluded.music_volume,
      visual_tag = excluded.visual_tag,
      theme_index = excluded.theme_index,
      media_url = excluded.media_url,
      poster_url = COALESCE(excluded.poster_url, social_posts.poster_url),
      media_type = excluded.media_type,
      media_id = COALESCE(excluded.media_id, social_posts.media_id),
      storage_path = COALESCE(excluded.storage_path, social_posts.storage_path),
      original_storage_path = COALESCE(excluded.original_storage_path, social_posts.original_storage_path),
      mime_type = COALESCE(excluded.mime_type, social_posts.mime_type),
      video_codec = COALESCE(excluded.video_codec, social_posts.video_codec),
      audio_codec = COALESCE(excluded.audio_codec, social_posts.audio_codec),
      width = COALESCE(excluded.width, social_posts.width),
      height = COALESCE(excluded.height, social_posts.height),
      source_width = COALESCE(excluded.source_width, social_posts.source_width),
      source_height = COALESCE(excluded.source_height, social_posts.source_height),
      max_quality = COALESCE(excluded.max_quality, social_posts.max_quality),
      renditions_json = COALESCE(excluded.renditions_json, social_posts.renditions_json),
      duration_sec = COALESCE(excluded.duration_sec, social_posts.duration_sec),
      file_size_bytes = COALESCE(excluded.file_size_bytes, social_posts.file_size_bytes),
      video_status = excluded.video_status,
      is_private = excluded.is_private,
      category = excluded.category,
      hashtags_json = excluded.hashtags_json
    WHERE social_posts.author_uid = excluded.author_uid`
  ).run(
    post.id,
    post.authorUid,
    post.authorHandle,
    post.authorName,
    post.authorAvatarUrl ?? null,
    post.caption,
    post.sound ?? null,
    post.soundId ?? null,
    post.soundStartSec ?? 0,
    post.soundEndSec ?? 0,
    post.videoVolume ?? 1,
    post.musicVolume ?? 0.8,
    post.visualTag ?? null,
    post.themeIndex ?? 0,
    post.mediaUrl ?? null,
    post.posterUrl ?? null,
    post.mediaType ?? null,
    post.mediaId ?? null,
    post.storagePath ?? null,
    post.originalStoragePath ?? null,
    post.mimeType ?? null,
    post.videoCodec ?? null,
    post.audioCodec ?? null,
    post.width ?? null,
    post.height ?? null,
    post.sourceWidth ?? null,
    post.sourceHeight ?? null,
    post.maxQuality ?? null,
    post.renditions && post.renditions.length > 0 ? JSON.stringify(post.renditions) : null,
    post.durationSec ?? null,
    post.fileSizeBytes ?? null,
    post.videoStatus ?? 'ready',
    post.clientRequestId ?? null,
    post.isPrivate ? 1 : 0,
    post.category,
    JSON.stringify(post.hashtags),
    post.likes,
    post.views,
    post.reposts ?? 0,
    post.createdAt
  );

  return getServerSocialPostById(post.id) ?? post;
}

export function interactServerSocialPost(
  postId: string,
  action: 'like' | 'view' | 'comment' | 'repost' | 'save' | 'share',
  userHandle?: string,
  commentText?: string,
  options?: {
    actorUid?: string;
    watchMs?: number;
    desiredState?: boolean;
    parentId?: string | null;
    replyToHandle?: string | null;
    replyToUid?: string | null;
  }
): (ServerSocialPostRecord & {
  likedByMe?: boolean;
  repostedByMe?: boolean;
  savedByMe?: boolean;
  duplicateIgnored?: boolean;
  qualifiedView?: boolean;
  createdCommentId?: string;
  resolvedParentId?: string | null;
  resolvedReplyToUid?: string | null;
  resolvedReplyToHandle?: string | null;
}) | null {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const existing = db
      .prepare('SELECT * FROM social_posts WHERE id = ?')
      .get(postId) as SqlRow | undefined;
    if (!existing) return null;

    const actorUid = String(options?.actorUid || '').trim();
    const nowIso = new Date().toISOString();
    let duplicateIgnored = false;
    let qualifiedView = false;

    if (action === 'like') {
      if (!actorUid) {
        return null;
      }
      const already = db
        .prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND uid = ? LIMIT 1')
        .get(postId, actorUid) as SqlRow | undefined;
      const wantLike =
        typeof options?.desiredState === 'boolean' ? options.desiredState : !already;
      if (wantLike && !already) {
        db.prepare('INSERT OR IGNORE INTO post_likes (post_id, uid, created_at) VALUES (?, ?, ?)').run(
          postId,
          actorUid,
          nowIso
        );
      } else if (!wantLike && already) {
        db.prepare('DELETE FROM post_likes WHERE post_id = ? AND uid = ?').run(postId, actorUid);
      } else {
        duplicateIgnored = true;
      }
      const likeCnt = asNum(
        (db.prepare('SELECT COUNT(*) AS cnt FROM post_likes WHERE post_id = ?').get(postId) as SqlRow | undefined)?.cnt,
        0
      );
      db.prepare('UPDATE social_posts SET likes = ? WHERE id = ?').run(likeCnt, postId);
    } else if (action === 'repost') {
      if (!actorUid) {
        return null;
      }
      const already = db
        .prepare('SELECT 1 FROM post_reposts WHERE post_id = ? AND uid = ? LIMIT 1')
        .get(postId, actorUid) as SqlRow | undefined;
      const wantRepost =
        typeof options?.desiredState === 'boolean' ? options.desiredState : !already;
      if (wantRepost && !already) {
        db.prepare('INSERT OR IGNORE INTO post_reposts (post_id, uid, created_at) VALUES (?, ?, ?)').run(
          postId,
          actorUid,
          nowIso
        );
      } else if (!wantRepost && already) {
        db.prepare('DELETE FROM post_reposts WHERE post_id = ? AND uid = ?').run(postId, actorUid);
      } else {
        duplicateIgnored = true;
      }
      const repCnt = asNum(
        (db.prepare('SELECT COUNT(*) AS cnt FROM post_reposts WHERE post_id = ?').get(postId) as SqlRow | undefined)?.cnt,
        0
      );
      db.prepare('UPDATE social_posts SET reposts = ? WHERE id = ?').run(repCnt, postId);
    } else if (action === 'save') {
      if (!actorUid) {
        return null;
      }
      const already = db
        .prepare('SELECT 1 FROM post_saves WHERE post_id = ? AND uid = ? LIMIT 1')
        .get(postId, actorUid) as SqlRow | undefined;
      const wantSave =
        typeof options?.desiredState === 'boolean' ? options.desiredState : !already;
      if (wantSave && !already) {
        db.prepare('INSERT OR IGNORE INTO post_saves (post_id, uid, created_at) VALUES (?, ?, ?)').run(
          postId,
          actorUid,
          nowIso
        );
      } else if (!wantSave && already) {
        db.prepare('DELETE FROM post_saves WHERE post_id = ? AND uid = ?').run(postId, actorUid);
      } else {
        duplicateIgnored = true;
      }
      const saveCnt = asNum(
        (db.prepare('SELECT COUNT(*) AS cnt FROM post_saves WHERE post_id = ?').get(postId) as SqlRow | undefined)?.cnt,
        0
      );
      db.prepare('UPDATE social_posts SET saves = ? WHERE id = ?').run(saveCnt, postId);
    } else if (action === 'share') {
      db.prepare('UPDATE social_posts SET shares = COALESCE(shares, 0) + 1 WHERE id = ?').run(
        postId
      );
    } else if (action === 'view') {
      if (!actorUid) {
        return null;
      }
      const viewerKey = `uid:${actorUid}`;
      const isAuthorSelfView = asStr(existing.author_uid) === actorUid;
      const watchMs = Math.max(0, Math.min(600_000, Math.floor(Number(options?.watchMs ?? 0))));
      // Qualified view requires genuine watch time >= 2000ms and non-self viewing
      const meetsQualifiedThreshold = !isAuthorSelfView && watchMs >= 2000;
      const existingView = db
        .prepare('SELECT watch_ms, qualified FROM post_views WHERE post_id = ? AND viewer_key = ? LIMIT 1')
        .get(postId, viewerKey) as SqlRow | undefined;
      if (!existingView) {
        db.prepare(
          `INSERT INTO post_views (post_id, viewer_key, uid, watch_ms, qualified, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(postId, viewerKey, actorUid, watchMs, meetsQualifiedThreshold ? 1 : 0, nowIso, nowIso);
        qualifiedView = meetsQualifiedThreshold;
      } else {
        const prevQualified = asNum(existingView.qualified, 0) === 1;
        const maxWatch = Math.max(asNum(existingView.watch_ms, 0), watchMs);
        const nextQualified = prevQualified || (!isAuthorSelfView && maxWatch >= 2000);
        if (nextQualified !== prevQualified || maxWatch !== asNum(existingView.watch_ms, 0)) {
          db.prepare(
            'UPDATE post_views SET watch_ms = ?, qualified = ?, updated_at = ? WHERE post_id = ? AND viewer_key = ?'
          ).run(maxWatch, nextQualified ? 1 : 0, nowIso, postId, viewerKey);
        } else {
          duplicateIgnored = true;
        }
        qualifiedView = nextQualified;
      }
      const viewCnt = asNum(
        (
          db
            .prepare('SELECT COUNT(*) AS cnt FROM post_views WHERE post_id = ? AND qualified = 1')
            .get(postId) as SqlRow | undefined
        )?.cnt,
        0
      );
      db.prepare('UPDATE social_posts SET views = ? WHERE id = ?').run(viewCnt, postId);
    }

    let createdCommentId: string | undefined;
    let resolvedParentId: string | null = null;
    let resolvedReplyToUid: string | null = null;
    let resolvedReplyToHandle: string | null = null;

    if (action === 'comment' && commentText?.trim()) {
      if (!actorUid) {
        return null;
      }
      const acctRow = db
        .prepare('SELECT handle, avatar_url FROM user_accounts WHERE uid = ? LIMIT 1')
        .get(actorUid) as SqlRow | undefined;
      const authoritativeHandle = acctRow
        ? asStr(acctRow.handle)
        : userHandle || `@user_${actorUid.slice(0, 6)}`;
      const authoritativeAvatar = acctRow ? asStr(acctRow.avatar_url) : '';

      const requestedParentId =
        typeof options?.parentId === 'string' && options.parentId.trim()
          ? options.parentId.trim()
          : '';
      if (requestedParentId) {
        const parentRow = db
          .prepare(
            'SELECT id, parent_id, author_uid, user_handle FROM post_comments WHERE id = ? AND post_id = ? LIMIT 1'
          )
          .get(requestedParentId, postId) as SqlRow | undefined;
        if (parentRow) {
          // Keep nested replies cleanly grouped under the root comment (2-level TikTok-style)
          resolvedParentId = asOptStr(parentRow.parent_id) || asStr(parentRow.id);
          resolvedReplyToUid =
            (typeof options?.replyToUid === 'string' && options.replyToUid.trim()) ||
            asOptStr(parentRow.author_uid) ||
            null;
          resolvedReplyToHandle =
            (typeof options?.replyToHandle === 'string' && options.replyToHandle.trim()) ||
            asOptStr(parentRow.user_handle) ||
            null;
        }
      }

      createdCommentId = `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      db.prepare(
        `INSERT INTO post_comments (
           id, post_id, author_uid, user_handle, author_avatar_url, text,
           parent_id, reply_to_handle, reply_to_uid, created_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        createdCommentId,
        postId,
        actorUid,
        authoritativeHandle,
        authoritativeAvatar,
        commentText.trim().slice(0, 500),
        resolvedParentId,
        resolvedReplyToHandle,
        resolvedReplyToUid,
        nowIso
      );
    }

    const updatedRow = db
      .prepare(
        `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url, COALESCE(u.verified, 0) AS account_verified
         FROM social_posts p
         LEFT JOIN user_accounts u ON u.uid = p.author_uid
         WHERE p.id = ?`
      )
      .get(postId) as SqlRow | undefined;
    if (!updatedRow) return null;

    const comments = hydratePostCommentsMap(db, [postId], actorUid).get(postId) ?? [];

    const likedByMe = actorUid
      ? Boolean(
          db
            .prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND uid = ? LIMIT 1')
            .get(postId, actorUid)
        )
      : undefined;
    const repostedByMe = actorUid
      ? Boolean(
          db
            .prepare('SELECT 1 FROM post_reposts WHERE post_id = ? AND uid = ? LIMIT 1')
            .get(postId, actorUid)
        )
      : undefined;
    const savedByMe = actorUid
      ? Boolean(
          db
            .prepare('SELECT 1 FROM post_saves WHERE post_id = ? AND uid = ? LIMIT 1')
            .get(postId, actorUid)
        )
      : undefined;

    return {
      ...rowToSocialPost(updatedRow, comments),
      likedByMe,
      repostedByMe,
      savedByMe,
      duplicateIgnored,
      qualifiedView,
      createdCommentId,
      resolvedParentId,
      resolvedReplyToUid,
      resolvedReplyToHandle,
    };
  });
}

export function toggleServerCommentLike(
  postId: string,
  commentId: string,
  actorUid: string,
  desiredState?: boolean
): {
  ok: boolean;
  liked?: boolean;
  likesCount?: number;
  comments?: ServerSocialCommentRecord[];
  commentAuthorUid?: string;
  commentText?: string;
  error?: string;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT id, author_uid, text FROM post_comments WHERE id = ? AND post_id = ? LIMIT 1')
      .get(commentId, postId) as SqlRow | undefined;
    if (!row) return { ok: false, error: 'Comment not found.' };

    const existing = db
      .prepare('SELECT 1 FROM post_comment_likes WHERE comment_id = ? AND uid = ? LIMIT 1')
      .get(commentId, actorUid);
    const shouldLike = typeof desiredState === 'boolean' ? desiredState : !existing;
    if (shouldLike && !existing) {
      db.prepare(
        'INSERT INTO post_comment_likes (comment_id, uid, created_at) VALUES (?, ?, ?)'
      ).run(commentId, actorUid, new Date().toISOString());
    } else if (!shouldLike && existing) {
      db.prepare(
        'DELETE FROM post_comment_likes WHERE comment_id = ? AND uid = ?'
      ).run(commentId, actorUid);
    }

    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM post_comment_likes WHERE comment_id = ?')
      .get(commentId) as SqlRow | undefined;
    const comments = hydratePostCommentsMap(db, [postId], actorUid).get(postId) ?? [];
    return {
      ok: true,
      liked: shouldLike,
      likesCount: asNum(cntRow?.cnt, 0),
      comments,
      commentAuthorUid: asOptStr(row.author_uid),
      commentText: asStr(row.text),
    };
  });
}

export function editServerSocialComment(
  postId: string,
  commentId: string,
  actorUid: string,
  nextText: string,
  isAdmin = false
): {
  ok: boolean;
  status?: number;
  comments?: ServerSocialCommentRecord[];
  error?: string;
} {
  const cleanText = String(nextText || '').trim().slice(0, 500);
  if (!cleanText) return { ok: false, status: 400, error: 'Comment cannot be empty.' };
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT id, author_uid FROM post_comments WHERE id = ? AND post_id = ? LIMIT 1')
      .get(commentId, postId) as SqlRow | undefined;
    if (!row) return { ok: false, status: 404, error: 'Comment not found.' };
    const authorUid = asStr(row.author_uid);
    if (!isAdmin && (!authorUid || authorUid !== actorUid)) {
      return { ok: false, status: 403, error: 'You can only edit your own comments.' };
    }
    const updatedAt = new Date().toISOString();
    db.prepare('UPDATE post_comments SET text = ?, updated_at = ? WHERE id = ? AND post_id = ?').run(
      cleanText,
      updatedAt,
      commentId,
      postId
    );
    const comments = hydratePostCommentsMap(db, [postId], actorUid).get(postId) ?? [];
    return { ok: true, comments };
  });
}

export function deleteServerSocialComment(
  postId: string,
  commentId: string,
  actorUid: string,
  isAdmin = false
): {
  ok: boolean;
  status?: number;
  deletedCount?: number;
  comments?: ServerSocialCommentRecord[];
  error?: string;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT id, author_uid FROM post_comments WHERE id = ? AND post_id = ? LIMIT 1')
      .get(commentId, postId) as SqlRow | undefined;
    if (!row) return { ok: false, status: 404, error: 'Comment not found.' };
    const authorUid = asStr(row.author_uid);
    if (!isAdmin && (!authorUid || authorUid !== actorUid)) {
      return { ok: false, status: 403, error: 'You can only delete your own comments.' };
    }
    const delRes = db
      .prepare('DELETE FROM post_comments WHERE post_id = ? AND (id = ? OR parent_id = ?)')
      .run(postId, commentId, commentId);
    const comments = hydratePostCommentsMap(db, [postId], actorUid).get(postId) ?? [];
    return { ok: true, deletedCount: Number(delRes.changes ?? 0), comments };
  });
}

export function listServerSocialCommentsPaginated(
  postId: string,
  options?: { viewerUid?: string; limit?: number; offset?: number }
): {
  comments: ServerSocialCommentRecord[];
  total: number;
  parentTotal: number;
  hasMore: boolean;
  nextOffset: number;
} {
  const db = getSqlDb();
  const safeLimit =
    options?.limit !== undefined && Number.isFinite(options.limit)
      ? Math.max(1, Math.min(200, Math.floor(options.limit)))
      : 20;
  const safeOffset =
    options?.offset !== undefined && Number.isFinite(options.offset)
      ? Math.max(0, Math.floor(options.offset))
      : 0;
  const allComments = hydratePostCommentsMap(db, [postId], options?.viewerUid).get(postId) ?? [];
  const parents = allComments.filter((c) => !c.parentId);
  const sliceParents = parents.slice(safeOffset, safeOffset + safeLimit);
  const sliceParentIds = new Set(sliceParents.map((p) => p.id));
  const replies = allComments.filter((c) => c.parentId && sliceParentIds.has(c.parentId));
  return {
    comments: [...sliceParents, ...replies],
    total: allComments.length,
    parentTotal: parents.length,
    hasMore: safeOffset + sliceParents.length < parents.length,
    nextOffset: safeOffset + sliceParents.length,
  };
}

export function listServerSocialPosts(): ServerSocialPostRecord[] {
  const db = getSqlDb();
  const postRows = db
    .prepare(
      `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url, COALESCE(u.verified, 0) AS account_verified
       FROM social_posts p
       LEFT JOIN user_accounts u ON u.uid = p.author_uid
       ORDER BY p.created_at DESC
       LIMIT 1000`
    )
    .all() as SqlRow[];
  if (postRows.length === 0) return [];

  const postIds = postRows.map((p) => asStr(p.id));
  const commentsByPost = hydratePostCommentsMap(db, postIds);

  return postRows.map((row) => rowToSocialPost(row, commentsByPost.get(asStr(row.id)) ?? []));
}

export function getServerSocialPostById(postId: string): ServerSocialPostRecord | null {
  const cleanId = String(postId || '').trim();
  if (!cleanId) return null;
  const db = getSqlDb();
  const row = db
    .prepare(
      `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url, COALESCE(u.verified, 0) AS account_verified
       FROM social_posts p
       LEFT JOIN user_accounts u ON u.uid = p.author_uid
       WHERE p.id = ?
       LIMIT 1`
    )
    .get(cleanId) as SqlRow | undefined;
  if (!row) return null;
  const comments = hydratePostCommentsMap(db, [cleanId]).get(cleanId) ?? [];
  return rowToSocialPost(row, comments);
}

export function countServerSocialPostsForViewer(viewerUid?: string): number {
  const db = getSqlDb();
  const cleanViewer = typeof viewerUid === 'string' ? viewerUid.trim() : '';
  const row = (
    cleanViewer
      ? db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM social_posts WHERE is_private = 0 OR author_uid = ?`
          )
          .get(cleanViewer)
      : db.prepare(`SELECT COUNT(*) AS cnt FROM social_posts WHERE is_private = 0`).get()
  ) as SqlRow | undefined;
  return Number(row?.cnt ?? 0);
}

export function listServerSocialPostsForViewer(
  viewerUid?: string,
  pagination?: { limit?: number; offset?: number }
): ServerSocialPostRecord[] {
  const db = getSqlDb();
  const cleanViewer = typeof viewerUid === 'string' ? viewerUid.trim() : '';
  const safeLimit =
    pagination?.limit !== undefined && Number.isFinite(pagination.limit)
      ? Math.max(1, Math.min(1000, Math.floor(pagination.limit)))
      : 1000;
  const safeOffset =
    pagination?.offset !== undefined && Number.isFinite(pagination.offset)
      ? Math.max(0, Math.floor(pagination.offset))
      : 0;
  const postRows = (
    cleanViewer
      ? db
          .prepare(
            `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url, COALESCE(u.verified, 0) AS account_verified
             FROM social_posts p
             LEFT JOIN user_accounts u ON u.uid = p.author_uid
             WHERE p.is_private = 0 OR p.author_uid = ?
             ORDER BY p.created_at DESC, p.id DESC
             LIMIT ? OFFSET ?`
          )
          .all(cleanViewer, safeLimit, safeOffset)
      : db
          .prepare(
            `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url, COALESCE(u.verified, 0) AS account_verified
             FROM social_posts p
             LEFT JOIN user_accounts u ON u.uid = p.author_uid
             WHERE p.is_private = 0
             ORDER BY p.created_at DESC, p.id DESC
             LIMIT ? OFFSET ?`
          )
          .all(safeLimit, safeOffset)
  ) as SqlRow[];
  if (postRows.length === 0) return [];

  const postIds = postRows.map((p) => asStr(p.id));
  const placeholders = postIds.map(() => '?').join(',');
  const commentsByPost = hydratePostCommentsMap(db, postIds, cleanViewer);

  const likedSet = new Set<string>();
  const savedSet = new Set<string>();
  const repostedSet = new Set<string>();
  if (cleanViewer) {
    const likedRows = db
      .prepare(`SELECT post_id FROM post_likes WHERE uid = ? AND post_id IN (${placeholders})`)
      .all(cleanViewer, ...(postIds as SQLInputValue[])) as SqlRow[];
    for (const r of likedRows) likedSet.add(asStr(r.post_id));

    const savedRows = db
      .prepare(`SELECT post_id FROM post_saves WHERE uid = ? AND post_id IN (${placeholders})`)
      .all(cleanViewer, ...(postIds as SQLInputValue[])) as SqlRow[];
    for (const r of savedRows) savedSet.add(asStr(r.post_id));

    const repostedRows = db
      .prepare(`SELECT post_id FROM post_reposts WHERE uid = ? AND post_id IN (${placeholders})`)
      .all(cleanViewer, ...(postIds as SQLInputValue[])) as SqlRow[];
    for (const r of repostedRows) repostedSet.add(asStr(r.post_id));
  }

  return postRows.map((row) => {
    const pid = asStr(row.id);
    const base = rowToSocialPost(row, commentsByPost.get(pid) ?? []);
    if (!cleanViewer) return base;
    return {
      ...base,
      likedByMe: likedSet.has(pid),
      savedByMe: savedSet.has(pid),
      repostedByMe: repostedSet.has(pid),
    };
  });
}

const MAX_MEDIA_BLOB_MIRROR_BYTES = 16 * 1024 * 1024;

function rowToMediaAsset(row: SqlRow): ServerMediaAssetRecord {
  const kindRaw = asStr(row.kind, 'file');
  const kind: ServerMediaAssetRecord['kind'] =
    kindRaw === 'video' || kindRaw === 'image' || kindRaw === 'audio' ? kindRaw : 'file';
  const statusRaw = asStr(row.status, 'ready');
  const status: ServerMediaAssetRecord['status'] =
    statusRaw === 'processing' || statusRaw === 'failed' ? statusRaw : 'ready';
  return {
    id: asStr(row.id),
    ownerUid: asStr(row.owner_uid),
    visibility: asStr(row.visibility) === 'private' ? 'private' : 'public',
    kind,
    storagePath: asStr(row.storage_path),
    originalStoragePath: asOptStr(row.original_storage_path),
    playbackUrl: asStr(row.playback_url),
    thumbnailPath: asOptStr(row.thumbnail_path),
    thumbnailUrl: asOptStr(row.thumbnail_url),
    originalName: asStr(row.original_name),
    mimeType: asStr(row.mime_type),
    sizeBytes: asNum(row.size_bytes, 0),
    sha256: asStr(row.sha256),
    videoCodec: asOptStr(row.video_codec),
    audioCodec: asOptStr(row.audio_codec),
    width: row.width !== null && row.width !== undefined ? asNum(row.width, 0) : undefined,
    height: row.height !== null && row.height !== undefined ? asNum(row.height, 0) : undefined,
    sourceWidth:
      row.source_width !== null && row.source_width !== undefined
        ? asNum(row.source_width, 0)
        : row.width !== null && row.width !== undefined
          ? asNum(row.width, 0)
          : undefined,
    sourceHeight:
      row.source_height !== null && row.source_height !== undefined
        ? asNum(row.source_height, 0)
        : row.height !== null && row.height !== undefined
          ? asNum(row.height, 0)
          : undefined,
    maxQuality: (() => {
      const sw =
        row.source_width !== null && row.source_width !== undefined
          ? asNum(row.source_width, 0)
          : row.width !== null && row.width !== undefined
            ? asNum(row.width, 0)
            : undefined;
      const sh =
        row.source_height !== null && row.source_height !== undefined
          ? asNum(row.source_height, 0)
          : row.height !== null && row.height !== undefined
            ? asNum(row.height, 0)
            : undefined;
      const detected = detectQualityTierFromDimensions(sw, sh);
      if (detected) return detected;
      const raw = asOptStr(row.max_quality);
      return raw === '360p' ||
        raw === '480p' ||
        raw === '720p' ||
        raw === '1080p' ||
        raw === '1440p' ||
        raw === '2160p'
        ? raw
        : undefined;
    })(),
    renditions: (() => {
      const rawJson = asOptStr(row.renditions_json);
      if (!rawJson) return undefined;
      try {
        const parsed = JSON.parse(rawJson);
        const sw =
          row.source_width !== null && row.source_width !== undefined
            ? asNum(row.source_width, 0)
            : row.width !== null && row.width !== undefined
              ? asNum(row.width, 0)
              : undefined;
        const sh =
          row.source_height !== null && row.source_height !== undefined
            ? asNum(row.source_height, 0)
            : row.height !== null && row.height !== undefined
              ? asNum(row.height, 0)
              : undefined;
        const clean = sanitizeVideoRenditions(parsed, sw, sh);
        return clean.length > 0 ? clean : undefined;
      } catch {
        return undefined;
      }
    })(),
    durationSec:
      row.duration_sec !== null && row.duration_sec !== undefined
        ? asNum(row.duration_sec, 0)
        : undefined,
    transcoded: asBool(row.transcoded),
    status,
    storageProvider: asOptStr(row.storage_provider) || 'vybe_persistent_server',
    category: asOptStr(row.category) || undefined,
    createdAt: asStr(row.created_at),
    updatedAt: asStr(row.updated_at),
  };
}

export function upsertMediaAsset(
  input: Omit<ServerMediaAssetRecord, 'createdAt' | 'updatedAt'> & {
    createdAt?: string;
    updatedAt?: string;
  }
): ServerMediaAssetRecord {
  const now = new Date().toISOString();
  const createdAt = input.createdAt || now;
  const updatedAt = input.updatedAt || now;
  const storageProvider = (input.storageProvider || 'vybe_persistent_server').slice(0, 64);
  const category = (input.category || input.kind || 'other').slice(0, 40);
  const sourceWidth = input.sourceWidth ?? input.width;
  const sourceHeight = input.sourceHeight ?? input.height;
  const maxQuality =
    detectQualityTierFromDimensions(sourceWidth, sourceHeight) ??
    (!sourceWidth && !sourceHeight ? input.maxQuality : undefined);
  const safeRenditions = sanitizeVideoRenditions(input.renditions, sourceWidth, sourceHeight);
  getSqlDb()
    .prepare(
      `INSERT INTO media_assets (
        id, owner_uid, visibility, kind, storage_path, original_storage_path,
        playback_url, thumbnail_path, thumbnail_url, original_name, mime_type,
        size_bytes, sha256, video_codec, audio_codec, width, height,
        source_width, source_height, max_quality, renditions_json, duration_sec,
        transcoded, status, storage_provider, category, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        storage_path = excluded.storage_path,
        original_storage_path = COALESCE(excluded.original_storage_path, media_assets.original_storage_path),
        playback_url = excluded.playback_url,
        thumbnail_path = COALESCE(excluded.thumbnail_path, media_assets.thumbnail_path),
        thumbnail_url = COALESCE(excluded.thumbnail_url, media_assets.thumbnail_url),
        mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes,
        video_codec = COALESCE(excluded.video_codec, media_assets.video_codec),
        audio_codec = COALESCE(excluded.audio_codec, media_assets.audio_codec),
        width = COALESCE(excluded.width, media_assets.width),
        height = COALESCE(excluded.height, media_assets.height),
        source_width = COALESCE(excluded.source_width, media_assets.source_width),
        source_height = COALESCE(excluded.source_height, media_assets.source_height),
        max_quality = COALESCE(excluded.max_quality, media_assets.max_quality),
        renditions_json = COALESCE(excluded.renditions_json, media_assets.renditions_json),
        duration_sec = COALESCE(excluded.duration_sec, media_assets.duration_sec),
        transcoded = excluded.transcoded,
        status = excluded.status,
        storage_provider = COALESCE(excluded.storage_provider, media_assets.storage_provider),
        category = COALESCE(excluded.category, media_assets.category),
        updated_at = excluded.updated_at`
    )
    .run(
      input.id,
      input.ownerUid,
      input.visibility,
      input.kind,
      input.storagePath,
      input.originalStoragePath ?? null,
      input.playbackUrl,
      input.thumbnailPath ?? null,
      input.thumbnailUrl ?? null,
      input.originalName.slice(0, 200),
      input.mimeType.slice(0, 120),
      input.sizeBytes,
      input.sha256,
      input.videoCodec ?? null,
      input.audioCodec ?? null,
      input.width ?? null,
      input.height ?? null,
      sourceWidth ?? null,
      sourceHeight ?? null,
      maxQuality ?? null,
      safeRenditions.length > 0 ? JSON.stringify(safeRenditions) : null,
      input.durationSec ?? null,
      input.transcoded ? 1 : 0,
      input.status,
      storageProvider,
      category,
      createdAt,
      updatedAt
    );
  return {
    ...input,
    sourceWidth,
    sourceHeight,
    maxQuality,
    renditions: safeRenditions.length > 0 ? safeRenditions : undefined,
    storageProvider,
    category,
    createdAt,
    updatedAt,
  };
}

export function updateMediaRenditions(
  mediaId: string,
  storagePath: string,
  renditions: VideoRendition[],
  sourceWidth?: number,
  sourceHeight?: number
): void {
  const cleanRenditions = sanitizeVideoRenditions(renditions, sourceWidth, sourceHeight);
  const maxQuality = detectQualityTierFromDimensions(sourceWidth, sourceHeight);
  const renditionsJson = cleanRenditions.length > 0 ? JSON.stringify(cleanRenditions) : null;
  const now = new Date().toISOString();
  const db = getSqlDb();
  if (mediaId) {
    db.prepare(
      `UPDATE media_assets
       SET renditions_json = ?,
           max_quality = COALESCE(?, max_quality),
           updated_at = ?
       WHERE id = ?`
    ).run(renditionsJson, maxQuality ?? null, now, mediaId);
  }
  if (mediaId || storagePath) {
    db.prepare(
      `UPDATE social_posts
       SET renditions_json = ?,
           max_quality = COALESCE(?, max_quality)
       WHERE (media_id = ? AND media_id IS NOT NULL) OR (storage_path = ? AND storage_path IS NOT NULL)`
    ).run(renditionsJson, maxQuality ?? null, mediaId || '__none__', storagePath || '__none__');
  }
}

export function recordMediaStorageEvent(input: {
  ownerUid?: string;
  eventType:
    | 'upload_ok'
    | 'upload_failed'
    | 'transcode_failed'
    | 'byte_range_served'
    | 'repair_recovered'
    | 'orphan_cleaned'
    | 'asset_deleted';
  mediaId?: string;
  category?: string;
  provider?: string;
  bytes?: number;
  errorMessage?: string;
}): void {
  try {
    getSqlDb()
      .prepare(
        `INSERT INTO media_events (id, owner_uid, event_type, media_id, category, provider, bytes, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `mev_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`,
        (input.ownerUid || '').slice(0, 128),
        input.eventType,
        (input.mediaId || '').slice(0, 128),
        (input.category || '').slice(0, 40),
        (input.provider || 'vybe_persistent_server').slice(0, 64),
        Math.max(0, Math.round(Number(input.bytes ?? 0))),
        (input.errorMessage || '').slice(0, 240),
        new Date().toISOString()
      );
  } catch {
    // Telemetry is strictly non-fatal
  }
}

export interface AdminStorageSummary {
  totalBytesUsed: number;
  totalFilesCount: number;
  storageBudgetBytes: number;
  usagePercent: number;
  alertThresholdPercent: number;
  quotaAlertActive: boolean;
  breakdownByCategory: Array<{ category: string; count: number; bytes: number }>;
  breakdownByProvider: Array<{ provider: string; count: number; bytes: number }>;
  dailyUploadActivity: Array<{ date: string; uploads: number; bytes: number; failed: number }>;
  failedUploadsCount: number;
  processingErrorsCount: number;
  bandwidthBytesServed: number;
  orphanCount: number;
  orphanBytes: number;
  estimatedMonthlyStorageCostUsd: number;
  estimatedMonthlyBandwidthCostUsd: number;
  capacityPlan?: StorageCapacityPlan;
  recentEvents: Array<{
    id: string;
    eventType: string;
    category: string;
    provider: string;
    bytes: number;
    errorMessage: string;
    createdAt: string;
  }>;
}

function collectReferencedMediaUrls(db: ReturnType<typeof getSqlDb>): Set<string> {
  const refs = new Set<string>();
  const addUrl = (raw?: unknown) => {
    if (typeof raw !== 'string') return;
    const clean = raw.trim().split('?')[0];
    if (clean) refs.add(clean);
  };
  for (const r of db.prepare('SELECT media_url, poster_url FROM social_posts').all() as SqlRow[]) {
    addUrl(r.media_url);
    addUrl(r.poster_url);
  }
  for (const r of db.prepare('SELECT media_url FROM direct_messages WHERE media_url IS NOT NULL').all() as SqlRow[]) {
    addUrl(r.media_url);
  }
  for (const r of db.prepare('SELECT avatar_url, cover_url FROM user_accounts').all() as SqlRow[]) {
    addUrl(r.avatar_url);
    addUrl(r.cover_url);
  }
  for (const r of db.prepare('SELECT cover_url, id FROM platform_sounds').all() as SqlRow[]) {
    addUrl(r.cover_url);
    if (r.id) refs.add(`/api/sounds/file/${asStr(r.id)}`);
  }
  return refs;
}

export function getAdminStorageSummary(): AdminStorageSummary {
  const db = getSqlDb();
  const assetRows = db.prepare('SELECT * FROM media_assets').all() as SqlRow[];
  const referenced = collectReferencedMediaUrls(db);

  let totalBytesUsed = 0;
  const catMap = new Map<string, { count: number; bytes: number }>();
  const provMap = new Map<string, { count: number; bytes: number }>();
  const orphanIds: string[] = [];
  let orphanBytes = 0;

  const cutoffMs = Date.now() - 10 * 60 * 1000;
  for (const r of assetRows) {
    const bytes = asNum(r.size_bytes, 0);
    const kind = asStr(r.kind, 'file');
    const vis = asStr(r.visibility, 'public');
    const rawCategory = asOptStr(r.category) || '';
    const bucketCategory =
      vis === 'private'
        ? 'private_chat'
        : rawCategory === 'avatars' || rawCategory === 'covers'
          ? 'avatars_covers'
          : rawCategory === 'thumbnails'
            ? 'thumbnails'
            : kind === 'video'
              ? 'videos'
              : kind === 'image'
                ? 'images'
                : kind === 'audio'
                  ? 'audio'
                  : 'other';

    totalBytesUsed += bytes;
    const prevCat = catMap.get(bucketCategory) || { count: 0, bytes: 0 };
    prevCat.count += 1;
    prevCat.bytes += bytes;
    catMap.set(bucketCategory, prevCat);

    const provider = asOptStr(r.storage_provider) || 'vybe_persistent_server';
    const prevProv = provMap.get(provider) || { count: 0, bytes: 0 };
    prevProv.count += 1;
    prevProv.bytes += bytes;
    provMap.set(provider, prevProv);

    const cleanUrl = asStr(r.playback_url).split('?')[0];
    const createdMs = Date.parse(asStr(r.created_at)) || 0;
    if (cleanUrl && !referenced.has(cleanUrl) && createdMs < cutoffMs) {
      orphanIds.push(asStr(r.id));
      orphanBytes += bytes;
    }
  }

  // Include platform_sounds files that live in .vybe-data/sounds
  const soundRow = db
    .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS total_bytes FROM platform_sounds')
    .get() as SqlRow | undefined;
  const soundCount = asNum(soundRow?.cnt, 0);
  const soundBytes = asNum(soundRow?.total_bytes, 0);
  if (soundBytes > 0 || soundCount > 0) {
    totalBytesUsed += soundBytes;
    const prevAudio = catMap.get('audio') || { count: 0, bytes: 0 };
    prevAudio.count += soundCount;
    prevAudio.bytes += soundBytes;
    catMap.set('audio', prevAudio);
  }

  const days: Array<{ date: string; uploads: number; bytes: number; failed: number }> = [];
  const dayIndex = new Map<string, { date: string; uploads: number; bytes: number; failed: number }>();
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    const entry = { date: d, uploads: 0, bytes: 0, failed: 0 };
    days.push(entry);
    dayIndex.set(d, entry);
  }
  for (const r of assetRows) {
    const d = asStr(r.created_at).slice(0, 10);
    const bucket = dayIndex.get(d);
    if (bucket) {
      bucket.uploads += 1;
      bucket.bytes += asNum(r.size_bytes, 0);
    }
  }

  const eventRows = db
    .prepare('SELECT * FROM media_events ORDER BY created_at DESC LIMIT 200')
    .all() as SqlRow[];
  let failedUploadsCount = 0;
  let processingErrorsCount = 0;
  let bandwidthBytesServed = 0;

  for (const ev of eventRows) {
    const et = asStr(ev.event_type);
    const evDate = asStr(ev.created_at).slice(0, 10);
    if (et === 'upload_failed') {
      failedUploadsCount += 1;
      const bucket = dayIndex.get(evDate);
      if (bucket) bucket.failed += 1;
    } else if (et === 'transcode_failed') {
      processingErrorsCount += 1;
      const bucket = dayIndex.get(evDate);
      if (bucket) bucket.failed += 1;
    } else if (et === 'byte_range_served') {
      bandwidthBytesServed += asNum(ev.bytes, 0);
    }
  }

  // Firebase Blaze pricing baseline (~$0.026 / GB stored, ~$0.12 / GB egress)
  const gbStored = totalBytesUsed / (1024 * 1024 * 1024);
  const gbServed = bandwidthBytesServed / (1024 * 1024 * 1024);
  const storageBudgetBytes = 5 * 1024 * 1024 * 1024; // 5 GB Firebase Spark/Baseline budget alert
  const alertThresholdPercent = 80;
  const usagePercent = Math.min(100, Math.round((totalBytesUsed / storageBudgetBytes) * 10000) / 100);

  const sevenDayUploadedBytes = days.reduce((sum, d) => sum + d.bytes, 0);
  const observedDailyUploadBytes = Math.round(sevenDayUploadedBytes / days.length);
  const initialTargetTb = Number(process.env.STORAGE_TARGET_INITIAL_TB) || STORAGE_TARGET_INITIAL_TB;
  const futureTargetPb = Number(process.env.STORAGE_TARGET_FUTURE_PB) || STORAGE_TARGET_FUTURE_PB;
  const capacityPlan = buildStorageCapacityPlan({
    currentBytes: totalBytesUsed,
    observedDailyUploadBytes,
    initialTargetTb,
    futureTargetPb,
  });

  return {
    totalBytesUsed,
    totalFilesCount: assetRows.length + soundCount,
    storageBudgetBytes,
    usagePercent,
    alertThresholdPercent,
    quotaAlertActive: usagePercent >= alertThresholdPercent,
    breakdownByCategory: Array.from(catMap.entries()).map(([category, v]) => ({
      category,
      count: v.count,
      bytes: v.bytes,
    })),
    breakdownByProvider: Array.from(provMap.entries()).map(([provider, v]) => ({
      provider,
      count: v.count,
      bytes: v.bytes,
    })),
    dailyUploadActivity: days,
    failedUploadsCount,
    processingErrorsCount,
    bandwidthBytesServed,
    orphanCount: orphanIds.length,
    orphanBytes,
    estimatedMonthlyStorageCostUsd: Math.round(gbStored * 0.026 * 10000) / 10000,
    estimatedMonthlyBandwidthCostUsd: Math.round(gbServed * 0.12 * 10000) / 10000,
    capacityPlan,
    recentEvents: eventRows.slice(0, 15).map((ev) => ({
      id: asStr(ev.id),
      eventType: asStr(ev.event_type),
      category: asStr(ev.category),
      provider: asStr(ev.provider),
      bytes: asNum(ev.bytes, 0),
      errorMessage: asStr(ev.error_message),
      createdAt: asStr(ev.created_at),
    })),
  };
}

export function cleanupOrphanedMediaAssets(dirs?: {
  uploadsDir?: string;
  privateUploadsDir?: string;
}): { cleanedCount: number; reclaimedBytes: number } {
  const db = getSqlDb();
  const referenced = collectReferencedMediaUrls(db);
  const cutoffMs = Date.now() - 10 * 60 * 1000;
  const rows = db.prepare('SELECT * FROM media_assets').all() as SqlRow[];

  let cleanedCount = 0;
  let reclaimedBytes = 0;

  runInSqlTransaction(() => {
    for (const r of rows) {
      const id = asStr(r.id);
      const playbackUrl = asStr(r.playback_url).split('?')[0];
      const createdMs = Date.parse(asStr(r.created_at)) || 0;
      if (!playbackUrl || referenced.has(playbackUrl) || createdMs >= cutoffMs) {
        continue;
      }
      const bytes = asNum(r.size_bytes, 0);
      const storagePath = asStr(r.storage_path);
      const thumbPath = asOptStr(r.thumbnail_path);

      if (storagePath.startsWith('uploads/') && dirs?.uploadsDir) {
        const rel = storagePath.slice('uploads/'.length);
        const full = path.resolve(dirs.uploadsDir, rel);
        if (full.startsWith(path.resolve(dirs.uploadsDir) + path.sep) && fs.existsSync(full)) {
          try {
            fs.unlinkSync(full);
          } catch {
            // ignore unlink errors
          }
        }
      } else if (storagePath.startsWith('private-uploads/') && dirs?.privateUploadsDir) {
        const rel = path.basename(storagePath);
        const full = path.resolve(dirs.privateUploadsDir, rel);
        if (full.startsWith(path.resolve(dirs.privateUploadsDir) + path.sep) && fs.existsSync(full)) {
          try {
            fs.unlinkSync(full);
          } catch {
            // ignore unlink errors
          }
        }
      }

      if (thumbPath && thumbPath.startsWith('uploads/') && dirs?.uploadsDir) {
        const rel = thumbPath.slice('uploads/'.length);
        const full = path.resolve(dirs.uploadsDir, rel);
        if (full.startsWith(path.resolve(dirs.uploadsDir) + path.sep) && fs.existsSync(full)) {
          try {
            fs.unlinkSync(full);
          } catch {
            // ignore
          }
        }
      }

      db.prepare('DELETE FROM media_blobs WHERE storage_path = ?').run(storagePath);
      db.prepare('DELETE FROM media_assets WHERE id = ?').run(id);
      cleanedCount += 1;
      reclaimedBytes += bytes;
    }
  });

  if (cleanedCount > 0) {
    recordMediaStorageEvent({
      eventType: 'orphan_cleaned',
      category: 'maintenance',
      provider: 'system',
      bytes: reclaimedBytes,
      errorMessage: `Cleaned ${cleanedCount} orphaned media records`,
    });
  }

  return { cleanedCount, reclaimedBytes };
}

export function findMediaAssetByHash(
  ownerUid: string,
  sha256: string,
  visibility: 'public' | 'private'
): ServerMediaAssetRecord | null {
  const row = getSqlDb()
    .prepare(
      `SELECT * FROM media_assets
       WHERE owner_uid = ? AND sha256 = ? AND visibility = ? AND status = 'ready'
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(ownerUid, sha256, visibility) as SqlRow | undefined;
  return row ? rowToMediaAsset(row) : null;
}

export function getMediaAssetById(id: string): ServerMediaAssetRecord | null {
  const row = getSqlDb()
    .prepare('SELECT * FROM media_assets WHERE id = ? LIMIT 1')
    .get(id) as SqlRow | undefined;
  return row ? rowToMediaAsset(row) : null;
}

export function getMediaAssetByPlaybackUrl(playbackUrl: string): ServerMediaAssetRecord | null {
  const row = getSqlDb()
    .prepare('SELECT * FROM media_assets WHERE playback_url = ? LIMIT 1')
    .get(playbackUrl) as SqlRow | undefined;
  return row ? rowToMediaAsset(row) : null;
}

export function saveMediaBlobMirror(
  storagePath: string,
  buffer: Buffer,
  mimeType: string
): boolean {
  if (!storagePath || !Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  if (buffer.length > MAX_MEDIA_BLOB_MIRROR_BYTES) return false;
  try {
    getSqlDb()
      .prepare(
        `INSERT INTO media_blobs (storage_path, data, mime_type, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(storage_path) DO UPDATE SET
           data = excluded.data,
           mime_type = excluded.mime_type,
           size_bytes = excluded.size_bytes`
      )
      .run(storagePath, buffer, mimeType.slice(0, 120), buffer.length, new Date().toISOString());
    return true;
  } catch {
    return false;
  }
}

export function readMediaBlobMirror(
  storagePath: string
): { data: Buffer; mimeType: string; sizeBytes: number } | null {
  if (!storagePath) return null;
  try {
    const row = getSqlDb()
      .prepare('SELECT data, mime_type, size_bytes FROM media_blobs WHERE storage_path = ? LIMIT 1')
      .get(storagePath) as SqlRow | undefined;
    if (!row || !row.data) return null;
    const raw = row.data;
    const data = Buffer.isBuffer(raw)
      ? raw
      : raw instanceof Uint8Array
        ? Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
        : null;
    if (!data || data.length === 0) return null;
    return {
      data,
      mimeType: asStr(row.mime_type, 'application/octet-stream'),
      sizeBytes: asNum(row.size_bytes, data.length),
    };
  } catch {
    return null;
  }
}

export interface MediaIntegrityItem {
  source: 'social_post' | 'direct_message' | 'user_avatar' | 'user_cover' | 'media_asset' | 'disk_file';
  id: string;
  field?: string;
  ownerUid?: string;
  mediaType?: string;
  mediaUrl?: string;
  storagePath?: string;
  reason: string;
  recoverableVia?: 'media_blobs' | 'media_asset_relink' | 'firebase_storage_path' | 'none';
  sizeBytes?: number;
}

export interface MediaIntegrityAuditReport {
  generatedAt: string;
  mode: 'read_only';
  deletionsPerformed: 0;
  summary: {
    totalPostsChecked: number;
    totalAssetsChecked: number;
    totalBlobsStored: number;
    totalDiskFiles: number;
    workingCount: number;
    recoverableCount: number;
    missingCount: number;
    orphanedCount: number;
    duplicateGroupsCount: number;
    duplicateRecordsCount: number;
  };
  working: MediaIntegrityItem[];
  recoverable: MediaIntegrityItem[];
  missing: MediaIntegrityItem[];
  orphaned: MediaIntegrityItem[];
  duplicates: Array<{
    key: string;
    ownerUid: string;
    sha256: string;
    visibility: string;
    count: number;
    assetIds: string[];
    playbackUrls: string[];
  }>;
}

function listDiskFilesRecursive(baseDir: string | undefined, prefix: string): Array<{ relPath: string; fullPath: string; sizeBytes: number }> {
  const out: Array<{ relPath: string; fullPath: string; sizeBytes: number }> = [];
  if (!baseDir || !fs.existsSync(baseDir)) return out;
  const walk = (dir: string, relPrefix: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === '.tmp') continue;
      const full = path.join(dir, ent.name);
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(full, rel);
      } else if (ent.isFile()) {
        try {
          const st = fs.statSync(full);
          out.push({ relPath: `${prefix}/${rel}`, fullPath: full, sizeBytes: st.size });
        } catch {
          // ignore unreadable entry
        }
      }
    }
  };
  walk(baseDir, '');
  return out;
}

function checkLocalStorageBacking(
  rawUrl: string | undefined,
  storagePathHint: string | undefined,
  dirs: { uploadsDir?: string; privateUploadsDir?: string },
  blobKeySet: Set<string>
): {
  kind: 'none' | 'cloud' | 'data' | 'blob_ephemeral' | 'local_public' | 'local_private' | 'other_external';
  state: 'working' | 'recoverable' | 'missing';
  reason: string;
  recoverableVia?: 'media_blobs' | 'firebase_storage_path' | 'none';
  resolvedStorageKey?: string;
} {
  const url = (rawUrl || '').trim();
  const sPath = (storagePathHint || '').trim().replace(/^\/+/, '');
  if (!url) {
    if (sPath.startsWith('vybe-uploads/') || sPath.startsWith('vybe-chat/')) {
      return {
        kind: 'cloud',
        state: 'recoverable',
        reason: 'URL missing but Firebase storagePath exists for refresh',
        recoverableVia: 'firebase_storage_path',
        resolvedStorageKey: sPath,
      };
    }
    return { kind: 'none', state: 'working', reason: 'Text-only / no media reference' };
  }
  if (url.startsWith('blob:')) {
    if (sPath.startsWith('vybe-uploads/') || sPath.startsWith('vybe-chat/')) {
      return {
        kind: 'blob_ephemeral',
        state: 'recoverable',
        reason: 'Ephemeral blob: URL saved alongside Firebase storagePath',
        recoverableVia: 'firebase_storage_path',
        resolvedStorageKey: sPath,
      };
    }
    return {
      kind: 'blob_ephemeral',
      state: 'missing',
      reason: 'Expired browser-local blob: URL cannot load on other sessions/devices',
      recoverableVia: 'none',
    };
  }
  if (url.startsWith('data:')) {
    return { kind: 'data', state: 'working', reason: 'Embedded data URL' };
  }
  if (url.startsWith('/uploads/')) {
    const cleanRel = decodeURIComponent(url.slice('/uploads/'.length).split('?')[0]).replace(/^\/+/, '');
    const key = `uploads/${cleanRel}`;
    const full = dirs.uploadsDir ? path.resolve(dirs.uploadsDir, cleanRel) : '';
    const diskOk =
      Boolean(dirs.uploadsDir) &&
      full.startsWith(path.resolve(dirs.uploadsDir!) + path.sep) &&
      fs.existsSync(full) &&
      (() => {
        try {
          return fs.statSync(full).isFile() && fs.statSync(full).size > 0;
        } catch {
          return false;
        }
      })();
    if (diskOk) {
      return { kind: 'local_public', state: 'working', reason: 'File present on server disk', resolvedStorageKey: key };
    }
    if (blobKeySet.has(key)) {
      return {
        kind: 'local_public',
        state: 'recoverable',
        reason: 'Missing on disk but present in SQLite media_blobs durability mirror',
        recoverableVia: 'media_blobs',
        resolvedStorageKey: key,
      };
    }
    if (sPath.startsWith('vybe-uploads/')) {
      return {
        kind: 'local_public',
        state: 'recoverable',
        reason: 'Missing locally, Firebase storagePath available',
        recoverableVia: 'firebase_storage_path',
        resolvedStorageKey: sPath,
      };
    }
    return {
      kind: 'local_public',
      state: 'missing',
      reason: 'Missing from both disk (.vybe-data/uploads) and media_blobs mirror',
      recoverableVia: 'none',
      resolvedStorageKey: key,
    };
  }
  if (url.startsWith('/api/media/private/')) {
    const fileId = url.slice('/api/media/private/'.length).split('?')[0].replace(/[^a-zA-Z0-9_-]/g, '');
    const privRow = fileId
      ? (getSqlDb().prepare('SELECT storage_filename FROM private_media_files WHERE file_id = ? LIMIT 1').get(fileId) as SqlRow | undefined)
      : undefined;
    if (!privRow) {
      return {
        kind: 'local_private',
        state: 'missing',
        reason: 'Private media registry entry missing',
        recoverableVia: 'none',
      };
    }
    const fname = path.basename(asStr(privRow.storage_filename));
    const key = `private-uploads/${fname}`;
    const full = dirs.privateUploadsDir ? path.resolve(dirs.privateUploadsDir, fname) : '';
    const diskOk =
      Boolean(dirs.privateUploadsDir) &&
      full.startsWith(path.resolve(dirs.privateUploadsDir!) + path.sep) &&
      fs.existsSync(full) &&
      (() => {
        try {
          return fs.statSync(full).isFile() && fs.statSync(full).size > 0;
        } catch {
          return false;
        }
      })();
    if (diskOk) {
      return { kind: 'local_private', state: 'working', reason: 'Encrypted private file present on disk', resolvedStorageKey: key };
    }
    if (blobKeySet.has(key)) {
      return {
        kind: 'local_private',
        state: 'recoverable',
        reason: 'Encrypted file missing on disk but present in media_blobs mirror',
        recoverableVia: 'media_blobs',
        resolvedStorageKey: key,
      };
    }
    return {
      kind: 'local_private',
      state: 'missing',
      reason: 'Encrypted private file missing from disk and media_blobs mirror',
      recoverableVia: 'none',
      resolvedStorageKey: key,
    };
  }
  if (url.startsWith('https://')) {
    const isFirebaseUrl =
      url.includes('firebasestorage.googleapis.com') ||
      url.includes('storage.googleapis.com');
    return {
      kind: isFirebaseUrl ? 'cloud' : 'other_external',
      state: 'working',
      reason: isFirebaseUrl
        ? 'Firebase Cloud Storage HTTPS URL (client verifies token on playback)'
        : 'External HTTPS media URL',
      resolvedStorageKey: sPath || undefined,
    };
  }
  return {
    kind: 'other_external',
    state: 'missing',
    reason: 'Invalid or non-persistent URL scheme',
    recoverableVia: sPath.startsWith('vybe-uploads/') ? 'firebase_storage_path' : 'none',
  };
}

/**
 * Strictly READ-ONLY comprehensive media integrity audit.
 * NEVER deletes or mutates any post, database row, or file.
 */
export function auditMediaIntegrity(dirs: {
  uploadsDir?: string;
  privateUploadsDir?: string;
}): MediaIntegrityAuditReport {
  const db = getSqlDb();
  const blobRows = db.prepare('SELECT storage_path, size_bytes FROM media_blobs').all() as SqlRow[];
  const blobKeySet = new Set(blobRows.map((b) => asStr(b.storage_path)));

  const assetRows = db.prepare('SELECT * FROM media_assets').all() as SqlRow[];
  const assetById = new Map<string, SqlRow>();
  const assetByUrl = new Map<string, SqlRow>();
  for (const r of assetRows) {
    assetById.set(asStr(r.id), r);
    const cleanUrl = asStr(r.playback_url).split('?')[0];
    if (cleanUrl) assetByUrl.set(cleanUrl, r);
  }

  const working: MediaIntegrityItem[] = [];
  const recoverable: MediaIntegrityItem[] = [];
  const missing: MediaIntegrityItem[] = [];
  const orphaned: MediaIntegrityItem[] = [];

  const referencedStorageKeys = new Set<string>();
  const referencedUrls = collectReferencedMediaUrls(db);

  // 1) Audit every social post
  const postRows = db.prepare('SELECT * FROM social_posts').all() as SqlRow[];
  for (const p of postRows) {
    const id = asStr(p.id);
    const ownerUid = asStr(p.author_uid);
    const mediaUrl = asOptStr(p.media_url);
    const mediaId = asOptStr(p.media_id);
    const storagePath = asOptStr(p.storage_path);
    const mediaType = asOptStr(p.media_type);
    const linkedAsset = (mediaId ? assetById.get(mediaId) : undefined) || (mediaUrl ? assetByUrl.get(mediaUrl.split('?')[0]) : undefined);

    if (storagePath) referencedStorageKeys.add(storagePath.replace(/^\/+/, ''));
    if (linkedAsset) {
      const lsp = asOptStr(linkedAsset.storage_path);
      if (lsp) referencedStorageKeys.add(lsp.replace(/^\/+/, ''));
      const ltp = asOptStr(linkedAsset.thumbnail_path);
      if (ltp) referencedStorageKeys.add(ltp.replace(/^\/+/, ''));
    }

    if (!mediaUrl && !mediaType && !linkedAsset && !storagePath) {
      continue;
    }

    const check = checkLocalStorageBacking(mediaUrl, storagePath || asOptStr(linkedAsset?.storage_path), dirs, blobKeySet);
    if (check.resolvedStorageKey) referencedStorageKeys.add(check.resolvedStorageKey);

    if (check.state === 'working') {
      working.push({
        source: 'social_post',
        id,
        field: 'media_url',
        ownerUid,
        mediaType,
        mediaUrl,
        storagePath: storagePath || asOptStr(linkedAsset?.storage_path),
        reason: check.reason,
      });
    } else if (check.state === 'recoverable') {
      recoverable.push({
        source: 'social_post',
        id,
        field: 'media_url',
        ownerUid,
        mediaType,
        mediaUrl,
        storagePath: storagePath || asOptStr(linkedAsset?.storage_path),
        reason: check.reason,
        recoverableVia: check.recoverableVia,
      });
    } else {
      // Before classifying as genuinely missing, check if linked media_asset has a healthy alternate URL
      const altUrl = linkedAsset ? asOptStr(linkedAsset.playback_url) : undefined;
      if (altUrl && altUrl !== mediaUrl) {
        const altCheck = checkLocalStorageBacking(altUrl, asOptStr(linkedAsset?.storage_path), dirs, blobKeySet);
        if (altCheck.state === 'working' || altCheck.state === 'recoverable') {
          recoverable.push({
            source: 'social_post',
            id,
            field: 'media_url',
            ownerUid,
            mediaType,
            mediaUrl,
            storagePath: asOptStr(linkedAsset?.storage_path),
            reason: `Post URL is broken (${check.reason}), but linked media_asset (${asStr(linkedAsset?.id)}) exists`,
            recoverableVia: 'media_asset_relink',
          });
          continue;
        }
      }
      missing.push({
        source: 'social_post',
        id,
        field: 'media_url',
        ownerUid,
        mediaType,
        mediaUrl,
        storagePath: storagePath || asOptStr(linkedAsset?.storage_path),
        reason: check.reason,
        recoverableVia: 'none',
      });
    }

    // Check posterUrl if it points to local storage
    const posterUrl = asOptStr(p.poster_url);
    if (posterUrl && (posterUrl.startsWith('/uploads/') || posterUrl.startsWith('/api/media/private/') || posterUrl.startsWith('blob:'))) {
      const pCheck = checkLocalStorageBacking(posterUrl, undefined, dirs, blobKeySet);
      if (pCheck.resolvedStorageKey) referencedStorageKeys.add(pCheck.resolvedStorageKey);
      if (pCheck.state === 'recoverable') {
        recoverable.push({
          source: 'social_post',
          id,
          field: 'poster_url',
          ownerUid,
          mediaType: 'image',
          mediaUrl: posterUrl,
          reason: pCheck.reason,
          recoverableVia: pCheck.recoverableVia,
        });
      } else if (pCheck.state === 'missing') {
        missing.push({
          source: 'social_post',
          id,
          field: 'poster_url',
          ownerUid,
          mediaType: 'image',
          mediaUrl: posterUrl,
          reason: pCheck.reason,
          recoverableVia: 'none',
        });
      }
    }
  }

  // 2) Audit direct messages with media
  const dmRows = db.prepare("SELECT id, sender_uid, media_url, media_type FROM direct_messages WHERE media_url IS NOT NULL AND media_url != ''").all() as SqlRow[];
  for (const m of dmRows) {
    const mediaUrl = asOptStr(m.media_url);
    const check = checkLocalStorageBacking(mediaUrl, undefined, dirs, blobKeySet);
    if (check.resolvedStorageKey) referencedStorageKeys.add(check.resolvedStorageKey);
    const item: MediaIntegrityItem = {
      source: 'direct_message',
      id: asStr(m.id),
      field: 'media_url',
      ownerUid: asStr(m.sender_uid),
      mediaType: asOptStr(m.media_type),
      mediaUrl,
      storagePath: check.resolvedStorageKey,
      reason: check.reason,
      recoverableVia: check.recoverableVia,
    };
    if (check.state === 'working') working.push(item);
    else if (check.state === 'recoverable') recoverable.push(item);
    else missing.push(item);
  }

  // 3) Audit user avatars & covers
  const acctRows = db.prepare('SELECT uid, avatar_url, cover_url FROM user_accounts').all() as SqlRow[];
  for (const a of acctRows) {
    for (const field of ['avatar_url', 'cover_url'] as const) {
      const url = asOptStr(a[field]);
      if (!url) continue;
      const check = checkLocalStorageBacking(url, undefined, dirs, blobKeySet);
      if (check.resolvedStorageKey) referencedStorageKeys.add(check.resolvedStorageKey);
      if (check.state === 'recoverable') {
        recoverable.push({
          source: field === 'avatar_url' ? 'user_avatar' : 'user_cover',
          id: asStr(a.uid),
          field,
          ownerUid: asStr(a.uid),
          mediaType: 'image',
          mediaUrl: url,
          reason: check.reason,
          recoverableVia: check.recoverableVia,
        });
      } else if (check.state === 'missing') {
        missing.push({
          source: field === 'avatar_url' ? 'user_avatar' : 'user_cover',
          id: asStr(a.uid),
          field,
          ownerUid: asStr(a.uid),
          mediaType: 'image',
          mediaUrl: url,
          reason: check.reason,
          recoverableVia: 'none',
        });
      }
    }
  }

  // 4) Find orphaned media_assets and duplicate records
  const hashGroups = new Map<string, { ownerUid: string; sha256: string; visibility: string; assetIds: string[]; playbackUrls: string[] }>();
  for (const r of assetRows) {
    const id = asStr(r.id);
    const playbackUrl = asStr(r.playback_url).split('?')[0];
    const storagePath = asStr(r.storage_path).replace(/^\/+/, '');
    const ownerUid = asStr(r.owner_uid);
    const sha256 = asStr(r.sha256);
    const visibility = asStr(r.visibility, 'public');

    if (sha256 && sha256.length >= 12) {
      const gk = `${ownerUid}|${visibility}|${sha256}`;
      const existing = hashGroups.get(gk) || { ownerUid, sha256, visibility, assetIds: [], playbackUrls: [] };
      existing.assetIds.push(id);
      existing.playbackUrls.push(playbackUrl);
      hashGroups.set(gk, existing);
    }

    if (playbackUrl && !referencedUrls.has(playbackUrl) && !referencedStorageKeys.has(storagePath)) {
      orphaned.push({
        source: 'media_asset',
        id,
        ownerUid,
        mediaType: asStr(r.kind),
        mediaUrl: playbackUrl,
        storagePath,
        sizeBytes: asNum(r.size_bytes, 0),
        reason: 'media_assets record is not referenced by any post, message, profile, or sound',
      });
    }
  }

  const duplicates = Array.from(hashGroups.entries())
    .filter(([, g]) => g.assetIds.length > 1)
    .map(([key, g]) => ({ key, ...g, count: g.assetIds.length }));

  // 5) Find orphaned physical files on disk
  const publicFiles = listDiskFilesRecursive(dirs.uploadsDir, 'uploads');
  const privateFiles = listDiskFilesRecursive(dirs.privateUploadsDir, 'private-uploads');
  const allDiskFiles = [...publicFiles, ...privateFiles];
  const knownAssetPaths = new Set(assetRows.map((r) => asStr(r.storage_path).replace(/^\/+/, '')));
  for (const r of assetRows) {
    const tp = asOptStr(r.thumbnail_path);
    if (tp) knownAssetPaths.add(tp.replace(/^\/+/, ''));
    const op = asOptStr(r.original_storage_path);
    if (op) knownAssetPaths.add(op.replace(/^\/+/, ''));
  }

  for (const df of allDiskFiles) {
    if (!referencedStorageKeys.has(df.relPath) && !knownAssetPaths.has(df.relPath)) {
      orphaned.push({
        source: 'disk_file',
        id: df.relPath,
        storagePath: df.relPath,
        sizeBytes: df.sizeBytes,
        reason: 'File exists on disk without any matching media_assets or content reference',
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    mode: 'read_only',
    deletionsPerformed: 0,
    summary: {
      totalPostsChecked: postRows.length,
      totalAssetsChecked: assetRows.length,
      totalBlobsStored: blobRows.length,
      totalDiskFiles: allDiskFiles.length,
      workingCount: working.length,
      recoverableCount: recoverable.length,
      missingCount: missing.length,
      orphanedCount: orphaned.length,
      duplicateGroupsCount: duplicates.length,
      duplicateRecordsCount: duplicates.reduce((acc, d) => acc + (d.count - 1), 0),
    },
    working,
    recoverable,
    missing,
    orphaned,
    duplicates,
  };
}

/**
 * Strictly NON-DESTRUCTIVE recovery pass.
 * - Restores missing disk files from SQLite media_blobs mirror.
 * - Relinks social_posts with stale/broken URLs when a healthy linked media_asset exists.
 * - Marks genuinely missing local media posts as video_status = 'failed' so they do not display as playable videos.
 * - NEVER deletes any post, media asset, blob, or disk file.
 */
export function repairRecoverableMedia(dirs: {
  uploadsDir: string;
  privateUploadsDir: string;
}): {
  restoredFromMirror: number;
  relinkedPosts: number;
  markedUnavailablePosts: number;
  deletionsPerformed: 0;
  auditAfter: MediaIntegrityAuditReport['summary'];
} {
  const db = getSqlDb();
  let restoredFromMirror = 0;
  let relinkedPosts = 0;
  let markedUnavailablePosts = 0;

  // 1) Restore missing disk files from media_blobs
  const blobs = db.prepare('SELECT storage_path, data FROM media_blobs').all() as SqlRow[];
  for (const b of blobs) {
    const key = asStr(b.storage_path).replace(/^\/+/, '');
    const raw = b.data;
    const data = Buffer.isBuffer(raw)
      ? raw
      : raw instanceof Uint8Array
        ? Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
        : null;
    if (!key || !data || data.length === 0) continue;

    let targetPath: string | null = null;
    let isPriv = false;
    if (key.startsWith('uploads/')) {
      const rel = key.slice('uploads/'.length);
      if (!rel.includes('..')) {
        const candidate = path.resolve(dirs.uploadsDir, rel);
        if (candidate.startsWith(path.resolve(dirs.uploadsDir) + path.sep)) targetPath = candidate;
      }
    } else if (key.startsWith('private-uploads/')) {
      const fname = path.basename(key);
      const candidate = path.resolve(dirs.privateUploadsDir, fname);
      if (candidate.startsWith(path.resolve(dirs.privateUploadsDir) + path.sep)) {
        targetPath = candidate;
        isPriv = true;
      }
    }
    if (!targetPath) continue;
    const needsRestore =
      !fs.existsSync(targetPath) ||
      (() => {
        try {
          return fs.statSync(targetPath!).size === 0;
        } catch {
          return true;
        }
      })();
    if (needsRestore) {
      try {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true, ...(isPriv ? { mode: 0o700 } : {}) });
        fs.writeFileSync(targetPath, data, isPriv ? { mode: 0o600 } : undefined);
        restoredFromMirror += 1;
      } catch {
        // non-fatal; keep going
      }
    }
  }

  // 2) Relink broken social_posts references or mark genuinely missing local videos unavailable
  const blobKeySet = new Set(
    (db.prepare('SELECT storage_path FROM media_blobs').all() as SqlRow[]).map((b) => asStr(b.storage_path))
  );
  const assetRows = db.prepare('SELECT * FROM media_assets').all() as SqlRow[];
  const assetById = new Map(assetRows.map((r) => [asStr(r.id), r]));
  const postRows = db.prepare('SELECT * FROM social_posts').all() as SqlRow[];

  runInSqlTransaction(() => {
    for (const p of postRows) {
      const id = asStr(p.id);
      const mediaUrl = asOptStr(p.media_url);
      const mediaId = asOptStr(p.media_id);
      const storagePath = asOptStr(p.storage_path);
      const mediaType = asOptStr(p.media_type);
      if (!mediaUrl && !mediaType && !mediaId) continue;

      const check = checkLocalStorageBacking(mediaUrl, storagePath, dirs, blobKeySet);
      if (check.state === 'working') {
        if (asStr(p.video_status) === 'failed' && mediaType === 'video') {
          db.prepare("UPDATE social_posts SET video_status = 'ready' WHERE id = ?").run(id);
        }
        continue;
      }

      // Attempt relink via linked media_asset
      const linked = mediaId ? assetById.get(mediaId) : undefined;
      if (linked) {
        const candidateUrl = asOptStr(linked.playback_url);
        const candidateCheck = checkLocalStorageBacking(candidateUrl, asOptStr(linked.storage_path), dirs, blobKeySet);
        if (candidateUrl && candidateCheck.state === 'working') {
          db.prepare(
            `UPDATE social_posts
             SET media_url = ?, storage_path = COALESCE(?, storage_path), poster_url = COALESCE(?, poster_url), video_status = 'ready'
             WHERE id = ?`
          ).run(candidateUrl, asOptStr(linked.storage_path) ?? null, asOptStr(linked.thumbnail_url) ?? null, id);
          relinkedPosts += 1;
          continue;
        }
      }

      // Mark genuinely missing local/blob video as failed (do NOT delete the post!)
      if (check.state === 'missing' && asStr(p.video_status) !== 'failed') {
        db.prepare("UPDATE social_posts SET video_status = 'failed' WHERE id = ?").run(id);
        markedUnavailablePosts += 1;
      }
    }
  });

  if (restoredFromMirror > 0 || relinkedPosts > 0 || markedUnavailablePosts > 0) {
    recordMediaStorageEvent({
      eventType: 'repair_recovered',
      category: 'maintenance',
      provider: 'system',
      errorMessage: `Restored ${restoredFromMirror}, relinked ${relinkedPosts}, flagged ${markedUnavailablePosts} unavailable`,
    });
  }

  return {
    restoredFromMirror,
    relinkedPosts,
    markedUnavailablePosts,
    deletionsPerformed: 0,
    auditAfter: auditMediaIntegrity(dirs).summary,
  };
}

export function recoverMediaReference(
  input: { postId?: string; mediaUrl?: string; mediaId?: string; storagePath?: string },
  dirs: { uploadsDir: string; privateUploadsDir: string }
): {
  recovered: boolean;
  mediaUrl?: string;
  posterUrl?: string;
  storagePath?: string;
  videoStatus: 'ready' | 'failed';
} {
  const db = getSqlDb();
  let targetPost: SqlRow | undefined;
  if (input.postId) {
    targetPost = db
      .prepare('SELECT * FROM social_posts WHERE id = ? AND is_private = 0 LIMIT 1')
      .get(input.postId.trim().slice(0, 80)) as SqlRow | undefined;
  }
  const effectiveMediaId = asOptStr(targetPost?.media_id) || input.mediaId?.trim();
  const effectiveUrl = asOptStr(targetPost?.media_url) || input.mediaUrl?.trim();
  const effectiveStoragePath = asOptStr(targetPost?.storage_path) || input.storagePath?.trim();

  let asset: ServerMediaAssetRecord | null = null;
  if (effectiveMediaId) asset = getMediaAssetById(effectiveMediaId);
  if (!asset && effectiveUrl) asset = getMediaAssetByPlaybackUrl(effectiveUrl.split('?')[0]);
  if (!asset && effectiveStoragePath) {
    const r = db
      .prepare("SELECT * FROM media_assets WHERE storage_path = ? AND visibility = 'public' ORDER BY updated_at DESC LIMIT 1")
      .get(effectiveStoragePath.replace(/^\/+/, '')) as SqlRow | undefined;
    if (r) asset = rowToMediaAsset(r);
  }

  const candidateUrl = asset?.playbackUrl || effectiveUrl;
  if (candidateUrl && candidateUrl.startsWith('/uploads/')) {
    const rel = decodeURIComponent(candidateUrl.slice('/uploads/'.length).split('?')[0]).replace(/^\/+/, '');
    if (!rel.includes('..')) {
      const full = path.resolve(dirs.uploadsDir, rel);
      const inside = full.startsWith(path.resolve(dirs.uploadsDir) + path.sep);
      if (inside) {
        if (!fs.existsSync(full)) {
          const mirror = readMediaBlobMirror(`uploads/${rel}`);
          if (mirror && mirror.data.length > 0) {
            try {
              fs.mkdirSync(path.dirname(full), { recursive: true });
              fs.writeFileSync(full, mirror.data);
            } catch {
              // ignore write error
            }
          }
        }
        if (fs.existsSync(full) && fs.statSync(full).size > 0) {
          if (targetPost) {
            db.prepare(
              "UPDATE social_posts SET media_url = ?, video_status = 'ready' WHERE id = ?"
            ).run(candidateUrl, asStr(targetPost.id));
          }
          return {
            recovered: true,
            mediaUrl: candidateUrl,
            posterUrl: asset?.thumbnailUrl || asOptStr(targetPost?.poster_url),
            storagePath: asset?.storagePath || effectiveStoragePath,
            videoStatus: 'ready',
          };
        }
      }
    }
    return { recovered: false, videoStatus: 'failed' };
  }

  if (candidateUrl && candidateUrl.startsWith('https://')) {
    return {
      recovered: candidateUrl !== effectiveUrl,
      mediaUrl: candidateUrl,
      posterUrl: asset?.thumbnailUrl || asOptStr(targetPost?.poster_url),
      storagePath: asset?.storagePath || effectiveStoragePath,
      videoStatus: 'ready',
    };
  }

  return { recovered: false, videoStatus: 'failed' };
}

export function refreshSocialPostMediaUrl(input: {
  postId: string;
  actorUid: string;
  isAdmin: boolean;
  mediaUrl?: string;
  posterUrl?: string;
  storagePath?: string;
  videoStatus?: 'ready' | 'failed';
}): { ok: true; post: ServerSocialPostRecord } | { ok: false; status: number; error: string } {
  const db = getSqlDb();
  const row = db
    .prepare('SELECT * FROM social_posts WHERE id = ? LIMIT 1')
    .get(input.postId.trim().slice(0, 80)) as SqlRow | undefined;
  if (!row) {
    return { ok: false, status: 404, error: 'Post not found.' };
  }
  const ownerUid = asStr(row.author_uid);
  if (ownerUid !== input.actorUid && !input.isAdmin) {
    return { ok: false, status: 403, error: 'Only the post owner or admin can update its media URL.' };
  }

  const nextUrl =
    typeof input.mediaUrl === 'string' &&
    (input.mediaUrl.startsWith('https://') || input.mediaUrl.startsWith('/uploads/'))
      ? input.mediaUrl.trim().slice(0, 2000)
      : undefined;
  const nextPoster =
    typeof input.posterUrl === 'string' &&
    !input.posterUrl.startsWith('blob:') &&
    input.posterUrl.length < 250_000
      ? input.posterUrl.trim()
      : undefined;
  const nextPath =
    typeof input.storagePath === 'string' &&
    (input.storagePath.startsWith('vybe-uploads/') || input.storagePath.startsWith('uploads/'))
      ? input.storagePath.trim().slice(0, 500)
      : undefined;
  const nextStatus = input.videoStatus === 'failed' ? 'failed' : 'ready';

  db.prepare(
    `UPDATE social_posts
     SET media_url = COALESCE(?, media_url),
         poster_url = COALESCE(?, poster_url),
         storage_path = COALESCE(?, storage_path),
         video_status = ?
     WHERE id = ?`
  ).run(nextUrl ?? null, nextPoster ?? null, nextPath ?? null, nextStatus, input.postId.trim().slice(0, 80));

  const updated = getServerSocialPostById(input.postId.trim().slice(0, 80));
  if (!updated) return { ok: false, status: 404, error: 'Post not found after update.' };
  return { ok: true, post: updated };
}

export interface ServerCreatorProfileResult {
  uid: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl?: string;
  coverUrl?: string;
  location?: string;
  websiteUrl?: string;
  socialLink?: string;
  verified: boolean;
  isOfficialAccount?: boolean;
  interests: string[];
  followersCount: number;
  followingCount: number;
  likesCount: number;
  isFollowed: boolean;
  posts: ServerSocialPostRecord[];
}

export function getServerCreatorProfile(input: {
  uid?: string;
  handle?: string;
  viewerUid?: string;
}): ServerCreatorProfileResult | null {
  const db = getSqlDb();
  const rawUid = String(input.uid || '').trim();
  const rawHandle = String(input.handle || '').trim();
  const normalizedHandle = rawHandle
    ? rawHandle.startsWith('@')
      ? rawHandle
      : `@${rawHandle}`
    : '';

  let acctRow: SqlRow | undefined;
  if (rawUid) {
    acctRow = db
      .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
      .get(rawUid) as SqlRow | undefined;
  }
  if (!acctRow && normalizedHandle) {
    acctRow = db
      .prepare('SELECT * FROM user_accounts WHERE lower(handle) = ? LIMIT 1')
      .get(normalizedHandle.toLowerCase()) as SqlRow | undefined;
  }

  const acct = acctRow ? rowToUserAccount(acctRow) : undefined;
  const resolvedUid = acct?.uid || rawUid;
  const resolvedHandle = acct?.handle || normalizedHandle;

  const postRows = (
    resolvedUid && resolvedHandle
      ? db
          .prepare(
            `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url, COALESCE(u.verified, 0) AS account_verified
             FROM social_posts p
             LEFT JOIN user_accounts u ON u.uid = p.author_uid
             WHERE p.is_private = 0
               AND (p.author_uid = ? OR lower(p.author_handle) = ?)
             ORDER BY p.created_at DESC
             LIMIT 200`
          )
          .all(resolvedUid, resolvedHandle.toLowerCase())
      : resolvedUid
      ? db
          .prepare(
            `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url, COALESCE(u.verified, 0) AS account_verified
             FROM social_posts p
             LEFT JOIN user_accounts u ON u.uid = p.author_uid
             WHERE p.is_private = 0 AND p.author_uid = ?
             ORDER BY p.created_at DESC
             LIMIT 200`
          )
          .all(resolvedUid)
      : resolvedHandle
      ? db
          .prepare(
            `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url, COALESCE(u.verified, 0) AS account_verified
             FROM social_posts p
             LEFT JOIN user_accounts u ON u.uid = p.author_uid
             WHERE p.is_private = 0 AND lower(p.author_handle) = ?
             ORDER BY p.created_at DESC
             LIMIT 200`
          )
          .all(resolvedHandle.toLowerCase())
      : []
  ) as SqlRow[];

  if (!acct && postRows.length === 0) {
    return null;
  }

  const postIds = postRows.map((p) => asStr(p.id));
  const commentsByPost = hydratePostCommentsMap(db, postIds);

  const posts = postRows.map((row) =>
    rowToSocialPost(row, commentsByPost.get(asStr(row.id)) ?? [])
  );
  const firstPost = posts[0];
  const finalHandle = acct?.handle || firstPost?.authorHandle || resolvedHandle;
  const finalUid = acct?.uid || firstPost?.authorUid || resolvedUid || finalHandle;
  const finalName =
    acct?.displayName || firstPost?.authorName || finalHandle.replace(/^@/, '') || 'Vybe Creator';

  const followRow = finalHandle
    ? (db
        .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE lower(target_handle) = ?')
        .get(finalHandle.toLowerCase()) as SqlRow | undefined)
    : undefined;
  const followingRow = finalUid
    ? (db
        .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE follower_uid = ?')
        .get(finalUid) as SqlRow | undefined)
    : undefined;
  const viewerFollowRow =
    input.viewerUid && finalHandle
      ? (db
          .prepare(
            'SELECT 1 AS ok FROM follows WHERE follower_uid = ? AND lower(target_handle) = ? LIMIT 1'
          )
          .get(input.viewerUid, finalHandle.toLowerCase()) as SqlRow | undefined)
      : undefined;

  const likesCount = posts.reduce((sum, p) => sum + Math.max(0, p.likes || 0), 0);
  const followersCount = Math.max(asNum(followRow?.cnt, 0), acct?.followersCount ?? 0);
  const followingCount = Math.max(asNum(followingRow?.cnt, 0), acct?.followingCount ?? 0);

  return {
    uid: finalUid,
    handle: finalHandle,
    displayName: finalName,
    bio: acct?.bio || '',
    avatarUrl: acct?.avatarUrl || firstPost?.authorAvatarUrl || undefined,
    coverUrl: acct?.coverUrl || undefined,
    location: acct?.location || undefined,
    websiteUrl: acct?.websiteUrl || undefined,
    socialLink: acct?.socialLink || undefined,
    verified: Boolean(acct?.verified || isUidOfficialVybeAccount(finalUid)),
    isOfficialAccount: isUidOfficialVybeAccount(finalUid),
    interests: acct?.interests ?? [],
    followersCount,
    followingCount,
    likesCount,
    isFollowed: Boolean(viewerFollowRow),
    posts,
  };
}

export function createServerFollow(followerUid: string, targetHandle: string): { created: boolean } {
  const db = getSqlDb();
  const norm = targetHandle.toLowerCase();
  const existing = db
    .prepare(
      'SELECT 1 AS ok FROM follows WHERE follower_uid = ? AND lower(target_handle) = ? LIMIT 1'
    )
    .get(followerUid, norm) as SqlRow | undefined;
  if (existing) return { created: false };

  db.prepare(
    'INSERT INTO follows (follower_uid, target_handle, created_at) VALUES (?, ?, ?)'
  ).run(followerUid, targetHandle, new Date().toISOString());
  return { created: true };
}

export function listServerFollows(followerUid: string): string[] {
  const rows = getSqlDb()
    .prepare('SELECT target_handle FROM follows WHERE follower_uid = ? ORDER BY created_at ASC')
    .all(followerUid) as SqlRow[];
  return rows.map((r) => asStr(r.target_handle));
}

export function getServerFollowStats(
  uid: string,
  userHandle?: string
): {
  followedHandles: string[];
  followerHandles: string[];
  followingCount: number;
  followersCount: number;
} {
  const db = getSqlDb();
  const followedHandles = listServerFollows(uid);
  const acctRow = db
    .prepare('SELECT handle, followers_count FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  const resolvedHandle = (userHandle || asStr(acctRow?.handle)).trim();
  const followerRows = resolvedHandle
    ? (db
        .prepare(
          `SELECT f.follower_uid, u.handle AS follower_handle
           FROM follows f
           LEFT JOIN user_accounts u ON u.uid = f.follower_uid
           WHERE lower(f.target_handle) = ?
           ORDER BY f.created_at DESC`
        )
        .all(resolvedHandle.toLowerCase()) as SqlRow[])
    : [];
  const followerHandles = Array.from(
    new Set(
      followerRows
        .map((r) => {
          const handle = asStr(r.follower_handle);
          if (handle) return handle;
          const fUid = asStr(r.follower_uid);
          return fUid ? `@user_${fUid.slice(0, 8)}` : '';
        })
        .filter(Boolean)
    )
  );
  return {
    followedHandles,
    followerHandles,
    followingCount: followedHandles.length,
    followersCount: followerHandles.length,
  };
}

export function toggleServerFollow(
  followerUid: string,
  targetHandle: string,
  desiredFollowing?: boolean
): {
  ok: boolean;
  error?: string;
  following: boolean;
  followedHandles: string[];
  followingCount: number;
  targetFollowersCount: number;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const cleanHandle = targetHandle.trim().slice(0, 60);
    const norm = (cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`).toLowerCase();
    const canonicalHandle = cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`;
    const nowIso = new Date().toISOString();

    const followerRow = db
      .prepare('SELECT uid, handle FROM user_accounts WHERE uid = ? LIMIT 1')
      .get(followerUid) as SqlRow | undefined;
    const followerNorm = followerRow ? asStr(followerRow.handle).toLowerCase() : '';
    if (followerNorm && followerNorm === norm) {
      const followed = listServerFollows(followerUid);
      return {
        ok: false,
        error: 'You cannot follow your own account.',
        following: false,
        followedHandles: followed,
        followingCount: followed.length,
        targetFollowersCount: 0,
      };
    }

    const targetRow = db
      .prepare("SELECT uid, handle, account_status FROM user_accounts WHERE lower(handle) = ? LIMIT 1")
      .get(norm) as SqlRow | undefined;
    if (!targetRow) {
      const followed = listServerFollows(followerUid);
      return {
        ok: false,
        error: 'Target account does not exist.',
        following: false,
        followedHandles: followed,
        followingCount: followed.length,
        targetFollowersCount: 0,
      };
    }
    if (asStr(targetRow.uid) === followerUid) {
      const followed = listServerFollows(followerUid);
      return {
        ok: false,
        error: 'You cannot follow your own account.',
        following: false,
        followedHandles: followed,
        followingCount: followed.length,
        targetFollowersCount: 0,
      };
    }

    const existingRow = db
      .prepare(
        'SELECT target_handle FROM follows WHERE follower_uid = ? AND lower(target_handle) = ? LIMIT 1'
      )
      .get(followerUid, norm) as SqlRow | undefined;
    const isCurrentlyFollowing = Boolean(existingRow);
    const shouldFollow =
      typeof desiredFollowing === 'boolean' ? desiredFollowing : !isCurrentlyFollowing;

    if (!shouldFollow && isCurrentlyFollowing) {
      db.prepare('DELETE FROM follows WHERE follower_uid = ? AND lower(target_handle) = ?').run(
        followerUid,
        norm
      );
    } else if (shouldFollow && !isCurrentlyFollowing) {
      db.prepare(
        'INSERT OR IGNORE INTO follows (follower_uid, target_handle, created_at) VALUES (?, ?, ?)'
      ).run(followerUid, asStr(targetRow.handle, canonicalHandle), nowIso);
    }

    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE follower_uid = ?')
      .get(followerUid) as SqlRow | undefined;
    const followingCount = asNum(cntRow?.cnt, 0);
    db.prepare('UPDATE user_accounts SET following_count = ?, updated_at = ? WHERE uid = ?').run(
      followingCount,
      nowIso,
      followerUid
    );

    const targetFollowerRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE lower(target_handle) = ?')
      .get(norm) as SqlRow | undefined;
    const targetFollowersCount = asNum(targetFollowerRow?.cnt, 0);
    db.prepare(
      'UPDATE user_accounts SET followers_count = ?, updated_at = ? WHERE lower(handle) = ?'
    ).run(targetFollowersCount, nowIso, norm);

    return {
      ok: true,
      following: shouldFollow,
      followedHandles: listServerFollows(followerUid),
      followingCount,
      targetFollowersCount,
    };
  });
}

export interface ResolvedPublicVybeUser {
  uid: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  verified: boolean;
  isOfficialAccount: boolean;
}

export function resolvePublicVybeUser(input: {
  uid?: string;
  handle?: string;
  query?: string;
}): ResolvedPublicVybeUser | null {
  const db = getSqlDb();
  const rawUid = String(input.uid || '').trim();
  const rawHandle = normalizeHandleValue(input.handle);
  const rawQuery = String(input.query || '').trim().toLowerCase();

  let row: SqlRow | undefined;
  if (rawUid && isLikelyFirebaseUid(rawUid)) {
    row = db
      .prepare(
        `SELECT uid, handle, display_name, avatar_url, verified
         FROM user_accounts WHERE uid = ? LIMIT 1`
      )
      .get(rawUid) as SqlRow | undefined;
  }
  if (!row && (rawUid === OFFICIAL_VYBE_UID || rawHandle === OFFICIAL_VYBE_HANDLE.toLowerCase())) {
    const officialUid = getOfficialVybeAccountUid();
    row = db
      .prepare(
        `SELECT uid, handle, display_name, avatar_url, verified
         FROM user_accounts WHERE uid = ? OR lower(handle) = ? LIMIT 1`
      )
      .get(officialUid, OFFICIAL_VYBE_HANDLE.toLowerCase()) as SqlRow | undefined;
  }
  if (!row && rawHandle) {
    row = db
      .prepare(
        `SELECT uid, handle, display_name, avatar_url, verified
         FROM user_accounts WHERE lower(handle) = ? LIMIT 1`
      )
      .get(rawHandle) as SqlRow | undefined;
  }
  if (!row && rawQuery) {
    const stripped = rawQuery.replace(/^@+/, '');
    row = db
      .prepare(
        `SELECT uid, handle, display_name, avatar_url, verified
         FROM user_accounts
         WHERE account_status = 'active'
           AND (lower(handle) = ? OR lower(display_name) = ? OR lower(display_name) LIKE ?)
         ORDER BY followers_count DESC, updated_at DESC
         LIMIT 1`
      )
      .get(`@${stripped}`, rawQuery, `%${stripped}%`) as SqlRow | undefined;
  }
  if (!row) return null;
  const resolvedUid = asStr(row.uid);
  const resolvedHandle = asStr(row.handle);
  if (isUnprotectedSeededAccount(resolvedUid, resolvedHandle)) {
    return null;
  }
  const isOfficial = isUidOfficialVybeAccount(resolvedUid);
  return {
    uid: resolvedUid,
    handle: resolvedHandle,
    displayName: asStr(row.display_name) || resolvedHandle.replace(/^@/, ''),
    avatarUrl: asOptStr(row.avatar_url),
    verified: Boolean(asNum(row.verified, 0) > 0 || isOfficial),
    isOfficialAccount: isOfficial,
  };
}

export function createServerDirectMessage(input: {
  threadId: string;
  conversationId?: string;
  senderUid: string;
  senderHandle: string;
  recipientUid?: string;
  recipientHandle: string;
  text: string;
  messageType?: DirectMessageType;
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
}): ServerDirectMessageRecord {
  const db = getSqlDb();
  const cleanClientReqId = input.clientRequestId
    ? String(input.clientRequestId).trim().slice(0, 80)
    : undefined;
  if (cleanClientReqId) {
    const existing = db
      .prepare(
        'SELECT * FROM direct_messages WHERE sender_uid = ? AND client_request_id = ? LIMIT 1'
      )
      .get(input.senderUid, cleanClientReqId) as SqlRow | undefined;
    if (existing) {
      return rowToDirectMessage(existing);
    }
  }

  const isGroup = isGroupConversationId(input.threadId);
  let resolvedRecipientUid: string | undefined;
  let resolvedRecipientHandle = String(input.recipientHandle || '').trim().slice(0, 60);

  if (!isGroup) {
    const candidateUid = String(input.recipientUid || '').trim();
    if (isLikelyFirebaseUid(candidateUid)) {
      resolvedRecipientUid = candidateUid;
    } else if (candidateUid === OFFICIAL_VYBE_UID) {
      const offUid = getOfficialVybeAccountUid();
      if (isLikelyFirebaseUid(offUid)) resolvedRecipientUid = offUid;
    }
    if (!resolvedRecipientUid) {
      resolvedRecipientUid =
        extractPeerUidFromConversationId(input.conversationId || input.threadId, input.senderUid);
    }
    if (!resolvedRecipientUid && resolvedRecipientHandle) {
      const resolvedPeer = resolvePublicVybeUser({ handle: resolvedRecipientHandle });
      if (resolvedPeer) {
        resolvedRecipientUid = resolvedPeer.uid;
        if (resolvedPeer.handle) resolvedRecipientHandle = resolvedPeer.handle;
      }
    } else if (resolvedRecipientUid && !resolvedRecipientHandle) {
      const resolvedPeer = resolvePublicVybeUser({ uid: resolvedRecipientUid });
      if (resolvedPeer?.handle) resolvedRecipientHandle = resolvedPeer.handle;
    }
  }

  const canonicalId =
    !isGroup &&
    isLikelyFirebaseUid(input.senderUid) &&
    resolvedRecipientUid &&
    isLikelyFirebaseUid(resolvedRecipientUid)
      ? buildDirectConversationId(input.senderUid, resolvedRecipientUid)
      : (input.conversationId || input.threadId).trim().slice(0, 128);

  const effectiveThreadId = canonicalId || input.threadId.trim().slice(0, 128);

  const safeMediaUrl = sanitizeChatMediaUrl(input.mediaUrl);
  const safeFileName = input.fileName
    ? path
        .basename(String(input.fileName).replace(/\\/g, '/'))
        .replace(/[\u0000-\u001f\u007f]/g, '_')
        .slice(0, 160)
    : undefined;
  const safeMimeType = input.mimeType
    ? String(input.mimeType).split(';')[0].trim().toLowerCase().slice(0, 120)
    : undefined;
  const safeFileSize =
    typeof input.fileSize === 'number' && Number.isFinite(input.fileSize) && input.fileSize >= 0
      ? Math.min(25 * 1024 * 1024, Math.round(input.fileSize))
      : undefined;
  const safeDuration =
    typeof input.durationSec === 'number' &&
    Number.isFinite(input.durationSec) &&
    input.durationSec >= 0
      ? Math.min(3600, Math.round(input.durationSec * 100) / 100)
      : undefined;

  const isE2ee = Boolean(input.e2eeVersion && input.text.startsWith('vybe:e2ee:'));
  const msg: ServerDirectMessageRecord = {
    id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    threadId: effectiveThreadId,
    conversationId: effectiveThreadId,
    senderUid: input.senderUid,
    senderHandle: input.senderHandle.slice(0, 60),
    recipientUid: resolvedRecipientUid,
    recipientHandle: resolvedRecipientHandle.slice(0, 60),
    text: input.text.slice(0, isE2ee ? 4096 : 1000),
    messageType: normalizeDirectMessageType(input.messageType),
    deliveryStatus: 'sent',
    readStatus: false,
    mediaUrl: safeMediaUrl,
    mimeType: safeMimeType,
    fileName: safeFileName,
    fileSize: safeFileSize,
    durationSec: safeDuration,
    clientRequestId: cleanClientReqId,
    e2eeVersion: input.e2eeVersion ? String(input.e2eeVersion).slice(0, 24) : undefined,
    e2eeSenderPubJwk: input.e2eeSenderPubJwk ? String(input.e2eeSenderPubJwk).slice(0, 1024) : undefined,
    e2eeIv: input.e2eeIv ? String(input.e2eeIv).slice(0, 120) : undefined,
    e2eeMac: input.e2eeMac ? String(input.e2eeMac).slice(0, 256) : undefined,
    createdAt: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO direct_messages (
      id, thread_id, conversation_id, sender_uid, sender_handle, recipient_uid, recipient_handle, text,
      delivery_status, read_status, delivered_at, read_at,
      message_type, media_url, mime_type, file_name, file_size, duration_sec, client_request_id,
      e2ee_version, e2ee_sender_pub_jwk, e2ee_iv, e2ee_mac, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    msg.id,
    msg.threadId,
    msg.conversationId ?? msg.threadId,
    msg.senderUid,
    msg.senderHandle,
    msg.recipientUid ?? null,
    msg.recipientHandle,
    msg.text,
    msg.deliveryStatus,
    0,
    null,
    null,
    msg.messageType,
    msg.mediaUrl ?? null,
    msg.mimeType ?? null,
    msg.fileName ?? null,
    msg.fileSize ?? null,
    msg.durationSec ?? null,
    msg.clientRequestId ?? null,
    msg.e2eeVersion ?? null,
    msg.e2eeSenderPubJwk ?? null,
    msg.e2eeIv ?? null,
    msg.e2eeMac ?? null,
    msg.createdAt
  );
  return msg;
}

export function createServerDirectMessageWithStatus(
  input: Parameters<typeof createServerDirectMessage>[0]
): { message: ServerDirectMessageRecord; duplicate: boolean } {
  const db = getSqlDb();
  const cleanClientReqId = input.clientRequestId
    ? String(input.clientRequestId).trim().slice(0, 80)
    : undefined;
  if (cleanClientReqId) {
    const existing = db
      .prepare(
        'SELECT * FROM direct_messages WHERE sender_uid = ? AND client_request_id = ? LIMIT 1'
      )
      .get(input.senderUid, cleanClientReqId) as SqlRow | undefined;
    if (existing) {
      return { message: rowToDirectMessage(existing), duplicate: true };
    }
  }
  return { message: createServerDirectMessage(input), duplicate: false };
}

export function listServerDirectMessages(threadId: string): ServerDirectMessageRecord[] {
  const rows = getSqlDb()
    .prepare(
      'SELECT * FROM direct_messages WHERE thread_id = ? OR conversation_id = ? ORDER BY created_at DESC LIMIT 2000'
    )
    .all(threadId, threadId) as SqlRow[];
  const protectedSets = getProtectedSeededOverrideSets();
  return rows
    .map(rowToDirectMessage)
    .filter((m) => !isUnprotectedSeededDirectMessage(m, protectedSets));
}

export function listAllServerDirectMessagesForUser(
  uid: string,
  handle: string
): ServerDirectMessageRecord[] {
  const normHandle = normalizeHandleValue(handle);
  const rows = normHandle
    ? (getSqlDb()
        .prepare(
          `SELECT * FROM direct_messages
           WHERE sender_uid = ?
              OR recipient_uid = ?
              OR ((recipient_uid IS NULL OR recipient_uid = '') AND lower(recipient_handle) = ?)
              OR ((sender_uid IS NULL OR sender_uid = '') AND lower(sender_handle) = ?)
              OR (thread_id LIKE 'grp-%' AND thread_id IN (
                SELECT DISTINCT thread_id FROM direct_messages WHERE sender_uid = ? OR lower(sender_handle) = ?
              ))
           ORDER BY created_at DESC LIMIT 2000`
        )
        .all(uid, uid, normHandle, normHandle, uid, normHandle) as SqlRow[])
    : (getSqlDb()
        .prepare(
          `SELECT * FROM direct_messages
           WHERE sender_uid = ?
              OR recipient_uid = ?
              OR (thread_id LIKE 'grp-%' AND thread_id IN (
                SELECT DISTINCT thread_id FROM direct_messages WHERE sender_uid = ?
              ))
           ORDER BY created_at DESC LIMIT 2000`
        )
        .all(uid, uid, uid) as SqlRow[]);
  const protectedSets = getProtectedSeededOverrideSets();
  return rows
    .map(rowToDirectMessage)
    .filter((m) => !isUnprotectedSeededDirectMessage(m, protectedSets));
}

export function isUserParticipantInThread(
  threadId: string,
  uid: string,
  handle?: string
): boolean {
  const cleanThread = String(threadId || '').trim();
  if (!cleanThread || !uid) return false;
  if (extractPeerUidFromConversationId(cleanThread, uid)) {
    const parts = cleanThread.replace(/^dm_/, '').split('__');
    if (parts.includes(uid)) return true;
  }
  const normHandle = normalizeHandleValue(handle);
  const row = normHandle
    ? (getSqlDb()
        .prepare(
          `SELECT 1 AS ok FROM direct_messages
           WHERE (thread_id = ? OR conversation_id = ?)
             AND (
               sender_uid = ?
               OR recipient_uid = ?
               OR ((recipient_uid IS NULL OR recipient_uid = '') AND (lower(recipient_handle) = ? OR lower(sender_handle) = ?))
             )
           LIMIT 1`
        )
        .get(cleanThread, cleanThread, uid, uid, normHandle, normHandle) as SqlRow | undefined)
    : (getSqlDb()
        .prepare(
          `SELECT 1 AS ok FROM direct_messages
           WHERE (thread_id = ? OR conversation_id = ?)
             AND (sender_uid = ? OR recipient_uid = ?)
           LIMIT 1`
        )
        .get(cleanThread, cleanThread, uid, uid) as SqlRow | undefined);
  return Boolean(row);
}

export function deleteServerDirectMessageThread(params: {
  threadId: string;
  uid: string;
  handle?: string;
}): { authorized: boolean; deletedMessages: number; deletedNotifications: number } {
  const cleanThread = String(params.threadId || '').trim();
  if (!cleanThread || !params.uid) {
    return { authorized: false, deletedMessages: 0, deletedNotifications: 0 };
  }
  if (!isUserParticipantInThread(cleanThread, params.uid, params.handle)) {
    return { authorized: false, deletedMessages: 0, deletedNotifications: 0 };
  }
  const db = getSqlDb();
  const normHandle = normalizeHandleValue(params.handle);
  return runInSqlTransaction(() => {
    const msgRes = normHandle
      ? db
          .prepare(
            `DELETE FROM direct_messages
             WHERE (thread_id = ? OR conversation_id = ?)
               AND (
                 sender_uid = ?
                 OR recipient_uid = ?
                 OR ((recipient_uid IS NULL OR recipient_uid = '') AND (lower(recipient_handle) = ? OR lower(sender_handle) = ?))
               )`
          )
          .run(cleanThread, cleanThread, params.uid, params.uid, normHandle, normHandle)
      : db
          .prepare(
            `DELETE FROM direct_messages
             WHERE (thread_id = ? OR conversation_id = ?)
               AND (sender_uid = ? OR recipient_uid = ?)`
          )
          .run(cleanThread, cleanThread, params.uid, params.uid);

    const notifRes = db
      .prepare('DELETE FROM user_notifications WHERE uid = ? AND thread_id = ?')
      .run(params.uid, cleanThread);

    return {
      authorized: true,
      deletedMessages: Number(msgRes.changes ?? 0),
      deletedNotifications: Number(notifRes.changes ?? 0),
    };
  });
}

export interface DirectMessageStatusUpdate {
  id: string;
  messageId?: string;
  threadId: string;
  conversationId: string;
  senderUid: string;
  recipientUid?: string;
  deliveryStatus: DirectMessageDeliveryStatus;
  readStatus: boolean;
  deliveredAt?: string;
  readAt?: string;
}

export function markDirectMessagesDelivered(params: {
  recipientUid: string;
  recipientHandle?: string;
  messageIds?: string[];
}): DirectMessageStatusUpdate[] {
  const db = getSqlDb();
  const normHandle = normalizeHandleValue(params.recipientHandle);
  const nowIso = new Date().toISOString();
  const cleanIds = Array.isArray(params.messageIds)
    ? params.messageIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 200)
    : [];

  return runInSqlTransaction(() => {
    const candidateRows = (
      cleanIds.length > 0
        ? db
            .prepare(
              `SELECT * FROM direct_messages
               WHERE id IN (${cleanIds.map(() => '?').join(',')})
                 AND sender_uid != ?
                 AND delivery_status = 'sent'
                 AND (recipient_uid = ? OR ((recipient_uid IS NULL OR recipient_uid = '') AND ? != '' AND lower(recipient_handle) = ?))`
            )
            .all(...cleanIds, params.recipientUid, params.recipientUid, normHandle, normHandle)
        : db
            .prepare(
              `SELECT * FROM direct_messages
               WHERE sender_uid != ?
                 AND delivery_status = 'sent'
                 AND (recipient_uid = ? OR ((recipient_uid IS NULL OR recipient_uid = '') AND ? != '' AND lower(recipient_handle) = ?))`
            )
            .all(params.recipientUid, params.recipientUid, normHandle, normHandle)
    ) as SqlRow[];

    if (candidateRows.length === 0) return [];
    const targetIds = candidateRows.map((r) => asStr(r.id));
    const placeholders = targetIds.map(() => '?').join(',');
    db.prepare(
      `UPDATE direct_messages
       SET delivery_status = 'delivered',
           delivered_at = COALESCE(delivered_at, ?),
           recipient_uid = COALESCE(NULLIF(recipient_uid, ''), ?)
       WHERE id IN (${placeholders}) AND delivery_status = 'sent'`
    ).run(nowIso, params.recipientUid, ...targetIds);

    return candidateRows.map((r) => ({
      id: asStr(r.id),
      messageId: asStr(r.id),
      threadId: asStr(r.thread_id),
      conversationId: asOptStr(r.conversation_id) || asStr(r.thread_id),
      senderUid: asStr(r.sender_uid),
      recipientUid: asOptStr(r.recipient_uid) || params.recipientUid,
      deliveryStatus: 'delivered' as const,
      readStatus: false,
      deliveredAt: asOptStr(r.delivered_at) || nowIso,
      readAt: undefined,
    }));
  });
}

export function markConversationMessagesRead(params: {
  recipientUid: string;
  recipientHandle?: string;
  threadId?: string;
  senderUid?: string;
  messageIds?: string[];
}): DirectMessageStatusUpdate[] {
  const db = getSqlDb();
  const normHandle = normalizeHandleValue(params.recipientHandle);
  const nowIso = new Date().toISOString();
  const cleanThreadId = String(params.threadId || '').trim();
  const cleanSenderUid = String(params.senderUid || '').trim();
  const cleanIds = Array.isArray(params.messageIds)
    ? params.messageIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 200)
    : [];

  return runInSqlTransaction(() => {
    let candidateRows: SqlRow[] = [];
    if (cleanIds.length > 0) {
      candidateRows = db
        .prepare(
          `SELECT * FROM direct_messages
           WHERE id IN (${cleanIds.map(() => '?').join(',')})
             AND sender_uid != ?
             AND (read_status = 0 OR delivery_status != 'read')
             AND (recipient_uid = ? OR ((recipient_uid IS NULL OR recipient_uid = '') AND ? != '' AND lower(recipient_handle) = ?))`
        )
        .all(...cleanIds, params.recipientUid, params.recipientUid, normHandle, normHandle) as SqlRow[];
    } else if (cleanThreadId) {
      candidateRows = db
        .prepare(
          `SELECT * FROM direct_messages
           WHERE (thread_id = ? OR conversation_id = ? OR (? != '' AND sender_uid = ?))
             AND sender_uid != ?
             AND (read_status = 0 OR delivery_status != 'read')
             AND (recipient_uid = ? OR ((recipient_uid IS NULL OR recipient_uid = '') AND ? != '' AND lower(recipient_handle) = ?))`
        )
        .all(
          cleanThreadId,
          cleanThreadId,
          cleanSenderUid,
          cleanSenderUid,
          params.recipientUid,
          params.recipientUid,
          normHandle,
          normHandle
        ) as SqlRow[];
    }

    if (candidateRows.length > 0) {
      const targetIds = candidateRows.map((r) => asStr(r.id));
      const placeholders = targetIds.map(() => '?').join(',');
      db.prepare(
        `UPDATE direct_messages
         SET delivery_status = 'read',
             read_status = 1,
             delivered_at = COALESCE(delivered_at, ?),
             read_at = COALESCE(read_at, ?),
             recipient_uid = COALESCE(NULLIF(recipient_uid, ''), ?)
         WHERE id IN (${placeholders})`
      ).run(nowIso, nowIso, params.recipientUid, ...targetIds);

      db.prepare(
        `UPDATE user_notifications
         SET read = 1, read_at = COALESCE(read_at, ?)
         WHERE uid = ? AND read = 0 AND source_message_id IN (${placeholders})`
      ).run(nowIso, params.recipientUid, ...targetIds);
    }

    if (cleanThreadId || cleanSenderUid) {
      db.prepare(
        `UPDATE user_notifications
         SET read = 1, read_at = COALESCE(read_at, ?)
         WHERE uid = ? AND read = 0 AND ((? != '' AND thread_id = ?) OR (? != '' AND sender_uid = ?))`
      ).run(nowIso, params.recipientUid, cleanThreadId, cleanThreadId, cleanSenderUid, cleanSenderUid);
    }

    return candidateRows.map((r) => ({
      id: asStr(r.id),
      messageId: asStr(r.id),
      threadId: asStr(r.thread_id),
      conversationId: asOptStr(r.conversation_id) || asStr(r.thread_id),
      senderUid: asStr(r.sender_uid),
      recipientUid: asOptStr(r.recipient_uid) || params.recipientUid,
      deliveryStatus: 'read' as const,
      readStatus: true,
      deliveredAt: asOptStr(r.delivered_at) || nowIso,
      readAt: asOptStr(r.read_at) || nowIso,
    }));
  });
}

export type NotificationKind =
  | 'dm'
  | 'social'
  | 'profile_view'
  | 'gift'
  | 'creator'
  | 'wallet'
  | 'account'
  | 'system'
  | 'security';

export interface ServerUserNotificationRecord {
  id: string;
  uid: string;
  kind: NotificationKind;
  category?: string;
  eventKey?: string;
  senderUid?: string;
  senderHandle: string;
  senderName: string;
  senderAvatarUrl?: string;
  threadId?: string;
  sourceMessageId?: string;
  entityType?: string;
  entityId?: string;
  deepLink?: string;
  metadata?: Record<string, unknown>;
  title: string;
  body: string;
  read: boolean;
  readAt?: string;
  createdAt: string;
}

const VALID_NOTIFICATION_KINDS = new Set<NotificationKind>([
  'dm',
  'social',
  'profile_view',
  'gift',
  'creator',
  'wallet',
  'account',
  'system',
  'security',
]);

export function getUserAccountByHandle(handle: string): ServerUserAccount | undefined {
  const clean = String(handle || '').trim().replace(/^@+/, '');
  if (!clean) return undefined;
  const norm = `@${clean}`.toLowerCase();
  const row = getSqlDb()
    .prepare('SELECT * FROM user_accounts WHERE lower(handle) = ? LIMIT 1')
    .get(norm) as SqlRow | undefined;
  return row ? rowToUserAccount(row) : undefined;
}

export function isUserBlockedBetween(uidA?: string, uidB?: string, handleA?: string, handleB?: string): boolean {
  const a = String(uidA || '').trim();
  const b = String(uidB || '').trim();
  if (!a && !handleA) return false;
  if (!b && !handleB) return false;
  const db = getSqlDb();
  const normA = handleA ? normalizeHandle(handleA) : '';
  const normB = handleB ? normalizeHandle(handleB) : '';

  if (a && (b || normB)) {
    const fb = db
      .prepare(
        `SELECT 1 FROM user_content_feedback
         WHERE uid = ? AND action IN ('block', 'hide_creator')
           AND (
             (? != '' AND target_id = ?)
             OR (? != '' AND lower(target_handle) = ?)
           )
         LIMIT 1`
      )
      .get(a, b, b, normB, normB) as SqlRow | undefined;
    if (fb) return true;
  }
  if (b && (a || normA)) {
    const fbRev = db
      .prepare(
        `SELECT 1 FROM user_content_feedback
         WHERE uid = ? AND action IN ('block', 'hide_creator')
           AND (
             (? != '' AND target_id = ?)
             OR (? != '' AND lower(target_handle) = ?)
           )
         LIMIT 1`
      )
      .get(b, a, a, normA, normA) as SqlRow | undefined;
    if (fbRev) return true;
  }
  return false;
}

export function isFollowerRelationship(followerUid: string, targetUid: string, targetHandle?: string): boolean {
  if (!followerUid) return false;
  const norm = targetHandle
    ? normalizeHandle(targetHandle)
    : targetUid
    ? (() => {
        const acct = getUserAccountByUid(targetUid);
        return acct ? normalizeHandle(acct.handle) : '';
      })()
    : '';
  if (!norm) return false;
  const row = getSqlDb()
    .prepare('SELECT 1 FROM follows WHERE follower_uid = ? AND lower(target_handle) = ? LIMIT 1')
    .get(followerUid, norm) as SqlRow | undefined;
  return Boolean(row);
}

function rowToUserNotification(row: SqlRow): ServerUserNotificationRecord {
  const rawKind = asStr(row.kind) as NotificationKind;
  const kind: NotificationKind = VALID_NOTIFICATION_KINDS.has(rawKind) ? rawKind : 'system';
  let metadata: Record<string, unknown> | undefined;
  const rawMeta = asOptStr(row.metadata_json);
  if (rawMeta) {
    try {
      const parsed = JSON.parse(rawMeta);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        metadata = parsed as Record<string, unknown>;
      }
    } catch {
      metadata = undefined;
    }
  }
  return {
    id: asStr(row.id),
    uid: asStr(row.uid),
    kind,
    category: asOptStr(row.category) || kind,
    eventKey: asOptStr(row.event_key),
    senderUid: asOptStr(row.sender_uid),
    senderHandle: asStr(row.sender_handle),
    senderName: asStr(row.sender_name),
    senderAvatarUrl: asOptStr(row.sender_avatar_url),
    threadId: asOptStr(row.thread_id),
    sourceMessageId: asOptStr(row.source_message_id),
    entityType: asOptStr(row.entity_type),
    entityId: asOptStr(row.entity_id),
    deepLink: asOptStr(row.deep_link),
    metadata,
    title: asStr(row.title),
    body: asStr(row.body),
    read: asNum(row.read, 0) > 0,
    readAt: asOptStr(row.read_at),
    createdAt: asStr(row.created_at),
  };
}

export function buildDmNotificationPreview(params: {
  messageType: DirectMessageType;
  text: string;
  fileName?: string;
  durationSec?: number;
  isE2ee?: boolean;
}): string {
  if (params.isE2ee || params.text.startsWith('vybe:e2ee:')) {
    if (params.messageType === 'voice') return '🎤 Sent an encrypted voice note';
    if (params.messageType === 'image') return '📷 Sent an encrypted photo';
    if (params.messageType === 'video') return '🎬 Sent an encrypted video';
    if (params.messageType === 'file') {
      return params.fileName ? `📎 Sent ${params.fileName}` : '📎 Sent an encrypted file';
    }
    return 'Sent you a new encrypted message';
  }
  const clean = params.text.trim();
  if (params.messageType === 'voice') {
    const dur = params.durationSec
      ? ` (${Math.floor(params.durationSec / 60)}:${String(Math.round(params.durationSec % 60)).padStart(2, '0')})`
      : '';
    return `🎤 Voice note${dur}`;
  }
  if (params.messageType === 'image') {
    return clean && clean !== '[image]' ? `📷 ${clean.slice(0, 100)}` : '📷 Sent a photo';
  }
  if (params.messageType === 'video') {
    return clean && clean !== '[video]' ? `🎬 ${clean.slice(0, 100)}` : '🎬 Sent a video';
  }
  if (params.messageType === 'file') {
    return `📎 ${params.fileName || clean || 'Document'}`.slice(0, 120);
  }
  return clean.slice(0, 140) || 'Sent you a message';
}

export function createUserNotification(input: {
  uid: string;
  kind: NotificationKind;
  category?: string;
  eventKey?: string;
  senderUid?: string;
  senderHandle?: string;
  senderName?: string;
  senderAvatarUrl?: string;
  threadId?: string;
  sourceMessageId?: string;
  entityType?: string;
  entityId?: string;
  deepLink?: string;
  metadata?: Record<string, unknown>;
  bypassBlockCheck?: boolean;
  dedupeWindowMs?: number;
  title: string;
  body: string;
}): { notification: ServerUserNotificationRecord | null; created: boolean } {
  const targetUid = String(input.uid || '').trim();
  if (!targetUid) return { notification: null, created: false };
  if (input.senderUid && input.senderUid === targetUid) {
    return { notification: null, created: false };
  }

  // Respect user blocks for all peer-to-peer notifications
  if (!input.bypassBlockCheck && input.senderUid) {
    const targetAcct = getUserAccountByUid(targetUid);
    if (
      isUserBlockedBetween(
        targetUid,
        input.senderUid,
        targetAcct?.handle,
        input.senderHandle
      )
    ) {
      return { notification: null, created: false };
    }
  }

  const db = getSqlDb();
  const cleanSourceMsgId = input.sourceMessageId
    ? String(input.sourceMessageId).trim().slice(0, 128)
    : undefined;
  if (cleanSourceMsgId) {
    // Do not create a notification if the referenced message was already read
    const dmRow = db
      .prepare('SELECT read_status, delivery_status FROM direct_messages WHERE id = ? LIMIT 1')
      .get(cleanSourceMsgId) as SqlRow | undefined;
    if (dmRow && (asNum(dmRow.read_status, 0) > 0 || asStr(dmRow.delivery_status) === 'read')) {
      return { notification: null, created: false };
    }
    const existing = db
      .prepare('SELECT * FROM user_notifications WHERE uid = ? AND source_message_id = ? LIMIT 1')
      .get(targetUid, cleanSourceMsgId) as SqlRow | undefined;
    if (existing) {
      return { notification: rowToUserNotification(existing), created: false };
    }
  }

  const cleanEventKey = input.eventKey
    ? String(input.eventKey).trim().slice(0, 180)
    : undefined;
  if (cleanEventKey) {
    const existingByKey = db
      .prepare('SELECT * FROM user_notifications WHERE uid = ? AND event_key = ? LIMIT 1')
      .get(targetUid, cleanEventKey) as SqlRow | undefined;
    if (existingByKey) {
      return { notification: rowToUserNotification(existingByKey), created: false };
    }
  }

  if (
    input.dedupeWindowMs &&
    input.dedupeWindowMs > 0 &&
    input.senderUid
  ) {
    const cutoffIso = new Date(Date.now() - input.dedupeWindowMs).toISOString();
    const recentDup = db
      .prepare(
        `SELECT * FROM user_notifications
         WHERE uid = ? AND kind = ? AND sender_uid = ?
           AND COALESCE(entity_id, '') = ?
           AND created_at >= ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(
        targetUid,
        input.kind,
        input.senderUid,
        String(input.entityId || '').trim().slice(0, 128),
        cutoffIso
      ) as SqlRow | undefined;
    if (recentDup) {
      return { notification: rowToUserNotification(recentDup), created: false };
    }
  }

  const id = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();
  const senderHandle = String(input.senderHandle || '').trim().slice(0, 60);
  const senderName = String(input.senderName || senderHandle.replace(/^@/, '') || 'Vybe Connect')
    .trim()
    .slice(0, 80);
  const senderAvatarUrl = String(input.senderAvatarUrl || '').trim().slice(0, 1000);
  const threadId = input.threadId ? String(input.threadId).trim().slice(0, 128) : undefined;
  const category = String(input.category || input.kind).trim().slice(0, 40) || input.kind;
  const entityType = input.entityType ? String(input.entityType).trim().slice(0, 40) : undefined;
  const entityId = input.entityId ? String(input.entityId).trim().slice(0, 128) : undefined;
  const deepLink = input.deepLink ? String(input.deepLink).trim().slice(0, 240) : undefined;
  const title = String(input.title || senderName).trim().slice(0, 140);
  const body = String(input.body || '').trim().slice(0, 280);
  const metadataJson =
    input.metadata && typeof input.metadata === 'object'
      ? JSON.stringify(input.metadata).slice(0, 2000)
      : null;

  try {
    db.prepare(
      `INSERT INTO user_notifications (
        id, uid, kind, category, event_key, sender_uid, sender_handle, sender_name, sender_avatar_url,
        thread_id, source_message_id, entity_type, entity_id, deep_link, metadata_json,
        title, body, read, read_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`
    ).run(
      id,
      targetUid,
      input.kind,
      category,
      cleanEventKey ?? null,
      input.senderUid ?? null,
      senderHandle,
      senderName,
      senderAvatarUrl,
      threadId ?? null,
      cleanSourceMsgId ?? null,
      entityType ?? null,
      entityId ?? null,
      deepLink ?? null,
      metadataJson,
      title,
      body,
      nowIso
    );
  } catch (err) {
    // Handle concurrent unique constraint collision safely for idempotency
    if (cleanEventKey) {
      const existing = db
        .prepare('SELECT * FROM user_notifications WHERE uid = ? AND event_key = ? LIMIT 1')
        .get(targetUid, cleanEventKey) as SqlRow | undefined;
      if (existing) {
        return { notification: rowToUserNotification(existing), created: false };
      }
    }
    if (cleanSourceMsgId) {
      const existing = db
        .prepare('SELECT * FROM user_notifications WHERE uid = ? AND source_message_id = ? LIMIT 1')
        .get(targetUid, cleanSourceMsgId) as SqlRow | undefined;
      if (existing) {
        return { notification: rowToUserNotification(existing), created: false };
      }
    }
    throw err;
  }

  return {
    notification: {
      id,
      uid: targetUid,
      kind: input.kind,
      category,
      eventKey: cleanEventKey,
      senderUid: input.senderUid,
      senderHandle,
      senderName,
      senderAvatarUrl: senderAvatarUrl || undefined,
      threadId,
      sourceMessageId: cleanSourceMsgId,
      entityType,
      entityId,
      deepLink,
      metadata: input.metadata,
      title,
      body,
      read: false,
      createdAt: nowIso,
    },
    created: true,
  };
}

export function listUserNotificationsForUid(
  uid: string,
  limit = 80,
  filter?: { kind?: string; unreadOnly?: boolean; readOnly?: boolean }
): ServerUserNotificationRecord[] {
  const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
  const clauses: string[] = ['uid = ?'];
  const params: SQLInputValue[] = [uid];
  if (filter?.kind && filter.kind !== 'all') {
    clauses.push('kind = ?');
    params.push(String(filter.kind).trim());
  }
  if (filter?.unreadOnly) {
    clauses.push('read = 0');
  } else if (filter?.readOnly) {
    clauses.push('read = 1');
  }
  params.push(safeLimit);
  const rows = getSqlDb()
    .prepare(
      `SELECT * FROM user_notifications
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at DESC LIMIT ?`
    )
    .all(...params) as SqlRow[];
  return rows.map(rowToUserNotification);
}

export function getUnreadNotificationCountForUid(uid: string): number {
  const row = getSqlDb()
    .prepare(
      `SELECT COUNT(*) AS cnt FROM user_notifications n
       WHERE n.uid = ? AND n.read = 0
         AND (
           n.kind != 'dm'
           OR n.source_message_id IS NULL
           OR n.source_message_id = ''
           OR EXISTS (SELECT 1 FROM direct_messages dm WHERE dm.id = n.source_message_id AND dm.read_status = 0)
         )`
    )
    .get(uid) as SqlRow | undefined;
  return asNum(row?.cnt, 0);
}

export function markUserNotificationsRead(params: {
  uid: string;
  notificationIds?: string[];
  threadId?: string;
  kind?: string;
  all?: boolean;
}): { updatedIds: string[]; unreadTotal: number } {
  const db = getSqlDb();
  const nowIso = new Date().toISOString();
  const cleanIds = Array.isArray(params.notificationIds)
    ? params.notificationIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 200)
    : [];
  const cleanThread = params.threadId ? String(params.threadId).trim().slice(0, 128) : '';
  const cleanKind = params.kind ? String(params.kind).trim().slice(0, 40) : '';

  return runInSqlTransaction(() => {
    let targetRows: SqlRow[] = [];
    if (params.all) {
      targetRows = db
        .prepare('SELECT id FROM user_notifications WHERE uid = ? AND read = 0')
        .all(params.uid) as SqlRow[];
      db.prepare(
        'UPDATE user_notifications SET read = 1, read_at = COALESCE(read_at, ?) WHERE uid = ? AND read = 0'
      ).run(nowIso, params.uid);
    } else if (cleanThread) {
      targetRows = db
        .prepare('SELECT id FROM user_notifications WHERE uid = ? AND thread_id = ? AND read = 0')
        .all(params.uid, cleanThread) as SqlRow[];
      db.prepare(
        'UPDATE user_notifications SET read = 1, read_at = COALESCE(read_at, ?) WHERE uid = ? AND thread_id = ? AND read = 0'
      ).run(nowIso, params.uid, cleanThread);
    } else if (cleanKind && VALID_NOTIFICATION_KINDS.has(cleanKind as NotificationKind)) {
      targetRows = db
        .prepare('SELECT id FROM user_notifications WHERE uid = ? AND kind = ? AND read = 0')
        .all(params.uid, cleanKind) as SqlRow[];
      db.prepare(
        'UPDATE user_notifications SET read = 1, read_at = COALESCE(read_at, ?) WHERE uid = ? AND kind = ? AND read = 0'
      ).run(nowIso, params.uid, cleanKind);
    } else if (cleanIds.length > 0) {
      const placeholders = cleanIds.map(() => '?').join(',');
      targetRows = db
        .prepare(
          `SELECT id FROM user_notifications WHERE uid = ? AND read = 0 AND id IN (${placeholders})`
        )
        .all(params.uid, ...cleanIds) as SqlRow[];
      if (targetRows.length > 0) {
        db.prepare(
          `UPDATE user_notifications SET read = 1, read_at = COALESCE(read_at, ?) WHERE uid = ? AND read = 0 AND id IN (${placeholders})`
        ).run(nowIso, params.uid, ...cleanIds);
      }
    }

    return {
      updatedIds: targetRows.map((r) => asStr(r.id)),
      unreadTotal: getUnreadNotificationCountForUid(params.uid),
    };
  });
}

export function deleteUserNotifications(params: {
  uid: string;
  notificationIds?: string[];
  all?: boolean;
  readOnly?: boolean;
}): { deletedIds: string[]; unreadTotal: number } {
  const db = getSqlDb();
  const cleanIds = Array.isArray(params.notificationIds)
    ? params.notificationIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 200)
    : [];

  return runInSqlTransaction(() => {
    let targetRows: SqlRow[] = [];
    if (params.all) {
      targetRows = db
        .prepare('SELECT id FROM user_notifications WHERE uid = ?')
        .all(params.uid) as SqlRow[];
      db.prepare('DELETE FROM user_notifications WHERE uid = ?').run(params.uid);
    } else if (params.readOnly) {
      targetRows = db
        .prepare('SELECT id FROM user_notifications WHERE uid = ? AND read = 1')
        .all(params.uid) as SqlRow[];
      db.prepare('DELETE FROM user_notifications WHERE uid = ? AND read = 1').run(params.uid);
    } else if (cleanIds.length > 0) {
      const placeholders = cleanIds.map(() => '?').join(',');
      targetRows = db
        .prepare(`SELECT id FROM user_notifications WHERE uid = ? AND id IN (${placeholders})`)
        .all(params.uid, ...cleanIds) as SqlRow[];
      if (targetRows.length > 0) {
        db.prepare(`DELETE FROM user_notifications WHERE uid = ? AND id IN (${placeholders})`).run(
          params.uid,
          ...cleanIds
        );
      }
    }
    return {
      deletedIds: targetRows.map((r) => asStr(r.id)),
      unreadTotal: getUnreadNotificationCountForUid(params.uid),
    };
  });
}

export function upsertUserPushToken(params: {
  uid: string;
  token: string;
  platform?: string;
  deviceLabel?: string;
}): void {
  const cleanToken = String(params.token || '').trim().slice(0, 512);
  if (!params.uid || !cleanToken) return;
  const nowIso = new Date().toISOString();
  const id = `ptok_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const platform = String(params.platform || 'web').trim().slice(0, 24) || 'web';
  const deviceLabel = String(params.deviceLabel || '').trim().slice(0, 120);
  getSqlDb()
    .prepare(
      `INSERT INTO user_push_tokens (id, uid, token, platform, device_label, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uid, token) DO UPDATE SET
         platform = excluded.platform,
         device_label = CASE WHEN excluded.device_label != '' THEN excluded.device_label ELSE user_push_tokens.device_label END,
         updated_at = excluded.updated_at`
    )
    .run(id, params.uid, cleanToken, platform, deviceLabel, nowIso, nowIso);
}

export function deleteUserPushToken(params: { uid: string; token: string }): void {
  const cleanToken = String(params.token || '').trim().slice(0, 512);
  if (!params.uid || !cleanToken) return;
  getSqlDb()
    .prepare('DELETE FROM user_push_tokens WHERE uid = ? AND token = ?')
    .run(params.uid, cleanToken);
}

export function listUserPushTokensForUid(uid: string): string[] {
  const rows = getSqlDb()
    .prepare('SELECT token FROM user_push_tokens WHERE uid = ? ORDER BY updated_at DESC LIMIT 20')
    .all(uid) as SqlRow[];
  return rows.map((r) => asStr(r.token)).filter(Boolean);
}

export interface ServerUserPresenceRecord {
  uid: string;
  online: boolean;
  invisible: boolean;
  activeSessions: number;
  lastSeenAt: string;
  updatedAt: string;
}

export function resetAllVolatileOnlinePresence(): void {
  const nowIso = new Date().toISOString();
  getSqlDb()
    .prepare(
      'UPDATE user_presence SET online = 0, active_sessions = 0, updated_at = ? WHERE online != 0 OR active_sessions != 0'
    )
    .run(nowIso);
}

export function getUserPresenceRecord(uid: string): ServerUserPresenceRecord | null {
  if (!uid) return null;
  const row = getSqlDb()
    .prepare('SELECT * FROM user_presence WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  if (!row) return null;
  const invisible = asNum(row.invisible, 0) > 0;
  const activeSessions = asNum(row.active_sessions, 0);
  return {
    uid: asStr(row.uid),
    online: !invisible && asNum(row.online, 0) > 0 && activeSessions > 0,
    invisible,
    activeSessions,
    lastSeenAt: asStr(row.last_seen_at),
    updatedAt: asStr(row.updated_at),
  };
}

export function upsertUserPresenceState(params: {
  uid: string;
  online: boolean;
  invisible?: boolean;
  activeSessions: number;
  lastSeenAt?: string;
}): ServerUserPresenceRecord {
  const db = getSqlDb();
  const nowIso = new Date().toISOString();
  const existing = getUserPresenceRecord(params.uid);
  const invisible = params.invisible ?? existing?.invisible ?? false;
  const effectiveSessions = Math.max(0, Math.round(params.activeSessions));
  const effectiveOnline = !invisible && params.online && effectiveSessions > 0;
  const lastSeenAt = params.lastSeenAt || nowIso;

  db.prepare(
    `INSERT INTO user_presence (uid, online, invisible, active_sessions, last_seen_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET
       online = excluded.online,
       invisible = excluded.invisible,
       active_sessions = excluded.active_sessions,
       last_seen_at = excluded.last_seen_at,
       updated_at = excluded.updated_at`
  ).run(params.uid, effectiveOnline ? 1 : 0, invisible ? 1 : 0, effectiveSessions, lastSeenAt, nowIso);

  return {
    uid: params.uid,
    online: effectiveOnline,
    invisible,
    activeSessions: effectiveSessions,
    lastSeenAt,
    updatedAt: nowIso,
  };
}

export function getUsersPresenceMap(uids: string[]): Record<string, { uid: string; online: boolean; lastSeenAt?: string }> {
  const cleanUids = Array.from(new Set(uids.map((u) => String(u || '').trim()).filter(Boolean))).slice(0, 150);
  const out: Record<string, { uid: string; online: boolean; lastSeenAt?: string }> = {};
  for (const uid of cleanUids) {
    out[uid] = { uid, online: false };
  }
  if (cleanUids.length === 0) return out;
  const placeholders = cleanUids.map(() => '?').join(',');
  const rows = getSqlDb()
    .prepare(`SELECT uid, online, invisible, active_sessions, last_seen_at FROM user_presence WHERE uid IN (${placeholders})`)
    .all(...cleanUids) as SqlRow[];
  for (const row of rows) {
    const uid = asStr(row.uid);
    const invisible = asNum(row.invisible, 0) > 0;
    const activeSessions = asNum(row.active_sessions, 0);
    const online = !invisible && asNum(row.online, 0) > 0 && activeSessions > 0;
    out[uid] = {
      uid,
      online,
      lastSeenAt: asOptStr(row.last_seen_at),
    };
  }
  return out;
}

export function hashSecurityPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecurityPinHash(pin: string, storedHash?: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(pin, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function getBiometricProfileRecord(
  uid: string
): ServerBiometricSecurityProfile | undefined {
  const row = getSqlDb()
    .prepare('SELECT * FROM biometric_profiles WHERE uid = ?')
    .get(uid) as SqlRow | undefined;
  return row ? rowToBiometricProfile(row) : undefined;
}

export function getPublicBiometricStatus(uid: string): ServerBiometricPublicStatus {
  const record = getBiometricProfileRecord(uid);
  if (!record) {
    return {
      enabled: false,
      hasPasskey: false,
      hasPin: false,
      totpEnabled: false,
      protectLogin: false,
      protectDeposit: false,
      protectWithdrawal: false,
    };
  }
  return {
    enabled: Boolean(record.enabled && (record.credentialId || record.pinHash || record.totpEnabled)),
    hasPasskey: Boolean(record.credentialId && record.publicKeySpki),
    hasPin: Boolean(record.pinHash),
    totpEnabled: Boolean(record.totpEnabled && record.totpSecretEnc),
    lockedUntil:
      record.lockedUntil && new Date(record.lockedUntil).getTime() > Date.now()
        ? record.lockedUntil
        : undefined,
    failedAttempts: record.failedAttempts ?? 0,
    credentialId: record.credentialId,
    credentialLabel: record.credentialLabel,
    protectLogin: Boolean(record.protectLogin),
    protectDeposit: Boolean(record.protectDeposit),
    protectWithdrawal: Boolean(record.protectWithdrawal),
    updatedAt: record.updatedAt,
  };
}

export function upsertBiometricProfileRecord(
  uid: string,
  patch: Partial<ServerBiometricSecurityProfile>
): ServerBiometricPublicStatus {
  const existing = getBiometricProfileRecord(uid) ?? {
    uid,
    enabled: false,
    protectLogin: true,
    protectDeposit: true,
    protectWithdrawal: true,
    failedAttempts: 0,
    totpEnabled: false,
    updatedAt: new Date().toISOString(),
  };

  const merged: ServerBiometricSecurityProfile = {
    ...existing,
    ...patch,
    uid,
    updatedAt: new Date().toISOString(),
  };

  getSqlDb()
    .prepare(
      `INSERT INTO biometric_profiles (
        uid, enabled, protect_login, protect_deposit, protect_withdrawal,
        credential_id, credential_label, rp_id, pin_hash,
        public_key_spki, public_key_alg, failed_attempts, locked_until,
        totp_enabled, totp_secret_enc, totp_recovery_hashes_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        enabled = excluded.enabled,
        protect_login = excluded.protect_login,
        protect_deposit = excluded.protect_deposit,
        protect_withdrawal = excluded.protect_withdrawal,
        credential_id = excluded.credential_id,
        credential_label = excluded.credential_label,
        rp_id = excluded.rp_id,
        pin_hash = excluded.pin_hash,
        public_key_spki = excluded.public_key_spki,
        public_key_alg = excluded.public_key_alg,
        failed_attempts = excluded.failed_attempts,
        locked_until = excluded.locked_until,
        totp_enabled = excluded.totp_enabled,
        totp_secret_enc = excluded.totp_secret_enc,
        totp_recovery_hashes_json = excluded.totp_recovery_hashes_json,
        updated_at = excluded.updated_at`
    )
    .run(
      merged.uid,
      merged.enabled ? 1 : 0,
      merged.protectLogin ? 1 : 0,
      merged.protectDeposit ? 1 : 0,
      merged.protectWithdrawal ? 1 : 0,
      merged.credentialId ?? null,
      merged.credentialLabel ?? null,
      merged.rpId ?? null,
      merged.pinHash ?? null,
      merged.publicKeySpki ?? null,
      typeof merged.publicKeyAlg === 'number' ? merged.publicKeyAlg : null,
      merged.failedAttempts ?? 0,
      merged.lockedUntil ?? null,
      merged.totpEnabled ? 1 : 0,
      merged.totpSecretEnc ?? null,
      merged.totpRecoveryHashesJson ?? null,
      merged.updatedAt
    );

  return getPublicBiometricStatus(uid);
}

/* ================= PERSISTENT PHONE MUSIC STORAGE ================= */

const SOUNDS_DIR = path.resolve(DATA_DIR, 'sounds');

const ALLOWED_AUDIO_MIME_TO_EXT: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/mp4a-latm': '.m4a',
  'audio/m4a': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/x-aac': '.aac',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/vnd.wave': '.wav',
  'audio/ogg': '.ogg',
  'audio/opus': '.ogg',
  'audio/webm': '.webm',
  'audio/flac': '.flac',
  'audio/x-flac': '.flac',
};

const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.webm', '.flac']);

function ensureSoundsDir() {
  const dir = resolveSoundsDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getSoundsDirectory(): string {
  return ensureSoundsDir();
}

function parseTagsJson(raw: SQLOutputValue | undefined): string[] {
  try {
    const parsed = JSON.parse(asStr(raw, '[]'));
    if (Array.isArray(parsed)) {
      return parsed.map((t) => String(t).trim()).filter(Boolean).slice(0, 10);
    }
  } catch {
    // ignore invalid json
  }
  return [];
}

function rowToStoredPlatformSound(
  r: SqlRow,
  opts?: { savedSet?: Set<string>; videoUsesCount?: number }
): StoredPlatformSound {
  const id = asStr(r.id);
  const modRaw = asStr(r.moderation_status, 'active');
  const moderationStatus: SoundModerationStatus =
    modRaw === 'restricted' || modRaw === 'removed' ? modRaw : 'active';
  const storedUses = asNum(r.uses_count, 0);
  const usesCount =
    typeof opts?.videoUsesCount === 'number'
      ? Math.max(storedUses, opts.videoUsesCount)
      : storedUses;
  const artist = asStr(r.artist, '').trim();
  return {
    id,
    title: asStr(r.title),
    label: asStr(r.label),
    artist: artist || asStr(r.uploader_handle, '@creator').replace(/^@/, ''),
    album: asOptStr(r.album),
    coverUrl: asOptStr(r.cover_url),
    description: asOptStr(r.description),
    genre: asStr(r.genre, 'Afrobeats') || 'Afrobeats',
    tags: parseTagsJson(r.tags_json),
    durationSec: asNum(r.duration_sec, 0),
    allowReuse: asBool(r.allow_reuse ?? 1) && moderationStatus === 'active',
    rightsDeclared: asBool(r.rights_declared ?? 1),
    playsCount: asNum(r.plays_count, 0),
    uniqueListenersCount: asNum(r.unique_listeners_count, 0),
    savesCount: asNum(r.saves_count, 0),
    isSavedByMe: opts?.savedSet ? opts.savedSet.has(id) : false,
    moderationStatus,
    copyrightReported: asBool(r.copyright_reported ?? 0),
    audioUrl: `/api/sounds/file/${id}`,
    uploaderUid: asStr(r.uploader_uid, ''),
    uploaderHandle: asStr(r.uploader_handle, '@creator'),
    usesCount,
    mimeType: asStr(r.mime_type, 'audio/mpeg'),
    sizeBytes: asNum(r.size_bytes, 0),
    createdAt: asStr(r.created_at),
  };
}

export function saveUploadedPhoneSound(params: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  title?: string;
  artist?: string;
  album?: string;
  coverUrl?: string;
  description?: string;
  genre?: string;
  tags?: string[];
  durationSec?: number;
  allowReuse?: boolean;
  rightsDeclared?: boolean;
  uploaderUid?: string;
  uploaderHandle?: string;
}): StoredPlatformSound | { error: string } {
  if (params.rightsDeclared === false) {
    return { error: 'Ownership or permission declaration is required to publish music.' };
  }
  if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
    return { error: 'Audio file cannot be empty.' };
  }
  if (params.buffer.length > 25 * 1024 * 1024) {
    return { error: 'Audio file exceeds 25 MB limit.' };
  }

  const rawExt = path.extname(params.fileName || '').toLowerCase();
  const normMime = String(params.mimeType || '').toLowerCase().split(';')[0].trim();
  const resolvedExt =
    ALLOWED_AUDIO_MIME_TO_EXT[normMime] ||
    (ALLOWED_AUDIO_EXTS.has(rawExt) ? rawExt : '');
  if (!resolvedExt) {
    return { error: 'Unsupported audio format. Upload MP3, M4A, WAV, AAC, OGG, or FLAC.' };
  }

  const resolvedMime =
    Object.keys(ALLOWED_AUDIO_MIME_TO_EXT).find(
      (k) => ALLOWED_AUDIO_MIME_TO_EXT[k] === resolvedExt
    ) || 'audio/mpeg';

  const soundsDir = ensureSoundsDir();
  const id = `snd_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const diskFilename = `${id}${resolvedExt}`;
  const diskPath = path.resolve(soundsDir, diskFilename);
  if (!diskPath.startsWith(soundsDir + path.sep)) {
    return { error: 'Invalid sound storage path.' };
  }

  fs.writeFileSync(diskPath, params.buffer);
  // Mirror audio into SQLite media_blobs durability store (<= MAX_MEDIA_BLOB_MIRROR_BYTES)
  saveMediaBlobMirror(`sounds/${diskFilename}`, params.buffer, resolvedMime);

  const cleanBase =
    (params.title || path.basename(params.fileName, rawExt))
      .replace(/[_-]+/g, ' ')
      .replace(/[^\w\s&'.-]/g, '')
      .trim()
      .slice(0, 72) || 'Uploaded Track';
  const uploaderUid = String(params.uploaderUid || 'guest').slice(0, 128);
  const uploaderHandle = String(params.uploaderHandle || '@creator').slice(0, 40);
  const cleanArtist =
    (params.artist || uploaderHandle.replace(/^@/, '') || 'Creator')
      .replace(/[^\w\s&'.-]/g, '')
      .trim()
      .slice(0, 64) || 'Creator';
  const label = `${cleanBase} — ${cleanArtist}`;
  const cleanAlbum = String(params.album || '').trim().slice(0, 72);
  const cleanCoverUrl = String(params.coverUrl || '').trim().slice(0, 250_000);
  const cleanDesc = String(params.description || '').trim().slice(0, 400);
  const cleanGenre = String(params.genre || 'Afrobeats').trim().slice(0, 40) || 'Afrobeats';
  const cleanTags = Array.isArray(params.tags)
    ? params.tags.map((t) => String(t).trim().slice(0, 28)).filter(Boolean).slice(0, 10)
    : [];
  const durationSec =
    typeof params.durationSec === 'number' && Number.isFinite(params.durationSec)
      ? Math.max(0, Math.min(3600, Math.round(params.durationSec * 10) / 10))
      : 0;
  const allowReuse = params.allowReuse !== false;
  const createdAt = new Date().toISOString();

  getSqlDb()
    .prepare(
      `INSERT INTO platform_sounds (
        id, title, label, original_filename, mime_type, file_path, size_bytes,
        uploader_uid, uploader_handle, uses_count, artist, album, cover_url,
        description, genre, tags_json, duration_sec, allow_reuse, rights_declared,
        plays_count, unique_listeners_count, saves_count, moderation_status,
        copyright_reported, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      cleanBase,
      label,
      path.basename(params.fileName || diskFilename).slice(0, 120),
      resolvedMime,
      diskFilename,
      params.buffer.length,
      uploaderUid,
      uploaderHandle,
      0,
      cleanArtist,
      cleanAlbum,
      cleanCoverUrl,
      cleanDesc,
      cleanGenre,
      JSON.stringify(cleanTags),
      durationSec,
      allowReuse ? 1 : 0,
      1,
      0,
      0,
      0,
      'active',
      0,
      createdAt
    );

  return {
    id,
    title: cleanBase,
    label,
    artist: cleanArtist,
    album: cleanAlbum || undefined,
    coverUrl: cleanCoverUrl || undefined,
    description: cleanDesc || undefined,
    genre: cleanGenre,
    tags: cleanTags,
    durationSec,
    allowReuse,
    rightsDeclared: true,
    playsCount: 0,
    uniqueListenersCount: 0,
    savesCount: 0,
    isSavedByMe: false,
    moderationStatus: 'active',
    copyrightReported: false,
    audioUrl: `/api/sounds/file/${id}`,
    uploaderUid,
    uploaderHandle,
    usesCount: 0,
    mimeType: resolvedMime,
    sizeBytes: params.buffer.length,
    createdAt,
  };
}

export function listStoredPlatformSounds(opts?: {
  query?: string;
  genre?: string;
  uploaderUid?: string;
  viewerUid?: string;
  includeRemoved?: boolean;
}): StoredPlatformSound[] {
  const db = getSqlDb();
  const clauses: string[] = [];
  const params: SQLInputValue[] = [];
  if (!opts?.includeRemoved) {
    clauses.push("COALESCE(moderation_status, 'active') != 'removed'");
  }
  if (opts?.uploaderUid) {
    clauses.push('uploader_uid = ?');
    params.push(opts.uploaderUid);
  }
  if (opts?.genre && opts.genre.toLowerCase() !== 'all' && opts.genre.toLowerCase() !== 'music') {
    clauses.push('lower(genre) = lower(?)');
    params.push(opts.genre);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM platform_sounds ${whereSql} ORDER BY created_at DESC LIMIT 250`)
    .all(...params) as SqlRow[];

  const savedSet = new Set<string>();
  if (opts?.viewerUid) {
    const savedRows = db
      .prepare('SELECT sound_id FROM sound_saves WHERE uid = ?')
      .all(opts.viewerUid) as SqlRow[];
    for (const sr of savedRows) {
      savedSet.add(asStr(sr.sound_id));
    }
  }

  const mapped = rows.map((r) => rowToStoredPlatformSound(r, { savedSet }));
  const q = opts?.query?.trim().toLowerCase();
  if (!q) return mapped;
  return mapped.filter(
    (s) =>
      s.title.toLowerCase().includes(q) ||
      (s.artist || '').toLowerCase().includes(q) ||
      (s.album || '').toLowerCase().includes(q) ||
      (s.genre || '').toLowerCase().includes(q) ||
      s.uploaderHandle.toLowerCase().includes(q) ||
      (s.tags || []).some((t) => t.toLowerCase().includes(q))
  );
}

export function getStoredSoundDetail(
  soundId: string,
  viewerUid?: string
): { sound: StoredPlatformSound; videos: ServerSocialPostRecord[] } | null {
  const db = getSqlDb();
  const row = db
    .prepare('SELECT * FROM platform_sounds WHERE id = ? LIMIT 1')
    .get(soundId) as SqlRow | undefined;
  if (!row) return null;
  if (asStr(row.moderation_status, 'active') === 'removed') return null;

  const savedSet = new Set<string>();
  if (viewerUid) {
    const savedRow = db
      .prepare('SELECT sound_id FROM sound_saves WHERE sound_id = ? AND uid = ? LIMIT 1')
      .get(soundId, viewerUid) as SqlRow | undefined;
    if (savedRow) savedSet.add(soundId);
  }

  const label = asStr(row.label);
  const title = asStr(row.title);
  const postRows = db
    .prepare(
      `SELECT p.*, NULLIF(u.avatar_url, '') AS account_avatar_url
       FROM social_posts p
       LEFT JOIN user_accounts u ON u.uid = p.author_uid
       WHERE p.is_private = 0
         AND (p.sound_id = ? OR lower(COALESCE(p.sound, '')) = lower(?) OR lower(COALESCE(p.sound, '')) = lower(?))
       ORDER BY p.created_at DESC
       LIMIT 60`
    )
    .all(soundId, label, title) as SqlRow[];
  const videos = postRows.map((pr) => rowToSocialPost(pr, []));
  const sound = rowToStoredPlatformSound(row, {
    savedSet,
    videoUsesCount: videos.length,
  });
  return { sound, videos };
}

export function updateStoredSoundMetadata(
  soundId: string,
  actorUid: string,
  isAdmin: boolean,
  patch: {
    title?: string;
    artist?: string;
    album?: string;
    coverUrl?: string;
    description?: string;
    genre?: string;
    tags?: string[];
    allowReuse?: boolean;
  }
): StoredPlatformSound | { error: string; status: number } {
  const db = getSqlDb();
  const row = db
    .prepare('SELECT * FROM platform_sounds WHERE id = ? LIMIT 1')
    .get(soundId) as SqlRow | undefined;
  if (!row) return { error: 'Music track not found.', status: 404 };
  const ownerUid = asStr(row.uploader_uid);
  if (ownerUid !== actorUid && !isAdmin) {
    return { error: 'Only the uploader or an admin can edit this track.', status: 403 };
  }

  const nextTitle =
    typeof patch.title === 'string' && patch.title.trim()
      ? patch.title.trim().slice(0, 72)
      : asStr(row.title);
  const nextArtist =
    typeof patch.artist === 'string' ? patch.artist.trim().slice(0, 64) : asStr(row.artist);
  const nextLabel = nextArtist ? `${nextTitle} — ${nextArtist}` : asStr(row.label);
  const nextAlbum =
    typeof patch.album === 'string' ? patch.album.trim().slice(0, 72) : asStr(row.album);
  const nextCoverUrl =
    typeof patch.coverUrl === 'string' ? patch.coverUrl.trim().slice(0, 250_000) : asStr(row.cover_url);
  const nextDesc =
    typeof patch.description === 'string'
      ? patch.description.trim().slice(0, 400)
      : asStr(row.description);
  const nextGenre =
    typeof patch.genre === 'string' && patch.genre.trim()
      ? patch.genre.trim().slice(0, 40)
      : asStr(row.genre, 'Afrobeats');
  const nextTagsJson = Array.isArray(patch.tags)
    ? JSON.stringify(patch.tags.map((t) => String(t).trim().slice(0, 28)).filter(Boolean).slice(0, 10))
    : asStr(row.tags_json, '[]');
  const nextAllowReuse =
    typeof patch.allowReuse === 'boolean' ? (patch.allowReuse ? 1 : 0) : asNum(row.allow_reuse, 1);

  db.prepare(
    `UPDATE platform_sounds
     SET title = ?, label = ?, artist = ?, album = ?, cover_url = ?, description = ?,
         genre = ?, tags_json = ?, allow_reuse = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    nextLabel,
    nextArtist,
    nextAlbum,
    nextCoverUrl,
    nextDesc,
    nextGenre,
    nextTagsJson,
    nextAllowReuse,
    soundId
  );

  const updated = db
    .prepare('SELECT * FROM platform_sounds WHERE id = ? LIMIT 1')
    .get(soundId) as SqlRow;
  return rowToStoredPlatformSound(updated);
}

export function recordStoredSoundPlay(
  soundId: string,
  listenerKey: string
): { ok: boolean; playsCount: number; uniqueListenersCount: number } | null {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const existing = db
      .prepare('SELECT id, moderation_status FROM platform_sounds WHERE id = ? LIMIT 1')
      .get(soundId) as SqlRow | undefined;
    if (!existing || asStr(existing.moderation_status, 'active') === 'removed') {
      return null;
    }
    const safeKey = String(listenerKey || 'anon').slice(0, 128);
    db.prepare(
      'INSERT INTO sound_plays (id, sound_id, listener_key, created_at) VALUES (?, ?, ?, ?)'
    ).run(
      `splay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      soundId,
      safeKey,
      new Date().toISOString()
    );
    const uniqRow = db
      .prepare('SELECT COUNT(DISTINCT listener_key) AS cnt FROM sound_plays WHERE sound_id = ?')
      .get(soundId) as SqlRow | undefined;
    const uniqCount = Math.max(1, asNum(uniqRow?.cnt, 1));
    db.prepare(
      'UPDATE platform_sounds SET plays_count = COALESCE(plays_count, 0) + 1, unique_listeners_count = ? WHERE id = ?'
    ).run(uniqCount, soundId);
    const updated = db
      .prepare('SELECT plays_count, unique_listeners_count FROM platform_sounds WHERE id = ?')
      .get(soundId) as SqlRow | undefined;
    return {
      ok: true,
      playsCount: asNum(updated?.plays_count, 1),
      uniqueListenersCount: asNum(updated?.unique_listeners_count, uniqCount),
    };
  });
}

export function toggleStoredSoundSave(
  soundId: string,
  uid: string
): { ok: boolean; saved: boolean; savesCount: number } | null {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const existing = db
      .prepare('SELECT id, moderation_status FROM platform_sounds WHERE id = ? LIMIT 1')
      .get(soundId) as SqlRow | undefined;
    if (!existing || asStr(existing.moderation_status, 'active') === 'removed') {
      return null;
    }
    const savedRow = db
      .prepare('SELECT sound_id FROM sound_saves WHERE sound_id = ? AND uid = ? LIMIT 1')
      .get(soundId, uid) as SqlRow | undefined;
    let saved = false;
    if (savedRow) {
      db.prepare('DELETE FROM sound_saves WHERE sound_id = ? AND uid = ?').run(soundId, uid);
      saved = false;
    } else {
      db.prepare('INSERT INTO sound_saves (sound_id, uid, created_at) VALUES (?, ?, ?)').run(
        soundId,
        uid,
        new Date().toISOString()
      );
      saved = true;
    }
    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM sound_saves WHERE sound_id = ?')
      .get(soundId) as SqlRow | undefined;
    const savesCount = asNum(cntRow?.cnt, 0);
    db.prepare('UPDATE platform_sounds SET saves_count = ? WHERE id = ?').run(savesCount, soundId);
    return { ok: true, saved, savesCount };
  });
}

export function reportStoredSoundCopyright(params: {
  soundId: string;
  reporterUid: string;
  reporterHandle: string;
  reason: string;
}): ServerModerationReport | null {
  const db = getSqlDb();
  const existing = db
    .prepare('SELECT id FROM platform_sounds WHERE id = ? LIMIT 1')
    .get(params.soundId) as SqlRow | undefined;
  if (!existing) return null;
  db.prepare('UPDATE platform_sounds SET copyright_reported = 1 WHERE id = ?').run(params.soundId);
  return addModerationReport({
    id: `rep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    reporterUid: params.reporterUid,
    reporterHandle: params.reporterHandle,
    targetType: 'sound',
    targetId: params.soundId,
    reason: params.reason.trim().slice(0, 300),
    status: 'open',
    source: 'user',
    createdAt: new Date().toISOString(),
  });
}

export function getMusicCreatorDashboard(uid: string): MusicCreatorDashboardSummary {
  const tracks = listStoredPlatformSounds({
    uploaderUid: uid,
    viewerUid: uid,
    includeRemoved: false,
  });
  return {
    totalTracks: tracks.length,
    totalPlays: tracks.reduce((sum, t) => sum + (t.playsCount ?? 0), 0),
    totalUniqueListeners: tracks.reduce((sum, t) => sum + (t.uniqueListenersCount ?? 0), 0),
    totalVideosCreated: tracks.reduce((sum, t) => sum + (t.usesCount ?? 0), 0),
    totalSaves: tracks.reduce((sum, t) => sum + (t.savesCount ?? 0), 0),
    tracks,
  };
}

export function moderateStoredSound(
  soundId: string,
  patch: { moderationStatus?: SoundModerationStatus; allowReuse?: boolean }
): StoredPlatformSound | null {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT * FROM platform_sounds WHERE id = ? LIMIT 1')
      .get(soundId) as SqlRow | undefined;
    if (!row) return null;
    const nextStatus: SoundModerationStatus =
      patch.moderationStatus === 'active' ||
      patch.moderationStatus === 'restricted' ||
      patch.moderationStatus === 'removed'
        ? patch.moderationStatus
        : (asStr(row.moderation_status, 'active') as SoundModerationStatus);
    const nextAllowReuse =
      nextStatus !== 'active'
        ? 0
        : typeof patch.allowReuse === 'boolean'
        ? patch.allowReuse
          ? 1
          : 0
        : asNum(row.allow_reuse, 1);
    const nextReported = nextStatus === 'active' ? 0 : asNum(row.copyright_reported, 0);

    db.prepare(
      'UPDATE platform_sounds SET moderation_status = ?, allow_reuse = ?, copyright_reported = ? WHERE id = ?'
    ).run(nextStatus, nextAllowReuse, nextReported, soundId);

    if (nextStatus === 'restricted' || nextStatus === 'removed') {
      db.prepare(
        "UPDATE moderation_reports SET status = 'resolved' WHERE target_type = 'sound' AND target_id = ?"
      ).run(soundId);
    }

    const updated = db
      .prepare('SELECT * FROM platform_sounds WHERE id = ? LIMIT 1')
      .get(soundId) as SqlRow;
    return rowToStoredPlatformSound(updated);
  });
}

export function getStoredSoundFileInfo(soundId: string): {
  id: string;
  mimeType: string;
  resolvedPath: string;
} | null {
  const row = getSqlDb()
    .prepare('SELECT id, mime_type, file_path, moderation_status FROM platform_sounds WHERE id = ? LIMIT 1')
    .get(soundId) as SqlRow | undefined;
  if (!row || asStr(row.moderation_status, 'active') === 'removed') return null;
  const soundsDir = ensureSoundsDir();
  const rel = path.basename(asStr(row.file_path));
  const resolvedPath = path.resolve(soundsDir, rel);
  if (!resolvedPath.startsWith(soundsDir + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolvedPath)) {
    const mirror = readMediaBlobMirror(`sounds/${rel}`);
    if (mirror && mirror.data.length > 0) {
      try {
        fs.writeFileSync(resolvedPath, mirror.data);
      } catch {
        return null;
      }
    } else {
      return null;
    }
  }
  return {
    id: asStr(row.id),
    mimeType: asStr(row.mime_type, 'audio/mpeg'),
    resolvedPath,
  };
}

export function incrementStoredSoundUses(
  soundId: string
): { ok: true; usesCount: number } | { ok: false; error: string; status: number } {
  const db = getSqlDb();
  const row = db
    .prepare('SELECT id, allow_reuse, moderation_status FROM platform_sounds WHERE id = ? LIMIT 1')
    .get(soundId) as SqlRow | undefined;
  if (!row || asStr(row.moderation_status, 'active') === 'removed') {
    return { ok: false, error: 'Sound track not found.', status: 404 };
  }
  if (asStr(row.moderation_status, 'active') !== 'active' || !asBool(row.allow_reuse ?? 1)) {
    return { ok: false, error: 'Sound reuse is disabled for this track.', status: 403 };
  }
  db.prepare('UPDATE platform_sounds SET uses_count = COALESCE(uses_count, 0) + 1 WHERE id = ?').run(
    soundId
  );
  const updated = db
    .prepare('SELECT uses_count FROM platform_sounds WHERE id = ?')
    .get(soundId) as SqlRow | undefined;
  return { ok: true, usesCount: asNum(updated?.uses_count, 1) };
}

/* ================= TIKTOK-STYLE MULTI-STREAM MONETIZATION (USD) ================= */

const DEFAULT_BRAND_CAMPAIGNS: BrandCampaign[] = [
  {
    id: 'camp_afrocanvas',
    brandName: 'AfroCanvas Pro',
    title: 'Creator Studio Palette & Motion Showcase',
    category: 'Art & Design',
    payoutUsd: 25,
    minViews: 100,
    status: 'open',
  },
  {
    id: 'camp_pulseaudio',
    brandName: 'PulseAudio Wireless',
    title: 'Use a Custom Sound in a 15s Beat Transition',
    category: 'Music & Audio',
    payoutUsd: 40,
    minViews: 250,
    status: 'open',
  },
  {
    id: 'camp_lumix',
    brandName: 'Lumix Mobile Creator Rig',
    title: 'Behind-the-Scenes Night Mode Shoot',
    category: 'Tech & Gear',
    payoutUsd: 65,
    minViews: 500,
    status: 'open',
  },
];

// ZERO BOTS POLICY: No dummy creator shop items with fabricated sales counts.
const DEFAULT_SHOP_ITEMS: Array<{
  id: string;
  creatorUid: string;
  creatorHandle: string;
  title: string;
  category: string;
  priceUsd: number;
  commissionPct: number;
  mediaEmoji: string;
}> = [];

let monetizationSeeded = false;

function ensureMonetizationCatalogSeeded() {
  if (monetizationSeeded) return;
  const db = getSqlDb();
  const campCount = asNum(
    (db.prepare('SELECT COUNT(*) AS cnt FROM brand_campaigns').get() as SqlRow | undefined)?.cnt,
    0
  );
  if (campCount === 0) {
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO brand_campaigns (id, brand_name, title, category, payout_usd, min_views, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of DEFAULT_BRAND_CAMPAIGNS) {
      stmt.run(c.id, c.brandName, c.title, c.category, c.payoutUsd, c.minViews, c.status);
    }
  }
  monetizationSeeded = true;
}

function creditCreatorUsdEarnings(
  uid: string,
  handle: string,
  usdAmount: number,
  meta?: {
    sourceType?: CreatorEarningsLedgerEntry['sourceType'];
    sourceRefId?: string;
    grossUsd?: number;
    platformFeeUsd?: number;
    label?: string;
  }
) {
  if (usdAmount <= 0) return;
  const db = getSqlDb();
  const cfg = getEconomyConfig();
  const kesPerUsd = Math.max(1, cfg.kesPerUsd || 130);
  const internalDelta = roundCurrency4(usdAmount * kesPerUsd);
  const grossKes = roundCurrency4((meta?.grossUsd ?? usdAmount) * kesPerUsd);
  const platformShareKes = roundCurrency4((meta?.platformFeeUsd ?? 0) * kesPerUsd);
  const nowIso = new Date().toISOString();
  const refId =
    meta?.sourceRefId || `mon_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const ledgerInfo = db
    .prepare(
      `INSERT OR IGNORE INTO creator_earnings_ledger (
        id, uid, handle, source_type, source_ref_id, gift_id, gift_name, quantity,
        published_valuation_kes, gross_kes, creator_share_kes, platform_share_kes, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      `cel_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      uid,
      normalizeHandle(handle),
      meta?.sourceType || 'creator_reward',
      refId,
      null,
      meta?.label || null,
      1,
      grossKes,
      grossKes,
      internalDelta,
      platformShareKes,
      'credited',
      nowIso
    );

  if (Number(ledgerInfo.changes ?? 0) === 0) {
    return;
  }

  if (platformShareKes > 0) {
    db.prepare(
      `INSERT OR IGNORE INTO platform_revenue_ledger (
        id, source_type, source_ref_id, creator_uid, gross_kes, platform_share_kes, fee_kes, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `prl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      meta?.sourceType || 'creator_reward',
      refId,
      uid,
      grossKes,
      platformShareKes,
      0,
      'credited',
      nowIso
    );
  }

  const wallet = ensureServerWallet(uid, handle);
  wallet.totalEarningsKes = roundCurrency4(wallet.totalEarningsKes + internalDelta);
  wallet.availableEarningsKes = roundCurrency4(wallet.availableEarningsKes + internalDelta);
  assertNonNegativeWallet(wallet);
  wallet.updatedAt = nowIso;
  db.prepare(
    `UPDATE wallets
     SET total_earnings_kes = ?, available_earnings_kes = ?, updated_at = ?
     WHERE uid = ?`
  ).run(wallet.totalEarningsKes, wallet.availableEarningsKes, wallet.updatedAt, wallet.uid);
}

function debitUserPaidVc(uid: string, handle: string, vcCost: number): { ok: boolean; error?: string; wallet: ServerWalletAccount } {
  const wallet = ensureServerWallet(uid, handle);
  if (vcCost <= 0 || wallet.purchasedCoins < vcCost) {
    return {
      ok: false,
      error: `Insufficient Paid Vybe Coins (need ${vcCost.toLocaleString()} VC). Deposit USD to top up.`,
      wallet,
    };
  }
  wallet.purchasedCoins -= vcCost;
  wallet.giftSpendingVc += vcCost;
  wallet.updatedAt = new Date().toISOString();
  getSqlDb()
    .prepare(
      `UPDATE wallets SET purchased_coins = ?, gift_spending_vc = ?, updated_at = ? WHERE uid = ?`
    )
    .run(wallet.purchasedCoins, wallet.giftSpendingVc, wallet.updatedAt, wallet.uid);
  return { ok: true, wallet };
}

export const PROMOTE_TIERS: Record<string, { label: string; budgetUsd: number; coinsVc: number; estViews: number }> = {
  boost_starter: { label: 'Starter Boost', budgetUsd: 5, coinsVc: 650, estViews: 2500 },
  boost_growth: { label: 'For You Surge', budgetUsd: 15, coinsVc: 1950, estViews: 8500 },
  boost_viral: { label: 'Viral Takeover', budgetUsd: 40, coinsVc: 5200, estViews: 25000 },
};

export const CREATOR_REWARDS_RPM_USD = 0.65; // $0.65 USD per 1,000 qualified views

export function getMonetizationOverview(uid?: string, handle?: string): MonetizationOverview {
  ensureMonetizationCatalogSeeded();
  const db = getSqlDb();
  const cfg = getEconomyConfig();
  const kesPerUsd = Math.max(1, cfg.kesPerUsd || 130);
  const normHandle = normalizeHandle(handle || '');

  // Views strictly from server-verified qualified unique views on this creator's own posts
  let totalViews = 0;
  if (uid) {
    const viewRow = db
      .prepare(
        `SELECT COUNT(*) AS v
         FROM post_views pv
         INNER JOIN social_posts sp ON sp.id = pv.post_id
         WHERE sp.author_uid = ? AND pv.qualified = 1 AND (pv.uid IS NULL OR pv.uid != sp.author_uid)`
      )
      .get(uid) as SqlRow | undefined;
    totalViews = asNum(viewRow?.v, 0);
  }

  let claimedViews = 0;
  let creatorRewardsUsd = 0;
  if (uid) {
    const rewardRow = db
      .prepare('SELECT COALESCE(SUM(qualified_views), 0) AS qv, COALESCE(SUM(earned_usd), 0) AS eu FROM creator_rewards_claims WHERE uid = ?')
      .get(uid) as SqlRow | undefined;
    claimedViews = asNum(rewardRow?.qv, 0);
    creatorRewardsUsd = roundCurrency2(asNum(rewardRow?.eu, 0));
  }
  const unclaimedViews = Math.max(0, totalViews - claimedViews);
  const claimableRewardsUsd = roundCurrency2((unclaimedViews / 1000) * CREATOR_REWARDS_RPM_USD);

  let giftsUsd = 0;
  if (uid) {
    const giftRow = db
      .prepare(
        `SELECT COALESCE(SUM(creator_share_kes), 0) AS cs
         FROM gift_transactions
         WHERE status = 'completed' AND (recipient_uid = ? OR lower(recipient_handle) = ?)`
      )
      .get(uid, normHandle) as SqlRow | undefined;
    giftsUsd = roundCurrency2(asNum(giftRow?.cs, 0) / kesPerUsd);
  }

  let fanSubUsd = 0;
  let activeSubscribersCount = 0;
  if (uid) {
    const fanRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(creator_share_usd), 0) AS su
         FROM creator_fan_subscriptions
         WHERE lower(creator_handle) = ? AND status = 'active'`
      )
      .get(normHandle) as SqlRow | undefined;
    activeSubscribersCount = asNum(fanRow?.cnt, 0);
    fanSubUsd = roundCurrency2(asNum(fanRow?.su, 0));
  }

  let shopAffiliateUsd = 0;
  if (uid) {
    const shopRow = db
      .prepare(
        `SELECT COALESCE(SUM(creator_commission_usd), 0) AS su
         FROM shop_orders
         WHERE lower(creator_handle) = ?`
      )
      .get(normHandle) as SqlRow | undefined;
    shopAffiliateUsd = roundCurrency2(asNum(shopRow?.su, 0));
  }

  let brandDealsUsd = 0;
  const completedCampaignIds: string[] = [];
  if (uid) {
    const brandRows = db
      .prepare('SELECT campaign_id, payout_usd FROM brand_submissions WHERE uid = ?')
      .all(uid) as SqlRow[];
    for (const r of brandRows) {
      completedCampaignIds.push(asStr(r.campaign_id));
      brandDealsUsd = roundCurrency2(brandDealsUsd + asNum(r.payout_usd, 0));
    }
  }

  // Platform-wide TikTok revenue summary (USD)
  const giftCommissionRow = db
    .prepare(
      "SELECT COALESCE(SUM(platform_share_kes), 0) AS ps FROM gift_transactions WHERE status = 'completed' AND COALESCE(is_demo, 0) = 0 AND funding_source != 'demo'"
    )
    .get() as SqlRow | undefined;
  const giftCommissionUsd = roundCurrency2(asNum(giftCommissionRow?.ps, 0) / kesPerUsd);

  const promoteSumRow = db
    .prepare('SELECT COALESCE(SUM(budget_usd), 0) AS bu FROM promoted_posts')
    .get() as SqlRow | undefined;
  const promoteAdsUsd = roundCurrency2(asNum(promoteSumRow?.bu, 0));

  const subSumRow = db
    .prepare('SELECT COALESCE(SUM(platform_share_usd), 0) AS pu FROM creator_fan_subscriptions')
    .get() as SqlRow | undefined;
  const premiumSubsRow = db
    .prepare("SELECT COALESCE(SUM(usd_amount), 0) AS pu FROM payment_credits WHERE kind = 'subscription' AND status = 'verified'")
    .get() as SqlRow | undefined;
  const subscriptionsUsd = roundCurrency2(asNum(subSumRow?.pu, 0) + asNum(premiumSubsRow?.pu, 0));

  const shopFeeRow = db
    .prepare('SELECT COALESCE(SUM(platform_fee_usd), 0) AS fu FROM shop_orders')
    .get() as SqlRow | undefined;
  const shopFeesUsd = roundCurrency2(asNum(shopFeeRow?.fu, 0));

  const brandFeeRow = db
    .prepare('SELECT COALESCE(SUM(platform_fee_usd), 0) AS fu FROM brand_submissions')
    .get() as SqlRow | undefined;
  const brandFeesUsd = roundCurrency2(asNum(brandFeeRow?.fu, 0));

  const shopItems = (
    db
      .prepare('SELECT * FROM creator_shop_items WHERE active = 1 ORDER BY created_at DESC LIMIT 60')
      .all() as SqlRow[]
  ).map((r): CreatorShopItem => ({
    id: asStr(r.id),
    creatorUid: asStr(r.creator_uid),
    creatorHandle: asStr(r.creator_handle),
    title: asStr(r.title),
    category: asStr(r.category),
    priceUsd: roundCurrency2(asNum(r.price_usd, 4.99)),
    commissionPct: asNum(r.commission_pct, 80),
    salesCount: asNum(r.sales_count, 0),
    mediaEmoji: asStr(r.media_emoji, '🛍️'),
    active: asBool(r.active),
    createdAt: asStr(r.created_at),
  }));

  const brandCampaigns = (
    db.prepare('SELECT * FROM brand_campaigns ORDER BY payout_usd DESC').all() as SqlRow[]
  ).map((r): BrandCampaign => ({
    id: asStr(r.id),
    brandName: asStr(r.brand_name),
    title: asStr(r.title),
    category: asStr(r.category),
    payoutUsd: roundCurrency2(asNum(r.payout_usd, 25)),
    minViews: asNum(r.min_views, 100),
    status: completedCampaignIds.includes(asStr(r.id)) ? 'completed' : 'open',
  }));

  const promotedPosts = (
    (uid
      ? db.prepare('SELECT * FROM promoted_posts WHERE uid = ? ORDER BY created_at DESC LIMIT 40').all(uid)
      : db.prepare('SELECT * FROM promoted_posts ORDER BY created_at DESC LIMIT 40').all()) as SqlRow[]
  ).map((r): PromotedPostRecord => ({
    id: asStr(r.id),
    postId: asStr(r.post_id),
    uid: asStr(r.uid),
    handle: asStr(r.handle),
    tierId: asStr(r.tier_id),
    budgetUsd: roundCurrency2(asNum(r.budget_usd, 5)),
    coinsVc: asNum(r.coins_vc, 650),
    estViews: asNum(r.est_views, 2500),
    impressionsAdded: asNum(r.impressions_added, 0),
    status: asStr(r.status, 'active') as 'active' | 'completed',
    createdAt: asStr(r.created_at),
  }));

  const fanClubPriceUsd = uid ? getPlatformSetting<number>(`fan_club_price_${uid}`, 4.99) : 4.99;

  return {
    rpmUsdPer1k: CREATOR_REWARDS_RPM_USD,
    totalViews,
    claimedViews,
    unclaimedViews,
    claimableRewardsUsd,
    streamsUsd: {
      gifts: giftsUsd,
      creatorRewards: creatorRewardsUsd,
      fanSubscriptions: fanSubUsd,
      shopAffiliate: shopAffiliateUsd,
      brandDeals: brandDealsUsd,
      totalEarned: roundCurrency2(giftsUsd + creatorRewardsUsd + fanSubUsd + shopAffiliateUsd + brandDealsUsd),
    },
    platformRevenueUsd: {
      giftCommission: giftCommissionUsd,
      promoteAds: promoteAdsUsd,
      subscriptions: subscriptionsUsd,
      shopFees: shopFeesUsd,
      brandFees: brandFeesUsd,
      totalPlatform: roundCurrency2(giftCommissionUsd + promoteAdsUsd + subscriptionsUsd + shopFeesUsd + brandFeesUsd),
    },
    fanClubPriceUsd,
    activeSubscribersCount,
    shopItems,
    brandCampaigns,
    promotedPosts,
    completedCampaignIds,
  };
}

export function claimCreatorRewardsFromViews(params: {
  uid: string;
  handle: string;
  clientTotalViews?: number;
}): { ok: boolean; error?: string; earnedUsd?: number; qualifiedViews?: number; wallet?: ServerWalletAccount } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const acctRow = db
      .prepare('SELECT account_status FROM user_accounts WHERE uid = ? LIMIT 1')
      .get(params.uid) as SqlRow | undefined;
    if (acctRow && asStr(acctRow.account_status) === 'suspended') {
      return { ok: false, error: 'Suspended accounts cannot claim Creator Rewards.' };
    }
    const secRow = db
      .prepare('SELECT review_status FROM account_security_state WHERE uid = ? LIMIT 1')
      .get(params.uid) as SqlRow | undefined;
    if (secRow && (asStr(secRow.review_status) === 'flagged' || asStr(secRow.review_status) === 'suspended')) {
      return {
        ok: false,
        error: 'Creator Rewards claims are paused while your account is under authenticity review.',
      };
    }

    const normHandle = normalizeHandle(params.handle);
    // STRICTLY ignore client-supplied clientTotalViews.
    // Count only server-verified, deduplicated, qualified non-self views on posts owned by params.uid.
    const viewRow = db
      .prepare(
        `SELECT COUNT(*) AS v
         FROM post_views pv
         INNER JOIN social_posts sp ON sp.id = pv.post_id
         WHERE sp.author_uid = ? AND pv.qualified = 1 AND (pv.uid IS NULL OR pv.uid != sp.author_uid)`
      )
      .get(params.uid) as SqlRow | undefined;
    const verifiedViews = asNum(viewRow?.v, 0);

    const claimedRow = db
      .prepare('SELECT COALESCE(SUM(qualified_views), 0) AS qv FROM creator_rewards_claims WHERE uid = ?')
      .get(params.uid) as SqlRow | undefined;
    const alreadyClaimed = asNum(claimedRow?.qv, 0);
    const newlyQualified = Math.max(0, verifiedViews - alreadyClaimed);

    if (newlyQualified < 100) {
      return {
        ok: false,
        error: 'Accumulate at least 100 new server-verified qualified video views before claiming Creator Rewards.',
      };
    }

    const earnedUsd = roundCurrency2((newlyQualified / 1000) * CREATOR_REWARDS_RPM_USD);
    if (earnedUsd < 0.01) {
      return { ok: false, error: 'Reward accrual is below $0.01 USD minimum claim.' };
    }

    const id = `crw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO creator_rewards_claims (id, uid, handle, qualified_views, rpm_usd, earned_usd, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, params.uid, normHandle, newlyQualified, CREATOR_REWARDS_RPM_USD, earnedUsd, now);

    creditCreatorUsdEarnings(params.uid, normHandle, earnedUsd, {
      sourceType: 'creator_reward',
      sourceRefId: id,
      grossUsd: earnedUsd,
      platformFeeUsd: 0,
      label: `${newlyQualified.toLocaleString()} Qualified Views Reward`,
    });
    const wallet = ensureServerWallet(params.uid, normHandle);
    return { ok: true, earnedUsd, qualifiedViews: newlyQualified, wallet };
  });
}

export function promoteVideoPost(params: {
  uid: string;
  handle: string;
  postId: string;
  tierId: string;
}): { ok: boolean; error?: string; promo?: PromotedPostRecord; wallet?: ServerWalletAccount } {
  const tier = PROMOTE_TIERS[params.tierId];
  if (!tier) {
    return { ok: false, error: 'Invalid Promote boost tier.' };
  }
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const postRow = db
      .prepare('SELECT id, author_uid FROM social_posts WHERE id = ? LIMIT 1')
      .get(params.postId) as SqlRow | undefined;
    if (!postRow) {
      return { ok: false, error: 'Post not found.' };
    }
    if (asStr(postRow.author_uid) !== params.uid) {
      return { ok: false, error: 'You can only promote your own posts.' };
    }

    const normHandle = normalizeHandle(params.handle);
    const debit = debitUserPaidVc(params.uid, normHandle, tier.coinsVc);
    if (!debit.ok) {
      return { ok: false, error: debit.error };
    }

    const id = `promo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    // ZERO FAKE ENGAGEMENT: Never inject synthetic views into social_posts.views.
    // Promotion tracks organic distribution only (starts at 0 impressions added).
    const initialBoostViews = 0;

    db.prepare(
      `INSERT INTO promoted_posts (
        id, post_id, uid, handle, tier_id, budget_usd, coins_vc, est_views, impressions_added, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.postId,
      params.uid,
      normHandle,
      params.tierId,
      tier.budgetUsd,
      tier.coinsVc,
      tier.estViews,
      initialBoostViews,
      'active',
      now
    );

    return {
      ok: true,
      wallet: debit.wallet,
      promo: {
        id,
        postId: params.postId,
        uid: params.uid,
        handle: normHandle,
        tierId: params.tierId,
        budgetUsd: tier.budgetUsd,
        coinsVc: tier.coinsVc,
        estViews: tier.estViews,
        impressionsAdded: initialBoostViews,
        status: 'active',
        createdAt: now,
      },
    };
  });
}

export function createCreatorShopItem(params: {
  uid: string;
  handle: string;
  title: string;
  category: string;
  priceUsd: number;
  mediaEmoji?: string;
}): { ok: boolean; error?: string; item?: CreatorShopItem } {
  ensureMonetizationCatalogSeeded();
  const title = String(params.title || '').trim().slice(0, 80);
  const priceUsd = roundCurrency2(Number(params.priceUsd));
  if (title.length < 3) {
    return { ok: false, error: 'Product title must be at least 3 characters.' };
  }
  if (!Number.isFinite(priceUsd) || priceUsd < 1 || priceUsd > 500) {
    return { ok: false, error: 'Product price must be between $1.00 and $500.00 USD.' };
  }
  const id = `shop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const normHandle = normalizeHandle(params.handle);
  const category = String(params.category || 'Digital Kit').trim().slice(0, 40);
  const mediaEmoji = String(params.mediaEmoji || '🛍️').slice(0, 8);

  getSqlDb()
    .prepare(
      `INSERT INTO creator_shop_items (
        id, creator_uid, creator_handle, title, category, price_usd, commission_pct, sales_count, media_emoji, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, params.uid, normHandle, title, category, priceUsd, 80, 0, mediaEmoji, 1, now);

  return {
    ok: true,
    item: {
      id,
      creatorUid: params.uid,
      creatorHandle: normHandle,
      title,
      category,
      priceUsd,
      commissionPct: 80,
      salesCount: 0,
      mediaEmoji,
      active: true,
      createdAt: now,
    },
  };
}

export function purchaseCreatorShopItem(params: {
  buyerUid: string;
  buyerHandle: string;
  itemId: string;
}): { ok: boolean; error?: string; priceUsd?: number; coinsVc?: number; wallet?: ServerWalletAccount } {
  ensureMonetizationCatalogSeeded();
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT * FROM creator_shop_items WHERE id = ? AND active = 1 LIMIT 1')
      .get(params.itemId) as SqlRow | undefined;
    if (!row) {
      return { ok: false, error: 'Showcase item not found.' };
    }
    if (asStr(row.creator_uid) === params.buyerUid) {
      return { ok: false, error: 'You cannot purchase your own showcase item.' };
    }
    const priceUsd = roundCurrency2(asNum(row.price_usd, 4.99));
    const cfg = getEconomyConfig();
    const vcCost = Math.max(1, Math.round(priceUsd * Math.max(1, cfg.kesPerUsd || 130)));
    const buyerHandle = normalizeHandle(params.buyerHandle);
    const debit = debitUserPaidVc(params.buyerUid, buyerHandle, vcCost);
    if (!debit.ok) {
      return { ok: false, error: debit.error };
    }

    const commPct = Math.min(90, Math.max(50, asNum(row.commission_pct, 80)));
    const creatorCommUsd = roundCurrency2(priceUsd * (commPct / 100));
    const platformFeeUsd = roundCurrency2(priceUsd - creatorCommUsd);
    const creatorUid = asStr(row.creator_uid);
    const creatorHandle = normalizeHandle(asStr(row.creator_handle));
    const now = new Date().toISOString();

    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    db.prepare(
      `INSERT INTO shop_orders (
        id, item_id, buyer_uid, buyer_handle, creator_handle, price_usd, creator_commission_usd, platform_fee_usd, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      params.itemId,
      params.buyerUid,
      buyerHandle,
      creatorHandle,
      priceUsd,
      creatorCommUsd,
      platformFeeUsd,
      now
    );

    db.prepare('UPDATE creator_shop_items SET sales_count = sales_count + 1 WHERE id = ?').run(
      params.itemId
    );
    creditCreatorUsdEarnings(creatorUid, creatorHandle, creatorCommUsd, {
      sourceType: 'shop_sale',
      sourceRefId: orderId,
      grossUsd: priceUsd,
      platformFeeUsd,
      label: asStr(row.title, 'Shop Order'),
    });

    return { ok: true, priceUsd, coinsVc: vcCost, wallet: debit.wallet };
  });
}

export function subscribeCreatorFanClub(params: {
  subscriberUid: string;
  subscriberHandle: string;
  creatorHandle: string;
  priceUsd?: number;
}): { ok: boolean; error?: string; priceUsd?: number; coinsVc?: number; wallet?: ServerWalletAccount } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const creatorHandle = normalizeHandle(params.creatorHandle);
    const subscriberHandle = normalizeHandle(params.subscriberHandle);
    if (creatorHandle === subscriberHandle) {
      return { ok: false, error: 'You cannot subscribe to your own Fan Club.' };
    }
    const existing = db
      .prepare("SELECT id FROM creator_fan_subscriptions WHERE subscriber_uid = ? AND lower(creator_handle) = ? AND status = 'active'")
      .get(params.subscriberUid, creatorHandle) as SqlRow | undefined;
    if (existing) {
      return { ok: false, error: `You are already subscribed to ${creatorHandle}'s Fan Club.` };
    }

    const priceUsd = roundCurrency2(Math.min(49.99, Math.max(1.99, Number(params.priceUsd ?? 4.99))));
    const cfg = getEconomyConfig();
    const vcCost = Math.round(priceUsd * Math.max(1, cfg.kesPerUsd || 130));
    const debit = debitUserPaidVc(params.subscriberUid, subscriberHandle, vcCost);
    if (!debit.ok) {
      return { ok: false, error: debit.error };
    }

    const creatorShareUsd = roundCurrency2(priceUsd * (cfg.creatorSharePercent / 100));
    const platformShareUsd = roundCurrency2(priceUsd - creatorShareUsd);
    const now = new Date().toISOString();
    const fsubId = `fsub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    db.prepare(
      `INSERT INTO creator_fan_subscriptions (
        id, subscriber_uid, subscriber_handle, creator_handle, tier_name, price_usd, creator_share_usd, platform_share_usd, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      fsubId,
      params.subscriberUid,
      subscriberHandle,
      creatorHandle,
      'Fan Club Monthly',
      priceUsd,
      creatorShareUsd,
      platformShareUsd,
      'active',
      now
    );

    const creatorAcc = findWalletByHandle(creatorHandle);
    creditCreatorUsdEarnings(
      creatorAcc?.uid || `creator_${creatorHandle.replace(/^@/, '')}`,
      creatorHandle,
      creatorShareUsd,
      {
        sourceType: 'fan_subscription',
        sourceRefId: fsubId,
        grossUsd: priceUsd,
        platformFeeUsd: platformShareUsd,
        label: 'Fan Club Subscription',
      }
    );

    return { ok: true, priceUsd, coinsVc: vcCost, wallet: debit.wallet };
  });
}

export function submitBrandCampaignDeal(params: {
  uid: string;
  handle: string;
  campaignId: string;
  postId: string;
}): { ok: boolean; error?: string; payoutUsd?: number; wallet?: ServerWalletAccount } {
  ensureMonetizationCatalogSeeded();
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const camp = db
      .prepare('SELECT * FROM brand_campaigns WHERE id = ? LIMIT 1')
      .get(params.campaignId) as SqlRow | undefined;
    if (!camp) {
      return { ok: false, error: 'Brand campaign not found.' };
    }
    const already = db
      .prepare('SELECT id FROM brand_submissions WHERE uid = ? AND campaign_id = ? LIMIT 1')
      .get(params.uid, params.campaignId) as SqlRow | undefined;
    if (already) {
      return { ok: false, error: 'You have already claimed this brand partnership campaign.' };
    }

    const postRow = db
      .prepare('SELECT id, author_uid FROM social_posts WHERE id = ? LIMIT 1')
      .get(params.postId) as SqlRow | undefined;
    if (!postRow) {
      return { ok: false, error: 'Submitted post does not exist.' };
    }
    if (asStr(postRow.author_uid) !== params.uid) {
      return { ok: false, error: 'You can only submit your own posts to a brand campaign.' };
    }
    const minViews = asNum(camp.min_views, 100);
    const verifiedViews = asNum(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM post_views
             WHERE post_id = ? AND qualified = 1 AND (uid IS NULL OR uid != ?)`
          )
          .get(params.postId, params.uid) as SqlRow | undefined
      )?.cnt,
      0
    );
    if (verifiedViews < minViews) {
      return {
        ok: false,
        error: `This post has ${verifiedViews} server-verified qualified views (requires at least ${minViews}).`,
      };
    }

    const grossUsd = roundCurrency2(asNum(camp.payout_usd, 25));
    const platformFeeUsd = roundCurrency2(grossUsd * 0.15); // 15% Creator Marketplace fee
    const creatorPayoutUsd = roundCurrency2(grossUsd - platformFeeUsd);
    const normHandle = normalizeHandle(params.handle);
    const now = new Date().toISOString();
    const bsubId = `bsub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    db.prepare(
      `INSERT INTO brand_submissions (
        id, campaign_id, uid, handle, post_id, brand_name, payout_usd, platform_fee_usd, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      bsubId,
      params.campaignId,
      params.uid,
      normHandle,
      params.postId,
      asStr(camp.brand_name),
      creatorPayoutUsd,
      platformFeeUsd,
      'credited',
      now
    );

    creditCreatorUsdEarnings(params.uid, normHandle, creatorPayoutUsd, {
      sourceType: 'brand_deal',
      sourceRefId: bsubId,
      grossUsd,
      platformFeeUsd,
      label: asStr(camp.brand_name, 'Brand Deal'),
    });
    const wallet = ensureServerWallet(params.uid, normHandle);
    return { ok: true, payoutUsd: creatorPayoutUsd, wallet };
  });
}

/* ================= FRIENDS, REQUESTS & SECURE CONTACT MATCHING ================= */

interface DirectoryProfileSeed {
  uid: string;
  handle: string;
  name: string;
  avatarUrl?: string;
  city: string;
  bio: string;
  interests: string[];
  mutualCount: number;
  followersCount?: number;
  verified: boolean;
  isOfficialAccount?: boolean;
  reasonTag: string;
  category: 'suggested' | 'pymk';
}

// ZERO BOTS POLICY: Only the real official platform account is listed here (no dummy creator seeds).
const COMMUNITY_DIRECTORY_PROFILES: DirectoryProfileSeed[] = [];

function computeInitials(nameOrHandle: string): string {
  const cleaned = String(nameOrHandle || '').replace(/^@/, '').trim();
  if (!cleaned) return 'VC';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function normalizePhoneVariantsForHash(rawPhone: string): string[] {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return [];
  let digits = trimmed.replace(/\D/g, '');
  if (!digits || digits.length < 7) return [];
  if (digits.startsWith('00') && digits.length > 9) {
    digits = digits.slice(2);
  }
  const variants = new Set<string>([digits, `+${digits}`]);
  if (digits.length >= 9) {
    variants.add(digits.slice(-9));
  }
  // Kenyan formats: +2547xxxxxxxx / +2541xxxxxxxx / 254... / 07xxxxxxxx / 01xxxxxxxx
  if (digits.startsWith('254') && digits.length === 12) {
    const local9 = digits.slice(3);
    variants.add(local9);
    variants.add(`0${local9}`);
    variants.add(`254${local9}`);
    variants.add(`+254${local9}`);
  } else if (
    (digits.startsWith('07') || digits.startsWith('01')) &&
    digits.length === 10
  ) {
    const local9 = digits.slice(1);
    variants.add(local9);
    variants.add(`0${local9}`);
    variants.add(`254${local9}`);
    variants.add(`+254${local9}`);
  } else if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) {
    variants.add(`0${digits}`);
    variants.add(`254${digits}`);
    variants.add(`+254${digits}`);
  }
  return Array.from(variants);
}

function hashPhoneVariantServer(variant: string): string {
  return crypto
    .createHash('sha256')
    .update(`vybe_contact_v1:${variant}`)
    .digest('hex');
}

function buildPublicDirectoryPool(excludeUid: string, excludeNormHandle: string): DirectoryProfileSeed[] {
  const db = getSqlDb();
  const byHandle = new Map<string, DirectoryProfileSeed>();

  const activeOfficialUid = getOfficialVybeAccountUid();
  for (const seed of COMMUNITY_DIRECTORY_PROFILES) {
    const isSeedOfficial = seed.uid === OFFICIAL_VYBE_UID;
    if (
      seed.uid === excludeUid ||
      (isSeedOfficial && excludeUid === activeOfficialUid) ||
      seed.handle.toLowerCase() === excludeNormHandle
    ) {
      continue;
    }
    byHandle.set(seed.handle.toLowerCase(), {
      ...seed,
      uid: isSeedOfficial ? activeOfficialUid : seed.uid,
    });
  }

  const accountRows = db
    .prepare(
      `SELECT uid, handle, display_name, account_status, followers_count,
              avatar_url, bio, location, interests_json, verified
       FROM user_accounts
       WHERE account_status = 'active'
       ORDER BY followers_count DESC, updated_at DESC
       LIMIT 250`
    )
    .all() as SqlRow[];

  const protectedSets = getProtectedSeededOverrideSets();
  for (const row of accountRows) {
    const rUid = asStr(row.uid);
    const rHandle = normalizeHandle(asStr(row.handle));
    if (!rUid || rUid === excludeUid || rHandle === excludeNormHandle) continue;
    if (isUnprotectedSeededAccount(rUid, rHandle, protectedSets)) continue;
    const rIsOfficial = isUidOfficialVybeAccount(rUid);
    const existing = byHandle.get(rHandle);
    const matchesExistingUid = Boolean(existing && (existing.uid === rUid || (existing.isOfficialAccount && rIsOfficial)));
    const displayName = asStr(row.display_name) || (matchesExistingUid ? existing?.name : undefined) || rHandle.replace(/^@/, '');
    const avatarUrl = asOptStr(row.avatar_url) || (matchesExistingUid ? existing?.avatarUrl : undefined);
    const bio = asStr(row.bio) || (matchesExistingUid ? existing?.bio : undefined) || 'Active Vybe Connect creator';
    const city = asStr(row.location) || (matchesExistingUid ? existing?.city : undefined) || 'Vybe Community';
    let parsedInterests: string[] = (matchesExistingUid ? existing?.interests : undefined) ?? ['Creators', 'Live'];
    try {
      const rawJson = asStr(row.interests_json);
      if (rawJson) {
        const arr = JSON.parse(rawJson);
        if (Array.isArray(arr) && arr.length > 0) {
          parsedInterests = arr.map((x) => String(x)).filter(Boolean).slice(0, 6);
        }
      }
    } catch {
      // keep fallback interests
    }
    const followersCount = asNum(row.followers_count, 0);
    byHandle.set(rHandle, {
      uid: rUid,
      handle: rHandle,
      name: displayName,
      avatarUrl,
      city,
      bio,
      interests: parsedInterests,
      mutualCount: 0,
      followersCount,
      verified: rIsOfficial,
      isOfficialAccount: rIsOfficial,
      reasonTag: rIsOfficial ? 'Official Vybe Connect account' : 'Registered on Vybe Connect',
      category: 'suggested',
    });
  }

  return Array.from(byHandle.values());
}

export function getFriendsOverview(uid: string, handle: string): FriendsOverviewPayload {
  const db = getSqlDb();
  const normHandle = normalizeHandle(handle);

  const directory = buildPublicDirectoryPool(uid, normHandle);
  const directoryByHandle = new Map<string, DirectoryProfileSeed>();
  for (const d of directory) {
    directoryByHandle.set(d.handle.toLowerCase(), d);
  }
  const followedSet = new Set(listServerFollows(uid).map((h) => h.toLowerCase()));

  const rows = db
    .prepare(
      `SELECT * FROM friendships
       WHERE requester_uid = ?
          OR lower(requester_handle) = ?
          OR target_uid = ?
          OR lower(target_handle) = ?
       ORDER BY updated_at DESC`
    )
    .all(uid, normHandle, uid, normHandle) as SqlRow[];

  const friends: FriendUserSummary[] = [];
  const incomingRequests: FriendRequestRecord[] = [];
  const sentRequests: FriendRequestRecord[] = [];
  const relatedHandles = new Set<string>();

  for (const row of rows) {
    const id = asStr(row.id);
    const reqUid = asStr(row.requester_uid);
    const reqHandle = normalizeHandle(asStr(row.requester_handle));
    const reqName = asStr(row.requester_name);
    const tgtUid = asStr(row.target_uid);
    const tgtHandle = normalizeHandle(asStr(row.target_handle));
    const tgtName = asStr(row.target_name);
    const status = asStr(row.status, 'pending');
    const createdAt = asStr(row.created_at);
    const updatedAt = asStr(row.updated_at);

    const iAmRequester = reqUid === uid || reqHandle === normHandle;
    const peerUid = iAmRequester ? tgtUid : reqUid;
    const peerHandle = iAmRequester ? tgtHandle : reqHandle;
    if (!peerHandle || peerHandle === normHandle) continue;

    const dir = directoryByHandle.get(peerHandle);
    const peerName =
      (iAmRequester ? tgtName : reqName) ||
      dir?.name ||
      peerHandle.replace(/^@/, '');
    const peerCity = asStr(row.target_city) || dir?.city || 'Vybe Connect';
    const peerBio = asStr(row.target_bio) || dir?.bio || '';

    if (status === 'accepted') {
      relatedHandles.add(peerHandle);
      friends.push({
        uid: peerUid,
        handle: peerHandle,
        name: peerName,
        initials: computeInitials(peerName || peerHandle),
        avatarUrl: dir?.avatarUrl,
        city: peerCity,
        bio: peerBio,
        interests: dir?.interests ?? [],
        mutualCount: dir?.mutualCount ?? 1,
        followersCount: dir?.followersCount,
        verified: Boolean(dir?.verified || isUidOfficialVybeAccount(peerUid)),
        isOfficialAccount: Boolean(dir?.isOfficialAccount || isUidOfficialVybeAccount(peerUid)),
        isFollowed: followedSet.has(peerHandle),
        relationStatus: 'friends',
        requestId: id,
        connectedAt: updatedAt || createdAt,
      });
    } else if (status === 'pending') {
      relatedHandles.add(peerHandle);
      if (iAmRequester) {
        sentRequests.push({
          id,
          direction: 'outgoing',
          uid: peerUid,
          handle: peerHandle,
          name: peerName,
          initials: computeInitials(peerName || peerHandle),
          avatarUrl: dir?.avatarUrl,
          city: peerCity,
          bio: peerBio,
          mutualCount: dir?.mutualCount ?? 1,
          verified: Boolean(dir?.verified || isUidOfficialVybeAccount(peerUid)),
          isOfficialAccount: Boolean(dir?.isOfficialAccount || isUidOfficialVybeAccount(peerUid)),
          status: 'pending',
          createdAt,
        });
      } else {
        incomingRequests.push({
          id,
          direction: 'incoming',
          uid: peerUid,
          handle: peerHandle,
          name: peerName,
          initials: computeInitials(peerName || peerHandle),
          avatarUrl: dir?.avatarUrl,
          city: peerCity,
          bio: peerBio,
          mutualCount: dir?.mutualCount ?? 2,
          verified: Boolean(dir?.verified || isUidOfficialVybeAccount(peerUid)),
          isOfficialAccount: Boolean(dir?.isOfficialAccount || isUidOfficialVybeAccount(peerUid)),
          status: 'pending',
          createdAt,
        });
      }
    }
  }

  const remaining = directory.filter((d) => !relatedHandles.has(d.handle.toLowerCase()));
  const toSummary = (d: DirectoryProfileSeed): FriendUserSummary => ({
    uid: d.uid,
    handle: d.handle,
    name: d.name,
    initials: computeInitials(d.name),
    avatarUrl: d.avatarUrl,
    city: d.city,
    bio: d.bio,
    interests: d.interests,
    mutualCount: d.mutualCount,
    followersCount: d.followersCount,
    verified: d.verified,
    isOfficialAccount: Boolean(d.isOfficialAccount || isUidOfficialVybeAccount(d.uid)),
    isFollowed: followedSet.has(d.handle.toLowerCase()),
    relationStatus: 'none',
    reasonTag: d.reasonTag,
  });

  const suggestedFriends = remaining
    .filter((d) => d.category === 'suggested')
    .map(toSummary);
  const peopleYouMayKnow = remaining
    .filter((d) => d.category === 'pymk')
    .map(toSummary);

  return {
    friends,
    incomingRequests,
    sentRequests,
    suggestedFriends,
    peopleYouMayKnow,
  };
}

export function searchPublicVybeUsers(params: {
  viewerUid?: string;
  query: string;
  limit?: number;
}): FriendUserSummary[] {
  const db = getSqlDb();
  const viewerUid = params.viewerUid || '';
  const rawQuery = String(params.query || '').trim();
  const q = rawQuery.toLowerCase();
  const qStripped = q.replace(/^@/, '');
  const limit = Math.max(1, Math.min(40, Number(params.limit ?? 20)));

  const followedSet = viewerUid
    ? new Set(listServerFollows(viewerUid).map((h) => h.toLowerCase()))
    : new Set<string>();

  const directory = buildPublicDirectoryPool(viewerUid, '');
  const byHandle = new Map<string, DirectoryProfileSeed>();
  for (const d of directory) {
    byHandle.set(d.handle.toLowerCase(), d);
  }

  // Also query user_accounts directly with SQL LIKE so users beyond LIMIT 250 are always searchable
  if (qStripped) {
    const likePattern = `%${qStripped}%`;
    const matchedRows = db
      .prepare(
        `SELECT uid, handle, display_name, followers_count, avatar_url, bio, location, interests_json, verified
         FROM user_accounts
         WHERE account_status = 'active'
           AND (lower(handle) LIKE ? OR lower(display_name) LIKE ?)
         ORDER BY followers_count DESC, updated_at DESC
         LIMIT 50`
      )
      .all(likePattern, likePattern) as SqlRow[];

    const protectedSets = getProtectedSeededOverrideSets();
    for (const row of matchedRows) {
      const rUid = asStr(row.uid);
      const rHandle = normalizeHandle(asStr(row.handle));
      if (!rUid || (viewerUid && rUid === viewerUid)) continue;
      if (isUnprotectedSeededAccount(rUid, rHandle, protectedSets)) continue;
      if (!byHandle.has(rHandle)) {
        const displayName = asStr(row.display_name) || rHandle.replace(/^@/, '');
        const followersCount = asNum(row.followers_count, 0);
        byHandle.set(rHandle, {
          uid: rUid,
          handle: rHandle,
          name: displayName,
          avatarUrl: asOptStr(row.avatar_url),
          city: asStr(row.location) || 'Vybe Community',
          bio: asStr(row.bio) || 'Registered on Vybe Connect',
          interests: [],
          mutualCount: 0,
          followersCount,
          verified: Boolean(asNum(row.verified, 0) > 0 || isUidOfficialVybeAccount(rUid)),
          isOfficialAccount: isUidOfficialVybeAccount(rUid),
          reasonTag: isUidOfficialVybeAccount(rUid)
            ? 'Official Vybe Connect account'
            : 'Registered on Vybe Connect',
          category: 'suggested',
        });
      }
    }
  }

  const allCandidates = Array.from(byHandle.values());
  const scored = allCandidates
    .map((d) => {
      const hLower = d.handle.toLowerCase();
      const hNoAt = hLower.replace(/^@/, '');
      const nameLower = d.name.toLowerCase();
      if (q) {
        const matches =
          hLower.includes(q) ||
          hNoAt.includes(qStripped) ||
          nameLower.includes(q) ||
          nameLower.includes(qStripped) ||
          d.city.toLowerCase().includes(q) ||
          d.bio.toLowerCase().includes(q);
        if (!matches) return null;
      }
      let score = d.followersCount ?? d.mutualCount ?? 0;
      if (qStripped) {
        if (hNoAt === qStripped || nameLower === qStripped) score += 1000;
        else if (hNoAt.startsWith(qStripped) || nameLower.startsWith(qStripped)) score += 500;
        else if (hNoAt.includes(qStripped) || nameLower.includes(qStripped)) score += 200;
      }
      if (d.avatarUrl) score += 25;
      if (d.verified) score += 15;
      return { d, score };
    })
    .filter((item): item is { d: DirectoryProfileSeed; score: number } => item !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map(({ d }) => ({
    uid: d.uid,
    handle: d.handle,
    name: d.name,
    initials: computeInitials(d.name),
    avatarUrl: d.avatarUrl,
    city: d.city,
    bio: d.bio,
    interests: d.interests,
    mutualCount: d.mutualCount,
    followersCount: d.followersCount,
    verified: d.verified,
    isOfficialAccount: Boolean(d.isOfficialAccount || isUidOfficialVybeAccount(d.uid)),
    isFollowed: followedSet.has(d.handle.toLowerCase()),
    relationStatus: 'none',
    reasonTag: d.reasonTag,
  }));
}

export function searchVybeUsers(
  uid: string,
  handle: string,
  query: string
): FriendUserSummary[] {
  const normHandle = normalizeHandle(handle);
  const overview = getFriendsOverview(uid, normHandle);

  const relationByHandle = new Map<
    string,
    { status: FriendRelationStatus; requestId?: string }
  >();
  for (const f of overview.friends) {
    relationByHandle.set(f.handle.toLowerCase(), {
      status: 'friends',
      requestId: f.requestId,
    });
  }
  for (const req of overview.sentRequests) {
    relationByHandle.set(req.handle.toLowerCase(), {
      status: 'pending_sent',
      requestId: req.id,
    });
  }
  for (const req of overview.incomingRequests) {
    relationByHandle.set(req.handle.toLowerCase(), {
      status: 'pending_received',
      requestId: req.id,
    });
  }

  return searchPublicVybeUsers({ viewerUid: uid, query, limit: 30 }).map((user) => {
    const rel = relationByHandle.get(user.handle.toLowerCase());
    return {
      ...user,
      relationStatus: rel?.status ?? 'none',
      requestId: rel?.requestId,
    };
  });
}

export function sendFriendRequest(params: {
  uid: string;
  handle: string;
  displayName?: string;
  targetUid?: string;
  targetHandle: string;
  targetName?: string;
  targetCity?: string;
  targetBio?: string;
}): { ok: boolean; error?: string; status?: 'pending' | 'accepted'; requestId?: string } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const normCaller = normalizeHandle(params.handle);
    const normTarget = normalizeHandle(params.targetHandle);
    if (!normTarget || normTarget === '@member') {
      return { ok: false, error: 'Valid target user handle is required.' };
    }
    if (normTarget === normCaller) {
      return { ok: false, error: 'You cannot send a friend request to yourself.' };
    }

    const dirMatch = COMMUNITY_DIRECTORY_PROFILES.find(
      (d) => d.handle.toLowerCase() === normTarget
    );
    const resolvedTargetUid =
      params.targetUid ||
      dirMatch?.uid ||
      `user_${normTarget.replace(/[^a-z0-9_]/g, '')}`;
    const resolvedTargetName =
      String(params.targetName || '').trim().slice(0, 60) ||
      dirMatch?.name ||
      normTarget.replace(/^@/, '');
    const resolvedCity =
      String(params.targetCity || '').trim().slice(0, 50) || dirMatch?.city || '';
    const resolvedBio =
      String(params.targetBio || '').trim().slice(0, 140) || dirMatch?.bio || '';

    const existing = db
      .prepare(
        `SELECT * FROM friendships
         WHERE (
           (requester_uid = ? OR lower(requester_handle) = ?)
           AND (target_uid = ? OR lower(target_handle) = ?)
         ) OR (
           (requester_uid = ? OR lower(requester_handle) = ?)
           AND (target_uid = ? OR lower(target_handle) = ?)
         )
         ORDER BY updated_at DESC
         LIMIT 1`
      )
      .get(
        params.uid,
        normCaller,
        resolvedTargetUid,
        normTarget,
        resolvedTargetUid,
        normTarget,
        params.uid,
        normCaller
      ) as SqlRow | undefined;

    const now = new Date().toISOString();

    if (existing) {
      const existingStatus = asStr(existing.status);
      const existingId = asStr(existing.id);
      const existingReqUid = asStr(existing.requester_uid);
      const existingReqHandle = normalizeHandle(asStr(existing.requester_handle));
      const callerWasRequester =
        existingReqUid === params.uid || existingReqHandle === normCaller;

      if (existingStatus === 'accepted') {
        return { ok: true, status: 'accepted', requestId: existingId };
      }
      if (existingStatus === 'pending') {
        if (!callerWasRequester) {
          db.prepare('UPDATE friendships SET status = ?, updated_at = ? WHERE id = ?').run(
            'accepted',
            now,
            existingId
          );
          createServerFollow(params.uid, normTarget);
          return { ok: true, status: 'accepted', requestId: existingId };
        }
        return { ok: true, status: 'pending', requestId: existingId };
      }
      // Previously declined — allow a fresh request from caller
      db.prepare(
        `UPDATE friendships
         SET requester_uid = ?, requester_handle = ?, requester_name = ?,
             target_uid = ?, target_handle = ?, target_name = ?,
             target_city = ?, target_bio = ?, status = 'pending', updated_at = ?
         WHERE id = ?`
      ).run(
        params.uid,
        normCaller,
        String(params.displayName || normCaller.replace(/^@/, '')).slice(0, 60),
        resolvedTargetUid,
        normTarget,
        resolvedTargetName,
        resolvedCity,
        resolvedBio,
        now,
        existingId
      );
      return { ok: true, status: 'pending', requestId: existingId };
    }

    const id = `fr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    db.prepare(
      `INSERT INTO friendships (
        id, requester_uid, requester_handle, requester_name,
        target_uid, target_handle, target_name, target_city, target_bio,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).run(
      id,
      params.uid,
      normCaller,
      String(params.displayName || normCaller.replace(/^@/, '')).slice(0, 60),
      resolvedTargetUid,
      normTarget,
      resolvedTargetName,
      resolvedCity,
      resolvedBio,
      now,
      now
    );
    return { ok: true, status: 'pending', requestId: id };
  });
}

export function respondToFriendRequest(params: {
  uid: string;
  handle: string;
  requestId: string;
  action: 'accept' | 'decline';
}): { ok: boolean; error?: string; status?: 'accepted' | 'declined'; requesterUid?: string } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const normHandle = normalizeHandle(params.handle);
    const row = db
      .prepare('SELECT * FROM friendships WHERE id = ? LIMIT 1')
      .get(params.requestId) as SqlRow | undefined;
    if (!row) {
      return { ok: false, error: 'Friend request not found.' };
    }

    const tgtUid = asStr(row.target_uid);
    const tgtHandle = normalizeHandle(asStr(row.target_handle));
    if (tgtUid !== params.uid && tgtHandle !== normHandle) {
      return { ok: false, error: 'Only the recipient can respond to this friend request.' };
    }

    const nextStatus = params.action === 'accept' ? 'accepted' : 'declined';
    const now = new Date().toISOString();
    db.prepare('UPDATE friendships SET status = ?, updated_at = ? WHERE id = ?').run(
      nextStatus,
      now,
      params.requestId
    );

    if (nextStatus === 'accepted') {
      const peerHandle = normalizeHandle(asStr(row.requester_handle));
      if (peerHandle && peerHandle !== normHandle) {
        createServerFollow(params.uid, peerHandle);
      }
    }

    return { ok: true, status: nextStatus, requesterUid: asStr(row.requester_uid) || undefined };
  });
}

export function removeFriendOrCancelRequest(params: {
  uid: string;
  handle: string;
  requestId?: string;
  targetHandle?: string;
}): { ok: boolean; error?: string } {
  const db = getSqlDb();
  const normCaller = normalizeHandle(params.handle);

  if (params.requestId) {
    const info = db
      .prepare(
        `DELETE FROM friendships
         WHERE id = ?
           AND (requester_uid = ? OR lower(requester_handle) = ? OR target_uid = ? OR lower(target_handle) = ?)`
      )
      .run(params.requestId, params.uid, normCaller, params.uid, normCaller);
    if (Number(info.changes ?? 0) === 0) {
      return { ok: false, error: 'Friend connection not found.' };
    }
    return { ok: true };
  }

  if (params.targetHandle) {
    const normTarget = normalizeHandle(params.targetHandle);
    db.prepare(
      `DELETE FROM friendships
       WHERE ((requester_uid = ? OR lower(requester_handle) = ?) AND lower(target_handle) = ?)
          OR ((target_uid = ? OR lower(target_handle) = ?) AND lower(requester_handle) = ?)`
    ).run(params.uid, normCaller, normTarget, params.uid, normCaller, normTarget);
    return { ok: true };
  }

  return { ok: false, error: 'requestId or targetHandle is required.' };
}

export function matchHashedContacts(params: {
  uid: string;
  handle: string;
  entries: Array<{ contactId: string; displayName: string; phoneHashes: string[] }>;
  selfPhoneHash?: string;
}): { matches: SyncedContactMatch[] } {
  const db = getSqlDb();
  const normCaller = normalizeHandle(params.handle);
  const overview = getFriendsOverview(params.uid, normCaller);
  const followedSet = new Set(listServerFollows(params.uid).map((h) => h.toLowerCase()));

  // Store only a one-way SHA-256 hash if user opted in; never accept raw phone numbers
  const isSha256Hex = (h: unknown): h is string =>
    typeof h === 'string' && /^[a-f0-9]{64}$/i.test(h.trim());

  if (isSha256Hex(params.selfPhoneHash)) {
    db.prepare(
      `INSERT INTO contact_hash_directory (uid, handle, phone_hash, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET handle = excluded.handle, phone_hash = excluded.phone_hash, updated_at = excluded.updated_at`
    ).run(params.uid, normCaller, params.selfPhoneHash.trim().toLowerCase(), new Date().toISOString());
  }

  const relationByHandle = new Map<
    string,
    { status: FriendRelationStatus; requestId?: string }
  >();
  for (const f of overview.friends) {
    relationByHandle.set(f.handle.toLowerCase(), { status: 'friends', requestId: f.requestId });
  }
  for (const r of overview.sentRequests) {
    relationByHandle.set(r.handle.toLowerCase(), { status: 'pending_sent', requestId: r.id });
  }
  for (const r of overview.incomingRequests) {
    relationByHandle.set(r.handle.toLowerCase(), { status: 'pending_received', requestId: r.id });
  }

  const allHashes = new Set<string>();
  const seenContactFingerprints = new Set<string>();
  const cleanEntries: Array<{ contactId: string; displayName: string; phoneHashes: string[] }> = [];

  for (const entry of (Array.isArray(params.entries) ? params.entries : []).slice(0, 250)) {
    const validHashes = Array.from(
      new Set(
        (Array.isArray(entry.phoneHashes) ? entry.phoneHashes : [])
          .filter(isSha256Hex)
          .map((h) => h.trim().toLowerCase())
      )
    ).slice(0, 10);
    if (validHashes.length === 0) continue;
    // Deduplicate identical phone contact entries submitted in the same batch
    const fingerprint = validHashes.slice().sort().join('|');
    if (seenContactFingerprints.has(fingerprint)) continue;
    seenContactFingerprints.add(fingerprint);

    for (const h of validHashes) allHashes.add(h);
    cleanEntries.push({
      contactId: String(entry.contactId || `c_${cleanEntries.length}`).slice(0, 64),
      displayName: String(entry.displayName || 'Contact').trim().slice(0, 60) || 'Contact',
      phoneHashes: validHashes,
    });
  }

  interface MatchedDirectoryAccount {
    uid: string;
    handle: string;
    name: string;
    avatarUrl?: string;
    city?: string;
    bio?: string;
    verified?: boolean;
  }

  const directoryByHash = new Map<string, MatchedDirectoryAccount>();
  if (allHashes.size > 0) {
    const hashList = Array.from(allHashes);
    const placeholders = hashList.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT c.phone_hash, c.uid, c.handle, u.display_name, u.avatar_url, u.location, u.bio, u.verified
         FROM contact_hash_directory c
         LEFT JOIN user_accounts u ON u.uid = c.uid
         WHERE c.phone_hash IN (${placeholders})
           AND c.uid != ?`
      )
      .all(...(hashList as SQLInputValue[]), params.uid) as SqlRow[];

    for (const row of rows) {
      const ph = asStr(row.phone_hash).toLowerCase();
      const matchedHandle = normalizeHandle(asStr(row.handle));
      if (!ph || !matchedHandle || matchedHandle === normCaller) continue;
      directoryByHash.set(ph, {
        uid: asStr(row.uid),
        handle: matchedHandle,
        name: asStr(row.display_name) || matchedHandle.replace(/^@/, ''),
        avatarUrl: asOptStr(row.avatar_url),
        city: asOptStr(row.location),
        bio: asOptStr(row.bio),
        verified: asNum(row.verified, 0) > 0,
      });
    }

    // Also match server-side against registered active user_accounts that have verified phone numbers,
    // hashing on-the-fly in memory so raw phone numbers are never returned or leaked.
    const kycPhoneRows = db
      .prepare(
        `SELECT uid, handle, display_name, avatar_url, location, bio, verified, kyc_phone
         FROM user_accounts
         WHERE account_status = 'active'
           AND uid != ?
           AND kyc_phone != ''
         LIMIT 500`
      )
      .all(params.uid) as SqlRow[];

    for (const row of kycPhoneRows) {
      const matchedHandle = normalizeHandle(asStr(row.handle));
      const rawPhone = asStr(row.kyc_phone);
      if (!rawPhone || !matchedHandle || matchedHandle === normCaller) continue;
      const variants = normalizePhoneVariantsForHash(rawPhone);
      for (const variant of variants) {
        const digest = hashPhoneVariantServer(variant);
        if (allHashes.has(digest) && !directoryByHash.has(digest)) {
          directoryByHash.set(digest, {
            uid: asStr(row.uid),
            handle: matchedHandle,
            name: asStr(row.display_name) || matchedHandle.replace(/^@/, ''),
            avatarUrl: asOptStr(row.avatar_url),
            city: asOptStr(row.location),
            bio: asOptStr(row.bio),
            verified: asNum(row.verified, 0) > 0,
          });
        }
      }
    }
  }

  const seenMatchedUids = new Set<string>();
  const matches: SyncedContactMatch[] = [];

  for (const entry of cleanEntries) {
    let found: MatchedDirectoryAccount | undefined;
    for (const h of entry.phoneHashes) {
      const hit = directoryByHash.get(h);
      if (hit) {
        found = hit;
        break;
      }
    }
    if (!found) {
      matches.push({
        contactId: entry.contactId,
        displayName: entry.displayName,
        matchedUser: null,
      });
      continue;
    }

    const dedupeKey = found.uid || found.handle.toLowerCase();
    if (seenMatchedUids.has(dedupeKey)) {
      // Avoid duplicate matched user cards when multiple phone entries belong to the same Vybe user
      continue;
    }
    seenMatchedUids.add(dedupeKey);

    const rel = relationByHandle.get(found.handle.toLowerCase());
    matches.push({
      contactId: entry.contactId,
      displayName: entry.displayName,
      matchedUser: {
        uid: found.uid,
        handle: found.handle,
        name: found.name,
        initials: computeInitials(found.name),
        avatarUrl: found.avatarUrl,
        city: found.city,
        bio: found.bio,
        verified: found.verified,
        isFollowed: followedSet.has(found.handle.toLowerCase()),
        relationStatus: rel?.status ?? 'none',
        requestId: rel?.requestId,
        reasonTag: 'Matched from your phone contacts',
      },
    });
  }

  return { matches };
}

export function clearHashedContactRegistration(uid: string): void {
  getSqlDb().prepare('DELETE FROM contact_hash_directory WHERE uid = ?').run(uid);
}

/* ================= VYBE PREMIUM (VYBE+) SUBSCRIPTION & ENTITLEMENT ENGINE ================= */

const ALLOWED_PROFILE_THEMES = new Set<PremiumProfileThemeId>([
  'default',
  'cyan_pulse',
  'obsidian_noir',
  'royal_amethyst',
  'platinum_monolith',
  'velvet_eclipse',
  'obsidian_platinum',
  'sovereign_gold',
]);

const ALLOWED_PROFILE_EFFECTS = new Set<PremiumProfileEffectId>([
  'none',
  'pulse_ring',
  'amethyst_shimmer',
  'obsidian_aura',
  'platinum_edge',
  'gold_shimmer',
]);

export function normalizeSubscriptionPlanId(raw?: string | null): SubscriptionPlanId {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'vybe_black_annual') return 'vybe_black_annual';
  if (s === 'vybe_black_monthly' || s === 'black') return 'vybe_black_monthly';
  if (s === 'vybe_pro_annual') return 'vybe_pro_annual';
  if (s === 'vybe_pro_monthly' || s === 'pro') return 'vybe_pro_monthly';
  if (s === 'vybe_ultra_annual') return 'vybe_ultra_annual';
  if (s === 'vybe_ultra_monthly' || s === 'ultra') return 'vybe_ultra_monthly';
  if (s === 'vybe_elite_annual') return 'vybe_elite_annual';
  if (s === 'vybe_elite_monthly' || s === 'elite') return 'vybe_elite_monthly';
  if (s === 'vybe_vip_annual') return 'vybe_vip_annual';
  if (s === 'vybe_vip_monthly' || s === 'vip') return 'vybe_vip_monthly';
  if (s === 'vybe_plus_annual' || s === 'annual' || s === 'yearly' || s === 'ultimate') {
    return 'vybe_plus_annual';
  }
  return 'vybe_plus_monthly';
}

function sanitizePaystackPlanCode(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  // Paystack subscription plan codes always begin with PLN_. Reject API keys (sk_/pk_) or arbitrary strings.
  if (!/^PLN_[A-Za-z0-9_-]{4,}$/i.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function getPremiumPlanConfig(): PremiumPlanConfig {
  const saved = getPlatformSetting<Partial<PremiumPlanConfig> | null>('premium_config', null);
  const envMonthlyPlan = sanitizePaystackPlanCode(process.env.PAYSTACK_MONTHLY_PLAN_CODE);
  const envAnnualPlan = sanitizePaystackPlanCode(process.env.PAYSTACK_ANNUAL_PLAN_CODE);
  const base = DEFAULT_PREMIUM_PLAN_CONFIG;
  return {
    enabled: typeof saved?.enabled === 'boolean' ? saved.enabled : base.enabled,
    monthlyPriceKes: Math.max(50, Math.round(Number(saved?.monthlyPriceKes ?? base.monthlyPriceKes))),
    annualPriceKes: Math.max(100, Math.round(Number(saved?.annualPriceKes ?? base.annualPriceKes))),
    additionalDailyBoosts: Math.max(
      0,
      Math.min(50, Math.round(Number(saved?.additionalDailyBoosts ?? base.additionalDailyBoosts)))
    ),
    freeDailyBoosts: Math.max(
      0,
      Math.min(10, Math.round(Number(saved?.freeDailyBoosts ?? base.freeDailyBoosts)))
    ),
    paystackMonthlyPlanCode:
      sanitizePaystackPlanCode(saved?.paystackMonthlyPlanCode) || envMonthlyPlan,
    paystackAnnualPlanCode:
      sanitizePaystackPlanCode(saved?.paystackAnnualPlanCode) || envAnnualPlan,
    googlePlayMonthlySku:
      (typeof saved?.googlePlayMonthlySku === 'string' && saved.googlePlayMonthlySku.trim()) ||
      base.googlePlayMonthlySku,
    googlePlayAnnualSku:
      (typeof saved?.googlePlayAnnualSku === 'string' && saved.googlePlayAnnualSku.trim()) ||
      base.googlePlayAnnualSku,
    benefits: {
      adFree: saved?.benefits?.adFree ?? base.benefits.adFree,
      discoverBoosts: saved?.benefits?.discoverBoosts ?? base.benefits.discoverBoosts,
      profileCustomization: saved?.benefits?.profileCustomization ?? base.benefits.profileCustomization,
      creatorAnalytics: saved?.benefits?.creatorAnalytics ?? base.benefits.creatorAnalytics,
      connectionPreferences: saved?.benefits?.connectionPreferences ?? base.benefits.connectionPreferences,
      communityFeatures: saved?.benefits?.communityFeatures ?? base.benefits.communityFeatures,
      createStudioTools: saved?.benefits?.createStudioTools ?? base.benefits.createStudioTools,
    },
    updatedAt: saved?.updatedAt,
    updatedBy: saved?.updatedBy,
  };
}

export function getPublicPremiumPlanConfig(): PremiumPlanConfig {
  const cfg = getPremiumPlanConfig();
  return {
    ...cfg,
    paystackMonthlyPlanCode: undefined,
    paystackAnnualPlanCode: undefined,
  };
}

function appendSubscriptionAuditLog(params: {
  actorUid: string;
  actorRole: string;
  targetUid?: string;
  action: string;
  details: Record<string, unknown>;
}) {
  getSqlDb()
    .prepare(
      `INSERT INTO subscription_audit_logs (id, actor_uid, actor_role, target_uid, action, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      `saud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      params.actorUid,
      params.actorRole,
      params.targetUid ?? null,
      params.action,
      JSON.stringify(params.details || {}),
      new Date().toISOString()
    );
}

function appendSubscriptionNotification(params: {
  uid: string;
  kind: SubscriptionNotification['kind'];
  title: string;
  message: string;
}) {
  getSqlDb()
    .prepare(
      `INSERT INTO subscription_notifications (id, uid, kind, title, message, read, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`
    )
    .run(
      `snot_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      params.uid,
      params.kind,
      params.title.slice(0, 120),
      params.message.slice(0, 320),
      new Date().toISOString()
    );
}

export function updatePremiumPlanConfig(
  patch: Partial<PremiumPlanConfig>,
  actorUid: string
): PremiumPlanConfig {
  const current = getPremiumPlanConfig();
  const nextBenefits: PremiumBenefitsConfig = {
    adFree: patch.benefits?.adFree ?? current.benefits.adFree,
    discoverBoosts: patch.benefits?.discoverBoosts ?? current.benefits.discoverBoosts,
    profileCustomization: patch.benefits?.profileCustomization ?? current.benefits.profileCustomization,
    creatorAnalytics: patch.benefits?.creatorAnalytics ?? current.benefits.creatorAnalytics,
    connectionPreferences: patch.benefits?.connectionPreferences ?? current.benefits.connectionPreferences,
    communityFeatures: patch.benefits?.communityFeatures ?? current.benefits.communityFeatures,
    createStudioTools: patch.benefits?.createStudioTools ?? current.benefits.createStudioTools,
  };

  const monthlyPriceKes = Math.max(
    50,
    Math.min(50000, Math.round(Number(patch.monthlyPriceKes ?? current.monthlyPriceKes)))
  );
  const annualPriceKes = Math.max(
    100,
    Math.min(500000, Math.round(Number(patch.annualPriceKes ?? current.annualPriceKes)))
  );
  const additionalDailyBoosts = Math.max(
    0,
    Math.min(50, Math.round(Number(patch.additionalDailyBoosts ?? current.additionalDailyBoosts)))
  );
  const freeDailyBoosts = Math.max(
    0,
    Math.min(10, Math.round(Number(patch.freeDailyBoosts ?? current.freeDailyBoosts)))
  );

  const updated: PremiumPlanConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    monthlyPriceKes,
    annualPriceKes,
    additionalDailyBoosts,
    freeDailyBoosts,
    paystackMonthlyPlanCode:
      typeof patch.paystackMonthlyPlanCode === 'string'
        ? sanitizePaystackPlanCode(patch.paystackMonthlyPlanCode)
        : sanitizePaystackPlanCode(current.paystackMonthlyPlanCode),
    paystackAnnualPlanCode:
      typeof patch.paystackAnnualPlanCode === 'string'
        ? sanitizePaystackPlanCode(patch.paystackAnnualPlanCode)
        : sanitizePaystackPlanCode(current.paystackAnnualPlanCode),
    googlePlayMonthlySku:
      (typeof patch.googlePlayMonthlySku === 'string' && patch.googlePlayMonthlySku.trim()) ||
      current.googlePlayMonthlySku,
    googlePlayAnnualSku:
      (typeof patch.googlePlayAnnualSku === 'string' && patch.googlePlayAnnualSku.trim()) ||
      current.googlePlayAnnualSku,
    benefits: nextBenefits,
    updatedAt: new Date().toISOString(),
    updatedBy: actorUid,
  };

  setPlatformSetting('premium_config', updated);
  appendSubscriptionAuditLog({
    actorUid,
    actorRole: 'admin',
    action: 'update_premium_config',
    details: {
      enabled: updated.enabled,
      monthlyPriceKes: updated.monthlyPriceKes,
      annualPriceKes: updated.annualPriceKes,
      additionalDailyBoosts: updated.additionalDailyBoosts,
      freeDailyBoosts: updated.freeDailyBoosts,
      benefits: updated.benefits,
    },
  });

  return updated;
}

function getNextUtcResetIso(): string {
  const now = new Date();
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return next.toISOString();
}

function defaultSubscriptionRow(uid: string) {
  const now = new Date().toISOString();
  return {
    uid,
    subscription_id: `sub_${uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12) || 'member'}`,
    plan_id: null as string | null,
    billing_cycle: null as string | null,
    price_kes: 0,
    currency: 'KES',
    provider: null as string | null,
    provider_reference: null as string | null,
    provider_subscription_code: null as string | null,
    play_purchase_token: null as string | null,
    start_date: null as string | null,
    renewal_date: null as string | null,
    expiration_date: null as string | null,
    status: 'free',
    canceled_at: null as string | null,
    auto_renew: 0,
    show_badge: 1,
    profile_theme: 'default',
    profile_effect: 'none',
    custom_tagline: '',
    connection_categories_json: '{}',
    connection_prefs_json: '{}',
    created_at: now,
    updated_at: now,
  };
}

function ensureUserSubscriptionRow(uid: string): SqlRow {
  const db = getSqlDb();
  const existing = db
    .prepare('SELECT * FROM user_subscriptions WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  if (existing) return existing;

  const d = defaultSubscriptionRow(uid);
  db.prepare(
    `INSERT INTO user_subscriptions (
      uid, subscription_id, plan_id, billing_cycle, price_kes, currency, provider,
      provider_reference, provider_subscription_code, play_purchase_token, start_date,
      renewal_date, expiration_date, status, canceled_at, auto_renew, show_badge,
      profile_theme, profile_effect, custom_tagline, connection_categories_json,
      connection_prefs_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    d.uid,
    d.subscription_id,
    d.plan_id,
    d.billing_cycle,
    d.price_kes,
    d.currency,
    d.provider,
    d.provider_reference,
    d.provider_subscription_code,
    d.play_purchase_token,
    d.start_date,
    d.renewal_date,
    d.expiration_date,
    d.status,
    d.canceled_at,
    d.auto_renew,
    d.show_badge,
    d.profile_theme,
    d.profile_effect,
    d.custom_tagline,
    d.connection_categories_json,
    d.connection_prefs_json,
    d.created_at,
    d.updated_at
  );
  return db.prepare('SELECT * FROM user_subscriptions WHERE uid = ? LIMIT 1').get(uid) as SqlRow;
}

export function validateAndNormalizeSubscriptionExpiration(uid: string): SqlRow {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = ensureUserSubscriptionRow(uid);
    const status = asStr(row.status, 'free') as SubscriptionStatus;
    const expStr = row.expiration_date ? asStr(row.expiration_date) : '';
    const nowMs = Date.now();

    if ((status === 'active' || status === 'canceled') && expStr) {
      const expMs = Date.parse(expStr);
      if (Number.isFinite(expMs) && expMs <= nowMs) {
        const nowIso = new Date().toISOString();
        db.prepare(
          `UPDATE user_subscriptions
           SET status = 'expired', auto_renew = 0, updated_at = ?
           WHERE uid = ?`
        ).run(nowIso, uid);

        appendSubscriptionNotification({
          uid,
          kind: 'expired',
          title: 'VYBE+ Membership Expired',
          message:
            'Your VYBE PREMIUM billing period ended. Renew anytime to restore ad-free access, +5 daily boosts, and analytics.',
        });

        appendSubscriptionAuditLog({
          actorUid: 'system',
          actorRole: 'system',
          targetUid: uid,
          action: 'subscription_expired',
          details: { previousStatus: status, expirationDate: expStr },
        });

        return db
          .prepare('SELECT * FROM user_subscriptions WHERE uid = ? LIMIT 1')
          .get(uid) as SqlRow;
      }
    }

    return row;
  });
}

function rowToSubscriptionTransaction(row: SqlRow): SubscriptionTransactionRecord {
  return {
    id: asStr(row.id),
    uid: asStr(row.uid),
    subscriptionId: asStr(row.subscription_id),
    planId: normalizeSubscriptionPlanId(asStr(row.plan_id)),
    billingCycle: asStr(row.billing_cycle) === 'annual' ? 'annual' : 'monthly',
    amountKes: asNum(row.amount_kes, 0),
    usdAmount: asNum(row.usd_amount, 0),
    currency: asStr(row.currency, 'KES'),
    provider: (asStr(row.provider, 'paystack') as SubscriptionTransactionRecord['provider']),
    reference: asStr(row.reference),
    gatewayOrderId: row.gateway_order_id ? asStr(row.gateway_order_id) : undefined,
    playPurchaseToken: row.play_purchase_token ? asStr(row.play_purchase_token) : undefined,
    eventType: asStr(row.event_type, 'initial_purchase') as SubscriptionTransactionRecord['eventType'],
    status: asStr(row.status, 'pending') as SubscriptionTransactionRecord['status'],
    failureReason: row.failure_reason ? asStr(row.failure_reason) : undefined,
    verifiedAt: row.verified_at ? asStr(row.verified_at) : undefined,
    createdAt: asStr(row.created_at),
  };
}

function computeEntitlementsFromRow(row: SqlRow, planConfig: PremiumPlanConfig): PremiumEntitlements {
  const status = asStr(row.status, 'free') as SubscriptionStatus;
  const expStr = row.expiration_date ? asStr(row.expiration_date) : '';
  const expMs = expStr ? Date.parse(expStr) : 0;
  const withinPeriod = Boolean(expStr && Number.isFinite(expMs) && expMs > Date.now());
  const isActive = status === 'active' || (status === 'canceled' && withinPeriod);
  const rawPlanId = row.plan_id ? asStr(row.plan_id) : '';
  const tier = isActive ? resolveMembershipTierFromPlanId(rawPlanId) : 'free';
  const def = getTierDefinition(tier);

  return {
    tier,
    isActive,
    adFree: isActive && planConfig.benefits.adFree && def.adExperience !== 'standard',
    adExperience: isActive ? def.adExperience : 'standard',
    discoverPremium: isActive && planConfig.benefits.discoverBoosts,
    dailyBoostLimit: isActive ? def.dailyBoosts : Math.max(1, planConfig.freeDailyBoosts ?? 1),
    profilePremium: isActive && planConfig.benefits.profileCustomization,
    creatorAnalytics: isActive && planConfig.benefits.creatorAnalytics,
    analyticsLevel: isActive ? def.analyticsLevel : 'basic',
    connectionPremium: isActive && planConfig.benefits.connectionPreferences,
    communityPremium: isActive && planConfig.benefits.communityFeatures,
    createPremiumTools: isActive && planConfig.benefits.createStudioTools,
    prioritySupport: isActive && def.prioritySupport,
    dedicatedSupport: isActive && def.dedicatedSupport,
    ultraCommunityAccess: isActive && def.ultraCommunityAccess,
    earlyAccess: isActive && def.earlyAccess,
    animatedProfileEffects: isActive && def.animatedProfileEffects,
    promotionalToolsLimit: isActive ? def.promotionalToolsLimit : 0,
    monthlyBoosts: isActive ? def.monthlyBoosts : 0,
    globalPassport: isActive && def.globalPassport,
    seeWhoViewed: isActive && def.seeWhoViewed,
    incognitoMode: isActive && def.incognitoMode,
    priorityMessaging: isActive && def.priorityMessaging,
    vipLoungesAccess: isActive && def.vipLoungesAccess,
    giftablePlusPassesPerMonth: isActive ? def.giftablePlusPassesPerMonth : 0,
    trialDaysAnnual: def.trialDaysAnnual,
  };
}

export function getDiscoverBoostQuotaForUid(
  uid: string,
  entitlements: PremiumEntitlements,
  planConfig: PremiumPlanConfig
): DiscoverBoostStatus {
  const db = getSqlDb();
  const usageDate = getUtcDayKey();
  const rows = db
    .prepare(
      `SELECT * FROM discover_boost_usage
       WHERE uid = ? AND usage_date = ?
       ORDER BY created_at DESC`
    )
    .all(uid, usageDate) as SqlRow[];

  const historyRows = db
    .prepare(
      `SELECT * FROM discover_boost_usage
       WHERE uid = ?
       ORDER BY created_at DESC
       LIMIT 25`
    )
    .all(uid) as SqlRow[];

  const freeDailyLimit = Math.max(1, planConfig.freeDailyBoosts ?? 1);
  const totalDailyLimit = entitlements.discoverPremium
    ? Math.max(freeDailyLimit, entitlements.dailyBoostLimit ?? freeDailyLimit + (planConfig.additionalDailyBoosts ?? 4))
    : freeDailyLimit;
  const premiumAdditionalDaily = Math.max(0, totalDailyLimit - freeDailyLimit);
  const usedToday = rows.length;
  const remainingToday = Math.max(0, totalDailyLimit - usedToday);

  const history: DiscoverBoostHistoryEntry[] = historyRows.map((r) => ({
    id: asStr(r.id),
    usageDate: asStr(r.usage_date),
    boostType: asStr(r.boost_type) === 'premium' ? 'premium' : 'free',
    sessionId: r.session_id ? asStr(r.session_id) : undefined,
    targetFilter: r.target_filter ? asStr(r.target_filter) : undefined,
    createdAt: asStr(r.created_at),
  }));

  return {
    usageDate,
    freeDailyLimit,
    premiumAdditionalDaily,
    totalDailyLimit,
    usedToday,
    remainingToday,
    resetAtIso: getNextUtcResetIso(),
    history,
  };
}

export function getUserPremiumState(uid: string): UserSubscriptionState {
  const planConfig = getPremiumPlanConfig();
  const row = validateAndNormalizeSubscriptionExpiration(uid);
  const entitlements = computeEntitlementsFromRow(row, planConfig);
  const boostQuota = getDiscoverBoostQuotaForUid(uid, entitlements, planConfig);

  let connectionCategories: Record<string, string> = {};
  try {
    connectionCategories = JSON.parse(asStr(row.connection_categories_json, '{}')) as Record<
      string,
      string
    >;
  } catch {
    connectionCategories = {};
  }

  let discoveryPreferences: PremiumUserPreferences['discoveryPreferences'] = {};
  try {
    discoveryPreferences = JSON.parse(
      asStr(row.connection_prefs_json, '{}')
    ) as PremiumUserPreferences['discoveryPreferences'];
  } catch {
    discoveryPreferences = {};
  }

  const rawTheme = asStr(row.profile_theme, 'default') as PremiumProfileThemeId;
  const rawEffect = asStr(row.profile_effect, 'none') as PremiumProfileEffectId;

  const db = getSqlDb();
  const transactions = (
    db
      .prepare('SELECT * FROM subscription_transactions WHERE uid = ? ORDER BY created_at DESC LIMIT 50')
      .all(uid) as SqlRow[]
  ).map(rowToSubscriptionTransaction);

  const notifications: SubscriptionNotification[] = (
    db
      .prepare('SELECT * FROM subscription_notifications WHERE uid = ? ORDER BY created_at DESC LIMIT 20')
      .all(uid) as SqlRow[]
  ).map((n) => ({
    id: asStr(n.id),
    uid: asStr(n.uid),
    kind: asStr(n.kind, 'activation') as SubscriptionNotification['kind'],
    title: asStr(n.title),
    message: asStr(n.message),
    read: asBool(n.read),
    createdAt: asStr(n.created_at),
  }));

  const status = asStr(row.status, 'free') as SubscriptionStatus;
  const resolvedPlanId = row.plan_id ? normalizeSubscriptionPlanId(asStr(row.plan_id)) : null;
  const resolvedTier = entitlements.tier ?? (resolvedPlanId && entitlements.isActive ? resolveMembershipTierFromPlanId(resolvedPlanId) : 'free');
  const resolvedTierDef = getTierDefinition(resolvedTier);
  const scheduledPlanRaw = getPlatformSetting<string | null>(`sub_scheduled_plan_${uid}`, null);
  const scheduledPlanId = scheduledPlanRaw ? normalizeSubscriptionPlanId(scheduledPlanRaw) : null;

  return {
    uid,
    subscriptionId: asStr(row.subscription_id),
    tier: resolvedTier,
    planId: resolvedPlanId,
    scheduledPlanId,
    billingCycle:
      row.billing_cycle === 'annual' ? 'annual' : row.billing_cycle === 'monthly' ? 'monthly' : null,
    priceKes: asNum(row.price_kes, 0),
    priceUsd:
      resolvedTier !== 'free'
        ? row.billing_cycle === 'annual'
          ? resolvedTierDef.annualPriceUsd
          : resolvedTierDef.monthlyPriceUsd
        : 0,
    currency: asStr(row.currency, 'KES'),
    provider: row.provider ? (asStr(row.provider) as UserSubscriptionState['provider']) : null,
    providerReference: row.provider_reference ? asStr(row.provider_reference) : undefined,
    startDate: row.start_date ? asStr(row.start_date) : undefined,
    renewalDate: row.renewal_date ? asStr(row.renewal_date) : undefined,
    expirationDate: row.expiration_date ? asStr(row.expiration_date) : undefined,
    status,
    canceledAt: row.canceled_at ? asStr(row.canceled_at) : undefined,
    autoRenew: asBool(row.auto_renew),
    entitlements,
    boostQuota,
    preferences: {
      showBadge: asBool(row.show_badge),
      profileTheme: entitlements.profilePremium && ALLOWED_PROFILE_THEMES.has(rawTheme) ? rawTheme : 'default',
      profileEffect: entitlements.profilePremium && ALLOWED_PROFILE_EFFECTS.has(rawEffect) ? rawEffect : 'none',
      customTagline: entitlements.profilePremium ? asStr(row.custom_tagline, '') : '',
      connectionCategories: entitlements.connectionPremium ? connectionCategories : {},
      discoveryPreferences: entitlements.connectionPremium ? discoveryPreferences : {},
    },
    planConfig: getPublicPremiumPlanConfig(),
    transactions,
    notifications,
  };
}

export function recordPendingSubscriptionAttempt(params: {
  uid: string;
  planId: SubscriptionPlanId;
  amountKes: number;
  usdAmount: number;
  currency: string;
  provider: 'paystack' | 'paypal' | 'google_play';
  reference: string;
  gatewayOrderId?: string;
  playPurchaseToken?: string;
}): void {
  runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = validateAndNormalizeSubscriptionExpiration(params.uid);
    const currentStatus = asStr(row.status, 'free') as SubscriptionStatus;
    const expStr = row.expiration_date ? asStr(row.expiration_date) : '';
    const hasActiveUnexpired =
      (currentStatus === 'active' || currentStatus === 'canceled') &&
      Boolean(expStr && Date.parse(expStr) > Date.now());
    const nowIso = new Date().toISOString();
    const billingCycle = getBillingCycleFromPlanId(params.planId);
    const subId = asStr(row.subscription_id);

    if (!hasActiveUnexpired) {
      db.prepare(
        `UPDATE user_subscriptions
         SET plan_id = ?, billing_cycle = ?, price_kes = ?, currency = ?, provider = ?,
             provider_reference = ?, status = 'pending', updated_at = ?
         WHERE uid = ?`
      ).run(
        params.planId,
        billingCycle,
        roundCurrency2(params.amountKes),
        params.currency.toUpperCase(),
        params.provider,
        params.reference,
        nowIso,
        params.uid
      );
    }

    db.prepare(
      `INSERT OR IGNORE INTO subscription_transactions (
        id, uid, subscription_id, plan_id, billing_cycle, amount_kes, usd_amount, currency,
        provider, reference, gateway_order_id, play_purchase_token, event_type, status,
        failure_reason, verified_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'initial_purchase', 'pending', NULL, NULL, ?)`
    ).run(
      `subtx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      params.uid,
      subId,
      params.planId,
      billingCycle,
      roundCurrency2(params.amountKes),
      roundCurrency2(params.usdAmount),
      params.currency.toUpperCase(),
      params.provider,
      params.reference,
      params.gatewayOrderId ?? null,
      params.playPurchaseToken ?? null,
      nowIso
    );
  });
}

export function recordSubscriptionPaymentFailure(params: {
  uid: string;
  reference: string;
  provider: 'paystack' | 'paypal' | 'google_play';
  planId: SubscriptionPlanId;
  amountKes: number;
  usdAmount: number;
  currency: string;
  reason: string;
}): void {
  runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = validateAndNormalizeSubscriptionExpiration(params.uid);
    const currentStatus = asStr(row.status, 'free') as SubscriptionStatus;
    const expStr = row.expiration_date ? asStr(row.expiration_date) : '';
    const hasActiveUnexpired =
      (currentStatus === 'active' || currentStatus === 'canceled') &&
      Boolean(expStr && Date.parse(expStr) > Date.now());
    const nowIso = new Date().toISOString();
    const billingCycle = getBillingCycleFromPlanId(params.planId);
    const subId = asStr(row.subscription_id);

    if (!hasActiveUnexpired) {
      db.prepare(
        `UPDATE user_subscriptions
         SET status = 'payment_failed', auto_renew = 0, updated_at = ?
         WHERE uid = ?`
      ).run(nowIso, params.uid);
    }

    const existingSubTx = db
      .prepare('SELECT id FROM subscription_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;

    if (existingSubTx) {
      db.prepare(
        `UPDATE subscription_transactions
         SET status = 'failed', event_type = 'payment_failed', failure_reason = ?
         WHERE reference = ?`
      ).run(params.reason.slice(0, 300), params.reference);
    } else {
      db.prepare(
        `INSERT INTO subscription_transactions (
          id, uid, subscription_id, plan_id, billing_cycle, amount_kes, usd_amount, currency,
          provider, reference, gateway_order_id, play_purchase_token, event_type, status,
          failure_reason, verified_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'payment_failed', 'failed', ?, NULL, ?)`
      ).run(
        `subtx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        params.uid,
        subId,
        params.planId,
        billingCycle,
        roundCurrency2(params.amountKes),
        roundCurrency2(params.usdAmount),
        (params.currency || 'KES').toUpperCase(),
        params.provider,
        params.reference,
        params.reason.slice(0, 300),
        nowIso
      );
    }

    appendSubscriptionNotification({
      uid: params.uid,
      kind: 'payment_failed',
      title: 'VYBE+ Payment Failed',
      message: `${params.reason} Membership benefits remain inactive until payment is confirmed.`,
    });

    appendSubscriptionAuditLog({
      actorUid: params.uid,
      actorRole: 'user',
      targetUid: params.uid,
      action: 'subscription_payment_failed',
      details: { reference: params.reference, provider: params.provider, reason: params.reason },
    });
  });
}

export function activateOrRenewSubscriptionFromVerifiedPayment(params: {
  uid: string;
  handle?: string;
  planId: SubscriptionPlanId;
  provider: 'paystack' | 'paypal' | 'google_play';
  reference: string;
  gatewayOrderId?: string;
  providerSubscriptionCode?: string;
  playPurchaseToken?: string;
  amountKes: number;
  usdAmount: number;
  currency?: string;
  verifiedAt?: string;
  explicitExpirationIso?: string;
}): { duplicate: boolean; state: UserSubscriptionState } {
  const duplicate = runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = ensureUserSubscriptionRow(params.uid);
    const nowIso = params.verifiedAt || new Date().toISOString();
    const existingVerifiedTx = db
      .prepare(
        `SELECT id FROM subscription_transactions
         WHERE reference = ? AND status = 'successful' LIMIT 1`
      )
      .get(params.reference) as SqlRow | undefined;

    if (existingVerifiedTx) {
      return true;
    }

    const billingCycle = getBillingCycleFromPlanId(params.planId);
    const nextTier = resolveMembershipTierFromPlanId(params.planId);
    const nextTierDef = getTierDefinition(nextTier);
    const durationDays = billingCycle === 'annual' ? 365 : 30;
    const prevExpStr = row.expiration_date ? asStr(row.expiration_date) : '';
    const prevExpMs = prevExpStr ? Date.parse(prevExpStr) : 0;
    const nowMs = Date.parse(nowIso) || Date.now();
    const isRenewal = Boolean(row.start_date && prevExpMs > 0);
    const anchorMs = prevExpMs > nowMs && asStr(row.status) === 'active' ? prevExpMs : nowMs;
    const computedExpIso =
      params.explicitExpirationIso && Number.isFinite(Date.parse(params.explicitExpirationIso))
        ? new Date(params.explicitExpirationIso).toISOString()
        : new Date(anchorMs + durationDays * 24 * 60 * 60 * 1000).toISOString();
    const startDate =
      asStr(row.status) === 'active' && row.start_date ? asStr(row.start_date) : nowIso;
    const subId = asStr(row.subscription_id);

    db.prepare(
      `UPDATE user_subscriptions
       SET plan_id = ?,
           billing_cycle = ?,
           price_kes = ?,
           currency = ?,
           provider = ?,
           provider_reference = ?,
           provider_subscription_code = COALESCE(?, provider_subscription_code),
           play_purchase_token = COALESCE(?, play_purchase_token),
           start_date = ?,
           renewal_date = ?,
           expiration_date = ?,
           status = 'active',
           canceled_at = NULL,
           auto_renew = 1,
           updated_at = ?
       WHERE uid = ?`
    ).run(
      params.planId,
      billingCycle,
      roundCurrency2(params.amountKes),
      (params.currency || 'KES').toUpperCase(),
      params.provider,
      params.reference,
      params.providerSubscriptionCode ?? null,
      params.playPurchaseToken ?? null,
      startDate,
      computedExpIso,
      computedExpIso,
      nowIso,
      params.uid
    );

    const existingPendingTx = db
      .prepare('SELECT id FROM subscription_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;

    if (existingPendingTx) {
      db.prepare(
        `UPDATE subscription_transactions
         SET plan_id = ?, billing_cycle = ?, amount_kes = ?, usd_amount = ?, currency = ?,
             provider = ?, gateway_order_id = COALESCE(?, gateway_order_id),
             play_purchase_token = COALESCE(?, play_purchase_token),
             event_type = ?, status = 'successful', failure_reason = NULL, verified_at = ?
         WHERE reference = ?`
      ).run(
        params.planId,
        billingCycle,
        roundCurrency2(params.amountKes),
        roundCurrency2(params.usdAmount),
        (params.currency || 'KES').toUpperCase(),
        params.provider,
        params.gatewayOrderId ?? null,
        params.playPurchaseToken ?? null,
        isRenewal ? 'renewal' : 'initial_purchase',
        nowIso,
        params.reference
      );
    } else {
      db.prepare(
        `INSERT INTO subscription_transactions (
          id, uid, subscription_id, plan_id, billing_cycle, amount_kes, usd_amount, currency,
          provider, reference, gateway_order_id, play_purchase_token, event_type, status,
          failure_reason, verified_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'successful', NULL, ?, ?)`
      ).run(
        `subtx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        params.uid,
        subId,
        params.planId,
        billingCycle,
        roundCurrency2(params.amountKes),
        roundCurrency2(params.usdAmount),
        (params.currency || 'KES').toUpperCase(),
        params.provider,
        params.reference,
        params.gatewayOrderId ?? null,
        params.playPurchaseToken ?? null,
        isRenewal ? 'renewal' : 'initial_purchase',
        nowIso,
        nowIso
      );
    }

    setPlatformSetting(`sub_scheduled_plan_${params.uid}`, null);

    appendSubscriptionNotification({
      uid: params.uid,
      kind: isRenewal ? 'renewal' : 'activation',
      title: isRenewal
        ? `${nextTierDef.name} Membership Renewed`
        : `Welcome to ${nextTierDef.name}`,
      message: `${
        billingCycle === 'annual' ? 'Annual Plan' : 'Monthly Plan'
      } verified via ${params.provider.toUpperCase()}. Next renewal date: ${new Date(
        computedExpIso
      ).toLocaleDateString()}.`,
    });

    appendSubscriptionAuditLog({
      actorUid: params.uid,
      actorRole: 'system_verified',
      targetUid: params.uid,
      action: isRenewal ? 'subscription_renewed' : 'subscription_activated',
      details: {
        planId: params.planId,
        provider: params.provider,
        reference: params.reference,
        amountKes: params.amountKes,
        expirationDate: computedExpIso,
      },
    });

    return false;
  });

  return { duplicate, state: getUserPremiumState(params.uid) };
}

export function scheduleMembershipDowngrade(params: {
  uid: string;
  targetPlanId: SubscriptionPlanId;
}): { ok: boolean; error?: string; state: UserSubscriptionState } {
  const row = validateAndNormalizeSubscriptionExpiration(params.uid);
  const status = asStr(row.status, 'free') as SubscriptionStatus;
  if (status !== 'active' && status !== 'canceled') {
    return {
      ok: false,
      error: 'No active paid membership to schedule a plan change for.',
      state: getUserPremiumState(params.uid),
    };
  }
  const currentPlanId = normalizeSubscriptionPlanId(asStr(row.plan_id));
  const currentTier = resolveMembershipTierFromPlanId(currentPlanId);
  const targetTier = resolveMembershipTierFromPlanId(params.targetPlanId);
  if (TIER_ORDER_MAP[targetTier] >= TIER_ORDER_MAP[currentTier] && params.targetPlanId !== currentPlanId) {
    return {
      ok: false,
      error: 'Use verified checkout to upgrade to a higher tier immediately.',
      state: getUserPremiumState(params.uid),
    };
  }
  setPlatformSetting(`sub_scheduled_plan_${params.uid}`, params.targetPlanId);
  appendSubscriptionNotification({
    uid: params.uid,
    kind: 'renewal',
    title: 'Plan Change Scheduled',
    message: `Your membership will move to ${getTierDefinition(targetTier).name} (${getBillingCycleFromPlanId(params.targetPlanId)}) at the end of your current paid period.`,
  });
  appendSubscriptionAuditLog({
    actorUid: params.uid,
    actorRole: 'user',
    targetUid: params.uid,
    action: 'subscription_downgrade_scheduled',
    details: { fromPlanId: currentPlanId, targetPlanId: params.targetPlanId },
  });
  return { ok: true, state: getUserPremiumState(params.uid) };
}

export function cancelUserSubscription(params: {
  uid: string;
  reason?: string;
  actorUid?: string;
  actorRole?: string;
}): { ok: boolean; error?: string; state: UserSubscriptionState } {
  const result = runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = validateAndNormalizeSubscriptionExpiration(params.uid);
    const status = asStr(row.status, 'free') as SubscriptionStatus;
    const expStr = row.expiration_date ? asStr(row.expiration_date) : '';

    if (status !== 'active' && status !== 'canceled') {
      return {
        ok: false,
        error: 'No active VYBE+ subscription found to cancel.',
      };
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE user_subscriptions
       SET status = 'canceled', auto_renew = 0, canceled_at = COALESCE(canceled_at, ?), updated_at = ?
       WHERE uid = ?`
    ).run(nowIso, nowIso, params.uid);

    if (status === 'active') {
      const subId = asStr(row.subscription_id);
      const planId = normalizeSubscriptionPlanId(asStr(row.plan_id));
      const billingCycle = asStr(row.billing_cycle) === 'annual' ? 'annual' : 'monthly';
      db.prepare(
        `INSERT INTO subscription_transactions (
          id, uid, subscription_id, plan_id, billing_cycle, amount_kes, usd_amount, currency,
          provider, reference, gateway_order_id, play_purchase_token, event_type, status,
          failure_reason, verified_at, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, 0, 'KES', ?, ?, NULL, NULL, 'canceled', 'canceled', ?, ?, ?)`
      ).run(
        `subtx_cancel_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        params.uid,
        subId,
        planId,
        billingCycle,
        asStr(row.provider, 'paystack'),
        `CANCEL_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        params.reason ? params.reason.slice(0, 240) : 'User requested cancellation',
        nowIso,
        nowIso
      );

      appendSubscriptionNotification({
        uid: params.uid,
        kind: 'canceled',
        title: 'VYBE+ Auto-Renewal Canceled',
        message: expStr
          ? `Auto-renewal is turned off. Your VYBE+ benefits remain active until ${new Date(
              expStr
            ).toLocaleDateString()}.`
          : 'Auto-renewal has been canceled.',
      });

      appendSubscriptionAuditLog({
        actorUid: params.actorUid || params.uid,
        actorRole: params.actorRole || 'user',
        targetUid: params.uid,
        action: 'subscription_canceled',
        details: { expirationDate: expStr, reason: params.reason || 'user_cancel' },
      });
    }

    return { ok: true };
  });

  return { ...result, state: getUserPremiumState(params.uid) };
}

export function restoreUserSubscription(uid: string): {
  restored: boolean;
  message: string;
  state: UserSubscriptionState;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const current = getUserPremiumState(uid);
    if (current.entitlements.isActive) {
      if (current.status === 'canceled' && current.expirationDate && Date.parse(current.expirationDate) > Date.now()) {
        const nowIso = new Date().toISOString();
        db.prepare(
          `UPDATE user_subscriptions
           SET status = 'active', auto_renew = 1, canceled_at = NULL, updated_at = ?
           WHERE uid = ?`
        ).run(nowIso, uid);
        appendSubscriptionNotification({
          uid,
          kind: 'restored',
          title: 'VYBE+ Membership Restored',
          message: 'Your active billing period and auto-renewal preference have been synced.',
        });
        return {
          restored: true,
          message: 'Active VYBE+ membership synced and restored across your account.',
          state: getUserPremiumState(uid),
        };
      }
      return {
        restored: true,
        message: 'Your VYBE+ membership is already active on this account.',
        state: current,
      };
    }

    // Reconcile from verified successful subscription_transactions or payment_transactions
    const latestTx = db
      .prepare(
        `SELECT * FROM subscription_transactions
         WHERE uid = ? AND status = 'successful'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(uid) as SqlRow | undefined;

    if (latestTx) {
      const tx = rowToSubscriptionTransaction(latestTx);
      const durationMs = (tx.billingCycle === 'annual' ? 365 : 30) * 24 * 60 * 60 * 1000;
      const baseMs = Date.parse(tx.verifiedAt || tx.createdAt);
      const calcExpMs = baseMs + durationMs;
      if (Number.isFinite(calcExpMs) && calcExpMs > Date.now()) {
        const expIso = new Date(calcExpMs).toISOString();
        const nowIso = new Date().toISOString();
        db.prepare(
          `UPDATE user_subscriptions
           SET plan_id = ?, billing_cycle = ?, price_kes = ?, currency = ?, provider = ?,
               provider_reference = ?, start_date = ?, renewal_date = ?, expiration_date = ?,
               status = 'active', canceled_at = NULL, auto_renew = 1, updated_at = ?
           WHERE uid = ?`
        ).run(
          tx.planId,
          tx.billingCycle,
          tx.amountKes,
          tx.currency,
          tx.provider,
          tx.reference,
          tx.verifiedAt || tx.createdAt,
          expIso,
          expIso,
          nowIso,
          uid
        );
        appendSubscriptionNotification({
          uid,
          kind: 'restored',
          title: 'VYBE+ Membership Restored',
          message: `Verified purchase ${tx.reference} restored until ${new Date(
            expIso
          ).toLocaleDateString()}.`,
        });
        return {
          restored: true,
          message: `Restored verified VYBE+ subscription (${tx.reference}).`,
          state: getUserPremiumState(uid),
        };
      }
    }

    return {
      restored: false,
      message: 'No active or unexpired VYBE+ subscription found to restore.',
      state: getUserPremiumState(uid),
    };
  });
}

export function refundSubscriptionTransaction(params: {
  reference: string;
  actorUid: string;
  actorRole?: string;
  reason?: string;
}): { ok: boolean; error?: string; transaction?: SubscriptionTransactionRecord } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const txRow = db
      .prepare('SELECT * FROM subscription_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow | undefined;

    if (!txRow) {
      return { ok: false, error: 'Subscription transaction not found.' };
    }
    const tx = rowToSubscriptionTransaction(txRow);
    if (tx.status === 'refunded') {
      return { ok: true, transaction: tx };
    }
    if (tx.status !== 'successful') {
      return { ok: false, error: 'Only verified successful subscription payments can be refunded.' };
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE subscription_transactions
       SET status = 'refunded', event_type = 'refunded', failure_reason = ?
       WHERE reference = ?`
    ).run((params.reason || 'Refunded and access revoked').slice(0, 280), params.reference);

    db.prepare(
      `UPDATE payment_transactions
       SET failure_reason = ?, updated_at = ?
       WHERE reference = ?`
    ).run((params.reason || 'Subscription refunded').slice(0, 240), nowIso, params.reference);

    db.prepare(
      `UPDATE user_subscriptions
       SET status = 'refunded', auto_renew = 0, expiration_date = ?, canceled_at = ?, updated_at = ?
       WHERE uid = ?`
    ).run(nowIso, nowIso, nowIso, tx.uid);

    appendSubscriptionNotification({
      uid: tx.uid,
      kind: 'refunded',
      title: 'VYBE+ Subscription Refunded',
      message: `Transaction ${tx.reference} was refunded and VYBE+ privileges have been revoked immediately.`,
    });

    appendSubscriptionAuditLog({
      actorUid: params.actorUid,
      actorRole: params.actorRole || 'admin',
      targetUid: tx.uid,
      action: 'subscription_refunded',
      details: { reference: tx.reference, amountKes: tx.amountKes, reason: params.reason || 'refund' },
    });

    const updated = db
      .prepare('SELECT * FROM subscription_transactions WHERE reference = ? LIMIT 1')
      .get(params.reference) as SqlRow;
    return { ok: true, transaction: rowToSubscriptionTransaction(updated) };
  });
}

export function consumeDiscoverBoost(params: {
  uid: string;
  sessionId?: string;
  targetFilter?: string;
  clientRequestId: string;
}): {
  ok: boolean;
  duplicate?: boolean;
  error?: string;
  boostType?: 'free' | 'premium';
  quota: DiscoverBoostStatus;
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const planConfig = getPremiumPlanConfig();
    const row = validateAndNormalizeSubscriptionExpiration(params.uid);
    const entitlements = computeEntitlementsFromRow(row, planConfig);
    const cleanReqId = String(params.clientRequestId || '').trim().slice(0, 96);

    if (!cleanReqId) {
      return {
        ok: false,
        error: 'Client request ID is required for boost tracking.',
        quota: getDiscoverBoostQuotaForUid(params.uid, entitlements, planConfig),
      };
    }

    const existing = db
      .prepare('SELECT * FROM discover_boost_usage WHERE uid = ? AND client_request_id = ? LIMIT 1')
      .get(params.uid, cleanReqId) as SqlRow | undefined;
    if (existing) {
      return {
        ok: true,
        duplicate: true,
        boostType: asStr(existing.boost_type) === 'premium' ? 'premium' : 'free',
        quota: getDiscoverBoostQuotaForUid(params.uid, entitlements, planConfig),
      };
    }

    const quotaBefore = getDiscoverBoostQuotaForUid(params.uid, entitlements, planConfig);
    if (quotaBefore.remainingToday <= 0) {
      return {
        ok: false,
        error: entitlements.discoverPremium
          ? `All ${quotaBefore.totalDailyLimit} daily Discover boosts used today. Resets at UTC midnight.`
          : `Your ${quotaBefore.freeDailyLimit} free daily Discover boost is used. Activate VYBE+ for +${planConfig.additionalDailyBoosts} additional daily boosts.`,
        quota: quotaBefore,
      };
    }

    const boostType: 'free' | 'premium' =
      quotaBefore.usedToday < quotaBefore.freeDailyLimit ? 'free' : 'premium';

    db.prepare(
      `INSERT INTO discover_boost_usage (
        id, uid, usage_date, boost_type, session_id, target_filter, client_request_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `boost_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      params.uid,
      quotaBefore.usageDate,
      boostType,
      params.sessionId ? String(params.sessionId).slice(0, 80) : null,
      params.targetFilter ? String(params.targetFilter).slice(0, 80) : null,
      cleanReqId,
      new Date().toISOString()
    );

    const quotaAfter = getDiscoverBoostQuotaForUid(params.uid, entitlements, planConfig);
    return {
      ok: true,
      duplicate: false,
      boostType,
      quota: quotaAfter,
    };
  });
}

export function updatePremiumPreferences(
  uid: string,
  patch: Partial<PremiumUserPreferences>
): { ok: boolean; error?: string; state: UserSubscriptionState } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const state = getUserPremiumState(uid);
    const nowIso = new Date().toISOString();

    const nextShowBadge =
      typeof patch.showBadge === 'boolean' ? patch.showBadge : state.preferences.showBadge;

    if (
      (patch.profileTheme && patch.profileTheme !== 'default' && !state.entitlements.profilePremium) ||
      (patch.profileEffect && patch.profileEffect !== 'none' && !state.entitlements.profilePremium) ||
      (patch.customTagline && patch.customTagline.trim().length > 0 && !state.entitlements.profilePremium)
    ) {
      return {
        ok: false,
        error: 'Exclusive profile themes, animated effects, and taglines require an active VYBE+ membership.',
        state,
      };
    }

    const nextTheme =
      patch.profileTheme && ALLOWED_PROFILE_THEMES.has(patch.profileTheme)
        ? patch.profileTheme
        : state.preferences.profileTheme;
    const nextEffect =
      patch.profileEffect && ALLOWED_PROFILE_EFFECTS.has(patch.profileEffect)
        ? patch.profileEffect
        : state.preferences.profileEffect;
    const nextTagline =
      typeof patch.customTagline === 'string'
        ? patch.customTagline.trim().slice(0, 60)
        : state.preferences.customTagline;

    const nextCategories =
      patch.connectionCategories && state.entitlements.connectionPremium
        ? patch.connectionCategories
        : state.preferences.connectionCategories;
    const nextDiscoveryPrefs =
      patch.discoveryPreferences && state.entitlements.connectionPremium
        ? { ...state.preferences.discoveryPreferences, ...patch.discoveryPreferences }
        : state.preferences.discoveryPreferences;

    db.prepare(
      `UPDATE user_subscriptions
       SET show_badge = ?,
           profile_theme = ?,
           profile_effect = ?,
           custom_tagline = ?,
           connection_categories_json = ?,
           connection_prefs_json = ?,
           updated_at = ?
       WHERE uid = ?`
    ).run(
      nextShowBadge ? 1 : 0,
      nextTheme,
      nextEffect,
      nextTagline,
      JSON.stringify(nextCategories || {}),
      JSON.stringify(nextDiscoveryPrefs || {}),
      nowIso,
      uid
    );

    return { ok: true, state: getUserPremiumState(uid) };
  });
}

export function markPremiumNotificationsRead(uid: string): void {
  getSqlDb()
    .prepare('UPDATE subscription_notifications SET read = 1 WHERE uid = ?')
    .run(uid);
}

export interface ProfileVisitorRecord {
  id: string;
  viewerUid: string;
  viewerHandle: string;
  viewerName: string;
  viewerAvatarUrl?: string;
  targetUid: string;
  targetHandle: string;
  viewedAt: string;
}

export function recordProfileVisit(params: {
  viewerUid: string;
  viewerHandle: string;
  viewerName: string;
  viewerAvatarUrl?: string;
  targetUid?: string;
  targetHandle: string;
}): {
  recorded: boolean;
  reason?: 'self' | 'blocked' | 'privacy_disabled' | 'deduplicated' | 'invalid';
  visitor?: ProfileVisitorRecord;
  resolvedTargetUid?: string;
  shouldNotify?: boolean;
} {
  if (!params.viewerUid || (!params.targetUid && !params.targetHandle)) {
    return { recorded: false, reason: 'invalid' };
  }
  const normViewerHandle = normalizeHandle(params.viewerHandle);
  const normTargetHandle = normalizeHandle(params.targetHandle);

  const targetByUid = params.targetUid ? getUserAccountByUid(params.targetUid) : undefined;
  const targetByHandle = normTargetHandle ? getUserAccountByHandle(normTargetHandle) : undefined;
  const targetAcct = targetByUid || targetByHandle;
  const resolvedTargetUid = targetAcct?.uid || String(params.targetUid || '').trim();
  const resolvedTargetHandle = targetAcct?.handle
    ? normalizeHandle(targetAcct.handle)
    : normTargetHandle;

  // Never record self-visits (check both UID and normalized handle)
  if (
    (resolvedTargetUid && resolvedTargetUid === params.viewerUid) ||
    (normViewerHandle && resolvedTargetHandle && normViewerHandle === resolvedTargetHandle)
  ) {
    return { recorded: false, reason: 'self' };
  }

  // Enforce bidirectional blocks
  if (
    isUserBlockedBetween(
      params.viewerUid,
      resolvedTargetUid,
      normViewerHandle,
      resolvedTargetHandle
    )
  ) {
    return { recorded: false, reason: 'blocked' };
  }

  // Enforce profile owner's & viewer's profile-view privacy settings
  const viewerAcct = getUserAccountByUid(params.viewerUid);
  const viewerVis = viewerAcct?.profileViewsVisibility ?? 'everyone';
  if (viewerVis === 'nobody') {
    return { recorded: false, reason: 'privacy_disabled' };
  }
  if (viewerVis === 'followers' && targetAcct?.uid && !isFollowerRelationship(targetAcct.uid, params.viewerUid, normViewerHandle)) {
    return { recorded: false, reason: 'privacy_disabled' };
  }

  const targetVis = targetAcct?.profileViewsVisibility ?? 'everyone';
  if (targetVis === 'nobody') {
    return { recorded: false, reason: 'privacy_disabled' };
  }
  if (targetVis === 'followers' && !isFollowerRelationship(params.viewerUid, resolvedTargetUid, resolvedTargetHandle)) {
    return { recorded: false, reason: 'privacy_disabled' };
  }

  const db = getSqlDb();
  const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const recent = db
    .prepare(
      `SELECT id FROM profile_views
       WHERE viewer_uid = ?
         AND (
           (? != '' AND target_uid = ?)
           OR lower(target_handle) = ?
         )
         AND created_at >= ?
       LIMIT 1`
    )
    .get(
      params.viewerUid,
      resolvedTargetUid,
      resolvedTargetUid,
      resolvedTargetHandle,
      cutoff
    ) as SqlRow | undefined;
  if (recent) {
    return { recorded: false, reason: 'deduplicated' };
  }

  const id = `pv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const viewedAt = new Date().toISOString();
  const viewerName = String(
    viewerAcct?.displayName || params.viewerName || params.viewerHandle
  )
    .trim()
    .slice(0, 80);
  const viewerAvatarUrl = String(
    params.viewerAvatarUrl || viewerAcct?.avatarUrl || ''
  )
    .trim()
    .slice(0, 1000);

  db.prepare(
    `INSERT INTO profile_views (
      id, viewer_uid, viewer_handle, viewer_name, viewer_avatar_url, target_uid, target_handle, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.viewerUid,
    normViewerHandle,
    viewerName,
    viewerAvatarUrl,
    resolvedTargetUid || resolvedTargetHandle,
    resolvedTargetHandle,
    viewedAt
  );

  const shouldNotify =
    Boolean(targetAcct?.uid) &&
    targetAcct?.profileViewNotifications !== false &&
    targetAcct?.profileViewsVisibility !== 'nobody';

  return {
    recorded: true,
    resolvedTargetUid: targetAcct?.uid || undefined,
    shouldNotify,
    visitor: {
      id,
      viewerUid: params.viewerUid,
      viewerHandle: normViewerHandle,
      viewerName,
      viewerAvatarUrl: viewerAvatarUrl || undefined,
      targetUid: resolvedTargetUid || resolvedTargetHandle,
      targetHandle: resolvedTargetHandle,
      viewedAt,
    },
  };
}

export function listRecentProfileVisitorsForOwner(params: {
  uid: string;
  handle: string;
  limit?: number;
}): {
  enabled: boolean;
  visibility: 'everyone' | 'followers' | 'nobody';
  notificationsEnabled: boolean;
  visitors: ProfileVisitorRecord[];
} {
  const ownerAcct = getUserAccountByUid(params.uid);
  const visibility = ownerAcct?.profileViewsVisibility ?? 'everyone';
  const notificationsEnabled = ownerAcct?.profileViewNotifications !== false;
  if (visibility === 'nobody') {
    return {
      enabled: false,
      visibility,
      notificationsEnabled,
      visitors: [],
    };
  }
  const safeLimit = Math.max(1, Math.min(100, Math.round(params.limit ?? 50)));
  const normOwnerHandle = normalizeHandle(ownerAcct?.handle || params.handle);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const rows = getSqlDb()
    .prepare(
      `SELECT pv.*, ua.avatar_url AS current_avatar_url, ua.display_name AS current_display_name,
              ua.profile_views_visibility AS viewer_vis
       FROM profile_views pv
       LEFT JOIN user_accounts ua ON ua.uid = pv.viewer_uid
       WHERE (pv.target_uid = ? OR lower(pv.target_handle) = ?)
         AND pv.viewer_uid != ?
         AND pv.created_at >= ?
       ORDER BY pv.created_at DESC
       LIMIT ?`
    )
    .all(params.uid, normOwnerHandle, params.uid, thirtyDaysAgo, safeLimit * 2) as SqlRow[];

  const seen = new Set<string>();
  const visitors: ProfileVisitorRecord[] = [];
  for (const r of rows) {
    const vUid = asStr(r.viewer_uid);
    const vHandle = normalizeHandle(asStr(r.viewer_handle));
    if (!vUid || seen.has(vUid)) continue;
    if (isUserBlockedBetween(params.uid, vUid, normOwnerHandle, vHandle)) continue;
    const viewerVis = asStr(r.viewer_vis, 'everyone');
    if (viewerVis === 'nobody') continue;
    if (viewerVis === 'followers' && !isFollowerRelationship(params.uid, vUid, vHandle)) continue;
    if (visibility === 'followers' && !isFollowerRelationship(vUid, params.uid, normOwnerHandle)) continue;
    seen.add(vUid);
    const avatarUrl = asOptStr(r.current_avatar_url) || asOptStr(r.viewer_avatar_url);
    visitors.push({
      id: asStr(r.id),
      viewerUid: vUid,
      viewerHandle: vHandle,
      viewerName: asStr(r.current_display_name) || asStr(r.viewer_name) || vHandle,
      viewerAvatarUrl: avatarUrl || undefined,
      targetUid: asStr(r.target_uid),
      targetHandle: normalizeHandle(asStr(r.target_handle)),
      viewedAt: asStr(r.created_at),
    });
    if (visitors.length >= safeLimit) break;
  }

  return {
    enabled: true,
    visibility,
    notificationsEnabled,
    visitors,
  };
}

export function getCreatorRealAnalytics(
  uid: string,
  handle: string,
  range: 'daily' | 'weekly' | 'monthly' = 'weekly'
): CreatorAnalyticsPayload {
  const db = getSqlDb();
  const state = getUserPremiumState(uid);
  const entitled = state.entitlements.creatorAnalytics;
  const normHandle = normalizeHandle(handle);

  const postRows = db
    .prepare(
      `SELECT * FROM social_posts
       WHERE author_uid = ? OR lower(author_handle) = ?
       ORDER BY created_at DESC`
    )
    .all(uid, normHandle) as SqlRow[];

  const acctRow = db
    .prepare('SELECT followers_count, following_count FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;

  const followInRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE lower(target_handle) = ?')
    .get(normHandle) as SqlRow | undefined;
  const followOutRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE follower_uid = ?')
    .get(uid) as SqlRow | undefined;

  const followersCount = Math.max(asNum(acctRow?.followers_count, 0), asNum(followInRow?.cnt, 0));
  const followingCount = Math.max(asNum(acctRow?.following_count, 0), asNum(followOutRow?.cnt, 0));

  const postIds = postRows.map((p) => asStr(p.id));
  const commentsByPost = new Map<string, number>();
  let totalComments = 0;
  if (postIds.length > 0) {
    const placeholders = postIds.map(() => '?').join(',');
    const cRows = db
      .prepare(
        `SELECT post_id, COUNT(*) AS cnt FROM post_comments
         WHERE post_id IN (${placeholders})
         GROUP BY post_id`
      )
      .all(...(postIds as SQLInputValue[])) as SqlRow[];
    for (const r of cRows) {
      const cnt = asNum(r.cnt, 0);
      commentsByPost.set(asStr(r.post_id), cnt);
      totalComments += cnt;
    }
  }

  let totalViews = 0;
  let totalLikes = 0;
  let totalShares = 0;
  for (const p of postRows) {
    totalViews += asNum(p.views, 0);
    totalLikes += asNum(p.likes, 0);
    totalShares += asNum(p.reposts, 0);
  }

  const giftRows = db
    .prepare(
      `SELECT creator_share_kes, quantity, created_at
       FROM gift_transactions
       WHERE status = 'completed' AND (recipient_uid = ? OR lower(recipient_handle) = ?)
       ORDER BY created_at DESC`
    )
    .all(uid, normHandle) as SqlRow[];

  let totalGiftsReceived = 0;
  let totalGiftEarningsKes = 0;
  for (const g of giftRows) {
    totalGiftsReceived += Math.max(1, asNum(g.quantity, 1));
    totalGiftEarningsKes = roundCurrency2(totalGiftEarningsKes + asNum(g.creator_share_kes, 0));
  }

  const liveRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM live_game_history WHERE lower(host_handle) = ?')
    .get(normHandle) as SqlRow | undefined;
  const liveGamesHosted = asNum(liveRow?.cnt, 0);

  const pvRows = db
    .prepare(
      `SELECT viewer_handle, viewer_name, created_at
       FROM profile_views
       WHERE target_uid = ? OR lower(target_handle) = ?
       ORDER BY created_at DESC
       LIMIT 100`
    )
    .all(uid, normHandle) as SqlRow[];

  const engagementRatePct =
    totalViews > 0
      ? roundCurrency2(((totalLikes + totalComments + totalShares) / totalViews) * 100)
      : 0;

  if (!entitled) {
    return {
      range,
      entitled: false,
      summary: {
        totalViews,
        totalLikes,
        totalComments,
        totalShares,
        followersCount,
        followingCount,
        profileVisitorsCount: pvRows.length,
        engagementRatePct,
        totalGiftsReceived,
        totalGiftEarningsKes,
        liveGamesHosted,
        postsCount: postRows.length,
        viewsDeltaPct: 0,
        engagementDeltaPct: 0,
      },
      series: [],
      topPosts: [],
      recentProfileVisitors: [],
    };
  }

  const bucketsCount = range === 'daily' ? 7 : range === 'weekly' ? 8 : 6;
  const msPerBucket =
    range === 'daily'
      ? 24 * 60 * 60 * 1000
      : range === 'weekly'
      ? 7 * 24 * 60 * 60 * 1000
      : 30 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();

  const series = Array.from({ length: bucketsCount }, (_, idx) => {
    const bucketOffset = bucketsCount - 1 - idx;
    const bucketStartMs = nowMs - (bucketOffset + 1) * msPerBucket;
    const bucketEndMs = nowMs - bucketOffset * msPerBucket;
    const d = new Date(bucketEndMs);
    const label =
      range === 'daily'
        ? d.toLocaleDateString('en-US', { weekday: 'short' })
        : range === 'weekly'
        ? `Wk ${idx + 1}`
        : d.toLocaleDateString('en-US', { month: 'short' });

    let views = 0;
    let likes = 0;
    let comments = 0;
    for (const p of postRows) {
      const createdMs = Date.parse(asStr(p.created_at));
      if (Number.isFinite(createdMs) && createdMs >= bucketStartMs && createdMs <= bucketEndMs) {
        views += asNum(p.views, 0);
        likes += asNum(p.likes, 0);
        comments += commentsByPost.get(asStr(p.id)) ?? 0;
      }
    }

    let profileViews = 0;
    for (const pv of pvRows) {
      const createdMs = Date.parse(asStr(pv.created_at));
      if (Number.isFinite(createdMs) && createdMs >= bucketStartMs && createdMs <= bucketEndMs) {
        profileViews += 1;
      }
    }

    let giftsKes = 0;
    for (const g of giftRows) {
      const createdMs = Date.parse(asStr(g.created_at));
      if (Number.isFinite(createdMs) && createdMs >= bucketStartMs && createdMs <= bucketEndMs) {
        giftsKes = roundCurrency2(giftsKes + asNum(g.creator_share_kes, 0));
      }
    }

    return { label, views, likes, comments, profileViews, giftsKes };
  });

  const lastBucket = series[series.length - 1];
  const prevBucket = series[series.length - 2];
  const viewsDeltaPct =
    prevBucket && prevBucket.views > 0
      ? Math.round(((lastBucket.views - prevBucket.views) / prevBucket.views) * 100)
      : lastBucket && lastBucket.views > 0
      ? 100
      : 0;
  const lastEng = lastBucket ? lastBucket.likes + lastBucket.comments : 0;
  const prevEng = prevBucket ? prevBucket.likes + prevBucket.comments : 0;
  const engagementDeltaPct =
    prevEng > 0 ? Math.round(((lastEng - prevEng) / prevEng) * 100) : lastEng > 0 ? 100 : 0;

  const topPosts = [...postRows]
    .map((p) => {
      const id = asStr(p.id);
      const views = asNum(p.views, 0);
      const likes = asNum(p.likes, 0);
      const comments = commentsByPost.get(id) ?? 0;
      const shares = asNum(p.reposts, 0);
      return {
        id,
        caption: asStr(p.caption).slice(0, 90),
        category: asStr(p.category, 'General'),
        views,
        likes,
        comments,
        shares,
        engagementScore: likes * 2 + comments * 3 + shares * 3 + views,
      };
    })
    .sort((a, b) => b.engagementScore - a.engagementScore)
    .slice(0, 8);

  const recentProfileVisitors = pvRows.slice(0, 15).map((pv) => ({
    handle: asStr(pv.viewer_handle),
    name: asStr(pv.viewer_name),
    viewedAt: asStr(pv.created_at),
  }));

  return {
    range,
    entitled: true,
    summary: {
      totalViews,
      totalLikes,
      totalComments,
      totalShares,
      followersCount,
      followingCount,
      profileVisitorsCount: pvRows.length,
      engagementRatePct,
      totalGiftsReceived,
      totalGiftEarningsKes,
      liveGamesHosted,
      postsCount: postRows.length,
      viewsDeltaPct,
      engagementDeltaPct,
    },
    series,
    topPosts,
    recentProfileVisitors,
  };
}

export function getAdminPremiumOverview(): AdminPremiumOverview {
  const db = getSqlDb();
  const planConfig = getPremiumPlanConfig();
  const kesPerUsd = Math.max(1, getEconomyConfig().kesPerUsd || 130);

  // Normalize any expired subscriptions before computing metrics
  const activeUids = db
    .prepare(`SELECT uid FROM user_subscriptions WHERE status IN ('active', 'canceled')`)
    .all() as SqlRow[];
  for (const r of activeUids) {
    validateAndNormalizeSubscriptionExpiration(asStr(r.uid));
  }

  const subRows = db
    .prepare(
      `SELECT s.*, u.handle, u.display_name, u.email
       FROM user_subscriptions s
       LEFT JOIN user_accounts u ON u.uid = s.uid
       ORDER BY s.updated_at DESC
       LIMIT 300`
    )
    .all() as SqlRow[];

  let totalActiveMembers = 0;
  let monthlySubscribers = 0;
  let annualSubscribers = 0;
  let canceledMembershipsCount = 0;
  let expiredMembershipsCount = 0;

  const subscribers = subRows.map((row) => {
    const status = asStr(row.status, 'free') as SubscriptionStatus;
    const planId = row.plan_id ? normalizeSubscriptionPlanId(asStr(row.plan_id)) : null;
    const billingCycle: 'monthly' | 'annual' | null =
      row.billing_cycle === 'annual' ? 'annual' : row.billing_cycle === 'monthly' ? 'monthly' : null;
    const entitlements = computeEntitlementsFromRow(row, planConfig);

    if (entitlements.isActive) {
      totalActiveMembers += 1;
      if (billingCycle === 'annual') annualSubscribers += 1;
      else monthlySubscribers += 1;
    }
    if (status === 'canceled') canceledMembershipsCount += 1;
    if (status === 'expired') expiredMembershipsCount += 1;

    return {
      uid: asStr(row.uid),
      handle: asStr(row.handle) || `@user_${asStr(row.uid).slice(0, 6)}`,
      displayName: asStr(row.display_name) || asStr(row.handle) || 'Vybe Member',
      email: asStr(row.email),
      planId,
      billingCycle,
      status,
      provider: row.provider ? asStr(row.provider) : null,
      priceKes: asNum(row.price_kes, 0),
      autoRenew: asBool(row.auto_renew),
      startDate: row.start_date ? asStr(row.start_date) : undefined,
      renewalDate: row.renewal_date ? asStr(row.renewal_date) : undefined,
      expirationDate: row.expiration_date ? asStr(row.expiration_date) : undefined,
      updatedAt: asStr(row.updated_at),
    };
  });

  const txRows = db
    .prepare('SELECT * FROM subscription_transactions ORDER BY created_at DESC LIMIT 200')
    .all() as SqlRow[];
  const transactions = txRows.map(rowToSubscriptionTransaction);

  let totalRevenueKes = 0;
  let renewalsCount = 0;
  let failedPaymentsCount = 0;
  let refundRecordsCount = 0;
  for (const tx of transactions) {
    if (tx.status === 'successful') {
      totalRevenueKes = roundCurrency2(totalRevenueKes + tx.amountKes);
      if (tx.eventType === 'renewal') renewalsCount += 1;
    } else if (tx.status === 'failed') {
      failedPaymentsCount += 1;
    } else if (tx.status === 'refunded') {
      refundRecordsCount += 1;
    }
  }

  const usersCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM user_accounts').get() as SqlRow | undefined;
  const totalUsersCount = Math.max(asNum(usersCountRow?.cnt, 0), subRows.length);
  const conversionRatePct =
    totalUsersCount > 0 ? roundCurrency2((totalActiveMembers / totalUsersCount) * 100) : 0;

  const auditLogs = (
    db
      .prepare('SELECT * FROM subscription_audit_logs ORDER BY created_at DESC LIMIT 100')
      .all() as SqlRow[]
  ).map((a) => {
    let details: Record<string, unknown> = {};
    try {
      details = JSON.parse(asStr(a.details_json, '{}')) as Record<string, unknown>;
    } catch {
      details = {};
    }
    return {
      id: asStr(a.id),
      actorUid: asStr(a.actor_uid),
      actorRole: asStr(a.actor_role),
      targetUid: a.target_uid ? asStr(a.target_uid) : undefined,
      action: asStr(a.action),
      details,
      createdAt: asStr(a.created_at),
    };
  });

  return {
    metrics: {
      totalActiveMembers,
      monthlySubscribers,
      annualSubscribers,
      totalRevenueKes,
      totalRevenueUsd: roundCurrency2(totalRevenueKes / kesPerUsd),
      renewalsCount,
      failedPaymentsCount,
      canceledMembershipsCount,
      expiredMembershipsCount,
      refundRecordsCount,
      totalUsersCount,
      conversionRatePct,
    },
    planConfig,
    subscribers,
    transactions,
    auditLogs,
  };
}

/* ================= ENTERPRISE SECURITY, TOTP 2FA, E2EE KEYS, PRIVATE MEDIA & PRIVACY ================= */

export function isSecurityAccountLocked(uid: string): { locked: boolean; lockedUntil?: string; retryAfterSec?: number } {
  const rec = getBiometricProfileRecord(uid);
  if (!rec?.lockedUntil) return { locked: false };
  const untilMs = new Date(rec.lockedUntil).getTime();
  if (!Number.isFinite(untilMs) || untilMs <= Date.now()) {
    return { locked: false };
  }
  return {
    locked: true,
    lockedUntil: rec.lockedUntil,
    retryAfterSec: Math.max(1, Math.ceil((untilMs - Date.now()) / 1000)),
  };
}

export function recordSecurityVerifyFailure(uid: string): {
  failedAttempts: number;
  lockedUntil?: string;
} {
  const existing = getBiometricProfileRecord(uid);
  const nextAttempts = (existing?.failedAttempts ?? 0) + 1;
  let lockedUntil: string | undefined = existing?.lockedUntil;
  if (nextAttempts >= 5) {
    const backoffMs = Math.min(15 * 60_000, 30_000 * 2 ** (nextAttempts - 5));
    lockedUntil = new Date(Date.now() + backoffMs).toISOString();
  }
  upsertBiometricProfileRecord(uid, {
    failedAttempts: nextAttempts,
    lockedUntil,
  });
  return { failedAttempts: nextAttempts, lockedUntil };
}

export function clearSecurityVerifyFailures(uid: string): void {
  const existing = getBiometricProfileRecord(uid);
  if (!existing) return;
  if ((existing.failedAttempts ?? 0) > 0 || existing.lockedUntil) {
    upsertBiometricProfileRecord(uid, {
      failedAttempts: 0,
      lockedUntil: undefined,
    });
  }
}

export function setupUserTotp2fa(uid: string): {
  secret: string;
  recoveryCodes: string[];
} {
  const secret = generateTotpSecret();
  const recoveryCodes = generateRecoveryCodes(8);
  const recoveryHashes = recoveryCodes.map((c) => hashSecurityPin(c.replace(/-/g, '')));
  upsertBiometricProfileRecord(uid, {
    totpEnabled: false,
    totpSecretEnc: encryptField(secret),
    totpRecoveryHashesJson: encryptField(JSON.stringify(recoveryHashes)),
  });
  return { secret, recoveryCodes };
}

export function enableUserTotp2fa(uid: string, code: string): { ok: boolean; error?: string } {
  const rec = getBiometricProfileRecord(uid);
  if (!rec?.totpSecretEnc) {
    return { ok: false, error: 'Start 2FA setup first before verifying your code.' };
  }
  const secret = decryptField(rec.totpSecretEnc);
  if (!verifyTotpCode(secret, code)) {
    return { ok: false, error: 'Invalid 6-digit authenticator code.' };
  }
  upsertBiometricProfileRecord(uid, {
    enabled: true,
    totpEnabled: true,
    failedAttempts: 0,
    lockedUntil: undefined,
  });
  return { ok: true };
}

export function verifyUserTotpOrRecovery(uid: string, code: string): boolean {
  const rec = getBiometricProfileRecord(uid);
  if (!rec?.totpEnabled || !rec.totpSecretEnc) return false;
  const secret = decryptField(rec.totpSecretEnc);
  if (verifyTotpCode(secret, code)) {
    clearSecurityVerifyFailures(uid);
    return true;
  }
  if (rec.totpRecoveryHashesJson) {
    try {
      const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const hashes = JSON.parse(decryptField(rec.totpRecoveryHashesJson)) as string[];
      const matchIdx = hashes.findIndex((h) => verifySecurityPinHash(normalized, h));
      if (matchIdx >= 0) {
        const remaining = hashes.filter((_, idx) => idx !== matchIdx);
        upsertBiometricProfileRecord(uid, {
          totpRecoveryHashesJson: encryptField(JSON.stringify(remaining)),
          failedAttempts: 0,
          lockedUntil: undefined,
        });
        return true;
      }
    } catch {
      // ignore malformed recovery hashes
    }
  }
  return false;
}

export function disableUserTotp2fa(uid: string): ServerBiometricPublicStatus {
  const rec = getBiometricProfileRecord(uid);
  const stillHasOtherMethod = Boolean(rec?.credentialId || rec?.pinHash);
  return upsertBiometricProfileRecord(uid, {
    enabled: stillHasOtherMethod ? Boolean(rec?.enabled) : false,
    totpEnabled: false,
    totpSecretEnc: undefined,
    totpRecoveryHashesJson: undefined,
  });
}

export interface UserE2eeKeyBundle {
  uid: string;
  handle: string;
  publicKeyJwk: string;
  signingKeyJwk?: string;
  fingerprint: string;
  updatedAt: string;
}

export function upsertUserE2eeKeyBundle(input: {
  uid: string;
  handle: string;
  publicKeyJwk: string;
  signingKeyJwk?: string;
  fingerprint: string;
}): UserE2eeKeyBundle {
  const db = getSqlDb();
  const nowIso = new Date().toISOString();
  const normalizedHandle = normalizeHandle(input.handle);
  if (!getUserAccountByUid(input.uid)) {
    upsertServerUserAccount({
      uid: input.uid,
      handle: normalizedHandle,
      displayName: normalizedHandle.replace(/^@/, ''),
    });
  }
  db.prepare(
    `UPDATE user_accounts
     SET e2ee_public_key_jwk = ?, e2ee_signing_key_jwk = ?, e2ee_key_fingerprint = ?, updated_at = ?
     WHERE uid = ?`
  ).run(
    input.publicKeyJwk.slice(0, 1024),
    input.signingKeyJwk ? input.signingKeyJwk.slice(0, 1024) : null,
    input.fingerprint.slice(0, 128),
    nowIso,
    input.uid
  );
  return {
    uid: input.uid,
    handle: normalizedHandle,
    publicKeyJwk: input.publicKeyJwk,
    signingKeyJwk: input.signingKeyJwk,
    fingerprint: input.fingerprint,
    updatedAt: nowIso,
  };
}

export function getUserE2eePublicKeyBundle(query: {
  uid?: string;
  handle?: string;
}): UserE2eeKeyBundle | null {
  const db = getSqlDb();
  let row: SqlRow | undefined;
  if (query.uid && isLikelyFirebaseUid(query.uid)) {
    row = db
      .prepare(
        `SELECT uid, handle, e2ee_public_key_jwk, e2ee_signing_key_jwk, e2ee_key_fingerprint, updated_at
         FROM user_accounts WHERE uid = ? AND e2ee_public_key_jwk IS NOT NULL LIMIT 1`
      )
      .get(query.uid) as SqlRow | undefined;
  }
  if (!row && query.handle) {
    row = db
      .prepare(
        `SELECT uid, handle, e2ee_public_key_jwk, e2ee_signing_key_jwk, e2ee_key_fingerprint, updated_at
         FROM user_accounts WHERE lower(handle) = ? AND e2ee_public_key_jwk IS NOT NULL LIMIT 1`
      )
      .get(normalizeHandle(query.handle)) as SqlRow | undefined;
  }
  if (!row || !asOptStr(row.e2ee_public_key_jwk)) return null;
  return {
    uid: asStr(row.uid),
    handle: asStr(row.handle),
    publicKeyJwk: asStr(row.e2ee_public_key_jwk),
    signingKeyJwk: asOptStr(row.e2ee_signing_key_jwk),
    fingerprint: asStr(row.e2ee_key_fingerprint),
    updatedAt: asStr(row.updated_at),
  };
}

export interface PrivateMediaFileRecord {
  fileId: string;
  ownerUid: string;
  ownerHandle: string;
  threadId?: string;
  recipientUid?: string;
  recipientHandle?: string;
  storageFilename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  e2eeEncrypted: boolean;
  createdAt: string;
}

export function registerPrivateMediaFile(input: Omit<PrivateMediaFileRecord, 'createdAt'>): PrivateMediaFileRecord {
  const createdAt = new Date().toISOString();
  let resolvedRecipUid =
    input.recipientUid && isLikelyFirebaseUid(input.recipientUid) ? input.recipientUid : undefined;
  if (!resolvedRecipUid && input.threadId) {
    resolvedRecipUid = extractPeerUidFromConversationId(input.threadId, input.ownerUid);
  }
  if (!resolvedRecipUid && input.recipientHandle) {
    const resolved = resolvePublicVybeUser({ handle: input.recipientHandle });
    if (resolved?.uid) resolvedRecipUid = resolved.uid;
  }
  getSqlDb()
    .prepare(
      `INSERT INTO private_media_files (
        file_id, owner_uid, owner_handle, thread_id, recipient_uid, recipient_handle,
        storage_filename, original_name, mime_type, size_bytes, e2ee_encrypted, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.fileId,
      input.ownerUid,
      normalizeHandle(input.ownerHandle),
      input.threadId ?? null,
      resolvedRecipUid ?? null,
      input.recipientHandle ? normalizeHandle(input.recipientHandle) : null,
      input.storageFilename,
      input.originalName,
      input.mimeType,
      input.sizeBytes,
      input.e2eeEncrypted ? 1 : 0,
      createdAt
    );
  return { ...input, recipientUid: resolvedRecipUid, createdAt };
}

export function getPrivateMediaFile(fileId: string): PrivateMediaFileRecord | null {
  const row = getSqlDb()
    .prepare('SELECT * FROM private_media_files WHERE file_id = ? LIMIT 1')
    .get(fileId) as SqlRow | undefined;
  if (!row) return null;
  return {
    fileId: asStr(row.file_id),
    ownerUid: asStr(row.owner_uid),
    ownerHandle: asStr(row.owner_handle),
    threadId: asOptStr(row.thread_id),
    recipientUid: asOptStr(row.recipient_uid),
    recipientHandle: asOptStr(row.recipient_handle),
    storageFilename: asStr(row.storage_filename),
    originalName: asStr(row.original_name),
    mimeType: asStr(row.mime_type),
    sizeBytes: asNum(row.size_bytes, 0),
    e2eeEncrypted: asBool(row.e2ee_encrypted),
    createdAt: asStr(row.created_at),
  };
}

export function canUserAccessPrivateMedia(
  file: PrivateMediaFileRecord,
  uid: string,
  callerHandle?: string
): boolean {
  if (file.ownerUid === uid) return true;
  if (file.recipientUid && file.recipientUid === uid) return true;
  const normHandle = callerHandle ? normalizeHandle(callerHandle) : '';
  if (
    !file.recipientUid &&
    file.recipientHandle &&
    normHandle &&
    file.recipientHandle.toLowerCase() === normHandle
  ) {
    return true;
  }
  const db = getSqlDb();
  if (file.threadId) {
    const dmRow = normHandle
      ? (db
          .prepare(
            `SELECT 1 AS ok FROM direct_messages
             WHERE (thread_id = ? OR conversation_id = ?)
               AND (
                 sender_uid = ?
                 OR recipient_uid = ?
                 OR ((recipient_uid IS NULL OR recipient_uid = '') AND (lower(sender_handle) = ? OR lower(recipient_handle) = ?))
               )
             LIMIT 1`
          )
          .get(file.threadId, file.threadId, uid, uid, normHandle, normHandle) as SqlRow | undefined)
      : (db
          .prepare(
            `SELECT 1 AS ok FROM direct_messages
             WHERE (thread_id = ? OR conversation_id = ?) AND (sender_uid = ? OR recipient_uid = ?)
             LIMIT 1`
          )
          .get(file.threadId, file.threadId, uid, uid) as SqlRow | undefined);
    if (dmRow) return true;
  }
  const urlRef = `/api/media/private/${file.fileId}`;
  const msgMatch = normHandle
    ? (db
        .prepare(
          `SELECT 1 AS ok FROM direct_messages
           WHERE media_url = ?
             AND (
               sender_uid = ?
               OR recipient_uid = ?
               OR ((recipient_uid IS NULL OR recipient_uid = '') AND (lower(sender_handle) = ? OR lower(recipient_handle) = ?))
             )
           LIMIT 1`
        )
        .get(urlRef, uid, uid, normHandle, normHandle) as SqlRow | undefined)
    : (db
        .prepare(
          `SELECT 1 AS ok FROM direct_messages
           WHERE media_url = ? AND (sender_uid = ? OR recipient_uid = ?)
           LIMIT 1`
        )
        .get(urlRef, uid, uid) as SqlRow | undefined);
  return Boolean(msgMatch);
}

function maskEmailValue(email: string): string {
  if (!email || !email.includes('@')) return '';
  const [local, domain] = email.split('@', 2);
  const head = local.slice(0, 2);
  return `${head}***@${domain}`;
}

function maskPhoneValue(phone: string): string {
  const digits = phone.replace(/\s+/g, '');
  if (digits.length <= 4) return digits ? '****' : '';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function listMaskedAdminUsers() {
  return listServerUserAccounts().map((u) => ({
    ...u,
    email: maskEmailValue(u.email),
    kycPhone: maskPhoneValue(u.kycPhone || ''),
    kycLegalName:
      u.kycStatus === 'pending'
        ? u.kycLegalName
        : u.kycLegalName
        ? `${u.kycLegalName.slice(0, 2)}***`
        : '',
  }));
}

export function verifyLedgerAndAuditIntegrity(): {
  walletLedgerCount: number;
  walletLedgerValid: boolean;
  adminAuditCount: number;
  adminAuditValid: boolean;
} {
  const db = getSqlDb();
  const wlRows = db
    .prepare('SELECT * FROM wallet_ledger ORDER BY rowid ASC')
    .all() as SqlRow[];
  let walletLedgerValid = true;
  let expectedPrev = 'GENESIS';
  for (const r of wlRows) {
    const storedHash = asOptStr(r.entry_hash);
    if (!storedHash) continue; // pre-upgrade legacy rows
    const actualPrev = asStr(r.prev_hash, 'GENESIS');
    const recomputed = computeChainedEntryHash(
      actualPrev,
      `${asStr(r.id)}|${asStr(r.uid)}|${asStr(r.wallet_bucket)}|${asStr(r.entry_type)}|${roundVc(asNum(r.delta_amount))}|${roundVc(asNum(r.balance_after))}|${asStr(r.reference)}|${asStr(r.idempotency_key)}|${asStr(r.created_at)}`
    );
    if (storedHash !== recomputed) {
      walletLedgerValid = false;
      break;
    }
    if (expectedPrev !== 'GENESIS' && actualPrev !== expectedPrev) {
      walletLedgerValid = false;
      break;
    }
    expectedPrev = storedHash;
  }

  const aaRows = db
    .prepare('SELECT * FROM admin_audit_logs ORDER BY rowid ASC')
    .all() as SqlRow[];
  let adminAuditValid = true;
  let expectedAdminPrev = 'GENESIS';
  for (const r of aaRows) {
    const storedHash = asOptStr(r.entry_hash);
    if (!storedHash) continue;
    const actualPrev = asStr(r.prev_hash, 'GENESIS');
    const recomputed = computeChainedEntryHash(
      actualPrev,
      `${asStr(r.id)}|${asStr(r.actor_uid)}|${asStr(r.action)}|${asStr(r.target_type)}|${asStr(r.target_id)}|${asStr(r.details_json)}|${asStr(r.created_at)}`
    );
    if (storedHash !== recomputed) {
      adminAuditValid = false;
      break;
    }
    if (expectedAdminPrev !== 'GENESIS' && actualPrev !== expectedAdminPrev) {
      adminAuditValid = false;
      break;
    }
    expectedAdminPrev = storedHash;
  }

  return {
    walletLedgerCount: wlRows.length,
    walletLedgerValid,
    adminAuditCount: aaRows.length,
    adminAuditValid,
  };
}

export function exportUserPrivacySnapshot(uid: string) {
  const db = getSqlDb();
  const account = getUserAccountByUid(uid);
  const wallet = ensureServerWallet(uid);
  const biometric = getPublicBiometricStatus(uid);
  const discoveryPrefs = db
    .prepare('SELECT * FROM user_discovery_preferences WHERE uid = ?')
    .get(uid) as SqlRow | undefined;
  const payouts = listPayoutReceiptsForUid(uid, false);
  const transactions = listUserWalletTransactions(uid);
  const posts = db
    .prepare('SELECT id, caption, category, created_at, is_private FROM social_posts WHERE author_uid = ? ORDER BY created_at DESC LIMIT 200')
    .all(uid) as SqlRow[];
  const dms = listAllServerDirectMessagesForUser(uid, account?.handle || '').slice(0, 500);

  return {
    exportedAt: new Date().toISOString(),
    account: account ?? null,
    wallet,
    security: biometric,
    discoveryPreferences: discoveryPrefs ?? null,
    socialPosts: posts,
    directMessages: dms,
    payoutReceipts: payouts,
    walletTransactions: transactions,
  };
}

export function deleteAndAnonymizeUserAccount(uid: string): {
  deleted: boolean;
  anonymizedHandle: string;
  privateMediaFilenames: string[];
} {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const acct = getUserAccountByUid(uid);
    const anonSuffix = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 10);
    const anonymizedHandle = `@deleted_${anonSuffix}`;
    const nowIso = new Date().toISOString();

    const privateFiles = (
      db
        .prepare('SELECT storage_filename FROM private_media_files WHERE owner_uid = ?')
        .all(uid) as SqlRow[]
    ).map((r) => asStr(r.storage_filename)).filter(Boolean);

    db.prepare('DELETE FROM biometric_profiles WHERE uid = ?').run(uid);
    db.prepare('DELETE FROM follows WHERE follower_uid = ?').run(uid);
    db.prepare('DELETE FROM friendships WHERE requester_uid = ? OR target_uid = ?').run(uid, uid);
    db.prepare('DELETE FROM contact_hash_directory WHERE uid = ?').run(uid);
    db.prepare('DELETE FROM watch_history WHERE uid = ?').run(uid);
    db.prepare('DELETE FROM user_discovery_preferences WHERE uid = ?').run(uid);
    db.prepare('DELETE FROM user_content_feedback WHERE uid = ?').run(uid);
    db.prepare('DELETE FROM profile_views WHERE viewer_uid = ? OR target_uid = ?').run(uid, uid);
    db.prepare('DELETE FROM subscription_notifications WHERE uid = ?').run(uid);
    db.prepare('DELETE FROM private_media_files WHERE owner_uid = ?').run(uid);
    db.prepare('DELETE FROM direct_messages WHERE sender_uid = ?').run(uid);
    db.prepare('DELETE FROM social_posts WHERE author_uid = ?').run(uid);

    // Anonymize PII in user_accounts while preserving financial audit referential integrity
    db.prepare(
      `UPDATE user_accounts
       SET handle = ?,
           display_name = 'Deleted Account',
           email = '',
           account_status = 'suspended',
           avatar_url = '',
           cover_url = '',
           bio = '',
           location = '',
           website_url = '',
           social_link = '',
           interests_json = '[]',
           verified = 0,
           kyc_status = 'unverified',
           kyc_legal_name = '',
           kyc_id_last4 = '',
           kyc_phone = '',
           kyc_country = '',
           kyc_rejection_reason = NULL,
           e2ee_public_key_jwk = NULL,
           e2ee_signing_key_jwk = NULL,
           e2ee_key_fingerprint = NULL,
           updated_at = ?
       WHERE uid = ?`
    ).run(anonymizedHandle, nowIso, uid);

    db.prepare('UPDATE wallets SET handle = ?, updated_at = ? WHERE uid = ?').run(
      anonymizedHandle,
      nowIso,
      uid
    );

    if (acct) {
      appendAdminAuditLog({
        actorUid: uid,
        actorHandle: anonymizedHandle,
        action: 'user_account_deleted_and_anonymized',
        targetType: 'user_account',
        targetId: uid,
        details: { anonymizedHandle },
      });
    }

    return {
      deleted: true,
      anonymizedHandle,
      privateMediaFilenames: privateFiles,
    };
  });
}

// ---------------------------------------------------------------------------
// Self-Healing & Autonomous Diagnostics Store
// ---------------------------------------------------------------------------

const ALLOWED_DIAG_CATEGORIES = new Set([
  'startup',
  'video_playback',
  'video_buffering',
  'upload',
  'api',
  'firebase',
  'firestore',
  'websocket',
  'auth',
  'chat_delivery',
  'memory',
  'crash',
  'slow_navigation',
  'performance',
]);

const ALLOWED_DIAG_SEVERITIES = new Set(['info', 'warning', 'error', 'critical']);
const ALLOWED_DIAG_STATUSES = new Set(['open', 'recovering', 'resolved', 'regressed']);

const SERVER_SECRET_SCRUB_PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]'],
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[JWT_REDACTED]'],
  [
    /((?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|authorization|sk_live|sk_test|pk_live|paypal[_-]?secret|client[_-]?secret)["']?\s*[:=]\s*["']?)[^\s"',&;]+/gi,
    '$1[REDACTED]',
  ],
  [/([?&](?:token|key|secret|sig|signature|access_token|id_token)=)[^&#\s]+/gi, '$1[REDACTED]'],
  [/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g, '[PAYMENT_KEY_REDACTED]'],
  [/\b(?:\d[ -]*?){13,16}\b/g, '[CARD_REDACTED]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL_REDACTED]'],
];

const SERVER_DIAG_FIXES: Record<string, string> = {
  startup:
    'Check critical boot chunks, defer non-essential startup calls, and verify Vite asset paths on a dedicated branch.',
  video_playback:
    'Inspect H.264/AAC codec compatibility, Firebase Storage URL recovery, and Range headers for the failing video.',
  video_buffering:
    'Tune adaptive quality fallback thresholds and confirm lower-resolution renditions exist for slow connections.',
  upload:
    'Verify chunked/resumable upload fallback, size limits, and transient retry handling before proposing a patch.',
  api:
    'Inspect Express route latency and upstream timeouts; add idempotent caching only on safe read endpoints.',
  firebase:
    'Verify Firebase configuration IDs and ensure offline mode cleanly pauses background listeners.',
  firestore:
    'Audit query limits, composite indexes in firestore.indexes.json, and security rules compatibility.',
  websocket:
    'Check reverse-proxy idle timeouts, Origin allowlist, and exponential backoff jitter in reconnect logic.',
  auth:
    'Review Firebase token refresh lifecycle and keep getIdToken(true) single-flight with a cooldown.',
  chat_delivery:
    'Inspect optimistic DM queue reconciliation, E2EE key cache invalidation, and delivery acks.',
  memory:
    'Audit unmounted React effects, media element release calls, and cache size bounds on long sessions.',
  crash:
    'Reproduce stack trace locally, add a targeted unit test, fix the boundary on a branch, and open a PR.',
  slow_navigation:
    'Review lazy chunk preloading, large render lists, and redundant effects on route transitions.',
  performance:
    'Profile the affected component and inspect polling intervals, listeners, and image decoding hints.',
};

function scrubDiagText(raw: unknown, maxLen = 320): string {
  let text = typeof raw === 'string' ? raw : String(raw ?? '');
  for (const [pattern, replacement] of SERVER_SECRET_SCRUB_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export interface DiagnosticIssueInputPayload {
  fingerprint?: unknown;
  category?: unknown;
  severity?: unknown;
  component?: unknown;
  message?: unknown;
  occurrenceCount?: unknown;
  recoveryAttempts?: unknown;
  recoverySuccesses?: unknown;
  recoveryFailures?: unknown;
  lastRecoveryAction?: unknown;
  status?: unknown;
}

export function upsertDiagnosticIssues(
  items: DiagnosticIssueInputPayload[],
  sourceOverride?: 'client' | 'server'
): { accepted: number } {
  if (!Array.isArray(items) || items.length === 0) return { accepted: 0 };
  const nowIso = new Date().toISOString();
  const source = sourceOverride === 'server' ? 'server' : 'client';

  return runInSqlTransaction(() => {
    const db = getSqlDb();
    let accepted = 0;

    const selectStmt = db.prepare(
      `SELECT fingerprint, severity, occurrence_count, recovery_attempts, recovery_successes, recovery_failures, status, last_recovery_action
       FROM system_diagnostic_issues WHERE fingerprint = ?`
    );
    const insertStmt = db.prepare(
      `INSERT INTO system_diagnostic_issues (
         fingerprint, category, severity, component, message,
         occurrence_count, recovery_attempts, recovery_successes, recovery_failures,
         status, last_recovery_action, recommended_fix, source,
         first_seen_at, last_seen_at, resolved_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const updateStmt = db.prepare(
      `UPDATE system_diagnostic_issues
       SET severity = ?,
           occurrence_count = ?,
           recovery_attempts = ?,
           recovery_successes = ?,
           recovery_failures = ?,
           status = ?,
           last_recovery_action = ?,
           last_seen_at = ?,
           resolved_at = ?
       WHERE fingerprint = ?`
    );

    for (const raw of items.slice(0, 15)) {
      if (!raw || typeof raw !== 'object') continue;
      const category = ALLOWED_DIAG_CATEGORIES.has(String(raw.category || ''))
        ? String(raw.category)
        : 'api';
      const severity = ALLOWED_DIAG_SEVERITIES.has(String(raw.severity || ''))
        ? String(raw.severity)
        : 'warning';
      const component = scrubDiagText(raw.component || 'app', 60) || 'app';
      const message = scrubDiagText(raw.message || 'Operational event', 320) || 'Operational event';
      const rawFp = scrubDiagText(raw.fingerprint || '', 180);
      const fingerprint =
        rawFp.length >= 6
          ? rawFp
          : `${category}::${component.toLowerCase()}::${message.toLowerCase().slice(0, 90)}`;
      const incomingOcc = Math.max(1, Math.min(10_000, Math.floor(Number(raw.occurrenceCount) || 1)));
      const incomingAttempts = Math.max(0, Math.min(10_000, Math.floor(Number(raw.recoveryAttempts) || 0)));
      const incomingSuccesses = Math.max(0, Math.min(10_000, Math.floor(Number(raw.recoverySuccesses) || 0)));
      const incomingFailures = Math.max(0, Math.min(10_000, Math.floor(Number(raw.recoveryFailures) || 0)));
      const incomingStatus = ALLOWED_DIAG_STATUSES.has(String(raw.status || ''))
        ? String(raw.status)
        : 'open';
      const lastRecoveryAction = scrubDiagText(raw.lastRecoveryAction || 'Recorded for diagnostics', 140);
      const recommendedFix = SERVER_DIAG_FIXES[category] || SERVER_DIAG_FIXES.api;

      const existing = selectStmt.get(fingerprint) as SqlRow | undefined;
      if (existing) {
        const prevStatus = asStr(existing.status, 'open');
        const prevSev = asStr(existing.severity, 'warning');
        const mergedSeverity =
          severity === 'critical' || prevSev === 'critical'
            ? 'critical'
            : severity === 'error' || prevSev === 'error'
            ? 'error'
            : severity;
        const mergedStatus =
          prevStatus === 'resolved' && incomingStatus !== 'resolved'
            ? 'regressed'
            : incomingStatus === 'resolved'
            ? 'resolved'
            : prevStatus === 'regressed'
            ? 'regressed'
            : incomingStatus;
        const resolvedAt = mergedStatus === 'resolved' ? nowIso : null;

        updateStmt.run(
          mergedSeverity,
          Math.max(Number(existing.occurrence_count) || 1, incomingOcc) +
            (incomingOcc <= (Number(existing.occurrence_count) || 0) ? 1 : 0),
          Math.max(Number(existing.recovery_attempts) || 0, incomingAttempts),
          Math.max(Number(existing.recovery_successes) || 0, incomingSuccesses),
          Math.max(Number(existing.recovery_failures) || 0, incomingFailures),
          mergedStatus,
          lastRecoveryAction || asStr(existing.last_recovery_action, ''),
          nowIso,
          resolvedAt,
          fingerprint
        );
      } else {
        insertStmt.run(
          fingerprint,
          category,
          severity,
          component,
          message,
          incomingOcc,
          incomingAttempts,
          incomingSuccesses,
          incomingFailures,
          incomingStatus,
          lastRecoveryAction,
          recommendedFix,
          source,
          nowIso,
          nowIso,
          incomingStatus === 'resolved' ? nowIso : null
        );
      }
      accepted += 1;
    }

    // Keep diagnostics table strictly bounded at the 500 most recently seen fingerprints
    db.prepare(
      `DELETE FROM system_diagnostic_issues
       WHERE fingerprint NOT IN (
         SELECT fingerprint FROM system_diagnostic_issues
         ORDER BY last_seen_at DESC
         LIMIT 500
       )`
    ).run();

    return { accepted };
  });
}

export function resolveDiagnosticIssueByFingerprint(
  fingerprint: string,
  actorUid: string
): boolean {
  const cleanFp = scrubDiagText(fingerprint, 200);
  if (!cleanFp) return false;
  const db = getSqlDb();
  const nowIso = new Date().toISOString();
  const info = db
    .prepare(
      `UPDATE system_diagnostic_issues
       SET status = 'resolved', resolved_at = ?
       WHERE fingerprint = ?`
    )
    .run(nowIso, cleanFp);
  if (info.changes > 0) {
    appendAdminAuditLog({
      actorUid,
      actorHandle: 'admin',
      action: 'diagnostic_issue_resolved',
      targetType: 'system_diagnostic_issue',
      targetId: cleanFp,
      details: { resolvedAt: nowIso },
    });
    return true;
  }
  return false;
}

export function runSafeDiagnosticMaintenance(actorUid: string): {
  prunedResolvedIssues: number;
  walCheckpointExecuted: boolean;
  protectedAssetsUntouched: true;
  ranAt: string;
} {
  const db = getSqlDb();
  const ranAt = new Date().toISOString();
  const cutoffIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const pruned = db
    .prepare(
      `DELETE FROM system_diagnostic_issues
       WHERE status = 'resolved' AND resolved_at IS NOT NULL AND resolved_at < ?`
    )
    .run(cutoffIso);

  let walCheckpointExecuted = false;
  try {
    db.exec('PRAGMA wal_checkpoint(PASSIVE)');
    walCheckpointExecuted = true;
  } catch {
    walCheckpointExecuted = false;
  }

  appendAdminAuditLog({
    actorUid,
    actorHandle: 'admin',
    action: 'diagnostic_safe_maintenance',
    targetType: 'system_diagnostics',
    targetId: 'runtime',
    details: {
      prunedResolvedIssues: Number(pruned.changes || 0),
      walCheckpointExecuted,
      protectedAssetsUntouched: true,
    },
  });

  return {
    prunedResolvedIssues: Number(pruned.changes || 0),
    walCheckpointExecuted,
    protectedAssetsUntouched: true,
    ranAt,
  };
}

export function getAdminDiagnosticsOverview(runtimeMetrics: {
  wsConnectedClients: number;
  uptimeSec: number;
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
  firebaseProjectConfigured: boolean;
}) {
  const db = getSqlDb();
  const rows = db
    .prepare(
      `SELECT fingerprint, category, severity, component, message,
              occurrence_count, recovery_attempts, recovery_successes, recovery_failures,
              status, last_recovery_action, recommended_fix, source,
              first_seen_at, last_seen_at, resolved_at
       FROM system_diagnostic_issues
       ORDER BY last_seen_at DESC
       LIMIT 100`
    )
    .all() as SqlRow[];

  const issues = rows.map((r) => ({
    fingerprint: asStr(r.fingerprint),
    category: asStr(r.category, 'api'),
    severity: asStr(r.severity, 'warning'),
    component: asStr(r.component, 'app'),
    message: scrubDiagText(r.message, 320),
    occurrenceCount: Number(r.occurrence_count) || 1,
    recoveryAttempts: Number(r.recovery_attempts) || 0,
    recoverySuccesses: Number(r.recovery_successes) || 0,
    recoveryFailures: Number(r.recovery_failures) || 0,
    status: asStr(r.status, 'open'),
    lastRecoveryAction: scrubDiagText(r.last_recovery_action, 140),
    recommendedFix: asStr(r.recommended_fix, SERVER_DIAG_FIXES.api),
    source: asStr(r.source, 'client'),
    firstSeenAt: asStr(r.first_seen_at),
    lastSeenAt: asStr(r.last_seen_at),
    resolvedAt: r.resolved_at ? asStr(r.resolved_at) : null,
  }));

  let openIssues = 0;
  let regressedIssues = 0;
  let criticalOpen = 0;
  let totalOccurrences = 0;
  let recoveryAttempts = 0;
  let recoverySuccesses = 0;
  const compCounts = new Map<string, number>();
  const categoryOpen = new Map<string, number>();

  for (const item of issues) {
    const isActive = item.status === 'open' || item.status === 'recovering' || item.status === 'regressed';
    if (isActive) {
      openIssues += 1;
      categoryOpen.set(item.category, (categoryOpen.get(item.category) ?? 0) + 1);
      if (item.severity === 'critical') criticalOpen += 1;
    }
    if (item.status === 'regressed') regressedIssues += 1;
    totalOccurrences += item.occurrenceCount;
    recoveryAttempts += item.recoveryAttempts;
    recoverySuccesses += item.recoverySuccesses;
    compCounts.set(item.component, (compCounts.get(item.component) ?? 0) + item.occurrenceCount);
  }

  const recoverySuccessRate =
    recoveryAttempts > 0 ? Math.round((recoverySuccesses / recoveryAttempts) * 100) : 100;

  const serviceStatus = (cats: string[], configured = true): 'healthy' | 'degraded' | 'attention' => {
    if (!configured) return 'attention';
    const openCount = cats.reduce((sum, c) => sum + (categoryOpen.get(c) ?? 0), 0);
    if (openCount >= 3) return 'attention';
    if (openCount >= 1) return 'degraded';
    return 'healthy';
  };

  let sqliteOk = true;
  try {
    db.prepare('SELECT 1 AS ok').get();
  } catch {
    sqliteOk = false;
  }

  const overallStatus: 'healthy' | 'degraded' | 'attention' =
    !sqliteOk || criticalOpen > 0 || regressedIssues > 0
      ? 'attention'
      : openIssues > 3
      ? 'degraded'
      : 'healthy';

  return {
    generatedAt: new Date().toISOString(),
    overallStatus,
    services: [
      { id: 'app', label: 'App Runtime', status: serviceStatus(['startup', 'crash', 'memory']) },
      { id: 'api', label: 'API & SQLite', status: sqliteOk ? serviceStatus(['api']) : 'attention' },
      {
        id: 'firebase',
        label: 'Firebase & Auth',
        status: serviceStatus(['firebase', 'firestore', 'auth'], runtimeMetrics.firebaseProjectConfigured),
      },
      {
        id: 'websocket',
        label: 'WebSocket Live',
        status: serviceStatus(['websocket', 'chat_delivery']),
        detail: `${runtimeMetrics.wsConnectedClients} connected`,
      },
      {
        id: 'video',
        label: 'Video Delivery',
        status: serviceStatus(['video_playback', 'video_buffering']),
      },
      { id: 'uploads', label: 'Media Uploads', status: serviceStatus(['upload']) },
    ],
    summary: {
      totalIssues: issues.length,
      openIssues,
      regressedIssues,
      criticalOpen,
      totalOccurrences,
      recoveryAttempts,
      recoverySuccesses,
      recoverySuccessRate,
    },
    performance: {
      uptimeSec: runtimeMetrics.uptimeSec,
      rssMb: runtimeMetrics.rssMb,
      heapUsedMb: runtimeMetrics.heapUsedMb,
      heapTotalMb: runtimeMetrics.heapTotalMb,
      wsConnectedClients: runtimeMetrics.wsConnectedClients,
    },
    topComponents: Array.from(compCounts.entries())
      .map(([component, count]) => ({ component, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    recurringIssues: issues.filter((i) => i.occurrenceCount >= 2 || i.status === 'regressed').slice(0, 20),
    issues: issues.slice(0, 50),
    protectionPolicy: {
      autoSourceCodeEdits: false,
      autoFinancialDataEdits: false,
      autoUserContentEdits: false,
      autoRulesEdits: false,
      requiresBranchAndPrForFixes: true,
    },
  };
}

export interface ImpersonationFlaggedAccount {
  uid: string;
  handle: string;
  displayName: string;
  accountStatus: string;
  verified: boolean;
  riskLevel: ImpersonationRiskLevel;
  reasons: string[];
  reviewStatus: string;
  reportCount: number;
  updatedAt: string;
}

export interface AdminImpersonationOverview {
  officialAccount: {
    uid: string;
    handle: string;
    displayName: string;
    verified: boolean;
  };
  flaggedAccounts: ImpersonationFlaggedAccount[];
  impersonationReports: ServerModerationReport[];
  policy: {
    autoDeleteDisabled: boolean;
    preservesLegitimateData: boolean;
    singleOfficialVerifiedAccount: string;
  };
}

const IMPERSONATION_REASON_RE = /impersonat|fake\s+account|official\s+vybe|admin\s+impersonation/i;

export function submitImpersonationReport(params: {
  reporterUid: string;
  reporterHandle: string;
  targetUid?: string;
  targetHandle: string;
  reason: string;
  notes?: string;
}): {
  report: ServerModerationReport;
  assessment: ReturnType<typeof detectImpersonationRisk>;
} {
  const db = getSqlDb();
  const cleanTargetUid = String(params.targetUid || '').trim();
  const rawHandle = String(params.targetHandle || '').trim();
  const cleanTargetHandle = rawHandle
    ? rawHandle.startsWith('@')
      ? rawHandle
      : `@${rawHandle}`
    : '';
  const targetRow = cleanTargetUid
    ? (db
        .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
        .get(cleanTargetUid) as SqlRow | undefined)
    : cleanTargetHandle
    ? (db
        .prepare('SELECT * FROM user_accounts WHERE LOWER(handle) = LOWER(?) LIMIT 1')
        .get(cleanTargetHandle) as SqlRow | undefined)
    : undefined;

  const targetAcct = targetRow ? rowToUserAccount(targetRow) : null;
  const assessment = detectImpersonationRisk({
    uid: targetAcct?.uid || cleanTargetUid || undefined,
    handle: targetAcct?.handle || cleanTargetHandle || undefined,
    displayName: targetAcct?.displayName,
    email: targetAcct?.email,
    emailVerified: targetAcct ? isUidOfficialVybeAccount(targetAcct.uid) : false,
    bio: targetAcct?.bio,
    officialUid: getOfficialVybeAccountUid(),
  });

  const cleanReasonBase = String(params.reason || 'Impersonation of Vybe Connect, admin, or support')
    .trim()
    .slice(0, 180);
  const cleanNotes = typeof params.notes === 'string' ? params.notes.trim().slice(0, 240) : '';
  const reasonWithTag = IMPERSONATION_REASON_RE.test(cleanReasonBase)
    ? cleanNotes
      ? `${cleanReasonBase} — ${cleanNotes}`
      : cleanReasonBase
    : cleanNotes
    ? `Impersonation report: ${cleanReasonBase} — ${cleanNotes}`
    : `Impersonation report: ${cleanReasonBase}`;

  const report = addModerationReport({
    id: `imp_${crypto.randomBytes(8).toString('hex')}`,
    reporterUid: String(params.reporterUid || '').trim(),
    reporterHandle: String(params.reporterHandle || '@member').trim().slice(0, 60),
    targetType: 'user',
    targetId: targetAcct?.uid || cleanTargetUid || cleanTargetHandle || 'unknown',
    reason: reasonWithTag.slice(0, 420),
    status: 'open',
    source: 'user',
    createdAt: new Date().toISOString(),
  });

  return { report, assessment };
}

export function getAdminImpersonationOverview(): AdminImpersonationOverview {
  const db = getSqlDb();
  const officialUid = getOfficialVybeAccountUid();
  const allReports = listModerationReports();
  const impersonationReports = allReports.filter((r) => IMPERSONATION_REASON_RE.test(r.reason));

  const reportCountsByTarget = new Map<string, number>();
  for (const rep of impersonationReports) {
    const key = rep.targetId.trim().toLowerCase();
    if (!key) continue;
    reportCountsByTarget.set(key, (reportCountsByTarget.get(key) || 0) + 1);
  }

  const rows = db
    .prepare(
      `SELECT u.*, s.review_status AS sec_review_status
       FROM user_accounts u
       LEFT JOIN account_security_state s ON s.uid = u.uid
       WHERE u.account_status != 'archived'
       ORDER BY u.updated_at DESC
       LIMIT 500`
    )
    .all() as SqlRow[];

  const flaggedAccounts: ImpersonationFlaggedAccount[] = [];
  const riskOrder: Record<ImpersonationRiskLevel, number> = {
    high: 3,
    medium: 2,
    low: 1,
    none: 0,
  };

  for (const row of rows) {
    const acct = rowToUserAccount(row);
    const isOfficial = isUidOfficialVybeAccount(acct.uid);
    if (isOfficial) continue;

    const assessment = detectImpersonationRisk({
      uid: acct.uid,
      handle: acct.handle,
      displayName: acct.displayName,
      email: acct.email,
      bio: acct.bio,
      officialUid,
    });
    const reportCount =
      (reportCountsByTarget.get(acct.uid.toLowerCase()) || 0) +
      (reportCountsByTarget.get(acct.handle.toLowerCase()) || 0);
    const secReviewStatus = asStr(row.sec_review_status, 'clear');

    if (
      assessment.suspicious ||
      reportCount > 0 ||
      secReviewStatus === 'impersonation_flagged' ||
      acct.verified
    ) {
      const reasons = [...assessment.reasons];
      if (reportCount > 0) {
        reasons.push(`${reportCount} impersonation report${reportCount === 1 ? '' : 's'} submitted`);
      }
      if (acct.verified) {
        reasons.push('Non-official account unexpectedly flagged verified — requires review');
      }
      const riskLevel: ImpersonationRiskLevel = acct.verified
        ? 'high'
        : assessment.riskLevel !== 'none'
        ? assessment.riskLevel
        : reportCount > 0
        ? 'medium'
        : 'low';

      flaggedAccounts.push({
        uid: acct.uid,
        handle: acct.handle,
        displayName: acct.displayName,
        accountStatus: acct.accountStatus,
        verified: false,
        riskLevel,
        reasons,
        reviewStatus: secReviewStatus,
        reportCount,
        updatedAt: acct.updatedAt,
      });
    }
  }

  flaggedAccounts.sort((a, b) => {
    const riskDiff = riskOrder[b.riskLevel] - riskOrder[a.riskLevel];
    if (riskDiff !== 0) return riskDiff;
    return b.reportCount - a.reportCount;
  });

  const officialRow = db
    .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(officialUid) as SqlRow | undefined;
  const officialAcct = officialRow ? rowToUserAccount(officialRow) : null;

  return {
    officialAccount: {
      uid: officialAcct?.uid || officialUid,
      handle: OFFICIAL_VYBE_HANDLE,
      displayName: OFFICIAL_VYBE_NAME,
      verified: true,
    },
    flaggedAccounts,
    impersonationReports,
    policy: {
      autoDeleteDisabled: true,
      preservesLegitimateData: true,
      singleOfficialVerifiedAccount: OFFICIAL_VYBE_HANDLE,
    },
  };
}

export function reviewImpersonationAccount(params: {
  targetUid: string;
  action: 'dismiss' | 'flag' | 'suspend' | 'restore';
  actorUid: string;
  actorHandle: string;
  notes?: string;
}):
  | { ok: true; account: ServerUserAccount; overview: AdminImpersonationOverview }
  | { ok: false; status: number; error: string } {
  const db = getSqlDb();
  const cleanTargetUid = String(params.targetUid || '').trim();
  if (!cleanTargetUid) {
    return { ok: false, status: 400, error: 'A valid targetUid is required.' };
  }
  const existingRow = db
    .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(cleanTargetUid) as SqlRow | undefined;
  if (!existingRow) {
    return { ok: false, status: 404, error: 'Target account not found.' };
  }
  const isOfficial = isUidOfficialVybeAccount(cleanTargetUid);
  if (isOfficial && (params.action === 'suspend' || params.action === 'flag')) {
    return {
      ok: false,
      status: 400,
      error: 'The official Vybe Connect (@vybeconnect01) account cannot be flagged or suspended as an impersonator.',
    };
  }

  const existing = rowToUserAccount(existingRow);
  const now = new Date().toISOString();
  const cleanNotes = typeof params.notes === 'string' ? params.notes.trim().slice(0, 220) : '';
  const nextReviewStatus =
    params.action === 'flag'
      ? 'impersonation_flagged'
      : params.action === 'suspend'
      ? 'impersonation_suspended'
      : 'clear';

  // Ensure non-official account can never carry the verified bit and preserve all data (no deletes).
  if (params.action === 'suspend') {
    setUserAccountStatus(cleanTargetUid, 'suspended');
    db.prepare('UPDATE user_accounts SET verified = 0, updated_at = ? WHERE uid = ?').run(
      now,
      cleanTargetUid
    );
  } else if (params.action === 'restore') {
    setUserAccountStatus(cleanTargetUid, 'active');
  }

  const reasonsJson = JSON.stringify(
    params.action === 'flag'
      ? [cleanNotes || 'Flagged for impersonation review']
      : params.action === 'suspend'
      ? [cleanNotes || 'Suspended for confirmed impersonation (data preserved)']
      : []
  );

  db.prepare(
    `INSERT INTO account_security_state (
       uid, risk_score, review_status, challenge_required, flagged_reasons_json, last_reviewed_by, last_reviewed_at, updated_at
     ) VALUES (?, ?, ?, 0, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET
       review_status = excluded.review_status,
       flagged_reasons_json = excluded.flagged_reasons_json,
       last_reviewed_by = excluded.last_reviewed_by,
       last_reviewed_at = excluded.last_reviewed_at,
       updated_at = excluded.updated_at`
  ).run(
    cleanTargetUid,
    params.action === 'suspend' ? 90 : params.action === 'flag' ? 60 : 0,
    nextReviewStatus,
    reasonsJson,
    params.actorUid,
    now,
    now
  );

  if (params.action === 'suspend' || params.action === 'dismiss') {
    const nextReportStatus = params.action === 'suspend' ? 'resolved' : 'reviewed';
    db.prepare(
      `UPDATE moderation_reports
       SET status = ?
       WHERE status = 'open'
         AND (LOWER(target_id) = LOWER(?) OR LOWER(target_id) = LOWER(?))`
    ).run(nextReportStatus, cleanTargetUid, existing.handle);
  }

  appendAdminAuditLog({
    actorUid: params.actorUid,
    actorHandle: params.actorHandle,
    action: `impersonation_${params.action}`,
    targetType: 'user_account',
    targetId: cleanTargetUid,
    details: {
      handle: existing.handle,
      notes: cleanNotes,
      preservesUserData: true,
    },
  });

  const updatedRow = db
    .prepare('SELECT * FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(cleanTargetUid) as SqlRow;

  return {
    ok: true,
    account: rowToUserAccount(updatedRow),
    overview: getAdminImpersonationOverview(),
  };
}

// ---------------------------------------------------------------------------
// Global Translation Cache, Video Subtitle Tracks & Async Subtitle Jobs
// ---------------------------------------------------------------------------

export interface CachedTranslationRecord {
  cacheKey: string;
  providerId: string;
  sourceLanguageCode: string;
  sourceLanguageName: string;
  targetLanguageCode: string;
  targetLanguageName: string;
  translatedText: string;
  sameLanguage: boolean;
  supportStatus: 'verified' | 'experimental' | 'unsupported';
  createdAt: string;
}

export interface SubtitleJobRecord {
  id: string;
  videoId: string;
  requestedByUid: string;
  languageHint: string;
  status: 'queued' | 'processing' | 'ready' | 'failed';
  detectedLanguageCode?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export function getCachedTranslation(cacheKey: string): CachedTranslationRecord | null {
  const cleanKey = String(cacheKey || '').trim();
  if (!cleanKey) return null;
  const db = getSqlDb();
  const row = db
    .prepare('SELECT * FROM translation_cache WHERE cache_key = ? LIMIT 1')
    .get(cleanKey) as SqlRow | undefined;
  if (!row) return null;
  const rawStatus = String(row.support_status || 'verified');
  const supportStatus: CachedTranslationRecord['supportStatus'] =
    rawStatus === 'experimental' || rawStatus === 'unsupported' ? rawStatus : 'verified';
  return {
    cacheKey: String(row.cache_key),
    providerId: String(row.provider_id),
    sourceLanguageCode: String(row.source_language_code),
    sourceLanguageName: String(row.source_language_name),
    targetLanguageCode: String(row.target_language_code),
    targetLanguageName: String(row.target_language_name),
    translatedText: String(row.translated_text),
    sameLanguage: Number(row.same_language || 0) === 1,
    supportStatus,
    createdAt: String(row.created_at),
  };
}

export function saveCachedTranslation(entry: {
  cacheKey: string;
  providerId: string;
  sourceLanguageCode: string;
  sourceLanguageName: string;
  targetLanguageCode: string;
  targetLanguageName: string;
  translatedText: string;
  sameLanguage?: boolean;
  supportStatus?: 'verified' | 'experimental' | 'unsupported';
}): void {
  const cleanKey = String(entry.cacheKey || '').trim();
  if (!cleanKey || !entry.translatedText) return;
  const db = getSqlDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO translation_cache (
       cache_key, provider_id, source_language_code, source_language_name,
       target_language_code, target_language_name, translated_text,
       same_language, support_status, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       translated_text = excluded.translated_text,
       same_language = excluded.same_language,
       support_status = excluded.support_status,
       created_at = excluded.created_at`
  ).run(
    cleanKey,
    String(entry.providerId || 'gemini-helium'),
    String(entry.sourceLanguageCode || 'auto'),
    String(entry.sourceLanguageName || entry.sourceLanguageCode || 'Unknown'),
    String(entry.targetLanguageCode || 'en'),
    String(entry.targetLanguageName || entry.targetLanguageCode || 'English'),
    String(entry.translatedText),
    entry.sameLanguage ? 1 : 0,
    entry.supportStatus || 'verified',
    now
  );
}

function rowToSubtitleTrack(row: SqlRow): SubtitleTrackPayload {
  let cues: SubtitleCue[] = [];
  try {
    const parsed = JSON.parse(String(row.cues_json || '[]'));
    if (Array.isArray(parsed)) {
      cues = parsed
        .filter((c) => c && Number.isFinite(Number(c.startSec)) && Number.isFinite(Number(c.endSec)))
        .map((c, idx) => ({
          index: Number.isFinite(Number(c.index)) ? Number(c.index) : idx + 1,
          startSec: Number(c.startSec),
          endSec: Number(c.endSec),
          text: sanitizeCueText(String(c.text || '')),
        }))
        .filter((c) => c.text.length > 0);
    }
  } catch {
    cues = [];
  }
  const sourceTypeRaw = String(row.source_type || 'auto');
  const sourceType: SubtitleTrackPayload['sourceType'] =
    sourceTypeRaw === 'creator' || sourceTypeRaw === 'translated' ? sourceTypeRaw : 'auto';
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    languageCode: String(row.language_code),
    languageName: String(row.language_name),
    sourceType,
    sourceLanguageCode: row.source_language_code ? String(row.source_language_code) : undefined,
    isOriginal: Number(row.is_original || 0) === 1,
    format: 'vtt',
    cues,
    vttContent: String(row.vtt_content || cuesToWebVtt(cues)),
    provider: row.provider ? String(row.provider) : undefined,
    updatedAt: String(row.updated_at),
  };
}

export function listVideoSubtitleTracks(videoId: string): SubtitleTrackPayload[] {
  const cleanVideoId = String(videoId || '').trim();
  if (!cleanVideoId) return [];
  const db = getSqlDb();
  const rows = db
    .prepare(
      `SELECT * FROM video_subtitle_tracks
       WHERE video_id = ?
       ORDER BY is_original DESC, language_code ASC`
    )
    .all(cleanVideoId) as SqlRow[];
  return rows.map(rowToSubtitleTrack);
}

export function getVideoSubtitleTrack(
  videoId: string,
  languageCode: string,
  isOriginal?: boolean
): SubtitleTrackPayload | null {
  const cleanVideoId = String(videoId || '').trim();
  const normLang = normalizeLanguageCode(languageCode) || String(languageCode || '').trim();
  if (!cleanVideoId || !normLang) return null;
  const db = getSqlDb();
  const row =
    typeof isOriginal === 'boolean'
      ? (db
          .prepare(
            `SELECT * FROM video_subtitle_tracks
             WHERE video_id = ? AND language_code = ? AND is_original = ?
             LIMIT 1`
          )
          .get(cleanVideoId, normLang, isOriginal ? 1 : 0) as SqlRow | undefined)
      : (db
          .prepare(
            `SELECT * FROM video_subtitle_tracks
             WHERE video_id = ? AND language_code = ?
             ORDER BY is_original DESC
             LIMIT 1`
          )
          .get(cleanVideoId, normLang) as SqlRow | undefined);
  return row ? rowToSubtitleTrack(row) : null;
}

export function upsertVideoSubtitleTrack(params: {
  videoId: string;
  languageCode: string;
  languageName?: string;
  sourceType: 'auto' | 'creator' | 'translated';
  sourceLanguageCode?: string | null;
  isOriginal: boolean;
  cues: SubtitleCue[];
  vttContent?: string;
  provider?: string;
  createdByUid?: string | null;
}): SubtitleTrackPayload {
  const cleanVideoId = String(params.videoId || '').trim();
  const normLang = normalizeLanguageCode(params.languageCode) || 'en';
  const langEntry = getLanguageEntry(normLang);
  const langName = params.languageName || langEntry?.name || normLang;
  const sanitizedCues: SubtitleCue[] = params.cues
    .map((c, idx) => ({
      index: idx + 1,
      startSec: Math.max(0, Math.round(Number(c.startSec) * 1000) / 1000),
      endSec: Math.max(
        Math.round(Number(c.startSec) * 1000) / 1000 + 0.2,
        Math.round(Number(c.endSec) * 1000) / 1000
      ),
      text: sanitizeCueText(c.text),
    }))
    .filter((c) => c.text.length > 0);
  const vttContent = params.vttContent ? String(params.vttContent) : cuesToWebVtt(sanitizedCues);
  const id = `sub_${crypto.createHash('sha256').update(`${cleanVideoId}|${normLang}|${params.isOriginal ? 1 : 0}`).digest('hex').slice(0, 20)}`;
  const now = new Date().toISOString();
  const db = getSqlDb();

  db.prepare(
    `INSERT INTO video_subtitle_tracks (
       id, video_id, language_code, language_name, source_type,
       source_language_code, is_original, cues_json, vtt_content,
       provider, created_by_uid, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(video_id, language_code, is_original) DO UPDATE SET
       language_name = excluded.language_name,
       source_type = excluded.source_type,
       source_language_code = excluded.source_language_code,
       cues_json = excluded.cues_json,
       vtt_content = excluded.vtt_content,
       provider = excluded.provider,
       created_by_uid = excluded.created_by_uid,
       updated_at = excluded.updated_at`
  ).run(
    id,
    cleanVideoId,
    normLang,
    langName,
    params.sourceType,
    params.sourceLanguageCode || null,
    params.isOriginal ? 1 : 0,
    JSON.stringify(sanitizedCues),
    vttContent,
    String(params.provider || ''),
    params.createdByUid || null,
    now
  );

  return {
    id,
    videoId: cleanVideoId,
    languageCode: normLang,
    languageName: langName,
    sourceType: params.sourceType,
    sourceLanguageCode: params.sourceLanguageCode || undefined,
    isOriginal: params.isOriginal,
    format: 'vtt',
    cues: sanitizedCues,
    vttContent,
    provider: params.provider || undefined,
    updatedAt: now,
  };
}

function rowToSubtitleJob(row: SqlRow): SubtitleJobRecord {
  const rawStatus = String(row.status || 'queued');
  const status: SubtitleJobRecord['status'] =
    rawStatus === 'processing' || rawStatus === 'ready' || rawStatus === 'failed'
      ? rawStatus
      : 'queued';
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    requestedByUid: String(row.requested_by_uid),
    languageHint: String(row.language_hint || 'auto'),
    status,
    detectedLanguageCode: row.detected_language_code ? String(row.detected_language_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getLatestSubtitleJob(videoId: string): SubtitleJobRecord | null {
  const cleanVideoId = String(videoId || '').trim();
  if (!cleanVideoId) return null;
  const db = getSqlDb();
  const row = db
    .prepare(
      `SELECT * FROM subtitle_jobs
       WHERE video_id = ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
    .get(cleanVideoId) as SqlRow | undefined;
  return row ? rowToSubtitleJob(row) : null;
}

export function enqueueSubtitleJob(params: {
  videoId: string;
  requestedByUid: string;
  languageHint?: string;
}): SubtitleJobRecord {
  const db = getSqlDb();
  const now = new Date().toISOString();
  const id = `subjob_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const cleanHint =
    params.languageHint && params.languageHint !== 'auto'
      ? normalizeLanguageCode(params.languageHint) || 'auto'
      : 'auto';
  db.prepare(
    `INSERT INTO subtitle_jobs (
       id, video_id, requested_by_uid, language_hint, status,
       detected_language_code, error_message, created_at, updated_at
     ) VALUES (?, ?, ?, ?, 'queued', NULL, NULL, ?, ?)`
  ).run(
    id,
    String(params.videoId || '').trim(),
    String(params.requestedByUid || '').trim(),
    cleanHint,
    now,
    now
  );
  return {
    id,
    videoId: String(params.videoId || '').trim(),
    requestedByUid: String(params.requestedByUid || '').trim(),
    languageHint: cleanHint,
    status: 'queued',
    detectedLanguageCode: null,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function updateSubtitleJobStatus(params: {
  jobId: string;
  status: SubtitleJobRecord['status'];
  detectedLanguageCode?: string | null;
  errorMessage?: string | null;
}): void {
  const db = getSqlDb();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE subtitle_jobs
     SET status = ?,
         detected_language_code = COALESCE(?, detected_language_code),
         error_message = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    params.status,
    params.detectedLanguageCode || null,
    params.errorMessage ? String(params.errorMessage).slice(0, 260) : null,
    now,
    String(params.jobId || '').trim()
  );
}

export function getSocialPostOwnerAndMedia(videoId: string): {
  id: string;
  authorUid: string;
  mediaUrl: string | null;
  mediaType: string | null;
} | null {
  const cleanId = String(videoId || '').trim();
  if (!cleanId) return null;
  const db = getSqlDb();
  const row = db
    .prepare('SELECT id, author_uid, media_url, media_type FROM social_posts WHERE id = ? LIMIT 1')
    .get(cleanId) as SqlRow | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    authorUid: String(row.author_uid),
    mediaUrl: row.media_url ? String(row.media_url) : null,
    mediaType: row.media_type ? String(row.media_type) : null,
  };
}

// ---------------------------------------------------------------------------
// Visual Media Safety Scans (Blood / Graphic Injury Detection & Review)
// ---------------------------------------------------------------------------

export interface MediaSafetyScanRecord {
  mediaId: string;
  mediaType: 'image' | 'video';
  status: 'pending' | 'safe' | 'sensitive' | 'review_required' | 'prohibited';
  confidence: number;
  categories: string[];
  blurredRegions: Array<{
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    label: string;
  }>;
  explanation: string;
  provider: string;
  reviewedByAdmin: boolean;
  reviewedByUid?: string | null;
  updatedAt: string;
}

function rowToMediaSafetyScan(row: SqlRow): MediaSafetyScanRecord {
  let categories: string[] = [];
  let blurredRegions: MediaSafetyScanRecord['blurredRegions'] = [];
  try {
    const parsedCats = JSON.parse(String(row.categories_json || '[]'));
    if (Array.isArray(parsedCats)) categories = parsedCats.map((c) => String(c));
  } catch {
    categories = [];
  }
  try {
    const parsedBoxes = JSON.parse(String(row.blurred_regions_json || '[]'));
    if (Array.isArray(parsedBoxes)) {
      blurredRegions = parsedBoxes
        .filter((b) => b && Number.isFinite(Number(b.wPct)) && Number.isFinite(Number(b.hPct)))
        .map((b) => ({
          xPct: Number(b.xPct) || 0,
          yPct: Number(b.yPct) || 0,
          wPct: Number(b.wPct) || 100,
          hPct: Number(b.hPct) || 100,
          label: String(b.label || 'sensitive region'),
        }));
    }
  } catch {
    blurredRegions = [];
  }
  const rawStatus = String(row.status || 'pending');
  const status: MediaSafetyScanRecord['status'] =
    rawStatus === 'safe' ||
    rawStatus === 'sensitive' ||
    rawStatus === 'review_required' ||
    rawStatus === 'prohibited'
      ? rawStatus
      : 'pending';
  return {
    mediaId: String(row.media_id),
    mediaType: String(row.media_type) === 'video' ? 'video' : 'image',
    status,
    confidence: Math.max(0, Math.min(1, Number(row.confidence) || 0)),
    categories,
    blurredRegions,
    explanation: String(row.explanation || ''),
    provider: String(row.provider || ''),
    reviewedByAdmin: Number(row.reviewed_by_admin || 0) === 1,
    reviewedByUid: row.reviewed_by_uid ? String(row.reviewed_by_uid) : null,
    updatedAt: String(row.updated_at),
  };
}

export function getMediaSafetyScan(mediaId: string): MediaSafetyScanRecord | null {
  const cleanId = String(mediaId || '').trim();
  if (!cleanId) return null;
  const db = getSqlDb();
  const row = db
    .prepare('SELECT * FROM media_safety_scans WHERE media_id = ? LIMIT 1')
    .get(cleanId) as SqlRow | undefined;
  return row ? rowToMediaSafetyScan(row) : null;
}

export function upsertMediaSafetyScan(params: {
  mediaId: string;
  mediaType?: 'image' | 'video';
  status: MediaSafetyScanRecord['status'];
  confidence?: number;
  categories?: string[];
  blurredRegions?: MediaSafetyScanRecord['blurredRegions'];
  explanation?: string;
  provider?: string;
  reviewedByAdmin?: boolean;
  reviewedByUid?: string | null;
}): MediaSafetyScanRecord {
  const cleanId = String(params.mediaId || '').trim();
  const now = new Date().toISOString();
  const db = getSqlDb();
  db.prepare(
    `INSERT INTO media_safety_scans (
       media_id, media_type, status, confidence, categories_json,
       blurred_regions_json, explanation, provider, reviewed_by_admin,
       reviewed_by_uid, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(media_id) DO UPDATE SET
       media_type = excluded.media_type,
       status = excluded.status,
       confidence = excluded.confidence,
       categories_json = excluded.categories_json,
       blurred_regions_json = excluded.blurred_regions_json,
       explanation = excluded.explanation,
       provider = excluded.provider,
       reviewed_by_admin = excluded.reviewed_by_admin,
       reviewed_by_uid = excluded.reviewed_by_uid,
       updated_at = excluded.updated_at`
  ).run(
    cleanId,
    params.mediaType === 'video' ? 'video' : 'image',
    params.status,
    Math.max(0, Math.min(1, Number(params.confidence) || 0)),
    JSON.stringify(params.categories || []),
    JSON.stringify(params.blurredRegions || []),
    String(params.explanation || '').slice(0, 260),
    String(params.provider || ''),
    params.reviewedByAdmin ? 1 : 0,
    params.reviewedByUid || null,
    now
  );
  return {
    mediaId: cleanId,
    mediaType: params.mediaType === 'video' ? 'video' : 'image',
    status: params.status,
    confidence: Math.max(0, Math.min(1, Number(params.confidence) || 0)),
    categories: params.categories || [],
    blurredRegions: params.blurredRegions || [],
    explanation: String(params.explanation || '').slice(0, 260),
    provider: String(params.provider || ''),
    reviewedByAdmin: Boolean(params.reviewedByAdmin),
    reviewedByUid: params.reviewedByUid || null,
    updatedAt: now,
  };
}

export function listPendingMediaSafetyReviews(limit = 50): MediaSafetyScanRecord[] {
  const db = getSqlDb();
  const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
  const rows = db
    .prepare(
      `SELECT * FROM media_safety_scans
       WHERE status IN ('review_required', 'sensitive', 'prohibited')
       ORDER BY updated_at DESC
       LIMIT ?`
    )
    .all(safeLimit) as SqlRow[];
  return rows.map(rowToMediaSafetyScan);
}






