import type { AppSection, CreatorProfileData, FeedMode, ProfileTab } from '../types/vybe';

export interface ParsedVybeRoute {
  section: AppSection;
  feedMode?: FeedMode;
  profileTab?: ProfileTab;
  threadId?: string | null;
  communityId?: string | null;
  creatorIdentifier?: string | null;
  creatorUid?: string | null;
  query?: string | null;
  postId?: string | null;
  hasPaymentCallback: boolean;
}

const VALID_FEED_MODES = new Set<FeedMode>(['foryou', 'following', 'trending', 'live']);
const VALID_PROFILE_TABS = new Set<ProfileTab>([
  'posted',
  'videos',
  'private',
  'reposts',
  'saved',
  'liked',
]);

const SECTION_TO_PATH: Record<Exclude<AppSection, 'creator_profile'>, string> = {
  home: '/',
  discover: '/discover',
  friends: '/friends',
  sounds: '/sounds',
  recommendations: '/recommendations',
  match: '/match',
  communities: '/communities',
  inbox: '/inbox',
  profile: '/profile',
  wallet: '/wallet',
  giftstore: '/gift-store',
  creator: '/studio',
  insights: '/insights',
  leaderboard: '/leaderboard',
  premium: '/premium',
  settings: '/settings',
  help: '/help',
  legal: '/legal',
  admin: '/admin',
  calendar: '/calendar',
  meet: '/meet',
  contacts: '/contacts',
  google_search: '/google-search',
};

const PATH_TO_SECTION: Record<string, AppSection> = {
  '': 'home',
  '/': 'home',
  '/feed': 'home',
  '/home': 'home',
  '/discover': 'discover',
  '/friends': 'friends',
  '/sounds': 'sounds',
  '/recommendations': 'recommendations',
  '/match': 'match',
  '/communities': 'communities',
  '/inbox': 'inbox',
  '/chats': 'inbox',
  '/messages': 'inbox',
  '/profile': 'profile',
  '/wallet': 'wallet',
  '/gift-store': 'giftstore',
  '/giftstore': 'giftstore',
  '/studio': 'creator',
  '/creator': 'creator',
  '/insights': 'insights',
  '/leaderboard': 'leaderboard',
  '/premium': 'premium',
  '/settings': 'settings',
  '/help': 'help',
  '/legal': 'legal',
  '/admin': 'admin',
  '/calendar': 'calendar',
  '/meet': 'meet',
  '/contacts': 'contacts',
  '/google-search': 'google_search',
};

export const PAYMENT_CALLBACK_KEYS = [
  'paystack_ref',
  'reference',
  'trxref',
  'paypal_order',
  'paypal_cancel',
  'vybe_kind',
  'token',
  'PayerID',
] as const;

