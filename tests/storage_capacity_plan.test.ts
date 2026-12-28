import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-storage-plan-test-'));
process.env.NODE_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'vybe-storage-plan.sqlite');

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

async function runTests() {
  const {
    BYTES_PER_TB,
    STORAGE_TARGET_FUTURE_PB,
    STORAGE_TARGET_INITIAL_TB,
    buildPartitionedObjectPath,
    buildStorageCapacityPlan,
    computeEgressComparison,
    computeTieredStorageCost,
    recommendStorageTier,
  } = await import('../src/lib/storageCapacity');
  const { resolveCacheControlForFolder } = await import('../src/lib/mediaUpload');
  const { resetSqlDbForTest } = await import('../server/sqlDb');
  const { getAdminStorageSummary } = await import('../server/store');

  resetSqlDbForTest();
  let passed = 0;
  async function test(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    await test('1. Default capacity plan targets 200 TB initial and 1 PB future accurately', () => {
      assert.equal(STORAGE_TARGET_INITIAL_TB, 200);
      assert.equal(STORAGE_TARGET_FUTURE_PB, 1);

      const plan = buildStorageCapacityPlan({
        currentBytes: 20 * BYTES_PER_TB,
        observedDailyUploadBytes: 2 * BYTES_PER_TB,
      });
      assert.equal(plan.initialTargetTb, 200);
      assert.equal(plan.futureTargetPb, 1);
      assert.equal(plan.initialTargetUsagePercent, 10);
      assert.equal(plan.futureTargetUsagePercent, 2);
      assert.equal(plan.estimatedDaysToInitialTarget, 90);
      assert.equal(plan.estimatedDaysToFutureTarget, 490);
      assert.equal(plan.recommendedPhase, 'phase_2_scale_200tb');
      assert.equal(plan.lifecyclePolicyEnabled, false, 'Lifecycle policy must stay opt-in');
    });

    await test('2. Cost calculations accurately model 200 TB and 1 PB lifecycle & CDN savings', () => {
      const cost200 = computeTieredStorageCost(200);
      assert.equal(cost200.firebaseDefaultMonthlyUsd, 5200);
      assert.equal(cost200.allStandardMonthlyUsd, 4000);
      assert.equal(cost200.tieredMonthlyUsd, 1876);
      assert.ok(cost200.monthlySavingsPercent > 60);

      const cost1pb = computeTieredStorageCost(1000);
      assert.equal(cost1pb.firebaseDefaultMonthlyUsd, 26000);
      assert.equal(cost1pb.tieredMonthlyUsd, 9380);

      const egress200 = computeEgressComparison(200, 0.8);
      assert.equal(egress200.directOnlyMonthlyUsd, 24000);
      assert.equal(egress200.withCdnMonthlyUsd, 17600);
      assert.equal(egress200.monthlySavingsUsd, 6400);
    });

    await test('3. Storage tier recommendations preserve hot data in standard and age cold content safely', () => {
      assert.equal(recommendStorageTier(5), 'standard');
      assert.equal(recommendStorageTier(45), 'nearline');
      assert.equal(recommendStorageTier(180), 'coldline');
      assert.equal(recommendStorageTier(450), 'archive');
      assert.equal(recommendStorageTier(450, { isFrequentlyAccessed: true }), 'standard');
    });

    await test('4. Partitioned v2 paths support future scaling without breaking v1 paths', () => {
      const nowMs = Date.UTC(2026, 11, 28, 12, 0, 0);
      const v1 = buildPartitionedObjectPath({
        folder: 'videos',
        uid: 'uid_abc',
        fileName: 'clip.mp4',
        sha256: '0123456789abcdef',
        nowMs,
        version: 'v1',
      });
      const v2 = buildPartitionedObjectPath({
        folder: 'videos',
        uid: 'uid_abc',
        fileName: 'clip.mp4',
        sha256: '0123456789abcdef',
        nowMs,
        version: 'v2',
      });
      assert.equal(v1, `vybe-uploads/videos/uid_abc/${nowMs}_0123456789_clip.mp4`);
      assert.equal(v2, `vybe-uploads/v2/videos/2026/12/uid_abc/${nowMs}_0123456789_clip.mp4`);
    });

    await test('5. Cache-Control optimization protects private/docs and marks public media immutable', () => {
      assert.equal(resolveCacheControlForFolder('videos', 'public'), 'public, max-age=31536000, immutable');
      assert.equal(resolveCacheControlForFolder('thumbnails', 'public'), 'public, max-age=31536000, immutable');
      assert.equal(resolveCacheControlForFolder('documents', 'public'), 'private, max-age=0, no-store');
      assert.equal(resolveCacheControlForFolder('images', 'private'), 'private, max-age=0, no-store');

      const viteSrc = read('vite.config.ts');
      assert.ok(viteSrc.includes("handler: 'CacheFirst'"), 'Poster cache must use CacheFirst');
      assert.ok(viteSrc.includes('vybe-local-thumbs-cache'), 'Local thumbs cache must be configured');
      assert.ok(viteSrc.includes('%2F(?:thumbnails|avatars|covers|images)%2F'), 'Must match encoded Firebase URLs');

      const serverSrc = read('server.ts');
      assert.ok(serverSrc.includes("'Cache-Control': 'public, max-age=604800, immutable'"));
    });

    await test('6. Admin storage summary preserves 5 GB baseline while exposing 200 TB -> 1 PB capacityPlan', () => {
      const summary = getAdminStorageSummary();
      assert.equal(summary.storageBudgetBytes, 5 * 1024 * 1024 * 1024);
      assert.ok(summary.capacityPlan, 'capacityPlan must be attached');
      assert.equal(summary.capacityPlan.initialTargetTb, 200);
      assert.equal(summary.capacityPlan.futureTargetPb, 1);
      assert.equal(summary.capacityPlan.recommendedPhase, 'phase_1_foundation');
      assert.equal(summary.capacityPlan.estimatedDaysToInitialTarget, null, 'Empty staging must not fabricate runway');
    });

    console.log(`\nStorage capacity plan suite passed (${passed}/${passed})`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('Storage capacity plan tests failed:', err);
  process.exit(1);
});
