export const OFFICIAL_VYBE_UID = 'official-vybeconnect01';
export const OFFICIAL_VYBE_NAME = 'Vybe Connect';
export const OFFICIAL_VYBE_HANDLE = '@vybeconnect01';
export const OFFICIAL_VYBE_EMAIL = 'vybeconnect01@gmail.com';

export const RESERVED_OFFICIAL_HANDLES = new Set([
  '@vybeconnect01',
  '@vybeconnect',
]);

let runtimeOfficialVybeUid: string = OFFICIAL_VYBE_UID;

export function setRuntimeOfficialVybeUid(uid: string | null | undefined): void {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  if (clean) runtimeOfficialVybeUid = clean;
}

export function getRuntimeOfficialVybeUid(): string {
  return runtimeOfficialVybeUid;
}

/**
 * Determines whether an account is the designated official Vybe Connect account.
 * Strictly relies on unique Firebase Auth UID or verified official email — NEVER on
 * editable display names or usernames/handles so impersonation cannot grant verification.
 */
export function isOfficialVybeAccount(params: {
  uid?: string | null;
  handle?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  officialUid?: string | null;
}): boolean {
  const uid = typeof params.uid === 'string' ? params.uid.trim() : '';
  const officialUid =
    (typeof params.officialUid === 'string' ? params.officialUid.trim() : '') ||
    runtimeOfficialVybeUid;
  if (uid && (uid === OFFICIAL_VYBE_UID || (officialUid && uid === officialUid))) {
    return true;
  }
  const email = typeof params.email === 'string' ? params.email.trim().toLowerCase() : '';
  if (params.emailVerified === true && email === OFFICIAL_VYBE_EMAIL) {
    return true;
  }
  return false;
}

/**
 * Strictly restricts the blue verified tick EXCLUSIVELY to the official Vybe Connect
 * (@vybeconnect01) account identified by permanent Firebase Auth UID or verified official email.
 * NEVER trusts client-supplied `verified` or `isOfficialAccount` flags without matching identity.
 */
export function isAccountVerified(params: {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  verified?: boolean | null;
  isOfficialAccount?: boolean | null;
  officialUid?: string | null;
  verifiedUids?: ReadonlySet<string> | null;
}): boolean {
  return isOfficialVybeAccount({
    uid: params.uid,
    email: params.email,
    emailVerified: params.emailVerified,
    officialUid: params.officialUid,
  });
}

export function isReservedOfficialHandle(rawHandle: string): boolean {
  const cleaned = String(rawHandle || '').trim().replace(/^@+/, '').toLowerCase();
  if (!cleaned) return false;
  return RESERVED_OFFICIAL_HANDLES.has(`@${cleaned}`);
}

export type ImpersonationRiskLevel = 'none' | 'low' | 'medium' | 'high';

export interface ImpersonationAssessment {
  suspicious: boolean;
  riskLevel: ImpersonationRiskLevel;
  reasons: string[];
}

function normalizeLookalikeText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/[@._\-\s]+/g, ' ')
    .trim();
}

const HIGH_RISK_HANDLE_PATTERNS: Array<[RegExp, string]> = [
  [/^vybe\s*connect(\s*\d+)?$/, 'Handle mimics official @vybeconnect01 identity'],
  [/^official\s*vybe/, 'Handle claims official Vybe status'],
  [/^vybe\s*(official|hq|verified|team|admin|support|help|mod|moderator|security|payments?)/, 'Handle impersonates official Vybe staff or support'],
  [/^vybe\s*connect\s*(support|admin|help|official|team|care|payments?|hq)/, 'Handle impersonates Vybe Connect platform staff'],
];

const HIGH_RISK_NAME_PATTERNS: Array<[RegExp, string]> = [
  [/\bofficial\s+vybe(\s+connect)?\b/, 'Display name claims Official Vybe identity'],
  [/\bvybe(\s+connect)?\s+(official|hq|verified|team|admin|administrator|support|helpdesk|help\s*desk|customer\s*care|moderator|security|payments?|representative|rep)\b/, 'Display name impersonates official admin, support, or representative'],
  [/\bplatform\s+(admin|support|owner|moderator)\b/, 'Display name claims official platform authority'],
];

const MEDIUM_RISK_EXACT_NAME_RE = /^vybe\s*connect$/;

const BIO_IMPERSONATION_RE =
  /\b(official\s+(vybe|support|admin)|vybe\s+connect\s+(support|admin|staff|representative)|dm\s+for\s+(verification|refund|support))\b/;

/**
 * Flags accounts that may be impersonating Vybe Connect, admins, or support staff.
 * Strictly NEVER marks the genuine official account as suspicious, and never triggers
 * automatic deletion — assessments are strictly for human admin investigation.
 */
export function detectImpersonationRisk(params: {
  uid?: string | null;
  handle?: string | null;
  displayName?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  bio?: string | null;
  officialUid?: string | null;
}): ImpersonationAssessment {
  if (
    isOfficialVybeAccount({
      uid: params.uid,
      email: params.email,
      emailVerified: params.emailVerified,
      officialUid: params.officialUid,
    })
  ) {
    return { suspicious: false, riskLevel: 'none', reasons: [] };
  }

  const reasons: string[] = [];
  let score = 0;

  const normHandle = normalizeLookalikeText(params.handle || '');
  const normName = normalizeLookalikeText(params.displayName || '');
  const normBio = normalizeLookalikeText(params.bio || '');

  if (normHandle && isReservedOfficialHandle(params.handle || '')) {
    reasons.push('Uses reserved official handle');
    score += 3;
  } else if (normHandle) {
    for (const [re, reason] of HIGH_RISK_HANDLE_PATTERNS) {
      if (re.test(normHandle)) {
        reasons.push(reason);
        score += 3;
        break;
      }
    }
  }

  if (normName) {
    if (MEDIUM_RISK_EXACT_NAME_RE.test(normName)) {
      reasons.push('Display name duplicates official "Vybe Connect" name');
      score += 2;
    }
    for (const [re, reason] of HIGH_RISK_NAME_PATTERNS) {
      if (re.test(normName)) {
        reasons.push(reason);
        score += 3;
        break;
      }
    }
  }

  if (normBio && BIO_IMPERSONATION_RE.test(normBio)) {
    reasons.push('Bio claims official support, admin, or verification authority');
    score += 2;
  }

  // Soft signal only when both handle and name use "vybe" without official phrases
  if (score === 0 && (/\bvybe\s*connect\b/.test(normHandle) || /\bvybe\s*connect\b/.test(normName))) {
    reasons.push('Contains "Vybe Connect" wording — review manually (do not auto-delete)');
    score += 1;
  }

  const riskLevel: ImpersonationRiskLevel =
    score >= 3 ? 'high' : score === 2 ? 'medium' : score === 1 ? 'low' : 'none';

  return {
    suspicious: riskLevel !== 'none',
    riskLevel,
    reasons,
  };
}