export function hasPaymentCallbackParams(search: string): boolean {
  const params = new URLSearchParams(search || '');
  return (
    params.has('paystack_ref') ||
    params.has('reference') ||
    params.has('trxref') ||
    params.get('paypal_order') === '1' ||
    params.get('paypal_cancel') === '1'
  );
}

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export function parseVybeRoute(
  pathname: string,
  search = '',
  hash = ''
): ParsedVybeRoute {
  const cleanHash = (hash || '').trim().toLowerCase();
  const params = new URLSearchParams(search || '');
  const paymentCallback = hasPaymentCallbackParams(search);

  // Legacy admin hash route (#admin)
  if (cleanHash === '#admin') {
    return { section: 'admin', hasPaymentCallback: paymentCallback };
  }

  // Legacy push notification deep link (?openThread=...)
  const legacyOpenThread = params.get('openThread')?.trim() || '';
  if (legacyOpenThread) {
    return {
      section: 'inbox',
      threadId: legacyOpenThread,
      hasPaymentCallback: paymentCallback,
    };
  }

  const normalized = (pathname || '/').replace(/\/+$/, '') || '/';
  const lowerPath = normalized.toLowerCase();

  // Dynamic individual chat route: /inbox/:threadId or /chats/:threadId
  const inboxMatch = normalized.match(/^\/(?:inbox|chats|messages)\/([^/]+)$/i);
  if (inboxMatch) {
    const threadId = safeDecodeSegment(inboxMatch[1]);
    return {
      section: 'inbox',
      threadId: threadId || null,
      hasPaymentCallback: paymentCallback,
    };
  }

  // Dynamic community route: /communities/:communityId
  const communityMatch = normalized.match(/^\/communities\/([^/]+)$/i);
  if (communityMatch) {
    const communityId = safeDecodeSegment(communityMatch[1]);
    return {
      section: 'communities',
      communityId: communityId || null,
      hasPaymentCallback: paymentCallback,
    };
  }

  // Dynamic creator profile route: /creator/:identifier or /u/:identifier
  const creatorMatch = normalized.match(/^\/(?:creator|u)\/([^/]+)$/i);
  if (creatorMatch) {
    const creatorIdentifier = safeDecodeSegment(creatorMatch[1]);
    const creatorUid = params.get('uid')?.trim() || null;
    if (creatorIdentifier) {
      return {
        section: 'creator_profile',
        creatorIdentifier,
        creatorUid,
        hasPaymentCallback: paymentCallback,
      };
    }
  }

  const section = PATH_TO_SECTION[lowerPath] ?? 'home';
  const result: ParsedVybeRoute = {
    section,
    hasPaymentCallback: paymentCallback,
  };

  if (section === 'home') {
    const tab = (params.get('tab') || '').trim().toLowerCase() as FeedMode;
    if (VALID_FEED_MODES.has(tab)) {
      result.feedMode = tab;
    }
  } else if (section === 'profile') {
    const tab = (params.get('tab') || '').trim().toLowerCase() as ProfileTab;
    if (VALID_PROFILE_TABS.has(tab)) {
      result.profileTab = tab;
    }
  } else if (section === 'discover' || section === 'sounds') {
    const q = params.get('q')?.trim();
    if (q) {
      result.query = q;
    }
    if (section === 'discover') {
      const postId = params.get('post')?.trim();
      if (postId) {
        result.postId = postId;
      }
    }
  } else if (section === 'inbox') {
    const tid = params.get('thread')?.trim();
    if (tid) {
      result.threadId = tid;
    }
  } else if (section === 'communities') {
    const cid = params.get('id')?.trim();
    if (cid) {
      result.communityId = cid;
    }
  }

  return result;
}

