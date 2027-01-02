/* eslint-disable no-restricted-globals */
// Vybe Connect Firebase Cloud Messaging background service worker
// Handles incoming Web Push / FCM notifications and validates safe internal deep-link routing.

const seenPushTags = new Set();

const MAX_DEST_LEN = 180;
const UNSAFE_SCHEME_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const CONTROL_OR_BACKSLASH_RE = /[\u0000-\u001f\u007f\\]/;

function cleanSafeToken(raw, maxLen = 120) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen) return '';
  if (CONTROL_OR_BACKSLASH_RE.test(trimmed)) return '';
  if (UNSAFE_SCHEME_RE.test(trimmed)) return '';
  return trimmed;
}

function resolveSafeInternalPath(rawPath) {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > MAX_DEST_LEN) return null;
  if (CONTROL_OR_BACKSLASH_RE.test(trimmed)) return null;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;

  // Reject any encoded scheme or protocol-relative bypass inside the path
  let decodedProbe = trimmed;
  try {
    decodedProbe = decodeURIComponent(trimmed);
  } catch {
    return null;
  }
  if (CONTROL_OR_BACKSLASH_RE.test(decodedProbe) || decodedProbe.startsWith('//')) {
    return null;
  }

  const hashIdx = trimmed.indexOf('#');
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const qIdx = withoutHash.indexOf('?');
  const pathPart = (qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash).replace(/\/+$/, '') || '/';
  const searchPart = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : '';

  const inboxThreadMatch = pathPart.match(/^\/(?:inbox|chats|messages)\/([^/]+)$/i);
  if (inboxThreadMatch) {
    let tid = '';
    try {
      tid = cleanSafeToken(decodeURIComponent(inboxThreadMatch[1]), 120);
    } catch {
      tid = '';
    }
    if (tid) {
      return {
        url: `/inbox/${encodeURIComponent(tid)}`,
        deepLink: `thread:${tid}`,
        threadId: tid,
        postId: '',
        profileHandle: '',
      };
    }
  }

  if (/^\/(?:inbox|chats|messages)$/i.test(pathPart)) {
    return { url: '/inbox', deepLink: 'inbox', threadId: '', postId: '', profileHandle: '' };
  }

  const creatorMatch = pathPart.match(/^\/(?:creator|u)\/([^/]+)$/i);
  if (creatorMatch) {
    let handle = '';
    try {
      handle = cleanSafeToken(decodeURIComponent(creatorMatch[1]), 80);
    } catch {
      handle = '';
    }
    if (handle) {
      const normalized = handle.startsWith('@') ? handle : `@${handle}`;
      return {
        url: `/creator/${encodeURIComponent(handle.replace(/^@+/, ''))}`,
        deepLink: `profile:${normalized}`,
        threadId: '',
        postId: '',
        profileHandle: normalized,
      };
    }
  }

  if (/^\/profile$/i.test(pathPart)) {
    return { url: '/profile', deepLink: 'profile', threadId: '', postId: '', profileHandle: '' };
  }

  if (/^\/wallet$/i.test(pathPart)) {
    return { url: '/wallet', deepLink: 'wallet', threadId: '', postId: '', profileHandle: '' };
  }

  if (/^\/settings$/i.test(pathPart)) {
    return { url: '/settings', deepLink: 'settings', threadId: '', postId: '', profileHandle: '' };
  }

  const postPathMatch = pathPart.match(/^\/post\/([^/]+)$/i);
  if (postPathMatch) {
    let postId = '';
    try {
      postId = cleanSafeToken(decodeURIComponent(postPathMatch[1]), 120);
    } catch {
      postId = '';
    }
    if (postId) {
      return {
        url: `/discover?post=${encodeURIComponent(postId)}`,
        deepLink: `post:${postId}`,
        threadId: '',
        postId,
        profileHandle: '',
      };
    }
  }

  if (/^\/discover$/i.test(pathPart)) {
    const params = new URLSearchParams(searchPart);
    const postId = cleanSafeToken(params.get('post') || '', 120);
    if (postId) {
      return {
        url: `/discover?post=${encodeURIComponent(postId)}`,
        deepLink: `post:${postId}`,
        threadId: '',
        postId,
        profileHandle: '',
      };
    }
    return { url: '/discover', deepLink: 'discover', threadId: '', postId: '', profileHandle: '' };
  }

  return null;
}

