/* eslint-disable no-restricted-globals */
// Vybe Connect Firebase Cloud Messaging background service worker
// Handles incoming Web Push / FCM notifications when the tab is backgrounded or closed.

const seenPushTags = new Set();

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
  const title = notif.title || data.title || 'New message on Vybe Connect';
  const body = notif.body || data.body || 'You have a new direct message.';
  const threadId = typeof data.threadId === 'string' ? data.threadId : '';
  const sourceMessageId = typeof data.sourceMessageId === 'string' ? data.sourceMessageId : '';
  const tag = sourceMessageId
    ? `vybe-dm-${sourceMessageId}`
    : threadId
      ? `vybe-thread-${threadId}`
      : `vybe-notif-${Date.now()}`;

  if (sourceMessageId && seenPushTags.has(tag)) {
    return;
  }
  seenPushTags.add(tag);
  if (seenPushTags.size > 300) {
    const oldest = seenPushTags.values().next().value;
    if (oldest) seenPushTags.delete(oldest);
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png?v=2',
      badge: '/pwa-96x96.png?v=2',
      tag,
      renotify: false,
      data: {
        threadId,
        url: threadId ? `/inbox/${encodeURIComponent(threadId)}` : '/inbox',
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/') || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'vybe-open-thread',
            threadId: event.notification.data?.threadId || '',
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