export function buildVybeUrl(input: {
  section: AppSection;
  feedMode?: FeedMode;
  profileTab?: ProfileTab;
  threadId?: string | null;
  communityId?: string | null;
  creatorIdentifier?: string | null;
  creatorUid?: string | null;
  query?: string | null;
  preserveSearch?: string;
}): string {
  const params = new URLSearchParams();

  // Preserve active payment callback params so refreshes mid-verification never drop them
  if (input.preserveSearch) {
    const existing = new URLSearchParams(input.preserveSearch);
    for (const key of PAYMENT_CALLBACK_KEYS) {
      const val = existing.get(key);
      if (val !== null) {
        params.set(key, val);
      }
    }
  }

  let pathname = '/';
  if (input.section === 'creator_profile') {
    const rawId = (input.creatorIdentifier || input.creatorUid || '').trim();
    if (rawId) {
      pathname = `/creator/${encodeURIComponent(rawId)}`;
      if (input.creatorUid && input.creatorUid !== rawId) {
        params.set('uid', input.creatorUid);
      }
    } else {
      pathname = '/discover';
    }
  } else if (input.section === 'inbox') {
    const tid = (input.threadId || '').trim();
    pathname = tid ? `/inbox/${encodeURIComponent(tid)}` : '/inbox';
  } else if (input.section === 'communities') {
    const cid = (input.communityId || '').trim();
    pathname = cid ? `/communities/${encodeURIComponent(cid)}` : '/communities';
  } else {
    pathname = SECTION_TO_PATH[input.section] ?? '/';
  }

  if (input.section === 'home' && input.feedMode && input.feedMode !== 'foryou') {
    params.set('tab', input.feedMode);
  }
  if (input.section === 'profile' && input.profileTab && input.profileTab !== 'posted') {
    params.set('tab', input.profileTab);
  }
  if ((input.section === 'discover' || input.section === 'sounds') && input.query?.trim()) {
    params.set('q', input.query.trim());
  }

  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

const APP_BOOTED_KEY = 'vybe_app_booted_v1';
const SESSION_HINT_KEY = 'vybe_auth_session_hint_v1';
const CREATOR_SNAPSHOT_KEY = 'vybe_last_creator_route_v2';
const LAST_ROUTE_KEY = 'vybe_last_route_v1';
const SCROLL_POSITIONS_KEY = 'vybe_scroll_positions_v1';
const USER_UI_SNAPSHOT_KEY = 'vybe_user_ui_snapshot_v1';
const MAX_SCROLL_ENTRIES = 30;

export interface CachedUserUiSnapshot {
  uid: string;
  name?: string;
  handle?: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  location?: string;
  country?: string;
  verified?: boolean;
  followersCount?: string;
  followingCount?: number;
  likesCount?: string;
}

export function saveUserUiSnapshot(snapshot: CachedUserUiSnapshot | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (!snapshot || !snapshot.uid) {
      window.localStorage.removeItem(USER_UI_SNAPSHOT_KEY);
      return;
    }
    const clean: CachedUserUiSnapshot = {
      uid: snapshot.uid,
      name: snapshot.name,
      handle: snapshot.handle,
      avatarUrl: snapshot.avatarUrl,
      coverUrl: snapshot.coverUrl,
      bio: snapshot.bio,
      location: snapshot.location,
      country: snapshot.country,
      verified: Boolean(snapshot.verified),
      followersCount:
        typeof snapshot.followersCount === 'string' ? snapshot.followersCount : undefined,
      followingCount:
        typeof snapshot.followingCount === 'number' ? snapshot.followingCount : undefined,
      likesCount: typeof snapshot.likesCount === 'string' ? snapshot.likesCount : undefined,
    };
    window.localStorage.setItem(USER_UI_SNAPSHOT_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage restrictions
  }
}

export function readUserUiSnapshot(): CachedUserUiSnapshot | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(USER_UI_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedUserUiSnapshot>;
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid.trim()) return null;
    return parsed as CachedUserUiSnapshot;
  } catch {
    return null;
  }
}

export function clearUserUiSnapshot(): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(USER_UI_SNAPSHOT_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

export function isAppBootedInSession(): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(APP_BOOTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markAppBootedInSession(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(APP_BOOTED_KEY, '1');
    }
  } catch {
    // ignore storage restrictions
  }
}

export function isBrowserPageReload(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.performance === 'undefined') {
      return false;
    }
    const entries = window.performance.getEntriesByType?.('navigation');
    if (Array.isArray(entries) && entries.length > 0) {
      const navEntry = entries[0] as PerformanceNavigationTiming;
      return navEntry?.type === 'reload';
    }
    return false;
  } catch {
    return false;
  }
}