function resolveSafeNotificationTarget(rawData) {
  const data = rawData && typeof rawData === 'object' ? rawData : {};
  const fallback = {
    url: '/inbox',
    deepLink: 'inbox',
    threadId: '',
    postId: '',
    profileHandle: '',
  };

  const rawDeepLink = typeof data.deepLink === 'string' ? data.deepLink.trim() : '';
  const rawThreadId = cleanSafeToken(data.threadId, 120);
  const rawUrl = typeof data.url === 'string' ? data.url.trim() : '';

  // Structured Vybe deep links (preferred)
  if (rawDeepLink && !CONTROL_OR_BACKSLASH_RE.test(rawDeepLink) && rawDeepLink.length <= MAX_DEST_LEN) {
    if (rawDeepLink.startsWith('thread:')) {
      const tid = cleanSafeToken(rawDeepLink.slice('thread:'.length), 120);
      if (tid) {
        return {
          url: `/inbox/${encodeURIComponent(tid)}`,
          deepLink: `thread:${tid}`,
          threadId: tid,
          postId: '',
          profileHandle: '',
        };
      }
      return fallback;
    }

    if (rawDeepLink.startsWith('profile:')) {
      const rawHandle = cleanSafeToken(rawDeepLink.slice('profile:'.length), 80);
      if (rawHandle) {
        const bare = rawHandle.replace(/^@+/, '');
        if (bare) {
          const normalized = `@${bare}`;
          return {
            url: `/creator/${encodeURIComponent(bare)}`,
            deepLink: `profile:${normalized}`,
            threadId: '',
            postId: '',
            profileHandle: normalized,
          };
        }
      }
      return { url: '/profile', deepLink: 'profile', threadId: '', postId: '', profileHandle: '' };
    }

    if (rawDeepLink.startsWith('post:')) {
      const postId = cleanSafeToken(rawDeepLink.slice('post:'.length), 120);
      if (postId) {
        return {
          url: `/discover?post=${encodeURIComponent(postId)}`,
          deepLink: `post:${postId}`,
          threadId: '',
          postId,
          profileHandle: '',
        };
      }
      return { url: '/discover', deepLink: 'discover', threadId: '', postId: '', profileHandle: '' };
    }

    if (rawDeepLink === 'profile') {
      return { url: '/profile', deepLink: 'profile', threadId: '', postId: '', profileHandle: '' };
    }
    if (rawDeepLink === 'wallet') {
      return { url: '/wallet', deepLink: 'wallet', threadId: '', postId: '', profileHandle: '' };
    }
    if (rawDeepLink === 'settings') {
      return { url: '/settings', deepLink: 'settings', threadId: '', postId: '', profileHandle: '' };
    }
    if (rawDeepLink === 'inbox') {
      return fallback;
    }
    if (rawDeepLink.startsWith('/')) {
      const safePath = resolveSafeInternalPath(rawDeepLink);
      return safePath || fallback;
    }
    // Reject unsafe external deep links (e.g., https://evil.com, javascript:, //evil.com)
    if (UNSAFE_SCHEME_RE.test(rawDeepLink)) {
      return fallback;
    }
  }

  // Fallback to explicit threadId if present
  if (rawThreadId) {
    return {
      url: `/inbox/${encodeURIComponent(rawThreadId)}`,
      deepLink: `thread:${rawThreadId}`,
      threadId: rawThreadId,
      postId: '',
      profileHandle: '',
    };
  }

  // Validate relative internal URL if supplied
  if (rawUrl) {
    const safePath = resolveSafeInternalPath(rawUrl);
    if (safePath) return safePath;
  }

  return fallback;
}

// Exposed strictly for automated unit testing of notification routing in a sandboxed VM context.
globalThis.__vybeResolveNotificationTarget = resolveSafeNotificationTarget;

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: 'VYBE CONNECT', body: event.data.text() } };
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const target = resolveSafeNotificationTarget(data);
  const title = notif.title || data.title || 'New notification on Vybe Connect';
  const body = notif.body || data.body || 'You have a new update on Vybe Connect.';
  const sourceMessageId = cleanSafeToken(data.sourceMessageId, 120);
  const notificationId = cleanSafeToken(data.notificationId, 120);
  const tag = sourceMessageId
    ? `vybe-dm-${sourceMessageId}`
    : notificationId
      ? `vybe-notif-${notificationId}`
      : target.threadId
        ? `vybe-thread-${target.threadId}`
        : `vybe-link-${target.deepLink.replace(/[^a-z0-9:_-]/gi, '')}-${Date.now()}`;

  if ((sourceMessageId || notificationId) && seenPushTags.has(tag)) {
    return;
  }
  seenPushTags.add(tag);
  if (seenPushTags.size > 300) {
    const oldest = seenPushTags.values().next().value;
    if (oldest) seenPushTags.delete(oldest);
  }

  const rawKind = String(data.category || data.kind || '').toLowerCase();
  const vibratePattern =
    rawKind === 'incoming_video_call' || rawKind === 'incoming_voice_call' || rawKind === 'call'
      ? [420, 260, 420, 700]
      : rawKind === 'virtual_gift' || rawKind === 'gift'
        ? [100, 80, 100]
        : rawKind === 'live_invite' || rawKind === 'live'
          ? [90, 70, 90, 70, 110]
          : rawKind === 'wallet_transaction' || rawKind === 'wallet'
            ? [60, 70, 60]
            : rawKind === 'system_announcement' || rawKind === 'system'
              ? [160, 80, 90, 80, 160]
              : rawKind === 'new_follower' || rawKind === 'follow'
                ? [100, 80, 100]
                : [90];

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png?v=3',
      badge: '/pwa-96x96.png?v=3',
      tag,
      renotify: false,
      vibrate: vibratePattern,
      data: {
        threadId: target.threadId,
        deepLink: target.deepLink,
        postId: target.postId,
        profileHandle: target.profileHandle,
        url: target.url,
        category: rawKind || 'direct_message',
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = resolveSafeNotificationTarget(event.notification.data);
  const origin = (self.location && self.location.origin) || '';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        const isSameOrigin =
          !origin ||
          typeof client.url !== 'string' ||
          client.url.startsWith(`${origin}/`) ||
          client.url === origin;
        if (isSameOrigin && 'focus' in client) {
          client.postMessage({
            type: 'vybe-open-notification',
            url: target.url,
            deepLink: target.deepLink,
            threadId: target.threadId,
            postId: target.postId,
            profileHandle: target.profileHandle,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(target.url);
      }
      return undefined;
    })
  );
});
