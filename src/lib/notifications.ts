import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { app } from './firebase';

const PUSH_TOKEN_STORAGE_KEY = 'vybe_fcm_token_v1';
const notifiedIdsCache = new Set<string>();

export type BrowserNotifPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

export function getBrowserNotificationPermission(): BrowserNotifPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function isFcmSupportedInBrowser(): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('Notification' in window)) {
    return false;
  }
  try {
    return await isSupported();
  } catch {
    return false;
  }
}

export async function registerFcmAndSyncToken(
  getIdToken: () => Promise<string>,
  options: { requestPermission?: boolean } = {}
): Promise<{ status: BrowserNotifPermissionState; token: string | null }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { status: 'unsupported', token: null };
  }

  let permission: NotificationPermission = window.Notification.permission;
  if (permission === 'default' && options.requestPermission) {
    try {
      permission = await window.Notification.requestPermission();
    } catch {
      permission = window.Notification.permission;
    }
  }

  if (permission !== 'granted') {
    return { status: permission, token: null };
  }

  const fcmOk = await isFcmSupportedInBrowser();
  if (!fcmOk) {
    return { status: permission, token: null };
  }

  let swReg: ServiceWorkerRegistration | undefined;
  if ('serviceWorker' in navigator) {
    try {
      swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
        scope: '/firebase-cloud-messaging-push-scope',
      });
    } catch {
      swReg = undefined;
    }
  }

  const vapidKey =
    typeof import.meta !== 'undefined'
      ? String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_FIREBASE_VAPID_KEY ?? '').trim()
      : '';

  if (!vapidKey) {
    // Browser Notification API + SW click router enabled without Web Push VAPID key.
    return { status: permission, token: null };
  }

  try {
    const messaging = getMessaging(app);
    const fcmToken = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });
    if (!fcmToken) {
      return { status: permission, token: null };
    }

    try {
      window.localStorage.setItem(PUSH_TOKEN_STORAGE_KEY, fcmToken);
    } catch {
      // Ignore storage failures
    }

    const idToken = await getIdToken();
    await fetch('/api/notifications/fcm-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        token: fcmToken,
        platform: 'web',
        deviceLabel: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 64) : 'web',
      }),
    });

    return { status: permission, token: fcmToken };
  } catch {
    return { status: permission, token: null };
  }
}

export async function unregisterFcmToken(idToken: string | null): Promise<void> {
  if (typeof window === 'undefined') return;
  let storedToken: string | null = null;
  try {
    storedToken = window.localStorage.getItem(PUSH_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(PUSH_TOKEN_STORAGE_KEY);
  } catch {
    storedToken = null;
  }
  if (!storedToken || !idToken) return;
  try {
    await fetch('/api/notifications/fcm-token', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ token: storedToken }),
    });
  } catch {
    // Non-fatal cleanup
  }
}

export async function subscribeForegroundFcmMessages(
  onPayload: (payload: MessagePayload) => void
): Promise<() => void> {
  const fcmOk = await isFcmSupportedInBrowser();
  if (!fcmOk) return () => {};
  try {
    const messaging = getMessaging(app);
    return onMessage(messaging, onPayload);
  } catch {
    return () => {};
  }
}

export function showSystemMessageNotification(params: {
  dedupKey: string;
  title: string;
  body: string;
  icon?: string;
  threadId?: string;
  onClick?: () => void;
}): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (window.Notification.permission !== 'granted') return false;
  if (!params.dedupKey || notifiedIdsCache.has(params.dedupKey)) return false;

  notifiedIdsCache.add(params.dedupKey);
  if (notifiedIdsCache.size > 400) {
    const oldest = notifiedIdsCache.values().next().value;
    if (oldest) notifiedIdsCache.delete(oldest);
  }

  try {
    const notif = new window.Notification(params.title, {
      body: params.body,
      icon: params.icon || '/pwa-192x192.png?v=2',
      badge: '/pwa-96x96.png?v=2',
      tag: `vybe-dm-${params.dedupKey}`,
      renotify: false,
    } as NotificationOptions);
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus rejection
      }
      params.onClick?.();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}
