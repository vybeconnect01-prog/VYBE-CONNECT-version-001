import crypto from 'crypto';
import { getSqlDb, runInSqlTransaction } from './sqlDb';

type SqlRow = Record<string, unknown>;

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  '10minutemail.com',
  'guerrillamail.com',
  'tempmail.com',
  'throwawaymail.com',
  'yopmail.com',
  'sharklasers.com',
  'trashmail.com',
  'temp-mail.org',
  'fakeinbox.com',
  'dispostable.com',
  'getnada.com',
]);

const CHALLENGE_PEPPER =
  process.env.VYBE_ENCRYPTION_KEY?.trim() ||
  process.env.BIOMETRIC_PROOF_SECRET?.trim() ||
  'vybe-anti-bot-challenge-v1';

const SINGLE_SIGNAL_CHALLENGE_THRESHOLD = 25;
const ADMIN_FLAG_THRESHOLD = 60;
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const CHALLENGE_MAX_ATTEMPTS = 5;

function asStr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function hashIpAddress(rawIp?: string): string {
  const clean = String(rawIp || 'unknown').trim().toLowerCase();
  return crypto
    .createHash('sha256')
    .update(`vybe_ip_v1:${CHALLENGE_PEPPER}:${clean}`)
    .digest('hex')
    .slice(0, 32);
}

export function sanitizeDeviceId(rawDeviceId?: string): string {
  const clean = String(rawDeviceId || '').trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 96);
  return clean;
}

function hashChallengeAnswer(challengeId: string, answer: string): string {
  return crypto
    .createHash('sha256')
    .update(`vybe_chal_v1:${CHALLENGE_PEPPER}:${challengeId}:${answer.trim().toLowerCase()}`)
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

function extractEmailDomain(email?: string): string {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at < 0) return '';
  return clean.slice(at + 1);
}

export function isDisposableEmail(email?: string): boolean {
  const domain = extractEmailDomain(email);
  return Boolean(domain && DISPOSABLE_EMAIL_DOMAINS.has(domain));
}

export interface VerificationChallengePayload {
  id: string;
  kind: 'math';
  prompt: string;
  expiresAt: string;
}

export interface AccountSecurityState {
  uid: string;
  riskScore: number;
  reviewStatus: 'clear' | 'challenged' | 'flagged' | 'suspended';
  challengeRequired: boolean;
  flaggedReasons: string[];
  lastReviewedBy?: string;
  lastReviewedAt?: string;
  updatedAt: string;
}

export function getAccountSecurityState(uid: string): AccountSecurityState {
  const db = getSqlDb();
  const row = db
    .prepare('SELECT * FROM account_security_state WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  if (!row) {
    return {
      uid,
      riskScore: 0,
      reviewStatus: 'clear',
      challengeRequired: false,
      flaggedReasons: [],
      updatedAt: new Date().toISOString(),
    };
  }
  let flaggedReasons: string[] = [];
  try {
    const parsed = JSON.parse(asStr(row.flagged_reasons_json, '[]'));
    if (Array.isArray(parsed)) {
      flaggedReasons = parsed.map((x) => String(x)).filter(Boolean).slice(0, 20);
    }
  } catch {
    flaggedReasons = [];
  }
  const rawStatus = asStr(row.review_status, 'clear');
  const reviewStatus: AccountSecurityState['reviewStatus'] =
    rawStatus === 'challenged' || rawStatus === 'flagged' || rawStatus === 'suspended'
      ? rawStatus
      : 'clear';
  return {
    uid,
    riskScore: asNum(row.risk_score, 0),
    reviewStatus,
    challengeRequired: Boolean(asNum(row.challenge_required, 0)),
    flaggedReasons,
    lastReviewedBy: typeof row.last_reviewed_by === 'string' ? row.last_reviewed_by : undefined,
    lastReviewedAt: typeof row.last_reviewed_at === 'string' ? row.last_reviewed_at : undefined,
    updatedAt: asStr(row.updated_at, new Date().toISOString()),
  };
}

