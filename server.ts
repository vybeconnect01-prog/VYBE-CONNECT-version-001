import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI } from '@google/genai';
import { getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import firebaseConfig from './firebase-applet-config.json';
import {
  buildTotpUri,
  createEncryptedBackupEnvelope,
  decryptMediaBuffer,
  deriveSubkey,
  encryptMediaBuffer,
  verifyWebAuthnAssertionSignature,
} from './server/crypto';
import { closeSqlDb, getSqlDb, getSqlDbPath } from './server/sqlDb';
import { resolvePrivateUploadsDir, resolveUploadsDir } from './server/dataDir';
import {
  buildPasswordResetEmailContent,
  buildTestEmailContent,
  buildVerificationEmailContent,
  getEmailProviderStatus,
  isValidEmailAddress,
  listEmailDeliveryLogs,
  recordEmailDeliveryLog,
  resolveAuthorizedActionUrl,
  sanitizeEmailError,
  sendTransactionalEmail,
} from './server/emailService';
import {
  applyAdminAntiBotReview,
  assessRegistrationAttempt,
  checkAndScoreInteractionRisk,
  getAntiBotAdminOverview,
  hashIpAddress,
  isAccountSuspended,
  issueVerificationChallenge,
  recordAuthLifecycleEvent,
  sanitizeDeviceId,
  verifyChallengeAnswer,
} from './server/antiBot';
import {
  enqueueVideoRenditionLadder,
  extractMonoAudioForSubtitles,
  processPrivateVideo,
  processUploadedVideo,
  resolveInsideDirectory,
  sendBufferWithByteRange,
  sendFileWithByteRange,
} from './server/videoProcessor';
import {
  VIDEO_QUALITY_SPECS,
  detectQualityTierFromDimensions,
  sanitizeVideoRenditions,
  type ConcreteVideoQualityTier,
  type VideoRendition,
} from './src/utils/videoQuality';
import {
  PROMOTE_TIERS,
  acceptCallSession,
  addLiveGameHistory,
  addModerationReport,
  addPayoutReceipt,
  adminReviewCreatorKyc,
  appendAdminAuditLog,
  auditMediaIntegrity,
  billCallHeartbeat,
  cancelUserSubscription,
  canUserAccessPrivateMedia,
  chargeVideoCallCoins,
  checkServerHandleAvailability,
  claimCreatorRewardsFromViews,
  cleanupOrphanedMediaAssets,
  clearHashedContactRegistration,
  clearSecurityVerifyFailures,
  confirmCallConsent,
  consumeDiscoverBoost,
  createCreatorShopItem,
  createCreatorWithdrawalRequest,
  createPendingPaymentTransaction,
  buildDmNotificationPreview,
  createServerDirectMessage,
  createServerDirectMessageWithStatus,
  createServerSocialPost,
  createUserNotification,
  createVipLimitRequest,
  creditVerifiedCoinPackageToServerWallet,
  deleteAndAnonymizeUserAccount,
  deleteGiftCategory,
  deleteUserPushToken,
  disableUserTotp2fa,
  enableUserTotp2fa,
  endCallSession,
  ensureServerWallet,
  exportUserPrivacySnapshot,
  findMediaAssetByHash,
  formatAdminFinancialReportCsv,
  getAdminFinancialReport,
  getAdminFinancialSummary,
  getAdminPremiumOverview,
  getAdminStorageSummary,
  getBiometricProfileRecord,
  getCallRatesSummary,
  getCallSessionById,
  getCreatorEarningsDashboardData,
  getCreatorEarningsSummary,
  getCreatorGiftDashboard,
  getCreatorRealAnalytics,
  getEconomyConfig,
  getFriendsOverview,
  getGiftLeaderboard,
  getMediaAssetById,
  getMediaAssetByPlaybackUrl,
  getMonetizationOverview,
  getMusicCreatorDashboard,
  getPaymentTransactionByGatewayOrderId,
  getPaymentTransactionByReference,
  getPayoutReceiptByRefOrId,
  getPremiumPlanConfig,
  getPrivateMediaFile,
  getPublicBiometricStatus,
  getPublicPremiumPlanConfig,
  getPublicVerificationRegistry,
  getAdminImpersonationOverview,
  reviewImpersonationAccount,
  submitImpersonationReport,
  getResolvedGiftCatalogue,
  getServerCreatorProfile,
  getServerFollowStats,
  getServerSocialPostById,
  getStoredSoundDetail,
  getStoredSoundFileInfo,
  getUnreadNotificationCountForUid,
  deleteUserNotifications,
  getUserAccountByHandle,
  getUserAccountByUid,
  getUserE2eePublicKeyBundle,
  getUserPresenceRecord,
  getUserPremiumState,
  getUsersPresenceMap,
  getWebhookLogs,
  hasVerifiedPaystackRef,
  hashSecurityPin,
  incrementStoredSoundUses,
  insertWalletTransaction,
  interactServerSocialPost,
  toggleServerCommentLike,
  editServerSocialComment,
  deleteServerSocialComment,
  listServerSocialCommentsPaginated,
  isSecurityAccountLocked,
  listAdminAuditLogs,
  listAdminWithdrawalsOverview,
  deleteServerDirectMessageThread,
  isUserParticipantInThread,
  listAllServerDirectMessagesForUser,
  listCoinPackages,
  listGiftCategories,
  listGiftTransactionsForUser,
  listLiveGameHistory,
  listMaskedAdminUsers,
  listModerationReports,
  listPayoutReceiptsForUid,
  listRecentProfileVisitorsForOwner,
  countServerSocialPostsForViewer,
  listServerSocialPosts,
  listServerSocialPostsForViewer,
  listServerUserAccounts,
  listStoredPlatformSounds,
  listUserCallSessions,
  listUserNotificationsForUid,
  listUserPaymentTransactions,
  listUserPushTokensForUid,
  listUserWalletLedger,
  listUserWalletTransactions,
  listVipLimitRequests,
  markConversationMessagesRead,
  markDirectMessagesDelivered,
  markPaymentTransactionStatus,
  markPremiumNotificationsRead,
  markUserNotificationsRead,
  matchHashedContacts,
  moderateStoredSound,
  promoteVideoPost,
  purchaseCreatorShopItem,
  readMediaBlobMirror,
  reconcilePaymentCreditReversal,
  recordMediaStorageEvent,
  recordProfileVisit,
  recordSecurityVerifyFailure,
  recordStoredSoundPlay,
  recoverMediaReference,
  refreshSocialPostMediaUrl,
  refundSubscriptionTransaction,
  registerPrivateMediaFile,
  removeFriendOrCancelRequest,
  repairRecoverableMedia,
  reportStoredSoundCopyright,
  resetAllVolatileOnlinePresence,
  resolvePublicVybeUser,
  respondToFriendRequest,
  normalizeSubscriptionPlanId,
  restoreUserSubscription,
  scheduleMembershipDowngrade,
  reverseGiftTransactionsForWithdrawal,
  reviewPendingDepositTransaction,
  reviewVipLimitRequest,
  saveMediaBlobMirror,
  saveUploadedPhoneSound,
  searchPublicVybeUsers,
  searchVybeUsers,
  provisionOfficialDemoVc,
  sendAuthoritativeGift,
  sendFriendRequest,
  setCoinPackages,
  updateMediaRenditions,
  upsertMediaAsset,
  setUserAccountStatus,
  setUserAgeVerified,
  setUserVerifiedByAdmin,
  setupUserTotp2fa,
  startCallSession,
  submitBrandCampaignDeal,
  submitCreatorKycVerification,
  subscribeCreatorFanClub,
  toggleServerFollow,
  toggleStoredSoundSave,
  transitionWithdrawalStatus,
  updateEconomyConfig,
  updateModerationReportStatus,
  updatePayoutReceiptStatus,
  updatePremiumPlanConfig,
  upsertDiagnosticIssues,
  resolveDiagnosticIssueByFingerprint,
  runSafeDiagnosticMaintenance,
  getAdminDiagnosticsOverview,
  updatePremiumPreferences,
  updateStoredSoundMetadata,
  upsertBiometricProfileRecord,
  upsertGiftCatalogOverride,
  upsertGiftCategory,
  upsertServerUserAccount,
  upsertUserE2eeKeyBundle,
  upsertUserPresenceState,
  upsertUserPushToken,
  adminVerifyCreatorPayoutMethod,
  getCreatorSavedPayoutMethod,
  getWithdrawalPolicyBounds,
  retryFailedCreatorWithdrawal,
  upsertCreatorSavedPayoutMethod,
  verifyAndCreditPaymentTransaction,
  verifyLedgerAndAuditIntegrity,
  verifySecurityPinHash,
  verifyUserTotpOrRecovery,
  getCachedTranslation,
  saveCachedTranslation,
  listVideoSubtitleTracks,
  getVideoSubtitleTrack,
  upsertVideoSubtitleTrack,
  getLatestSubtitleJob,
  enqueueSubtitleJob,
  updateSubtitleJobStatus,
  getSocialPostOwnerAndMedia,
  type DirectMessageStatusUpdate,
  type DirectMessageType,
  type ServerDirectMessageRecord,
  type ServerUserNotificationRecord,
} from './server/store';
import {
  isMonthlyPayoutDueWindow,
  runMonthlyAutomatedPayoutCycle,
  type MonthlyPayoutSchedulerDeps,
} from './server/payoutScheduler';
import {
  fetchPaystackKenyaBanks,
  getPaystackSecretKey,
  getSafeAppOrigin,
  initializePaystackCheckout,
  initiatePaystackWithdrawalTransfer,
  inspectPaystackSecretKey,
  isPaystackAnyKeyValue,
  isPaystackTransfersEnabled,
  normalizeKenyanMpesaPhone,
  processPaystackWebhook,
  verifyAndSettlePaystackReference,
  verifyPaystackTransferStatus,
} from './server/paystack';
import {
  captureAndSettlePayPalOrder,
  createPayPalCheckoutOrder,
  diagnosePayPalGatewayHealth,
  initiatePayPalPayout,
  inspectPayPalConfig,
  isPayPalPayoutsEnabled,
  processPayPalWebhook,
  verifyPayPalPayoutBatch,
} from './server/paypal';
import {
  inspectGooglePlayConfig,
  verifyGooglePlaySubscriptionPurchase,
} from './server/playBilling';
import {
  clearWatchHistory,
  deleteWatchHistoryEntry,
  getAdminDiscoveryAnalytics,
  getDiscoverCreators,
  getDiscoveryPreferences,
  getMatchRecommendations,
  getMusicRecommendations,
  invalidateUserRecommendationCache,
  listUserFeedback,
  listWatchHistory,
  rankForYouFeed,
  recordRecommendationEvent,
  recordUserSearchQuery,
  recordWatchHistoryEntry,
  removeContentFeedback,
  resetUserRecommendations,
  submitContentFeedback,
  updateDiscoveryPreferences,
} from './server/recommendationEngine';
import { COIN_PACKAGES } from './src/data/giftCatalogue';
import {
  MEMBERSHIP_TIER_DEFINITIONS,
  REGIONAL_DISPLAY_PRICES,
  SUPPORTED_DISPLAY_CURRENCIES,
  buildOfficialVybePlusPlans,
} from './src/data/premiumConfig';
import { TRENDING_HASHTAGS } from './src/data/trendingHashtags';
import {
  getLanguageEntry,
  normalizeLanguageCode,
} from './src/data/languageCatalogue';
import {
  cuesToWebVtt,
  parseSubtitles,
} from './src/utils/subtitles';
import {
  getLanguageCatalogueWithCapabilities,
  getSpeechToTextProvider,
  getTranslationProvider,
  translateTextDeduplicated,
} from './server/translationService';
import {
  AdminFinancialRangePreset,
  CallMode,
  CoinPackage,
  DiscoveryFeedbackAction,
  DiscoveryFeedbackTargetType,
  EconomyConfig,
  GiftFundingSource,
  GiftTier,
  PremiumUserPreferences,
  RecommendationEventType,
  RecommendationSurface,
  TrendingHashtag,
  WithdrawalChannel,
  WithdrawalChannelDetails,
} from './src/types/vybe';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

const adminAuth = getAuth();
const ADMIN_EMAIL = 'vybeconnect01@gmail.com';

let testTokenVerifierOverride: ((token: string) => Promise<DecodedIdToken>) | null = null;

async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken> {
  if (process.env.NODE_ENV === 'test' && testTokenVerifierOverride) {
    return testTokenVerifierOverride(token);
  }
  return adminAuth.verifyIdToken(token);
}

interface AuthenticatedRequest extends Request {
  authUser?: DecodedIdToken;
}

function getDynamicSubscriptionCatalog() {
  const planConfig = getPremiumPlanConfig();
  const kesPerUsd = Math.max(1, getEconomyConfig().kesPerUsd || 130);
  return buildOfficialVybePlusPlans(planConfig, kesPerUsd);
}

// Simple sliding-window API rate limiter
const apiRateMap = new Map<string, number[]>();
function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const history = (apiRateMap.get(key) ?? []).filter((t) => now - t < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment before trying again.',
      });
      return;
    }
    history.push(now);
    apiRateMap.set(key, history);
    next();
  };
}

// Automated live chat / comment safety filter
const BLOCKED_TERMS_RE =
  /\b(free\s*crypto\s*giveaway|send\s*otp|verify\s*mpesa\s*pin|t\.me\/[a-z0-9_]+scam|bit\.ly\/[a-z0-9]+|kill\s*yourself|kys)\b/i;

function checkSafetyFilter(text: string): { allowed: boolean; reason?: string } {
  const cleaned = text.trim();
  if (!cleaned) return { allowed: false, reason: 'Message cannot be empty.' };
  if (cleaned.length > 500) {
    return { allowed: false, reason: 'Message exceeds 500 characters.' };
  }
  if (BLOCKED_TERMS_RE.test(cleaned)) {
    return {
      allowed: false,
      reason: 'Message held by VYBE Safety Filter (phishing or abusive content).',
    };
  }
  return { allowed: true };
}

const SUSPENDED_ALLOWED_PATHS = new Set([
  '/api/economy/wallet',
  '/api/account/privacy-export',
  '/api/security/challenge',
  '/api/security/challenge/verify',
  '/api/auth/login-event',
]);

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication token required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    const decoded = await verifyFirebaseIdToken(token);
    req.authUser = decoded;
    if (
      !isVerifiedAdmin(decoded) &&
      !SUSPENDED_ALLOWED_PATHS.has(req.path) &&
      !req.path.startsWith('/api/admin/') &&
      isAccountSuspended(decoded.uid)
    ) {
      res.status(403).json({
        code: 'ACCOUNT_SUSPENDED',
        error: 'Your account is currently suspended pending safety review.',
      });
      return;
    }
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

function isVerifiedAdmin(decoded?: DecodedIdToken): boolean {
  return (
    Boolean(decoded?.email_verified) &&
    decoded?.email?.toLowerCase() === ADMIN_EMAIL
  );
}

function requireAdminStepUp(req: AuthenticatedRequest, res: Response): boolean {
  const uid = req.authUser?.uid;
  if (!uid || !isVerifiedAdmin(req.authUser)) {
    res.status(403).json({ error: 'Admin privileges required.' });
    return false;
  }
  const proofHeader = req.header('X-Biometric-Proof');
  const bioStatus = getPublicBiometricStatus(uid);
  if (proofHeader && verifyBiometricProofToken(proofHeader, uid, 'manage')) {
    return true;
  }
  const authTimeSec = Number(req.authUser?.auth_time ?? 0);
  const nowSec = Math.floor(Date.now() / 1000);
  const recentSession = authTimeSec > 0 && nowSec - authTimeSec <= 1800;
  if (!bioStatus.enabled && recentSession) {
    return true;
  }
  if (bioStatus.enabled && bioStatus.totpEnabled) {
    res.status(403).json({
      code: 'BIOMETRIC_REQUIRED',
      error: 'Step-up 2FA or passkey confirmation required for sensitive admin operation.',
    });
    return false;
  }
  if (recentSession) {
    return true;
  }
  res.status(403).json({
    code: 'STEP_UP_REQUIRED',
    error: 'Admin session is older than 30 minutes. Re-authenticate or verify 2FA/passkey to continue.',
  });
  return false;
}

async function resolveOptionalAuthUid(req: Request): Promise<string | undefined> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  try {
    const decoded = await verifyFirebaseIdToken(header.slice('Bearer '.length).trim());
    return decoded.uid;
  } catch {
    return undefined;
  }
}

function getGeminiAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Check the Settings > Secrets panel.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

type BiometricPurpose = 'enroll' | 'login' | 'deposit' | 'withdrawal' | 'manage';

const BIOMETRIC_PROOF_SECRET =
  process.env.BIOMETRIC_PROOF_SECRET?.trim() ||
  deriveSubkey('vybe-biometric-proof-v1').toString('hex');

const biometricChallenges = new Map<
  string,
  { challenge: string; uid: string; purpose: BiometricPurpose; expiresAt: number }
>();

function issueBiometricProofToken(uid: string, purpose: BiometricPurpose): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid,
      purpose,
      exp: Date.now() + 3 * 60 * 1000,
      nonce: crypto.randomBytes(12).toString('hex'),
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', BIOMETRIC_PROOF_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyBiometricProofToken(
  token: string | undefined,
  uid: string,
  expectedPurpose: BiometricPurpose
): boolean {
  if (!token || !token.includes('.')) return false;
  const [payloadB64, sigB64] = token.split('.', 2);
  if (!payloadB64 || !sigB64) return false;
  const expectedSig = crypto
    .createHmac('sha256', BIOMETRIC_PROOF_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sigB64, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: string;
      purpose?: string;
      exp?: number;
    };
    return (
      parsed.uid === uid &&
      parsed.purpose === expectedPurpose &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    );
  } catch {
    return false;
  }
}

function checkBiometricEnforcement(
  uid: string,
  purpose: 'deposit' | 'withdrawal',
  proofHeader: string | undefined
): { ok: true } | { ok: false; error: string } {
  const status = getPublicBiometricStatus(uid);
  if (!status.enabled) return { ok: true };
  if (purpose === 'deposit' && !status.protectDeposit) return { ok: true };
  if (purpose === 'withdrawal' && !status.protectWithdrawal) return { ok: true };
  if (verifyBiometricProofToken(proofHeader, uid, purpose)) return { ok: true };
  return {
    ok: false,
    error: `Biometric security verification required to authorize this ${purpose}.`,
  };
}

export interface StartServerOptions {
  port?: number;
  host?: string;
  skipStatic?: boolean;
  verifyIdTokenOverride?: (token: string) => Promise<DecodedIdToken>;
  presenceTtlMs?: number;
  presenceReapIntervalMs?: number;
}

export async function startServer(options?: StartServerOptions) {
  if (process.env.NODE_ENV === 'test' && options?.verifyIdTokenOverride) {
    testTokenVerifierOverride = options.verifyIdTokenOverride;
  } else if (!options?.verifyIdTokenOverride) {
    testTokenVerifierOverride = null;
  }

  resetAllVolatileOnlinePresence();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').toLowerCase();
    const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    if (
      process.env.NODE_ENV === 'production' &&
      forwardedProto === 'http' &&
      !isLocalHost &&
      req.path !== '/api/health'
    ) {
      res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
      return;
    }
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    res.setHeader(
      'Content-Security-Policy-Report-Only',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com https://js.paystack.co https://www.paypal.com https://www.sandbox.paypal.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https://*.firebasestorage.app https://firebasestorage.googleapis.com https://*.googleusercontent.com https://lh3.googleusercontent.com https://www.paypalobjects.com https://*.gstatic.com",
        "media-src 'self' blob: data: https://*.firebasestorage.app https://firebasestorage.googleapis.com",
        "connect-src 'self' wss: ws: https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://*.firebasestorage.app https://firebasestorage.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://api.paystack.co https://api-m.paypal.com https://api-m.sandbox.paypal.com https://www.paypal.com https://www.sandbox.paypal.com https://gen-lang-client-0003053036.firebaseapp.com",
        "frame-src 'self' https://gen-lang-client-0003053036.firebaseapp.com https://accounts.google.com https://checkout.paystack.com https://www.paypal.com https://www.sandbox.paypal.com",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self' https://checkout.paystack.com https://www.paypal.com https://www.sandbox.paypal.com",
        "frame-ancestors 'self'",
      ].join('; ')
    );
    next();
  });
  const server = http.createServer(app);
  const envPort = Number.parseInt(String(process.env.PORT || ''), 10);
  const PORT = typeof options?.port === 'number' ? options.port : Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;

  // Paystack Webhook (Must read raw body BEFORE express.json() for HMAC-SHA512 verification)
  app.post(
    '/api/payments/paystack/webhook',
    express.raw({ type: 'application/json', limit: '1mb' }),
    (req: Request, res: Response) => {
      const result = processPaystackWebhook({
        signature: req.headers['x-paystack-signature'],
        rawBody: req.body,
      });
      res.status(result.httpStatus).type('application/json').json(result.body);
    }
  );

  // PayPal Webhook (Must read raw body BEFORE express.json() for signature verification)
  app.post(
    '/api/payments/paypal/webhook',
    express.raw({ type: 'application/json', limit: '1mb' }),
    async (req: Request, res: Response) => {
      const result = await processPayPalWebhook({
        headers: req.headers as Record<string, string | string[] | undefined>,
        rawBody: req.body,
      });
      res.status(result.httpStatus).type('application/json').json(result.body);
    }
  );

  let dispatchDirectMessageWs: ((msg: ServerDirectMessageRecord) => void) | null = null;
  let dispatchMessageStatusWs: ((updates: DirectMessageStatusUpdate[]) => void) | null = null;
  let dispatchUserNotificationWs:
    | ((uid: string, notification: ServerUserNotificationRecord, unreadTotal: number) => void)
    | null = null;
  let dispatchNotificationsReadWs:
    | ((uid: string, payload: { threadId?: string; updatedIds: string[]; unreadTotal: number; all?: boolean }) => void)
    | null = null;
  let dispatchCallEventWs:
    | ((targetUid: string, event: { type: string; callId?: string; payload?: Record<string, unknown> }) => number)
    | null = null;
  let touchPresenceHeartbeat:
    | ((uid: string, sessionId: string, ws?: WebSocket, invisibleOverride?: boolean) => { online: boolean; invisible: boolean; activeSessions: number; lastSeenAt: string })
    | null = null;
  let dropPresenceSession:
    | ((uid: string, sessionId?: string) => { online: boolean; invisible: boolean; activeSessions: number; lastSeenAt: string })
    | null = null;

  function buildRtcIceConfiguration(uid: string): {
    iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }>;
    turnConfigured: boolean;
    authMode: 'ephemeral_hmac' | 'static_env' | 'stun_only';
    ttlSeconds: number;
  } {
    const parseUrlList = (raw: string | undefined, allowedSchemes: string[]): string[] => {
      if (!raw) return [];
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => {
          if (!s) return false;
          const lower = s.toLowerCase();
          return allowedSchemes.some((scheme) => lower.startsWith(`${scheme}:`));
        });
    };

    const stunUrls = parseUrlList(
      process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302',
      ['stun', 'stuns']
    );
    const turnUrls = parseUrlList(process.env.TURN_URLS, ['turn', 'turns']);
    const turnSecret = (process.env.TURN_STATIC_AUTH_SECRET || '').trim();
    const turnUsername = (process.env.TURN_USERNAME || '').trim();
    const turnCredential = (process.env.TURN_CREDENTIAL || '').trim();
    const rawTtl = Number(process.env.TURN_CREDENTIAL_TTL_SECONDS || 3600);
    const ttlSeconds = Number.isFinite(rawTtl)
      ? Math.max(60, Math.min(86_400, Math.floor(rawTtl)))
      : 3600;

    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [];
    if (stunUrls.length > 0) {
      iceServers.push({ urls: stunUrls });
    }

    if (turnUrls.length > 0 && turnSecret) {
      // RFC / coturn REST API ephemeral HMAC-SHA1 credential scoped to expiry and anonymized user hash
      const expiryUnix = Math.floor(Date.now() / 1000) + ttlSeconds;
      const userTag = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 12);
      const username = `${expiryUnix}:${userTag}`;
      const credential = crypto.createHmac('sha1', turnSecret).update(username).digest('base64');
      iceServers.push({ urls: turnUrls, username, credential });
      return { iceServers, turnConfigured: true, authMode: 'ephemeral_hmac', ttlSeconds };
    }

    if (turnUrls.length > 0 && turnUsername && turnCredential) {
      iceServers.push({ urls: turnUrls, username: turnUsername, credential: turnCredential });
      return { iceServers, turnConfigured: true, authMode: 'static_env', ttlSeconds };
    }

    return { iceServers, turnConfigured: false, authMode: 'stun_only', ttlSeconds };
  }

  async function dispatchFcmPushToUid(
    recipientUid: string,
    notification: ServerUserNotificationRecord,
    unreadTotal: number
  ): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    const tokens = listUserPushTokensForUid(recipientUid);
    if (tokens.length === 0) return;
    try {
      const messaging = getMessaging();
      const result = await messaging.sendEachForMulticast({
        tokens,
        notification: {
          title: notification.title,
          body: notification.body,
        },
        data: {
          kind: notification.kind,
          category: notification.category || notification.kind,
          notificationId: notification.id,
          eventKey: notification.eventKey || '',
          threadId: notification.threadId || '',
          sourceMessageId: notification.sourceMessageId || '',
          entityType: notification.entityType || '',
          entityId: notification.entityId || '',
          deepLink: notification.deepLink || '',
          senderHandle: notification.senderHandle || '',
          senderName: notification.senderName || '',
          senderAvatarUrl: notification.senderAvatarUrl || '',
          unreadTotal: String(unreadTotal),
        },
      });
      result.responses.forEach((resp, idx) => {
        if (!resp.success) {
          const code = resp.error?.code || '';
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            deleteUserPushToken({ uid: recipientUid, token: tokens[idx] });
          }
        }
      });
    } catch {
      // FCM push is best-effort alongside WebSocket & browser Notification alerts
    }
  }

  /**
   * Single trusted backend notification dispatcher.
   * Persists idempotently, respects blocks/self-guards, pushes over WebSocket,
   * and triggers best-effort FCM push notifications.
   */
  function notifyUserEvent(input: Parameters<typeof createUserNotification>[0]) {
    try {
      const { notification, created } = createUserNotification(input);
      if (created && notification) {
        const unreadTotal = getUnreadNotificationCountForUid(notification.uid);
        dispatchUserNotificationWs?.(notification.uid, notification, unreadTotal);
        void dispatchFcmPushToUid(notification.uid, notification, unreadTotal);
      }
      return { notification, created };
    } catch (err) {
      console.error(
        '[Notifications][DispatchError]',
        err instanceof Error ? err.message : err
      );
      return { notification: null, created: false };
    }
  }

  function extractMentionHandles(text: string): string[] {
    if (!text) return [];
    const matches = text.match(/@([a-zA-Z0-9_.]{2,32})/g) || [];
    return Array.from(new Set(matches.map((m) => m.toLowerCase()))).slice(0, 8);
  }

  const roomHostUid = new Map<string, string>();
  const uploadsDir = resolveUploadsDir();
  const uploadOriginalsDir = path.resolve(uploadsDir, 'originals');
  const uploadThumbsDir = path.resolve(uploadsDir, 'thumbs');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(uploadOriginalsDir, { recursive: true });
  fs.mkdirSync(uploadThumbsDir, { recursive: true });

  const privateUploadsDir = resolvePrivateUploadsDir();
  fs.mkdirSync(privateUploadsDir, { recursive: true, mode: 0o700 });

  const ATTACHMENT_DOWNLOAD_EXTS = new Set([
    '.zip',
    '.doc',
    '.docx',
    '.xls',
    '.xlsx',
    '.ppt',
    '.pptx',
    '.txt',
    '.csv',
  ]);

  const VIDEO_UPLOAD_EXTS = new Set([
    '.mp4',
    '.m4v',
    '.mov',
    '.webm',
    '.mkv',
    '.3gp',
    '.3g2',
    '.ogv',
    '.avi',
    '.ts',
    '.mpeg',
    '.mpg',
  ]);

  const MIME_EXT_MAP: Record<string, string> = {
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'video/x-m4v': '.m4v',
    'video/3gpp': '.3gp',
    'video/3gpp2': '.3g2',
    'video/x-matroska': '.mkv',
    'video/ogg': '.ogv',
    'video/x-msvideo': '.avi',
    'video/mp2t': '.ts',
    'video/mpeg': '.mpeg',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/heic': '.heic',
    'image/heif': '.heif',
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/wav': '.wav',
    'audio/x-wav': '.wav',
    'audio/mp4': '.m4a',
    'audio/x-m4a': '.m4a',
    'audio/aac': '.aac',
    'audio/ogg': '.ogg',
    'audio/opus': '.opus',
    'audio/flac': '.flac',
    'audio/webm': '.webm',
    'application/pdf': '.pdf',
    'text/plain': '.txt',
    'text/csv': '.csv',
    'application/msword': '.doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.ms-excel': '.xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
    'application/vnd.ms-powerpoint': '.ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
    'application/zip': '.zip',
    'application/x-zip-compressed': '.zip',
    'model/gltf-binary': '.glb',
    'model/gltf+json': '.gltf',
  };

  const BLOCKED_UPLOAD_EXTS = new Set([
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

  const EXT_MIME_MAP: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.m4v': 'video/x-m4v',
    '.3gp': 'video/3gpp',
    '.3g2': 'video/3gpp2',
    '.mkv': 'video/x-matroska',
    '.ogv': 'video/ogg',
    '.avi': 'video/x-msvideo',
    '.ts': 'video/mp2t',
    '.mpeg': 'video/mpeg',
    '.mpg': 'video/mpeg',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.oga': 'audio/ogg',
    '.opus': 'audio/opus',
    '.flac': 'audio/flac',
    '.weba': 'audio/webm',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.csv': 'text/csv',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.zip': 'application/zip',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
  };

  const PRIVATE_STREAM_TOKEN_TTL_MS = 15 * 60 * 1000;

  const signPrivateStreamToken = (fileId: string, uid: string): { token: string; expiresAt: number } => {
    const expiresAt = Date.now() + PRIVATE_STREAM_TOKEN_TTL_MS;
    const payload = Buffer.from(JSON.stringify({ f: fileId, u: uid, e: expiresAt }), 'utf8').toString('base64url');
    const key = deriveSubkey('vybe-private-stream-token-v1');
    const sig = crypto.createHmac('sha256', key).update(payload, 'utf8').digest('base64url');
    return { token: `${payload}.${sig}`, expiresAt };
  };

  const verifyPrivateStreamToken = (token: string, expectedFileId: string): { uid: string; fileId: string } | null => {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    if (!payload || !sig) return null;
    const key = deriveSubkey('vybe-private-stream-token-v1');
    const expectedSig = crypto.createHmac('sha256', key).update(payload, 'utf8').digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        f?: string;
        u?: string;
        e?: number;
      };
      if (!decoded.f || !decoded.u || typeof decoded.e !== 'number') return null;
      if (decoded.f !== expectedFileId) return null;
      if (Date.now() > decoded.e) return null;
      return { uid: decoded.u, fileId: decoded.f };
    } catch {
      return null;
    }
  };

  const ensurePublicUploadExistsOrRestore = (relativeUnderUploads: string): string | null => {
    const cleanRel = relativeUnderUploads.replace(/^\/+/, '');
    if (!cleanRel || cleanRel.includes('..') || cleanRel.startsWith('.tmp/') || cleanRel === '.tmp') {
      return null;
    }
    const segments = cleanRel.split('/').filter(Boolean);
    if (segments.length === 0 || segments.length > 3) return null;
    if (segments.length === 2 && segments[0] !== 'thumbs' && segments[0] !== 'originals') {
      return null;
    }
    if (segments.length === 3) {
      if (
        segments[0] !== 'renditions' ||
        !/^[a-zA-Z0-9_-]{1,80}$/.test(segments[1]) ||
        !/^(360p|480p|720p|1080p|1440p|2160p)\.mp4$/.test(segments[2])
      ) {
        return null;
      }
    }
    const fullPath = resolveInsideDirectory(uploadsDir, ...segments);
    if (!fullPath) return null;
    if (fs.existsSync(fullPath)) {
      try {
        if (fs.statSync(fullPath).isFile() && fs.statSync(fullPath).size > 0) {
          return fullPath;
        }
      } catch {
        return null;
      }
    }
    const mirrorKey = `uploads/${segments.join('/')}`;
    const mirror = readMediaBlobMirror(mirrorKey);
    if (mirror && mirror.data.length > 0) {
      try {
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, mirror.data);
        return fullPath;
      } catch {
        return null;
      }
    }
    return null;
  };

  const ensurePrivateUploadBytesOrRestore = (storageFilename: string): Buffer | null => {
    const safeName = path.basename(storageFilename);
    if (!safeName) return null;
    const fullPath = resolveInsideDirectory(privateUploadsDir, safeName);
    if (!fullPath) return null;
    if (fs.existsSync(fullPath)) {
      try {
        const buf = fs.readFileSync(fullPath);
        if (buf.length > 0) return buf;
      } catch {
        // Fall through to SQLite durability mirror
      }
    }
    const mirror = readMediaBlobMirror(`private-uploads/${safeName}`);
    if (mirror && mirror.data.length > 0) {
      try {
        fs.mkdirSync(privateUploadsDir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(fullPath, mirror.data, { mode: 0o600 });
      } catch {
        // Still return decrypted-ready bytes even if disk re-materialization fails
      }
      return mirror.data;
    }
    return null;
  };

  const handleServePublicUpload = (req: Request, res: Response) => {
    let reqRel = '';
    try {
      reqRel = decodeURIComponent(String(req.path || '')).replace(/^\/+/, '');
    } catch {
      res.status(400).json({ error: 'Malformed media URL encoding.' });
      return;
    }
    const fullPath = ensurePublicUploadExistsOrRestore(reqRel);
    if (!fullPath) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).json({ error: 'Media file not found in persistent storage.' });
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = EXT_MIME_MAP[ext] || 'application/octet-stream';
    const extraHeaders: Record<string, string> = {
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'public, max-age=604800, immutable',
    };
    if (ATTACHMENT_DOWNLOAD_EXTS.has(ext)) {
      extraHeaders['Content-Disposition'] = 'attachment';
    }
    if (req.method === 'GET') {
      try {
        const sizeBytes = fs.statSync(fullPath).size;
        recordMediaStorageEvent({
          eventType: 'byte_range_served',
          category: 'public_upload',
          provider: 'vybe_persistent_server',
          bytes: Math.min(sizeBytes, 4 * 1024 * 1024),
        });
      } catch {
        // non-fatal telemetry
      }
    }
    sendFileWithByteRange(req, res, fullPath, contentType, extraHeaders);
  };

  // Serve uploaded media with RFC 7233 byte-range streaming and self-healing mirror.
  // Terminates strictly with JSON 404 so missing media NEVER falls through to Vite SPA index.html.
  app.use('/uploads', (req: Request, res: Response) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      handleServePublicUpload(req, res);
      return;
    }
    res.status(405).json({ error: 'Method not allowed for media assets.' });
  });

  const MAX_NON_VIDEO_UPLOAD_BYTES = 25 * 1024 * 1024;
  const MAX_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024;

  app.post(
    '/api/media/upload',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    express.raw({
      type: (req) => {
        const ct = String(req.headers['content-type'] || '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        return Boolean(ct) && !ct.startsWith('multipart/');
      },
      limit: '100mb',
    }),
    (err: unknown, _req: Request, res: Response, next: NextFunction) => {
      if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
        res.status(413).json({ error: 'File exceeds the 100 MB maximum video upload limit.' });
        return;
      }
      next(err);
    },
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required to upload media.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Non-empty binary media payload is required.' });
        return;
      }

      const contentType = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (
        contentType === 'image/svg+xml' ||
        contentType === 'text/html' ||
        contentType === 'application/javascript' ||
        contentType === 'text/javascript'
      ) {
        res.status(415).json({ error: `Unsupported or unsafe file MIME type (${contentType}).` });
        return;
      }

      const displayFileName = path
        .basename(String(req.headers['x-file-name'] || 'vybe_media'))
        .replace(/[^\w.\-() ]+/g, '_')
        .slice(0, 140);
      const rawName = displayFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const extFromName = path.extname(rawName).toLowerCase();
      if (extFromName && BLOCKED_UPLOAD_EXTS.has(extFromName)) {
        res.status(415).json({ error: `File extension ${extFromName} is not permitted.` });
        return;
      }

      const allowedExts = new Set(Object.keys(EXT_MIME_MAP));
      const ext =
        (extFromName === '.glb' || extFromName === '.gltf' ? extFromName : null) ||
        (extFromName && allowedExts.has(extFromName) ? extFromName : null) ||
        MIME_EXT_MAP[contentType] ||
        null;

      if (!ext) {
        res.status(415).json({
          error:
            'Unsupported file format. Supported: JPG, PNG, WebP, MP4, WebM, MOV, MKV, 3GP, MP3/M4A/OGG, PDF, Office docs, TXT, CSV, ZIP, or GLB/GLTF.',
        });
        return;
      }

      const isPrivate =
        String(req.headers['x-media-visibility'] || '').trim().toLowerCase() === 'private';
      const isClientE2ee =
        String(req.headers['x-e2ee-encrypted'] || '').trim().toLowerCase() === 'true' ||
        String(req.headers['x-e2ee-encrypted'] || '').trim() === '1';

      const isVideoUpload =
        !isClientE2ee &&
        ((contentType.startsWith('video/') && !contentType.startsWith('audio/')) ||
          (VIDEO_UPLOAD_EXTS.has(ext) && !contentType.startsWith('audio/')));

      if (isVideoUpload && req.body.length > MAX_VIDEO_UPLOAD_BYTES) {
        res.status(413).json({ error: 'Video exceeds the 100 MB maximum upload limit.' });
        return;
      }
      if (!isVideoUpload && req.body.length > MAX_NON_VIDEO_UPLOAD_BYTES) {
        res.status(413).json({ error: 'File exceeds the 25 MB maximum upload limit.' });
        return;
      }

      if (ext === '.glb' && !isClientE2ee) {
        if (req.body.length < 12 || req.body.subarray(0, 4).toString('ascii') !== 'glTF') {
          res.status(400).json({ error: 'Invalid GLB binary header (expected glTF magic bytes).' });
          return;
        }
      } else if (ext === '.gltf' && !isClientE2ee) {
        try {
          const parsedGltf = JSON.parse(req.body.toString('utf8')) as { asset?: unknown };
          if (!parsedGltf || typeof parsedGltf !== 'object' || !parsedGltf.asset) {
            res.status(400).json({ error: 'Invalid glTF JSON asset definition.' });
            return;
          }
        } catch {
          res.status(400).json({ error: 'Malformed glTF JSON payload.' });
          return;
        }
      }

      const visibility: 'public' | 'private' = isPrivate ? 'private' : 'public';
      const sha256 = crypto.createHash('sha256').update(req.body).digest('hex');

      // Per-owner upload deduplication (skip when E2EE chat envelope requires distinct file metadata)
      if (!isClientE2ee) {
        const existingAsset = findMediaAssetByHash(uid, sha256, visibility);
        if (existingAsset) {
          const backingPresent =
            visibility === 'public'
              ? Boolean(ensurePublicUploadExistsOrRestore(existingAsset.storagePath.replace(/^uploads\//, '')))
              : Boolean(ensurePrivateUploadBytesOrRestore(path.basename(existingAsset.storagePath)));
          if (backingPresent) {
            let signedStreamUrl: string | undefined;
            if (visibility === 'private') {
              const fid = existingAsset.playbackUrl.replace(/^\/api\/media\/private\//, '');
              if (fid) {
                const signed = signPrivateStreamToken(fid, uid);
                signedStreamUrl = `/api/media/private/${fid}?st=${encodeURIComponent(signed.token)}`;
              }
            }
            res.status(200).json({
              mediaId: existingAsset.id,
              url: existingAsset.playbackUrl,
              verifiedPlaybackUrl: signedStreamUrl || existingAsset.playbackUrl,
              storagePath: existingAsset.storagePath,
              originalStoragePath: existingAsset.originalStoragePath,
              posterUrl: existingAsset.thumbnailUrl,
              fileName: displayFileName || existingAsset.originalName,
              mimeType: existingAsset.mimeType,
              contentType: existingAsset.mimeType,
              sizeBytes: existingAsset.sizeBytes,
              durationSec: existingAsset.durationSec,
              width: existingAsset.width,
              height: existingAsset.height,
              sourceWidth: existingAsset.sourceWidth ?? existingAsset.width,
              sourceHeight: existingAsset.sourceHeight ?? existingAsset.height,
              maxQuality: existingAsset.maxQuality,
              renditions: existingAsset.renditions,
              videoCodec: existingAsset.videoCodec,
              audioCodec: existingAsset.audioCodec,
              transcoded: existingAsset.transcoded,
              videoStatus: existingAsset.status,
              sha256: existingAsset.sha256,
              deduplicated: true,
              storageBacked: true,
              storageProvider: 'vybe_persistent_server',
              privateEncrypted: visibility === 'private',
              e2eeEncrypted: false,
            });
            return;
          }
        }
      }

      const resolvedMime =
        contentType && contentType !== 'application/octet-stream'
          ? contentType
          : EXT_MIME_MAP[ext] || 'application/octet-stream';

      const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
      const baseId = `${safeUid}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

      if (isVideoUpload) {
        try {
          if (isPrivate) {
            const processed = await processPrivateVideo({
              inputBuffer: req.body,
              originalExt: ext,
              workDir: privateUploadsDir,
              baseId,
            });
            if (!processed.ok || !processed.mp4Buffer) {
              res.status(processed.statusCode || 422).json({
                error: processed.error || 'Video format is invalid or could not be converted to MP4 (H.264/AAC).',
              });
              return;
            }
            const fileId = `priv_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
            const storageFilename = `${fileId}.vbm`;
            const targetPath = resolveInsideDirectory(privateUploadsDir, storageFilename);
            if (!targetPath) {
              res.status(400).json({ error: 'Invalid upload destination path.' });
              return;
            }
            const encryptedVideo = encryptMediaBuffer(processed.mp4Buffer);
            fs.writeFileSync(targetPath, encryptedVideo, { mode: 0o600 });
            saveMediaBlobMirror(`private-uploads/${storageFilename}`, encryptedVideo, 'application/octet-stream');

            const acct = ensureServerWallet(
              uid,
              req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
            );
            const threadIdHeader = String(req.headers['x-thread-id'] || '').trim().slice(0, 80) || undefined;
            const recipientHeader = String(req.headers['x-recipient-handle'] || '').trim().slice(0, 60) || undefined;
            const outputMime = processed.mimeType || 'video/mp4';
            const outputExt = MIME_EXT_MAP[outputMime] || '.mp4';
            const mp4DisplayName = displayFileName.replace(/\.[^.]+$/, '') + outputExt;

            registerPrivateMediaFile({
              fileId,
              ownerUid: uid,
              ownerHandle: acct.handle,
              threadId: threadIdHeader,
              recipientHandle: recipientHeader,
              storageFilename,
              originalName: mp4DisplayName,
              mimeType: outputMime,
              sizeBytes: processed.mp4Buffer.length,
              e2eeEncrypted: false,
            });

            let thumbUrl: string | undefined;
            let thumbPathRel: string | undefined;
            if (processed.thumbBuffer && processed.thumbBuffer.length > 0) {
              const thumbFileId = `priv_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
              const thumbStorageName = `${thumbFileId}.vbm`;
              const thumbFullPath = resolveInsideDirectory(privateUploadsDir, thumbStorageName);
              if (thumbFullPath) {
                const encryptedThumb = encryptMediaBuffer(processed.thumbBuffer);
                fs.writeFileSync(thumbFullPath, encryptedThumb, { mode: 0o600 });
                saveMediaBlobMirror(`private-uploads/${thumbStorageName}`, encryptedThumb, 'application/octet-stream');
                registerPrivateMediaFile({
                  fileId: thumbFileId,
                  ownerUid: uid,
                  ownerHandle: acct.handle,
                  threadId: threadIdHeader,
                  recipientHandle: recipientHeader,
                  storageFilename: thumbStorageName,
                  originalName: `${baseId}_thumb.jpg`,
                  mimeType: 'image/jpeg',
                  sizeBytes: processed.thumbBuffer.length,
                  e2eeEncrypted: false,
                });
                thumbUrl = `/api/media/private/${thumbFileId}`;
                thumbPathRel = `private-uploads/${thumbStorageName}`;
              }
            }

            const asset = upsertMediaAsset({
              id: `med_${crypto.randomBytes(8).toString('hex')}`,
              ownerUid: uid,
              visibility: 'private',
              kind: 'video',
              storagePath: `private-uploads/${storageFilename}`,
              playbackUrl: `/api/media/private/${fileId}`,
              thumbnailPath: thumbPathRel,
              thumbnailUrl: thumbUrl,
              originalName: mp4DisplayName,
              mimeType: outputMime,
              sizeBytes: processed.mp4Buffer.length,
              sha256,
              videoCodec: processed.videoCodec,
              audioCodec: processed.audioCodec,
              width: processed.width,
              height: processed.height,
              sourceWidth: processed.sourceWidth ?? processed.width,
              sourceHeight: processed.sourceHeight ?? processed.height,
              maxQuality: processed.maxQuality,
              durationSec: processed.durationSec,
              transcoded: Boolean(processed.transcoded),
              status: 'ready',
            });

            const signed = signPrivateStreamToken(fileId, uid);
            res.status(201).json({
              mediaId: asset.id,
              url: asset.playbackUrl,
              verifiedPlaybackUrl: `/api/media/private/${fileId}?st=${encodeURIComponent(signed.token)}`,
              storagePath: asset.storagePath,
              posterUrl: thumbUrl,
              fileName: mp4DisplayName,
              mimeType: outputMime,
              contentType: outputMime,
              sizeBytes: processed.mp4Buffer.length,
              durationSec: processed.durationSec,
              width: processed.width,
              height: processed.height,
              sourceWidth: asset.sourceWidth ?? asset.width,
              sourceHeight: asset.sourceHeight ?? asset.height,
              maxQuality: asset.maxQuality,
              videoCodec: processed.videoCodec,
              audioCodec: processed.audioCodec,
              transcoded: Boolean(processed.transcoded),
              originalFormat: processed.originalFormat,
              videoStatus: 'ready',
              sha256,
              storageBacked: true,
              storageProvider: 'vybe_persistent_server',
              privateEncrypted: true,
              e2eeEncrypted: false,
            });
            return;
          }

          const processed = await processUploadedVideo({
            inputBuffer: req.body,
            originalExt: ext,
            uploadsDir,
            originalsDir: uploadOriginalsDir,
            thumbsDir: uploadThumbsDir,
            baseId,
            preserveOriginal: true,
          });
          if (!processed.ok || !processed.outputFileName || !processed.outputFullPath || !processed.storagePath) {
            recordMediaStorageEvent({
              ownerUid: uid,
              eventType: 'transcode_failed',
              category: 'videos',
              provider: 'vybe_persistent_server',
              bytes: req.body.length,
              errorMessage: processed.error || 'Video transcoding failed',
            });
            res.status(processed.statusCode || 422).json({
              error: processed.error || 'Video format is invalid or could not be processed to MP4 (H.264/AAC).',
            });
            return;
          }

          const outputMime = processed.mimeType || 'video/mp4';
          const outputExt = path.extname(processed.outputFileName) || '.mp4';

          // Mirror playable video and thumbnail in SQLite for self-healing durability (<= 16 MB)
          if ((processed.sizeBytes ?? 0) > 0 && (processed.sizeBytes ?? 0) <= 16 * 1024 * 1024) {
            try {
              saveMediaBlobMirror(processed.storagePath, fs.readFileSync(processed.outputFullPath), outputMime);
            } catch {
              // Non-fatal; file is already verified on persistent disk
            }
          }
          if (processed.thumbnailFullPath && processed.thumbnailStoragePath && fs.existsSync(processed.thumbnailFullPath)) {
            try {
              saveMediaBlobMirror(processed.thumbnailStoragePath, fs.readFileSync(processed.thumbnailFullPath), 'image/jpeg');
            } catch {
              // Non-fatal
            }
          }

          const playbackUrl = `/uploads/${processed.outputFileName}`;
          const posterUrl = processed.thumbnailFileName
            ? `/uploads/thumbs/${processed.thumbnailFileName}`
            : undefined;
          const mp4DisplayName = displayFileName.replace(/\.[^.]+$/, '') + outputExt;

          const initialMaxQuality =
            processed.maxQuality ??
            detectQualityTierFromDimensions(
              processed.width ?? processed.sourceWidth,
              processed.height ?? processed.sourceHeight
            );
          const initialRenditions: VideoRendition[] = initialMaxQuality
            ? [
                {
                  quality: initialMaxQuality,
                  label: VIDEO_QUALITY_SPECS[initialMaxQuality].label,
                  url: playbackUrl,
                  width: processed.width,
                  height: processed.height,
                  sizeBytes: processed.sizeBytes ?? undefined,
                  bitrateKbps: VIDEO_QUALITY_SPECS[initialMaxQuality].approxBitrateKbps,
                  mimeType: outputMime,
                },
              ]
            : [];

          const asset = upsertMediaAsset({
            id: `med_${crypto.randomBytes(8).toString('hex')}`,
            ownerUid: uid,
            visibility: 'public',
            kind: 'video',
            storagePath: processed.storagePath,
            originalStoragePath: processed.originalStoragePath,
            playbackUrl,
            thumbnailPath: processed.thumbnailStoragePath,
            thumbnailUrl: posterUrl,
            originalName: mp4DisplayName,
            mimeType: outputMime,
            sizeBytes: processed.sizeBytes ?? 0,
            sha256,
            videoCodec: processed.videoCodec,
            audioCodec: processed.audioCodec,
            width: processed.width,
            height: processed.height,
            sourceWidth: processed.sourceWidth ?? processed.width,
            sourceHeight: processed.sourceHeight ?? processed.height,
            maxQuality: initialMaxQuality,
            renditions: initialRenditions.length > 0 ? initialRenditions : undefined,
            durationSec: processed.durationSec,
            transcoded: Boolean(processed.transcoded),
            status: 'ready',
            storageProvider: 'vybe_persistent_server',
            category: 'videos',
          });
          recordMediaStorageEvent({
            ownerUid: uid,
            eventType: 'upload_ok',
            mediaId: asset.id,
            category: 'videos',
            provider: 'vybe_persistent_server',
            bytes: asset.sizeBytes,
          });

          // Queue downscaled progressive MP4 renditions in background (never upscales, never blocks upload response)
          if (processed.width && processed.height && outputMime === 'video/mp4') {
            enqueueVideoRenditionLadder({
              baseId,
              sourcePath: processed.outputFullPath,
              renditionsRootDir: path.join(uploadsDir, 'renditions'),
              sourceWidth: processed.width,
              sourceHeight: processed.height,
              hasAudio: Boolean(processed.audioCodec),
              primaryUrl: playbackUrl,
              primarySizeBytes: asset.sizeBytes,
              onUpdate: (builtRenditions) => {
                try {
                  updateMediaRenditions(
                    asset.id,
                    asset.storagePath,
                    builtRenditions,
                    processed.width,
                    processed.height
                  );
                } catch {
                  // Non-fatal background update failure
                }
              },
            });
          }

          res.status(201).json({
            mediaId: asset.id,
            url: playbackUrl,
            verifiedPlaybackUrl: playbackUrl,
            storagePath: asset.storagePath,
            originalStoragePath: asset.originalStoragePath,
            posterUrl,
            fileName: mp4DisplayName,
            mimeType: outputMime,
            contentType: outputMime,
            sizeBytes: asset.sizeBytes,
            durationSec: asset.durationSec,
            width: asset.width,
            height: asset.height,
            sourceWidth: asset.sourceWidth ?? asset.width,
            sourceHeight: asset.sourceHeight ?? asset.height,
            maxQuality: asset.maxQuality,
            renditions: asset.renditions,
            videoCodec: asset.videoCodec,
            audioCodec: asset.audioCodec,
            transcoded: asset.transcoded,
            originalFormat: processed.originalFormat,
            videoStatus: 'ready',
            sha256,
            storageBacked: true,
            storageProvider: 'vybe_persistent_server',
            privateEncrypted: false,
            e2eeEncrypted: false,
          });
          return;
        } catch (uploadErr) {
          recordMediaStorageEvent({
            ownerUid: uid,
            eventType: 'upload_failed',
            category: 'videos',
            provider: 'vybe_persistent_server',
            bytes: req.body.length,
            errorMessage: uploadErr instanceof Error ? uploadErr.message : 'Server failed to process uploaded video',
          });
          res.status(500).json({ error: 'Server failed to process uploaded video. Please retry.' });
          return;
        }
      }

      const assetKind: 'image' | 'audio' | 'file' = resolvedMime.startsWith('image/')
        ? 'image'
        : resolvedMime.startsWith('audio/')
          ? 'audio'
          : 'file';

      if (isPrivate) {
        const fileId = `priv_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
        const storageFilename = `${fileId}.vbm`;
        const targetPath = resolveInsideDirectory(privateUploadsDir, storageFilename);
        if (!targetPath) {
          res.status(400).json({ error: 'Invalid upload destination path.' });
          return;
        }
        const encryptedAtRest = encryptMediaBuffer(req.body);
        fs.writeFileSync(targetPath, encryptedAtRest, { mode: 0o600 });
        saveMediaBlobMirror(`private-uploads/${storageFilename}`, encryptedAtRest, 'application/octet-stream');

        const acct = ensureServerWallet(
          uid,
          req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
        );
        const threadIdHeader = String(req.headers['x-thread-id'] || '').trim().slice(0, 80) || undefined;
        const recipientHeader = String(req.headers['x-recipient-handle'] || '').trim().slice(0, 60) || undefined;

        registerPrivateMediaFile({
          fileId,
          ownerUid: uid,
          ownerHandle: acct.handle,
          threadId: threadIdHeader,
          recipientHandle: recipientHeader,
          storageFilename,
          originalName: displayFileName || fileId,
          mimeType: resolvedMime,
          sizeBytes: req.body.length,
          e2eeEncrypted: isClientE2ee,
        });

        const asset = upsertMediaAsset({
          id: `med_${crypto.randomBytes(8).toString('hex')}`,
          ownerUid: uid,
          visibility: 'private',
          kind: assetKind,
          storagePath: `private-uploads/${storageFilename}`,
          playbackUrl: `/api/media/private/${fileId}`,
          originalName: displayFileName || fileId,
          mimeType: resolvedMime,
          sizeBytes: req.body.length,
          sha256,
          transcoded: false,
          status: 'ready',
        });

        res.status(201).json({
          mediaId: asset.id,
          url: `/api/media/private/${fileId}`,
          storagePath: asset.storagePath,
          fileName: displayFileName || fileId,
          mimeType: resolvedMime,
          sizeBytes: req.body.length,
          sha256,
          storageBacked: true,
          storageProvider: 'vybe_persistent_server',
          privateEncrypted: true,
          e2eeEncrypted: isClientE2ee,
          contentType: resolvedMime,
        });
        return;
      }

      const fileName = `${baseId}${ext}`;
      const targetPath = resolveInsideDirectory(uploadsDir, fileName);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid upload destination path.' });
        return;
      }
      fs.writeFileSync(targetPath, req.body);
      const storagePath = `uploads/${fileName}`;
      saveMediaBlobMirror(storagePath, req.body, resolvedMime);

      const asset = upsertMediaAsset({
        id: `med_${crypto.randomBytes(8).toString('hex')}`,
        ownerUid: uid,
        visibility: 'public',
        kind: assetKind,
        storagePath,
        playbackUrl: `/uploads/${fileName}`,
        originalName: displayFileName || fileName,
        mimeType: resolvedMime,
        sizeBytes: req.body.length,
        sha256,
        transcoded: false,
        status: 'ready',
      });

      res.status(201).json({
        mediaId: asset.id,
        url: `/uploads/${fileName}`,
        storagePath,
        fileName: displayFileName || fileName,
        mimeType: resolvedMime,
        sizeBytes: req.body.length,
        sha256,
        storageBacked: true,
        storageProvider: 'vybe_persistent_server',
        contentType: resolvedMime,
      });
    }
  );

  // Mint short-lived, single-file, user-bound HMAC stream URL for HTML <video>/<img> private playback
  app.post(
    '/api/media/stream-token',
    createRateLimiter(120, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as { fileId?: string; url?: string };
      let rawFileId = typeof body.fileId === 'string' ? body.fileId.trim() : '';
      if (!rawFileId && typeof body.url === 'string') {
        const cleaned = body.url.trim().split('?')[0];
        if (cleaned.startsWith('/api/media/private/')) {
          rawFileId = cleaned.slice('/api/media/private/'.length);
        }
      }
      const fileId = rawFileId.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!fileId) {
        res.status(400).json({ error: 'Valid private media fileId is required.' });
        return;
      }
      const record = getPrivateMediaFile(fileId);
      if (!record) {
        res.status(404).json({ error: 'Encrypted media file not found.' });
        return;
      }
      const acct = getUserAccountByUid(uid);
      if (!canUserAccessPrivateMedia(record, uid, acct?.handle)) {
        res.status(403).json({ error: 'Access denied to private encrypted media.' });
        return;
      }
      const signed = signPrivateStreamToken(fileId, uid);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({
        ok: true,
        fileId,
        token: signed.token,
        expiresAt: signed.expiresAt,
        url: `/api/media/private/${fileId}?st=${encodeURIComponent(signed.token)}`,
      });
    }
  );

  const handleServePrivateMedia = async (req: Request, res: Response) => {
    const fileId = String(req.params.fileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!fileId) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }

    let uid: string | undefined;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await verifyFirebaseIdToken(authHeader.slice('Bearer '.length).trim());
        uid = decoded.uid;
      } catch {
        res.status(401).json({ error: 'Invalid or expired authentication token.' });
        return;
      }
    } else if (typeof req.query.st === 'string' && req.query.st.trim()) {
      const verified = verifyPrivateStreamToken(req.query.st.trim(), fileId);
      if (!verified) {
        res.status(401).json({ error: 'Invalid or expired media stream token.' });
        return;
      }
      uid = verified.uid;
    } else {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const record = getPrivateMediaFile(fileId);
    if (!record) {
      res.status(404).json({ error: 'Encrypted media file not found.' });
      return;
    }
    const acct = getUserAccountByUid(uid);
    if (!canUserAccessPrivateMedia(record, uid, acct?.handle)) {
      res.status(403).json({ error: 'Access denied to private encrypted media.' });
      return;
    }
    const storedBytes = ensurePrivateUploadBytesOrRestore(record.storageFilename);
    if (!storedBytes) {
      res.status(404).json({ error: 'Encrypted media payload missing from storage.' });
      return;
    }
    try {
      const plainOrE2eeBytes = decryptMediaBuffer(storedBytes);
      const mimeType = record.e2eeEncrypted
        ? 'application/octet-stream'
        : record.mimeType || 'application/octet-stream';
      sendBufferWithByteRange(req, res, plainOrE2eeBytes, mimeType, {
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cache-Control': 'private, no-store',
        'X-E2EE-Encrypted': record.e2eeEncrypted ? '1' : '0',
      });
    } catch {
      res.status(500).json({ error: 'Failed to decrypt stored private media.' });
    }
  };

  // Authenticated Private Media Retrieval (AES-256-GCM at rest + participant ACL + RFC 7233 byte-range)
  app.get('/api/media/private/:fileId', (req, res) => {
    void handleServePrivateMedia(req, res);
  });
  app.head('/api/media/private/:fileId', (req, res) => {
    void handleServePrivateMedia(req, res);
  });

  // Persistent Phone Audio Upload -> Disk (.vybe-data/sounds) + SQLite
  app.post(
    '/api/sounds/upload',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    express.raw({
      type: (req) => {
        const ct = String(req.headers['content-type'] || '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        return !ct.startsWith('multipart/');
      },
      limit: '25mb',
    }),
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required to store uploaded music.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Audio file cannot be empty.' });
        return;
      }

      const contentType = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const rawName = String(req.headers['x-file-name'] || 'phone_track.mp3').replace(
        /[^a-zA-Z0-9._\s-]/g,
        '_'
      );
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );

      const decodeHeader = (name: string): string => {
        const raw = String(req.headers[name] || '').trim();
        if (!raw) return '';
        try {
          return decodeURIComponent(raw).trim();
        } catch {
          return raw;
        }
      };

      const rawCover = decodeHeader('x-sound-cover-url');
      const safeCoverUrl =
        rawCover.startsWith('/uploads/') ||
        rawCover.startsWith('https://') ||
        rawCover.startsWith('data:image/jpeg;base64,') ||
        rawCover.startsWith('data:image/png;base64,') ||
        rawCover.startsWith('data:image/webp;base64,')
          ? rawCover.slice(0, 250_000)
          : '';

      const rawTagsHeader = decodeHeader('x-sound-tags');
      let parsedTags: string[] = [];
      if (rawTagsHeader) {
        try {
          const maybeArr = JSON.parse(rawTagsHeader);
          if (Array.isArray(maybeArr)) parsedTags = maybeArr.map((t) => String(t).trim()).filter(Boolean);
        } catch {
          parsedTags = rawTagsHeader.split(',').map((t) => t.trim()).filter(Boolean);
        }
      }
      const durationSecRaw = Number(decodeHeader('x-sound-duration-sec') || '0');
      const allowReuseHeader = decodeHeader('x-sound-allow-reuse').toLowerCase();
      const rightsDeclaredHeader = decodeHeader('x-sound-rights-declared').toLowerCase();
      const rightsDeclared = rightsDeclaredHeader === '0' || rightsDeclaredHeader === 'false' ? false : true;
      const allowReuse = allowReuseHeader === '0' || allowReuseHeader === 'false' ? false : true;

      const saved = saveUploadedPhoneSound({
        buffer: req.body,
        fileName: rawName,
        mimeType: contentType,
        title: decodeHeader('x-sound-title') || undefined,
        artist: decodeHeader('x-sound-artist') || undefined,
        album: decodeHeader('x-sound-album') || undefined,
        coverUrl: safeCoverUrl || undefined,
        description: decodeHeader('x-sound-description') || undefined,
        genre: decodeHeader('x-sound-genre') || undefined,
        tags: parsedTags,
        durationSec: Number.isFinite(durationSecRaw) ? durationSecRaw : 0,
        allowReuse,
        rightsDeclared,
        uploaderUid: uid,
        uploaderHandle: acct.handle,
      });

      if ('error' in saved) {
        const statusCode = saved.error.includes('Ownership') ? 400 : 415;
        res.status(statusCode).json({ error: saved.error });
        return;
      }

      res.status(201).json({ sound: saved });
    }
  );

  app.use(express.json({ limit: '1mb' }));

  app.post(
    '/api/media/register-cloud',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        url?: string;
        storagePath?: string;
        posterUrl?: string;
        posterStoragePath?: string;
        kind?: string;
        visibility?: string;
        category?: string;
        originalName?: string;
        mimeType?: string;
        sizeBytes?: number;
        sha256?: string;
        durationSec?: number;
        width?: number;
        height?: number;
        sourceWidth?: number;
        sourceHeight?: number;
        maxQuality?: ConcreteVideoQualityTier;
      };
      const cleanUrl = typeof body.url === 'string' ? body.url.trim() : '';
      const cleanPath = typeof body.storagePath === 'string' ? body.storagePath.trim() : '';
      if (!cleanUrl.startsWith('https://') || !cleanPath) {
        res.status(400).json({ error: 'Valid permanent HTTPS cloud URL and storagePath are required.' });
        return;
      }
      const kind: 'video' | 'image' | 'audio' | 'file' =
        body.kind === 'video' || body.kind === 'image' || body.kind === 'audio' ? body.kind : 'file';
      const visibility: 'public' | 'private' = body.visibility === 'private' ? 'private' : 'public';
      const sizeBytes = Math.max(0, Math.round(Number(body.sizeBytes ?? 0)));
      const width =
        typeof body.width === 'number' && Number.isFinite(body.width) && body.width > 0
          ? Math.round(body.width)
          : undefined;
      const height =
        typeof body.height === 'number' && Number.isFinite(body.height) && body.height > 0
          ? Math.round(body.height)
          : undefined;
      const sourceWidth =
        typeof body.sourceWidth === 'number' && Number.isFinite(body.sourceWidth) && body.sourceWidth > 0
          ? Math.round(body.sourceWidth)
          : width;
      const sourceHeight =
        typeof body.sourceHeight === 'number' && Number.isFinite(body.sourceHeight) && body.sourceHeight > 0
          ? Math.round(body.sourceHeight)
          : height;
      const maxQuality =
        kind === 'video'
          ? detectQualityTierFromDimensions(sourceWidth, sourceHeight)
          : undefined;
      const cloudRenditions: VideoRendition[] | undefined =
        kind === 'video' && maxQuality
          ? sanitizeVideoRenditions(
              [
                {
                  quality: maxQuality,
                  label: VIDEO_QUALITY_SPECS[maxQuality].label,
                  url: cleanUrl.slice(0, 1800),
                  width: sourceWidth,
                  height: sourceHeight,
                  sizeBytes: sizeBytes > 0 ? sizeBytes : undefined,
                  mimeType:
                    typeof body.mimeType === 'string' && body.mimeType.trim().startsWith('video/')
                      ? body.mimeType.trim().slice(0, 120)
                      : 'video/mp4',
                },
              ],
              sourceWidth,
              sourceHeight
            )
          : undefined;
      const asset = upsertMediaAsset({
        id: `med_cloud_${crypto.randomBytes(8).toString('hex')}`,
        ownerUid: uid,
        visibility,
        kind,
        storagePath: cleanPath.slice(0, 400),
        playbackUrl: cleanUrl.slice(0, 1800),
        thumbnailPath:
          typeof body.posterStoragePath === 'string' ? body.posterStoragePath.slice(0, 400) : undefined,
        thumbnailUrl:
          typeof body.posterUrl === 'string' && body.posterUrl.startsWith('https://')
            ? body.posterUrl.slice(0, 1800)
            : undefined,
        originalName:
          typeof body.originalName === 'string' && body.originalName.trim()
            ? body.originalName.trim().slice(0, 200)
            : 'cloud_upload',
        mimeType:
          typeof body.mimeType === 'string' && body.mimeType.trim()
            ? body.mimeType.trim().slice(0, 120)
            : 'application/octet-stream',
        sizeBytes,
        sha256:
          typeof body.sha256 === 'string' && body.sha256.trim()
            ? body.sha256.trim().slice(0, 128)
            : crypto.randomBytes(16).toString('hex'),
        durationSec:
          typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
            ? body.durationSec
            : undefined,
        width,
        height,
        sourceWidth,
        sourceHeight,
        maxQuality,
        renditions: cloudRenditions && cloudRenditions.length > 0 ? cloudRenditions : undefined,
        transcoded: false,
        status: 'ready',
        storageProvider: 'firebase_storage',
        category:
          typeof body.category === 'string' && body.category.trim()
            ? body.category.trim().slice(0, 40)
            : kind,
      });
      recordMediaStorageEvent({
        ownerUid: uid,
        eventType: 'upload_ok',
        mediaId: asset.id,
        category: asset.category || kind,
        provider: 'firebase_storage',
        bytes: sizeBytes,
      });
      res.status(201).json({
        mediaId: asset.id,
        url: asset.playbackUrl,
        storageProvider: 'firebase_storage',
        width: asset.width,
        height: asset.height,
        sourceWidth: asset.sourceWidth,
        sourceHeight: asset.sourceHeight,
        maxQuality: asset.maxQuality,
        renditions: asset.renditions,
      });
    }
  );

  // Lookup verified quality tiers and background-generated renditions for a media asset
  app.get('/api/media/renditions/:mediaId', async (req: Request, res: Response) => {
    const mediaId = String(req.params.mediaId || '').trim().slice(0, 80);
    if (!mediaId) {
      res.status(400).json({ error: 'mediaId is required.' });
      return;
    }
    const asset = getMediaAssetById(mediaId);
    if (!asset) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }
    if (asset.visibility === 'private') {
      const viewerUid = await resolveOptionalViewerUid(req);
      if (!viewerUid || viewerUid !== asset.ownerUid) {
        res.status(403).json({ error: 'Access denied to private media renditions.' });
        return;
      }
    }
    res.setHeader('Cache-Control', asset.visibility === 'private' ? 'private, no-store' : 'public, max-age=30');
    res.json({
      mediaId: asset.id,
      width: asset.width,
      height: asset.height,
      sourceWidth: asset.sourceWidth ?? asset.width,
      sourceHeight: asset.sourceHeight ?? asset.height,
      maxQuality: asset.maxQuality,
      renditions: asset.renditions ?? [],
    });
  });

  // Health & provider configuration status
  app.get('/api/health', (_req, res) => {
    const paystackKeyInfo = inspectPaystackSecretKey();
    const paypalConfig = inspectPayPalConfig();
    const playConfig = inspectGooglePlayConfig();
    res.json({
      status: 'ok',
      platform: 'VYBE CONNECT',
      version: '2026.2',
      preferredPaymentGateway: 'paypal',
      paystackConfigured: paystackKeyInfo.configured,
      paystackMode: paystackKeyInfo.mode,
      paystackReason: paystackKeyInfo.reason,
      paypalConfigured: paypalConfig.configured,
      paypalMode: paypalConfig.mode,
      paypalWebhookConfigured: paypalConfig.webhookConfigured,
      paypalKeyMismatch: paypalConfig.keyMismatch,
      googlePlayBillingEnabled: playConfig.enabled,
      googlePlayBillingComingSoon: playConfig.comingSoon,
      paystackTransfersEnabled: isPaystackTransfersEnabled(),
      paypalPayoutsEnabled: isPayPalPayoutsEnabled(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      webrtcSignalingReady: true,
    });
  });

  // Public catalog pricing endpoints (single source of truth)
  app.get('/api/catalog/economy', (_req, res) => {
    const cfg = getEconomyConfig();
    const resolvedGifts = getResolvedGiftCatalogue();
    const premiumConfig = getPremiumPlanConfig();
    res.json({
      coinPackages: listCoinPackages(),
      subscriptions: getDynamicSubscriptionCatalog(),
      premiumConfig,
      currency: {
        coinToKesRate: cfg.coinToKesRate,
        kesPerUsd: cfg.kesPerUsd,
        minGiftVc: cfg.minGiftVc,
        maxGiftUsd: cfg.maxGiftUsd,
        dailySpendingLimitVc: cfg.dailySpendingLimitVc,
        monthlySpendingLimitVc: cfg.monthlySpendingLimitVc ?? 10000000,
      },
      revenueSplit: {
        creatorPercent: cfg.creatorSharePercent,
        platformPercent: cfg.platformSharePercent,
      },
      marketplaceName: 'VYBE VIRTUAL GIFT UNIVERSE',
      giftsVisible: cfg.giftsVisible,
      giftCatalogCount: resolvedGifts.length,
      giftCategories: listGiftCategories(),
      gifts: resolvedGifts,
    });
  });

  app.get('/api/gifts/leaderboard', (req, res) => {
    const rawPeriod = String(req.query.period || 'weekly');
    const period =
      rawPeriod === 'live' || rawPeriod === 'monthly' ? rawPeriod : 'weekly';
    res.json({
      period,
      ...getGiftLeaderboard(period),
    });
  });

  // Persistent Music Library & Creator Sound Endpoints
  app.get('/api/sounds', async (req: Request, res: Response) => {
    let viewerUid: string | undefined;
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      try {
        const decoded = await verifyFirebaseIdToken(header.slice('Bearer '.length).trim());
        viewerUid = decoded.uid;
      } catch {
        // Public list fallback
      }
    }
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const genre = typeof req.query.genre === 'string' ? req.query.genre : undefined;
    const uploaderUid = typeof req.query.uid === 'string' ? req.query.uid : undefined;
    res.json({
      sounds: listStoredPlatformSounds({
        query: q,
        genre,
        uploaderUid,
        viewerUid,
      }),
    });
  });

  app.get(
    '/api/sounds/creator/dashboard',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      res.json({ dashboard: getMusicCreatorDashboard(uid) });
    }
  );

  const handleServeSoundFile = (req: Request, res: Response) => {
    const soundId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const info = getStoredSoundFileInfo(soundId);
    if (!info) {
      res.status(404).json({ error: 'Audio track not found.' });
      return;
    }
    if (req.method === 'GET') {
      try {
        const sz = fs.statSync(info.resolvedPath).size;
        recordMediaStorageEvent({
          eventType: 'byte_range_served',
          mediaId: soundId,
          category: 'audio',
          provider: 'vybe_persistent_server',
          bytes: Math.min(sz, 2 * 1024 * 1024),
        });
      } catch {
        // ignore telemetry failure
      }
    }
    const safeAudioMime =
      info.mimeType && info.mimeType.startsWith('audio/')
        ? info.mimeType
        : 'audio/mpeg';
    sendFileWithByteRange(req, res, info.resolvedPath, safeAudioMime, {
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'public, max-age=604800, immutable',
    });
  };
  app.get('/api/sounds/file/:id', handleServeSoundFile);
  app.head('/api/sounds/file/:id', handleServeSoundFile);

  app.get('/api/sounds/:id', async (req: Request, res: Response) => {
    const soundId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    let viewerUid: string | undefined;
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      try {
        const decoded = await verifyFirebaseIdToken(header.slice('Bearer '.length).trim());
        viewerUid = decoded.uid;
      } catch {
        // Optional viewer auth
      }
    }
    const detail = getStoredSoundDetail(soundId, viewerUid);
    if (!detail) {
      res.status(404).json({ error: 'Music track not found.' });
      return;
    }
    res.json(detail);
  });

  app.patch(
    '/api/sounds/:id',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const soundId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const body = (req.body || {}) as {
        title?: string;
        artist?: string;
        album?: string;
        coverUrl?: string;
        description?: string;
        genre?: string;
        tags?: string[];
        allowReuse?: boolean;
      };
      const safeCoverUrl =
        typeof body.coverUrl === 'string' &&
        (body.coverUrl === '' ||
          body.coverUrl.startsWith('/uploads/') ||
          body.coverUrl.startsWith('https://'))
          ? body.coverUrl
          : undefined;
      const updated = updateStoredSoundMetadata(soundId, uid, isVerifiedAdmin(req.authUser), {
        title: typeof body.title === 'string' ? body.title : undefined,
        artist: typeof body.artist === 'string' ? body.artist : undefined,
        album: typeof body.album === 'string' ? body.album : undefined,
        coverUrl: safeCoverUrl,
        description: typeof body.description === 'string' ? body.description : undefined,
        genre: typeof body.genre === 'string' ? body.genre : undefined,
        tags: Array.isArray(body.tags) ? body.tags : undefined,
        allowReuse: typeof body.allowReuse === 'boolean' ? body.allowReuse : undefined,
      });
      if ('error' in updated) {
        res.status(updated.status).json({ error: updated.error });
        return;
      }
      res.json({ sound: updated });
    }
  );

  app.post(
    '/api/sounds/:id/play',
    createRateLimiter(60, 60_000),
    async (req: Request, res: Response) => {
      const soundId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      let listenerKey = '';
      const header = req.headers.authorization;
      if (header && header.startsWith('Bearer ')) {
        try {
          const decoded = await verifyFirebaseIdToken(header.slice('Bearer '.length).trim());
          listenerKey = `uid:${decoded.uid}`;
        } catch {
          // fallback to ip/session hash
        }
      }
      if (!listenerKey) {
        const ip = String(req.ip || 'anon').trim();
        listenerKey = `anon:${hashIpAddress(ip)}`;
      }
      const result = recordStoredSoundPlay(soundId, listenerKey);
      if (!result) {
        res.status(404).json({ error: 'Music track not found.' });
        return;
      }
      res.json({ id: soundId, ...result });
    }
  );

  app.post(
    '/api/sounds/:id/save',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const soundId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const result = toggleStoredSoundSave(soundId, uid);
      if (!result) {
        res.status(404).json({ error: 'Music track not found.' });
        return;
      }
      res.json({ id: soundId, ...result });
    }
  );

  app.post(
    '/api/sounds/:id/use',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const risk = checkAndScoreInteractionRisk({
        uid,
        action: 'sound_use',
        deviceId: sanitizeDeviceId(req.header('X-Vybe-Device-Id')),
        ipHash: hashIpAddress(req.ip),
      });
      if (!risk.allowed) {
        res.status(risk.code === 'ACCOUNT_SUSPENDED' ? 403 : 429).json({
          code: risk.code,
          error: risk.error,
          challenge: risk.challenge,
        });
        return;
      }
      const soundId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const result = incrementStoredSoundUses(soundId);
      if (result.ok === false) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true, id: soundId, usesCount: result.usesCount });
    }
  );

  app.post(
    '/api/sounds/:id/report',
    createRateLimiter(12, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const soundId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const reason = String(req.body?.reason || '').trim();
      if (!reason) {
        res.status(400).json({ error: 'A copyright or policy report reason is required.' });
        return;
      }
      const acct = ensureServerWallet(uid);
      const report = reportStoredSoundCopyright({
        soundId,
        reporterUid: uid,
        reporterHandle: acct.handle,
        reason,
      });
      if (!report) {
        res.status(404).json({ error: 'Music track not found.' });
        return;
      }
      res.status(201).json({ ok: true, report });
    }
  );

  // TikTok-Style Multi-Stream Creator Monetization Endpoints (USD)
  app.get('/api/monetization/overview', async (req: Request, res: Response) => {
    let uid: string | undefined;
    let handle: string | undefined;
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      try {
        const decoded = await verifyFirebaseIdToken(header.slice('Bearer '.length).trim());
        uid = decoded.uid;
        const wallet = ensureServerWallet(
          decoded.uid,
          decoded.email ? `@${decoded.email.split('@')[0]}` : undefined
        );
        handle = wallet.handle;
      } catch {
        // Optional auth for public catalog/overview
      }
    }
    res.json({
      overview: getMonetizationOverview(uid, handle),
      promoteTiers: PROMOTE_TIERS,
    });
  });

  app.post(
    '/api/monetization/claim-rewards',
    createRateLimiter(12, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : undefined
      );
      const clientTotalViews = Number(req.body?.clientTotalViews ?? 0);
      const result = claimCreatorRewardsFromViews({
        uid,
        handle: String(req.body?.handle || acct.handle),
        clientTotalViews: Number.isFinite(clientTotalViews) ? clientTotalViews : 0,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        earnedUsd: result.earnedUsd,
        qualifiedViews: result.qualifiedViews,
        wallet: result.wallet,
        overview: getMonetizationOverview(uid, acct.handle),
      });
    }
  );

  app.post(
    '/api/monetization/promote',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const postId = String(req.body?.postId || '').trim();
      const tierId = String(req.body?.tierId || '').trim();
      if (!postId || !tierId) {
        res.status(400).json({ error: 'postId and tierId are required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : undefined
      );
      const result = promoteVideoPost({
        uid,
        handle: acct.handle,
        postId,
        tierId,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        promo: result.promo,
        wallet: result.wallet,
        overview: getMonetizationOverview(uid, acct.handle),
      });
    }
  );

  app.post(
    '/api/monetization/shop/create',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : undefined
      );
      const result = createCreatorShopItem({
        uid,
        handle: String(req.body?.handle || acct.handle),
        title: String(req.body?.title || ''),
        category: String(req.body?.category || 'Digital Kit'),
        priceUsd: Number(req.body?.priceUsd ?? 4.99),
        mediaEmoji: typeof req.body?.mediaEmoji === 'string' ? req.body.mediaEmoji : '🛍️',
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.status(201).json({
        ok: true,
        item: result.item,
        overview: getMonetizationOverview(uid, acct.handle),
      });
    }
  );

  app.post(
    '/api/monetization/shop/buy',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const itemId = String(req.body?.itemId || '').trim();
      if (!itemId) {
        res.status(400).json({ error: 'itemId is required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : undefined
      );
      const result = purchaseCreatorShopItem({
        buyerUid: uid,
        buyerHandle: acct.handle,
        itemId,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        priceUsd: result.priceUsd,
        coinsVc: result.coinsVc,
        wallet: result.wallet,
        overview: getMonetizationOverview(uid, acct.handle),
      });
    }
  );

  app.post(
    '/api/monetization/fan-subscribe',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const creatorHandle = String(req.body?.creatorHandle || '').trim();
      if (!creatorHandle) {
        res.status(400).json({ error: 'creatorHandle is required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : undefined
      );
      const result = subscribeCreatorFanClub({
        subscriberUid: uid,
        subscriberHandle: acct.handle,
        creatorHandle,
        priceUsd: req.body?.priceUsd !== undefined ? Number(req.body.priceUsd) : undefined,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        priceUsd: result.priceUsd,
        coinsVc: result.coinsVc,
        wallet: result.wallet,
        overview: getMonetizationOverview(uid, acct.handle),
      });
    }
  );

  app.post(
    '/api/monetization/brand-submit',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const campaignId = String(req.body?.campaignId || '').trim();
      const postId = String(req.body?.postId || '').trim();
      if (!campaignId || !postId) {
        res.status(400).json({ error: 'campaignId and postId are required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : undefined
      );
      const result = submitBrandCampaignDeal({
        uid,
        handle: acct.handle,
        campaignId,
        postId,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        payoutUsd: result.payoutUsd,
        wallet: result.wallet,
        overview: getMonetizationOverview(uid, acct.handle),
      });
    }
  );

  const resolveOptionalViewerUid = async (req: Request): Promise<string | undefined> => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return undefined;
    try {
      const decoded = await verifyFirebaseIdToken(header.slice('Bearer '.length).trim());
      return decoded.uid;
    } catch {
      return undefined;
    }
  };

  const annotatePostMediaAvailability = <
    T extends { mediaUrl?: string; posterUrl?: string; mediaType?: string; videoStatus?: string; isPrivate?: boolean }
  >(
    post: T
  ): T => {
    if (!post.mediaUrl) return post;
    if (post.mediaUrl.startsWith('blob:')) {
      return { ...post, videoStatus: 'failed' };
    }
    if (post.mediaUrl.startsWith('/uploads/')) {
      try {
        const rel = decodeURIComponent(post.mediaUrl.slice('/uploads/'.length).split('?')[0]);
        const exists = ensurePublicUploadExistsOrRestore(rel);
        if (!exists) {
          return { ...post, videoStatus: 'failed' };
        }
      } catch {
        return { ...post, videoStatus: 'failed' };
      }
    }
    return post;
  };

  app.get('/api/social/posts', async (req: Request, res: Response) => {
    const viewerUid = await resolveOptionalViewerUid(req);
    const rawLimit = req.query.limit;
    const rawOffset = req.query.offset;
    const parsedLimit =
      typeof rawLimit === 'string' && rawLimit.trim() !== '' && Number.isFinite(Number(rawLimit))
        ? Math.max(1, Math.min(200, Math.floor(Number(rawLimit))))
        : undefined;
    const parsedOffset =
      typeof rawOffset === 'string' && rawOffset.trim() !== '' && Number.isFinite(Number(rawOffset))
        ? Math.max(0, Math.floor(Number(rawOffset)))
        : 0;
    const total = countServerSocialPostsForViewer(viewerUid);
    const posts = listServerSocialPostsForViewer(viewerUid, {
      limit: parsedLimit,
      offset: parsedOffset,
    }).map(annotatePostMediaAvailability);
    const nextOffset = parsedOffset + posts.length;
    const hasMore = nextOffset < total;
    res.setHeader('Cache-Control', viewerUid ? 'private, no-store' : 'no-store');
    res.json({ posts, total, hasMore, nextOffset });
  });

  app.get('/api/social/posts/:id', async (req: Request, res: Response) => {
    const postId = String(req.params.id || '').trim().slice(0, 80);
    if (!postId) {
      res.status(400).json({ error: 'Post id is required.' });
      return;
    }
    const post = getServerSocialPostById(postId);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (post.isPrivate) {
      const viewerUid = await resolveOptionalViewerUid(req);
      if (!viewerUid || viewerUid !== post.authorUid) {
        res.status(403).json({ error: 'Access denied to private post.' });
        return;
      }
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ post: annotatePostMediaAvailability(post) });
  });

  // Non-destructive media recovery lookup for broken /uploads/ or stale references
  app.post(
    '/api/media/recover',
    createRateLimiter(60, 60_000),
    (req: Request, res: Response) => {
      const body = (req.body || {}) as {
        postId?: string;
        mediaUrl?: string;
        mediaId?: string;
        storagePath?: string;
      };
      const recovered = recoverMediaReference(
        {
          postId: typeof body.postId === 'string' ? body.postId : undefined,
          mediaUrl: typeof body.mediaUrl === 'string' ? body.mediaUrl : undefined,
          mediaId: typeof body.mediaId === 'string' ? body.mediaId : undefined,
          storagePath: typeof body.storagePath === 'string' ? body.storagePath : undefined,
        },
        { uploadsDir, privateUploadsDir }
      );
      res.json(recovered);
    }
  );

  // Owner or admin persists a freshly recovered Firebase Storage download URL or marks unavailable
  app.post(
    '/api/social/posts/:id/refresh-media-url',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const postId = String(req.params.id || '').trim().slice(0, 80);
      if (!postId) {
        res.status(400).json({ error: 'Post id is required.' });
        return;
      }
      const body = (req.body || {}) as {
        mediaUrl?: string;
        posterUrl?: string;
        storagePath?: string;
        videoStatus?: string;
      };
      const result = refreshSocialPostMediaUrl({
        postId,
        actorUid: uid,
        isAdmin: isVerifiedAdmin(req.authUser),
        mediaUrl: typeof body.mediaUrl === 'string' ? body.mediaUrl : undefined,
        posterUrl: typeof body.posterUrl === 'string' ? body.posterUrl : undefined,
        storagePath: typeof body.storagePath === 'string' ? body.storagePath : undefined,
        videoStatus: body.videoStatus === 'failed' ? 'failed' : 'ready',
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true, post: annotatePostMediaAvailability(result.post) });
    }
  );

  app.post(
    '/api/social/posts',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(uid);
      const body = (req.body || {}) as {
        id?: string;
        authorHandle?: string;
        authorName?: string;
        authorAvatarUrl?: string;
        caption?: string;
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
        category?: string;
        hashtags?: string[];
      };
      const caption = String(body.caption || '').trim();
      const safety = checkSafetyFilter(caption || 'New Vybe');
      if (!safety.allowed) {
        res.status(400).json({ error: safety.reason });
        return;
      }
      const isPrivate = Boolean(body.isPrivate);
      const mediaType =
        body.mediaType === 'video' || body.mediaType === 'image' ? body.mediaType : undefined;
      const cleanSoundId =
        typeof body.soundId === 'string' && body.soundId.trim()
          ? body.soundId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
          : undefined;
      const isSafeMediaRef = (
        val: unknown,
        maxLen: number,
        allowPrivatePath = false
      ): string | undefined => {
        if (typeof val !== 'string') return undefined;
        const s = val.trim();
        if (!s || s.length > maxLen) return undefined;
        if (s.startsWith('blob:') || s.startsWith('javascript:')) return undefined;
        if (allowPrivatePath && /^\/api\/media\/private\/[a-zA-Z0-9_-]+$/.test(s)) {
          return s;
        }
        if (
          s.startsWith('/uploads/') ||
          s.startsWith('https://') ||
          s.startsWith('data:image/jpeg;base64,') ||
          s.startsWith('data:image/png;base64,') ||
          s.startsWith('data:image/webp;base64,')
        ) {
          return s;
        }
        return undefined;
      };

      const cleanMediaUrl = isSafeMediaRef(body.mediaUrl, 2000, isPrivate);
      const cleanPosterUrl = isSafeMediaRef(body.posterUrl, 250_000, isPrivate);

      // Enforce verified persistent backing for video posts
      if (mediaType === 'video') {
        if (!cleanMediaUrl) {
          res.status(400).json({
            error: 'Video upload must finish saving to persistent storage before publishing (temporary blob URLs are not accepted).',
          });
          return;
        }
      }

      if (cleanMediaUrl?.startsWith('/api/media/private/')) {
        if (!isPrivate) {
          res.status(400).json({ error: 'Private encrypted media cannot be attached to a public post.' });
          return;
        }
        const privId = cleanMediaUrl.slice('/api/media/private/'.length).split('?')[0];
        const privRec = getPrivateMediaFile(privId);
        if (!privRec || privRec.ownerUid !== uid) {
          res.status(403).json({ error: 'Private media file was not found or is not owned by your account.' });
          return;
        }
        const privBytes = ensurePrivateUploadBytesOrRestore(privRec.storageFilename);
        if (!privBytes) {
          res.status(422).json({ error: 'Private video file is missing from persistent storage. Please re-upload.' });
          return;
        }
      } else if (cleanMediaUrl?.startsWith('/uploads/')) {
        const relPath = decodeURIComponent(cleanMediaUrl.slice('/uploads/'.length).split('?')[0]);
        const verifiedDiskPath = ensurePublicUploadExistsOrRestore(relPath);
        if (!verifiedDiskPath) {
          res.status(422).json({ error: 'Uploaded media file could not be verified in persistent storage. Please re-upload.' });
          return;
        }
      }

      if (cleanSoundId && !isPrivate) {
        const useRes = incrementStoredSoundUses(cleanSoundId);
        if (useRes.ok === false && useRes.status === 403) {
          res.status(403).json({ error: useRes.error });
          return;
        }
      }

      const linkedAsset =
        (typeof body.mediaId === 'string' && body.mediaId.trim()
          ? getMediaAssetById(body.mediaId.trim().slice(0, 80))
          : null) || (cleanMediaUrl ? getMediaAssetByPlaybackUrl(cleanMediaUrl) : null);
      const safeLinkedAsset = linkedAsset && linkedAsset.ownerUid === uid ? linkedAsset : null;

      const safeHashtags = Array.isArray(body.hashtags)
        ? body.hashtags
            .map((h) => String(h).trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 10)
        : [];
      const acctRecord = getUserAccountByUid(uid);
      try {
        const post = createServerSocialPost({
          id: typeof body.id === 'string' && body.id ? body.id.slice(0, 64) : undefined,
          authorUid: uid,
          authorHandle:
            acctRecord?.handle ||
            (typeof body.authorHandle === 'string' && body.authorHandle.trim()
              ? body.authorHandle.trim().slice(0, 40)
              : acct.handle),
          authorName:
            acctRecord?.displayName ||
            (typeof body.authorName === 'string' && body.authorName.trim()
              ? body.authorName.trim().slice(0, 50)
              : 'Vybe Creator'),
          authorAvatarUrl:
            isSafeMediaRef(body.authorAvatarUrl, 250_000, false) ?? acctRecord?.avatarUrl,
          caption,
          sound: typeof body.sound === 'string' ? body.sound.slice(0, 120) : undefined,
          soundId: cleanSoundId,
          soundStartSec: typeof body.soundStartSec === 'number' ? body.soundStartSec : undefined,
          soundEndSec: typeof body.soundEndSec === 'number' ? body.soundEndSec : undefined,
          videoVolume: typeof body.videoVolume === 'number' ? body.videoVolume : undefined,
          musicVolume: typeof body.musicVolume === 'number' ? body.musicVolume : undefined,
          visualTag: typeof body.visualTag === 'string' ? body.visualTag.slice(0, 60) : undefined,
          themeIndex: typeof body.themeIndex === 'number' ? body.themeIndex : 0,
          mediaUrl: cleanMediaUrl,
          posterUrl: cleanPosterUrl ?? safeLinkedAsset?.thumbnailUrl,
          mediaType,
          mediaId: safeLinkedAsset?.id,
          storagePath:
            safeLinkedAsset?.storagePath ??
            (typeof body.storagePath === 'string' &&
            /^vybe-uploads\/[a-z0-9_-]+\/[a-zA-Z0-9_-]+\/[^/]{1,180}$/.test(body.storagePath.trim()) &&
            body.storagePath.trim().includes(`/${uid}/`)
              ? body.storagePath.trim().slice(0, 500)
              : undefined),
          originalStoragePath: safeLinkedAsset?.originalStoragePath,
          mimeType:
            safeLinkedAsset?.mimeType ??
            (typeof body.mimeType === 'string' ? body.mimeType.slice(0, 120) : undefined),
          videoCodec:
            safeLinkedAsset?.videoCodec ??
            (typeof body.videoCodec === 'string' ? body.videoCodec.slice(0, 40) : undefined),
          audioCodec:
            safeLinkedAsset?.audioCodec ??
            (typeof body.audioCodec === 'string' ? body.audioCodec.slice(0, 40) : undefined),
          width:
            safeLinkedAsset?.width ??
            (typeof body.width === 'number' && Number.isFinite(body.width) && body.width > 0
              ? Math.round(body.width)
              : undefined),
          height:
            safeLinkedAsset?.height ??
            (typeof body.height === 'number' && Number.isFinite(body.height) && body.height > 0
              ? Math.round(body.height)
              : undefined),
          sourceWidth:
            safeLinkedAsset?.sourceWidth ??
            safeLinkedAsset?.width ??
            (typeof body.sourceWidth === 'number' && Number.isFinite(body.sourceWidth) && body.sourceWidth > 0
              ? Math.round(body.sourceWidth)
              : undefined),
          sourceHeight:
            safeLinkedAsset?.sourceHeight ??
            safeLinkedAsset?.height ??
            (typeof body.sourceHeight === 'number' && Number.isFinite(body.sourceHeight) && body.sourceHeight > 0
              ? Math.round(body.sourceHeight)
              : undefined),
          maxQuality:
            safeLinkedAsset?.maxQuality ??
            detectQualityTierFromDimensions(
              safeLinkedAsset?.sourceWidth ??
                safeLinkedAsset?.width ??
                (typeof body.sourceWidth === 'number' ? body.sourceWidth : body.width),
              safeLinkedAsset?.sourceHeight ??
                safeLinkedAsset?.height ??
                (typeof body.sourceHeight === 'number' ? body.sourceHeight : body.height)
            ),
          renditions:
            safeLinkedAsset?.renditions ??
            sanitizeVideoRenditions(
              body.renditions,
              safeLinkedAsset?.sourceWidth ??
                safeLinkedAsset?.width ??
                (typeof body.sourceWidth === 'number' ? body.sourceWidth : body.width),
              safeLinkedAsset?.sourceHeight ??
                safeLinkedAsset?.height ??
                (typeof body.sourceHeight === 'number' ? body.sourceHeight : body.height)
            ),
          durationSec:
            safeLinkedAsset?.durationSec ??
            (typeof body.durationSec === 'number' ? body.durationSec : undefined),
          fileSizeBytes:
            safeLinkedAsset?.sizeBytes ??
            (typeof body.fileSizeBytes === 'number' ? body.fileSizeBytes : undefined),
          videoStatus: safeLinkedAsset?.status ?? 'ready',
          clientRequestId:
            typeof body.clientRequestId === 'string'
              ? body.clientRequestId.trim().slice(0, 80)
              : undefined,
          isPrivate,
          category:
            typeof body.category === 'string' && body.category.trim()
              ? body.category.trim().slice(0, 40)
              : 'Creators',
          hashtags: safeHashtags,
        });
        invalidateUserRecommendationCache();
        res.status(201).json({ post, verified: true });
      } catch (err) {
        if (err instanceof Error && err.message === 'POST_OWNERSHIP_CONFLICT') {
          res.status(403).json({ error: 'Cannot overwrite a post owned by another account.' });
          return;
        }
        res.status(500).json({ error: 'Failed to persist post record.' });
      }
    }
  );

  app.get('/api/creators/profile', async (req: Request, res: Response) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim().slice(0, 128) : '';
    const handle = typeof req.query.handle === 'string' ? req.query.handle.trim().slice(0, 40) : '';
    if (!uid && !handle) {
      res.status(400).json({ error: 'Creator uid or handle query parameter is required.' });
      return;
    }

    let viewerUid: string | undefined;
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      try {
        const decoded = await verifyFirebaseIdToken(header.slice('Bearer '.length).trim());
        viewerUid = decoded.uid;
      } catch {
        // Optional auth for public creator profile reads
      }
    }

    const profile = getServerCreatorProfile({ uid, handle, viewerUid });
    if (!profile) {
      res.json({ found: false, profile: null });
      return;
    }
    res.json({ found: true, profile });
  });

  app.post(
    '/api/social/posts/:id/interact',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const postId = String(req.params.id || '').trim();
      const action = req.body?.action;
      if (
        action !== 'like' &&
        action !== 'view' &&
        action !== 'comment' &&
        action !== 'repost' &&
        action !== 'save' &&
        action !== 'share'
      ) {
        res.status(400).json({ error: 'Valid action (like, view, comment, repost, save, share) required.' });
        return;
      }
      const commentText =
        action === 'comment' && typeof req.body?.text === 'string' ? req.body.text.trim() : undefined;
      if (action === 'comment') {
        const safety = checkSafetyFilter(commentText || '');
        if (!safety.allowed) {
          res.status(400).json({ error: safety.reason });
          return;
        }
      }
      const risk = checkAndScoreInteractionRisk({
        uid,
        action,
        deviceId: sanitizeDeviceId(req.header('X-Vybe-Device-Id')),
        ipHash: hashIpAddress(req.ip),
        commentText,
      });
      if (!risk.allowed) {
        res.status(risk.code === 'ACCOUNT_SUSPENDED' ? 403 : 429).json({
          code: risk.code,
          error: risk.error,
          challenge: risk.challenge,
        });
        return;
      }
      const acctRecord = getUserAccountByUid(uid);
      const parentIdParam =
        action === 'comment' && typeof req.body?.parentId === 'string' && req.body.parentId.trim()
          ? req.body.parentId.trim()
          : null;
      const replyToHandleParam =
        action === 'comment' && typeof req.body?.replyToHandle === 'string' && req.body.replyToHandle.trim()
          ? req.body.replyToHandle.trim()
          : null;
      const replyToUidParam =
        action === 'comment' && typeof req.body?.replyToUid === 'string' && req.body.replyToUid.trim()
          ? req.body.replyToUid.trim()
          : null;
      const updated = interactServerSocialPost(
        postId,
        action,
        acctRecord?.handle,
        commentText,
        {
          actorUid: uid,
          watchMs: typeof req.body?.watchMs === 'number' ? req.body.watchMs : undefined,
          desiredState: typeof req.body?.desiredState === 'boolean' ? req.body.desiredState : undefined,
          parentId: parentIdParam,
          replyToHandle: replyToHandleParam,
          replyToUid: replyToUidParam,
        }
      );
      if (!updated) {
        res.status(404).json({ error: 'Post not found on server feed.' });
        return;
      }

      // Emit trusted social notifications (never notify self; respect blocks & idempotency)
      if (!updated.duplicateIgnored) {
        const actorName =
          acctRecord?.displayName ||
          acctRecord?.handle?.replace(/^@/, '') ||
          'Someone';
        const actorHandle = acctRecord?.handle || '';
        const actorAvatarUrl = acctRecord?.avatarUrl || '';
        const postAuthorAcct =
          (updated.authorUid ? getUserAccountByUid(updated.authorUid) : undefined) ||
          getUserAccountByHandle(updated.authorHandle);
        const postAuthorUid = postAuthorAcct?.uid || updated.authorUid;
        const postSnippet = String(updated.caption || '').trim().slice(0, 60);

        if (action === 'like' && updated.likedByMe && postAuthorUid && postAuthorUid !== uid) {
          notifyUserEvent({
            uid: postAuthorUid,
            kind: 'social',
            category: 'like',
            eventKey: `like:${postId}:${uid}`,
            senderUid: uid,
            senderHandle: actorHandle,
            senderName: actorName,
            senderAvatarUrl: actorAvatarUrl,
            entityType: 'post',
            entityId: postId,
            deepLink: `post:${postId}`,
            title: `${actorName} liked your post`,
            body: postSnippet ? `${actorName} liked "${postSnippet}"` : `${actorName} liked your post`,
          });
        } else if ((action === 'repost' && updated.repostedByMe) || action === 'share') {
          if (postAuthorUid && postAuthorUid !== uid) {
            notifyUserEvent({
              uid: postAuthorUid,
              kind: 'social',
              category: action === 'repost' ? 'repost' : 'share',
              eventKey: action === 'repost' ? `repost:${postId}:${uid}` : undefined,
              dedupeWindowMs: action === 'share' ? 10 * 60_000 : undefined,
              senderUid: uid,
              senderHandle: actorHandle,
              senderName: actorName,
              senderAvatarUrl: actorAvatarUrl,
              entityType: 'post',
              entityId: postId,
              deepLink: `post:${postId}`,
              title: `${actorName} shared your post`,
              body: postSnippet
                ? `${actorName} ${action === 'repost' ? 'reposted' : 'shared'} "${postSnippet}"`
                : `${actorName} ${action === 'repost' ? 'reposted' : 'shared'} your post`,
            });
          }
        } else if (action === 'comment' && commentText) {
          const latestComment =
            updated.comments && updated.comments.length > 0
              ? updated.comments[updated.comments.length - 1]
              : undefined;
          const commentId = updated.createdCommentId || latestComment?.id || `${Date.now()}`;
          const preview = commentText.slice(0, 120);
          const replyToHandle =
            updated.resolvedReplyToHandle ||
            (typeof req.body?.replyToHandle === 'string'
              ? req.body.replyToHandle.trim()
              : '');
          const replyToAcct = replyToHandle ? getUserAccountByHandle(replyToHandle) : undefined;
          const replyRecipientUid = updated.resolvedReplyToUid || replyToAcct?.uid || '';
          const notifiedUids = new Set<string>();

          if (replyRecipientUid && replyRecipientUid !== uid) {
            notifiedUids.add(replyRecipientUid);
            notifyUserEvent({
              uid: replyRecipientUid,
              kind: 'social',
              category: 'reply',
              eventKey: `reply:${postId}:${commentId}:${replyRecipientUid}`,
              senderUid: uid,
              senderHandle: actorHandle,
              senderName: actorName,
              senderAvatarUrl: actorAvatarUrl,
              entityType: 'post',
              entityId: postId,
              deepLink: `post:${postId}`,
              title: `${actorName} replied to your comment`,
              body: `${actorName} replied: "${preview}"`,
            });
          }

          if (postAuthorUid && postAuthorUid !== uid && !notifiedUids.has(postAuthorUid)) {
            notifiedUids.add(postAuthorUid);
            notifyUserEvent({
              uid: postAuthorUid,
              kind: 'social',
              category: 'comment',
              eventKey: `comment:${postId}:${commentId}:${postAuthorUid}`,
              senderUid: uid,
              senderHandle: actorHandle,
              senderName: actorName,
              senderAvatarUrl: actorAvatarUrl,
              entityType: 'post',
              entityId: postId,
              deepLink: `post:${postId}`,
              title: `${actorName} commented on your post`,
              body: `${actorName}: "${preview}"`,
            });
          }

          for (const mention of extractMentionHandles(commentText)) {
            const mentionedAcct = getUserAccountByHandle(mention);
            if (
              mentionedAcct?.uid &&
              mentionedAcct.uid !== uid &&
              !notifiedUids.has(mentionedAcct.uid)
            ) {
              notifiedUids.add(mentionedAcct.uid);
              notifyUserEvent({
                uid: mentionedAcct.uid,
                kind: 'social',
                category: 'mention',
                eventKey: `mention:${postId}:${commentId}:${mentionedAcct.uid}`,
                senderUid: uid,
                senderHandle: actorHandle,
                senderName: actorName,
                senderAvatarUrl: actorAvatarUrl,
                entityType: 'post',
                entityId: postId,
                deepLink: `post:${postId}`,
                title: `${actorName} mentioned you`,
                body: `${actorName} mentioned you in a comment: "${preview}"`,
              });
            }
          }
        }
      }

      res.json({ post: updated });
    }
  );

  app.get('/api/social/posts/:id/comments', async (req: Request, res: Response) => {
    const postId = String(req.params.id || '').trim();
    if (!postId) {
      res.status(400).json({ error: 'Post ID required.' });
      return;
    }
    const post = getServerSocialPostById(postId);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    let viewerUid: string | undefined;
    const authHeader = req.header('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await verifyFirebaseIdToken(authHeader.slice(7).trim());
        viewerUid = decoded?.uid;
      } catch {
        // Optional auth for public comment reading
      }
    }
    if (post.isPrivate && (!viewerUid || post.authorUid !== viewerUid)) {
      res.status(403).json({ error: 'Private post.' });
      return;
    }
    const limitRaw = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
    const offsetRaw = req.query.offset !== undefined ? Number(req.query.offset) : undefined;
    const page = listServerSocialCommentsPaginated(postId, {
      viewerUid,
      limit: Number.isFinite(limitRaw) ? limitRaw : undefined,
      offset: Number.isFinite(offsetRaw) ? offsetRaw : undefined,
    });
    res.setHeader('Cache-Control', viewerUid ? 'private, no-store' : 'no-store');
    res.json(page);
  });

  app.post(
    '/api/social/posts/:id/comments/:commentId/like',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const postId = String(req.params.id || '').trim();
      const commentId = String(req.params.commentId || '').trim();
      const desiredState =
        typeof req.body?.desiredState === 'boolean' ? req.body.desiredState : undefined;
      const result = toggleServerCommentLike(postId, commentId, uid, desiredState);
      if (!result.ok) {
        res.status(404).json({ error: result.error || 'Comment not found.' });
        return;
      }
      if (result.liked && result.commentAuthorUid && result.commentAuthorUid !== uid) {
        const acct = getUserAccountByUid(uid);
        const actorName = acct?.displayName || acct?.handle?.replace(/^@/, '') || 'Someone';
        notifyUserEvent({
          uid: result.commentAuthorUid,
          kind: 'social',
          category: 'like',
          eventKey: `comment_like:${postId}:${commentId}:${uid}`,
          senderUid: uid,
          senderHandle: acct?.handle || '',
          senderName: actorName,
          senderAvatarUrl: acct?.avatarUrl || '',
          entityType: 'post',
          entityId: postId,
          deepLink: `post:${postId}`,
          title: `${actorName} liked your comment`,
          body: result.commentText
            ? `${actorName} liked "${result.commentText.slice(0, 80)}"`
            : `${actorName} liked your comment`,
        });
      }
      res.json({
        ok: true,
        liked: result.liked,
        likesCount: result.likesCount,
        comments: result.comments,
      });
    }
  );

  app.patch(
    '/api/social/posts/:id/comments/:commentId',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const postId = String(req.params.id || '').trim();
      const commentId = String(req.params.commentId || '').trim();
      const nextText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const safety = checkSafetyFilter(nextText);
      if (!safety.allowed) {
        res.status(400).json({ error: safety.reason });
        return;
      }
      const adminUser =
        Boolean(req.authUser?.email_verified) &&
        req.authUser?.email?.toLowerCase() === ADMIN_EMAIL;
      const result = editServerSocialComment(postId, commentId, uid, nextText, adminUser);
      if (!result.ok) {
        res.status(result.status || 400).json({ error: result.error || 'Could not edit comment.' });
        return;
      }
      res.json({ ok: true, comments: result.comments });
    }
  );

  app.delete(
    '/api/social/posts/:id/comments/:commentId',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const postId = String(req.params.id || '').trim();
      const commentId = String(req.params.commentId || '').trim();
      const adminUser =
        Boolean(req.authUser?.email_verified) &&
        req.authUser?.email?.toLowerCase() === ADMIN_EMAIL;
      const result = deleteServerSocialComment(postId, commentId, uid, adminUser);
      if (!result.ok) {
        res.status(result.status || 400).json({ error: result.error || 'Could not delete comment.' });
        return;
      }
      res.json({ ok: true, deletedCount: result.deletedCount, comments: result.comments });
    }
  );

  app.get(
    '/api/social/follows',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(uid);
      res.json(getServerFollowStats(uid, acct.handle));
    }
  );

  app.post(
    '/api/social/follows/toggle',
    createRateLimiter(40, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const risk = checkAndScoreInteractionRisk({
        uid,
        action: 'follow',
        deviceId: sanitizeDeviceId(req.header('X-Vybe-Device-Id')),
        ipHash: hashIpAddress(req.ip),
      });
      if (!risk.allowed) {
        res.status(risk.code === 'ACCOUNT_SUSPENDED' ? 403 : 429).json({
          code: risk.code,
          error: risk.error,
          challenge: risk.challenge,
        });
        return;
      }
      const targetHandle = String(req.body?.targetHandle || '').trim();
      if (!targetHandle || targetHandle.length > 60) {
        res.status(400).json({ error: 'Valid targetHandle is required.' });
        return;
      }
      const desiredFollowing =
        typeof req.body?.desiredFollowing === 'boolean'
          ? req.body.desiredFollowing
          : undefined;
      const result = toggleServerFollow(uid, targetHandle, desiredFollowing);
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Could not update follow status.' });
        return;
      }
      invalidateUserRecommendationCache(uid);
      if (result.following) {
        const followerAcct = getUserAccountByUid(uid);
        const targetAcct = getUserAccountByHandle(targetHandle);
        if (targetAcct?.uid && targetAcct.uid !== uid) {
          const followerName =
            followerAcct?.displayName ||
            followerAcct?.handle?.replace(/^@/, '') ||
            'Someone';
          notifyUserEvent({
            uid: targetAcct.uid,
            kind: 'social',
            category: 'follow',
            eventKey: `follow:${uid}:${targetAcct.uid}`,
            senderUid: uid,
            senderHandle: followerAcct?.handle || '',
            senderName: followerName,
            senderAvatarUrl: followerAcct?.avatarUrl || '',
            entityType: 'profile',
            entityId: uid,
            deepLink: `profile:${followerAcct?.handle || uid}`,
            title: `${followerName} started following you`,
            body: `${followerName} (${followerAcct?.handle || 'member'}) started following you`,
          });
        }
      }
      res.json(result);
    }
  );

  app.get(
    '/api/social/messages',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const deliveredUpdates = markDirectMessagesDelivered({
        recipientUid: uid,
        recipientHandle: acct.handle,
      });
      if (deliveredUpdates.length > 0) {
        dispatchMessageStatusWs?.(deliveredUpdates);
      }
      const messages = listAllServerDirectMessagesForUser(uid, acct.handle).slice(0, 400);
      res.json({ messages });
    }
  );

  app.post(
    '/api/social/messages/ack-delivered',
    createRateLimiter(120, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(uid);
      const messageIds = Array.isArray(req.body?.messageIds)
        ? (req.body.messageIds as unknown[]).map((id) => String(id || '').trim()).filter(Boolean)
        : undefined;
      const updates = markDirectMessagesDelivered({
        recipientUid: uid,
        recipientHandle: acct.handle,
        messageIds,
      });
      if (updates.length > 0) {
        dispatchMessageStatusWs?.(updates);
      }
      res.json({ updates });
    }
  );

  app.post(
    '/api/social/messages/mark-read',
    createRateLimiter(120, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(uid);
      const threadId = typeof req.body?.threadId === 'string' ? req.body.threadId.trim().slice(0, 128) : undefined;
      const senderUid = typeof req.body?.senderUid === 'string' ? req.body.senderUid.trim().slice(0, 128) : undefined;
      const messageIds = Array.isArray(req.body?.messageIds)
        ? (req.body.messageIds as unknown[]).map((id) => String(id || '').trim()).filter(Boolean)
        : undefined;
      if (threadId && !isUserParticipantInThread(threadId, uid, acct.handle)) {
        res.status(403).json({ error: 'Not a participant in this conversation.' });
        return;
      }
      const updates = markConversationMessagesRead({
        recipientUid: uid,
        recipientHandle: acct.handle,
        threadId,
        senderUid,
        messageIds,
      });
      if (updates.length > 0) {
        dispatchMessageStatusWs?.(updates);
      }
      const unreadTotal = getUnreadNotificationCountForUid(uid);
      if (updates.length > 0 || threadId) {
        dispatchNotificationsReadWs?.(uid, {
          threadId,
          updatedIds: updates.map((u) => u.id),
          unreadTotal,
        });
      }
      res.json({ updates, unreadTotal });
    }
  );

  app.delete(
    '/api/social/messages/threads/:threadId',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const threadId = decodeURIComponent(String(req.params.threadId || '')).trim().slice(0, 128);
      if (!threadId) {
        res.status(400).json({ error: 'threadId is required.' });
        return;
      }
      const acct = ensureServerWallet(uid);
      const result = deleteServerDirectMessageThread({
        threadId,
        uid,
        handle: acct.handle,
      });
      if (!result.authorized) {
        res.status(403).json({ error: 'Not authorized to delete this conversation.' });
        return;
      }
      res.json({
        ok: true,
        deletedMessages: result.deletedMessages,
        deletedNotifications: result.deletedNotifications,
        unreadTotal: getUnreadNotificationCountForUid(uid),
      });
    }
  );

  app.post(
    '/api/chat/keys',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const { publicKeyJwk, signingKeyJwk, fingerprint, handle } = (req.body || {}) as {
        publicKeyJwk?: string;
        signingKeyJwk?: string;
        fingerprint?: string;
        handle?: string;
      };
      if (!publicKeyJwk || !fingerprint) {
        res.status(400).json({ error: 'publicKeyJwk and fingerprint are required.' });
        return;
      }
      try {
        const parsed = JSON.parse(publicKeyJwk) as Record<string, unknown>;
        if (parsed.kty !== 'EC' || parsed.crv !== 'P-256' || 'd' in parsed) {
          res.status(400).json({ error: 'Only public ECDH P-256 JWKs without private components may be registered.' });
          return;
        }
        if (signingKeyJwk) {
          const parsedSign = JSON.parse(signingKeyJwk) as Record<string, unknown>;
          if (parsedSign.kty !== 'EC' || parsedSign.crv !== 'P-256' || 'd' in parsedSign) {
            res.status(400).json({ error: 'Invalid public ECDSA signing key JWK.' });
            return;
          }
        }
      } catch {
        res.status(400).json({ error: 'Malformed public key JWK JSON.' });
        return;
      }

      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const bundle = upsertUserE2eeKeyBundle({
        uid,
        handle: handle && String(handle).trim() ? String(handle).trim() : acct.handle,
        publicKeyJwk,
        signingKeyJwk,
        fingerprint,
      });
      res.json({ keyBundle: bundle });
    }
  );

  app.get(
    '/api/chat/keys/:handle',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const handleParam = decodeURIComponent(String(req.params.handle || '').trim());
      const uidParam = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
      if (!handleParam && !uidParam) {
        res.status(400).json({ error: 'Target uid or handle is required.' });
        return;
      }
      const keyBundle = getUserE2eePublicKeyBundle({
        uid: uidParam || undefined,
        handle: handleParam || undefined,
      });
      res.json({ keyBundle });
    }
  );

  app.post(
    '/api/social/messages',
    createRateLimiter(40, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        threadId?: string;
        conversationId?: string;
        recipientUid?: string;
        recipientHandle?: string;
        senderHandle?: string;
        text?: string;
        messageType?: DirectMessageType;
        mediaUrl?: string;
        mimeType?: string;
        fileName?: string;
        fileSize?: number;
        durationSec?: number;
        clientRequestId?: string;
        clientMessageId?: string;
        e2eeVersion?: string;
        e2eeSenderPubJwk?: string;
        e2eeIv?: string;
        e2eeMac?: string;
      };
      const threadId = String(body.threadId || '').trim().slice(0, 128);
      const conversationId = typeof body.conversationId === 'string' ? body.conversationId.trim().slice(0, 128) : undefined;
      const recipientUid = typeof body.recipientUid === 'string' ? body.recipientUid.trim().slice(0, 128) : undefined;
      const recipientHandle = String(body.recipientHandle || '').trim().slice(0, 60);
      const isE2eeEnvelope =
        body.e2eeVersion === 'vybe-e2ee-v1' &&
        typeof body.text === 'string' &&
        body.text.startsWith('vybe:e2ee:');
      const text = String(body.text || '').trim().slice(0, isE2eeEnvelope ? 4096 : 1000);
      const messageType: DirectMessageType =
        body.messageType === 'voice' ||
        body.messageType === 'image' ||
        body.messageType === 'video' ||
        body.messageType === 'file'
          ? body.messageType
          : 'text';
      const rawMediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim().slice(0, 1000) : '';
      if (
        rawMediaUrl &&
        !rawMediaUrl.startsWith('/uploads/') &&
        !rawMediaUrl.startsWith('/api/media/private/') &&
        !rawMediaUrl.startsWith('https://')
      ) {
        res.status(400).json({ error: 'Invalid mediaUrl scheme.' });
        return;
      }
      if (!threadId || (!recipientHandle && !recipientUid)) {
        res.status(400).json({ error: 'threadId and recipient identifier are required.' });
        return;
      }
      if (!text && !rawMediaUrl) {
        res.status(400).json({ error: 'Message text or media attachment is required.' });
        return;
      }
      if (text && !isE2eeEnvelope) {
        const safety = checkSafetyFilter(text);
        if (!safety.allowed) {
          res.status(400).json({ error: safety.reason });
          return;
        }
      }
      const fileSize =
        typeof body.fileSize === 'number' && Number.isFinite(body.fileSize)
          ? body.fileSize
          : undefined;
      if (fileSize !== undefined && (fileSize < 0 || fileSize > 25 * 1024 * 1024)) {
        res.status(413).json({ error: 'Attachment fileSize exceeds 25 MB limit.' });
        return;
      }
      const durationSec =
        typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
          ? Math.max(0, Math.min(3600, body.durationSec))
          : undefined;

      const acct = ensureServerWallet(uid);
      const senderHandle =
        acct.handle ||
        (typeof body.senderHandle === 'string' && body.senderHandle.trim()
          ? body.senderHandle.trim().slice(0, 60)
          : `@user_${uid.slice(0, 6)}`);
      const { message: msg, duplicate } = createServerDirectMessageWithStatus({
        threadId,
        conversationId,
        senderUid: uid,
        senderHandle,
        recipientUid,
        recipientHandle,
        text: text || (body.fileName ? String(body.fileName).slice(0, 120) : `[${messageType}]`),
        messageType,
        mediaUrl: rawMediaUrl || undefined,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
        fileSize,
        durationSec,
        clientRequestId:
          typeof body.clientMessageId === 'string' && body.clientMessageId.trim()
            ? body.clientMessageId.trim()
            : typeof body.clientRequestId === 'string'
            ? body.clientRequestId.trim()
            : undefined,
        e2eeVersion: isE2eeEnvelope || body.e2eeVersion ? String(body.e2eeVersion).slice(0, 32) : undefined,
        e2eeSenderPubJwk:
          typeof body.e2eeSenderPubJwk === 'string' ? body.e2eeSenderPubJwk.slice(0, 1024) : undefined,
        e2eeIv: typeof body.e2eeIv === 'string' ? body.e2eeIv.slice(0, 128) : undefined,
        e2eeMac: typeof body.e2eeMac === 'string' ? body.e2eeMac.slice(0, 256) : undefined,
      });
      if (!duplicate) {
        dispatchDirectMessageWs?.(msg);
        if (msg.recipientUid && msg.recipientUid !== uid) {
          const senderAcct = getUserAccountByUid(uid);
          const recipientAcct = getUserAccountByUid(msg.recipientUid);
          const senderName =
            senderAcct?.displayName || msg.senderHandle.replace(/^@/, '') || 'Member';
          const preview = buildDmNotificationPreview({
            messageType: msg.messageType,
            text: msg.text,
            fileName: msg.fileName,
            durationSec: msg.durationSec,
            isE2ee: Boolean(msg.e2eeVersion),
          });
          const isGroup = msg.threadId.startsWith('grp-');
          const isRequest =
            !isGroup &&
            recipientAcct?.allowMessagesFrom === 'followers';
          notifyUserEvent({
            uid: msg.recipientUid,
            kind: 'dm',
            category: isGroup ? 'group_message' : isRequest ? 'message_request' : 'dm',
            senderUid: uid,
            senderHandle: msg.senderHandle,
            senderName,
            senderAvatarUrl: senderAcct?.avatarUrl || '',
            threadId: msg.conversationId || msg.threadId,
            sourceMessageId: msg.id,
            entityType: 'thread',
            entityId: msg.conversationId || msg.threadId,
            deepLink: `thread:${msg.conversationId || msg.threadId}`,
            title: isGroup ? `${senderName} in group chat` : isRequest ? `Message request from ${senderName}` : senderName,
            body: preview,
          });
        }
      }
      res.status(duplicate ? 200 : 201).json({ message: msg, duplicate });
    }
  );

  // Real-time User Notifications & FCM Token Registration
  app.get(
    '/api/notifications',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const limit = Number(req.query.limit ?? 80);
      const rawFilter = typeof req.query.filter === 'string' ? req.query.filter.trim() : 'all';
      const rawKind = typeof req.query.kind === 'string' ? req.query.kind.trim() : undefined;
      const notifications = listUserNotificationsForUid(
        uid,
        Number.isFinite(limit) ? limit : 80,
        {
          kind: rawFilter === 'profile_view' ? 'profile_view' : rawKind,
          unreadOnly: rawFilter === 'unread',
          readOnly: rawFilter === 'read',
        }
      );
      const unreadTotal = getUnreadNotificationCountForUid(uid);
      res.json({
        notifications,
        unreadTotal,
      });
    }
  );

  app.post(
    '/api/notifications/read',
    createRateLimiter(120, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const threadId = typeof req.body?.threadId === 'string' ? req.body.threadId.trim().slice(0, 128) : undefined;
      const kind = typeof req.body?.kind === 'string' ? req.body.kind.trim().slice(0, 40) : undefined;
      const all = req.body?.all === true;
      const notificationIds = Array.isArray(req.body?.notificationIds)
        ? (req.body.notificationIds as unknown[]).map((id) => String(id || '').trim()).filter(Boolean)
        : undefined;
      const result = markUserNotificationsRead({
        uid,
        threadId,
        kind,
        notificationIds,
        all,
      });
      dispatchNotificationsReadWs?.(uid, {
        threadId,
        updatedIds: result.updatedIds,
        unreadTotal: result.unreadTotal,
        all,
      });
      res.json({ ok: true, ...result });
    }
  );

  app.delete(
    '/api/notifications/:id',
    createRateLimiter(120, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ error: 'Notification ID is required.' });
        return;
      }
      const result = deleteUserNotifications({ uid, notificationIds: [id] });
      dispatchNotificationsReadWs?.(uid, {
        updatedIds: result.deletedIds,
        unreadTotal: result.unreadTotal,
        all: false,
      });
      res.json({ ok: true, ...result });
    }
  );

  app.delete(
    '/api/notifications',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const mode = typeof req.query.mode === 'string' ? req.query.mode : req.body?.mode;
      const readOnly = mode === 'read' || req.body?.readOnly === true;
      const all = !readOnly && (mode === 'all' || req.body?.all === true);
      const notificationIds = Array.isArray(req.body?.notificationIds)
        ? (req.body.notificationIds as unknown[]).map((id) => String(id || '').trim()).filter(Boolean)
        : undefined;
      const result = deleteUserNotifications({
        uid,
        notificationIds,
        readOnly,
        all: all || (!readOnly && !notificationIds?.length),
      });
      dispatchNotificationsReadWs?.(uid, {
        updatedIds: result.deletedIds,
        unreadTotal: result.unreadTotal,
        all,
      });
      res.json({ ok: true, ...result });
    }
  );

  app.post(
    '/api/notifications/fcm-token',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token) {
        res.status(400).json({ error: 'FCM registration token is required.' });
        return;
      }
      upsertUserPushToken({
        uid,
        token,
        platform: typeof req.body?.platform === 'string' ? req.body.platform : 'web',
        deviceLabel: typeof req.body?.deviceLabel === 'string' ? req.body.deviceLabel : '',
      });
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/notifications/fcm-token',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (token) {
        deleteUserPushToken({ uid, token });
      }
      res.json({ ok: true });
    }
  );

  // Authoritative Online Presence Endpoints (Heartbeat, Multi-Session & Offline Beacon)
  app.get('/api/presence', async (req: Request, res: Response) => {
    const rawUids = typeof req.query.uids === 'string' ? req.query.uids : '';
    const uids = rawUids
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean)
      .slice(0, 120);
    const callerUid = await resolveOptionalAuthUid(req);
    const presence = getUsersPresenceMap(uids);
    const selfRecord = callerUid ? getUserPresenceRecord(callerUid) : null;
    res.json({
      presence,
      ...(callerUid
        ? {
            self: selfRecord ?? {
              uid: callerUid,
              online: false,
              invisible: false,
              activeSessions: 0,
              lastSeenAt: new Date().toISOString(),
            },
          }
        : {}),
    });
  });

  app.post(
    '/api/presence/heartbeat',
    createRateLimiter(180, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const sessionId =
        (typeof req.body?.sessionId === 'string' && req.body.sessionId.trim().slice(0, 80)) ||
        'http_default';
      const invisibleOverride =
        typeof req.body?.invisible === 'boolean' ? req.body.invisible : undefined;
      const status = touchPresenceHeartbeat?.(uid, sessionId, undefined, invisibleOverride);
      res.json({
        ok: true,
        presence: status ?? getUserPresenceRecord(uid),
      });
    }
  );

  app.post(
    '/api/presence/status',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const invisible = Boolean(req.body?.invisible);
      const sessionId =
        (typeof req.body?.sessionId === 'string' && req.body.sessionId.trim().slice(0, 80)) ||
        'http_default';
      const status = touchPresenceHeartbeat?.(uid, sessionId, undefined, invisible);
      res.json({
        ok: true,
        presence: status ?? getUserPresenceRecord(uid),
      });
    }
  );

  app.post(
    '/api/presence/offline',
    createRateLimiter(60, 60_000),
    express.text({ type: '*/*', limit: '16kb' }),
    async (req: Request, res: Response) => {
      let bodyObj: Record<string, unknown> = {};
      if (typeof req.body === 'string' && req.body.trim()) {
        try {
          bodyObj = JSON.parse(req.body) as Record<string, unknown>;
        } catch {
          bodyObj = {};
        }
      } else if (req.body && typeof req.body === 'object') {
        bodyObj = req.body as Record<string, unknown>;
      }
      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
      const token =
        bearerToken || (typeof bodyObj.token === 'string' ? bodyObj.token.trim() : '');
      if (!token) {
        res.status(401).json({ error: 'Authentication token required.' });
        return;
      }
      try {
        const decoded = await verifyFirebaseIdToken(token);
        const allSessions = bodyObj.allSessions === true;
        const sessionId = allSessions
          ? undefined
          : typeof bodyObj.sessionId === 'string' && bodyObj.sessionId.trim()
          ? bodyObj.sessionId.trim().slice(0, 80)
          : undefined;
        const status = dropPresenceSession?.(decoded.uid, sessionId);
        res.json({ ok: true, presence: status });
      } catch {
        res.status(401).json({ error: 'Invalid or expired authentication token.' });
      }
    }
  );

  // Friends, Friend Requests, Search & Secure Hashed Contact Matching
  app.get(
    '/api/friends/overview',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const preferredHandle =
        typeof req.query.handle === 'string' && req.query.handle.trim()
          ? req.query.handle.trim()
          : acct.handle;
      res.json(getFriendsOverview(uid, preferredHandle));
    }
  );

  app.get('/api/users/resolve', async (req: Request, res: Response) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim().slice(0, 128) : '';
    const handle = typeof req.query.handle === 'string' ? req.query.handle.trim().slice(0, 60) : '';
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (!uid && !handle && !query) {
      res.status(400).json({ error: 'uid, handle, or q is required.' });
      return;
    }
    const resolved = resolvePublicVybeUser({ uid, handle, query });
    res.json({ user: resolved });
  });

  app.get('/api/users/search', async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
    const limit = Math.max(1, Math.min(40, Number(req.query.limit ?? 20)));
    res.json({ users: searchPublicVybeUsers({ viewerUid: uid, query, limit }) });
  });

  app.get(
    '/api/friends/search',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const query = typeof req.query.q === 'string' ? req.query.q : '';
      const preferredHandle =
        typeof req.query.handle === 'string' && req.query.handle.trim()
          ? req.query.handle.trim()
          : acct.handle;
      res.json({ users: searchVybeUsers(uid, preferredHandle, query) });
    }
  );

  app.post(
    '/api/friends/request',
    createRateLimiter(40, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const body = (req.body || {}) as {
        senderHandle?: string;
        displayName?: string;
        targetUid?: string;
        targetHandle?: string;
        targetName?: string;
        targetCity?: string;
        targetBio?: string;
      };
      const targetHandle = String(body.targetHandle || '').trim();
      if (!targetHandle) {
        res.status(400).json({ error: 'targetHandle is required.' });
        return;
      }
      const callerHandle =
        typeof body.senderHandle === 'string' && body.senderHandle.trim()
          ? body.senderHandle.trim()
          : acct.handle;
      const result = sendFriendRequest({
        uid,
        handle: callerHandle,
        displayName: body.displayName,
        targetUid: body.targetUid,
        targetHandle,
        targetName: body.targetName,
        targetCity: body.targetCity,
        targetBio: body.targetBio,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Could not send friend request.' });
        return;
      }
      const targetAcct =
        (body.targetUid ? getUserAccountByUid(body.targetUid) : undefined) ||
        getUserAccountByHandle(targetHandle);
      if (targetAcct?.uid && targetAcct.uid !== uid) {
        const senderAcct = getUserAccountByUid(uid);
        const senderName =
          senderAcct?.displayName || body.displayName || callerHandle.replace(/^@/, '') || 'Member';
        notifyUserEvent({
          uid: targetAcct.uid,
          kind: 'social',
          category: 'friend_request',
          eventKey: `friend_req:${result.requestId || `${uid}:${targetAcct.uid}`}`,
          senderUid: uid,
          senderHandle: senderAcct?.handle || callerHandle,
          senderName,
          senderAvatarUrl: senderAcct?.avatarUrl || '',
          entityType: 'profile',
          entityId: uid,
          deepLink: `profile:${senderAcct?.handle || callerHandle}`,
          title: 'New connection request',
          body: `${senderName} sent you a connection request`,
        });
      }
      res.json({
        ok: true,
        status: result.status,
        requestId: result.requestId,
        overview: getFriendsOverview(uid, callerHandle),
      });
    }
  );

  app.post(
    '/api/friends/respond',
    createRateLimiter(40, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const body = (req.body || {}) as {
        requestId?: string;
        action?: 'accept' | 'decline';
        handle?: string;
      };
      if (!body.requestId || (body.action !== 'accept' && body.action !== 'decline')) {
        res.status(400).json({ error: 'requestId and action (accept or decline) are required.' });
        return;
      }
      const callerHandle =
        typeof body.handle === 'string' && body.handle.trim() ? body.handle.trim() : acct.handle;
      const result = respondToFriendRequest({
        uid,
        handle: callerHandle,
        requestId: body.requestId,
        action: body.action,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Unable to update friend request.' });
        return;
      }
      if (body.action === 'accept' && result.requesterUid && result.requesterUid !== uid) {
        const accepterAcct = getUserAccountByUid(uid);
        const accepterName = accepterAcct?.displayName || callerHandle.replace(/^@+/, '');
        notifyUserEvent({
          uid: result.requesterUid,
          kind: 'social',
          category: 'friend_accepted',
          eventKey: `friend_accept:${body.requestId}`,
          senderUid: uid,
          senderHandle: callerHandle,
          senderName: accepterName,
          senderAvatarUrl: accepterAcct?.avatarUrl,
          entityType: 'profile',
          entityId: callerHandle,
          deepLink: `profile:${callerHandle}`,
          title: 'Friend request accepted',
          body: `${accepterName} accepted your friend request.`,
        });
      }
      res.json({
        ok: true,
        status: result.status,
        overview: getFriendsOverview(uid, callerHandle),
      });
    }
  );

  app.post(
    '/api/friends/remove',
    createRateLimiter(40, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const body = (req.body || {}) as {
        requestId?: string;
        targetHandle?: string;
        handle?: string;
      };
      const callerHandle =
        typeof body.handle === 'string' && body.handle.trim() ? body.handle.trim() : acct.handle;
      const result = removeFriendOrCancelRequest({
        uid,
        handle: callerHandle,
        requestId: body.requestId,
        targetHandle: body.targetHandle,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Unable to remove friend.' });
        return;
      }
      res.json({
        ok: true,
        overview: getFriendsOverview(uid, callerHandle),
      });
    }
  );

  app.post(
    '/api/friends/contacts/match',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const body = (req.body || {}) as {
        handle?: string;
        selfPhoneHash?: string;
        entries?: Array<{ contactId: string; displayName: string; phoneHashes: string[] }>;
      };
      const callerHandle =
        typeof body.handle === 'string' && body.handle.trim() ? body.handle.trim() : acct.handle;
      const result = matchHashedContacts({
        uid,
        handle: callerHandle,
        selfPhoneHash: body.selfPhoneHash,
        entries: Array.isArray(body.entries) ? body.entries : [],
      });
      res.json(result);
    }
  );

  app.post(
    '/api/friends/contacts/revoke',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      clearHashedContactRegistration(uid);
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/profile/check-username',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const raw = typeof req.query.username === 'string' ? req.query.username : '';
      const result = checkServerHandleAvailability(uid, raw, {
        isOfficialVerifiedEmail: isVerifiedAdmin(req.authUser),
      });
      res.json(result);
    }
  );

  app.get('/api/verification/official', (_req: Request, res: Response) => {
    res.json(getPublicVerificationRegistry());
  });

  app.post(
    '/api/economy/profile-sync',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const isOfficialAdmin = isVerifiedAdmin(req.authUser);
      const existingAcct = getUserAccountByUid(uid);
      const explicitHandleChange = req.body?.explicitUsernameUpdate === true;
      const requestedRawHandle = String(
        req.body?.handle ||
          existingAcct?.handle ||
          (isOfficialAdmin
            ? '@vybeconnect01'
            : req.authUser?.email
            ? `@${req.authUser.email.split('@')[0]}`
            : `@user_${uid.slice(0, 6)}`)
      );

      let finalHandle = existingAcct?.handle || requestedRawHandle;
      if (explicitHandleChange || !existingAcct) {
        const availability = checkServerHandleAvailability(uid, requestedRawHandle, {
          isOfficialVerifiedEmail: isOfficialAdmin,
        });
        if (!availability.available) {
          if (explicitHandleChange) {
            const isFormatError = !availability.error?.includes('already taken') && !availability.error?.includes('reserved');
            res.status(isFormatError ? 400 : 409).json({
              error: availability.error || 'Username is unavailable.',
              normalizedHandle: availability.normalizedHandle,
            });
            return;
          }
          // Passive first-time registration fallback: keep valid format and disambiguate cleanly
          const cleanBase = requestedRawHandle
            .replace(/^@+/, '')
            .replace(/[^a-zA-Z0-9_.]/g, '')
            .slice(0, 17) || 'member';
          finalHandle = `@${cleanBase}_${uid.slice(0, 4).toLowerCase()}`;
        } else {
          finalHandle = availability.normalizedHandle;
        }
      }

      const sanitizeMediaField = (val: unknown): string | null | undefined => {
        if (val === null) return null;
        if (typeof val !== 'string') return undefined;
        const s = val.trim();
        if (!s) return '';
        if (s.length > 350_000) return undefined;
        if (
          s.startsWith('/uploads/') ||
          s.startsWith('https://') ||
          s.startsWith('data:image/jpeg;base64,') ||
          s.startsWith('data:image/png;base64,') ||
          s.startsWith('data:image/webp;base64,')
        ) {
          return s;
        }
        return undefined;
      };

      const sanitizeExternalUrl = (val: unknown): { ok: boolean; value?: string; error?: string } => {
        if (typeof val !== 'string') return { ok: true, value: undefined };
        const trimmed = val.trim().slice(0, 240);
        if (!trimmed) return { ok: true, value: '' };
        const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
        try {
          const parsed = new URL(normalized);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return { ok: false, error: 'Links must start with https:// or http://.' };
          }
          return { ok: true, value: parsed.toString() };
        } catch {
          return { ok: false, error: 'Please enter a valid website or social URL.' };
        }
      };

      const safeWebsite = sanitizeExternalUrl(req.body?.websiteUrl);
      if (!safeWebsite.ok) {
        res.status(400).json({ error: safeWebsite.error });
        return;
      }
      const safeSocial = sanitizeExternalUrl(req.body?.socialLink);
      if (!safeSocial.ok) {
        res.status(400).json({ error: safeSocial.error });
        return;
      }

      const safeAvatarUrl = sanitizeMediaField(req.body?.avatarUrl);
      const safeCoverUrl = sanitizeMediaField(req.body?.coverUrl);
      const rawAllowMessages = req.body?.allowMessagesFrom;
      const allowMessagesFrom =
        rawAllowMessages === 'everyone' ||
        rawAllowMessages === 'followers' ||
        rawAllowMessages === 'nobody'
          ? rawAllowMessages
          : undefined;
      if (rawAllowMessages !== undefined && !allowMessagesFrom) {
        res.status(400).json({ error: 'Invalid allowMessagesFrom preference.' });
        return;
      }
      const rawProfileVisibility = req.body?.profileVisibility;
      const profileVisibility =
        rawProfileVisibility === 'public' || rawProfileVisibility === 'followers'
          ? rawProfileVisibility
          : undefined;
      if (rawProfileVisibility !== undefined && !profileVisibility) {
        res.status(400).json({ error: 'Invalid profileVisibility preference.' });
        return;
      }
      const rawProfileViewsVis = req.body?.profileViewsVisibility;
      const profileViewsVisibility =
        rawProfileViewsVis === 'everyone' ||
        rawProfileViewsVis === 'followers' ||
        rawProfileViewsVis === 'nobody'
          ? rawProfileViewsVis
          : undefined;
      if (rawProfileViewsVis !== undefined && !profileViewsVisibility) {
        res.status(400).json({ error: 'Invalid profileViewsVisibility preference.' });
        return;
      }
      const profileViewNotifications =
        typeof req.body?.profileViewNotifications === 'boolean'
          ? req.body.profileViewNotifications
          : undefined;
      const language =
        typeof req.body?.language === 'string' && req.body.language.trim().length > 0
          ? req.body.language.trim().slice(0, 40)
          : undefined;

      const acct = upsertServerUserAccount({
        uid,
        handle: finalHandle,
        displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
        email: req.authUser?.email || '',
        role: isOfficialAdmin ? 'admin' : 'creator',
        ageVerified: req.body?.ageVerified !== false,
        avatarUrl: safeAvatarUrl,
        coverUrl: safeCoverUrl,
        bio: typeof req.body?.bio === 'string' ? req.body.bio : undefined,
        location: typeof req.body?.location === 'string' ? req.body.location : undefined,
        websiteUrl: safeWebsite.value,
        socialLink: safeSocial.value,
        interests: Array.isArray(req.body?.interests) ? req.body.interests : undefined,
        allowMessagesFrom,
        profileVisibility,
        profileViewsVisibility,
        profileViewNotifications,
        language,
        isOfficialVerifiedEmail: isOfficialAdmin,
      });
      const wallet = ensureServerWallet(uid, acct.handle);
      res.json({ account: acct, wallet });
    }
  );

  app.get(
    '/api/economy/wallet',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const existingAccount = getUserAccountByUid(uid);
      const fallbackHandle = req.authUser?.email
        ? `@${req.authUser.email.split('@')[0]}`
        : `@user_${uid.slice(0, 6)}`;
      const authoritativeHandle = existingAccount?.handle || fallbackHandle;
      const wallet = ensureServerWallet(uid, authoritativeHandle);
      const account = existingAccount ?? upsertServerUserAccount({
        uid,
        handle: wallet.handle,
        email: req.authUser?.email || '',
        isOfficialVerifiedEmail: isVerifiedAdmin(req.authUser),
      });
      res.json({
        wallet,
        accountStatus: account.accountStatus,
        verified: Boolean(account.verified),
        isOfficialAccount: Boolean(account.isOfficialAccount),
        vipDepositLimitUsd: account.vipDepositLimitUsd ?? 500,
        preferences: {
          allowMessagesFrom: account.allowMessagesFrom ?? 'everyone',
          profileVisibility: account.profileVisibility ?? 'public',
          language: account.language ?? 'English',
        },
        paymentTransactions: listUserPaymentTransactions(uid),
        walletTransactions: listUserWalletTransactions(uid),
        walletLedger: listUserWalletLedger(uid),
        vipLimitRequests: listVipLimitRequests(uid),
        giftTransactions: listGiftTransactionsForUser(uid, wallet.handle).slice(0, 100),
        payoutReceipts: listPayoutReceiptsForUid(uid, false),
        earningsSummary: getCreatorEarningsSummary(uid, wallet.handle),
      });
    }
  );

  app.get(
    '/api/wallet/ledger',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const limit = Math.min(300, Math.max(1, Number(req.query.limit ?? 150) || 150));
      res.json({ ledger: listUserWalletLedger(uid, limit) });
    }
  );

  app.get(
    '/api/wallet/vip-limit-requests',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = getUserAccountByUid(uid);
      res.json({
        vipDepositLimitUsd: acct?.vipDepositLimitUsd ?? 500,
        requests: listVipLimitRequests(uid),
      });
    }
  );

  app.post(
    '/api/wallet/vip-limit-request',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const handle = req.authUser?.email
        ? `@${req.authUser.email.split('@')[0]}`
        : `@user_${uid.slice(0, 6)}`;
      const wallet = ensureServerWallet(uid, handle);
      const requestedMaxUsd = Number(req.body?.requestedMaxUsd ?? 0);
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const result = createVipLimitRequest({
        uid,
        handle: wallet.handle,
        requestedMaxUsd,
        reason,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ok: true, request: result.request });
    }
  );

  app.post(
    '/api/economy/gift/send',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const {
        clientRequestId,
        senderHandle,
        recipientUid,
        recipientHandle,
        giftId,
        quantity,
        fundingSource,
        contextType,
        contextId,
      } = req.body as {
        clientRequestId?: string;
        senderHandle?: string;
        recipientUid?: string;
        recipientHandle?: string;
        giftId?: string;
        quantity?: number;
        fundingSource?: GiftFundingSource;
        contextType?: 'video' | 'live' | 'profile' | 'chat';
        contextId?: string;
      };

      if (!giftId || !recipientHandle) {
        res.status(400).json({ error: 'giftId and recipientHandle are required.' });
        return;
      }

      const resolvedContextType =
        contextType === 'live' || contextType === 'profile' || contextType === 'chat'
          ? contextType
          : 'video';
      const resolvedContextId = String(contextId || 'feed');
      if (resolvedContextType === 'live') {
        const activeHostUid =
          roomHostUid.get(resolvedContextId) || roomHostUid.get('global-live');
        if (activeHostUid) {
          if (uid === activeHostUid) {
            res.status(403).json({
              error: 'Hosts cannot send virtual gifts during their own Live stream.',
            });
            return;
          }
          const targetAcct =
            (recipientUid ? getUserAccountByUid(recipientUid) : undefined) ||
            getUserAccountByHandle(recipientHandle);
          if (!targetAcct || targetAcct.uid !== activeHostUid) {
            res.status(403).json({
              error: 'In Live streams, virtual gifts can only be sent to the active host.',
            });
            return;
          }
        }
      }

      const result = sendAuthoritativeGift({
        clientRequestId: String(
          clientRequestId || `srv_${uid}_${giftId}_${Date.now()}`
        ),
        senderUid: uid,
        senderHandle: String(
          senderHandle || (req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@member')
        ),
        recipientUid,
        recipientHandle,
        giftId,
        quantity: Number(quantity ?? 1),
        fundingSource:
          fundingSource === 'demo'
            ? 'demo'
            : fundingSource === 'bonus'
            ? 'bonus'
            : 'purchased',
        contextType:
          contextType === 'live' || contextType === 'profile' || contextType === 'chat'
            ? contextType
            : 'video',
        contextId: String(contextId || 'feed'),
      });

      if (!result.ok) {
        res.status(result.statusCode).json({ error: result.error });
        return;
      }

      if (!result.duplicate) {
        const resolvedGift = getResolvedGiftCatalogue().find(
          (g) => g.id === result.giftEvent.giftId
        );
        const deliveryPayload = {
          type: 'gift:delivered',
          roomId: 'global-live',
          payload: {
            giftEvent: result.giftEvent,
            gift: resolvedGift
              ? {
                  id: resolvedGift.id,
                  safariId: resolvedGift.safariId,
                  name: resolvedGift.name,
                  emoji: resolvedGift.emoji,
                  category: resolvedGift.category,
                  rarity: resolvedGift.rarity,
                  animationLevel: resolvedGift.animationLevel,
                  animationType: resolvedGift.animationType,
                  soundEffect: resolvedGift.soundEffect,
                  artworkUrl: resolvedGift.artworkUrl,
                  model3dUrl: resolvedGift.model3dUrl,
                  isDemo: Boolean(result.giftEvent.isDemo),
                }
              : undefined,
          },
        };
        broadcastToRoom('global-live', deliveryPayload);
        if (result.giftEvent.contextId && result.giftEvent.contextId !== 'global-live') {
          broadcastToRoom(result.giftEvent.contextId, deliveryPayload);
        }
        const recipAcct =
          (result.giftEvent.recipientUid
            ? getUserAccountByUid(result.giftEvent.recipientUid)
            : undefined) || getUserAccountByHandle(result.giftEvent.recipientHandle);
        const senderAcct = getUserAccountByUid(uid);
        const senderName =
          senderAcct?.displayName ||
          result.giftEvent.senderHandle.replace(/^@/, '') ||
          'Supporter';
        if (recipAcct?.uid && recipAcct.uid !== uid) {
          notifyUserEvent({
            uid: recipAcct.uid,
            kind: 'gift',
            category: 'gift_received',
            eventKey: `gift:${result.giftEvent.id}`,
            senderUid: uid,
            senderHandle: result.giftEvent.senderHandle,
            senderName,
            senderAvatarUrl: senderAcct?.avatarUrl || '',
            entityType: 'gift',
            entityId: result.giftEvent.id,
            deepLink: 'wallet',
            metadata: {
              giftId: result.giftEvent.giftId,
              giftName: result.giftEvent.giftName,
              quantity: result.giftEvent.quantity,
              creatorShareKes: result.giftEvent.creatorShareKes,
              isDemo: Boolean(result.giftEvent.isDemo),
            },
            title: result.giftEvent.isDemo
              ? `[DEMO] ${resolvedGift?.emoji || '🎁'} Test gift from ${senderName}`
              : `${resolvedGift?.emoji || '🎁'} Gift received from ${senderName}`,
            body: result.giftEvent.isDemo
              ? `${senderName} sent ${result.giftEvent.quantity}x ${result.giftEvent.giftName} (DEMO — no cash earnings)`
              : `${senderName} sent ${result.giftEvent.quantity}x ${result.giftEvent.giftName} (+KES ${Number(result.giftEvent.creatorShareKes || 0).toFixed(2)} creator earnings)`,
          });
        }
      }

      res.json({
        ok: true,
        duplicate: result.duplicate,
        giftEvent: result.giftEvent,
        senderWallet: result.senderWallet,
        recipientCreatorShareKes: result.giftEvent.creatorShareKes,
        platformCommissionKes: result.giftEvent.platformShareKes,
      });
    }
  );

  // Authorized Demo VC pool provisioning (strictly restricted to verified official @vybeconnect01 account)
  app.post(
    '/api/wallet/demo/provision',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || '';
      const isVerifiedOfficialAdmin = Boolean(
        req.authUser?.emailVerified &&
          req.authUser?.email?.toLowerCase() === ADMIN_EMAIL
      );
      if (!isVerifiedOfficialAdmin) {
        res.status(403).json({
          error:
            'Demo VC allocation is strictly restricted to the verified official @vybeconnect01 account.',
        });
        return;
      }
      const result = provisionOfficialDemoVc(uid, '@vybeconnect01');
      if (!result.ok) {
        res.status(403).json({ error: result.error });
        return;
      }
      res.json({ ok: true, wallet: result.wallet });
    }
  );

  app.post(
    '/api/economy/video-call/charge',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const handle = String(
        req.body?.handle ||
          (req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`)
      );
      const costVc = Math.max(0.1, Math.min(100, Number(req.body?.costVc ?? 2)));
      const callSeconds =
        req.body?.callSeconds !== undefined ? Math.max(0, Math.round(Number(req.body.callSeconds))) : undefined;
      const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.slice(0, 64) : undefined;
      const result = chargeVideoCallCoins({ uid, handle, costVc, callSeconds, sessionId });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        wallet: result.wallet,
        chargedVc: costVc,
      });
    }
  );

  // Stage 4: Server-Authoritative Call & Discover Billing Lifecycle
  app.get('/api/calls/rates', (_req: Request, res: Response) => {
    res.json({ rates: getCallRatesSummary() });
  });

  // Stage 2: Authenticated WebRTC ICE (STUN/TURN) Configuration Endpoint
  app.get(
    '/api/rtc/ice-servers',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json(buildRtcIceConfiguration(uid));
    }
  );

  app.get(
    '/api/calls/history',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
      res.json({ sessions: listUserCallSessions(uid, limit) });
    }
  );

  app.post(
    '/api/calls/start',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const defaultHandle = req.authUser?.email
        ? `@${req.authUser.email.split('@')[0]}`
        : `@user_${uid.slice(0, 6)}`;
      const wallet = ensureServerWallet(uid, defaultHandle);
      const callType = String(req.body?.callType || 'video_standard') as CallMode;
      const validModes: CallMode[] = [
        'voice',
        'discover_video',
        'video_standard',
        'video_premium',
        'video_vip',
      ];
      if (!validModes.includes(callType)) {
        res.status(400).json({ error: 'Invalid callType specified.' });
        return;
      }
      const recipientHandle = String(req.body?.recipientHandle || '').trim();
      if (!recipientHandle) {
        res.status(400).json({ error: 'recipientHandle is required.' });
        return;
      }
      const result = startCallSession({
        callerUid: uid,
        callerHandle: wallet.handle,
        recipientUid: typeof req.body?.recipientUid === 'string' ? req.body.recipientUid : undefined,
        recipientHandle,
        callType,
        autoConnect: Boolean(req.body?.autoConnect),
        consentConfirmed: Boolean(req.body?.consentConfirmed),
      });
      if (!result.ok) {
        res.status(result.statusCode || 400).json({
          error: result.error,
          wallet: result.wallet,
        });
        return;
      }
      if (result.session && result.session.recipientUid && result.session.recipientUid !== uid) {
        const callerAcct = getUserAccountByUid(uid);
        const callerName = callerAcct?.displayName || wallet.handle.replace(/^@/, '') || 'Member';
        notifyUserEvent({
          uid: result.session.recipientUid,
          kind: 'dm',
          category: 'incoming_call',
          eventKey: `call_start:${result.session.id}`,
          senderUid: uid,
          senderHandle: wallet.handle,
          senderName: callerName,
          senderAvatarUrl: callerAcct?.avatarUrl || '',
          entityType: 'call',
          entityId: result.session.id,
          deepLink: 'inbox',
          title: `Incoming ${callType === 'voice' ? 'voice' : 'video'} call`,
          body: `${callerName} is calling you`,
        });
        if (result.session.status === 'ringing') {
          dispatchCallEventWs?.(result.session.recipientUid, {
            type: 'call:incoming',
            callId: result.session.id,
            payload: {
              session: result.session,
              mode: callType === 'voice' ? 'audio' : 'video',
              source: callType === 'discover_video' ? 'discover' : 'inbox',
              caller: {
                uid,
                handle: wallet.handle,
                name: callerName,
                avatarUrl: callerAcct?.avatarUrl || '',
              },
            },
          });
        }
      }
      res.json({ ok: true, session: result.session, wallet: result.wallet });
    }
  );

  app.post(
    '/api/calls/:id/accept',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const result = acceptCallSession({
        sessionId: String(req.params.id),
        actorUid: uid,
      });
      if (!result.ok) {
        res.status(result.statusCode || 400).json({ error: result.error });
        return;
      }
      if (result.session) {
        const payload = { session: result.session, acceptedByUid: uid };
        dispatchCallEventWs?.(result.session.callerUid, {
          type: 'call:accepted',
          callId: result.session.id,
          payload,
        });
        dispatchCallEventWs?.(result.session.recipientUid, {
          type: 'call:accepted',
          callId: result.session.id,
          payload,
        });
      }
      res.json({ ok: true, session: result.session });
    }
  );

  app.post(
    '/api/calls/:id/consent',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const result = confirmCallConsent({
        sessionId: String(req.params.id),
        callerUid: uid,
        consentConfirmed: req.body?.consentConfirmed !== false,
      });
      if (!result.ok) {
        res.status(result.statusCode || 400).json({ error: result.error });
        return;
      }
      res.json({ ok: true, session: result.session });
    }
  );

  app.post(
    '/api/calls/:id/heartbeat',
    createRateLimiter(120, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const result = billCallHeartbeat({
        sessionId: String(req.params.id),
        actorUid: uid,
        elapsedSeconds:
          req.body?.elapsedSeconds !== undefined ? Number(req.body.elapsedSeconds) : undefined,
        idempotencyKey:
          typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      });
      if (!result.ok) {
        res.status(result.statusCode || 400).json({
          ok: false,
          error: result.error,
          insufficientBalance: Boolean(result.insufficientBalance),
          consentRequired: Boolean(result.consentRequired),
          vcChargedNow: result.vcChargedNow ?? 0,
          session: result.session,
          wallet: result.wallet,
        });
        return;
      }
      res.json({
        ok: true,
        duplicate: Boolean(result.duplicate),
        insufficientBalance: Boolean(result.insufficientBalance),
        vcChargedNow: result.vcChargedNow ?? 0,
        session: result.session,
        wallet: result.wallet,
      });
    }
  );

  app.post(
    '/api/calls/:id/end',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const allowedStatuses = ['ended', 'rejected', 'unanswered', 'failed'] as const;
      type CallEndStatus = (typeof allowedStatuses)[number];
      const requestedStatus = String(req.body?.status || 'ended');
      const finalStatus: CallEndStatus = (allowedStatuses as readonly string[]).includes(requestedStatus)
        ? (requestedStatus as CallEndStatus)
        : 'ended';
      const result = endCallSession({
        sessionId: String(req.params.id),
        actorUid: uid,
        status: finalStatus,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        elapsedSeconds:
          req.body?.elapsedSeconds !== undefined ? Number(req.body.elapsedSeconds) : undefined,
        idempotencyKey:
          typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      });
      if (!result.ok) {
        res.status(result.statusCode || 400).json({ error: result.error });
        return;
      }
      if (result.session) {
        const endPayload = {
          session: result.session,
          status: result.session.status,
          endedByUid: uid,
          reason: typeof req.body?.reason === 'string' ? req.body.reason : result.session.status,
        };
        dispatchCallEventWs?.(result.session.callerUid, {
          type: 'call:ended',
          callId: result.session.id,
          payload: endPayload,
        });
        dispatchCallEventWs?.(result.session.recipientUid, {
          type: 'call:ended',
          callId: result.session.id,
          payload: endPayload,
        });
      }
      if (
        result.session &&
        (finalStatus === 'unanswered' || finalStatus === 'rejected') &&
        result.session.recipientUid &&
        result.session.recipientUid !== result.session.callerUid
      ) {
        const callerAcct = getUserAccountByUid(result.session.callerUid);
        const callerName =
          callerAcct?.displayName ||
          result.session.callerHandle.replace(/^@/, '') ||
          'Member';
        notifyUserEvent({
          uid: result.session.recipientUid,
          kind: 'dm',
          category: 'missed_call',
          eventKey: `call_missed:${result.session.id}`,
          senderUid: result.session.callerUid,
          senderHandle: result.session.callerHandle,
          senderName: callerName,
          senderAvatarUrl: callerAcct?.avatarUrl || '',
          entityType: 'call',
          entityId: result.session.id,
          deepLink: 'inbox',
          title: `Missed ${result.session.callType === 'voice' ? 'voice' : 'video'} call`,
          body: `You missed a call from ${callerName}`,
        });
      }
      res.json({ ok: true, session: result.session, wallet: result.wallet });
    }
  );

  app.get(
    '/api/creator/gift-dashboard',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const defaultHandle = req.authUser?.email
        ? `@${req.authUser.email.split('@')[0]}`
        : `@user_${uid.slice(0, 6)}`;
      const wallet = ensureServerWallet(uid, defaultHandle);
      const requestedHandle =
        typeof req.query.handle === 'string' && req.query.handle.trim()
          ? req.query.handle.trim()
          : wallet.handle;
      res.json({
        dashboard: getCreatorGiftDashboard(uid, requestedHandle),
      });
    }
  );

  // System Notifications feed — Zero fake/static alerts per authentic activity policy
  app.get('/api/system-notifications', (_req, res) => {
    res.json({
      serverTimestamp: Date.now(),
      notifications: [],
    });
  });

  // Personalized Multi-Signal For You Recommendation Engine
  app.post('/api/recommendations', createRateLimiter(60, 60_000), async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    const videos = Array.isArray(req.body?.videos) ? req.body.videos : [];
    const userInterests: string[] = Array.isArray(req.body?.userInterests)
      ? req.body.userInterests.map((x: unknown) => String(x))
      : [];
    const followedHandles: string[] = Array.isArray(req.body?.followedHandles)
      ? req.body.followedHandles.map((x: unknown) => String(x))
      : [];
    const blockedHandles: string[] = Array.isArray(req.body?.blockedHandles)
      ? req.body.blockedHandles.map((x: unknown) => String(x))
      : [];
    const searchHistory: string[] = Array.isArray(req.body?.searchHistory)
      ? req.body.searchHistory.map((x: unknown) => String(x))
      : [];
    const offset = Number(req.body?.offset ?? 0);
    const limit = Number(req.body?.limit ?? 50);

    const result = rankForYouFeed({
      uid,
      videos,
      userInterests,
      followedHandles,
      blockedHandles,
      searchHistory,
      offset,
      limit,
    });
    res.json(result);
  });

  app.get('/api/recommendations/feed', async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    const interestsParam = typeof req.query.interests === 'string' ? req.query.interests : '';
    const userInterests = interestsParam
      ? interestsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const offset = Number(req.query.offset ?? 0);
    const limit = Number(req.query.limit ?? 20);
    res.json(rankForYouFeed({ uid, userInterests, offset, limit }));
  });

  app.post('/api/recommendations/feed', createRateLimiter(60, 60_000), async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    const videos = Array.isArray(req.body?.videos) ? req.body.videos : [];
    const userInterests: string[] = Array.isArray(req.body?.userInterests)
      ? req.body.userInterests.map((x: unknown) => String(x))
      : [];
    const followedHandles: string[] = Array.isArray(req.body?.followedHandles)
      ? req.body.followedHandles.map((x: unknown) => String(x))
      : [];
    const blockedHandles: string[] = Array.isArray(req.body?.blockedHandles)
      ? req.body.blockedHandles.map((x: unknown) => String(x))
      : [];
    const searchHistory: string[] = Array.isArray(req.body?.searchHistory)
      ? req.body.searchHistory.map((x: unknown) => String(x))
      : [];
    const offset = Number(req.body?.offset ?? 0);
    const limit = Number(req.body?.limit ?? 20);
    res.json(
      rankForYouFeed({
        uid,
        videos,
        userInterests,
        followedHandles,
        blockedHandles,
        searchHistory,
        offset,
        limit,
      })
    );
  });

  app.get('/api/recommendations/creators', async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    const interestsParam = typeof req.query.interests === 'string' ? req.query.interests : '';
    const userInterests = interestsParam
      ? interestsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const userHandle = typeof req.query.userHandle === 'string' ? req.query.userHandle : undefined;
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const limit = Number(req.query.limit ?? 12);
    res.json(getDiscoverCreators({ uid, userHandle, userInterests, query, limit }));
  });

  app.post('/api/recommendations/creators', createRateLimiter(60, 60_000), async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    res.json(
      getDiscoverCreators({
        uid,
        userHandle: typeof req.body?.userHandle === 'string' ? req.body.userHandle : undefined,
        userInterests: Array.isArray(req.body?.userInterests) ? req.body.userInterests : undefined,
        followedHandles: Array.isArray(req.body?.followedHandles) ? req.body.followedHandles : undefined,
        blockedHandles: Array.isArray(req.body?.blockedHandles) ? req.body.blockedHandles : undefined,
        query: typeof req.body?.query === 'string' ? req.body.query : undefined,
        limit: Number(req.body?.limit ?? 12),
      })
    );
  });

  app.get('/api/recommendations/match', async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    const interestsParam = typeof req.query.interests === 'string' ? req.query.interests : '';
    const userInterests = interestsParam
      ? interestsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    res.json(
      getMatchRecommendations({
        uid,
        userInterests,
        userCountry: typeof req.query.country === 'string' ? req.query.country : undefined,
        userLanguage: typeof req.query.language === 'string' ? req.query.language : undefined,
        interestFilter: typeof req.query.interestFilter === 'string' ? req.query.interestFilter : undefined,
        languageFilter: typeof req.query.languageFilter === 'string' ? req.query.languageFilter : undefined,
        preferredCity: typeof req.query.preferredCity === 'string' ? req.query.preferredCity : undefined,
        offset: Number(req.query.offset ?? 0),
        limit: Number(req.query.limit ?? 20),
      })
    );
  });

  app.post('/api/recommendations/match', createRateLimiter(60, 60_000), async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    const sortMode =
      req.body?.sortMode === 'shared_interests' || req.body?.sortMode === 'recent_active'
        ? req.body.sortMode
        : 'relevance';
    res.json(
      getMatchRecommendations({
        uid,
        userInterests: Array.isArray(req.body?.userInterests) ? req.body.userInterests : undefined,
        userCountry: typeof req.body?.userCountry === 'string' ? req.body.userCountry : undefined,
        userLanguage: typeof req.body?.userLanguage === 'string' ? req.body.userLanguage : undefined,
        followedHandles: Array.isArray(req.body?.followedHandles) ? req.body.followedHandles : undefined,
        blockedHandles: Array.isArray(req.body?.blockedHandles) ? req.body.blockedHandles : undefined,
        joinedCommunityCategories: Array.isArray(req.body?.joinedCommunityCategories)
          ? req.body.joinedCommunityCategories
          : undefined,
        candidates: Array.isArray(req.body?.candidates) ? req.body.candidates : undefined,
        interestFilter: typeof req.body?.interestFilter === 'string' ? req.body.interestFilter : undefined,
        languageFilter: typeof req.body?.languageFilter === 'string' ? req.body.languageFilter : undefined,
        preferredCity: typeof req.body?.preferredCity === 'string' ? req.body.preferredCity : undefined,
        sortMode,
        verifiedOnly: Boolean(req.body?.verifiedOnly),
        offset: Number(req.body?.offset ?? 0),
        limit: Number(req.body?.limit ?? 20),
      })
    );
  });

  app.get('/api/recommendations/music', async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    const interestsParam = typeof req.query.interests === 'string' ? req.query.interests : '';
    const userInterests = interestsParam
      ? interestsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    res.json(
      getMusicRecommendations({
        uid,
        userInterests,
        limit: Number(req.query.limit ?? 12),
      })
    );
  });

  app.post('/api/recommendations/music', createRateLimiter(60, 60_000), async (req: Request, res: Response) => {
    const uid = await resolveOptionalAuthUid(req);
    res.json(
      getMusicRecommendations({
        uid,
        userInterests: Array.isArray(req.body?.userInterests) ? req.body.userInterests : undefined,
        followedHandles: Array.isArray(req.body?.followedHandles) ? req.body.followedHandles : undefined,
        blockedHandles: Array.isArray(req.body?.blockedHandles) ? req.body.blockedHandles : undefined,
        limit: Number(req.body?.limit ?? 12),
      })
    );
  });

  app.post(
    '/api/recommendations/event',
    createRateLimiter(90, 60_000),
    async (req: Request, res: Response) => {
      const uid = await resolveOptionalAuthUid(req);
      const validSurfaces: RecommendationSurface[] = [
        'foryou',
        'discover_creators',
        'match',
        'music',
        'search',
      ];
      const validItemTypes = ['video', 'creator', 'match', 'sound'] as const;
      const validEvents: RecommendationEventType[] = [
        'impression',
        'click',
        'watch_complete',
        'like',
        'save',
        'follow',
        'connect',
        'not_interested',
        'hide_creator',
        'skip',
      ];
      const surface = req.body?.surface;
      const itemType = req.body?.itemType;
      const eventType = req.body?.eventType;
      const itemId = String(req.body?.itemId || '').trim();
      if (
        !validSurfaces.includes(surface) ||
        !validItemTypes.includes(itemType) ||
        !validEvents.includes(eventType) ||
        !itemId
      ) {
        res.status(400).json({ error: 'Valid surface, itemType, eventType, and itemId are required.' });
        return;
      }
      recordRecommendationEvent({
        uid,
        surface,
        itemType,
        itemId,
        eventType,
        category: typeof req.body?.category === 'string' ? req.body.category : undefined,
      });
      res.status(201).json({ ok: true });
    }
  );

  // Private Per-User Watch History System (Strictly authenticated, per-UID scoped)
  app.get(
    '/api/watch-history',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const limit = Number(req.query.limit ?? 40);
      const offset = Number(req.query.offset ?? 0);
      res.json(listWatchHistory(uid, limit, offset));
    }
  );

  app.post(
    '/api/watch-history',
    createRateLimiter(80, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const postId = String(req.body?.postId || '').trim();
      if (!postId || postId.length > 80) {
        res.status(400).json({ error: 'Valid postId is required.' });
        return;
      }
      const result = recordWatchHistoryEntry(uid, {
        postId,
        creatorUid: typeof req.body?.creatorUid === 'string' ? req.body.creatorUid : undefined,
        creatorHandle: typeof req.body?.creatorHandle === 'string' ? req.body.creatorHandle : undefined,
        creatorName: typeof req.body?.creatorName === 'string' ? req.body.creatorName : undefined,
        caption: typeof req.body?.caption === 'string' ? req.body.caption : undefined,
        category: typeof req.body?.category === 'string' ? req.body.category : undefined,
        sound: typeof req.body?.sound === 'string' ? req.body.sound : undefined,
        soundId: typeof req.body?.soundId === 'string' ? req.body.soundId : undefined,
        mediaUrl: typeof req.body?.mediaUrl === 'string' ? req.body.mediaUrl : undefined,
        posterUrl: typeof req.body?.posterUrl === 'string' ? req.body.posterUrl : undefined,
        mediaType:
          req.body?.mediaType === 'video' || req.body?.mediaType === 'image'
            ? req.body.mediaType
            : undefined,
        durationSec: req.body?.durationSec !== undefined ? Number(req.body.durationSec) : undefined,
        completed: Boolean(req.body?.completed),
      });
      res.status(201).json({ ok: true, ...result });
    }
  );

  app.delete(
    '/api/watch-history/:id',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const entryId = String(req.params.id || '').trim();
      if (!entryId) {
        res.status(400).json({ error: 'Watch history entry id is required.' });
        return;
      }
      const removed = deleteWatchHistoryEntry(uid, entryId);
      if (!removed) {
        res.status(404).json({ error: 'Watch history entry not found.' });
        return;
      }
      res.json({ ok: true, deletedId: entryId });
    }
  );

  app.delete(
    '/api/watch-history',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const clearedCount = clearWatchHistory(uid);
      res.json({ ok: true, clearedCount });
    }
  );

  // Discovery Preferences, Search History Signal & Reset Recommendations
  app.get(
    '/api/discovery/preferences',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      res.json({ preferences: getDiscoveryPreferences(uid) });
    }
  );

  app.patch(
    '/api/discovery/preferences',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const updated = updateDiscoveryPreferences(uid, {
        preferredTopics: Array.isArray(req.body?.preferredTopics) ? req.body.preferredTopics : undefined,
        preferredGenres: Array.isArray(req.body?.preferredGenres) ? req.body.preferredGenres : undefined,
        preferredLanguages: Array.isArray(req.body?.preferredLanguages)
          ? req.body.preferredLanguages
          : undefined,
        preferredCity: typeof req.body?.preferredCity === 'string' ? req.body.preferredCity : undefined,
        discoveryEnabled:
          typeof req.body?.discoveryEnabled === 'boolean' ? req.body.discoveryEnabled : undefined,
        watchHistoryPaused:
          typeof req.body?.watchHistoryPaused === 'boolean'
            ? req.body.watchHistoryPaused
            : undefined,
        showInMatch: typeof req.body?.showInMatch === 'boolean' ? req.body.showInMatch : undefined,
        matchGoal:
          req.body?.matchGoal === 'all' ||
          req.body?.matchGoal === 'creators' ||
          req.body?.matchGoal === 'friends' ||
          req.body?.matchGoal === 'collab'
            ? req.body.matchGoal
            : undefined,
        locationScope:
          req.body?.locationScope === 'global' ||
          req.body?.locationScope === 'country' ||
          req.body?.locationScope === 'city'
            ? req.body.locationScope
            : undefined,
      });
      res.json({ ok: true, preferences: updated });
    }
  );

  app.post(
    '/api/discovery/search-signal',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const query = String(req.body?.query || '').trim();
      const searchHistory = recordUserSearchQuery(uid, query);
      res.json({ ok: true, searchHistory });
    }
  );

  app.post(
    '/api/discovery/reset',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const preferences = resetUserRecommendations(uid);
      res.json({ ok: true, preferences });
    }
  );

  // User Content Feedback & Account Blocking Controls
  app.get(
    '/api/discovery/feedback',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const rawAction = typeof req.query.action === 'string' ? req.query.action : undefined;
      const validActions: DiscoveryFeedbackAction[] = [
        'not_interested',
        'hide_creator',
        'skip',
        'block',
      ];
      const action =
        rawAction && validActions.includes(rawAction as DiscoveryFeedbackAction)
          ? (rawAction as DiscoveryFeedbackAction)
          : undefined;
      res.json({ feedback: listUserFeedback(uid, action) });
    }
  );

  app.post(
    '/api/discovery/feedback',
    createRateLimiter(60, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const validTypes: DiscoveryFeedbackTargetType[] = [
        'video',
        'creator',
        'match',
        'sound',
        'topic',
      ];
      const validActions: DiscoveryFeedbackAction[] = [
        'not_interested',
        'hide_creator',
        'skip',
        'block',
      ];
      const targetType = req.body?.targetType;
      const action = req.body?.action;
      const targetId = String(req.body?.targetId || '').trim();
      if (!validTypes.includes(targetType) || !validActions.includes(action) || !targetId) {
        res.status(400).json({ error: 'Valid targetType, action, and targetId are required.' });
        return;
      }
      const record = submitContentFeedback(uid, {
        targetType,
        targetId,
        targetHandle: typeof req.body?.targetHandle === 'string' ? req.body.targetHandle : undefined,
        action,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        category: typeof req.body?.category === 'string' ? req.body.category : undefined,
        surface: req.body?.surface,
      });
      res.status(201).json({ ok: true, record });
    }
  );

  app.delete(
    '/api/discovery/feedback',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const id =
        typeof req.query.id === 'string'
          ? req.query.id
          : typeof req.body?.id === 'string'
          ? req.body.id
          : undefined;
      const targetId =
        typeof req.query.targetId === 'string'
          ? req.query.targetId
          : typeof req.body?.targetId === 'string'
          ? req.body.targetId
          : undefined;
      const targetHandle =
        typeof req.query.targetHandle === 'string'
          ? req.query.targetHandle
          : typeof req.body?.targetHandle === 'string'
          ? req.body.targetHandle
          : undefined;
      const action =
        typeof req.query.action === 'string'
          ? (req.query.action as DiscoveryFeedbackAction)
          : typeof req.body?.action === 'string'
          ? (req.body.action as DiscoveryFeedbackAction)
          : undefined;

      const removed = removeContentFeedback(uid, { id, targetId, targetHandle, action });
      res.json({ ok: true, removed });
    }
  );

  // Admin Discovery & Recommendation Analytics (SQLite-backed, Admin-only)
  app.get(
    '/api/admin/analytics/discovery',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json({ analytics: getAdminDiscoveryAnalytics() });
    }
  );

  // Trending Hashtags Endpoint (Merges live SQLite post hashtags + curated platform trends)
  app.get('/api/trending-hashtags', (req, res) => {
    const requestedCategory = String(req.query.category || '').trim().toLowerCase();
    const posts = listServerSocialPosts();
    const dynamicMap = new Map<
      string,
      { tag: string; posts: number; views: number; category: string }
    >();

    for (const post of posts) {
      const tags = Array.isArray(post.hashtags) ? post.hashtags : [];
      for (const rawTag of tags) {
        const clean = String(rawTag || '').trim();
        if (!clean.startsWith('#') || clean.length < 2) continue;
        const lower = clean.toLowerCase();
        const current = dynamicMap.get(lower);
        if (current) {
          current.posts += 1;
          current.views += Number(post.views ?? 0);
        } else {
          dynamicMap.set(lower, {
            tag: clean,
            posts: 1,
            views: Number(post.views ?? 0),
            category: post.category || 'Creators',
          });
        }
      }
    }

    const merged = new Map<string, TrendingHashtag>();
    for (const base of TRENDING_HASHTAGS) {
      merged.set(base.tag.toLowerCase(), base);
    }

    for (const [lower, stat] of dynamicMap.entries()) {
      if (merged.has(lower)) continue;
      merged.set(lower, {
        tag: stat.tag,
        views:
          stat.views >= 1000
            ? `${(stat.views / 1000).toFixed(1)}K views`
            : `${stat.posts} ${stat.posts === 1 ? 'post' : 'posts'} · Trending`,
        desc: `Community tag in ${stat.category}`,
        category: stat.category,
      });
    }

    let hashtags = Array.from(merged.values());
    if (requestedCategory && requestedCategory !== 'all') {
      const filtered = hashtags.filter(
        (item) => item.category.toLowerCase() === requestedCategory
      );
      if (filtered.length > 0) hashtags = filtered;
    }

    res.json({
      hashtags: hashtags.slice(0, 20),
      total: hashtags.length,
    });
  });

  // Moderation Queue API (User reporting + Admin queue & resolution)
  app.post(
    '/api/moderation/reports',
    createRateLimiter(12, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const { targetType, targetId, reason, reporterHandle } = req.body as {
        targetType?: 'video' | 'user' | 'comment' | 'stream' | 'community' | 'sound';
        targetId?: string;
        reason?: string;
        reporterHandle?: string;
      };
      if (!targetType || !targetId || !reason?.trim()) {
        res.status(400).json({ error: 'targetType, targetId, and reason are required.' });
        return;
      }
      const created = addModerationReport({
        id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        reporterUid: req.authUser?.uid || 'unknown',
        reporterHandle: String(reporterHandle || req.authUser?.email || '@member').slice(0, 40),
        targetType,
        targetId: String(targetId).slice(0, 128),
        reason: reason.trim().slice(0, 300),
        status: 'open',
        source: 'user',
        createdAt: new Date().toISOString(),
      });
      res.status(201).json({ report: created });
    }
  );

  app.get(
    '/api/moderation/reports',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json({ reports: listModerationReports() });
    }
  );

  app.patch(
    '/api/moderation/reports/:id',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const status = req.body?.status;
      if (status !== 'open' && status !== 'reviewed' && status !== 'resolved') {
        res.status(400).json({ error: 'Valid status is required.' });
        return;
      }
      const updated = updateModerationReportStatus(String(req.params.id), status);
      if (!updated) {
        res.status(404).json({ error: 'Moderation report not found.' });
        return;
      }
      res.json({ report: updated });
    }
  );

  // Real Paystack Payment Initialization (Server-Side Only, KES-first Pricing)
  app.post(
    '/api/payments/paystack/initialize',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await initializePaystackCheckout({
          authUser: req.authUser,
          body: (req.body ?? {}) as {
            packageId?: string;
            kind?: 'coin_package' | 'subscription';
            customAmountUsd?: number;
            customAmountKes?: number;
          },
          origin: getSafeAppOrigin(req),
          biometricCheck: (uid) =>
            checkBiometricEnforcement(uid, 'deposit', req.header('X-Biometric-Proof')),
          deps: {
            lookupFirebaseUserEmail: async (uid) => {
              const userRecord = await adminAuth.getUser(uid);
              return (
                userRecord.email ||
                userRecord.providerData.find((p) => Boolean(p.email))?.email
              );
            },
          },
        });
        res.status(result.httpStatus).type('application/json').json(result.body);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Unexpected server error';
        console.error('[Paystack][Initialize][Unhandled]', errMsg);
        res.status(500).type('application/json').json({
          error: 'Unable to initialize Paystack checkout.',
        });
      }
    }
  );

  // Real Paystack Payment Verification (Server-Side Only + Atomic Single-Credit Idempotency)
  app.get(
    '/api/payments/paystack/verify/:reference',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).type('application/json').json({
          verified: false,
          error: 'Authentication required.',
        });
        return;
      }
      try {
        const result = await verifyAndSettlePaystackReference(
          String(req.params.reference || ''),
          uid,
          req.authUser?.email
        );
        const ref = String(req.params.reference || '').trim();
        const bodyObj = result.body as { verified?: boolean; status?: string; coinsCredited?: number; amountKes?: number; error?: string };
        if (bodyObj?.verified) {
          notifyUserEvent({
            uid,
            kind: 'wallet',
            category: 'coin_purchase',
            eventKey: `paystack_ok:${ref}`,
            entityType: 'transaction',
            entityId: ref,
            deepLink: 'wallet',
            bypassBlockCheck: true,
            title: 'Coin purchase verified',
            body: `Your Paystack payment (${ref}) was verified${bodyObj.coinsCredited ? ` · +${bodyObj.coinsCredited} VC credited` : ''}.`,
          });
        } else if (bodyObj?.status === 'failed') {
          notifyUserEvent({
            uid,
            kind: 'wallet',
            category: 'payment_failed',
            eventKey: `paystack_fail:${ref}`,
            entityType: 'transaction',
            entityId: ref,
            deepLink: 'wallet',
            bypassBlockCheck: true,
            title: 'Payment failed',
            body: bodyObj.error || `Your Paystack payment (${ref}) could not be completed.`,
          });
        }
        res.status(result.httpStatus).type('application/json').json(result.body);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Unexpected error';
        console.error('[Paystack][Verify][Unhandled]', errMsg);
        res.status(500).type('application/json').json({
          verified: false,
          error: 'Paystack verification request failed.',
        });
      }
    }
  );

  app.get('/api/payments/paystack/health', (_req: Request, res: Response) => {
    const keyInfo = inspectPaystackSecretKey();
    res.status(200).type('application/json').json({
      configured: keyInfo.configured,
      mode: keyInfo.mode,
      reason: keyInfo.reason,
      transfersEnabled: isPaystackTransfersEnabled(),
    });
  });

  // Real PayPal Orders v2 Checkout Initialization (Server-Side Only)
  app.get('/api/payments/paypal/health', async (_req: Request, res: Response) => {
    const report = await diagnosePayPalGatewayHealth();
    res.status(200).type('application/json').json(report);
  });

  const handlePayPalInitialize = async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await createPayPalCheckoutOrder({
        authUser: req.authUser,
        body: (req.body ?? {}) as {
          packageId?: string;
          kind?: 'coin_package' | 'subscription';
          customAmountUsd?: number;
          customAmountKes?: number;
        },
        origin: getSafeAppOrigin(req),
        biometricCheck: (uid) =>
          checkBiometricEnforcement(uid, 'deposit', req.header('X-Biometric-Proof')),
      });
      res.status(result.httpStatus).type('application/json').json(result.body);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error';
      console.error('[PayPal][Initialize][Unhandled]', msg);
      res.status(500).type('application/json').json({
        success: false,
        error: 'Unable to reach PayPal gateway.',
      });
    }
  };

  app.post(
    '/api/payments/paypal/initialize',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    handlePayPalInitialize
  );

  app.post(
    '/api/payments/paypal/create-order',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    handlePayPalInitialize
  );

  app.post(
    '/api/payments/paypal/capture-order/:orderId',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ verified: false, error: 'Authentication required.' });
        return;
      }
      try {
        const result = await captureAndSettlePayPalOrder(
          String(req.params.orderId || ''),
          uid,
          req.authUser?.email
        );
        const orderId = String(req.params.orderId || '').trim();
        const bodyObj = result.body as { verified?: boolean; status?: string; coinsCredited?: number; error?: string };
        if (bodyObj?.verified) {
          notifyUserEvent({
            uid,
            kind: 'wallet',
            category: 'coin_purchase',
            eventKey: `paypal_ok:${orderId}`,
            entityType: 'transaction',
            entityId: orderId,
            deepLink: 'wallet',
            bypassBlockCheck: true,
            title: 'Coin purchase verified',
            body: `Your PayPal payment (${orderId}) was verified${bodyObj.coinsCredited ? ` · +${bodyObj.coinsCredited} VC credited` : ''}.`,
          });
        } else if (bodyObj?.status === 'failed') {
          notifyUserEvent({
            uid,
            kind: 'wallet',
            category: 'payment_failed',
            eventKey: `paypal_fail:${orderId}`,
            entityType: 'transaction',
            entityId: orderId,
            deepLink: 'wallet',
            bypassBlockCheck: true,
            title: 'Payment failed',
            body: bodyObj.error || `Your PayPal payment (${orderId}) could not be completed.`,
          });
        }
        res.status(result.httpStatus).json(result.body);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected error';
        console.error('[PayPal][Capture][Unhandled]', msg);
        res.status(500).json({ verified: false, error: 'PayPal capture request failed.' });
      }
    }
  );

  // Explicit User Cancellation / Abandonment Endpoint (Never Credits Coins)
  app.post(
    '/api/payments/cancel',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const { reference, gatewayOrderId, reason } = req.body as {
        reference?: string;
        gatewayOrderId?: string;
        reason?: string;
      };
      const tx =
        (reference ? getPaymentTransactionByReference(String(reference)) : undefined) ||
        (gatewayOrderId
          ? getPaymentTransactionByGatewayOrderId(String(gatewayOrderId))
          : undefined);
      if (!tx) {
        res.json({ cancelled: true, found: false });
        return;
      }
      if (tx.uid !== uid) {
        res.status(403).json({ error: 'This payment belongs to another user account.' });
        return;
      }
      if (tx.processed) {
        res.json({
          cancelled: false,
          alreadyProcessed: true,
          transaction: tx,
        });
        return;
      }
      const updated = markPaymentTransactionStatus({
        reference: tx.reference,
        paymentStatus: 'cancelled',
        verificationStatus: 'cancelled',
        failureReason: reason || 'Cancelled at payment checkout',
      });
      notifyUserEvent({
        uid,
        kind: 'wallet',
        category: 'payment_failed',
        eventKey: `pay_cancel:${tx.reference}`,
        entityType: 'transaction',
        entityId: tx.reference,
        deepLink: 'wallet',
        bypassBlockCheck: true,
        title: 'Payment cancelled',
        body: `Transaction ${tx.reference} was cancelled. No coins were credited.`,
      });
      res.json({ cancelled: true, found: true, transaction: updated });
    }
  );

  // Retry Verification for Pending Payment References
  app.post(
    '/api/payments/verify-retry/:reference',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const ref = String(req.params.reference || '').trim();
      const tx = getPaymentTransactionByReference(ref);
      if (!tx) {
        // Fallback to direct Paystack verification if no local pending row existed
        try {
          const fallback = await verifyAndSettlePaystackReference(ref, uid, req.authUser?.email);
          res.status(fallback.httpStatus).json(fallback.body);
        } catch (err) {
          console.error('Verify retry fallback error:', err);
          res.status(500).json({ verified: false, error: 'Verification retry failed.' });
        }
        return;
      }
      if (tx.uid !== uid) {
        res.status(403).json({ verified: false, error: 'Payment reference belongs to another account.' });
        return;
      }
      if (tx.processed) {
        res.json({
          verified: true,
          alreadyCredited: true,
          paymentStatus: 'successful',
          reference: tx.reference,
          amountKes: tx.amountKes,
          usdAmount: tx.usdAmount,
          purchasedVc: tx.baseCoins,
          bonusVc: tx.bonusCoins,
          wallet: ensureServerWallet(uid),
          transaction: tx,
        });
        return;
      }
      try {
        if (tx.provider === 'paypal') {
          if (!tx.gatewayOrderId) {
            res.status(400).json({ verified: false, error: 'Missing PayPal order ID for retry.' });
            return;
          }
          const result = await captureAndSettlePayPalOrder(
            tx.gatewayOrderId,
            uid,
            req.authUser?.email
          );
          res.status(result.httpStatus).json(result.body);
          return;
        }
        const result = await verifyAndSettlePaystackReference(
          tx.reference,
          uid,
          req.authUser?.email
        );
        res.status(result.httpStatus).json(result.body);
      } catch (err) {
        console.error('Payment verification retry error:', err);
        res.status(500).json({ verified: false, error: 'Unable to retry payment verification.' });
      }
    }
  );

  // Admin Payment Webhook Logs Monitoring (Paystack & PayPal)
  app.get(
    '/api/payments/webhooks',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const paypalCfg = inspectPayPalConfig();
      res.json({
        paystackConfigured: Boolean(getPaystackSecretKey()),
        paypalConfigured: paypalCfg.configured,
        paypalMode: paypalCfg.mode,
        paypalWebhookConfigured: paypalCfg.webhookConfigured,
        logs: getWebhookLogs(),
      });
    }
  );

  // Admin Refund & Chargeback Reconciliation Endpoint
  app.post(
    '/api/payments/reconcile',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required for reconciliation.' });
        return;
      }
      const { reference, action, reason } = req.body as {
        reference?: string;
        action?: 'refunded' | 'chargeback';
        reason?: string;
      };
      if (!reference || (action !== 'refunded' && action !== 'chargeback')) {
        res.status(400).json({ error: 'Valid reference and reconciliation action are required.' });
        return;
      }
      const reversed = reconcilePaymentCreditReversal(reference, action);
      res.json({
        reconciled: true,
        serverCreditReversed: reversed.reconciled,
        reference,
        status: action,
        reason: reason || `Reconciled as ${action} by admin`,
        reconciledAt: new Date().toISOString(),
      });
    }
  );

  // Admin Account, Economy, Coin Package, and Financial Reporting Controls
  app.get(
    '/api/admin/users',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json({ users: listMaskedAdminUsers() });
    }
  );

  app.get(
    '/api/admin/security/integrity',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json(verifyLedgerAndAuditIntegrity());
    }
  );

  // ---- Zero-Bots Security Challenge & Auth Risk Endpoints ----
  app.post(
    '/api/security/challenge',
    createRateLimiter(20, 60_000),
    async (req: Request, res: Response) => {
      const uid = await resolveOptionalAuthUid(req);
      const challenge = issueVerificationChallenge({
        uid,
        deviceId: sanitizeDeviceId(req.header('X-Vybe-Device-Id')),
        ipHash: hashIpAddress(req.ip),
      });
      res.json({ ok: true, challenge });
    }
  );

  app.post(
    '/api/security/challenge/verify',
    createRateLimiter(25, 60_000),
    async (req: Request, res: Response) => {
      const uid = await resolveOptionalAuthUid(req);
      const challengeId = String(req.body?.challengeId || '').trim();
      const answer = String(req.body?.answer || '').trim();
      if (!challengeId || !answer) {
        res.status(400).json({ error: 'challengeId and answer are required.' });
        return;
      }
      const result = verifyChallengeAnswer({
        challengeId,
        answer,
        uid,
        deviceId: sanitizeDeviceId(req.header('X-Vybe-Device-Id')),
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json({ ok: true, verified: true });
    }
  );

  app.post(
    '/api/auth/register-check',
    createRateLimiter(20, 60_000),
    (req: Request, res: Response) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const assessment = assessRegistrationAttempt({
        email,
        deviceId: sanitizeDeviceId(req.header('X-Vybe-Device-Id') || req.body?.deviceId),
        ipHash: hashIpAddress(req.ip),
      });
      if (!assessment.allowed) {
        res.status(429).json({
          allowed: false,
          code: 'HUMAN_CHALLENGE_REQUIRED',
          reasons: assessment.reasons,
          challenge: assessment.challenge,
          error: 'Please complete the quick human verification check before registering.',
        });
        return;
      }
      res.json({ allowed: true, challengeRequired: false });
    }
  );

  app.post(
    '/api/auth/login-event',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const eventType = req.body?.eventType === 'register' ? 'register' : 'login';
      const outcome = recordAuthLifecycleEvent({
        uid,
        email: req.authUser?.email,
        deviceId: sanitizeDeviceId(req.header('X-Vybe-Device-Id') || req.body?.deviceId),
        ipHash: hashIpAddress(req.ip),
        eventType,
      });
      notifyUserEvent({
        uid,
        kind: 'security',
        category: eventType === 'register' ? 'account_created' : 'new_login',
        eventKey: `auth_${eventType}:${uid}:${new Date().toISOString().slice(0, 13)}`,
        entityType: 'account',
        entityId: uid,
        deepLink: 'settings',
        bypassBlockCheck: true,
        title: eventType === 'register' ? 'Welcome to Vybe Connect' : 'New sign-in detected',
        body:
          eventType === 'register'
            ? 'Your Vybe Connect account is ready. Review your privacy and security settings anytime.'
            : 'A sign-in to your Vybe Connect account was just recorded.',
      });
      res.json({ ok: true, ...outcome });
    }
  );

  // Transactional Email Delivery & Audit Logging Routes
  app.get(
    '/api/email/status',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const limitRaw = Number.parseInt(String(req.query.limit || '50'), 10);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, limitRaw)) : 50;
      res.json({
        providerStatus: getEmailProviderStatus(),
        recentLogs: listEmailDeliveryLogs(limit),
      });
    }
  );

  app.post(
    '/api/email/test',
    createRateLimiter(5, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const to = typeof req.body?.to === 'string' ? req.body.to.trim() : '';
      if (!isValidEmailAddress(to)) {
        res.status(400).json({ ok: false, error: 'Please provide a valid recipient email address.' });
        return;
      }
      const status = getEmailProviderStatus();
      if (!status.configured) {
        const result = await sendTransactionalEmail({
          to,
          ...buildTestEmailContent(req.authUser?.email || 'admin'),
          eventType: 'admin_test',
          uid: req.authUser?.uid || null,
        });
        res.status(503).json(result);
        return;
      }
      const result = await sendTransactionalEmail({
        to,
        ...buildTestEmailContent(req.authUser?.email || 'admin'),
        eventType: 'admin_test',
        uid: req.authUser?.uid || null,
      });
      res.status(result.ok ? 200 : 502).json(result);
    }
  );

  app.post(
    '/api/email/send-password-reset',
    createRateLimiter(6, 60_000),
    async (req: Request, res: Response) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      if (!isValidEmailAddress(email)) {
        res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
        return;
      }
      const providerStatus = getEmailProviderStatus();
      if (!providerStatus.configured) {
        recordEmailDeliveryLog({
          eventType: 'password_reset',
          recipientEmail: email,
          provider: 'firebase_auth',
          status: 'unconfigured',
          errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          errorMessage: 'Server SMTP/Resend not configured; falling back to Firebase Auth client SDK.',
        });
        res.status(200).json({
          ok: false,
          status: 'unconfigured',
          fallbackToFirebaseClient: true,
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          error: providerStatus.note,
        });
        return;
      }

      const continueUrl = resolveAuthorizedActionUrl(getSafeAppOrigin(req));
      const actionSettings = continueUrl ? { url: continueUrl, handleCodeInApp: false } : undefined;
      let actionLink: string;
      try {
        actionLink = actionSettings
          ? await adminAuth.generatePasswordResetLink(email, actionSettings)
          : await adminAuth.generatePasswordResetLink(email);
      } catch (err) {
        const rawCode =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        if (rawCode === 'auth/user-not-found') {
          recordEmailDeliveryLog({
            eventType: 'password_reset',
            recipientEmail: email,
            provider: 'firebase_auth',
            status: 'submitted_enumeration_protected',
            errorCode: 'auth/user-not-found',
            errorMessage: 'No password-based user matched (response kept privacy-safe).',
          });
          res.json({
            ok: true,
            status: 'submitted_enumeration_protected',
            provider: providerStatus.provider,
            message: `Reset request processed for ${email}. If a password-based account exists for this address, a reset link will be sent.`,
          });
          return;
        }
        const safeErr = sanitizeEmailError(err);
        recordEmailDeliveryLog({
          eventType: 'password_reset',
          recipientEmail: email,
          provider: 'firebase_auth',
          status: 'failed',
          errorCode: rawCode || 'FIREBASE_ADMIN_LINK_ERROR',
          errorMessage: safeErr,
        });
        const looksLikeIam =
          /permission|denied|credential|insufficient|unauthorized|iam/i.test(rawCode + ' ' + safeErr);
        res.status(looksLikeIam ? 503 : 502).json({
          ok: false,
          fallbackToFirebaseClient: looksLikeIam,
          code: rawCode || 'FIREBASE_ADMIN_LINK_ERROR',
          error: looksLikeIam
            ? 'Server Firebase link generation is unavailable (missing Admin IAM role). Falling back to Firebase Auth client SDK.'
            : `Could not generate password reset link: ${safeErr}`,
        });
        return;
      }

      const content = buildPasswordResetEmailContent(actionLink);
      const result = await sendTransactionalEmail({
        to: email,
        subject: content.subject,
        text: content.text,
        html: content.html,
        eventType: 'password_reset',
      });
      if (!result.ok || result.status !== 'accepted' || !result.messageId) {
        res.status(502).json({
          ok: false,
          status: result.status || 'failed',
          provider: result.provider,
          code: result.code || 'EMAIL_DELIVERY_NOT_CONFIRMED',
          error:
            result.error ||
            'Email provider did not confirm message acceptance with a message ID.',
        });
        return;
      }
      res.json({
        ok: true,
        status: 'accepted',
        provider: result.provider,
        messageId: result.messageId,
        message: `Password reset email sent to ${email} (accepted by ${result.provider}, message ID: ${result.messageId}). Check your inbox and spam folder.`,
      });
    }
  );

  app.post(
    '/api/email/send-verification',
    createRateLimiter(6, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      const email = req.authUser?.email?.trim() || '';
      if (!uid || !isValidEmailAddress(email)) {
        res.status(400).json({ ok: false, error: 'Your signed-in account does not have a valid email address.' });
        return;
      }
      if (req.authUser?.email_verified) {
        res.json({ ok: true, alreadyVerified: true, status: 'accepted', message: 'Your email address is already verified.' });
        return;
      }
      const providerStatus = getEmailProviderStatus();
      if (!providerStatus.configured) {
        recordEmailDeliveryLog({
          eventType: 'email_verification',
          recipientEmail: email,
          uid,
          provider: 'firebase_auth',
          status: 'unconfigured',
          errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          errorMessage: 'Server SMTP/Resend not configured; falling back to Firebase Auth client SDK.',
        });
        res.status(200).json({
          ok: false,
          status: 'unconfigured',
          fallbackToFirebaseClient: true,
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          error: providerStatus.note,
        });
        return;
      }

      const continueUrl = resolveAuthorizedActionUrl(getSafeAppOrigin(req));
      const actionSettings = continueUrl ? { url: continueUrl, handleCodeInApp: false } : undefined;
      let actionLink: string;
      try {
        actionLink = actionSettings
          ? await adminAuth.generateEmailVerificationLink(email, actionSettings)
          : await adminAuth.generateEmailVerificationLink(email);
      } catch (err) {
        const rawCode =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        const safeErr = sanitizeEmailError(err);
        recordEmailDeliveryLog({
          eventType: 'email_verification',
          recipientEmail: email,
          uid,
          provider: 'firebase_auth',
          status: 'failed',
          errorCode: rawCode || 'FIREBASE_ADMIN_LINK_ERROR',
          errorMessage: safeErr,
        });
        const looksLikeIam =
          /permission|denied|credential|insufficient|unauthorized|iam/i.test(rawCode + ' ' + safeErr);
        res.status(looksLikeIam ? 503 : 502).json({
          ok: false,
          fallbackToFirebaseClient: looksLikeIam,
          code: rawCode || 'FIREBASE_ADMIN_LINK_ERROR',
          error: looksLikeIam
            ? 'Server Firebase link generation is unavailable (missing Admin IAM role). Falling back to Firebase Auth client SDK.'
            : `Could not generate verification link: ${safeErr}`,
        });
        return;
      }

      const content = buildVerificationEmailContent(actionLink, req.authUser?.name);
      const result = await sendTransactionalEmail({
        to: email,
        subject: content.subject,
        text: content.text,
        html: content.html,
        eventType: 'email_verification',
        uid,
      });
      if (!result.ok || result.status !== 'accepted' || !result.messageId) {
        res.status(502).json({
          ok: false,
          status: result.status || 'failed',
          provider: result.provider,
          code: result.code || 'EMAIL_DELIVERY_NOT_CONFIRMED',
          error:
            result.error ||
            'Email provider did not confirm message acceptance with a message ID.',
        });
        return;
      }
      res.json({
        ok: true,
        status: 'accepted',
        provider: result.provider,
        messageId: result.messageId,
        message: `Verification email sent to ${email} (accepted by ${result.provider}, message ID: ${result.messageId}). Check your inbox and spam folder.`,
      });
    }
  );

  app.post(
    '/api/email/log-auth-attempt',
    createRateLimiter(20, 60_000),
    (req: Request, res: Response) => {
      const eventType = req.body?.eventType;
      const status = req.body?.status;
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      if (
        (eventType !== 'password_reset' && eventType !== 'email_verification') ||
        (status !== 'accepted' && status !== 'failed' && status !== 'submitted_enumeration_protected') ||
        !isValidEmailAddress(email)
      ) {
        res.status(400).json({ ok: false, error: 'Invalid email log payload.' });
        return;
      }
      const errorCode = typeof req.body?.errorCode === 'string' ? req.body.errorCode : null;
      const errorMessage = typeof req.body?.errorMessage === 'string' ? req.body.errorMessage : null;
      const entry = recordEmailDeliveryLog({
        eventType,
        recipientEmail: email,
        provider: 'firebase_auth',
        status,
        errorCode,
        errorMessage,
      });
      res.json({ ok: true, id: entry.id });
    }
  );

  app.get(
    '/api/admin/anti-bot/overview',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json(getAntiBotAdminOverview());
    }
  );

  app.post(
    '/api/admin/anti-bot/review',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const targetUid = String(req.body?.targetUid || '').trim();
      const action = req.body?.action;
      if (
        !targetUid ||
        !['clear', 'challenge', 'flag', 'suspend', 'restore'].includes(String(action))
      ) {
        res.status(400).json({ error: 'Valid targetUid and review action required.' });
        return;
      }
      const result = applyAdminAntiBotReview({
        adminUid: req.authUser?.uid || 'admin',
        targetUid,
        action: action as 'clear' | 'challenge' | 'flag' | 'suspend' | 'restore',
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      });
      if (!result.ok) {
        res.status(404).json({ error: result.error });
        return;
      }
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybeconnect01',
        action: `anti_bot_${action}`,
        targetType: 'user_account',
        targetId: targetUid,
        details: { reason: typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 180) : '' },
      });
      res.json({ ok: true, state: result.state, overview: getAntiBotAdminOverview() });
    }
  );

  app.get(
    '/api/admin/storage/summary',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json({ summary: getAdminStorageSummary() });
    }
  );

  // Read-only comprehensive media integrity audit (ZERO deletions performed)
  app.get(
    '/api/admin/storage/audit',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const report = auditMediaIntegrity({
        uploadsDir,
        privateUploadsDir,
      });
      res.json({ audit: report });
    }
  );

  // Non-destructive media repair pass (restores from SQLite mirror, relinks broken refs, flags missing)
  app.post(
    '/api/admin/storage/repair',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const result = repairRecoverableMedia({
        uploadsDir,
        privateUploadsDir,
      });
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybeconnect01',
        action: 'storage_integrity_repair',
        targetType: 'media_storage',
        targetId: 'non_destructive_repair',
        details: {
          restoredFromMirror: result.restoredFromMirror,
          relinkedPosts: result.relinkedPosts,
          markedUnavailablePosts: result.markedUnavailablePosts,
          deletionsPerformed: 0,
        },
      });
      res.json({
        ok: true,
        ...result,
        audit: auditMediaIntegrity({ uploadsDir, privateUploadsDir }),
        summary: getAdminStorageSummary(),
      });
    }
  );

  app.post(
    '/api/admin/storage/cleanup-orphans',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const result = cleanupOrphanedMediaAssets({
        uploadsDir,
        privateUploadsDir,
      });
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybeconnect01',
        action: 'storage_orphan_cleanup',
        targetType: 'media_storage',
        targetId: 'orphan_sweep',
        details: result,
      });
      res.json({ ok: true, ...result, summary: getAdminStorageSummary() });
    }
  );

  app.get(
    '/api/admin/security/backup',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      try {
        const db = getSqlDb();
        db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        const rawDbBytes = fs.readFileSync(getSqlDbPath());
        const envelope = createEncryptedBackupEnvelope(rawDbBytes);
        appendAdminAuditLog({
          actorUid: req.authUser?.uid || 'admin',
          actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybe_admin',
          action: 'encrypted_db_backup_exported',
          targetType: 'database',
          targetId: 'vybe.sqlite',
          details: { sha256Plain: envelope.sha256Plain, alg: envelope.alg },
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="vybe-connect-backup-${Date.now()}.vybenc.json"`
        );
        res.status(200).send(JSON.stringify(envelope, null, 2));
      } catch {
        res.status(500).json({ error: 'Failed to create encrypted database backup.' });
      }
    }
  );

  app.patch(
    '/api/admin/users/:uid/status',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const status = req.body?.accountStatus;
      if (status !== 'active' && status !== 'suspended') {
        res.status(400).json({ error: 'accountStatus must be active or suspended.' });
        return;
      }
      const updated = setUserAccountStatus(String(req.params.uid), status);
      if (!updated) {
        res.status(404).json({ error: 'User account not found on server ledger.' });
        return;
      }
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybe_admin',
        action: `user_status_${status}`,
        targetType: 'user_account',
        targetId: String(req.params.uid),
        details: { status },
      });
      notifyUserEvent({
        uid: String(req.params.uid),
        kind: 'account',
        category: 'account_status',
        eventKey: `acct_status:${String(req.params.uid)}:${status}:${Date.now()}`,
        entityType: 'account',
        entityId: String(req.params.uid),
        deepLink: 'settings',
        bypassBlockCheck: true,
        title: status === 'suspended' ? 'Account suspended' : 'Account reactivated',
        body:
          status === 'suspended'
            ? 'Your account has been suspended by moderation. Contact support if you believe this is an error.'
            : 'Your Vybe Connect account is active again.',
      });
      res.json({ user: updated });
    }
  );

  app.patch(
    '/api/admin/users/:uid/age-verified',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const ageVerified = Boolean(req.body?.ageVerified);
      const updated = setUserAgeVerified(String(req.params.uid), ageVerified);
      if (!updated) {
        res.status(404).json({ error: 'User account not found on server ledger.' });
        return;
      }
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybe_admin',
        action: 'user_age_verification_updated',
        targetType: 'user_account',
        targetId: String(req.params.uid),
        details: { ageVerified },
      });
      res.json({ user: updated });
    }
  );

  app.patch(
    '/api/admin/users/:uid/verified',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      if (typeof req.body?.verified !== 'boolean') {
        res.status(400).json({ error: 'verified boolean flag is required.' });
        return;
      }
      const targetUid = String(req.params.uid || '').trim();
      const nextVerified = req.body.verified;
      const result = setUserVerifiedByAdmin(targetUid, nextVerified);
      if (!result.ok) {
        const failure = result as { ok: false; status: number; error: string };
        res.status(failure.status).json({ error: failure.error });
        return;
      }
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybeconnect01',
        action: nextVerified ? 'user_verified_badge_granted' : 'user_verified_badge_revoked',
        targetType: 'user_account',
        targetId: targetUid,
        details: {
          verified: nextVerified,
          targetHandle: result.user.handle,
        },
      });
      notifyUserEvent({
        uid: targetUid,
        kind: 'account',
        category: 'verification',
        eventKey: `verified:${targetUid}:${nextVerified}:${Date.now()}`,
        entityType: 'profile',
        entityId: targetUid,
        deepLink: 'profile',
        bypassBlockCheck: true,
        title: nextVerified ? 'Account verified' : 'Verification updated',
        body: nextVerified
          ? 'Your Vybe Connect profile has received a verified badge.'
          : 'Your account verification badge status has been updated.',
      });
      res.json({ user: result.user });
    }
  );

  app.patch(
    '/api/admin/users/:uid/kyc',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const status = req.body?.status;
      if (status !== 'verified' && status !== 'rejected') {
        res.status(400).json({ error: 'KYC review status must be verified or rejected.' });
        return;
      }
      const updated = adminReviewCreatorKyc({
        uid: String(req.params.uid),
        status,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'User account not found on server ledger.' });
        return;
      }
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybe_admin',
        action: `creator_kyc_${status}`,
        targetType: 'user_account',
        targetId: String(req.params.uid),
        details: { status, reason: req.body?.reason || '' },
      });
      notifyUserEvent({
        uid: String(req.params.uid),
        kind: 'account',
        category: 'kyc_update',
        eventKey: `kyc:${String(req.params.uid)}:${status}:${Date.now()}`,
        entityType: 'account',
        entityId: String(req.params.uid),
        deepLink: 'wallet',
        bypassBlockCheck: true,
        title: status === 'verified' ? 'Creator verification approved' : 'Creator verification needs attention',
        body:
          status === 'verified'
            ? 'Your creator identity verification has been approved. Payouts are now enabled.'
            : `Your creator identity verification was not approved${req.body?.reason ? `: ${String(req.body.reason).slice(0, 120)}` : '.'}`,
      });
      res.json({ user: updated });
    }
  );

  app.post(
    '/api/admin/coin-packages',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      if (!Array.isArray(req.body?.coinPackages)) {
        res.status(400).json({ error: 'coinPackages array is required.' });
        return;
      }
      const updated = setCoinPackages(req.body.coinPackages as CoinPackage[]);
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybe_admin',
        action: 'coin_packages_updated',
        targetType: 'coin_packages',
        targetId: 'global',
        details: { count: updated.length },
      });
      res.json({ coinPackages: updated });
    }
  );

  app.post(
    '/api/admin/economy-config',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const updated = updateEconomyConfig((req.body || {}) as Partial<EconomyConfig>);
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybe_admin',
        action: 'economy_config_updated',
        targetType: 'economy_config',
        targetId: 'global',
        details: (req.body || {}) as Record<string, unknown>,
      });
      res.json({ economyConfig: updated });
    }
  );

  app.post(
    '/api/admin/gift-catalog',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      if (!req.body?.gift?.id) {
        res.status(400).json({ error: 'Gift payload is required.' });
        return;
      }
      const updated = upsertGiftCatalogOverride(req.body.gift as GiftTier);
      appendAdminAuditLog({
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybe_admin',
        action: 'gift_catalog_override_updated',
        targetType: 'gift_tier',
        targetId: String((req.body.gift as GiftTier).id),
        details: {
          name: (req.body.gift as GiftTier).name,
          costVc: (req.body.gift as GiftTier).costVc,
        },
      });
      res.json({ gift: updated });
    }
  );

  app.get(
    '/api/admin/gift-categories',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json({ giftCategories: listGiftCategories() });
    }
  );

  app.post(
    '/api/admin/gift-categories',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const body = (req.body || {}) as {
        id?: string;
        name?: string;
        description?: string;
        icon?: string;
        sortOrder?: number;
        active?: boolean;
      };
      if (!body.name || !String(body.name).trim()) {
        res.status(400).json({ error: 'Category name is required.' });
        return;
      }
      const category = upsertGiftCategory({
        id: body.id,
        name: String(body.name),
        description: body.description,
        icon: body.icon,
        sortOrder: body.sortOrder,
        active: body.active,
      });
      res.json({ category, giftCategories: listGiftCategories() });
    }
  );

  app.delete(
    '/api/admin/gift-categories/:id',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const deleted = deleteGiftCategory(String(req.params.id));
      if (!deleted) {
        res.status(404).json({ error: 'Gift category not found.' });
        return;
      }
      res.json({ deleted: true, giftCategories: listGiftCategories() });
    }
  );

  app.get(
    '/api/admin/sounds',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json({ sounds: listStoredPlatformSounds({ includeRemoved: true }) });
    }
  );

  app.post(
    '/api/admin/sounds/:id/moderate',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const soundId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const status = req.body?.moderationStatus;
      const allowReuse = req.body?.allowReuse;
      const updated = moderateStoredSound(soundId, {
        moderationStatus:
          status === 'active' || status === 'restricted' || status === 'removed'
            ? status
            : undefined,
        allowReuse: typeof allowReuse === 'boolean' ? allowReuse : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Music track not found.' });
        return;
      }
      res.json({ ok: true, sound: updated });
    }
  );

  const buildMonthlySchedulerDeps = (): MonthlyPayoutSchedulerDeps => {
    const ppCfg = inspectPayPalConfig();
    const psCfg = inspectPaystackSecretKey();
    return {
      paypalPayoutsEnabled: isPayPalPayoutsEnabled(),
      paypalMode: ppCfg.mode === 'live' ? 'live' : 'sandbox',
      paystackTransfersEnabled: isPaystackTransfersEnabled(),
      paystackMode: psCfg.mode === 'live' ? 'live' : 'test',
      dispatchPayPalPayout: async ({ reference, recipientEmail, netKes, kesPerUsd, note }) => {
        const res = await initiatePayPalPayout({
          reference,
          netKes,
          kesPerUsd,
          recipientEmail,
          note,
        });
        return {
          ok: res.ok,
          providerReference: res.providerReference,
          providerStatus: res.providerStatus,
          nextStatus: res.nextStatus,
          error: res.error,
        };
      },
      dispatchPaystackTransfer: async ({ reference, channel, destination, accountName, bankCode, netKes, reason }) => {
        const res = await initiatePaystackWithdrawalTransfer({
          reference,
          netAmountKes: netKes,
          channel,
          destination,
          accountName,
          bankCode,
          reason,
        });
        return {
          ok: res.ok,
          providerReference: res.providerReference,
          providerStatus: res.providerStatus,
          nextStatus: res.nextStatus === 'processing' ? 'processing' : undefined,
          error: res.error,
        };
      },
    };
  };

  app.get(
    '/api/admin/withdrawals',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const overview = listAdminWithdrawalsOverview();
      const ppCfg = inspectPayPalConfig();
      const psCfg = inspectPaystackSecretKey();
      res.json({
        ...overview,
        paystackTransfersReady: isPaystackTransfersEnabled(),
        paypalPayoutsReady: isPayPalPayoutsEnabled(),
        paypalMode: ppCfg.mode,
        paystackMode: psCfg.mode,
        payoutSchedulerEnabled: process.env.PAYOUT_SCHEDULER_ENABLED !== 'false',
      });
    }
  );

  app.patch(
    '/api/admin/payout-methods/:uid/verify',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const targetUid = String(req.params.uid || '').trim();
      if (!targetUid) {
        res.status(400).json({ error: 'Creator UID is required.' });
        return;
      }
      const { verified } = (req.body || {}) as { verified?: boolean };
      const updated = adminVerifyCreatorPayoutMethod({
        uid: targetUid,
        verified: Boolean(verified),
        actorUid: req.authUser?.uid || 'admin',
      });
      if (!updated) {
        res.status(404).json({ error: 'No saved payout method found for this creator.' });
        return;
      }
      res.json({ ok: true, payoutMethod: updated });
    }
  );

  app.post(
    '/api/admin/payouts/run-monthly-cycle',
    createRateLimiter(5, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const { dryRun } = (req.body || {}) as { dryRun?: boolean };
      const result = await runMonthlyAutomatedPayoutCycle({
        deps: buildMonthlySchedulerDeps(),
        triggerSource: 'admin_manual',
        dryRun: Boolean(dryRun),
        actorUid: req.authUser?.uid || 'admin',
        actorHandle: req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : '@vybe_admin',
      });
      if (!result.ok) {
        res.status(409).json({ error: result.skippedReason || 'Unable to run monthly payout cycle.', run: result.run });
        return;
      }
      res.json({ ok: true, run: result.run });
    }
  );

  app.patch(
    '/api/admin/payouts/:reference',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const refOrId = String(req.params.reference);
      const receipt = getPayoutReceiptByRefOrId(refOrId);
      if (!receipt) {
        res.status(404).json({ error: 'Withdrawal receipt not found.' });
        return;
      }

      const actorUid = req.authUser?.uid || 'admin';
      const actorHandle = req.authUser?.email
        ? `@${req.authUser.email.split('@')[0]}`
        : '@vybe_admin';

      const { action, status, note, providerReference } = (req.body || {}) as {
        action?:
          | 'under_review'
          | 'dispatch_provider'
          | 'confirm_manual_settlement'
          | 'fail'
          | 'reverse';
        status?: string;
        note?: string;
        providerReference?: string;
      };

      // Automated provider dispatch requested by admin
      if (action === 'dispatch_provider' || status === 'approved') {
        const cfg = getEconomyConfig();
        if (receipt.channel === 'paypal') {
          if (!isPayPalPayoutsEnabled()) {
            // Move into processing manual settlement queue if admin clicked 'approved' or reject dispatch_provider cleanly
            if (action === 'dispatch_provider') {
              res.status(422).json({
                error:
                  'PayPal Payouts API is not enabled (PAYPAL_PAYOUTS_ENABLED=true required). Use verified off-platform settlement with receipt reference after sending PayPal payout.',
              });
              return;
            }
          } else {
            const dispatch = await initiatePayPalPayout({
              reference: receipt.reference,
              netKes: receipt.netAmountKes || receipt.amountKes,
              kesPerUsd: cfg.kesPerUsd || 130,
              recipientEmail: receipt.destination,
              note: note || `Admin approved payout ${receipt.reference}`,
            });
            if (!dispatch.ok) {
              res.status(422).json({ error: dispatch.error || 'PayPal Payouts dispatch failed.' });
              return;
            }
            const moved = transitionWithdrawalStatus({
              idOrRef: receipt.reference,
              nextStatus: dispatch.nextStatus || 'processing',
              actorUid,
              actorRole: 'admin',
              actorHandle,
              providerMode: 'paypal_payout',
              providerReference: dispatch.providerReference,
              providerStatus: dispatch.providerStatus,
              note: note || `Dispatched via PayPal Payouts (${dispatch.providerReference})`,
            });
            res.json({ receipt: moved.receipt, wallet: moved.wallet, auditLog: moved.auditLog });
            return;
          }
        } else {
          if (!isPaystackTransfersEnabled()) {
            if (action === 'dispatch_provider') {
              res.status(422).json({
                error:
                  'Paystack Transfers API is not enabled (PAYSTACK_TRANSFER_ENABLED=true required). Use verified manual settlement with M-Pesa/Bank receipt reference after transferring.',
              });
              return;
            }
          } else {
            const creatorAcct = getUserAccountByUid(receipt.uid);
            const dispatch = await initiatePaystackWithdrawalTransfer({
              reference: receipt.reference,
              netAmountKes: receipt.netAmountKes || receipt.amountKes,
              channel: receipt.channel,
              destination: receipt.destination,
              accountName:
                receipt.channelDetails?.accountName ||
                receipt.kycSnapshot?.legalName ||
                creatorAcct?.displayName ||
                'Vybe Creator',
              bankCode: receipt.channelDetails?.bankCode,
              reason: note || `Vybe Connect payout ${receipt.reference}`,
            });
            if (!dispatch.ok) {
              res.status(422).json({ error: dispatch.error || 'Paystack transfer dispatch failed.' });
              return;
            }
            const moved = transitionWithdrawalStatus({
              idOrRef: receipt.reference,
              nextStatus: dispatch.nextStatus || 'processing',
              actorUid,
              actorRole: 'admin',
              actorHandle,
              providerMode: 'paystack_transfer',
              providerReference: dispatch.providerReference,
              providerStatus: dispatch.providerStatus,
              verifiedProviderConfirmation: dispatch.nextStatus === 'completed',
              note: note || `Dispatched via Paystack Transfers (${dispatch.providerReference})`,
            });
            res.json({ receipt: moved.receipt, wallet: moved.wallet, auditLog: moved.auditLog });
            return;
          }
        }

        const processingFallback = transitionWithdrawalStatus({
          idOrRef: receipt.reference,
          nextStatus: 'processing',
          actorUid,
          actorRole: 'admin',
          actorHandle,
          note: note || 'Approved by admin; queued for verified settlement confirmation',
        });
        if (!processingFallback.ok) {
          res.status(400).json({ error: processingFallback.error });
          return;
        }
        res.json({
          receipt: processingFallback.receipt,
          wallet: processingFallback.wallet,
          auditLog: processingFallback.auditLog,
        });
        return;
      }

      if (action === 'confirm_manual_settlement' || status === 'paid' || status === 'completed') {
        const cleanProvRef = String(providerReference || '').trim();
        if (!cleanProvRef || cleanProvRef.length < 4) {
          res.status(400).json({
            error:
              'Official settlement/provider transaction reference (e.g. M-Pesa/Bank/PayPal TX code, min 4 chars) is required before marking Completed.',
          });
          return;
        }
        const done = transitionWithdrawalStatus({
          idOrRef: receipt.reference,
          nextStatus: 'completed',
          actorUid,
          actorRole: 'admin',
          actorHandle,
          providerMode: 'manual_settlement',
          providerReference: cleanProvRef,
          providerStatus: 'verified_manual_settlement',
          verifiedProviderConfirmation: true,
          note: note || `Verified manual settlement reference: ${cleanProvRef}`,
        });
        if (!done.ok) {
          res.status(400).json({ error: done.error });
          return;
        }
        res.json({ receipt: done.receipt, wallet: done.wallet, auditLog: done.auditLog });
        return;
      }

      const mappedTarget =
        action === 'under_review'
          ? 'under_review'
          : action === 'fail' || status === 'rejected'
          ? 'failed'
          : action === 'reverse'
          ? 'reversed'
          : status;

      if (!mappedTarget) {
        res.status(400).json({ error: 'Valid withdrawal action or target status required.' });
        return;
      }

      const result = transitionWithdrawalStatus({
        idOrRef: receipt.reference,
        nextStatus: mappedTarget,
        actorUid,
        actorRole: 'admin',
        actorHandle,
        note: note || `Admin action: ${mappedTarget}`,
        providerReference: providerReference?.trim() || undefined,
        failureReason:
          mappedTarget === 'failed' || mappedTarget === 'reversed'
            ? note || `Marked ${mappedTarget} by admin`
            : undefined,
      });

      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Unable to update withdrawal status.' });
        return;
      }
      if (result.receipt?.uid) {
        const statusLabel =
          mappedTarget === 'completed'
            ? 'completed'
            : mappedTarget === 'failed'
            ? 'rejected'
            : mappedTarget === 'processing'
            ? 'processing'
            : mappedTarget === 'under_review'
            ? 'under review'
            : mappedTarget;
        notifyUserEvent({
          uid: result.receipt.uid,
          kind: 'wallet',
          category: `withdrawal_${mappedTarget}`,
          eventKey: `withdrawal:${result.receipt.reference}:${mappedTarget}`,
          entityType: 'withdrawal',
          entityId: result.receipt.reference,
          deepLink: 'wallet',
          bypassBlockCheck: true,
          title: `Withdrawal ${statusLabel}`,
          body: `Your withdrawal ${result.receipt.reference} (KES ${Number(result.receipt.amountKes || 0).toFixed(2)}) is now ${statusLabel}.`,
        });
      }
      res.json({ receipt: result.receipt, wallet: result.wallet, auditLog: result.auditLog });
    }
  );

  app.post(
    '/api/admin/deposits/:reference/review',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const decision = req.body?.decision;
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'decision must be approved or rejected.' });
        return;
      }
      const actorUid = req.authUser?.uid || 'admin';
      const actorHandle = req.authUser?.email
        ? `@${req.authUser.email.split('@')[0]}`
        : '@vybe_admin';
      const result = reviewPendingDepositTransaction({
        reference: String(req.params.reference),
        decision,
        actorUid,
        actorHandle,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      });
      if (!result.ok) {
        res.status(result.statusCode || 400).json({ error: result.error });
        return;
      }
      if (result.transaction?.uid) {
        notifyUserEvent({
          uid: result.transaction.uid,
          kind: 'wallet',
          category: decision === 'approved' ? 'wallet_credit' : 'payment_failed',
          eventKey: `deposit_review:${result.transaction.reference}:${decision}`,
          entityType: 'transaction',
          entityId: result.transaction.reference,
          deepLink: 'wallet',
          bypassBlockCheck: true,
          title: decision === 'approved' ? 'Deposit credited' : 'Deposit rejected',
          body:
            decision === 'approved'
              ? `Your deposit ${result.transaction.reference} was approved and credited to your wallet.`
              : `Your deposit ${result.transaction.reference} was rejected${req.body?.reason ? `: ${String(req.body.reason).slice(0, 120)}` : '.'}`,
        });
      }
      res.json({
        ok: true,
        transaction: result.transaction,
        wallet: result.wallet,
      });
    }
  );

  app.get(
    '/api/admin/vip-limit-requests',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json({ requests: listVipLimitRequests() });
    }
  );

  app.post(
    '/api/admin/vip-limit-requests/:id/review',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const decision = req.body?.decision;
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'decision must be approved or rejected.' });
        return;
      }
      const actorUid = req.authUser?.uid || 'admin';
      const actorHandle = req.authUser?.email
        ? `@${req.authUser.email.split('@')[0]}`
        : '@vybe_admin';
      const result = reviewVipLimitRequest({
        id: String(req.params.id),
        decision,
        actorUid,
        actorHandle,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ok: true, request: result.request });
    }
  );

  app.get(
    '/api/admin/audit-logs',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const limit = Math.min(300, Math.max(1, Number(req.query.limit ?? 150) || 150));
      res.json({ auditLogs: listAdminAuditLogs(limit) });
    }
  );

  app.get(
    '/api/admin/financial-report',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const rawRange = String(req.query.range || '30d');
      const allowedRanges: AdminFinancialRangePreset[] = ['today', 'yesterday', '7d', '30d', 'custom'];
      const range = allowedRanges.includes(rawRange as AdminFinancialRangePreset)
        ? (rawRange as AdminFinancialRangePreset)
        : '30d';
      const from = typeof req.query.from === 'string' ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' ? req.query.to : undefined;
      res.json({
        summary: getAdminFinancialSummary(),
        report: getAdminFinancialReport({ range, from, to }),
        generatedAt: new Date().toISOString(),
      });
    }
  );

  app.get(
    '/api/admin/financial-report.csv',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const rawRange = String(req.query.range || '30d');
      const allowedRanges: AdminFinancialRangePreset[] = ['today', 'yesterday', '7d', '30d', 'custom'];
      const range = allowedRanges.includes(rawRange as AdminFinancialRangePreset)
        ? (rawRange as AdminFinancialRangePreset)
        : '30d';
      const from = typeof req.query.from === 'string' ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' ? req.query.to : undefined;
      const report = getAdminFinancialReport({ range, from, to });
      const csv = formatAdminFinancialReportCsv(report);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="vybe-connect-financial-report-${range}.csv"`
      );
      res.status(200).send(csv);
    }
  );

  // Biometric Security (WebAuthn Passkey + Server-Hashed Backup PIN) Routes
  app.get(
    '/api/security/biometric/status',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated account required.' });
        return;
      }
      res.json({ status: getPublicBiometricStatus(uid) });
    }
  );

  app.post(
    '/api/security/biometric/challenge',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated account required.' });
        return;
      }
      const { purpose } = req.body as { purpose?: BiometricPurpose };
      const allowedPurposes: BiometricPurpose[] = [
        'enroll',
        'login',
        'deposit',
        'withdrawal',
        'manage',
      ];
      if (!purpose || !allowedPurposes.includes(purpose)) {
        res.status(400).json({ error: 'Valid biometric challenge purpose is required.' });
        return;
      }

      const challenge = crypto.randomBytes(32).toString('base64url');
      biometricChallenges.set(`${uid}:${purpose}`, {
        challenge,
        uid,
        purpose,
        expiresAt: Date.now() + 2 * 60 * 1000,
      });

      const status = getPublicBiometricStatus(uid);
      res.json({
        challenge,
        credentialId: status.credentialId ?? null,
      });
    }
  );

  app.post(
    '/api/security/biometric/enroll',
    createRateLimiter(12, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated account required.' });
        return;
      }

      const {
        credentialId,
        credentialLabel,
        clientDataJSON,
        publicKeySpki,
        publicKeyAlg,
        rpId,
        pin,
        protectLogin = true,
        protectDeposit = true,
        protectWithdrawal = true,
      } = req.body as {
        credentialId?: string;
        credentialLabel?: string;
        clientDataJSON?: string;
        publicKeySpki?: string;
        publicKeyAlg?: number;
        rpId?: string;
        pin?: string;
        protectLogin?: boolean;
        protectDeposit?: boolean;
        protectWithdrawal?: boolean;
      };

      const existing = getBiometricProfileRecord(uid);
      if (existing?.enabled) {
        const proof = req.header('X-Biometric-Proof');
        if (!verifyBiometricProofToken(proof, uid, 'manage')) {
          res.status(403).json({
            code: 'BIOMETRIC_REQUIRED',
            error: 'Verify your current biometric lock before replacing credentials.',
          });
          return;
        }
      }

      let nextCredentialId = existing?.credentialId;
      let nextCredentialLabel = existing?.credentialLabel;
      let nextRpId = existing?.rpId;
      let nextPublicKeySpki = existing?.publicKeySpki;
      let nextPublicKeyAlg = existing?.publicKeyAlg;

      if (credentialId && clientDataJSON) {
        const challengeRec = biometricChallenges.get(`${uid}:enroll`);
        if (!challengeRec || challengeRec.expiresAt < Date.now()) {
          res.status(400).json({ error: 'Enrollment challenge expired. Please try again.' });
          return;
        }
        if (!publicKeySpki || typeof publicKeySpki !== 'string') {
          res.status(400).json({
            error: 'Device public key (SPKI) is required for cryptographic passkey verification. Please update your browser or set a 6-digit Security PIN.',
          });
          return;
        }
        try {
          const parsedClientData = JSON.parse(
            Buffer.from(clientDataJSON, 'base64url').toString('utf8')
          ) as { type?: string; challenge?: string };
          if (
            parsedClientData.type !== 'webauthn.create' ||
            parsedClientData.challenge !== challengeRec.challenge
          ) {
            res.status(400).json({ error: 'Invalid biometric registration challenge.' });
            return;
          }
          // Validate publicKeySpki parses cleanly as SPKI DER key
          crypto.createPublicKey({
            key: Buffer.from(publicKeySpki, 'base64'),
            format: 'der',
            type: 'spki',
          });
          biometricChallenges.delete(`${uid}:enroll`);
          nextCredentialId = String(credentialId).slice(0, 512);
          nextCredentialLabel = String(credentialLabel || 'Device Biometrics').slice(0, 80);
          nextRpId = rpId ? String(rpId).slice(0, 120) : undefined;
          nextPublicKeySpki = publicKeySpki.slice(0, 1024);
          nextPublicKeyAlg = typeof publicKeyAlg === 'number' ? publicKeyAlg : -7;
        } catch {
          res.status(400).json({ error: 'Malformed biometric registration or public key payload.' });
          return;
        }
      }

      let nextPinHash = existing?.pinHash;
      if (typeof pin === 'string' && pin.trim().length > 0) {
        if (!/^\d{6}$/.test(pin.trim())) {
          res.status(400).json({ error: 'Security PIN must be exactly 6 digits.' });
          return;
        }
        nextPinHash = hashSecurityPin(pin.trim());
      }

      if (!nextCredentialId && !nextPinHash) {
        res.status(400).json({
          error: 'Register device biometrics (Fingerprint/Face ID) or set a 6-digit Security PIN.',
        });
        return;
      }

      const status = upsertBiometricProfileRecord(uid, {
        enabled: true,
        credentialId: nextCredentialId,
        credentialLabel: nextCredentialLabel,
        rpId: nextRpId,
        publicKeySpki: nextPublicKeySpki,
        publicKeyAlg: nextPublicKeyAlg,
        pinHash: nextPinHash,
        protectLogin: Boolean(protectLogin),
        protectDeposit: Boolean(protectDeposit),
        protectWithdrawal: Boolean(protectWithdrawal),
      });

      res.json({
        status,
        loginProof: issueBiometricProofToken(uid, 'login'),
      });
    }
  );

  app.post(
    '/api/security/biometric/verify',
    createRateLimiter(25, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated account required.' });
        return;
      }

      const lockCheck = isSecurityAccountLocked(uid);
      if (lockCheck.locked) {
        const minsLeft = Math.max(1, Math.ceil((lockCheck.retryAfterSec ?? 60) / 60));
        res.status(429).json({
          code: 'ACCOUNT_LOCKED',
          error: `Too many failed security attempts. Try again in ${minsLeft} minute(s).`,
        });
        return;
      }

      const {
        purpose,
        credentialId,
        clientDataJSON,
        authenticatorData,
        signature,
        pin,
        totpCode,
      } = req.body as {
        purpose?: BiometricPurpose;
        credentialId?: string;
        clientDataJSON?: string;
        authenticatorData?: string;
        signature?: string;
        pin?: string;
        totpCode?: string;
      };

      const allowedPurposes: BiometricPurpose[] = ['login', 'deposit', 'withdrawal', 'manage'];
      if (!purpose || !allowedPurposes.includes(purpose)) {
        res.status(400).json({ error: 'Invalid biometric verification purpose.' });
        return;
      }

      const record = getBiometricProfileRecord(uid);
      if (!record || !record.enabled) {
        res.status(400).json({ error: 'Biometric security is not enabled for this account.' });
        return;
      }

      if (typeof totpCode === 'string' && totpCode.trim().length > 0) {
        if (!record.totpEnabled) {
          res.status(400).json({ error: 'Authenticator 2FA is not enabled on this account.' });
          return;
        }
        if (!verifyUserTotpOrRecovery(uid, totpCode.trim())) {
          const failState = recordSecurityVerifyFailure(uid);
          res.status(failState.lockedUntil ? 429 : 403).json({
            error: failState.lockedUntil
              ? 'Too many failed attempts. Security verification temporarily locked.'
              : 'Incorrect 2FA or recovery code.',
          });
          return;
        }
        clearSecurityVerifyFailures(uid);
        res.json({
          verified: true,
          method: 'totp',
          biometricProof: issueBiometricProofToken(uid, purpose),
        });
        return;
      }

      if (typeof pin === 'string' && pin.trim().length > 0) {
        if (!record.pinHash) {
          res.status(400).json({ error: 'No backup Security PIN is set on this account.' });
          return;
        }
        if (!verifySecurityPinHash(pin.trim(), record.pinHash)) {
          const failState = recordSecurityVerifyFailure(uid);
          res.status(failState.lockedUntil ? 429 : 403).json({
            error: failState.lockedUntil
              ? 'Too many failed PIN attempts. Security verification temporarily locked.'
              : 'Incorrect 6-digit Security PIN.',
          });
          return;
        }
        clearSecurityVerifyFailures(uid);
        res.json({
          verified: true,
          method: 'pin',
          biometricProof: issueBiometricProofToken(uid, purpose),
        });
        return;
      }

      if (!credentialId || !clientDataJSON || !authenticatorData || !signature) {
        res.status(400).json({ error: 'Complete WebAuthn passkey assertion payload (signature & authenticatorData) is required.' });
        return;
      }
      if (!record.credentialId || record.credentialId !== credentialId) {
        recordSecurityVerifyFailure(uid);
        res.status(403).json({ error: 'Biometric passkey does not match this account.' });
        return;
      }
      if (!record.publicKeySpki) {
        res.status(400).json({
          error: 'Legacy passkey lacks a stored public key. Verify with your PIN/2FA and re-register your passkey.',
        });
        return;
      }

      const challengeRec = biometricChallenges.get(`${uid}:${purpose}`);
      if (!challengeRec || challengeRec.expiresAt < Date.now()) {
        res.status(400).json({ error: 'Biometric verification expired. Please try again.' });
        return;
      }

      try {
        const parsedClientData = JSON.parse(
          Buffer.from(clientDataJSON, 'base64url').toString('utf8')
        ) as { type?: string; challenge?: string };
        if (
          parsedClientData.type !== 'webauthn.get' ||
          parsedClientData.challenge !== challengeRec.challenge
        ) {
          recordSecurityVerifyFailure(uid);
          res.status(403).json({ error: 'Biometric challenge verification failed.' });
          return;
        }
        const sigCheck = verifyWebAuthnAssertionSignature({
          publicKeySpkiB64: record.publicKeySpki,
          publicKeyAlg: record.publicKeyAlg,
          authenticatorDataB64u: authenticatorData,
          clientDataJsonB64u: clientDataJSON,
          signatureB64u: signature,
          expectedRpId: record.rpId,
        });
        if (!sigCheck.ok) {
          recordSecurityVerifyFailure(uid);
          res.status(403).json({ error: sigCheck.error || 'Passkey signature verification failed.' });
          return;
        }
        biometricChallenges.delete(`${uid}:${purpose}`);
        clearSecurityVerifyFailures(uid);
        res.json({
          verified: true,
          method: 'passkey',
          biometricProof: issueBiometricProofToken(uid, purpose),
        });
      } catch {
        res.status(400).json({ error: 'Malformed biometric assertion data.' });
      }
    }
  );

  // TOTP Authenticator 2FA Setup, Enable & Disable
  app.post(
    '/api/security/2fa/setup',
    createRateLimiter(12, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated account required.' });
        return;
      }
      const existing = getBiometricProfileRecord(uid);
      if (existing?.enabled && existing.totpEnabled) {
        const proof = req.header('X-Biometric-Proof');
        if (!verifyBiometricProofToken(proof, uid, 'manage')) {
          res.status(403).json({
            code: 'BIOMETRIC_REQUIRED',
            error: 'Verify your current security lock before rotating 2FA.',
          });
          return;
        }
      }
      const { secret, recoveryCodes } = setupUserTotp2fa(uid);
      const label = req.authUser?.email || uid;
      const otpauthUri = buildTotpUri(secret, label);
      res.json({ secret, otpauthUri, recoveryCodes });
    }
  );

  app.post(
    '/api/security/2fa/enable',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated account required.' });
        return;
      }
      const code = String(req.body?.code || '').trim();
      const result = enableUserTotp2fa(uid, code);
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Invalid 2FA verification code.' });
        return;
      }
      notifyUserEvent({
        uid,
        kind: 'security',
        category: 'security_2fa',
        eventKey: `2fa_enabled:${uid}:${Date.now()}`,
        entityType: 'account',
        entityId: uid,
        deepLink: 'settings',
        bypassBlockCheck: true,
        title: 'Two-factor authentication enabled',
        body: 'Two-factor authentication is now active on your Vybe Connect account.',
      });
      res.json({
        status: getPublicBiometricStatus(uid),
        loginProof: issueBiometricProofToken(uid, 'login'),
      });
    }
  );

  app.post(
    '/api/security/2fa/disable',
    createRateLimiter(12, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated account required.' });
        return;
      }
      const proof = req.header('X-Biometric-Proof');
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const validProof = verifyBiometricProofToken(proof, uid, 'manage');
      const validCode = code ? verifyUserTotpOrRecovery(uid, code) : false;
      if (!validProof && !validCode) {
        res.status(403).json({
          code: 'BIOMETRIC_REQUIRED',
          error: 'Verify a 2FA code or security proof before disabling 2FA.',
        });
        return;
      }
      const status = disableUserTotp2fa(uid);
      notifyUserEvent({
        uid,
        kind: 'security',
        category: 'security_2fa_disabled',
        eventKey: `2fa_disabled:${uid}:${Math.floor(Date.now() / 60_000)}`,
        entityType: 'settings',
        entityId: 'security',
        deepLink: 'settings',
        bypassBlockCheck: true,
        title: 'Two-factor authentication disabled',
        body: 'Two-factor authentication was turned off for your account. If this was not you, re-enable it immediately.',
      });
      res.json({ status });
    }
  );

  // User Privacy Export & Real Account Deletion / Anonymization
  app.get(
    '/api/account/privacy-export',
    createRateLimiter(6, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      res.json({ exportData: exportUserPrivacySnapshot(uid) });
    }
  );

  app.delete(
    '/api/account',
    createRateLimiter(5, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const bioStatus = getPublicBiometricStatus(uid);
      if (bioStatus.enabled) {
        const proof = req.header('X-Biometric-Proof');
        if (!verifyBiometricProofToken(proof, uid, 'manage')) {
          res.status(403).json({
            code: 'BIOMETRIC_REQUIRED',
            error: 'Verify your security lock / 2FA before deleting your account.',
          });
          return;
        }
      }
      const result = deleteAndAnonymizeUserAccount(uid);
      for (const fname of result.privateMediaFilenames) {
        const p = path.resolve(privateUploadsDir, path.basename(fname));
        if (p.startsWith(privateUploadsDir + path.sep) && fs.existsSync(p)) {
          try {
            fs.unlinkSync(p);
          } catch {
            // ignore unlink race
          }
        }
      }
      res.json({ deleted: result.deleted, anonymizedHandle: result.anonymizedHandle });
    }
  );

  app.post(
    '/api/security/biometric/preferences',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated account required.' });
        return;
      }
      const { enabled, protectLogin, protectDeposit, protectWithdrawal } = req.body as {
        enabled?: boolean;
        protectLogin?: boolean;
        protectDeposit?: boolean;
        protectWithdrawal?: boolean;
      };

      const current = getBiometricProfileRecord(uid);
      if (current?.enabled) {
        const proof = req.header('X-Biometric-Proof');
        if (!verifyBiometricProofToken(proof, uid, 'manage')) {
          res.status(403).json({
            code: 'BIOMETRIC_REQUIRED',
            error: 'Verify biometrics before changing security lock preferences.',
          });
          return;
        }
      }

      if (enabled === false) {
        const status = upsertBiometricProfileRecord(uid, {
          enabled: false,
          protectLogin: false,
          protectDeposit: false,
          protectWithdrawal: false,
          credentialId: undefined,
          credentialLabel: undefined,
          rpId: undefined,
          publicKeySpki: undefined,
          publicKeyAlg: undefined,
          pinHash: undefined,
          totpEnabled: false,
          totpSecretEnc: undefined,
          totpRecoveryHashesJson: undefined,
        });
        res.json({ status });
        return;
      }

      const status = upsertBiometricProfileRecord(uid, {
        ...(typeof protectLogin === 'boolean' ? { protectLogin } : {}),
        ...(typeof protectDeposit === 'boolean' ? { protectDeposit } : {}),
        ...(typeof protectWithdrawal === 'boolean' ? { protectWithdrawal } : {}),
      });
      res.json({ status });
    }
  );

  // Real-Time Google Search Grounding Agent (@google/genai)
  app.post(
    '/api/google-search/ask',
    createRateLimiter(15, 60_000),
    async (req: Request, res: Response) => {
      const body = (req.body || {}) as {
        query?: unknown;
        focus?: unknown;
        history?: unknown;
      };
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      if (query.length < 2 || query.length > 500) {
        res.status(400).json({
          error: 'Enter a search question between 2 and 500 characters.',
        });
        return;
      }

      const focus =
        body.focus === 'news' ||
        body.focus === 'events' ||
        body.focus === 'factcheck'
          ? body.focus
          : 'general';

      const focusDirective =
        focus === 'factcheck'
          ? 'Focus on fact-checking the claim clearly: state what is verified, what is misleading or unconfirmed, and cite live sources.'
          : focus === 'news'
          ? 'Focus on recent news coverage, dates, and key developments from reputable sources.'
          : focus === 'events'
          ? 'Focus on current events, schedules, locations, and real-time updates.'
          : 'Provide a clear, accurate, up-to-date answer grounded in live Google Search results.';

      const rawHistory = Array.isArray(body.history) ? body.history.slice(-6) : [];
      const historyContents = rawHistory
        .filter(
          (item): item is { role: 'user' | 'model'; text: string } =>
            Boolean(item) &&
            typeof item === 'object' &&
            ((item as { role?: unknown }).role === 'user' ||
              (item as { role?: unknown }).role === 'model') &&
            typeof (item as { text?: unknown }).text === 'string' &&
            Boolean((item as { text: string }).text.trim())
        )
        .map((item) => ({
          role: item.role,
          parts: [{ text: item.text.trim().slice(0, 800) }],
        }));

      try {
        const ai = getGeminiAiClient();
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            ...historyContents,
            { role: 'user', parts: [{ text: query }] },
          ],
          config: {
            systemInstruction: `You are the VYBE CONNECT Google Search assistant. ${focusDirective} Keep responses concise, accurate, and easy to read.`,
            tools: [{ googleSearch: {} }],
          },
        });

        const answer = response.text?.trim() || '';
        const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
        const rawChunks = groundingMetadata?.groundingChunks ?? [];
        const seenUrls = new Set<string>();
        const sources: Array<{ title: string; url: string; domain: string }> = [];

        for (const chunk of rawChunks) {
          const uri = chunk.web?.uri;
          if (!uri || seenUrls.has(uri)) continue;
          try {
            const parsedUrl = new URL(uri);
            if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
              continue;
            }
            seenUrls.add(uri);
            sources.push({
              title: (chunk.web?.title || parsedUrl.hostname).slice(0, 120),
              url: uri,
              domain: parsedUrl.hostname.replace(/^www\./, ''),
            });
          } catch {
            // Skip malformed URI
          }
        }

        const searchQueries = Array.isArray(groundingMetadata?.webSearchQueries)
          ? groundingMetadata.webSearchQueries
              .filter((q): q is string => typeof q === 'string' && Boolean(q.trim()))
              .slice(0, 6)
          : [];

        if (!answer) {
          res.status(502).json({
            error: 'No answer was returned from Google Search grounding. Try rephrasing your query.',
          });
          return;
        }

        res.json({
          answer,
          sources,
          searchQueries,
          model: 'gemini-4-hydrogen',
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Google Search request failed.';
        const lower = message.toLowerCase();
        if (lower.includes('not configured')) {
          res.status(503).json({
            error: 'Google Search grounding requires GEMINI_API_KEY in Settings > Secrets.',
          });
          return;
        }
        if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
          res.status(429).json({
            error: 'Google Search rate limit reached. Please wait a moment and try again.',
          });
          return;
        }
        if (lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
          res.status(403).json({
            error: 'Check your GEMINI_API_KEY in the Settings > Secrets panel.',
          });
          return;
        }
        console.error('Google Search grounding error:', err);
        res.status(500).json({ error: message });
      }
    }
  );

  // Creator Earnings Dashboard, KYC & KES Withdrawals (M-Pesa, Kenyan Bank & PayPal)
  app.get(
    '/api/earnings/dashboard',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated creator account required.' });
        return;
      }
      const acct = getUserAccountByUid(uid);
      const handle =
        acct?.handle ||
        (req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`);
      const dashboard = getCreatorEarningsDashboardData(uid, handle, {
        paystackTransfersReady: isPaystackTransfersEnabled(),
        paypalPayoutsReady: isPayPalPayoutsEnabled(),
      });
      res.json({ dashboard });
    }
  );

  app.post(
    '/api/creator/kyc',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated creator account required.' });
        return;
      }
      const handle = req.authUser?.email
        ? `@${req.authUser.email.split('@')[0]}`
        : `@user_${uid.slice(0, 6)}`;
      const { legalName, idNumber, phone, country, ageVerifiedConfirmed } = (req.body || {}) as {
        legalName?: string;
        idNumber?: string;
        phone?: string;
        country?: string;
        ageVerifiedConfirmed?: boolean;
      };
      const result = submitCreatorKycVerification({
        uid,
        handle,
        legalName: String(legalName || ''),
        idNumber: String(idNumber || ''),
        phone: String(phone || ''),
        country: country || 'Kenya',
        ageVerifiedConfirmed: Boolean(ageVerifiedConfirmed),
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ kyc: result.kyc });
    }
  );

  app.get(
    '/api/payouts/banks/kenya',
    requireFirebaseAuth,
    async (_req: AuthenticatedRequest, res: Response) => {
      const result = await fetchPaystackKenyaBanks();
      res.json({
        banks: result.banks,
        source: result.source,
        paystackTransfersReady: isPaystackTransfersEnabled(),
        paypalPayoutsReady: isPayPalPayoutsEnabled(),
      });
    }
  );

  app.post(
    '/api/payouts/withdraw',
    createRateLimiter(8, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authenticated creator account required.' });
        return;
      }

      const bioCheck = checkBiometricEnforcement(
        uid,
        'withdrawal',
        req.header('X-Biometric-Proof')
      );
      if (!bioCheck.ok) {
        res.status(403).json({ code: 'BIOMETRIC_REQUIRED', error: bioCheck.error });
        return;
      }

      const {
        amountKes,
        amountUsd,
        channel,
        destination,
        bankCode,
        bankName,
        accountName,
        clientRequestId,
        ageVerified,
      } = (req.body || {}) as {
        amountKes?: number;
        amountUsd?: number;
        channel?: WithdrawalChannel;
        destination?: string;
        bankCode?: string;
        bankName?: string;
        accountName?: string;
        clientRequestId?: string;
        ageVerified?: boolean;
      };

      if (ageVerified === false) {
        res.status(403).json({
          error: '18+ age verification is required before requesting a withdrawal.',
        });
        return;
      }

      const cfg = getEconomyConfig();
      const kesPerUsd = Math.max(1, cfg.kesPerUsd || 130);
      let requestedKes = NaN;
      if (amountKes !== undefined && amountKes !== null && String(amountKes).trim() !== '') {
        const parsedKes = Number(amountKes);
        requestedKes = Number.isFinite(parsedKes) ? Math.round(parsedKes * 100) / 100 : NaN;
      } else if (amountUsd !== undefined && amountUsd !== null && String(amountUsd).trim() !== '') {
        const parsedUsd = Number(amountUsd);
        requestedKes = Number.isFinite(parsedUsd) ? Math.round(parsedUsd * kesPerUsd) : NaN;
      }

      if (!Number.isFinite(requestedKes) || requestedKes <= 0) {
        res.status(400).json({
          error: 'Enter a valid withdrawal amount between KES 500 and KES 500,000.',
        });
        return;
      }

      if (channel !== 'mpesa' && channel !== 'bank' && channel !== 'paypal') {
        res.status(400).json({
          error: 'Select a valid payout channel: M-Pesa, Kenyan Bank Account, or PayPal.',
        });
        return;
      }

      const rawDest = String(destination || '').trim();
      let normalizedDestination = rawDest;
      let channelDetails: WithdrawalChannelDetails | undefined;

      if (channel === 'mpesa') {
        const phoneCheck = normalizeKenyanMpesaPhone(rawDest);
        if (!phoneCheck.ok) {
          res.status(400).json({ error: phoneCheck.error });
          return;
        }
        normalizedDestination = phoneCheck.msisdn;
        channelDetails = {
          phone: phoneCheck.msisdn,
          accountName: accountName?.trim() || undefined,
        };
      } else if (channel === 'paypal') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawDest)) {
          res.status(400).json({ error: 'Enter a valid PayPal email address.' });
          return;
        }
        normalizedDestination = rawDest.toLowerCase();
        channelDetails = { paypalEmail: normalizedDestination };
      } else {
        const digitsOrAcct = rawDest.replace(/\s+/g, '');
        if (
          digitsOrAcct.length < 6 ||
          digitsOrAcct.length > 32 ||
          !String(bankCode || '').trim() ||
          String(accountName || '').trim().length < 3
        ) {
          res.status(400).json({
            error: 'Select a Kenyan bank and enter your bank account number and account holder name.',
          });
          return;
        }
        normalizedDestination = digitsOrAcct;
        channelDetails = {
          bankCode: String(bankCode).trim(),
          bankName: String(bankName || bankCode).trim(),
          accountName: String(accountName).trim(),
          accountNumberLast4: digitsOrAcct.slice(-4),
        };
      }

      const acct = getUserAccountByUid(uid);
      const handle =
        acct?.handle ||
        (req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`);

      const creation = createCreatorWithdrawalRequest({
        uid,
        handle,
        amountKes: requestedKes,
        channel,
        destination: normalizedDestination,
        channelDetails,
        clientRequestId:
          typeof clientRequestId === 'string' ? clientRequestId.trim().slice(0, 120) : undefined,
        ageVerifiedConfirmed: ageVerified === true,
        providerMode:
          channel === 'paypal'
            ? isPayPalPayoutsEnabled()
              ? 'paypal_payout'
              : 'manual_settlement'
            : isPaystackTransfersEnabled()
            ? 'paystack_transfer'
            : 'manual_settlement',
      });

      if (!creation.ok || !creation.receipt) {
        res.status(creation.statusCode || 400).json({
          error: creation.error,
          ...(creation.nextAvailableAt ? { nextAvailableAt: creation.nextAvailableAt } : {}),
        });
        return;
      }

      let finalReceipt = creation.receipt;
      let finalWallet = creation.wallet;
      let dispatchNote: string | undefined;

      // Dispatch automatically only when admin enabled autoPayoutsEnabled, NOT duplicate, NOT flagged under_review, and provider rail is live-configured
      if (!creation.duplicate && cfg.autoPayoutsEnabled && finalReceipt.status === 'pending') {
        if ((channel === 'mpesa' || channel === 'bank') && isPaystackTransfersEnabled()) {
          const dispatch = await initiatePaystackWithdrawalTransfer({
            reference: finalReceipt.reference,
            netAmountKes: finalReceipt.netAmountKes,
            channel,
            destination: normalizedDestination,
            accountName:
              channelDetails?.accountName ||
              finalReceipt.kycSnapshot?.legalName ||
              acct?.displayName ||
              handle,
            bankCode: channelDetails?.bankCode,
          });
          if (dispatch.ok && dispatch.nextStatus) {
            const moved = transitionWithdrawalStatus({
              idOrRef: finalReceipt.reference,
              nextStatus: 'processing',
              actorUid: 'paystack_auto_dispatch',
              actorRole: 'system',
              providerMode: 'paystack_transfer',
              providerReference: dispatch.providerReference,
              providerStatus: dispatch.providerStatus,
              verifiedProviderConfirmation: false,
              note: `Auto-dispatched via Paystack Transfers (${dispatch.providerReference}); awaiting verified settlement confirmation`,
            });
            if (moved.ok && moved.receipt) {
              finalReceipt = moved.receipt;
              finalWallet = moved.wallet || finalWallet;
            }
          } else {
            dispatchNote = dispatch.error || 'Queued for admin review (Paystack transfer deferred).';
          }
        } else if (channel === 'paypal' && isPayPalPayoutsEnabled()) {
          const dispatch = await initiatePayPalPayout({
            reference: finalReceipt.reference,
            netKes: finalReceipt.netAmountKes,
            kesPerUsd,
            recipientEmail: normalizedDestination,
          });
          if (dispatch.ok && dispatch.nextStatus) {
            const moved = transitionWithdrawalStatus({
              idOrRef: finalReceipt.reference,
              nextStatus: dispatch.nextStatus,
              actorUid: 'paypal_auto_dispatch',
              actorRole: 'system',
              providerMode: 'paypal_payout',
              providerReference: dispatch.providerReference,
              providerStatus: dispatch.providerStatus,
              note: `Auto-dispatched via PayPal Payouts (${dispatch.providerReference})`,
            });
            if (moved.ok && moved.receipt) {
              finalReceipt = moved.receipt;
              finalWallet = moved.wallet || finalWallet;
            }
          } else {
            dispatchNote = dispatch.error || 'Queued for admin review (PayPal payout deferred).';
          }
        }
      }

      if (!creation.duplicate) {
        notifyUserEvent({
          uid,
          kind: 'wallet',
          category: `withdrawal_${finalReceipt.status}`,
          eventKey: `withdrawal:${finalReceipt.reference}:${finalReceipt.status}`,
          entityType: 'withdrawal',
          entityId: finalReceipt.reference,
          deepLink: 'wallet',
          bypassBlockCheck: true,
          title:
            finalReceipt.status === 'processing'
              ? 'Withdrawal processing'
              : 'Withdrawal submitted',
          body: `Your withdrawal request ${finalReceipt.reference} for KES ${Number(finalReceipt.amountKes || 0).toFixed(2)} is ${finalReceipt.status.replace('_', ' ')}.`,
        });
      }

      res.status(creation.duplicate ? 200 : 201).json({
        accepted: true,
        duplicate: Boolean(creation.duplicate),
        amountKes: finalReceipt.amountKes,
        feeKes: finalReceipt.feeKes,
        netAmountKes: finalReceipt.netAmountKes,
        amountUsd: Math.round((finalReceipt.amountKes / kesPerUsd) * 100) / 100,
        receipt: {
          ...finalReceipt,
          amountUsd: Math.round((finalReceipt.amountKes / kesPerUsd) * 100) / 100,
        },
        wallet: finalWallet,
        auditLog: creation.auditLog,
        dispatchNote,
      });
    }
  );

  app.get(
    '/api/payouts/method',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || '';
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      res.json({ payoutMethod: getCreatorSavedPayoutMethod(uid) });
    }
  );

  app.post(
    '/api/payouts/method',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || '';
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const { channel, destination, bankCode, bankName, accountName, autoPayoutEnabled } = (req.body || {}) as {
        channel?: WithdrawalChannel;
        destination?: string;
        bankCode?: string;
        bankName?: string;
        accountName?: string;
        autoPayoutEnabled?: boolean;
      };
      if (channel !== 'mpesa' && channel !== 'bank' && channel !== 'paypal') {
        res.status(400).json({ error: 'Select a valid payout method: PayPal, Bank Account, or M-Pesa.' });
        return;
      }
      const rawDest = String(destination || '').trim();
      let normalizedDest = rawDest;
      let details: WithdrawalChannelDetails | undefined;

      if (channel === 'mpesa') {
        const check = normalizeKenyanMpesaPhone(rawDest);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        normalizedDest = check.msisdn;
        details = { accountName: accountName?.trim() || undefined };
      } else if (channel === 'paypal') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawDest)) {
          res.status(400).json({ error: 'Enter a valid PayPal email address.' });
          return;
        }
        normalizedDest = rawDest.toLowerCase();
        details = {};
      } else {
        const cleanAcct = rawDest.replace(/\s+/g, '');
        if (
          cleanAcct.length < 6 ||
          cleanAcct.length > 32 ||
          !String(bankCode || '').trim() ||
          String(accountName || '').trim().length < 3
        ) {
          res.status(400).json({
            error: 'Select a bank and enter a valid account number and account holder name.',
          });
          return;
        }
        normalizedDest = cleanAcct;
        details = {
          bankCode: String(bankCode).trim(),
          bankName: String(bankName || bankCode).trim(),
          accountName: String(accountName).trim(),
          accountNumberLast4: cleanAcct.slice(-4),
        };
      }

      const saved = upsertCreatorSavedPayoutMethod({
        uid,
        channel,
        destination: normalizedDest,
        channelDetails: details,
        autoPayoutEnabled: typeof autoPayoutEnabled === 'boolean' ? autoPayoutEnabled : undefined,
      });
      res.json({ ok: true, payoutMethod: saved });
    }
  );

  app.post(
    '/api/payouts/retry/:reference',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || '';
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const reference = String(req.params.reference || '').trim();
      const actorRole = isVerifiedAdmin(req.authUser) ? 'admin' : 'creator';
      const retried = retryFailedCreatorWithdrawal({
        reference,
        actorUid: uid,
        actorRole,
      });
      if (!retried.ok || !retried.receipt) {
        res.status(retried.statusCode || 400).json({ error: retried.error || 'Retry failed.' });
        return;
      }

      const cfg = getEconomyConfig();
      const kesPerUsd = Math.max(1, cfg.kesPerUsd || 130);
      let finalReceipt = retried.receipt;
      let finalWallet = retried.wallet;
      let dispatchNote: string | undefined;

      // Auto-dispatch retry only when enabled, not under_review, and provider rail is live-configured.
      if (cfg.autoPayoutsEnabled && finalReceipt.status === 'pending') {
        const deps = buildMonthlySchedulerDeps();
        const railReady =
          finalReceipt.channel === 'paypal' ? deps.paypalPayoutsEnabled : deps.paystackTransfersEnabled;
        if (railReady) {
          const dispatch =
            finalReceipt.channel === 'paypal'
              ? await deps.dispatchPayPalPayout({
                  reference: finalReceipt.reference,
                  recipientEmail: finalReceipt.destination,
                  netKes: finalReceipt.netAmountKes,
                  amountUsd: Math.round((finalReceipt.netAmountKes / kesPerUsd) * 100) / 100,
                  kesPerUsd,
                  note: `Vybe Connect payout retry (${finalReceipt.reference})`,
                })
              : await deps.dispatchPaystackTransfer({
                  reference: finalReceipt.reference,
                  channel: finalReceipt.channel === 'bank' ? 'bank' : 'mpesa',
                  destination: finalReceipt.destination,
                  accountName: finalReceipt.channelDetails?.accountName || finalReceipt.kycSnapshot?.legalName || 'Creator',
                  bankCode: finalReceipt.channelDetails?.bankCode,
                  netKes: finalReceipt.netAmountKes,
                  reason: `Vybe Connect payout retry (${finalReceipt.reference})`,
                });
          if (dispatch.ok && dispatch.providerReference) {
            const moved = transitionWithdrawalStatus({
              idOrRef: finalReceipt.reference,
              nextStatus: 'processing',
              actorUid: uid,
              actorRole,
              providerReference: dispatch.providerReference,
              providerStatus: dispatch.providerStatus,
              verifiedProviderConfirmation: false,
              note: `Retry submitted to ${finalReceipt.channel.toUpperCase()} provider.`,
            });
            if (moved.ok && moved.receipt) {
              finalReceipt = moved.receipt;
              finalWallet = moved.wallet || finalWallet;
            }
          } else {
            const failed = transitionWithdrawalStatus({
              idOrRef: finalReceipt.reference,
              nextStatus: 'failed',
              actorUid: 'system_retry',
              actorRole: 'system',
              failureReason: dispatch.error || 'Provider payout retry failed.',
              note: 'Retry failed at provider; funds returned to available creator earnings.',
            });
            if (failed.ok && failed.receipt) {
              finalReceipt = failed.receipt;
              finalWallet = failed.wallet || finalWallet;
            }
            dispatchNote = dispatch.error || 'Retry failed at provider; funds remain in your available balance.';
          }
        }
      }

      res.status(201).json({
        ok: true,
        receipt: {
          ...finalReceipt,
          amountUsd: Math.round((finalReceipt.amountKes / kesPerUsd) * 100) / 100,
        },
        wallet: finalWallet,
        dispatchNote,
      });
    }
  );

  app.post(
    '/api/payouts/reconcile/:reference',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || '';
      const admin = isVerifiedAdmin(req.authUser);
      const refOrId = String(req.params.reference);
      const receipt = getPayoutReceiptByRefOrId(refOrId);
      if (!receipt) {
        res.status(404).json({ error: 'Withdrawal receipt not found.' });
        return;
      }
      if (receipt.uid !== uid && !admin) {
        res.status(403).json({ error: 'You do not have permission to reconcile this withdrawal.' });
        return;
      }

      if (receipt.status === 'completed' || receipt.status === 'failed' || receipt.status === 'reversed') {
        res.json({ reconciled: true, unchanged: true, receipt });
        return;
      }

      if (receipt.channel === 'paypal') {
        if (!receipt.providerReference || !isPayPalPayoutsEnabled()) {
          res.json({
            reconciled: false,
            receipt,
            message:
              'Awaiting verified PayPal Payouts webhook or manual settlement reference from Vybe Connect Finance.',
          });
          return;
        }
        const check = await verifyPayPalPayoutBatch(receipt.providerReference, receipt.reference);
        if (!check.ok || !check.nextStatus) {
          res.status(422).json({ error: check.error || 'PayPal reconciliation failed.' });
          return;
        }
        if (check.nextStatus === receipt.status) {
          res.json({ reconciled: true, unchanged: true, providerStatus: check.providerStatus, receipt });
          return;
        }
        const moved = transitionWithdrawalStatus({
          idOrRef: receipt.reference,
          nextStatus: check.nextStatus,
          actorUid: uid,
          actorRole: admin ? 'admin' : 'creator_reconcile',
          providerMode: 'paypal_payout',
          providerReference: check.providerReference,
          providerStatus: check.providerStatus,
          verifiedProviderConfirmation: check.nextStatus === 'completed',
          note: `Reconciled against PayPal Payouts API (${check.providerStatus})`,
        });
        res.json({ reconciled: true, receipt: moved.receipt, wallet: moved.wallet });
        return;
      }

      if (!isPaystackTransfersEnabled() && receipt.providerMode !== 'paystack_transfer') {
        res.json({
          reconciled: false,
          receipt,
          message:
            'Awaiting verified Paystack Transfer webhook or manual settlement reference confirmation.',
        });
        return;
      }

      const check = await verifyPaystackTransferStatus(receipt.reference);
      if (!check.ok || !check.nextStatus) {
        res.status(422).json({ error: check.error || 'Paystack transfer verification unavailable.' });
        return;
      }
      if (check.nextStatus === receipt.status) {
        res.json({ reconciled: true, unchanged: true, providerStatus: check.providerStatus, receipt });
        return;
      }
      const moved = transitionWithdrawalStatus({
        idOrRef: receipt.reference,
        nextStatus: check.nextStatus,
        actorUid: uid,
        actorRole: admin ? 'admin' : 'creator_reconcile',
        providerMode: 'paystack_transfer',
        providerReference: check.providerReference,
        providerStatus: check.providerStatus,
        verifiedProviderConfirmation: check.nextStatus === 'completed',
        note: `Reconciled against Paystack Transfers API (${check.providerStatus})`,
      });
      res.json({ reconciled: true, receipt: moved.receipt, wallet: moved.wallet });
    }
  );

  app.get(
    '/api/payouts/history',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || '';
      res.json({
        receipts: listPayoutReceiptsForUid(uid, isVerifiedAdmin(req.authUser)),
      });
    }
  );

  // Vybe Live Games Authoritative State & History
  type GameType = 'tap' | 'trivia' | 'rps' | 'guess' | 'pk' | 'wheel';

  const GAME_META: Record<GameType, { title: string; durationSec: number }> = {
    tap: { title: 'Tap Battle', durationSec: 25 },
    trivia: { title: 'Live Trivia', durationSec: 45 },
    rps: { title: 'Rock Paper Scissors', durationSec: 40 },
    guess: { title: 'Guess the Number', durationSec: 40 },
    pk: { title: 'Creator Battle (PK)', durationSec: 45 },
    wheel: { title: 'Spin the Wheel', durationSec: 45 },
  };

  const TRIVIA_BANK = [
    {
      question: 'Which city is known as the Green City in the Sun & hosts Vybe Hub?',
      answers: ['Nairobi', 'Kampala', 'Dar es Salaam', 'Kigali'],
      correct: 'Nairobi',
    },
    {
      question: 'Which West & South African genre blends house, jazz & log drums?',
      answers: ['Amapiano', 'Benga', 'Rhumba', 'Kwaito'],
      correct: 'Amapiano',
    },
    {
      question: 'What percentage of eligible monetary gift revenue goes to Vybe creators?',
      answers: ['40%', '50%', '70%', '85%'],
      correct: '70%',
    },
    {
      question: 'Which planet is famous as the Red Planet?',
      answers: ['Earth', 'Mars', 'Venus', 'Saturn'],
      correct: 'Mars',
    },
    {
      question: 'What primary currency is used for creator earnings and Kenyan payouts on Vybe Connect?',
      answers: ['KES', 'EUR', 'GBP', 'JPY'],
      correct: 'KES',
    },
  ];

  const WHEEL_CHALLENGES = [
    { label: '+25 Instant Bonus Points!', bonusPoints: 25 },
    { label: 'Drop 3 🔥 in Live Chat!', bonusPoints: 15 },
    { label: 'Creator Shoutout Ticket', bonusPoints: 20 },
    { label: '2x Energy Tap Burst', bonusPoints: 30 },
    { label: 'Sing /Hum Your Favorite Hook', bonusPoints: 15 },
    { label: 'Grand Jackpot +50 Points!', bonusPoints: 50 },
  ];

  interface InternalGameRoom {
    roomId: string;
    roundId: string;
    active: boolean;
    gameType: GameType;
    gameTitle: string;
    hostHandle: string;
    startedAt: number;
    endsAt: number;
    durationSec: number;
    scores: Map<string, { handle: string; score: number; team?: 'A' | 'B' }>;
    tapTimestamps: Map<string, number[]>;
    secretNumber: number;
    triviaIdx: number;
    triviaAnsweredHandles: Set<string>;
    pkTeams: {
      teamAName: string;
      teamBName: string;
      teamAScore: number;
      teamBScore: number;
    };
    wheelChallenge: {
      spunBy: string;
      label: string;
      bonusPoints: number;
      spinSeq: number;
    } | null;
    giftBoostsCount: number;
    endTimer?: ReturnType<typeof setTimeout>;
  }

  const gameRooms = new Map<string, InternalGameRoom>();

  function serializeGameRoom(room: InternalGameRoom) {
    const leaderboard = Array.from(room.scores.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 15);
    const totalPoints = Array.from(room.scores.values()).reduce(
      (sum, p) => sum + p.score,
      0
    );
    const q =
      room.gameType === 'trivia' && room.triviaIdx < TRIVIA_BANK.length
        ? {
            index: room.triviaIdx,
            total: TRIVIA_BANK.length,
            question: TRIVIA_BANK[room.triviaIdx].question,
            answers: TRIVIA_BANK[room.triviaIdx].answers,
          }
        : null;

    return {
      roomId: room.roomId,
      roundId: room.roundId,
      active: room.active,
      gameType: room.gameType,
      gameTitle: room.gameTitle,
      hostHandle: room.hostHandle,
      startedAt: room.startedAt,
      endsAt: room.endsAt,
      durationSec: room.durationSec,
      triviaQuestion: q,
      pkTeams: room.gameType === 'pk' ? room.pkTeams : undefined,
      wheelChallenge: room.gameType === 'wheel' ? room.wheelChallenge : undefined,
      leaderboard,
      playersCount: room.scores.size,
      totalPoints,
      giftBoostsCount: room.giftBoostsCount,
    };
  }

  app.get('/api/live-games/history', (req, res) => {
    const roomId = typeof req.query.roomId === 'string' ? req.query.roomId : undefined;
    res.json({ history: listLiveGameHistory(roomId) });
  });

  app.get('/api/live-games/state', (req, res) => {
    const roomId = typeof req.query.roomId === 'string' ? req.query.roomId : 'global-live';
    const room = gameRooms.get(roomId);
    res.json({ state: room ? serializeGameRoom(room) : null });
  });

  // Live Polls Authoritative Room State
  interface InternalPollRoom {
    id: string;
    roomId: string;
    question: string;
    hostHandle: string;
    active: boolean;
    options: { id: string; text: string; votes: number }[];
    votedHandles: Set<string>;
    createdAt: number;
  }

  const pollRooms = new Map<string, InternalPollRoom>();

  function serializePollRoom(poll: InternalPollRoom) {
    const totalVotes = poll.options.reduce((sum, o) => sum + o.votes, 0);
    return {
      id: poll.id,
      roomId: poll.roomId,
      question: poll.question,
      hostHandle: poll.hostHandle,
      active: poll.active,
      options: poll.options,
      totalVotes,
      createdAt: poll.createdAt,
    };
  }

  app.get('/api/live-polls/state', (req, res) => {
    const roomId = typeof req.query.roomId === 'string' ? req.query.roomId : 'global-live';
    const poll = pollRooms.get(roomId);
    res.json({ poll: poll ? serializePollRoom(poll) : null });
  });

  // WebSocket Server for Real-Time Live Streams, WebRTC Signaling, Games & Moderation
  const MAX_WS_CONNECTIONS_PER_IP = Math.max(
    1,
    Number(process.env.WS_MAX_CONNECTIONS_PER_IP || 25) || 25
  );
  const wsConnectionsByIp = new Map<string, number>();
  const wsClientIps = new WeakMap<WebSocket, { ip: string; released: boolean }>();

  function getWsClientIp(request: http.IncomingMessage): string {
    const xff = request.headers['x-forwarded-for'];
    const raw = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : '';
    const candidate = (raw || request.socket?.remoteAddress || 'unknown').trim();
    return candidate || 'unknown';
  }

  function releaseWsIpSlot(ws: WebSocket) {
    const entry = wsClientIps.get(ws);
    if (!entry || entry.released) return;
    entry.released = true;
    const next = (wsConnectionsByIp.get(entry.ip) ?? 1) - 1;
    if (next <= 0) {
      wsConnectionsByIp.delete(entry.ip);
    } else {
      wsConnectionsByIp.set(entry.ip, next);
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(
        request.url || '/',
        `http://${request.headers.host || 'localhost'}`
      );
      if (reqUrl.pathname === '/ws') {
        const clientIp = getWsClientIp(request);
        const currentCount = wsConnectionsByIp.get(clientIp) ?? 0;
        if (currentCount >= MAX_WS_CONNECTIONS_PER_IP) {
          socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        wsConnectionsByIp.set(clientIp, currentCount + 1);
        let handedOff = false;
        const releaseReserved = () => {
          if (handedOff) return;
          handedOff = true;
          const next = (wsConnectionsByIp.get(clientIp) ?? 1) - 1;
          if (next <= 0) wsConnectionsByIp.delete(clientIp);
          else wsConnectionsByIp.set(clientIp, next);
        };
        socket.once('close', releaseReserved);
        socket.once('error', releaseReserved);
        wss.handleUpgrade(request, socket, head, (ws) => {
          handedOff = true;
          wsClientIps.set(ws, { ip: clientIp, released: false });
          wss.emit('connection', ws, request);
        });
      } else if (process.env.NODE_ENV === 'production') {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });
  const liveRooms = new Map<string, Set<WebSocket>>();
  const peerSockets = new Map<string, WebSocket>();
  const roomHostPeer = new Map<string, string>();
  const roomMutedHandles = new Map<string, Set<string>>();
  const roomKickedHandles = new Map<string, Set<string>>();
  const wsMessageRate = new Map<WebSocket, number[]>();
  const wsCallSignalRate = new Map<WebSocket, number[]>();
  const wsChatMeta = new Map<
    WebSocket,
    { uid?: string; handle?: string; isAdmin?: boolean; sessionId?: string; threads: Set<string> }
  >();
  // Active authenticated Discover random-matchmaking queue (uid -> queued socket & prefs)
  const discoverMatchQueue = new Map<
    string,
    {
      uid: string;
      handle: string;
      name: string;
      avatarUrl: string;
      ws: WebSocket;
      gender: string;
      country: string;
      language: string;
      vibe: string;
      joinedAt: number;
    }
  >();
  // Active 1-to-1 call participation index (callId -> { callerUid, recipientUid })
  const activeCallWatchers = new Map<string, { callerUid: string; recipientUid: string }>();

  // Multi-session authoritative online presence tracker
  const PRESENCE_TTL_MS = Math.max(100, options?.presenceTtlMs ?? 35_000);
  const PRESENCE_REAP_INTERVAL_MS = Math.max(50, options?.presenceReapIntervalMs ?? 10_000);
  const activePresenceSessions = new Map<
    string,
    Map<string, { ws?: WebSocket; lastHeartbeatMs: number }>
  >();

  function broadcastPresenceUpdate(uid: string, record?: ReturnType<typeof upsertUserPresenceState>) {
    const state = record ?? getUserPresenceRecord(uid);
    const payload = {
      uid,
      online: Boolean(state?.online),
      lastSeenAt: state?.lastSeenAt || new Date().toISOString(),
      activeSessions: state?.activeSessions ?? 0,
    };
    const eventRaw = JSON.stringify({
      type: 'presence:update',
      payload,
    });
    for (const [client, meta] of wsChatMeta.entries()) {
      if (client.readyState !== WebSocket.OPEN || !meta.uid) continue;
      client.send(eventRaw);
    }
  }

  touchPresenceHeartbeat = (
    uid: string,
    sessionId: string,
    ws?: WebSocket,
    invisibleOverride?: boolean
  ) => {
    let sessions = activePresenceSessions.get(uid);
    if (!sessions) {
      sessions = new Map();
      activePresenceSessions.set(uid, sessions);
    }
    const prevRecord = getUserPresenceRecord(uid);
    const wasOnline = Boolean(prevRecord?.online);
    const wasInvisible = Boolean(prevRecord?.invisible);
    sessions.set(sessionId, { ws, lastHeartbeatMs: Date.now() });

    const nextRecord = upsertUserPresenceState({
      uid,
      online: true,
      invisible: invisibleOverride,
      activeSessions: sessions.size,
      lastSeenAt: new Date().toISOString(),
    });
    if (
      wasOnline !== nextRecord.online ||
      wasInvisible !== nextRecord.invisible ||
      !prevRecord
    ) {
      broadcastPresenceUpdate(uid, nextRecord);
    }
    return nextRecord;
  };

  dropPresenceSession = (uid: string, sessionId?: string) => {
    const sessions = activePresenceSessions.get(uid);
    const prevRecord = getUserPresenceRecord(uid);
    const wasOnline = Boolean(prevRecord?.online);
    if (sessions) {
      if (sessionId) {
        sessions.delete(sessionId);
      } else {
        sessions.clear();
      }
      if (sessions.size === 0) {
        activePresenceSessions.delete(uid);
      }
    }
    const remaining = activePresenceSessions.get(uid)?.size ?? 0;
    const nextRecord = upsertUserPresenceState({
      uid,
      online: remaining > 0,
      activeSessions: remaining,
      lastSeenAt: new Date().toISOString(),
    });
    if (wasOnline !== nextRecord.online) {
      broadcastPresenceUpdate(uid, nextRecord);
    }
    return nextRecord;
  };

  const presenceReaperTimer = setInterval(() => {
    const now = Date.now();
    for (const [uid, sessions] of activePresenceSessions.entries()) {
      let removedAny = false;
      for (const [sid, entry] of sessions.entries()) {
        const wsDead = Boolean(entry.ws && entry.ws.readyState !== WebSocket.OPEN);
        const expired = now - entry.lastHeartbeatMs > PRESENCE_TTL_MS;
        if (wsDead || expired) {
          sessions.delete(sid);
          removedAny = true;
        }
      }
      if (removedAny) {
        if (sessions.size === 0) {
          activePresenceSessions.delete(uid);
        }
        const prev = getUserPresenceRecord(uid);
        const nextRecord = upsertUserPresenceState({
          uid,
          online: sessions.size > 0,
          activeSessions: sessions.size,
          lastSeenAt: new Date().toISOString(),
        });
        if (Boolean(prev?.online) !== nextRecord.online) {
          broadcastPresenceUpdate(uid, nextRecord);
        }
      }
    }
  }, PRESENCE_REAP_INTERVAL_MS);
  presenceReaperTimer.unref?.();

  // Automated 5th-of-month creator payout scheduler (checked hourly; idempotent per YYYY-MM cycle)
  const PAYOUT_SCHEDULER_INTERVAL_MS = 60 * 60 * 1000;
  const payoutSchedulerTimer = setInterval(() => {
    if (process.env.PAYOUT_SCHEDULER_ENABLED === 'false') return;
    if (process.env.VYBE_NO_AUTO_START === '1') return;
    const bounds = getWithdrawalPolicyBounds();
    if (!isMonthlyPayoutDueWindow(new Date(), bounds.monthlyAutoPayoutDay)) return;
    void runMonthlyAutomatedPayoutCycle({
      deps: buildMonthlySchedulerDeps(),
      triggerSource: 'scheduler',
    }).catch((err) => {
      console.error('[payoutScheduler] Monthly payout cycle error:', err);
    });
  }, PAYOUT_SCHEDULER_INTERVAL_MS);
  payoutSchedulerTimer.unref?.();

  server.on('close', () => {
    clearInterval(presenceReaperTimer);
    clearInterval(payoutSchedulerTimer);
  });

  function isAuthorizedRoomHost(ws: WebSocket, peerId: string, roomId: string): boolean {
    const callerMeta = wsChatMeta.get(ws);
    if (!callerMeta?.uid) return false;
    if (callerMeta.isAdmin) return true;
    const hostPeerId = roomHostPeer.get(roomId);
    const hostUid = roomHostUid.get(roomId);
    if (hostPeerId && hostPeerId === peerId) return true;
    if (hostUid && hostUid === callerMeta.uid) return true;
    return false;
  }

  dispatchDirectMessageWs = (record: ServerDirectMessageRecord) => {
    const senderNorm = record.senderHandle.trim().toLowerCase();
    const recipientNorm = record.recipientHandle.trim().toLowerCase();
    const isGroupThread = record.threadId.startsWith('grp-');
    const eventRaw = JSON.stringify({
      type: 'chat:message',
      roomId: record.threadId,
      payload: record,
      serverTime: record.createdAt,
    });
    for (const [client, meta] of wsChatMeta.entries()) {
      if (client.readyState !== WebSocket.OPEN || !meta.uid) continue;
      const authorizedForThread = isGroupThread
        ? meta.threads.has(record.threadId)
        : Boolean(
            meta.uid === record.senderUid ||
              (record.recipientUid && meta.uid === record.recipientUid) ||
              (!record.recipientUid &&
                meta.handle &&
                (meta.handle === senderNorm || meta.handle === recipientNorm))
          );
      if (authorizedForThread) {
        client.send(eventRaw);
      }
    }
  };

  dispatchMessageStatusWs = (updates: DirectMessageStatusUpdate[]) => {
    if (!updates || updates.length === 0) return;
    for (const [client, meta] of wsChatMeta.entries()) {
      if (client.readyState !== WebSocket.OPEN || !meta.uid) continue;
      const relevant = updates.filter(
        (u) => meta.uid === u.senderUid || (u.recipientUid && meta.uid === u.recipientUid)
      );
      if (relevant.length === 0) continue;
      client.send(
        JSON.stringify({
          type: 'chat:status',
          payload: { updates: relevant },
        })
      );
    }
  };

  dispatchUserNotificationWs = (
    uid: string,
    notification: ServerUserNotificationRecord,
    unreadTotal: number
  ) => {
    const eventRaw = JSON.stringify({
      type: 'notification:new',
      payload: { notification, unreadTotal },
    });
    for (const [client, meta] of wsChatMeta.entries()) {
      if (client.readyState !== WebSocket.OPEN || meta.uid !== uid) continue;
      client.send(eventRaw);
    }
  };

  dispatchNotificationsReadWs = (
    uid: string,
    payload: { threadId?: string; updatedIds: string[]; unreadTotal: number; all?: boolean }
  ) => {
    const eventRaw = JSON.stringify({
      type: 'notification:read',
      payload,
    });
    for (const [client, meta] of wsChatMeta.entries()) {
      if (client.readyState !== WebSocket.OPEN || meta.uid !== uid) continue;
      client.send(eventRaw);
    }
  };

  dispatchCallEventWs = (
    targetUid: string,
    event: { type: string; callId?: string; payload?: Record<string, unknown> }
  ): number => {
    if (!targetUid) return 0;
    const raw = JSON.stringify({
      type: event.type,
      callId: event.callId,
      payload: event.payload ?? {},
      serverTime: new Date().toISOString(),
    });
    let delivered = 0;
    for (const [client, meta] of wsChatMeta.entries()) {
      if (client.readyState !== WebSocket.OPEN || meta.uid !== targetUid) continue;
      client.send(raw);
      delivered += 1;
    }
    if (event.callId && event.payload?.session) {
      const s = event.payload.session as { callerUid?: string; recipientUid?: string; status?: string };
      if (s.callerUid && s.recipientUid) {
        if (s.status === 'ringing' || s.status === 'active') {
          activeCallWatchers.set(event.callId, {
            callerUid: s.callerUid,
            recipientUid: s.recipientUid,
          });
        } else {
          activeCallWatchers.delete(event.callId);
        }
      }
    }
    return delivered;
  };

  function checkWsCallSignalRateLimit(ws: WebSocket): boolean {
    const now = Date.now();
    const recent = (wsCallSignalRate.get(ws) ?? []).filter((t) => now - t < 10_000);
    if (recent.length >= 160) return false;
    recent.push(now);
    wsCallSignalRate.set(ws, recent);
    return true;
  }

  function hasOpenSocketForUid(uid: string, excludeWs?: WebSocket): boolean {
    for (const [client, meta] of wsChatMeta.entries()) {
      if (client === excludeWs) continue;
      if (client.readyState === WebSocket.OPEN && meta.uid === uid) return true;
    }
    return false;
  }

  function broadcastToRoom(roomId: string, event: unknown) {
    const clients = liveRooms.get(roomId);
    if (!clients) return;
    const raw = JSON.stringify(event);
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  }

  function sendToPeer(peerId: string, event: unknown) {
    const target = peerSockets.get(peerId);
    if (target && target.readyState === WebSocket.OPEN) {
      target.send(JSON.stringify(event));
    }
  }

  function checkWsRateLimit(ws: WebSocket): boolean {
    const now = Date.now();
    const recent = (wsMessageRate.get(ws) ?? []).filter((t) => now - t < 10_000);
    if (recent.length >= 16) return false;
    recent.push(now);
    wsMessageRate.set(ws, recent);
    return true;
  }

  wss.on('connection', (ws) => {
    const peerId = `peer_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 7)}`;
    peerSockets.set(peerId, ws);
    wsChatMeta.set(ws, { threads: new Set() });

    let joinedRoom = 'global-live';
    if (!liveRooms.has(joinedRoom)) liveRooms.set(joinedRoom, new Set());
    liveRooms.get(joinedRoom)!.add(ws);

    ws.send(
      JSON.stringify({
        type: 'rtc:welcome',
        peerId,
        hostPeerId: roomHostPeer.get(joinedRoom) ?? null,
      })
    );

    broadcastToRoom(joinedRoom, {
      type: 'live:presence',
      roomId: joinedRoom,
      viewerCount: liveRooms.get(joinedRoom)!.size,
    });

    ws.on('message', (rawMsg) => {
      try {
        const msg = JSON.parse(rawMsg.toString()) as {
          type?: string;
          roomId?: string;
          toPeerId?: string;
          payload?: Record<string, unknown>;
        };

        const targetRoom = typeof msg.roomId === 'string' && msg.roomId ? msg.roomId : joinedRoom;

        if (msg.type === 'chat:register' && msg.payload) {
          const meta = wsChatMeta.get(ws) ?? { threads: new Set<string>() };
          // Never trust client-supplied thread IDs before verifying Firebase identity & membership.
          meta.threads.clear();
          const requestedGroupThreads: string[] = [];
          if (Array.isArray(msg.payload.threadIds)) {
            const seen = new Set<string>();
            for (const tid of msg.payload.threadIds.slice(0, 100)) {
              const cleanTid = typeof tid === 'string' ? tid.trim().slice(0, 80) : '';
              if (cleanTid.startsWith('grp-') && !seen.has(cleanTid)) {
                seen.add(cleanTid);
                requestedGroupThreads.push(cleanTid);
              }
            }
          }
          const requestedSessionId =
            typeof msg.payload.sessionId === 'string' && msg.payload.sessionId.trim()
              ? msg.payload.sessionId.trim().slice(0, 80)
              : peerId;
          const watchUids = Array.isArray(msg.payload.watchUids)
            ? msg.payload.watchUids.map((u) => String(u || '').trim()).filter(Boolean).slice(0, 120)
            : [];
          const invisibleOverride =
            typeof msg.payload.invisible === 'boolean' ? msg.payload.invisible : undefined;
          const rawToken = typeof msg.payload.token === 'string' ? msg.payload.token.trim() : '';
          wsChatMeta.set(ws, meta);
          if (!rawToken) {
            meta.uid = undefined;
            meta.handle = undefined;
            meta.isAdmin = false;
            meta.threads.clear();
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'chat:registered', ok: false, error: 'Authentication required.' }));
            }
            return;
          }
          void verifyFirebaseIdToken(rawToken)
            .then((decoded) => {
              const cur = wsChatMeta.get(ws);
              if (cur) {
                cur.uid = decoded.uid;
                cur.isAdmin = isVerifiedAdmin(decoded);
                cur.sessionId = requestedSessionId;
                const acct = getUserAccountByUid(decoded.uid);
                const authHandle = acct?.handle?.trim().toLowerCase()
                  || (decoded.email ? `@${decoded.email.split('@')[0].toLowerCase()}` : undefined);
                if (authHandle) cur.handle = authHandle;
                cur.threads.clear();
                for (const cleanTid of requestedGroupThreads) {
                  if (cur.isAdmin || isUserParticipantInThread(cleanTid, decoded.uid, authHandle)) {
                    cur.threads.add(cleanTid);
                  }
                }
                const presence = touchPresenceHeartbeat?.(
                  decoded.uid,
                  requestedSessionId,
                  ws,
                  invisibleOverride
                );
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: 'chat:registered',
                      ok: true,
                      uid: decoded.uid,
                      handle: authHandle,
                      sessionId: requestedSessionId,
                      authorizedThreads: Array.from(cur.threads),
                      presence,
                    })
                  );
                  if (watchUids.length > 0) {
                    ws.send(
                      JSON.stringify({
                        type: 'presence:state',
                        payload: { presence: getUsersPresenceMap(watchUids) },
                      })
                    );
                  }
                }
              }
            })
            .catch(() => {
              // Reject spoofed handles & group subscriptions when Firebase token verification fails
              const cur = wsChatMeta.get(ws);
              if (cur) {
                cur.uid = undefined;
                cur.handle = undefined;
                cur.isAdmin = false;
                cur.threads.clear();
              }
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'chat:registered', ok: false, error: 'Invalid authentication token.' }));
              }
            });
          return;
        }

        if (msg.type === 'presence:heartbeat') {
          const cur = wsChatMeta.get(ws);
          if (!cur?.uid) return;
          const sid = cur.sessionId || peerId;
          const invisibleOverride =
            typeof msg.payload?.invisible === 'boolean' ? msg.payload.invisible : undefined;
          const presence = touchPresenceHeartbeat?.(cur.uid, sid, ws, invisibleOverride);
          if (ws.readyState === WebSocket.OPEN) {
            const watchUids = Array.isArray(msg.payload?.watchUids)
              ? msg.payload.watchUids.map((u) => String(u || '').trim()).filter(Boolean).slice(0, 120)
              : [];
            ws.send(
              JSON.stringify({
                type: 'presence:ack',
                payload: {
                  presence,
                  ...(watchUids.length > 0 ? { watched: getUsersPresenceMap(watchUids) } : {}),
                },
              })
            );
          }
          return;
        }

        if (msg.type === 'presence:subscribe' && msg.payload) {
          const cur = wsChatMeta.get(ws);
          if (!cur?.uid) return;
          const watchUids = Array.isArray(msg.payload.uids)
            ? msg.payload.uids.map((u) => String(u || '').trim()).filter(Boolean).slice(0, 120)
            : [];
          if (watchUids.length > 0 && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'presence:state',
                payload: { presence: getUsersPresenceMap(watchUids) },
              })
            );
          }
          return;
        }

        if (msg.type === 'presence:set' && msg.payload) {
          const cur = wsChatMeta.get(ws);
          if (!cur?.uid) return;
          const sid = cur.sessionId || peerId;
          const invisible = Boolean(msg.payload.invisible);
          touchPresenceHeartbeat?.(cur.uid, sid, ws, invisible);
          return;
        }

        if (msg.type === 'room:join' && typeof msg.roomId === 'string') {
          const requestedRoom = msg.roomId.trim().slice(0, 120);
          if (!requestedRoom) return;
          if (requestedRoom.startsWith('grp-') || requestedRoom.startsWith('dm_')) {
            const cur = wsChatMeta.get(ws);
            if (!cur?.uid || (!cur.isAdmin && !isUserParticipantInThread(requestedRoom, cur.uid, cur.handle))) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'call:error', code: 'FORBIDDEN', error: 'Not authorized to join this private room.' }));
              }
              return;
            }
          }
          liveRooms.get(joinedRoom)?.delete(ws);
          joinedRoom = requestedRoom;
          if (!liveRooms.has(joinedRoom)) liveRooms.set(joinedRoom, new Set());
          liveRooms.get(joinedRoom)!.add(ws);

          ws.send(
            JSON.stringify({
              type: 'rtc:welcome',
              peerId,
              hostPeerId: roomHostPeer.get(joinedRoom) ?? null,
            })
          );

          const activeGame = gameRooms.get(joinedRoom);
          if (activeGame) {
            ws.send(
              JSON.stringify({
                type: 'game:state',
                roomId: joinedRoom,
                payload: serializeGameRoom(activeGame),
              })
            );
          }

          const activePoll = pollRooms.get(joinedRoom);
          if (activePoll) {
            ws.send(
              JSON.stringify({
                type: 'poll:state',
                roomId: joinedRoom,
                payload: serializePollRoom(activePoll),
              })
            );
          }

          broadcastToRoom(joinedRoom, {
            type: 'live:presence',
            roomId: joinedRoom,
            viewerCount: liveRooms.get(joinedRoom)!.size,
          });
          return;
        }

        const finalizeGameRoom = (room: InternalGameRoom) => {
          if (!room.active) return;
          room.active = false;
          if (room.endTimer) {
            clearTimeout(room.endTimer);
            room.endTimer = undefined;
          }
          const snapshot = serializeGameRoom(room);
          const top = snapshot.leaderboard[0];
          const historyEntry = addLiveGameHistory({
            id: `gh_${Date.now()}`,
            roomId: room.roomId,
            gameType: room.gameType,
            gameTitle: room.gameTitle,
            hostHandle: room.hostHandle,
            winnerHandle: top?.handle || room.hostHandle,
            winnerScore: top?.score || 0,
            playersCount: snapshot.playersCount,
            totalPoints: snapshot.totalPoints,
            endedAt: new Date().toISOString(),
          });
          broadcastToRoom(room.roomId, {
            type: 'game:end',
            roomId: room.roomId,
            payload: { state: snapshot, historyEntry },
          });
        };

        // Start a synchronized Live Game round (Host / Admin only)
        if (msg.type === 'game:start' && msg.payload) {
          if (!isAuthorizedRoomHost(ws, peerId, targetRoom)) {
            return;
          }
          const requestedType = String(msg.payload.gameType || 'tap') as GameType;
          const meta = GAME_META[requestedType] ?? GAME_META.tap;
          const prev = gameRooms.get(targetRoom);
          if (prev?.endTimer) clearTimeout(prev.endTimer);

          const now = Date.now();
          const hostHandle = String(msg.payload.hostHandle || 'Host').slice(0, 40);
          const opponentHandle = String(msg.payload.opponentHandle || 'Challenger').slice(0, 40);
          const newRoom: InternalGameRoom = {
            roomId: targetRoom,
            roundId: `rnd_${now}`,
            active: true,
            gameType: requestedType in GAME_META ? requestedType : 'tap',
            gameTitle: meta.title,
            hostHandle,
            startedAt: now,
            endsAt: now + meta.durationSec * 1000,
            durationSec: meta.durationSec,
            scores: new Map(),
            tapTimestamps: new Map(),
            secretNumber: Math.floor(Math.random() * 20) + 1,
            triviaIdx: 0,
            triviaAnsweredHandles: new Set(),
            pkTeams: {
              teamAName: hostHandle,
              teamBName: opponentHandle,
              teamAScore: 0,
              teamBScore: 0,
            },
            wheelChallenge: null,
            giftBoostsCount: 0,
          };
          newRoom.endTimer = setTimeout(() => {
            finalizeGameRoom(newRoom);
          }, meta.durationSec * 1000);
          gameRooms.set(targetRoom, newRoom);

          broadcastToRoom(targetRoom, {
            type: 'game:state',
            roomId: targetRoom,
            payload: serializeGameRoom(newRoom),
          });
          return;
        }

        if (msg.type === 'game:end') {
          if (!isAuthorizedRoomHost(ws, peerId, targetRoom)) {
            return;
          }
          const room = gameRooms.get(targetRoom);
          if (room) finalizeGameRoom(room);
          return;
        }

        // Player Game Actions with Server Anti-Cheat Validation
        if (msg.type === 'game:action' && msg.payload) {
          const room = gameRooms.get(targetRoom);
          if (!room || !room.active) return;

          const rawHandle = String(msg.payload.handle || '@viewer').trim().slice(0, 40);
          const normHandle = rawHandle.toLowerCase();
          if (
            roomKickedHandles.get(targetRoom)?.has(normHandle) ||
            roomMutedHandles.get(targetRoom)?.has(normHandle)
          ) {
            ws.send(
              JSON.stringify({
                type: 'live:system',
                roomId: targetRoom,
                payload: { message: 'Removed or muted viewers cannot participate in Live Games.' },
              })
            );
            return;
          }

          const ensurePlayer = (team?: 'A' | 'B') => {
            let p = room.scores.get(normHandle);
            if (!p) {
              p = { handle: rawHandle, score: 0, team };
              room.scores.set(normHandle, p);
            } else if (team && !p.team) {
              p.team = team;
            }
            return p;
          };

          const action = String(msg.payload.action || '');

          if (room.gameType === 'tap' && action === 'tap') {
            const now = Date.now();
            const stamps = (room.tapTimestamps.get(normHandle) ?? []).filter(
              (t) => now - t < 1000
            );
            // Server anti-cheat: cap max 20 taps per second
            if (stamps.length >= 20) return;
            stamps.push(now);
            room.tapTimestamps.set(normHandle, stamps);
            const player = ensurePlayer();
            player.score += 1;
            broadcastToRoom(targetRoom, {
              type: 'game:state',
              roomId: targetRoom,
              payload: serializeGameRoom(room),
            });
            return;
          }

          if (room.gameType === 'pk' && action === 'pk_tap') {
            const now = Date.now();
            const stamps = (room.tapTimestamps.get(normHandle) ?? []).filter(
              (t) => now - t < 1000
            );
            if (stamps.length >= 20) return;
            stamps.push(now);
            room.tapTimestamps.set(normHandle, stamps);
            const team: 'A' | 'B' = msg.payload.team === 'B' ? 'B' : 'A';
            const player = ensurePlayer(team);
            player.team = team;
            player.score += 2;
            if (team === 'A') room.pkTeams.teamAScore += 2;
            else room.pkTeams.teamBScore += 2;
            broadcastToRoom(targetRoom, {
              type: 'game:state',
              roomId: targetRoom,
              payload: serializeGameRoom(room),
            });
            return;
          }

          if (room.gameType === 'trivia' && action === 'answer') {
            const q = TRIVIA_BANK[room.triviaIdx];
            if (!q || room.triviaAnsweredHandles.has(normHandle)) return;
            const choice = String(msg.payload.answer || '');
            room.triviaAnsweredHandles.add(normHandle);
            const player = ensurePlayer();
            const correct = choice === q.correct;
            if (correct) {
              player.score += 15;
            }
            ws.send(
              JSON.stringify({
                type: 'game:feedback',
                roomId: targetRoom,
                payload: {
                  gameType: 'trivia',
                  correct,
                  message: correct
                    ? `Correct! "${q.correct}" (+15 pts)`
                    : `Answer was "${q.correct}". Next question coming up!`,
                },
              })
            );
            if (action === 'answer' && room.triviaAnsweredHandles.size >= 1) {
              // Advance question smoothly if host triggers or after first wave
              if (msg.payload.advance !== false && room.triviaIdx < TRIVIA_BANK.length - 1) {
                room.triviaIdx += 1;
                room.triviaAnsweredHandles.clear();
              } else if (room.triviaIdx >= TRIVIA_BANK.length - 1) {
                finalizeGameRoom(room);
                return;
              }
            }
            broadcastToRoom(targetRoom, {
              type: 'game:state',
              roomId: targetRoom,
              payload: serializeGameRoom(room),
            });
            return;
          }

          if (room.gameType === 'guess' && action === 'guess') {
            const val = Number(msg.payload.value);
            if (!Number.isInteger(val) || val < 1 || val > 20) return;
            const player = ensurePlayer();
            if (val === room.secretNumber) {
              player.score += 25;
              const prevSecret = room.secretNumber;
              room.secretNumber = Math.floor(Math.random() * 20) + 1;
              ws.send(
                JSON.stringify({
                  type: 'game:feedback',
                  roomId: targetRoom,
                  payload: {
                    gameType: 'guess',
                    correct: true,
                    message: `Bullseye ${prevSecret}! +25 pts! New secret number generated.`,
                  },
                })
              );
            } else {
              ws.send(
                JSON.stringify({
                  type: 'game:feedback',
                  roomId: targetRoom,
                  payload: {
                    gameType: 'guess',
                    correct: false,
                    message:
                      val < room.secretNumber
                        ? `${val} is too low — try higher!`
                        : `${val} is too high — try lower!`,
                  },
                })
              );
            }
            broadcastToRoom(targetRoom, {
              type: 'game:state',
              roomId: targetRoom,
              payload: serializeGameRoom(room),
            });
            return;
          }

          if (room.gameType === 'rps' && action === 'rps') {
            const move = String(msg.payload.move || '');
            if (move !== 'rock' && move !== 'paper' && move !== 'scissors') return;
            const moves = ['rock', 'paper', 'scissors'] as const;
            const oppMove = moves[Math.floor(Math.random() * 3)];
            const player = ensurePlayer();
            let outcome: 'win' | 'draw' | 'lose' = 'lose';
            if (move === oppMove) {
              outcome = 'draw';
              player.score += 5;
            } else if (
              (move === 'rock' && oppMove === 'scissors') ||
              (move === 'paper' && oppMove === 'rock') ||
              (move === 'scissors' && oppMove === 'paper')
            ) {
              outcome = 'win';
              player.score += 15;
            } else {
              player.score += 2;
            }
            ws.send(
              JSON.stringify({
                type: 'game:feedback',
                roomId: targetRoom,
                payload: {
                  gameType: 'rps',
                  correct: outcome === 'win',
                  playerMove: move,
                  opponentMove: oppMove,
                  outcome,
                  message:
                    outcome === 'win'
                      ? `You played ${move} vs ${oppMove} — WIN! +15 pts`
                      : outcome === 'draw'
                      ? `Both chose ${move} — Draw! +5 pts`
                      : `Opponent played ${oppMove} — +2 participation pts`,
                },
              })
            );
            broadcastToRoom(targetRoom, {
              type: 'game:state',
              roomId: targetRoom,
              payload: serializeGameRoom(room),
            });
            return;
          }

          if (room.gameType === 'wheel' && action === 'spin') {
            const challenge =
              WHEEL_CHALLENGES[Math.floor(Math.random() * WHEEL_CHALLENGES.length)];
            const player = ensurePlayer();
            player.score += challenge.bonusPoints;
            room.wheelChallenge = {
              spunBy: rawHandle,
              label: challenge.label,
              bonusPoints: challenge.bonusPoints,
              spinSeq: (room.wheelChallenge?.spinSeq ?? 0) + 1,
            };
            broadcastToRoom(targetRoom, {
              type: 'game:state',
              roomId: targetRoom,
              payload: serializeGameRoom(room),
            });
            return;
          }
        }

        // Creator Live Polls (Host / Admin start & end, Viewer vote)
        if (msg.type === 'poll:start' && msg.payload) {
          if (!isAuthorizedRoomHost(ws, peerId, targetRoom)) {
            return;
          }
          const question = String(msg.payload.question || '').trim().slice(0, 120);
          const rawOptions = Array.isArray(msg.payload.options)
            ? msg.payload.options.map((o) => String(o).trim().slice(0, 60)).filter(Boolean)
            : [];
          if (!question || rawOptions.length < 2) return;
          const poll: InternalPollRoom = {
            id: `poll_${Date.now()}`,
            roomId: targetRoom,
            question,
            hostHandle: String(msg.payload.hostHandle || '@creator').slice(0, 40),
            active: true,
            options: rawOptions.slice(0, 4).map((text, idx) => ({
              id: `opt_${idx}`,
              text,
              votes: 0,
            })),
            votedHandles: new Set(),
            createdAt: Date.now(),
          };
          pollRooms.set(targetRoom, poll);
          broadcastToRoom(targetRoom, {
            type: 'poll:state',
            roomId: targetRoom,
            payload: serializePollRoom(poll),
          });
          return;
        }

        if (msg.type === 'poll:vote' && msg.payload) {
          const poll = pollRooms.get(targetRoom);
          if (!poll || !poll.active) return;
          const voterHandle = String(msg.payload.handle || peerId).trim().toLowerCase();
          if (poll.votedHandles.has(voterHandle)) return;
          const opt = poll.options.find((o) => o.id === String(msg.payload?.optionId || ''));
          if (!opt) return;
          poll.votedHandles.add(voterHandle);
          opt.votes += 1;
          broadcastToRoom(targetRoom, {
            type: 'poll:state',
            roomId: targetRoom,
            payload: serializePollRoom(poll),
          });
          return;
        }

        if (msg.type === 'poll:end') {
          if (!isAuthorizedRoomHost(ws, peerId, targetRoom)) {
            return;
          }
          const poll = pollRooms.get(targetRoom);
          if (!poll) return;
          poll.active = false;
          broadcastToRoom(targetRoom, {
            type: 'poll:state',
            roomId: targetRoom,
            payload: serializePollRoom(poll),
          });
          return;
        }

        // WebRTC Live Video/Audio Signaling Events
        if (msg.type === 'rtc:host-ready') {
          const callerMeta = wsChatMeta.get(ws);
          if (!callerMeta?.uid) {
            return;
          }
          const existingHostPeer = roomHostPeer.get(targetRoom);
          const existingHostUid = roomHostUid.get(targetRoom);
          if (
            existingHostPeer &&
            existingHostPeer !== peerId &&
            peerSockets.get(existingHostPeer)?.readyState === WebSocket.OPEN &&
            existingHostUid &&
            existingHostUid !== callerMeta.uid &&
            !callerMeta.isAdmin
          ) {
            return;
          }
          roomHostPeer.set(targetRoom, peerId);
          roomHostUid.set(targetRoom, callerMeta.uid);
          broadcastToRoom(targetRoom, {
            type: 'rtc:host-ready',
            roomId: targetRoom,
            hostPeerId: peerId,
          });
          return;
        }

        if (msg.type === 'rtc:viewer-join') {
          const hostId = roomHostPeer.get(targetRoom);
          if (hostId && hostId !== peerId) {
            sendToPeer(hostId, {
              type: 'rtc:viewer-join',
              roomId: targetRoom,
              fromPeerId: peerId,
            });
          }
          return;
        }

        if (
          (msg.type === 'rtc:offer' ||
            msg.type === 'rtc:answer' ||
            msg.type === 'rtc:ice-candidate') &&
          typeof msg.toPeerId === 'string'
        ) {
          // Enforce room isolation and host-peer pairing for livestream RTC relay
          const targetSocket = peerSockets.get(msg.toPeerId);
          const roomClients = liveRooms.get(targetRoom);
          const hostId = roomHostPeer.get(targetRoom);
          if (
            !targetSocket ||
            !roomClients ||
            !roomClients.has(ws) ||
            !roomClients.has(targetSocket) ||
            !hostId ||
            (peerId !== hostId && msg.toPeerId !== hostId)
          ) {
            return;
          }
          sendToPeer(msg.toPeerId, {
            type: msg.type,
            roomId: targetRoom,
            fromPeerId: peerId,
            payload: msg.payload ?? {},
          });
          return;
        }

        // ==================== STAGE 2: AUTHENTICATED 1-TO-1 CALL SIGNALING ====================
        if (msg.type === 'discover:queue-join') {
          const callerMeta = wsChatMeta.get(ws);
          if (!callerMeta?.uid) {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'UNAUTHORIZED',
                error: 'Sign in to join live Discover video matching.',
              })
            );
            return;
          }
          const acct = getUserAccountByUid(callerMeta.uid);
          if (acct?.accountStatus === 'suspended') {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'FORBIDDEN',
                error: 'Suspended accounts cannot join Discover video matching.',
              })
            );
            return;
          }
          const myHandle = callerMeta.handle || acct?.handle || `@user_${callerMeta.uid.slice(0, 6)}`;
          const myName = acct?.displayName || myHandle.replace(/^@/, '');
          const myAvatar = acct?.avatarUrl || '';
          const prefs = msg.payload ?? {};
          const gender = String(prefs.gender || 'All').slice(0, 32);
          const country = String(prefs.country || 'Global').slice(0, 40);
          const language = String(prefs.language || 'All').slice(0, 40);
          const vibe = String(prefs.vibe || 'Any Vibe').slice(0, 50);

          // Remove stale closed sockets or suspended accounts from queue
          for (const [qUid, entry] of discoverMatchQueue.entries()) {
            const qAcct = getUserAccountByUid(qUid);
            if (entry.ws.readyState !== WebSocket.OPEN || qAcct?.accountStatus === 'suspended') {
              discoverMatchQueue.delete(qUid);
            }
          }

          // Find another distinct authenticated live user waiting in Discover queue
          let candidate: (typeof discoverMatchQueue extends Map<string, infer V> ? V : never) | null = null;
          for (const [qUid, entry] of discoverMatchQueue.entries()) {
            if (qUid === callerMeta.uid) continue;
            if (entry.ws.readyState !== WebSocket.OPEN) continue;
            const countryOk =
              country === 'Global' || entry.country === 'Global' || country === entry.country;
            const langOk =
              language === 'All' || entry.language === 'All' || language === entry.language;
            if (countryOk && langOk) {
              candidate = entry;
              break;
            }
            if (!candidate) candidate = entry;
          }

          if (!candidate) {
            discoverMatchQueue.set(callerMeta.uid, {
              uid: callerMeta.uid,
              handle: myHandle,
              name: myName,
              avatarUrl: myAvatar,
              ws,
              gender,
              country,
              language,
              vibe,
              joinedAt: Date.now(),
            });
            ws.send(
              JSON.stringify({
                type: 'discover:queued',
                payload: { waitingCount: discoverMatchQueue.size },
              })
            );
            return;
          }

          discoverMatchQueue.delete(candidate.uid);
          discoverMatchQueue.delete(callerMeta.uid);

          const sessionRes = startCallSession({
            callerUid: callerMeta.uid,
            callerHandle: myHandle,
            recipientUid: candidate.uid,
            recipientHandle: candidate.handle,
            callType: 'discover_video',
            autoConnect: true,
            consentConfirmed: false,
          });
          if (!sessionRes.ok || !sessionRes.session) {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'SESSION_FAILED',
                error: sessionRes.error || 'Could not start Discover call session.',
              })
            );
            return;
          }

          activeCallWatchers.set(sessionRes.session.id, {
            callerUid: sessionRes.session.callerUid,
            recipientUid: sessionRes.session.recipientUid,
          });

          dispatchCallEventWs?.(callerMeta.uid, {
            type: 'discover:matched',
            callId: sessionRes.session.id,
            payload: {
              session: sessionRes.session,
              role: 'caller',
              mode: 'video',
              peer: {
                uid: candidate.uid,
                handle: candidate.handle,
                name: candidate.name,
                avatarUrl: candidate.avatarUrl,
                city: candidate.country === 'Global' ? 'Live' : candidate.country,
                country: candidate.country,
              },
            },
          });
          dispatchCallEventWs?.(candidate.uid, {
            type: 'discover:matched',
            callId: sessionRes.session.id,
            payload: {
              session: sessionRes.session,
              role: 'callee',
              mode: 'video',
              peer: {
                uid: callerMeta.uid,
                handle: myHandle,
                name: myName,
                avatarUrl: myAvatar,
                city: country === 'Global' ? 'Live' : country,
                country,
              },
            },
          });
          return;
        }

        if (msg.type === 'discover:queue-leave') {
          const callerMeta = wsChatMeta.get(ws);
          if (callerMeta?.uid) {
            discoverMatchQueue.delete(callerMeta.uid);
          }
          return;
        }

        if (
          msg.type === 'call:accept' ||
          msg.type === 'call:reject' ||
          msg.type === 'call:cancel' ||
          msg.type === 'call:hangup' ||
          msg.type === 'call:offer' ||
          msg.type === 'call:answer' ||
          msg.type === 'call:ice-candidate' ||
          msg.type === 'call:renegotiate' ||
          msg.type === 'call:state'
        ) {
          const callerMeta = wsChatMeta.get(ws);
          if (!callerMeta?.uid) {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'UNAUTHORIZED',
                error: 'Authenticated session required for call signaling.',
              })
            );
            return;
          }
          if (!checkWsCallSignalRateLimit(ws)) {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'RATE_LIMITED',
                error: 'Call signaling rate limit exceeded.',
              })
            );
            return;
          }
          const callId =
            typeof (msg as { callId?: unknown }).callId === 'string'
              ? String((msg as { callId?: unknown }).callId).trim()
              : typeof msg.payload?.callId === 'string'
              ? String(msg.payload.callId).trim()
              : '';
          if (!callId || callId.length > 120) {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'INVALID_CALL',
                error: 'Valid callId is required.',
              })
            );
            return;
          }
          const session = getCallSessionById(callId);
          if (!session) {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'NOT_FOUND',
                callId,
                error: 'Call session not found.',
              })
            );
            return;
          }
          const isCaller = callerMeta.uid === session.callerUid;
          const isRecipient = callerMeta.uid === session.recipientUid;
          if (!isCaller && !isRecipient) {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'FORBIDDEN',
                callId,
                error: 'You are not authorized to join or signal this call.',
              })
            );
            return;
          }
          const targetUid = isCaller ? session.recipientUid : session.callerUid;

          if (msg.type === 'call:accept') {
            if (!isRecipient) {
              ws.send(
                JSON.stringify({
                  type: 'call:error',
                  code: 'FORBIDDEN',
                  callId,
                  error: 'Only the intended recipient can accept this call.',
                })
              );
              return;
            }
            const accepted = acceptCallSession({ sessionId: callId, actorUid: callerMeta.uid });
            if (!accepted.ok || !accepted.session) {
              ws.send(
                JSON.stringify({
                  type: 'call:error',
                  code: 'ACCEPT_FAILED',
                  callId,
                  error: accepted.error || 'Could not accept call.',
                })
              );
              return;
            }
            const acceptedPayload = { session: accepted.session, acceptedByUid: callerMeta.uid };
            dispatchCallEventWs?.(session.callerUid, {
              type: 'call:accepted',
              callId,
              payload: acceptedPayload,
            });
            dispatchCallEventWs?.(session.recipientUid, {
              type: 'call:accepted',
              callId,
              payload: acceptedPayload,
            });
            return;
          }

          if (msg.type === 'call:reject' || msg.type === 'call:cancel' || msg.type === 'call:hangup') {
            if (msg.type === 'call:reject') {
              if (!isRecipient) {
                ws.send(
                  JSON.stringify({
                    type: 'call:error',
                    code: 'FORBIDDEN',
                    callId,
                    error: 'Only the intended recipient can reject this call.',
                  })
                );
                return;
              }
              if (session.status !== 'ringing') {
                ws.send(
                  JSON.stringify({
                    type: 'call:error',
                    code: 'INVALID_STATE',
                    callId,
                    error: 'Only a ringing call can be rejected.',
                  })
                );
                return;
              }
            }
            if (msg.type === 'call:cancel') {
              if (!isCaller) {
                ws.send(
                  JSON.stringify({
                    type: 'call:error',
                    code: 'FORBIDDEN',
                    callId,
                    error: 'Only the caller can cancel an outgoing call.',
                  })
                );
                return;
              }
              if (session.status !== 'ringing') {
                ws.send(
                  JSON.stringify({
                    type: 'call:error',
                    code: 'INVALID_STATE',
                    callId,
                    error: 'Only a ringing call can be cancelled.',
                  })
                );
                return;
              }
            }
            const endStatus: 'rejected' | 'unanswered' | 'ended' =
              msg.type === 'call:reject'
                ? 'rejected'
                : msg.type === 'call:cancel'
                ? 'unanswered'
                : session.status === 'ringing'
                ? isRecipient
                  ? 'rejected'
                  : 'unanswered'
                : 'ended';
            const elapsedSeconds =
              typeof msg.payload?.elapsedSeconds === 'number' && Number.isFinite(msg.payload.elapsedSeconds)
                ? Math.max(0, Math.floor(msg.payload.elapsedSeconds))
                : undefined;
            const ended = endCallSession({
              sessionId: callId,
              actorUid: callerMeta.uid,
              status: endStatus,
              reason: endStatus,
              elapsedSeconds,
            });
            if (ended.ok && ended.session) {
              const endPayload = {
                session: ended.session,
                status: ended.session.status,
                endedByUid: callerMeta.uid,
                reason: endStatus,
              };
              dispatchCallEventWs?.(session.callerUid, {
                type: 'call:ended',
                callId,
                payload: endPayload,
              });
              dispatchCallEventWs?.(session.recipientUid, {
                type: 'call:ended',
                callId,
                payload: endPayload,
              });
            }
            return;
          }

          // Active signaling relay (offer / answer / ice-candidate / renegotiate / state)
          if (session.status !== 'ringing' && session.status !== 'active') {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: 'CALL_ENDED',
                callId,
                error: 'Cannot signal an ended call session.',
              })
            );
            return;
          }

          const rawPayload = msg.payload ?? {};
          let relayPayload: Record<string, unknown> = {};
          if (msg.type === 'call:offer' || msg.type === 'call:answer') {
            const sdpObj = rawPayload.sdp as { type?: unknown; sdp?: unknown } | undefined;
            const sdpType = typeof sdpObj?.type === 'string' ? sdpObj.type : '';
            const sdpText = typeof sdpObj?.sdp === 'string' ? sdpObj.sdp : '';
            const allowedSdpTypes =
              msg.type === 'call:offer' ? ['offer', 'rollback'] : ['answer', 'pranswer'];
            const requiresBody = sdpType !== 'rollback';
            if (
              !allowedSdpTypes.includes(sdpType) ||
              (requiresBody && sdpText.trim().length === 0) ||
              sdpText.length > 65_536
            ) {
              ws.send(
                JSON.stringify({
                  type: 'call:error',
                  code: 'INVALID_SDP',
                  callId,
                  error: 'Invalid WebRTC session description payload.',
                })
              );
              return;
            }
            relayPayload = { sdp: { type: sdpType, sdp: sdpText } };
          } else if (msg.type === 'call:ice-candidate') {
            const cand = rawPayload.candidate as Record<string, unknown> | undefined;
            const candStr = typeof cand?.candidate === 'string' ? cand.candidate : '';
            if (!cand || candStr.length > 4096) {
              ws.send(
                JSON.stringify({
                  type: 'call:error',
                  code: 'INVALID_ICE',
                  callId,
                  error: 'Invalid ICE candidate payload.',
                })
              );
              return;
            }
            relayPayload = {
              candidate: {
                candidate: candStr,
                sdpMid: typeof cand.sdpMid === 'string' ? cand.sdpMid.slice(0, 64) : cand.sdpMid === null ? null : undefined,
                sdpMLineIndex: typeof cand.sdpMLineIndex === 'number' ? cand.sdpMLineIndex : undefined,
                usernameFragment:
                  typeof cand.usernameFragment === 'string'
                    ? cand.usernameFragment.slice(0, 128)
                    : undefined,
              },
            };
          } else if (msg.type === 'call:state') {
            relayPayload = {
              muted: typeof rawPayload.muted === 'boolean' ? rawPayload.muted : undefined,
              cameraOn: typeof rawPayload.cameraOn === 'boolean' ? rawPayload.cameraOn : undefined,
            };
          } else {
            // call:renegotiate
            relayPayload = { reason: typeof rawPayload.reason === 'string' ? rawPayload.reason.slice(0, 60) : 'ice_restart' };
          }

          activeCallWatchers.set(callId, {
            callerUid: session.callerUid,
            recipientUid: session.recipientUid,
          });

          dispatchCallEventWs?.(targetUid, {
            type: msg.type,
            callId,
            payload: {
              ...relayPayload,
              fromUid: callerMeta.uid,
              fromPeerId: peerId,
            },
          });
          return;
        }

        // Host Moderation (Mute / Unmute / Kick Viewer - Host or Admin only)
        if (msg.type === 'live:moderate' && msg.payload) {
          if (!isAuthorizedRoomHost(ws, peerId, targetRoom)) {
            return;
          }
          const action = String(msg.payload.action || '');
          const targetHandle = String(msg.payload.targetHandle || '').toLowerCase();
          if (!targetHandle) return;
          if (!roomMutedHandles.has(targetRoom)) roomMutedHandles.set(targetRoom, new Set());
          if (!roomKickedHandles.has(targetRoom)) roomKickedHandles.set(targetRoom, new Set());

          if (action === 'mute') {
            roomMutedHandles.get(targetRoom)!.add(targetHandle);
          } else if (action === 'unmute') {
            roomMutedHandles.get(targetRoom)!.delete(targetHandle);
          } else if (action === 'kick') {
            roomKickedHandles.get(targetRoom)!.add(targetHandle);
            roomMutedHandles.get(targetRoom)!.add(targetHandle);
            const activeRoom = gameRooms.get(targetRoom);
            if (activeRoom) {
              activeRoom.scores.delete(targetHandle);
              broadcastToRoom(targetRoom, {
                type: 'game:state',
                roomId: targetRoom,
                payload: serializeGameRoom(activeRoom),
              });
            }
          }

          broadcastToRoom(targetRoom, {
            type: 'live:moderate',
            roomId: targetRoom,
            payload: { action, targetHandle: String(msg.payload.targetHandle || '') },
            serverTime: new Date().toISOString(),
          });
          return;
        }

        if (msg.type === 'live:end') {
          if (!isAuthorizedRoomHost(ws, peerId, targetRoom)) {
            return;
          }
          if (roomHostPeer.get(targetRoom) === peerId) {
            roomHostPeer.delete(targetRoom);
          }
          roomHostUid.delete(targetRoom);
          const activeRoom = gameRooms.get(targetRoom);
          if (activeRoom?.active) {
            activeRoom.active = false;
            if (activeRoom.endTimer) clearTimeout(activeRoom.endTimer);
          }
          broadcastToRoom(targetRoom, {
            type: 'live:end',
            roomId: targetRoom,
            payload: msg.payload ?? {},
            serverTime: new Date().toISOString(),
          });
          return;
        }

        // Chat / Live Comments with Rate Limit, Ban Check & Safety Filter
        if (msg.type === 'live:comment' || msg.type === 'chat:message') {
          if (!checkWsRateLimit(ws)) {
            ws.send(
              JSON.stringify({
                type: 'live:system',
                roomId: targetRoom,
                payload: { message: 'Slow down — message rate limit reached.' },
              })
            );
            return;
          }

          const senderHandle = String(msg.payload?.user || msg.payload?.sender || '')
            .trim()
            .toLowerCase();
          if (
            senderHandle &&
            (roomKickedHandles.get(targetRoom)?.has(senderHandle) ||
              roomMutedHandles.get(targetRoom)?.has(senderHandle))
          ) {
            ws.send(
              JSON.stringify({
                type: 'live:system',
                roomId: targetRoom,
                payload: { message: 'You are muted or removed in this live room by the host.' },
              })
            );
            return;
          }

          const text = String(msg.payload?.text || '');
          const isE2eeWsMsg =
            msg.type === 'chat:message' &&
            msg.payload?.e2eeVersion === 'vybe-e2ee-v1' &&
            text.startsWith('vybe:e2ee:');
          if (!isE2eeWsMsg) {
            const safety = checkSafetyFilter(text);
            if (!safety.allowed) {
              addModerationReport({
                id: `auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                reporterUid: 'system_auto_filter',
                reporterHandle: '@vybe_safety_bot',
                targetType: 'comment',
                targetId: senderHandle || targetRoom,
                reason: `Auto-flagged message: "${text.slice(0, 90)}"`,
                status: 'open',
                source: 'auto_filter',
                createdAt: new Date().toISOString(),
              });
              ws.send(
                JSON.stringify({
                  type: 'live:system',
                  roomId: targetRoom,
                  payload: { message: safety.reason || 'Message blocked by safety filter.' },
                })
              );
              return;
            }
          }

          if (msg.type === 'chat:message') {
            const callerMeta = wsChatMeta.get(ws);
            if (!callerMeta?.uid) {
              return;
            }
            const payload = msg.payload ?? {};
            if (payload.senderUid && String(payload.senderUid) !== callerMeta.uid) {
              return;
            }
            const threadId = targetRoom;
            const resolvedSenderHandle =
              callerMeta.handle || String(payload.senderHandle || payload.sender || '@member').trim().slice(0, 60);
            const recipientUid =
              typeof payload.recipientUid === 'string' ? payload.recipientUid.trim() : '';
            const recipientHandle = String(payload.recipientHandle || '').trim().slice(0, 60);
            const senderNorm = resolvedSenderHandle.toLowerCase();
            const recipientNorm = recipientHandle.toLowerCase();
            const isGroupThread = threadId.startsWith('grp-');
            if (
              isGroupThread &&
              !callerMeta.threads.has(threadId) &&
              !callerMeta.isAdmin &&
              !isUserParticipantInThread(threadId, callerMeta.uid, callerMeta.handle)
            ) {
              return;
            }
            const eventRaw = JSON.stringify({
              type: 'chat:message',
              roomId: threadId,
              payload: {
                ...payload,
                threadId,
                senderUid: callerMeta.uid,
                senderHandle: resolvedSenderHandle,
                ...(recipientUid ? { recipientUid } : {}),
                recipientHandle,
              },
              serverTime: new Date().toISOString(),
            });
            for (const [client, meta] of wsChatMeta.entries()) {
              if (client.readyState !== WebSocket.OPEN || !meta.uid) continue;
              const match = isGroupThread
                ? meta.threads.has(threadId)
                : Boolean(
                    meta.uid === callerMeta.uid ||
                      (recipientUid && meta.uid === recipientUid) ||
                      (!recipientUid &&
                        meta.handle &&
                        (meta.handle === senderNorm || meta.handle === recipientNorm))
                  );
              if (match) {
                client.send(eventRaw);
              }
            }
            return;
          }

          if (msg.type === 'live:comment') {
            const callerMeta = wsChatMeta.get(ws);
            if (!callerMeta?.uid) {
              return;
            }
            const rawPayload = (msg.payload && typeof msg.payload === 'object'
              ? msg.payload
              : {}) as Record<string, unknown>;
            const rawClientId = String(
              rawPayload.clientCommentId || rawPayload.commentId || ''
            )
              .trim()
              .slice(0, 120);
            const canonicalCommentId =
              rawClientId || `srv-cmt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
            const safeText = String(rawPayload.text || '').trim().slice(0, 500);
            if (!safeText) {
              return;
            }
            broadcastToRoom(targetRoom, {
              type: msg.type,
              roomId: targetRoom,
              payload: {
                ...rawPayload,
                commentId: canonicalCommentId,
                clientCommentId: canonicalCommentId,
                senderUid: callerMeta.uid,
                text: safeText,
              },
              serverTime: new Date().toISOString(),
            });
            return;
          }
        }

        if (
          msg.type === 'live:reaction' ||
          msg.type === 'live:gift' ||
          msg.type === 'live:start' ||
          msg.type === 'system:notification'
        ) {
          const callerMeta = wsChatMeta.get(ws);
          if (!callerMeta?.uid) {
            return;
          }
          if (msg.type === 'system:notification' && !callerMeta.isAdmin) {
            return;
          }
          if (msg.type === 'live:start') {
            const existingHostPeer = roomHostPeer.get(targetRoom);
            const existingHostUid = roomHostUid.get(targetRoom);
            if (
              existingHostPeer &&
              existingHostPeer !== peerId &&
              peerSockets.get(existingHostPeer)?.readyState === WebSocket.OPEN &&
              existingHostUid &&
              existingHostUid !== callerMeta.uid &&
              !callerMeta.isAdmin
            ) {
              return;
            }
            roomHostUid.set(targetRoom, callerMeta.uid);
          }

          if (msg.type === 'live:gift' && msg.payload) {
            // Do not allow unverified WS clients to inflate game/PK scores or spoof Live gifts.
            // Authoritative Live gift broadcasts are emitted by /api/gifts/send via gift:delivered.
            return;
          }

          broadcastToRoom(targetRoom, {
            type: msg.type,
            roomId: targetRoom,
            payload: msg.payload ?? {},
            serverTime: new Date().toISOString(),
          });
        }
      } catch {
        // Ignore malformed WS payloads
      }
    });

    ws.on('close', () => {
      releaseWsIpSlot(ws);
      const closingMeta = wsChatMeta.get(ws);
      peerSockets.delete(peerId);
      wsMessageRate.delete(ws);
      wsCallSignalRate.delete(ws);
      wsChatMeta.delete(ws);
      if (closingMeta?.uid) {
        const queued = discoverMatchQueue.get(closingMeta.uid);
        if (queued?.ws === ws) {
          discoverMatchQueue.delete(closingMeta.uid);
        }
        if (!hasOpenSocketForUid(closingMeta.uid, ws)) {
          for (const [callId, participants] of activeCallWatchers.entries()) {
            if (participants.callerUid === closingMeta.uid) {
              dispatchCallEventWs?.(participants.recipientUid, {
                type: 'call:peer-disconnected',
                callId,
                payload: { uid: closingMeta.uid },
              });
            } else if (participants.recipientUid === closingMeta.uid) {
              dispatchCallEventWs?.(participants.callerUid, {
                type: 'call:peer-disconnected',
                callId,
                payload: { uid: closingMeta.uid },
              });
            }
          }
        }
        dropPresenceSession?.(closingMeta.uid, closingMeta.sessionId || peerId);
      }
      for (const [room, hostId] of roomHostPeer.entries()) {
        if (hostId === peerId) {
          roomHostPeer.delete(room);
          roomHostUid.delete(room);
          broadcastToRoom(room, { type: 'rtc:host-left', roomId: room });
        }
      }
      liveRooms.get(joinedRoom)?.delete(ws);
      broadcastToRoom(joinedRoom, {
        type: 'live:presence',
        roomId: joinedRoom,
        viewerCount: liveRooms.get(joinedRoom)?.size ?? 0,
      });
    });
  });

  // ==================== VYBE PREMIUM (VYBE+) ROUTES ====================
  app.get('/api/premium/config', (_req: Request, res: Response) => {
    const planConfig = getPublicPremiumPlanConfig();
    const kesPerUsd = Math.max(1, getEconomyConfig().kesPerUsd || 130);
    const plans = buildOfficialVybePlusPlans(planConfig, kesPerUsd);
    const annualSavingsKes = Math.max(0, planConfig.monthlyPriceKes * 12 - planConfig.annualPriceKes);
    const playStatus = inspectGooglePlayConfig();
    const paypalConfig = inspectPayPalConfig();
    const paystackInfo = inspectPaystackSecretKey();
    res.json({
      planConfig,
      plans,
      tiers: MEMBERSHIP_TIER_DEFINITIONS,
      displayCurrencies: SUPPORTED_DISPLAY_CURRENCIES,
      regionalPrices: REGIONAL_DISPLAY_PRICES,
      annualSavingsKes,
      kesPerUsd,
      preferredGateway: 'paypal',
      gateways: {
        paypal: { configured: paypalConfig.configured, mode: paypalConfig.mode, preferred: true },
        paystack: { configured: paystackInfo.configured, mode: paystackInfo.mode },
        googlePlay: playStatus,
      },
    });
  });

  app.get(
    '/api/premium/status',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (req.query.markRead === '1') {
        markPremiumNotificationsRead(uid);
      }
      res.json({
        subscription: getUserPremiumState(uid),
        preferredGateway: 'paypal',
        googlePlay: inspectGooglePlayConfig(),
      });
    }
  );

  app.post(
    '/api/premium/notifications/read',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      markPremiumNotificationsRead(uid);
      res.json({ ok: true, subscription: getUserPremiumState(uid) });
    }
  );

  app.post(
    '/api/premium/preferences',
    createRateLimiter(25, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const patch = (req.body || {}) as Partial<PremiumUserPreferences>;
      const result = updatePremiumPreferences(uid, patch);
      if (!result.ok) {
        res.status(403).json({ error: result.error || 'VYBE+ membership required.', subscription: result.state });
        return;
      }
      res.json({ ok: true, subscription: result.state });
    }
  );

  app.post(
    '/api/premium/discover-boost',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const body = (req.body || {}) as {
        clientRequestId?: string;
        sessionId?: string;
        targetFilter?: string;
      };
      const clientRequestId =
        typeof body.clientRequestId === 'string' && body.clientRequestId.trim()
          ? body.clientRequestId.trim()
          : `boost_${uid}_${Date.now()}`;
      const result = consumeDiscoverBoost({
        uid,
        sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
        targetFilter: typeof body.targetFilter === 'string' ? body.targetFilter : undefined,
        clientRequestId,
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error, quota: result.quota });
        return;
      }
      res.json({
        ok: true,
        duplicate: Boolean(result.duplicate),
        boostType: result.boostType,
        quota: result.quota,
        subscription: getUserPremiumState(uid),
      });
    }
  );

  app.post(
    '/api/premium/cancel',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      const result = cancelUserSubscription({
        uid,
        reason,
        actorUid: uid,
        actorRole: 'user',
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Unable to cancel membership.', subscription: result.state });
        return;
      }
      res.json({ ok: true, subscription: result.state });
    }
  );

  app.post(
    '/api/premium/restore',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const result = restoreUserSubscription(uid);
      res.json({
        ok: result.restored,
        restored: result.restored,
        message: result.message,
        subscription: result.state,
      });
    }
  );

  app.post(
    '/api/premium/schedule-downgrade',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const rawPlanId = typeof req.body?.planId === 'string' ? req.body.planId : '';
      if (!rawPlanId.trim()) {
        res.status(400).json({ error: 'Target planId is required.' });
        return;
      }
      const targetPlanId = normalizeSubscriptionPlanId(rawPlanId);
      const result = scheduleMembershipDowngrade({ uid, targetPlanId });
      if (!result.ok) {
        res.status(400).json({ error: result.error, subscription: result.state });
        return;
      }
      res.json({ ok: true, subscription: result.state });
    }
  );

  // -------------------------------------------------------------------------
  // Global Translation & Automatic Video Subtitles API
  // -------------------------------------------------------------------------

  const activeSubtitleVideoJobs = new Set<string>();
  const ALLOWED_REMOTE_SUBTITLE_HOSTS = new Set([
    'firebasestorage.googleapis.com',
    'storage.googleapis.com',
  ]);
  const MAX_REMOTE_SUBTITLE_VIDEO_BYTES = 40 * 1024 * 1024; // 40 MB safety cap

  const resolveVideoFileForSubtitleExtraction = async (
    mediaUrlRaw: string | null | undefined
  ): Promise<{ filePath: string; isTemp: boolean } | null> => {
    const raw = String(mediaUrlRaw || '').trim();
    if (!raw) return null;

    // Case 1: Local uploads path (/uploads/...)
    if (raw.startsWith('/uploads/')) {
      try {
        const relativePart = raw.slice('/uploads/'.length).split('?')[0];
        if (!relativePart || relativePart.includes('..')) return null;
        const localPath = resolveInsideDirectory(uploadsDir, relativePart);
        if (localPath && fs.existsSync(localPath)) {
          return { filePath: localPath, isTemp: false };
        }
      } catch {
        return null;
      }
      return null;
    }

    // Case 2: Trusted Firebase Storage HTTPS URL (download to temp dir, remove in finally)
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:' || !ALLOWED_REMOTE_SUBTITLE_HOSTS.has(parsed.hostname)) {
        return null;
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30_000);
      try {
        const response = await fetch(parsed.toString(), { signal: controller.signal });
        if (!response.ok) return null;
        const contentLength = Number(response.headers.get('content-length') || 0);
        if (contentLength > MAX_REMOTE_SUBTITLE_VIDEO_BYTES) return null;
        const arrayBuf = await response.arrayBuffer();
        if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_REMOTE_SUBTITLE_VIDEO_BYTES) {
          return null;
        }
        const tmpDir = path.join(uploadsDir, '.subtitle_tmp');
        fs.mkdirSync(tmpDir, { recursive: true });
        const tempFile = resolveInsideDirectory(
          tmpDir,
          `remote_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.mp4`
        );
        if (!tempFile) return null;
        fs.writeFileSync(tempFile, Buffer.from(arrayBuf));
        return { filePath: tempFile, isTemp: true };
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      return null;
    }
  };

  app.get('/api/languages', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      ...getLanguageCatalogueWithCapabilities(),
    });
  });

  app.post(
    '/api/translate/comment',
    createRateLimiter(30, 60_000),
    async (req: Request, res: Response) => {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const rawTarget = typeof req.body?.targetLanguage === 'string' ? req.body.targetLanguage.trim() : '';
      const sourceHint =
        typeof req.body?.sourceLanguageHint === 'string' && req.body.sourceLanguageHint.trim()
          ? req.body.sourceLanguageHint.trim()
          : null;

      if (!text) {
        res.status(400).json({ ok: false, errorCode: 'invalid_input', error: 'Comment text is required.' });
        return;
      }
      const normalizedTarget = normalizeLanguageCode(rawTarget);
      if (!normalizedTarget) {
        res.status(422).json({
          ok: false,
          errorCode: 'unsupported_language',
          error: `Language "${rawTarget || 'unknown'}" is not in the supported 100-language catalogue.`,
        });
        return;
      }

      const result = await translateTextDeduplicated({
        text,
        targetLanguageCode: normalizedTarget,
        sourceLanguageHint: sourceHint,
        readCache: (cacheKey) => {
          const hit = getCachedTranslation(cacheKey);
          if (!hit) return null;
          return {
            ok: true,
            translatedText: hit.translatedText,
            sourceLanguageCode: hit.sourceLanguageCode,
            sourceLanguageName: hit.sourceLanguageName,
            targetLanguageCode: hit.targetLanguageCode,
            targetLanguageName: hit.targetLanguageName,
            provider: hit.providerId,
            cached: true,
            sameLanguage: hit.sameLanguage,
            supportStatus: hit.supportStatus,
          };
        },
        writeCache: (cacheKey, entry) => {
          if (!entry.ok || !entry.translatedText) return;
          saveCachedTranslation({
            cacheKey,
            providerId: entry.provider,
            sourceLanguageCode: entry.sourceLanguageCode || 'auto',
            sourceLanguageName: entry.sourceLanguageName || entry.sourceLanguageCode || 'Unknown',
            targetLanguageCode: entry.targetLanguageCode || normalizedTarget,
            targetLanguageName: entry.targetLanguageName || normalizedTarget,
            translatedText: entry.translatedText,
            sameLanguage: entry.sameLanguage,
            supportStatus: entry.supportStatus,
          });
        },
      });

      if (!result.ok) {
        const status =
          result.errorCode === 'unsupported_language'
            ? 422
            : result.errorCode === 'provider_unconfigured'
              ? 503
              : result.errorCode === 'invalid_input'
                ? 400
                : 502;
        res.status(status).json(result);
        return;
      }
      res.json(result);
    }
  );

  app.get('/api/videos/:videoId/subtitles', (req: Request, res: Response) => {
    const videoId = String(req.params.videoId || '').trim().slice(0, 128);
    if (!videoId || !/^[a-zA-Z0-9_-]+$/.test(videoId)) {
      res.status(400).json({ ok: false, error: 'Invalid videoId.' });
      return;
    }
    const tracks = listVideoSubtitleTracks(videoId);
    const latestJob = getLatestSubtitleJob(videoId);
    res.json({
      ok: true,
      videoId,
      tracks,
      latestJob,
      asrConfigured: getSpeechToTextProvider().isConfigured(),
      translationConfigured: getTranslationProvider().isConfigured(),
    });
  });

  app.post(
    '/api/videos/:videoId/subtitles/upload',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const videoId = String(req.params.videoId || '').trim().slice(0, 128);
      if (!videoId || !/^[a-zA-Z0-9_-]+$/.test(videoId)) {
        res.status(400).json({ ok: false, error: 'Invalid videoId.' });
        return;
      }
      const postMeta = getSocialPostOwnerAndMedia(videoId);
      const isAdmin = Boolean(
        req.authUser?.emailVerified && req.authUser?.email?.toLowerCase() === ADMIN_EMAIL
      );
      if (postMeta && postMeta.authorUid !== uid && !isAdmin) {
        res.status(403).json({ ok: false, error: 'Only the video creator can upload subtitles for this post.' });
        return;
      }

      const rawContent = typeof req.body?.content === 'string' ? req.body.content : '';
      const rawLang = typeof req.body?.languageCode === 'string' ? req.body.languageCode : 'en';
      const normalizedLang = normalizeLanguageCode(rawLang);
      if (!normalizedLang) {
        res.status(422).json({
          ok: false,
          errorCode: 'unsupported_language',
          error: `Language "${rawLang}" is not in the supported 100-language catalogue.`,
        });
        return;
      }

      const parsed = parseSubtitles(rawContent);
      if (!parsed.ok) {
        res.status(400).json({ ok: false, error: parsed.error || 'Invalid SRT/WebVTT subtitle file.' });
        return;
      }

      const entry = getLanguageEntry(normalizedLang);
      const vttContent = cuesToWebVtt(parsed.cues);
      const track = upsertVideoSubtitleTrack({
        videoId,
        languageCode: normalizedLang,
        languageName: entry?.name || normalizedLang,
        sourceType: 'creator',
        sourceLanguageCode: normalizedLang,
        isOriginal: true,
        cues: parsed.cues,
        vttContent,
        provider: 'creator-upload',
        createdByUid: uid,
      });

      res.status(201).json({
        ok: true,
        detectedFormat: parsed.detectedFormat,
        track,
      });
    }
  );

  app.post(
    '/api/videos/:videoId/subtitles/generate',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }
      const videoId = String(req.params.videoId || '').trim().slice(0, 128);
      if (!videoId || !/^[a-zA-Z0-9_-]+$/.test(videoId)) {
        res.status(400).json({ ok: false, error: 'Invalid videoId.' });
        return;
      }
      const asr = getSpeechToTextProvider();
      if (!asr.isConfigured()) {
        res.status(503).json({
          ok: false,
          errorCode: 'provider_unconfigured',
          error: 'Automatic subtitle generation is temporarily unavailable on the server.',
        });
        return;
      }

      const rawHint =
        typeof req.body?.languageHint === 'string' && req.body.languageHint.trim()
          ? req.body.languageHint.trim()
          : 'auto';
      if (rawHint !== 'auto') {
        const normHint = normalizeLanguageCode(rawHint);
        if (!normHint || asr.supportsLanguage(normHint) === 'unsupported') {
          res.status(422).json({
            ok: false,
            errorCode: 'unsupported_language',
            error: `Speech recognition for "${rawHint}" is not supported.`,
          });
          return;
        }
      }

      if (activeSubtitleVideoJobs.has(videoId)) {
        const existingJob = getLatestSubtitleJob(videoId);
        res.status(202).json({ ok: true, alreadyRunning: true, job: existingJob });
        return;
      }

      const postMeta = getSocialPostOwnerAndMedia(videoId);
      const providedMediaUrl =
        typeof req.body?.mediaUrl === 'string' && req.body.mediaUrl.trim()
          ? req.body.mediaUrl.trim()
          : null;
      const targetMediaUrl = postMeta?.mediaUrl || providedMediaUrl;
      if (!targetMediaUrl) {
        res.status(404).json({ ok: false, error: 'Video media source could not be found for subtitle generation.' });
        return;
      }

      const durationSec = Number(req.body?.durationSec) || undefined;
      const job = enqueueSubtitleJob({ videoId, requestedByUid: uid, languageHint: rawHint });
      activeSubtitleVideoJobs.add(videoId);

      // Process asynchronously so uploads and video playback stay completely responsive.
      setImmediate(async () => {
        let resolved: { filePath: string; isTemp: boolean } | null = null;
        try {
          updateSubtitleJobStatus({ jobId: job.id, status: 'processing' });
          resolved = await resolveVideoFileForSubtitleExtraction(targetMediaUrl);
          if (!resolved) {
            updateSubtitleJobStatus({
              jobId: job.id,
              status: 'failed',
              errorMessage: 'Source video could not be accessed for audio extraction.',
            });
            return;
          }

          const extracted = await extractMonoAudioForSubtitles({
            videoFilePath: resolved.filePath,
            maxDurationSec: 180,
          });
          if (!extracted.ok || !extracted.audioBuffer) {
            updateSubtitleJobStatus({
              jobId: job.id,
              status: 'failed',
              errorMessage: extracted.error || 'Could not extract audio track.',
            });
            return;
          }

          const result = await asr.transcribeAudioToCues({
            audioBuffer: extracted.audioBuffer,
            mimeType: extracted.mimeType || 'audio/mp3',
            durationSec,
            languageHint: rawHint === 'auto' ? null : rawHint,
          });

          if (!result.ok || !result.cues || result.cues.length === 0) {
            updateSubtitleJobStatus({
              jobId: job.id,
              status: 'failed',
              errorMessage: result.error || 'No spoken dialogue detected.',
            });
            return;
          }

          const langCode = result.detectedLanguageCode || 'en';
          upsertVideoSubtitleTrack({
            videoId,
            languageCode: langCode,
            languageName: result.detectedLanguageName,
            sourceType: 'auto',
            sourceLanguageCode: langCode,
            isOriginal: true,
            cues: result.cues,
            vttContent: cuesToWebVtt(result.cues),
            provider: result.provider,
            createdByUid: uid,
          });

          updateSubtitleJobStatus({
            jobId: job.id,
            status: 'ready',
            detectedLanguageCode: langCode,
            errorMessage: null,
          });
        } catch (err) {
          updateSubtitleJobStatus({
            jobId: job.id,
            status: 'failed',
            errorMessage: err instanceof Error ? err.message.slice(0, 180) : 'Subtitle job failed.',
          });
        } finally {
          if (resolved?.isTemp && resolved.filePath) {
            try {
              if (fs.existsSync(resolved.filePath)) fs.unlinkSync(resolved.filePath);
            } catch {
              // ignore cleanup errors
            }
          }
          activeSubtitleVideoJobs.delete(videoId);
        }
      });

      res.status(202).json({ ok: true, job });
    }
  );

  app.post(
    '/api/videos/:videoId/subtitles/translate',
    createRateLimiter(20, 60_000),
    async (req: Request, res: Response) => {
      const videoId = String(req.params.videoId || '').trim().slice(0, 128);
      if (!videoId || !/^[a-zA-Z0-9_-]+$/.test(videoId)) {
        res.status(400).json({ ok: false, error: 'Invalid videoId.' });
        return;
      }
      const rawTarget = typeof req.body?.targetLanguage === 'string' ? req.body.targetLanguage.trim() : '';
      const targetLang = normalizeLanguageCode(rawTarget);
      if (!targetLang) {
        res.status(422).json({
          ok: false,
          errorCode: 'unsupported_language',
          error: `Language "${rawTarget || 'unknown'}" is not in the supported 100-language catalogue.`,
        });
        return;
      }

      const existing = getVideoSubtitleTrack(videoId, targetLang);
      if (existing) {
        res.json({ ok: true, cached: true, track: existing });
        return;
      }

      const allTracks = listVideoSubtitleTracks(videoId);
      const original = allTracks.find((t) => t.isOriginal) || allTracks[0];
      if (!original || original.cues.length === 0) {
        res.status(404).json({ ok: false, error: 'No base subtitle track is available to translate yet.' });
        return;
      }

      const provider = getTranslationProvider();
      const translated = await provider.translateCues({
        cues: original.cues,
        sourceLanguageCode: original.languageCode,
        targetLanguageCode: targetLang,
      });

      if (!translated.ok || !translated.cues) {
        const status =
          translated.errorCode === 'unsupported_language'
            ? 422
            : translated.errorCode === 'provider_unconfigured'
              ? 503
              : 502;
        res.status(status).json(translated);
        return;
      }

      const targetEntry = getLanguageEntry(targetLang);
      const saved = upsertVideoSubtitleTrack({
        videoId,
        languageCode: targetLang,
        languageName: targetEntry?.name || targetLang,
        sourceType: 'translated',
        sourceLanguageCode: original.languageCode,
        isOriginal: false,
        cues: translated.cues,
        vttContent: cuesToWebVtt(translated.cues),
        provider: translated.provider,
      });

      res.json({ ok: true, cached: false, track: saved });
    }
  );

  // Google Play Billing verification route (Coming Soon - disabled until credentials configured)
  app.post(
    '/api/payments/google-play/verify',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ verified: false, error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const result = await verifyGooglePlaySubscriptionPurchase({
        uid,
        handle: acct.handle,
        sku: typeof req.body?.sku === 'string' ? req.body.sku : undefined,
        purchaseToken: String(req.body?.purchaseToken || ''),
        orderId: typeof req.body?.orderId === 'string' ? req.body.orderId : undefined,
      });
      res.status(result.httpStatus).json(result.body);
    }
  );

  // Creator Analytics (Authoritative SQLite data gated by VYBE+ entitlement)
  app.get(
    '/api/creator/analytics',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const rawRange = String(req.query.range || 'weekly');
      const range =
        rawRange === 'daily' || rawRange === 'monthly' ? rawRange : 'weekly';
      const analytics = getCreatorRealAnalytics(uid, acct.handle, range);
      res.json({ analytics });
    }
  );

  app.get(
    '/api/profile/views',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const acct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const limit = Number(req.query.limit ?? 50);
      const history = listRecentProfileVisitorsForOwner({
        uid,
        handle: acct.handle,
        limit: Number.isFinite(limit) ? limit : 50,
      });
      res.json(history);
    }
  );

  app.post(
    '/api/profile/visit',
    createRateLimiter(40, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const viewerAcct = ensureServerWallet(
        uid,
        req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`
      );
      const viewerProfile = getUserAccountByUid(uid);
      const targetHandle = String(req.body?.targetHandle || '').trim();
      const targetUid = String(req.body?.targetUid || '').trim();
      if (!targetHandle && !targetUid) {
        res.status(400).json({ error: 'targetHandle or targetUid is required.' });
        return;
      }
      const visitResult = recordProfileVisit({
        viewerUid: uid,
        viewerHandle: viewerProfile?.handle || viewerAcct.handle,
        viewerName:
          viewerProfile?.displayName ||
          (typeof req.body?.viewerName === 'string' && req.body.viewerName.trim()
            ? req.body.viewerName.trim()
            : viewerAcct.handle.replace(/^@/, '')),
        viewerAvatarUrl: viewerProfile?.avatarUrl || '',
        targetUid: targetUid || undefined,
        targetHandle: targetHandle || targetUid,
      });

      if (visitResult.recorded && visitResult.shouldNotify && visitResult.resolvedTargetUid && visitResult.visitor) {
        const windowBucket = Math.floor(Date.now() / (30 * 60 * 1000));
        notifyUserEvent({
          uid: visitResult.resolvedTargetUid,
          kind: 'profile_view',
          category: 'profile_view',
          eventKey: `profile_view:${uid}:${visitResult.resolvedTargetUid}:${windowBucket}`,
          senderUid: uid,
          senderHandle: visitResult.visitor.viewerHandle,
          senderName: visitResult.visitor.viewerName,
          senderAvatarUrl: visitResult.visitor.viewerAvatarUrl || '',
          entityType: 'profile',
          entityId: uid,
          deepLink: `profile:${visitResult.visitor.viewerHandle}`,
          dedupeWindowMs: 30 * 60 * 1000,
          title: `${visitResult.visitor.viewerName} viewed your profile`,
          body: `${visitResult.visitor.viewerName} (${visitResult.visitor.viewerHandle}) viewed your profile`,
        });
      }

      res.json({
        ok: true,
        recorded: visitResult.recorded,
        reason: visitResult.reason,
      });
    }
  );

  app.get('/api/ads/placements', (_req: Request, res: Response) => {
    res.json({ adFree: true, placements: [] });
  });

  // Admin VYBE+ Management Routes
  app.get(
    '/api/admin/premium/overview',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json({
        overview: getAdminPremiumOverview(),
        googlePlay: inspectGooglePlayConfig(),
      });
    }
  );

  app.post(
    '/api/admin/premium/config',
    createRateLimiter(20, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const actorUid = req.authUser?.uid || ADMIN_EMAIL;
      const updated = updatePremiumPlanConfig((req.body || {}) as Record<string, unknown>, actorUid);
      res.json({
        ok: true,
        planConfig: updated,
        overview: getAdminPremiumOverview(),
      });
    }
  );

  app.post(
    '/api/admin/premium/refund',
    createRateLimiter(15, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!requireAdminStepUp(req, res)) return;
      const reference = String(req.body?.reference || '').trim();
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined;
      if (!reference) {
        res.status(400).json({ error: 'Subscription transaction reference is required.' });
        return;
      }
      const result = refundSubscriptionTransaction({
        reference,
        actorUid: req.authUser?.uid || ADMIN_EMAIL,
        actorRole: 'admin',
        reason: reason || 'Admin revoked and refunded subscription',
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Refund failed.' });
        return;
      }
      res.json({
        ok: true,
        transaction: result.transaction,
        overview: getAdminPremiumOverview(),
      });
    }
  );

  // -------------------------------------------------------------------------
  // Self-Healing & Autonomous Diagnostics Endpoints
  // -------------------------------------------------------------------------
  app.post(
    '/api/diagnostics/report',
    createRateLimiter(20, 60_000),
    (req: Request, res: Response) => {
      const body = req.body as { source?: unknown; issues?: unknown };
      if (!body || !Array.isArray(body.issues)) {
        res.status(400).json({ error: 'issues array is required.' });
        return;
      }
      if (body.issues.length === 0) {
        res.json({ ok: true, accepted: 0 });
        return;
      }
      const { accepted } = upsertDiagnosticIssues(
        body.issues.slice(0, 15) as Parameters<typeof upsertDiagnosticIssues>[0],
        'client'
      );
      res.status(202).json({ ok: true, accepted });
    }
  );

  app.get(
    '/api/admin/diagnostics/overview',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const mem = process.memoryUsage();
      const firebaseProjectConfigured = Boolean(
        process.env.FIREBASE_PROJECT_ID ||
          process.env.VITE_FIREBASE_PROJECT_ID ||
          fs.existsSync(path.resolve(process.cwd(), 'firebase-applet-config.json'))
      );
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(
        getAdminDiagnosticsOverview({
          wsConnectedClients: wss.clients.size,
          uptimeSec: Math.round(process.uptime()),
          rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
          heapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
          heapTotalMb: Math.round((mem.heapTotal / (1024 * 1024)) * 10) / 10,
          firebaseProjectConfigured,
        })
      );
    }
  );

  app.post(
    '/api/admin/diagnostics/issues/:fingerprint/resolve',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const fingerprint = decodeURIComponent(String(req.params.fingerprint || ''));
      const ok = resolveDiagnosticIssueByFingerprint(
        fingerprint,
        req.authUser?.uid || ADMIN_EMAIL
      );
      if (!ok) {
        res.status(404).json({ error: 'Diagnostic issue not found.' });
        return;
      }
      res.json({ ok: true, fingerprint });
    }
  );

  app.post(
    '/api/admin/diagnostics/safe-repair',
    createRateLimiter(10, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const result = runSafeDiagnosticMaintenance(req.authUser?.uid || ADMIN_EMAIL);
      res.json({ ok: true, ...result });
    }
  );

  app.post(
    '/api/reports/impersonation',
    requireFirebaseAuth,
    createRateLimiter(10, 60_000),
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const targetUid =
        typeof req.body?.targetUid === 'string' ? req.body.targetUid.trim().slice(0, 128) : undefined;
      const targetHandle = String(req.body?.targetHandle || req.body?.targetId || '')
        .trim()
        .slice(0, 80);
      if (!targetUid && !targetHandle) {
        res.status(400).json({ error: 'A target handle or account UID is required.' });
        return;
      }
      const reporterAcct = getUserAccountByUid(uid);
      const reason = String(
        req.body?.reason || 'Impersonation of Vybe Connect, admin, or support'
      )
        .trim()
        .slice(0, 180);
      const notes =
        typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 240) : undefined;
      const result = submitImpersonationReport({
        reporterUid: uid,
        reporterHandle:
          reporterAcct?.handle ||
          (req.authUser?.email ? `@${req.authUser.email.split('@')[0]}` : `@user_${uid.slice(0, 6)}`),
        targetUid,
        targetHandle,
        reason,
        notes,
      });
      res.status(201).json({
        ok: true,
        report: result.report,
        assessment: result.assessment,
      });
    }
  );

  app.get(
    '/api/admin/impersonation/overview',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      res.json(getAdminImpersonationOverview());
    }
  );

  app.post(
    '/api/admin/impersonation/review',
    createRateLimiter(30, 60_000),
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdmin(req.authUser)) {
        res.status(403).json({ error: 'Admin privileges required.' });
        return;
      }
      const targetUid = String(req.body?.targetUid || '').trim();
      const action = String(req.body?.action || '').trim();
      if (!targetUid || !['dismiss', 'flag', 'suspend', 'restore'].includes(action)) {
        res.status(400).json({ error: 'Valid targetUid and action (dismiss, flag, suspend, restore) required.' });
        return;
      }
      const result = reviewImpersonationAccount({
        targetUid,
        action: action as 'dismiss' | 'flag' | 'suspend' | 'restore',
        actorUid: req.authUser?.uid || ADMIN_EMAIL,
        actorHandle: req.authUser?.email
          ? `@${req.authUser.email.split('@')[0]}`
          : '@vybeconnect01',
        notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        account: result.account,
        overview: result.overview,
      });
    }
  );

  // Guarantee /api/* routes always return JSON (never fall through to Vite SPA or HTML error pages)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.originalUrl.startsWith('/api/')) {
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      if (status >= 500) {
        console.error(`[API Error] ${req.method} ${req.originalUrl}:`, err);
      }
      const message =
        status >= 500 && process.env.NODE_ENV === 'production'
          ? 'Unexpected server error. Please try again.'
          : err instanceof Error && err.message
          ? err.message
          : 'Unexpected API request error.';
      res.status(status).json({ success: false, error: message });
      return;
    }
    next(err);
  });

  // Vite dev middleware or static production serving
  if (!options?.skipStatic) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const hmrDisabled = process.env.DISABLE_HMR === 'true';
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: hmrDisabled ? false : true,
          ws: { server, path: '/vite-hmr' },
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(__dirname, 'dist');
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        const reqPath = req.path || '/';
        if (
          reqPath.startsWith('/api/') ||
          reqPath.startsWith('/uploads/') ||
          reqPath === '/ws' ||
          reqPath.startsWith('/ws/') ||
          /\.[a-z0-9]{2,8}$/i.test(reqPath)
        ) {
          res.status(404).end();
          return;
        }
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  await new Promise<void>((resolve) => {
    server.listen(PORT, options?.host ?? '0.0.0.0', () => {
      console.log(`VYBE CONNECT server running on http://0.0.0.0:${PORT}`);
      resolve();
    });
  });

  let closePromise: Promise<void> | null = null;
  const close = (): Promise<void> => {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      clearInterval(presenceReaperTimer);
      clearInterval(payoutSchedulerTimer);

      // Notify and close active WebSocket clients cleanly
      for (const client of wss.clients) {
        try {
          if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
            client.close(1001, 'Server shutting down');
          }
        } catch {
          // ignore per-client close error
        }
      }

      const wsClosed = new Promise<void>((resolve) => {
        try {
          wss.close(() => resolve());
        } catch {
          resolve();
        }
      });

      // Stop accepting new HTTP connections and drop idle keep-alive sockets immediately
      const httpClosed = new Promise<void>((resolve) => {
        if (!server.listening) {
          resolve();
          return;
        }
        const forceTimer = setTimeout(() => {
          try {
            server.closeAllConnections?.();
          } catch {
            // ignore
          }
          resolve();
        }, 5000);
        forceTimer.unref?.();
        server.close(() => {
          clearTimeout(forceTimer);
          resolve();
        });
        try {
          server.closeIdleConnections?.();
        } catch {
          // ignore if unsupported
        }
      });

      await Promise.allSettled([wsClosed, httpClosed]);
      closeSqlDb();
    })();
    return closePromise;
  };

  return {
    app,
    server,
    wss,
    close,
  };
}

if (process.env.VYBE_NO_AUTO_START !== '1') {
  let activeHandle: Awaited<ReturnType<typeof startServer>> | null = null;
  let shutdownStarted = false;

  const performGracefulShutdown = (reason: string, exitCode: number) => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    console.log(`[Shutdown] Initiating graceful shutdown (${reason})...`);

    const hardExitTimer = setTimeout(() => {
      console.error(`[Shutdown] Timed out waiting for clean exit (${reason}); forcing exit ${exitCode}.`);
      process.exit(exitCode);
    }, 10_000);
    hardExitTimer.unref?.();

    const closeTask = activeHandle ? activeHandle.close() : Promise.resolve().then(() => { closeSqlDb(); });
    closeTask
      .then(() => {
        clearTimeout(hardExitTimer);
        console.log(`[Shutdown] Clean shutdown complete (${reason}).`);
        process.exit(exitCode);
      })
      .catch((err) => {
        clearTimeout(hardExitTimer);
        console.error(`[Shutdown] Error during shutdown (${reason}):`, err);
        process.exit(1);
      });
  };

  process.once('SIGTERM', () => performGracefulShutdown('SIGTERM', 0));
  process.once('SIGINT', () => performGracefulShutdown('SIGINT', 0));
  process.once('unhandledRejection', (reason) => {
    console.error('[Fatal] Unhandled promise rejection:', reason);
    performGracefulShutdown('unhandledRejection', 1);
  });
  process.once('uncaughtException', (err) => {
    console.error('[Fatal] Uncaught exception:', err);
    performGracefulShutdown('uncaughtException', 1);
  });

  startServer()
    .then((handle) => {
      activeHandle = handle;
    })
    .catch((err) => {
      console.error('Failed to start VYBE CONNECT server:', err);
      closeSqlDb();
      process.exit(1);
    });
}
