import assert from 'node:assert/strict';
import fs from 'node:fs';
import { formatFirebaseAuthError } from '../src/lib/authErrors';
import { createOrResumeAccount, withAuthRetry } from '../src/lib/authRetry';

const dbTimeout = () =>
  Object.assign(new Error('Firebase: An internal AuthError has occurred: DB_TIMEOUT (auth/internal-error).'), {
    code: 'auth/internal-error',
  });
const authError = (code: string) => Object.assign(new Error(code), { code });

async function run(): Promise<void> {
  // Forcing a persistence after initializeAuth() overrides the SDK's IndexedDB fallback
  const firebaseSource = fs.readFileSync(new URL('../src/lib/firebase.ts', import.meta.url), 'utf8');
  assert.ok(!/await setPersistence\(/.test(firebaseSource), 'firebase.ts must not call setPersistence');

  let calls = 0;
  const value = await withAuthRetry(
    async () => {
      if (++calls === 1) throw dbTimeout();
      return 'signed-in';
    },
    undefined,
    0
  );
  assert.equal(value, 'signed-in');
  assert.equal(calls, 2);

  calls = 0;
  await assert.rejects(
    withAuthRetry(
      async () => {
        calls++;
        throw authError('auth/invalid-credential');
      },
      undefined,
      0
    )
  );
  assert.equal(calls, 1, 'wrong password is never retried');

  // Account created on the server, then the local save timed out
  let creates = 0;
  const resumed = await createOrResumeAccount(
    async () => {
      throw ++creates === 1 ? dbTimeout() : authError('auth/email-already-in-use');
    },
    async () => 'resumed'
  );
  assert.equal(resumed, 'resumed');

  const formatted = formatFirebaseAuthError(dbTimeout(), { mode: 'signin' });
  assert.ok(!formatted.message.includes('DB_TIMEOUT'));
  assert.match(formatted.message, /storage did not respond/);

  console.log('✓ auth storage timeout tests passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