export function isAccountSuspended(uid: string): boolean {
  if (!uid) return false;
  const db = getSqlDb();
  const row = db
    .prepare('SELECT account_status FROM user_accounts WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  if (row && asStr(row.account_status) === 'suspended') {
    return true;
  }
  const sec = db
    .prepare('SELECT review_status FROM account_security_state WHERE uid = ? LIMIT 1')
    .get(uid) as SqlRow | undefined;
  return Boolean(sec && asStr(sec.review_status) === 'suspended');
}

export function recordBotRiskSignal(params: {
  uid?: string;
  deviceId?: string;
  ipHash?: string;
  eventType: string;
  riskDelta: number;
  severity: 'low' | 'medium' | 'high';
  detail: string;
  requireChallenge?: boolean;
}): AccountSecurityState | null {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const nowIso = new Date().toISOString();
    const eventId = `bre_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const cleanDevice = sanitizeDeviceId(params.deviceId);
    const cleanIpHash = String(params.ipHash || '').slice(0, 64);

    db.prepare(
      `INSERT INTO bot_risk_events (id, uid, device_id, ip_hash, event_type, risk_delta, severity, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      eventId,
      params.uid || null,
      cleanDevice || null,
      cleanIpHash || null,
      params.eventType.slice(0, 64),
      Math.max(0, Math.min(100, Math.round(params.riskDelta))),
      params.severity,
      params.detail.slice(0, 300),
      nowIso
    );

    if (!params.uid) return null;

    const current = getAccountSecurityState(params.uid);
    const nextRiskScore = Math.min(200, current.riskScore + Math.max(0, Math.round(params.riskDelta)));
    const nextReasons = Array.from(new Set([...current.flaggedReasons, params.eventType])).slice(-15);
    // CRITICAL SINGLE-SIGNAL POLICY:
    // Never automatically suspend/ban an account from automated risk signals.
    // Escalate via human verification challenge and flag for admin review.
    let nextStatus: AccountSecurityState['reviewStatus'] = current.reviewStatus;
    let nextChallenge = current.challengeRequired;
    if (nextStatus !== 'suspended') {
      if (params.requireChallenge || nextRiskScore >= SINGLE_SIGNAL_CHALLENGE_THRESHOLD) {
        nextChallenge = true;
        if (nextStatus === 'clear') {
          nextStatus = 'challenged';
        }
      }
      if (nextRiskScore >= ADMIN_FLAG_THRESHOLD) {
        nextStatus = 'flagged';
      }
    }

    db.prepare(
      `INSERT INTO account_security_state (
         uid, risk_score, review_status, challenge_required, flagged_reasons_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         risk_score = excluded.risk_score,
         review_status = excluded.review_status,
         challenge_required = excluded.challenge_required,
         flagged_reasons_json = excluded.flagged_reasons_json,
         updated_at = excluded.updated_at`
    ).run(
      params.uid,
      nextRiskScore,
      nextStatus,
      nextChallenge ? 1 : 0,
      JSON.stringify(nextReasons),
      nowIso
    );

    return getAccountSecurityState(params.uid);
  });
}

