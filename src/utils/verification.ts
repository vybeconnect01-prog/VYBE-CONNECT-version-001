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
 * Personal/creator accounts NEVER display the blue verified tick.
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
  if (params.isOfficialAccount === true) {
    // Only trust isOfficialAccount when backed by UID or if UID isn't a personal user claiming it
    const uid = typeof params.uid === 'string' ? params.uid.trim() : '';
    if (!uid || isOfficialVybeAccount({ uid, email: params.email, emailVerified: params.emailVerified, officialUid: params.officialUid })) {
      return true;
    }
  }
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
