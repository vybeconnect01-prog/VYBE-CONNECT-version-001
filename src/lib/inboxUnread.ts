import type { DirectMessageItem, DirectMessageThread, InboxNotification } from '../types/vybe';

export type E2eeDecryptErrorReason = 'missing_peer_key' | 'key_mismatch' | 'corrupted';

export function isQuarantinedE2eeMessage(msg: Partial<DirectMessageItem> | null | undefined): boolean {
  if (!msg) return false;
  if (msg.e2eeDecryptFailed) return true;
  if (typeof msg.text === 'string' && msg.text.startsWith('[Encrypted message —')) {
    return true;
  }
  return false;
}

export function getE2eeErrorLabel(reason?: E2eeDecryptErrorReason): string {
  switch (reason) {
    case 'missing_peer_key':
      return 'Waiting for peer encryption key';
    case 'key_mismatch':
      return 'Encrypted with a different device key';
    case 'corrupted':
      return 'Unable to read encrypted message';
    default:
      return 'Encrypted message unavailable on this device';
  }
}

export function buildSafeDmPreviewLabel(
  messageType?: DirectMessageItem['messageType'],
  text?: string,
  fileName?: string,
  durationSec?: number,
  options?: { e2eeDecryptFailed?: boolean; e2eeErrorReason?: E2eeDecryptErrorReason }
): string {
  const safeText = typeof text === 'string' ? text.trim() : '';
  if (
    options?.e2eeDecryptFailed ||
    safeText.startsWith('[Encrypted message —') ||
    safeText.startsWith('vybe:e2ee:')
  ) {
    if (messageType === 'voice') return '🎤 Encrypted voice note';
    if (messageType === 'image') return '📷 Encrypted photo';
    if (messageType === 'video') return '🎬 Encrypted video';
    if (messageType === 'file') return fileName ? `📎 ${fileName}` : '📎 Encrypted attachment';
    return options?.e2eeErrorReason === 'missing_peer_key'
      ? 'Encrypted message · Key sync needed'
      : 'Encrypted message';
  }
  if (messageType === 'voice') {
    const dur =
      typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
        ? ` (${Math.floor(durationSec / 60)}:${String(Math.round(durationSec % 60)).padStart(2, '0')})`
        : '';
    return `🎤 Voice note${dur}`;
  }
  if (messageType === 'image') {
    return safeText && safeText !== '[image]' ? `📷 ${safeText.slice(0, 80)}` : '📷 Photo';
  }
  if (messageType === 'video') {
    return safeText && safeText !== '[video]' ? `🎬 ${safeText.slice(0, 80)}` : '🎬 Video';
  }
  if (messageType === 'file') {
    return `📎 ${fileName || safeText || 'Document'}`.slice(0, 90);
  }
  return safeText.slice(0, 120) || 'New message';
}

/**
 * Single source of truth for per-thread unread badge count.
 * Excludes muted, archived, failed outgoing, and unreadable/quarantined items.
 */
export function computeThreadUnreadCount(thread: DirectMessageThread | null | undefined): number {
  if (!thread || thread.muted || thread.archived) return 0;

  if (Array.isArray(thread.messages) && thread.messages.length > 0) {
    const unreadIncoming = thread.messages.filter(
      (m) =>
        !m.isMe &&
        !m.readStatus &&
        m.deliveryStatus !== 'read' &&
        m.uploadStatus !== 'failed' &&
        !isQuarantinedE2eeMessage(m)
    ).length;

    if (!thread.isGroup) {
      return unreadIncoming;
    }
    return unreadIncoming > 0 ? unreadIncoming : thread.unread ? Math.max(1, thread.unreadCount ?? 1) : 0;
  }

  return thread.unread ? Math.max(1, thread.unreadCount ?? 1) : 0;
}

/**
 * Single source of truth for global Inbox / bottom Chat nav unread badge.
 * Uses the exact same thread counter as the Inbox list rows plus visible non-DM notifications.
 */
export function computeTotalInboxUnread(
  threads: DirectMessageThread[],
  visibleNotifications: InboxNotification[]
): number {
  const dmUnread = threads.reduce((sum, thread) => sum + computeThreadUnreadCount(thread), 0);
  const nonDmUnread = visibleNotifications.filter(
    (n) => n.unread && n.category !== 'dm'
  ).length;
  return dmUnread + nonDmUnread;
}
