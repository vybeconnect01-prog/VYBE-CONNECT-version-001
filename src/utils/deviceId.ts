const STORAGE_KEY = 'vybe_device_id_v1';

/**
 * Returns a persistent pseudonymous device identifier for anti-bot velocity checks.
 * Contains no PII or hardware fingerprinting.
 */
export function getVybeDeviceId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9._-]{12,96}$/.test(existing)) {
      return existing;
    }
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
    const next = `dev_${randomPart}`;
    localStorage.setItem(STORAGE_KEY, next);
    return next;
  } catch {
    return '';
  }
}
