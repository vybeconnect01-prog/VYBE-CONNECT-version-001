import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  NotificationCategoryId,
  NotificationCategoryPreference,
  UserNotificationPreferences,
  buildDefaultNotificationPreferences,
  sanitizeNotificationPreferences,
} from '../data/notificationCatalogue';
import { notificationFeedback } from '../lib/notificationFeedback';

const STORAGE_PREFIX = 'vybe_notif_prefs_v1_';

let activeUid: string | null = null;
let currentPrefs: UserNotificationPreferences = buildDefaultNotificationPreferences();
let initialized = false;
const listeners = new Set<(prefs: UserNotificationPreferences) => void>();

function emit() {
  const snap = sanitizeNotificationPreferences(currentPrefs);
  listeners.forEach((fn) => fn(snap));
}

function keyFor(uid: string | null): string {
  return `${STORAGE_PREFIX}${uid || 'guest'}`;
}

function readLocal(uid: string | null): UserNotificationPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(keyFor(uid));
    if (!raw) return null;
    return sanitizeNotificationPreferences(JSON.parse(raw) as Partial<UserNotificationPreferences>);
  } catch {
    return null;
  }
}

function writeLocal(uid: string | null, prefs: UserNotificationPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(keyFor(uid), JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

async function switchUserAccount(uid: string | null): Promise<void> {
  // Never carry over another user's notification preferences on account switch.
  activeUid = uid;
  notificationFeedback.setCurrentUserUid(uid);
  const local = readLocal(uid);
  currentPrefs = local || buildDefaultNotificationPreferences();
  emit();

  if (!uid || !db) return;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'preferences', 'notifications'));
    if (snap.exists() && activeUid === uid) {
      const remote = sanitizeNotificationPreferences(
        snap.data() as Partial<UserNotificationPreferences>
      );
      currentPrefs = remote;
      writeLocal(uid, remote);
      emit();
    }
  } catch {
    // Keep local cached prefs if offline or rules pending deployment.
  }
}

function ensureInit() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  if (!auth) {
    void switchUserAccount(null);
    return;
  }
  onAuthStateChanged(auth, (user) => {
    void switchUserAccount(user ? user.uid : null);
  });
}

export function getCurrentNotificationPreferences(): UserNotificationPreferences {
  ensureInit();
  return sanitizeNotificationPreferences(currentPrefs);
}

export async function saveNotificationPreferences(
  patch: Partial<UserNotificationPreferences>
): Promise<{ prefs: UserNotificationPreferences; persistedToCloud: boolean }> {
  const next = sanitizeNotificationPreferences({
    ...currentPrefs,
    ...patch,
    categories: patch.categories ? patch.categories : currentPrefs.categories,
    mutedConversations: patch.mutedConversations
      ? patch.mutedConversations
      : currentPrefs.mutedConversations,
    updatedAt: new Date().toISOString(),
  });
  currentPrefs = next;
  writeLocal(activeUid, next);
  emit();

  if (!activeUid || !db) {
    return { prefs: next, persistedToCloud: false };
  }
  try {
    await setDoc(doc(db, 'users', activeUid, 'preferences', 'notifications'), next, {
      merge: true,
    });
    return { prefs: next, persistedToCloud: true };
  } catch {
    return { prefs: next, persistedToCloud: false };
  }
}

export async function setConversationMuted(threadId: string, muted: boolean) {
  const cleanId = String(threadId || '').trim();
  if (!cleanId) return;
  const nextMuted = { ...currentPrefs.mutedConversations };
  if (muted) nextMuted[cleanId] = true;
  else delete nextMuted[cleanId];
  await saveNotificationPreferences({ mutedConversations: nextMuted });
}

export function isConversationMuted(threadId: string): boolean {
  return Boolean(currentPrefs.mutedConversations[String(threadId || '').trim()]);
}

export function useNotificationPreferences() {
  ensureInit();
  const [prefs, setPrefs] = useState<UserNotificationPreferences>(() =>
    sanitizeNotificationPreferences(currentPrefs)
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listeners.add(setPrefs);
    setPrefs(sanitizeNotificationPreferences(currentPrefs));
    return () => {
      listeners.delete(setPrefs);
    };
  }, []);

  const updatePrefs = useCallback(async (patch: Partial<UserNotificationPreferences>) => {
    setSaving(true);
    try {
      return await saveNotificationPreferences(patch);
    } finally {
      setSaving(false);
    }
  }, []);

  const updateCategory = useCallback(
    async (categoryId: NotificationCategoryId, patch: Partial<NotificationCategoryPreference>) => {
      const nextCategories = {
        ...currentPrefs.categories,
        [categoryId]: {
          ...currentPrefs.categories[categoryId],
          ...patch,
        },
      };
      return updatePrefs({ categories: nextCategories });
    },
    [updatePrefs]
  );

  const toggleConversationMute = useCallback(async (threadId: string, muted: boolean) => {
    setSaving(true);
    try {
      await setConversationMuted(threadId, muted);
    } finally {
      setSaving(false);
    }
  }, []);

  const restoreDefaults = useCallback(async () => {
    setSaving(true);
    try {
      return await saveNotificationPreferences(buildDefaultNotificationPreferences());
    } finally {
      setSaving(false);
    }
  }, []);

  return {
    prefs,
    saving,
    isSignedIn: Boolean(activeUid),
    updatePrefs,
    updateCategory,
    toggleConversationMute,
    restoreDefaults,
  };
}
