import { OFFICIAL_VYBE_HANDLE, OFFICIAL_VYBE_UID, isOfficialVybeAccount } from './verification';
import { normalizeHandleValue } from './conversation';

/**
 * Legacy seeded/dummy accounts, handles, and thread IDs that must never appear
 * in Chat / Inbox or user discovery unless protected by genuine account ownership
 * (official @vybeconnect01, real verified email, or funded wallet/earnings).
 *
 * Uses EXACT matching only so real humans with similar handles (e.g. @zuri_decks_fan)
 * are never affected.
 */
export const KNOWN_SEEDED_DUMMY_UIDS = [
  'creator-zuri',
  'creator-nbo',
  'creator-tobi',
  'creator-mila',
  'creator-amina',
  'creator-kofi',
  'creator_zuri',
  'creator_mila',
  'creator_zuri_decks',
  'creator_dj_kairo',
  'creator_amina_ke',
  'creator_tobiwaves',
  'creator_milasolaire',
  'creator_tasha_v',
  'creator_dev_sam',
  'creator_nia_glow',
  'creator_kofi_builds',
  'guest-preview',
] as const;

export const KNOWN_SEEDED_HANDLES = [
  '@zuri_decks',
  '@dj_kairo_nbo',
  '@tobiwaves',
  '@milasolaire',
  '@amina_ke',
  '@tasha_v',
  '@dev_sam',
  '@nia_glow',
  '@kofi_builds',
] as const;

export const KNOWN_SEEDED_THREAD_IDS = [
  'dm-zuri',
  'dm-kairo',
  'dm-tobi',
  'dm-mila',
  'grp-builders',
] as const;

const KNOWN_SEEDED_UID_SET = new Set<string>(KNOWN_SEEDED_DUMMY_UIDS);
const KNOWN_SEEDED_HANDLE_SET = new Set<string>(KNOWN_SEEDED_HANDLES);
const KNOWN_SEEDED_THREAD_ID_SET = new Set<string>(KNOWN_SEEDED_THREAD_IDS);

export function isPlaceholderTestEmail(email: string | null | undefined): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  return (
    clean.endsWith('@example.com') ||
    clean.endsWith('@test.local') ||
    clean.endsWith('@vybe.test')
  );
}

export function isKnownSeededUid(uid: string | null | undefined): boolean {
  const clean = String(uid || '').trim();
  if (!clean || clean === OFFICIAL_VYBE_UID || isOfficialVybeAccount({ uid: clean })) {
    return false;
  }
  return KNOWN_SEEDED_UID_SET.has(clean);
}

export function isKnownSeededHandle(handle: string | null | undefined): boolean {
  const norm = normalizeHandleValue(handle);
  if (!norm || norm === OFFICIAL_VYBE_HANDLE.toLowerCase()) {
    return false;
  }
  return KNOWN_SEEDED_HANDLE_SET.has(norm);
}

export function isKnownSeededThreadId(threadId: string | null | undefined): boolean {
  const clean = String(threadId || '').trim().toLowerCase();
  if (!clean) return false;
  return KNOWN_SEEDED_THREAD_ID_SET.has(clean);
}

export function hasExplicitBotFlag(record: {
  isBot?: unknown;
  is_bot?: unknown;
  senderType?: unknown;
  sender_type?: unknown;
}): boolean {
  if (record.isBot === true || record.is_bot === true) return true;
  const sType = String(record.senderType ?? record.sender_type ?? '').trim().toLowerCase();
  return sType === 'bot';
}

export function isFakeOrSeededChatMessage(msg: {
  threadId?: string | null;
  conversationId?: string | null;
  senderUid?: string | null;
  senderHandle?: string | null;
  recipientUid?: string | null;
  recipientHandle?: string | null;
  isBot?: unknown;
  is_bot?: unknown;
  senderType?: unknown;
  sender_type?: unknown;
}): boolean {
  if (hasExplicitBotFlag(msg)) return true;

  const senderIsOfficial = isOfficialVybeAccount({ uid: msg.senderUid });
  const recipientIsOfficial = isOfficialVybeAccount({ uid: msg.recipientUid });
  if (senderIsOfficial && recipientIsOfficial) return false;

  if (isKnownSeededThreadId(msg.threadId) || isKnownSeededThreadId(msg.conversationId)) {
    return true;
  }
  if (!senderIsOfficial && (isKnownSeededUid(msg.senderUid) || isKnownSeededHandle(msg.senderHandle))) {
    return true;
  }
  if (
    !recipientIsOfficial &&
    (isKnownSeededUid(msg.recipientUid) || isKnownSeededHandle(msg.recipientHandle))
  ) {
    return true;
  }
  return false;
}

export function isFakeOrSeededChatThread(thread: {
  id?: string | null;
  peerUid?: string | null;
  handle?: string | null;
  isOfficialAccount?: boolean | null;
  isBot?: unknown;
  is_bot?: unknown;
}): boolean {
  if (thread.isBot === true || thread.is_bot === true) return true;
  if (thread.isOfficialAccount || isOfficialVybeAccount({ uid: thread.peerUid })) {
    return false;
  }
  if (isKnownSeededThreadId(thread.id)) return true;
  if (isKnownSeededUid(thread.peerUid)) return true;
  if (isKnownSeededHandle(thread.handle)) return true;
  return false;
}
