import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DecodedIdToken } from 'firebase-admin/auth';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-profile-verify-test-'));
process.env.NODE_ENV = 'test';
process.env.VYBE_NO_AUTO_START = '1';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'vybe-profile-verify.sqlite');
process.env.VYBE_ENCRYPTION_KEY = 'vybe-test-profile-verify-key-do-not-use-prod-2026!';
process.env.VYBE_BACKUP_KEY = 'vybe-test-profile-verify-backup-do-not-use-prod-2026!';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

async function runTests() {
  const {
    OFFICIAL_VYBE_EMAIL,
    OFFICIAL_VYBE_HANDLE,
    OFFICIAL_VYBE_UID,
    detectImpersonationRisk,
    isAccountVerified,
    isOfficialVybeAccount,
  } = await import('../src/utils/verification');
  const { resetSqlDbForTest, getSqlDb } = await import('../server/sqlDb');
  const {
    ensureServerWallet,
    listAdminAuditLogs,
    upsertServerUserAccount,
  } = await import('../server/store');
  const { startServer } = await import('../server');

  resetSqlDbForTest();

  let passed = 0;
  async function test(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    await test('1. isAccountVerified rejects spoofed verified/isOfficialAccount flags on non-official or missing UIDs', () => {
      assert.equal(
        isAccountVerified({ verified: true, isOfficialAccount: true }),
        false,
        'Missing UID must never be verified even if flags are true'
      );
      assert.equal(
        isAccountVerified({ uid: 'regular-user-123', verified: true, isOfficialAccount: true }),
        false,
        'Regular UID must never be verified even if client flags are spoofed'
      );
      assert.equal(
        isAccountVerified({
          uid: 'regular-user-456',
          email: OFFICIAL_VYBE_EMAIL,
          emailVerified: false,
          verified: true,
        }),
        false,
        'Unverified official email claim must not grant verification'
      );
      assert.equal(
        isAccountVerified({ uid: OFFICIAL_VYBE_UID }),
        true,
        'Genuine official UID must be verified'
      );
      assert.equal(
        isAccountVerified({
          uid: 'official-firebase-uid',
          email: OFFICIAL_VYBE_EMAIL,
          emailVerified: true,
        }),
        true,
        'Verified official email must be verified'
      );
    });

    await test('2. isOfficialVybeAccount ignores lookalike names and handles', () => {
      const lookalikes = [
        { uid: 'u1', handle: '@vybeconnect01' },
        { uid: 'u2', handle: '@vybeconnect_support' },
        { uid: 'u3', handle: '@official_vybe' },
        { uid: 'u4', handle: '@vybe_admin' },
        { uid: 'u5', handle: '@vybe_connect' },
      ];
      for (const acc of lookalikes) {
        assert.equal(
          isOfficialVybeAccount(acc),
          false,
          `Lookalike account ${acc.handle} must not be treated as official`
        );
      }
      assert.equal(
        isOfficialVybeAccount({ uid: OFFICIAL_VYBE_UID, handle: OFFICIAL_VYBE_HANDLE }),
        true
      );
    });

    await test('3. detectImpersonationRisk flags impersonators accurately and never flags the official account', () => {
      const official = detectImpersonationRisk({
        uid: OFFICIAL_VYBE_UID,
        handle: OFFICIAL_VYBE_HANDLE,
        displayName: 'Vybe Connect',
        email: OFFICIAL_VYBE_EMAIL,
        emailVerified: true,
      });
      assert.equal(official.suspicious, false);
      assert.equal(official.riskLevel, 'none');

      const highRisk = detectImpersonationRisk({
        uid: 'imp-1',
        handle: '@vybe_support_team',
        displayName: 'Official Vybe Support',
        bio: 'DM for verification or refund support',
      });
      assert.equal(highRisk.suspicious, true);
      assert.equal(highRisk.riskLevel, 'high');
      assert.ok(highRisk.reasons.length >= 2);

      const medRisk = detectImpersonationRisk({
        uid: 'imp-2',
        handle: '@john_creates',
        displayName: 'Vybe Connect',
      });
      assert.equal(medRisk.suspicious, true);
      assert.equal(medRisk.riskLevel, 'medium');

      const benign = detectImpersonationRisk({
        uid: 'user-ok',
        handle: '@alex_dances',
        displayName: 'Alex Rivera',
        bio: 'Choreographer & music fan',
      });
      assert.equal(benign.suspicious, false);
      assert.equal(benign.riskLevel, 'none');

      const similarBenign = detectImpersonationRisk({
        uid: 'user-fan',
        handle: '@my_vybe_connect_clips',
        displayName: 'Clips Hub',
      });
      assert.equal(similarBenign.suspicious, true);
      assert.equal(similarBenign.riskLevel, 'low', 'Benign similar wording should stay low/review-only');
    });

    await test('4. ProfileWaveHeader, ProfileView, and CreatorProfileView honor wave header and verification rules', () => {
      const headerSrc = read('src/components/ProfileWaveHeader.tsx');
      const profileSrc = read('src/components/ProfileView.tsx');
      const creatorSrc = read('src/components/CreatorProfileView.tsx');
      const appSrc = read('src/App.tsx');
      const statusSrc = read('src/components/WhatsAppStatusRow.tsx');
      const modalsSrc = read('src/components/Modals.tsx');

      assert.ok(headerSrc.includes('data-testid="profile-wave-svg"'), 'Must render smooth SVG wave divider');
      assert.ok(headerSrc.includes("surfaceHex = '#0B0B0D'"), 'Must use solid neutral charcoal background');
      assert.ok(headerSrc.includes('border-zinc-200'), 'Avatar must have white/silver circular border');
      assert.ok(
        headerSrc.includes('data-testid="profile-avatar-verified-badge"'),
        'Must render verification badge at lower-right edge of avatar'
      );
      assert.ok(
        !/purple|cyan|magenta|radial-gradient|linear-gradient|from-|via-|to-/i.test(headerSrc),
        'ProfileWaveHeader must not contain colorful gradients'
      );
      assert.ok(headerSrc.includes('onRemoveCover'), 'Must support cover removal');
      assert.ok(headerSrc.includes('onUploadCover'), 'Must support cover upload/replace');
      assert.ok(
        !headerSrc.includes('Vybe Connect') || headerSrc.indexOf('Vybe Connect') < headerSrc.indexOf('export function'),
        'No platform branding text may be rendered inside cover'
      );
      assert.ok(profileSrc.includes('<ProfileWaveHeader'), 'ProfileView must use ProfileWaveHeader');
      assert.ok(profileSrc.includes('onRemoveCover={onRemoveCover}'), 'ProfileView must wire onRemoveCover');
      assert.ok(creatorSrc.includes('<ProfileWaveHeader'), 'CreatorProfileView must use ProfileWaveHeader');
      assert.ok(appSrc.includes('handleRemoveProfileCover'), 'App.tsx must implement cover removal handler');
      assert.ok(appSrc.includes('coverUrl: null'), 'App.tsx must pass coverUrl: null when removing cover');
      assert.ok(
        statusSrc.includes('uid: creator.id'),
        'WhatsAppStatusRow must pass UID when checking official verification'
      );
      assert.ok(
        modalsSrc.includes('Impersonation of Vybe Connect, admin, or support'),
        'ReportModal must include impersonation reporting option'
      );
    });

    await test('5. Backend cover removal, spoof rejection, impersonation reporting, and admin review (data preserved)', async () => {
      const adminUid = 'admin-official-uid-999';
      const regularUid = 'regular-creator-uid-111';
      const impersonatorUid = 'impersonator-uid-222';

      const tokens: Record<string, DecodedIdToken> = {
        'admin-token': {
          uid: adminUid,
          email: OFFICIAL_VYBE_EMAIL,
          email_verified: true,
        } as DecodedIdToken,
        'regular-token': {
          uid: regularUid,
          email: 'creator@example.com',
          email_verified: true,
        } as DecodedIdToken,
        'impersonator-token': {
          uid: impersonatorUid,
          email: 'fake@example.com',
          email_verified: true,
        } as DecodedIdToken,
      };

      // Seed accounts + wallet to verify suspension never deletes user or wallet data
      upsertServerUserAccount({
        uid: adminUid,
        handle: OFFICIAL_VYBE_HANDLE,
        displayName: 'Vybe Connect',
        email: OFFICIAL_VYBE_EMAIL,
        isOfficialVerifiedEmail: true,
      });
      upsertServerUserAccount({
        uid: regularUid,
        handle: '@real_creator',
        displayName: 'Real Creator',
        email: 'creator@example.com',
        coverUrl: 'https://example.com/initial-cover.jpg',
      });
      upsertServerUserAccount({
        uid: impersonatorUid,
        handle: '@vybe_support_desk',
        displayName: 'Official Vybe Support',
        email: 'fake@example.com',
        bio: 'DM for official support and verification',
      });
      ensureServerWallet(impersonatorUid, '@vybe_support_desk');

      const handle = await startServer({
        port: 0,
        skipStatic: true,
        verifyIdTokenOverride: async (token: string) => {
          const match = tokens[token];
          if (!match) throw new Error('Invalid token');
          return match;
        },
      });

      try {
        const addr = handle.server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        const base = `http://127.0.0.1:${port}`;

        // A) Regular user tries to spoof verification AND remove cover photo
        const syncRes = await fetch(`${base}/api/economy/profile-sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer regular-token',
          },
          body: JSON.stringify({
            handle: '@real_creator',
            displayName: 'Vybe Connect Official',
            coverUrl: null,
            verified: true,
            isOfficialAccount: true,
          }),
        });
        assert.equal(syncRes.status, 200);
        const syncBody = (await syncRes.json()) as {
          account: { verified: boolean; isOfficialAccount: boolean; coverUrl?: string };
        };
        assert.equal(syncBody.account.verified, false, 'Server must ignore spoofed verified=true');
        assert.equal(
          syncBody.account.isOfficialAccount,
          false,
          'Server must ignore spoofed isOfficialAccount=true'
        );
        assert.equal(syncBody.account.coverUrl, undefined, 'coverUrl: null must clear saved cover photo');

        // B) Impersonation report endpoint requires auth (401) and stores report (201)
        const unauthRep = await fetch(`${base}/api/reports/impersonation`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetHandle: '@vybe_support_desk' }),
        });
        assert.equal(unauthRep.status, 401);

        const repRes = await fetch(`${base}/api/reports/impersonation`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer regular-token',
          },
          body: JSON.stringify({
            targetUid: impersonatorUid,
            targetHandle: '@vybe_support_desk',
            reason: 'Impersonation of Vybe Connect, admin, or support',
            notes: 'Asked users for login info',
          }),
        });
        assert.equal(repRes.status, 201);
        const repBody = (await repRes.json()) as {
          ok: boolean;
          assessment: { suspicious: boolean; riskLevel: string };
        };
        assert.equal(repBody.ok, true);
        assert.equal(repBody.assessment.suspicious, true);
        assert.equal(repBody.assessment.riskLevel, 'high');

        // C) Admin impersonation overview rejects unauth (401) and non-admin (403)
        assert.equal((await fetch(`${base}/api/admin/impersonation/overview`)).status, 401);
        assert.equal(
          (
            await fetch(`${base}/api/admin/impersonation/overview`, {
              headers: { Authorization: 'Bearer regular-token' },
            })
          ).status,
          403
        );

        const overviewRes = await fetch(`${base}/api/admin/impersonation/overview`, {
          headers: { Authorization: 'Bearer admin-token' },
        });
        assert.equal(overviewRes.status, 200);
        const overview = (await overviewRes.json()) as {
          officialAccount: { handle: string; verified: boolean };
          flaggedAccounts: Array<{ uid: string; riskLevel: string; reportCount: number }>;
          impersonationReports: Array<{ targetId: string }>;
          policy: { autoDeleteDisabled: boolean; preservesLegitimateData: boolean };
        };
        assert.equal(overview.officialAccount.handle, OFFICIAL_VYBE_HANDLE);
        assert.equal(overview.officialAccount.verified, true);
        assert.equal(overview.policy.autoDeleteDisabled, true);
        assert.equal(overview.policy.preservesLegitimateData, true);
        const flaggedImp = overview.flaggedAccounts.find((a) => a.uid === impersonatorUid);
        assert.ok(flaggedImp, 'Impersonator must be listed for admin review');
        assert.equal(flaggedImp.riskLevel, 'high');
        assert.ok(flaggedImp.reportCount >= 1);
        assert.ok(
          !overview.flaggedAccounts.some((a) => a.uid === adminUid),
          'Official account must never be flagged as an impersonator'
        );

        // D) Admin review endpoint blocks non-admin (403) and blocks suspending official account (400)
        assert.equal(
          (
            await fetch(`${base}/api/admin/impersonation/review`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer regular-token',
              },
              body: JSON.stringify({ targetUid: impersonatorUid, action: 'suspend' }),
            })
          ).status,
          403
        );
        assert.equal(
          (
            await fetch(`${base}/api/admin/impersonation/review`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer admin-token',
              },
              body: JSON.stringify({ targetUid: adminUid, action: 'suspend' }),
            })
          ).status,
          400
        );

        // E) Verified admin suspends impersonator — row, wallet, and audit log preserved
        const suspendRes = await fetch(`${base}/api/admin/impersonation/review`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer admin-token',
          },
          body: JSON.stringify({
            targetUid: impersonatorUid,
            action: 'suspend',
            notes: 'Confirmed impersonation of support desk',
          }),
        });
        assert.equal(suspendRes.status, 200);
        const suspendBody = (await suspendRes.json()) as {
          ok: boolean;
          account: { accountStatus: string; verified: boolean };
        };
        assert.equal(suspendBody.ok, true);
        assert.equal(suspendBody.account.accountStatus, 'suspended');
        assert.equal(suspendBody.account.verified, false);

        const db = getSqlDb();
        const userStillExists = db
          .prepare('SELECT uid FROM user_accounts WHERE uid = ?')
          .get(impersonatorUid);
        const walletStillExists = db
          .prepare('SELECT uid FROM wallets WHERE uid = ?')
          .get(impersonatorUid);
        assert.ok(userStillExists, 'Suspension must preserve user record (no auto-delete)');
        assert.ok(walletStillExists, 'Suspension must preserve wallet record');
        const auditLogs = listAdminAuditLogs(20);
        assert.ok(
          auditLogs.some((l) => l.action === 'impersonation_suspend' && l.targetId === impersonatorUid),
          'Impersonation suspension must write an audit log entry'
        );
      } finally {
        await handle.close();
      }
    });

    console.log(`\nALL ${passed} profile redesign & verification tests passed.`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
