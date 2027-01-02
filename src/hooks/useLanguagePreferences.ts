import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  DEFAULT_USER_LANGUAGE_PREFERENCES,
  UserLanguagePreferences,
  sanitizeUserLanguagePreferences,
} from '../data/languageCatalogue';

const STORAGE_KEY_PREFIX = 'vybe_lang_prefs_v1_';

let currentUid: string | null = null;
let currentPrefs: UserLanguagePreferences = { ...DEFAULT_USER_LANGUAGE_PREFERENCES };
let authListenerInitialized = false;
const listeners = new Set<(prefs: UserLanguagePreferences) => void>();

function notifyListeners() {
  const snapshot = { ...currentPrefs };
  listeners.forEach((fn) => fn(snapshot));
}

function getStorageKey(uid: string | null): string {
  return `${STORAGE_KEY_PREFIX}${uid || 'guest'}`;
}

function readLocalPrefs(uid: string | null): UserLanguagePreferences | null {
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserLanguagePreferences>;
    return sanitizeUserLanguagePreferences(parsed);
  } catch {
    return null;
  }
}

function writeLocalPrefs(uid: string | null, prefs: UserLanguagePreferences): void {
  try {
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

async function loadPrefsForUser(uid: string | null): Promise<void> {
  currentUid = uid;
  const cached = readLocalPrefs(uid);
  currentPrefs = cached ? cached : { ...DEFAULT_USER_LANGUAGE_PREFERENCES };
  notifyListeners();

  if (!uid || !db) return;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'preferences', 'language'));
    if (snap.exists() && currentUid === uid) {
      const remote = sanitizeUserLanguagePreferences(snap.data() as Partial<UserLanguagePreferences>);
      currentPrefs = remote;
      writeLocalPrefs(uid, remote);
      notifyListeners();
    }
  } catch {
    // Keep local cached preferences if offline or rules not yet deployed.
  }
}

function ensureAuthSubscription(): void {
  if (authListenerInitialized || typeof window === 'undefined') return;
  authListenerInitialized = true;
  if (!auth) {
    void loadPrefsForUser(null);
    return;
  }
  onAuthStateChanged(auth, (user) => {
    void loadPrefsForUser(user ? user.uid : null);
  });
}

export async function saveLanguagePreferences(
  patch: Partial<UserLanguagePreferences>
): Promise<{ ok: boolean; prefs: UserLanguagePreferences; persistedToCloud: boolean; error?: string }> {
  const next = sanitizeUserLanguagePreferences({
    ...currentPrefs,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
  currentPrefs = next;
  writeLocalPrefs(currentUid, next);
  notifyListeners();

  if (!currentUid || !db) {
    return { ok: true, prefs: next, persistedToCloud: false };
  }
  try {
    await setDoc(
      doc(db, 'users', currentUid, 'preferences', 'language'),
      {
        preferredLanguage: next.preferredLanguage,
        originalLanguage: next.originalLanguage,
        autoTranslateComments: next.autoTranslateComments,
        autoTranslateSubtitles: next.autoTranslateSubtitles,
        defaultSubtitlesOn: next.defaultSubtitlesOn,
        updatedAt: next.updatedAt,
      },
      { merge: true }
    );
    return { ok: true, prefs: next, persistedToCloud: true };
  } catch (err) {
    return {
      ok: true,
      prefs: next,
      persistedToCloud: false,
      error: err instanceof Error ? err.message : 'Saved locally (cloud sync pending).',
    };
  }
}

export function useLanguagePreferences() {
  ensureAuthSubscription();
  const [prefs, setPrefs] = useState<UserLanguagePreferences>(() => ({ ...currentPrefs }));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listeners.add(setPrefs);
    setPrefs({ ...currentPrefs });
    return () => {
      listeners.delete(setPrefs);
    };
  }, []);

  const updatePreferences = useCallback(async (patch: Partial<UserLanguagePreferences>) => {
    setSaving(true);
    try {
      return await saveLanguagePreferences(patch);
    } finally {
      setSaving(false);
    }
  }, []);

  return {
    prefs,
    saving,
    isSignedIn: Boolean(currentUid),
    updatePreferences,
  };
}
