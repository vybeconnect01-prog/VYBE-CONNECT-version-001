import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  generateVideoRenditionFile,
  probeMediaFile,
  processUploadedVideo,
} from '../server/videoProcessor';
import {
  getSectionQualityPreference,
  resetPlaybackControllerForTests,
  setSectionQualityPreference,
} from '../src/lib/mediaPlaybackManager';
import {
  detectQualityTierFromDimensions,
  getEligibleQualityTiers,
  pickAutoQualityTier,
  resolveAvailableQualityOptions,
  resolveRenditionForPreference,
  sanitizeVideoRenditions,
  selectH264LevelForDimensions,
} from '../src/utils/videoQuality';

function makeSyntheticMp4(
  outPath: string,
  width: number,
  height: number,
  level: string,
  durationSec = 1
): void {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=c=#112244:s=${width}x${height}:r=24:d=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:sample_rate=44100:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '30',
      '-profile:v',
      level === '3.0' || level === '3.1' ? 'main' : 'high',
      '-level',
      level,
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-shortest',
      '-movflags',
      '+faststart',
      outPath,
    ],
    { timeout: 60_000 }
  );
}

async function runTests() {
  // 1. Dimension detection & H.264 levels (landscape + portrait + never fakes 4K)
  assert.equal(detectQualityTierFromDimensions(3840, 2160), '2160p');
  assert.equal(detectQualityTierFromDimensions(2160, 3840), '2160p');
  assert.equal(detectQualityTierFromDimensions(2560, 1440), '1440p');
  assert.equal(detectQualityTierFromDimensions(1440, 2560), '1440p');
  assert.equal(detectQualityTierFromDimensions(1920, 1080), '1080p');
  assert.equal(detectQualityTierFromDimensions(1080, 1920), '1080p');
  assert.equal(detectQualityTierFromDimensions(1280, 720), '720p');
  assert.equal(detectQualityTierFromDimensions(854, 480), '480p');
  assert.equal(detectQualityTierFromDimensions(640, 360), '360p');
  assert.equal(selectH264LevelForDimensions(3840, 2160), '5.1');
  assert.equal(selectH264LevelForDimensions(2160, 3840), '5.1');
  assert.equal(selectH264LevelForDimensions(2560, 1440), '5.0');
  assert.equal(selectH264LevelForDimensions(1920, 1080), '4.1');
  assert.equal(selectH264LevelForDimensions(1280, 720), '3.1');
  assert.equal(selectH264LevelForDimensions(640, 360), '3.0');
  console.log('✓ Test 1: Landscape & portrait 4K tier detection and H.264 levels passed');

  // 2. Non-upscaling enforcement for metadata & rendition sanitizer
  assert.deepEqual(getEligibleQualityTiers(1280, 720), ['360p', '480p', '720p']);
  assert.deepEqual(getEligibleQualityTiers(3840, 2160), [
    '360p',
    '480p',
    '720p',
    '1080p',
    '1440p',
    '2160p',
  ]);
  const sanitized720 = sanitizeVideoRenditions(
    [
      { quality: '360p', label: '360p', url: '/uploads/renditions/a/360p.mp4', width: 640, height: 360 },
      { quality: '720p', label: '720p HD', url: '/uploads/a.mp4', width: 1280, height: 720 },
      { quality: '1080p', label: '1080p Full HD', url: '/uploads/fake_1080.mp4', width: 1920, height: 1080 },
      { quality: '2160p', label: '2160p 4K', url: '/uploads/fake_4k.mp4', width: 3840, height: 2160 },
      { quality: '480p', label: '480p', url: 'javascript:alert(1)', width: 854, height: 480 },
      { quality: '480p', label: '480p', url: '/uploads/renditions/a/bad.mp4', width: 320, height: 180 },
    ],
    1280,
    720
  );
  assert.deepEqual(
    sanitized720.map((r) => r.quality),
    ['360p', '720p'],
    'Lower-res videos must NEVER advertise 1080p/2160p or unsafe URLs'
  );

  const optionsFrom720 = resolveAvailableQualityOptions({
    primaryUrl: '/uploads/clip_720.mp4',
    width: 1280,
    height: 720,
  });
  assert.deepEqual(
    optionsFrom720.map((r) => r.quality),
    ['720p'],
    'Single-file 720p clip must only expose 720p'
  );
  console.log('✓ Test 2: Non-upscaling sanitization and option resolution passed');

  // 3. Auto adaptive selection for slow networks, Data Saver, stalls, and fast 4K displays
  const allTiers = ['360p', '480p', '720p', '1080p', '1440p', '2160p'] as const;
  assert.equal(
    pickAutoQualityTier({
      availableTiers: [...allTiers],
      dataSaverEnabled: true,
      network: { effectiveType: '4g', downlinkMbps: 50 },
      viewportMaxDim: 3840,
    }),
    '360p'
  );
  assert.equal(
    pickAutoQualityTier({
      availableTiers: [...allTiers],
      network: { effectiveType: '2g', downlinkMbps: 0.4 },
      viewportMaxDim: 3840,
    }),
    '360p'
  );
  assert.equal(
    pickAutoQualityTier({
      availableTiers: [...allTiers],
      network: { effectiveType: '3g', downlinkMbps: 1.5 },
      viewportMaxDim: 3840,
    }),
    '480p'
  );
  assert.equal(
    pickAutoQualityTier({
      availableTiers: [...allTiers],
      network: { effectiveType: '4g', downlinkMbps: 40 },
      viewportMaxDim: 3840,
    }),
    '2160p'
  );
  assert.equal(
    pickAutoQualityTier({
      availableTiers: [...allTiers],
      network: { effectiveType: '4g', downlinkMbps: 40 },
      viewportMaxDim: 3840,
      stallCount: 2,
    }),
    '1080p'
  );
  // Manual preference on a lower-resolution clip picks highest <= requested, never upscales
  const prefOn720 = resolveRenditionForPreference({
    options: sanitized720,
    preference: '2160p',
  });
  assert.equal(prefOn720?.quality, '720p');
  console.log('✓ Test 3: Auto adaptive slow-network fallback & stall step-down passed');

  // 4. Per-scope quality preference isolation (Feed, Trending, Discover, Profile)
  resetPlaybackControllerForTests();
  assert.equal(getSectionQualityPreference('feed'), 'auto');
  setSectionQualityPreference('feed', '2160p');
  setSectionQualityPreference('trending', '720p');
  setSectionQualityPreference('discover', '480p');
  setSectionQualityPreference('profile', '1080p');
  assert.equal(getSectionQualityPreference('feed'), '2160p');
  assert.equal(getSectionQualityPreference('trending'), '720p');
  assert.equal(getSectionQualityPreference('discover'), '480p');
  assert.equal(getSectionQualityPreference('profile'), '1080p');
  resetPlaybackControllerForTests();
  console.log('✓ Test 4: Independent quality preference isolation per section passed');

  // 5. Real FFmpeg genuine 4K upload processing, audio preservation, non-upscaling & downscale rendition
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-4k-test-'));
  try {
    const uploadsDir = path.join(tmpRoot, 'uploads');
    const originalsDir = path.join(uploadsDir, 'originals');
    const thumbsDir = path.join(uploadsDir, 'thumbs');
    const sample4k = path.join(tmpRoot, 'sample_4k.mp4');
    const sample720 = path.join(tmpRoot, 'sample_720.mp4');

    makeSyntheticMp4(sample4k, 3840, 2160, '5.1', 1);
    const input4kBuf = fs.readFileSync(sample4k);
    const proc4k = await processUploadedVideo({
      inputBuffer: input4kBuf,
      originalExt: '.mp4',
      uploadsDir,
      originalsDir,
      thumbsDir,
      baseId: 'test_uhd_4k',
      preserveOriginal: true,
    });
    assert.equal(proc4k.ok, true, `4K processing should succeed: ${proc4k.error || ''}`);
    assert.equal(proc4k.width, 3840);
    assert.equal(proc4k.height, 2160);
    assert.equal(proc4k.sourceWidth, 3840);
    assert.equal(proc4k.sourceHeight, 2160);
    assert.equal(proc4k.maxQuality, '2160p');
    assert.equal(proc4k.videoCodec, 'h264');
    assert.equal(proc4k.audioCodec, 'aac');
    assert.equal(proc4k.transcoded, false, 'Compatible 4K H.264/AAC MP4 should remux losslessly without downscaling');
    console.log('✓ Test 5: Genuine 4K UHD (3840×2160) H.264/AAC upload & lossless remux passed');

    // Downscale 4K -> 360p rendition and verify audio is preserved
    const down360Path = path.join(uploadsDir, 'renditions', 'test_uhd_4k', '360p.mp4');
    const gen360 = await generateVideoRenditionFile({
      inputPath: proc4k.outputFullPath!,
      outputPath: down360Path,
      targetTier: '360p',
      sourceWidth: 3840,
      sourceHeight: 2160,
      hasAudio: true,
    });
    assert.equal(gen360.ok, true, '4K -> 360p downscale should succeed');
    assert.equal(gen360.width, 640);
    assert.equal(gen360.height, 360);
    const probe360 = await probeMediaFile(down360Path);
    assert.equal(probe360.hasAudio, true, 'Downscaled 360p rendition must preserve audio');
    assert.equal(probe360.audioCodec, 'aac');
    assert.equal(probe360.videoCodec, 'h264');
    console.log('✓ Test 6: Downscaled 4K → 360p rendition preserves H.264/AAC audio passed');

    // Refuse upscaling 720p -> 2160p or 1080p
    makeSyntheticMp4(sample720, 1280, 720, '3.1', 1);
    const refuse4k = await generateVideoRenditionFile({
      inputPath: sample720,
      outputPath: path.join(tmpRoot, 'illegal_4k.mp4'),
      targetTier: '2160p',
      sourceWidth: 1280,
      sourceHeight: 720,
      hasAudio: true,
    });
    assert.equal(refuse4k.ok, false, 'Must refuse to upscale 720p to 2160p');
    const refuse1080 = await generateVideoRenditionFile({
      inputPath: sample720,
      outputPath: path.join(tmpRoot, 'illegal_1080.mp4'),
      targetTier: '1080p',
      sourceWidth: 1280,
      sourceHeight: 720,
      hasAudio: true,
    });
    assert.equal(refuse1080.ok, false, 'Must refuse to upscale 720p to 1080p');
    console.log('✓ Test 7: FFmpeg rendition generator strictly refuses upscaling 720p → 1080p/2160p passed');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  // 8. Static wiring invariants across player, server, upload, and camera
  const feedSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/FeedView.tsx'), 'utf8');
  assert(feedSrc.includes('data-testid="video-quality-toggle"'), 'FeedView must expose quality selector toggle');
  assert(feedSrc.includes('data-testid="video-quality-menu"'), 'FeedView must expose quality popover menu');
  assert(feedSrc.includes('qualitySwitchSnapshotRef'), 'FeedView must preserve timestamp & audio across quality switches');
  assert(feedSrc.includes('getSectionQualityPreference(resolvedScope)'), 'FeedView must isolate quality preference per scope');
  assert(feedSrc.includes('/api/media/renditions/'), 'FeedView must refresh background renditions when available');

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert(serverSrc.includes("app.get('/api/media/renditions/:mediaId'"), 'server.ts must expose renditions lookup API');
  assert(serverSrc.includes('enqueueVideoRenditionLadder('), 'server.ts must enqueue background rendition ladder');
  assert(serverSrc.includes("segments[0] !== 'renditions'"), 'server.ts must safely serve nested /uploads/renditions/* MP4 files');

  const camSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CameraCreateStudio.tsx'), 'utf8');
  assert(camSrc.includes('width: { ideal: 3840 }'), 'CameraCreateStudio must softly request 4K capture when supported');
  console.log('✓ Test 8: Static wiring invariants across FeedView, server, and CameraCreateStudio passed');

  console.log('\nALL 8 4K VIDEO QUALITY TESTS PASSED');
}

runTests().catch((err) => {
  console.error('4K VIDEO QUALITY TEST FAILED:', err);
  process.exit(1);
});