export function issueVerificationChallenge(params: {
  uid?: string;
  deviceId?: string;
  ipHash?: string;
}): VerificationChallengePayload {
  const db = getSqlDb();
  const id = `chal_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const a = 3 + crypto.randomInt(15);
  const b = 2 + crypto.randomInt(12);
  const useAdd = crypto.randomInt(2) === 0;
  const answer = String(useAdd ? a + b : a + b + 1);
  const prompt = useAdd
    ? `Quick human check: What is ${a} + ${b}?`
    : `Quick human check: What is ${a} + ${b} + 1?`;
  const answerHash = hashChallengeAnswer(id, answer);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS).toISOString();

  db.prepare(
    `INSERT INTO verification_challenges (
       id, uid, device_id, ip_hash, kind, prompt, answer_hash, status, attempts, expires_at, created_at
     ) VALUES (?, ?, ?, ?, 'math', ?, ?, 'pending', 0, ?, ?)`
  ).run(
    id,
    params.uid || null,
    sanitizeDeviceId(params.deviceId) || null,
    String(params.ipHash || '').slice(0, 64) || null,
    prompt,
    answerHash,
    expiresAt,
    now.toISOString()
  );

  return { id, kind: 'math', prompt, expiresAt };
}

export function verifyChallengeAnswer(params: {
  challengeId: string;
  answer: string;
  uid?: string;
  deviceId?: string;
}): { ok: boolean; error?: string; attemptsRemaining?: number } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const row = db
      .prepare('SELECT * FROM verification_challenges WHERE id = ? LIMIT 1')
      .get(params.challengeId) as SqlRow | undefined;
    if (!row) {
      return { ok: false, error: 'Verification challenge not found. Request a new one.' };
    }
    const status = asStr(row.status);
    if (status === 'passed') {
      return { ok: false, error: 'This verification challenge was already used.' };
    }
    if (status !== 'pending') {
      return { ok: false, error: 'This verification challenge is no longer valid. Request a new one.' };
    }
    const expiresAtMs = Date.parse(asStr(row.expires_at));
    if (!Number.isFinite(expiresAtMs) || Date.now() > expiresAtMs) {
      db.prepare("UPDATE verification_challenges SET status = 'expired' WHERE id = ?").run(
        params.challengeId
      );
      return { ok: false, error: 'Verification challenge expired. Please try again.' };
    }

    const rowUid = typeof row.uid === 'string' && row.uid ? row.uid : undefined;
    if (rowUid && params.uid && rowUid !== params.uid) {
      return { ok: false, error: 'Verification challenge does not belong to this session.' };
    }

    const attempts = asNum(row.attempts, 0) + 1;
    const expectedHash = asStr(row.answer_hash);
    const providedHash = hashChallengeAnswer(params.challengeId, String(params.answer || ''));
    if (!timingSafeHexEqual(expectedHash, providedHash)) {
      const nextStatus = attempts >= CHALLENGE_MAX_ATTEMPTS ? 'failed' : 'pending';
      db.prepare(
        'UPDATE verification_challenges SET attempts = ?, status = ? WHERE id = ?'
      ).run(attempts, nextStatus, params.challengeId);
      return {
        ok: false,
        error:
          nextStatus === 'failed'
            ? 'Too many incorrect answers. Request a fresh verification challenge.'
            : 'Incorrect answer. Please try again.',
        attemptsRemaining: Math.max(0, CHALLENGE_MAX_ATTEMPTS - attempts),
      };
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      "UPDATE verification_challenges SET attempts = ?, status = 'passed' WHERE id = ?"
    ).run(attempts, params.challengeId);

    const targetUid = params.uid || rowUid;
    if (targetUid) {
      const current = getAccountSecurityState(targetUid);
      const reducedRisk = Math.max(0, current.riskScore - 25);
      const nextReviewStatus: AccountSecurityState['reviewStatus'] =
        current.reviewStatus === 'suspended'
          ? 'suspended'
          : current.reviewStatus === 'flagged' && reducedRisk >= ADMIN_FLAG_THRESHOLD
          ? 'flagged'
          : 'clear';
      db.prepare(
        `INSERT INTO account_security_state (
           uid, risk_score, review_status, challenge_required, flagged_reasons_json, updated_at
         ) VALUES (?, ?, ?, 0, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           risk_score = excluded.risk_score,
           review_status = excluded.review_status,
           challenge_required = 0,
           flagged_reasons_json = excluded.flagged_reasons_json,
           updated_at = excluded.updated_at`
      ).run(targetUid, reducedRisk, nextReviewStatus, JSON.stringify(current.flaggedReasons), nowIso);
    }

    return { ok: true };
  });
}

export function checkHasRecentPassedChallenge(params: {
  uid?: string;
  deviceId?: string;
  maxAgeMs?: number;
}): boolean {
  const db = getSqlDb();
  const cutoffIso = new Date(Date.now() - (params.maxAgeMs ?? 15 * 60 * 1000)).toISOString();
  const cleanDevice = sanitizeDeviceId(params.deviceId);
  if (params.uid) {
    const row = db
      .prepare(
        "SELECT id FROM verification_challenges WHERE uid = ? AND status = 'passed' AND created_at >= ? LIMIT 1"
      )
      .get(params.uid, cutoffIso) as SqlRow | undefined;
    if (row) return true;
  }
  if (cleanDevice) {
    const row = db
      .prepare(
        "SELECT id FROM verification_challenges WHERE device_id = ? AND status = 'passed' AND created_at >= ? LIMIT 1"
      )
      .get(cleanDevice, cutoffIso) as SqlRow | undefined;
    if (row) return true;
  }
  return false;
}

export function assessRegistrationAttempt(params: {
  email?: string;
  deviceId?: string;
  ipHash: string;
}): {
  allowed: boolean;
  challengeRequired: boolean;
  reasons: string[];
  challenge?: VerificationChallengePayload;
} {
  const db = getSqlDb();
  const reasons: string[] = [];
  const cleanDevice = sanitizeDeviceId(params.deviceId);
  const windowIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const shortWindowIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  if (isDisposableEmail(params.email)) {
    reasons.push('disposable_email_domain');
  }

  let deviceCount = 0;
  if (cleanDevice) {
    const devRow = db
      .prepare(
        "SELECT COUNT(DISTINCT uid) AS cnt FROM device_registrations WHERE device_id = ? AND event_type = 'register' AND created_at >= ?"
      )
      .get(cleanDevice, windowIso) as SqlRow | undefined;
    deviceCount = asNum(devRow?.cnt, 0);
    if (deviceCount >= 2) {
      reasons.push('device_registration_velocity');
    }
  }

  const ipRow = db
    .prepare(
      "SELECT COUNT(DISTINCT uid) AS cnt FROM device_registrations WHERE ip_hash = ? AND event_type = 'register' AND created_at >= ?"
    )
    .get(params.ipHash, shortWindowIso) as SqlRow | undefined;
  const ipCount = asNum(ipRow?.cnt, 0);
  if (ipCount >= 3) {
    reasons.push('ip_registration_velocity');
  }

  const passedRecently = checkHasRecentPassedChallenge({ deviceId: cleanDevice });
  const needsChallenge = reasons.length > 0 && !passedRecently;

  if (reasons.length > 0) {
    recordBotRiskSignal({
      deviceId: cleanDevice,
      ipHash: params.ipHash,
      eventType: 'registration_risk_signal',
      riskDelta: reasons.length * 15,
      severity: reasons.length >= 2 ? 'high' : 'medium',
      detail: `Registration check triggered: ${reasons.join(', ')} (device=${deviceCount}, ip=${ipCount})`,
    });
  }

  if (needsChallenge) {
    return {
      allowed: false,
      challengeRequired: true,
      reasons,
      challenge: issueVerificationChallenge({ deviceId: cleanDevice, ipHash: params.ipHash }),
    };
  }

  return { allowed: true, challengeRequired: false, reasons };
}

export function recordAuthLifecycleEvent(params: {
  uid: string;
  email?: string;
  deviceId?: string;
  ipHash: string;
  eventType: 'register' | 'login';
}): { suspicious: boolean; reasons: string[]; challenge?: VerificationChallengePayload } {
  const db = getSqlDb();
  const nowIso = new Date().toISOString();
  const cleanDevice = sanitizeDeviceId(params.deviceId);
  const emailDomain = extractEmailDomain(params.email);

  db.prepare(
    `INSERT INTO device_registrations (id, uid, device_id, ip_hash, email_domain, event_type, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `dreg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    params.uid,
    cleanDevice,
    params.ipHash,
    emailDomain,
    params.eventType,
    nowIso
  );

  const reasons: string[] = [];
  if (params.eventType === 'register') {
    const windowIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    if (isDisposableEmail(params.email)) {
      reasons.push('disposable_email_domain');
    }
    if (cleanDevice) {
      const devCnt = asNum(
        (
          db
            .prepare(
              "SELECT COUNT(DISTINCT uid) AS cnt FROM device_registrations WHERE device_id = ? AND event_type = 'register' AND created_at >= ?"
            )
            .get(cleanDevice, windowIso) as SqlRow | undefined
        )?.cnt,
        0
      );
      if (devCnt >= 3) {
        reasons.push('multi_account_same_device');
      }
    }
    const ipCnt = asNum(
      (
        db
          .prepare(
            "SELECT COUNT(DISTINCT uid) AS cnt FROM device_registrations WHERE ip_hash = ? AND event_type = 'register' AND created_at >= ?"
          )
          .get(params.ipHash, windowIso) as SqlRow | undefined
      )?.cnt,
      0
    );
    if (ipCnt >= 5) {
      reasons.push('multi_account_same_ip');
    }
  } else {
    const hourIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const loginCnt = asNum(
      (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM device_registrations WHERE uid = ? AND event_type = 'login' AND created_at >= ?"
          )
          .get(params.uid, hourIso) as SqlRow | undefined
      )?.cnt,
      0
    );
    if (loginCnt >= 10) {
      reasons.push('rapid_login_velocity');
    }
    if (cleanDevice) {
      const distinctAccounts = asNum(
        (
          db
            .prepare(
              "SELECT COUNT(DISTINCT uid) AS cnt FROM device_registrations WHERE device_id = ? AND event_type = 'login' AND created_at >= ?"
            )
            .get(cleanDevice, hourIso) as SqlRow | undefined
        )?.cnt,
        0
      );
      if (distinctAccounts >= 4) {
        reasons.push('shared_device_account_switching');
      }
    }
  }

  if (reasons.length > 0) {
    const sec = recordBotRiskSignal({
      uid: params.uid,
      deviceId: cleanDevice,
      ipHash: params.ipHash,
      eventType: reasons[0],
      riskDelta: reasons.length * 15,
      severity: reasons.length >= 2 ? 'high' : 'medium',
      detail: `${params.eventType} anomaly: ${reasons.join(', ')}`,
    });
    const challenge = sec?.challengeRequired
      ? issueVerificationChallenge({ uid: params.uid, deviceId: cleanDevice, ipHash: params.ipHash })
      : undefined;
    return { suspicious: true, reasons, challenge };
  }

  return { suspicious: false, reasons: [] };
}

export interface InteractionRiskResult {
  allowed: boolean;
  code?: 'ACCOUNT_SUSPENDED' | 'HUMAN_CHALLENGE_REQUIRED';
  error?: string;
  challenge?: VerificationChallengePayload;
}

export function checkAndScoreInteractionRisk(params: {
  uid: string;
  action: 'like' | 'view' | 'comment' | 'repost' | 'follow' | 'message' | 'sound_use';
  deviceId?: string;
  ipHash: string;
  commentText?: string;
}): InteractionRiskResult {
  if (isAccountSuspended(params.uid)) {
    return {
      allowed: false,
      code: 'ACCOUNT_SUSPENDED',
      error: 'Your account is currently suspended pending safety review.',
    };
  }

  const db = getSqlDb();
  const state = getAccountSecurityState(params.uid);
  if (state.challengeRequired && params.action !== 'view') {
    return {
      allowed: false,
      code: 'HUMAN_CHALLENGE_REQUIRED',
      error: 'Please complete the quick human verification check to continue.',
      challenge: issueVerificationChallenge({
        uid: params.uid,
        deviceId: params.deviceId,
        ipHash: params.ipHash,
      }),
    };
  }

  const shortWindowIso = new Date(Date.now() - 60 * 1000).toISOString();
  let triggeredReason = '';
  let detail = '';

  if (params.action === 'like') {
    const cnt = asNum(
      (
        db
          .prepare('SELECT COUNT(*) AS cnt FROM post_likes WHERE uid = ? AND created_at >= ?')
          .get(params.uid, shortWindowIso) as SqlRow | undefined
      )?.cnt,
      0
    );
    if (cnt >= 25) {
      triggeredReason = 'automated_like_burst';
      detail = `${cnt} likes in 60s`;
    }
  } else if (params.action === 'follow') {
    const cnt = asNum(
      (
        db
          .prepare('SELECT COUNT(*) AS cnt FROM follows WHERE follower_uid = ? AND created_at >= ?')
          .get(params.uid, shortWindowIso) as SqlRow | undefined
      )?.cnt,
      0
    );
    if (cnt >= 15) {
      triggeredReason = 'automated_follow_burst';
      detail = `${cnt} follows in 60s`;
    }
  } else if (params.action === 'comment') {
    const recentComments = db
      .prepare('SELECT text FROM post_comments WHERE author_uid = ? AND created_at >= ? LIMIT 20')
      .all(params.uid, shortWindowIso) as SqlRow[];
    if (recentComments.length >= 10) {
      triggeredReason = 'automated_comment_burst';
      detail = `${recentComments.length} comments in 60s`;
    } else if (params.commentText) {
      const normText = params.commentText.trim().toLowerCase();
      const dupCount = recentComments.filter(
        (c) => asStr(c.text).trim().toLowerCase() === normText
      ).length;
      if (dupCount >= 2) {
        triggeredReason = 'duplicate_comment_spam';
        detail = `Repeated identical comment (${dupCount + 1}x in 60s)`;
      }
    }
  }

  if (triggeredReason) {
    // Score risk & require human verification challenge (never auto-ban from single signal)
    recordBotRiskSignal({
      uid: params.uid,
      deviceId: params.deviceId,
      ipHash: params.ipHash,
      eventType: triggeredReason,
      riskDelta: 30,
      severity: 'medium',
      detail,
      requireChallenge: true,
    });
    return {
      allowed: false,
      code: 'HUMAN_CHALLENGE_REQUIRED',
      error: 'Unusual activity detected. Complete a quick human verification to continue.',
      challenge: issueVerificationChallenge({
        uid: params.uid,
        deviceId: params.deviceId,
        ipHash: params.ipHash,
      }),
    };
  }

  return { allowed: true };
}

export function getAntiBotAdminOverview() {
  const db = getSqlDb();
  const count = (sql: string): number =>
    asNum((db.prepare(sql).get() as SqlRow | undefined)?.cnt, 0);

  const stats = {
    totalAccounts: count('SELECT COUNT(*) AS cnt FROM user_accounts'),
    activeAccounts: count("SELECT COUNT(*) AS cnt FROM user_accounts WHERE account_status = 'active'"),
    suspendedAccounts: count("SELECT COUNT(*) AS cnt FROM user_accounts WHERE account_status = 'suspended'"),
    challengedAccounts: count('SELECT COUNT(*) AS cnt FROM account_security_state WHERE challenge_required = 1'),
    flaggedAccounts: count("SELECT COUNT(*) AS cnt FROM account_security_state WHERE review_status = 'flagged'"),
    verifiedLikes: count('SELECT COUNT(*) AS cnt FROM post_likes'),
    qualifiedViews: count('SELECT COUNT(*) AS cnt FROM post_views WHERE qualified = 1'),
    totalViewRecords: count('SELECT COUNT(*) AS cnt FROM post_views'),
    verifiedFollows: count('SELECT COUNT(*) AS cnt FROM follows'),
    totalComments: count('SELECT COUNT(*) AS cnt FROM post_comments'),
    authenticatedComments: count("SELECT COUNT(*) AS cnt FROM post_comments WHERE author_uid != ''"),
    riskEventsLast24h: count(
      `SELECT COUNT(*) AS cnt FROM bot_risk_events WHERE created_at >= '${new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()}'`
    ),
  };

  const flaggedRows = db
    .prepare(
      `SELECT s.*, u.handle, u.display_name, u.account_status
       FROM account_security_state s
       LEFT JOIN user_accounts u ON u.uid = s.uid
       WHERE s.risk_score > 0 OR s.challenge_required = 1 OR s.review_status != 'clear'
       ORDER BY s.risk_score DESC, s.updated_at DESC
       LIMIT 100`
    )
    .all() as SqlRow[];

  const flaggedAccounts = flaggedRows.map((r) => {
    let reasons: string[] = [];
    try {
      const parsed = JSON.parse(asStr(r.flagged_reasons_json, '[]'));
      if (Array.isArray(parsed)) reasons = parsed.map(String);
    } catch {
      reasons = [];
    }
    return {
      uid: asStr(r.uid),
      handle: asStr(r.handle, `@user_${asStr(r.uid).slice(0, 6)}`),
      displayName: asStr(r.display_name, 'Member'),
      accountStatus: asStr(r.account_status, 'active'),
      riskScore: asNum(r.risk_score, 0),
      reviewStatus: asStr(r.review_status, 'clear'),
      challengeRequired: Boolean(asNum(r.challenge_required, 0)),
      flaggedReasons: reasons,
      lastReviewedBy: typeof r.last_reviewed_by === 'string' ? r.last_reviewed_by : undefined,
      lastReviewedAt: typeof r.last_reviewed_at === 'string' ? r.last_reviewed_at : undefined,
      updatedAt: asStr(r.updated_at),
    };
  });

  const eventRows = db
    .prepare(
      `SELECT e.*, u.handle
       FROM bot_risk_events e
       LEFT JOIN user_accounts u ON u.uid = e.uid
       ORDER BY e.created_at DESC
       LIMIT 100`
    )
    .all() as SqlRow[];

  const recentEvents = eventRows.map((r) => ({
    id: asStr(r.id),
    uid: typeof r.uid === 'string' ? r.uid : undefined,
    handle: typeof r.handle === 'string' ? r.handle : undefined,
    eventType: asStr(r.event_type),
    riskDelta: asNum(r.risk_delta, 0),
    severity: asStr(r.severity, 'low'),
    detail: asStr(r.detail),
    createdAt: asStr(r.created_at),
  }));

  return { stats, flaggedAccounts, recentEvents };
}

export function applyAdminAntiBotReview(params: {
  adminUid: string;
  targetUid: string;
  action: 'clear' | 'challenge' | 'flag' | 'suspend' | 'restore';
  reason?: string;
}): { ok: boolean; error?: string; state?: AccountSecurityState } {
  return runInSqlTransaction(() => {
    const db = getSqlDb();
    const userRow = db
      .prepare('SELECT uid, account_status FROM user_accounts WHERE uid = ? LIMIT 1')
      .get(params.targetUid) as SqlRow | undefined;
    if (!userRow) {
      return { ok: false, error: 'Target account not found.' };
    }
    const nowIso = new Date().toISOString();
    const current = getAccountSecurityState(params.targetUid);
    let nextRisk = current.riskScore;
    let nextStatus: AccountSecurityState['reviewStatus'] = current.reviewStatus;
    let nextChallenge = current.challengeRequired;
    let nextAccountStatus = asStr(userRow.account_status, 'active');

    if (params.action === 'clear') {
      nextRisk = 0;
      nextStatus = 'clear';
      nextChallenge = false;
      nextAccountStatus = 'active';
    } else if (params.action === 'challenge') {
      nextStatus = 'challenged';
      nextChallenge = true;
    } else if (params.action === 'flag') {
      nextStatus = 'flagged';
      nextChallenge = true;
    } else if (params.action === 'suspend') {
      nextStatus = 'suspended';
      nextChallenge = true;
      nextAccountStatus = 'suspended';
    } else if (params.action === 'restore') {
      nextStatus = 'clear';
      nextChallenge = false;
      nextRisk = Math.min(current.riskScore, 15);
      nextAccountStatus = 'active';
    }

    db.prepare(
      `INSERT INTO account_security_state (
         uid, risk_score, review_status, challenge_required, flagged_reasons_json,
         last_reviewed_by, last_reviewed_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         risk_score = excluded.risk_score,
         review_status = excluded.review_status,
         challenge_required = excluded.challenge_required,
         flagged_reasons_json = excluded.flagged_reasons_json,
         last_reviewed_by = excluded.last_reviewed_by,
         last_reviewed_at = excluded.last_reviewed_at,
         updated_at = excluded.updated_at`
    ).run(
      params.targetUid,
      nextRisk,
      nextStatus,
      nextChallenge ? 1 : 0,
      JSON.stringify(params.action === 'clear' ? [] : current.flaggedReasons),
      params.adminUid,
      nowIso,
      nowIso
    );

    db.prepare('UPDATE user_accounts SET account_status = ?, updated_at = ? WHERE uid = ?').run(
      nextAccountStatus,
      nowIso,
      params.targetUid
    );

    db.prepare(
      `INSERT INTO bot_risk_events (id, uid, device_id, ip_hash, event_type, risk_delta, severity, detail, created_at)
       VALUES (?, ?, NULL, NULL, ?, 0, 'low', ?, ?)`
    ).run(
      `bre_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      params.targetUid,
      `admin_review_${params.action}`,
      `Admin ${params.adminUid} applied '${params.action}'${params.reason ? `: ${params.reason.slice(0, 180)}` : ''}`,
      nowIso
    );

    return { ok: true, state: getAccountSecurityState(params.targetUid) };
  });
}
