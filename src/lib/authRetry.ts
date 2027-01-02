import { extractFirebaseAuthCode } from './authErrors';

/**
 * The Firebase Auth SDK gives every IndexedDB operation a 2.5s budget and throws
 * `DB_TIMEOUT` (surfaced as auth/internal-error) when the browser's storage stalls.
 */
export function isAuthStorageTimeout(err: unknown): boolean {
  return err instanceof Error && err.message.includes('DB_TIMEOUT');
}

export function isTransientAuthError(err: unknown): boolean {
  return isAuthStorageTimeout(err) || extractFirebaseAuthCode(err) === 'auth/network-request-failed';
}

/** Runs an auth operation and retries it once if it failed for a temporary reason. */
export async function withAuthRetry<T>(
  operation: () => Promise<T>,
  retry: () => Promise<T> = operation,
  delayMs = 1200
): Promise<T> {
  try {
    return await operation();
  } catch (err) {
    if (!isTransientAuthError(err)) throw err;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return retry();
  }
}

/**
 * Retry path for registration: the failed first attempt may already have created
 * the account on the server, so an "already in use" reply is resolved by signing in.
 */
export async function createOrResumeAccount<T>(
  create: () => Promise<T>,
  signIn: () => Promise<T>
): Promise<T> {
  return withAuthRetry(create, async () => {
    try {
      return await create();
    } catch (err) {
      if (extractFirebaseAuthCode(err) !== 'auth/email-already-in-use') throw err;
      try {
        return await signIn();
      } catch {
        throw err;
      }
    }
  });
}