export function hasCachedSessionHint(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setCachedSessionHint(signedIn: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (signedIn) {
      window.localStorage.setItem(SESSION_HINT_KEY, '1');
    } else {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

export function saveLastRoute(url: string): void {
  try {
    if (typeof window === 'undefined') return;
    const trimmed = (url || '').trim();
    if (!trimmed.startsWith('/')) return;
    // Strip transient payment callback parameters from the saved fallback route
    const [pathPart, searchPart = ''] = trimmed.split('?');
    if (searchPart && hasPaymentCallbackParams(`?${searchPart}`)) {
      const cleaned = new URLSearchParams(searchPart);
      for (const key of PAYMENT_CALLBACK_KEYS) {
        cleaned.delete(key);
      }
      const qs = cleaned.toString();
      window.sessionStorage.setItem(LAST_ROUTE_KEY, qs ? `${pathPart}?${qs}` : pathPart || '/');
      return;
    }
    window.sessionStorage.setItem(LAST_ROUTE_KEY, trimmed);
  } catch {
    // ignore storage restrictions
  }
}

export function readLastRoute(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.sessionStorage.getItem(LAST_ROUTE_KEY);
    if (!raw || !raw.startsWith('/')) return null;
    return raw;
  } catch {
    return null;
  }
}

export function clearLastRoute(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(LAST_ROUTE_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

export function resolveInitialVybeRoute(
  pathname: string,
  search = '',
  hash = ''
): { route: ParsedVybeRoute; restoredFromSession: boolean; resolvedUrl: string } {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const cleanSearch = (search || '').trim();
  const cleanHash = (hash || '').trim();
  const isBareRoot = cleanPath === '/' && !cleanSearch && !cleanHash;

  if (isBareRoot) {
    const saved = readLastRoute();
    if (saved && saved !== '/') {
      const qIdx = saved.indexOf('?');
      const savedPath = qIdx >= 0 ? saved.slice(0, qIdx) : saved;
      const savedSearch = qIdx >= 0 ? saved.slice(qIdx) : '';
      return {
        route: parseVybeRoute(savedPath, savedSearch, ''),
        restoredFromSession: true,
        resolvedUrl: saved,
      };
    }
  }

  return {
    route: parseVybeRoute(pathname, search, hash),
    restoredFromSession: false,
    resolvedUrl: `${cleanPath}${cleanSearch}`,
  };
}

function readAllScrollPositions(): Record<string, number> {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.sessionStorage.getItem(SCROLL_POSITIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function saveScrollPosition(routeKey: string, scrollTop: number): void {
  try {
    if (typeof window === 'undefined' || !routeKey) return;
    const safeTop = Math.max(0, Math.round(Number(scrollTop) || 0));
    const map = readAllScrollPositions();
    delete map[routeKey];
    map[routeKey] = safeTop;
    const keys = Object.keys(map);
    if (keys.length > MAX_SCROLL_ENTRIES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_SCROLL_ENTRIES)) {
        delete map[oldKey];
      }
    }
    window.sessionStorage.setItem(SCROLL_POSITIONS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage restrictions
  }
}

export function readScrollPosition(routeKey: string): number {
  if (!routeKey) return 0;
  const map = readAllScrollPositions();
  const val = map[routeKey];
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
}

export function clearScrollPositions(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(SCROLL_POSITIONS_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

export function saveCreatorRouteSnapshot(creator: CreatorProfileData | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (!creator) {
      window.sessionStorage.removeItem(CREATOR_SNAPSHOT_KEY);
      return;
    }
    const minimal: Partial<CreatorProfileData> = {
      uid: creator.uid,
      handle: creator.handle,
      name: creator.name,
      bio: creator.bio,
      avatarUrl: creator.avatarUrl,
      coverUrl: creator.coverUrl,
      avatarInitials: creator.avatarInitials,
      verified: creator.verified,
      city: creator.city,
      country: creator.country,
      specialty: creator.specialty,
      interests: creator.interests,
      followersCount: creator.followersCount,
      followingCount: creator.followingCount,
      likesCount: creator.likesCount,
      isFollowed: creator.isFollowed,
    };
    window.sessionStorage.setItem(CREATOR_SNAPSHOT_KEY, JSON.stringify(minimal));
  } catch {
    // ignore storage restrictions
  }
}

export function readCreatorRouteSnapshot(identifier: string): CreatorProfileData | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.sessionStorage.getItem(CREATOR_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CreatorProfileData>;
    const norm = identifier.trim().toLowerCase().replace(/^@+/, '');
    const matchUid = (parsed.uid || '').trim().toLowerCase() === norm;
    const matchHandle = (parsed.handle || '').trim().toLowerCase().replace(/^@+/, '') === norm;
    if (!matchUid && !matchHandle) return null;
    return {
      uid: parsed.uid || '',
      handle: parsed.handle || `@${norm}`,
      name: parsed.name || norm,
      bio: parsed.bio || '',
      avatarUrl: parsed.avatarUrl,
      coverUrl: parsed.coverUrl,
      avatarInitials: parsed.avatarInitials || 'VC',
      verified: Boolean(parsed.verified),
      city: parsed.city,
      country: parsed.country,
      specialty: parsed.specialty,
      interests: Array.isArray(parsed.interests) ? parsed.interests : [],
      followersCount: parsed.followersCount || '0',
      followingCount: typeof parsed.followingCount === 'number' ? parsed.followingCount : 0,
      likesCount: parsed.likesCount || '0',
      isFollowed: Boolean(parsed.isFollowed),
      posts: [],
    };
  } catch {
    return null;
  }
}
