import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { classifyVideoUrl, isDirectlyPlayableVideoUrl } from '../src/utils/videoUrl';
import {
  claimAudioFocus,
  getActiveFeedVideoId,
  getActivePlaybackId,
  getPersistedVolume,
  getRegisteredMediaCount,
  pauseAndReleaseMediaElement,
  registerMediaElement,
  releaseAudioFocus,
  resetPlaybackControllerForTests,
  setActiveFeedVideoId,
  setPersistedVolume,
  stopAllPlayback,
  unregisterMediaElement,
} from '../src/lib/mediaPlaybackManager';
import {
  parseHttpByteRange,
  sendBufferWithByteRange,
  sendFileWithByteRange,
} from '../server/videoProcessor';

interface MockMediaEl {
  paused: boolean;
  muted: boolean;
  srcRemoved: boolean;
  loadCalled: number;
  pauseCalled: number;
  pause: () => void;
  removeAttribute: (name: string) => void;
  load: () => void;
}

function createMockMedia(): MockMediaEl {
  const el: MockMediaEl = {
    paused: false,
    muted: false,
    srcRemoved: false,
    loadCalled: 0,
    pauseCalled: 0,
    pause() {
      el.paused = true;
      el.pauseCalled += 1;
    },
    removeAttribute(name: string) {
      if (name === 'src') el.srcRemoved = true;
    },
    load() {
      el.loadCalled += 1;
    },
  };
  return el;
}

function createMockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: Buffer = Buffer.alloc(0);
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const chunks: Buffer[] = [];
  const res = {
    headersSent: false,
    setHeader(key: string, val: string) {
      headers.set(key.toLowerCase(), String(val));
      return res;
    },
    getHeader(key: string) {
      return headers.get(key.toLowerCase());
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    write(chunk: Buffer | string) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    },
    end(chunk?: Buffer | string) {
      if (chunk !== undefined) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      body = Buffer.concat(chunks);
      res.headersSent = true;
      resolveDone();
      return res;
    },
    json(payload: unknown) {
      headers.set('content-type', 'application/json');
      return res.end(JSON.stringify(payload));
    },
    on() {
      return res;
    },
    once() {
      return res;
    },
    emit() {
      return false;
    },
    removeListener() {
      return res;
    },
    destroy() {
      resolveDone();
      return res;
    },
  };

  return {
    res: res as unknown as Response,
    done,
    getStatus: () => statusCode,
    getHeaders: () => headers,
    getBody: () => body,
  };
}

async function runTests() {
  let passed = 0;

  // 1. URL classification tests
  {
    assert.deepEqual(
      classifyVideoUrl('https://firebasestorage.googleapis.com/v0/b/my-app/o/vybe-uploads%2Fvideos%2Fu1%2Fv.mp4?alt=media&token=abc'),
      { playable: true, kind: 'direct_firebase' }
    );
    assert.deepEqual(
      classifyVideoUrl('https://storage.googleapis.com/bucket/video.mp4'),
      { playable: true, kind: 'direct_firebase' }
    );
    assert.deepEqual(
      classifyVideoUrl('https://my-app.firebasestorage.app/o/test.mp4'),
      { playable: true, kind: 'direct_firebase' }
    );
    assert.deepEqual(
      classifyVideoUrl('/uploads/videos/sample.mp4'),
      { playable: true, kind: 'direct_same_origin' }
    );
    assert.deepEqual(
      classifyVideoUrl('/api/media/stream/123'),
      { playable: true, kind: 'direct_same_origin' }
    );
    assert.deepEqual(
      classifyVideoUrl('/api/media/private/abc123'),
      { playable: true, kind: 'direct_private' }
    );
    assert.deepEqual(
      classifyVideoUrl('https://cdn.example.com/media/clip.mp4?v=1'),
      { playable: true, kind: 'direct_https' }
    );
    assert.deepEqual(
      classifyVideoUrl('https://cdn.example.com/media/clip.webm'),
      { playable: true, kind: 'direct_https' }
    );
    assert.deepEqual(
      classifyVideoUrl('', 'vybe-uploads/videos/user1/clip.mp4'),
      { playable: true, kind: 'direct_firebase' }
    );

    // Reject external social-media sharing webpages
    const externalPages = [
      'https://www.tiktok.com/@creator/video/1234567890',
      'https://vm.tiktok.com/ZMabcdef/',
      'https://www.instagram.com/reel/CxYz123/',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://www.facebook.com/watch/?v=123456',
      'https://x.com/user/status/123456',
      'https://vimeo.com/123456789',
      'https://www.reddit.com/r/videos/comments/abc123/test/',
      'https://example.com/watch/video.html',
      'https://example.com/player.php?id=5',
    ];
    for (const url of externalPages) {
      const res = classifyVideoUrl(url);
      assert.equal(res.playable, false, `Expected webpage URL to be rejected: ${url}`);
      assert.equal(res.kind, 'external_webpage', `Expected external_webpage for: ${url}`);
      assert.ok(res.reason && res.reason.length > 10);
      assert.equal(isDirectlyPlayableVideoUrl(url), false);
    }

    // Reject expired blobs, missing URLs, unsafe schemes
    assert.equal(classifyVideoUrl('blob:https://example.com/1234').kind, 'expired_blob');
    assert.equal(classifyVideoUrl('').kind, 'missing');
    assert.equal(classifyVideoUrl('javascript:alert(1)').kind, 'invalid');
    assert.equal(classifyVideoUrl('data:text/html,<h1>hi</h1>').kind, 'invalid');
    assert.equal(classifyVideoUrl('not-a-valid-url').kind, 'invalid');

    // Allow direct MP4 hosted on an otherwise restricted hostname if path explicitly ends with .mp4
    assert.equal(isDirectlyPlayableVideoUrl('https://vimeo.com/direct/clip.mp4'), true);
    passed += 1;
    console.log('✓ Test 1: Video URL classification & external webpage rejection passed');
  }

  // 2. Centralized playback controller lifecycle tests
  {
    resetPlaybackControllerForTests();
    const v1 = createMockMedia();
    const v2 = createMockMedia();
    const bgAudio = createMockMedia();
    let v1Stops = 0;
    let v2Stops = 0;
    let bgStops = 0;

    registerMediaElement('feed-video-p1', v1 as unknown as HTMLMediaElement, () => {
      v1Stops += 1;
      v1.pause();
    }, 'feed_video');
    registerMediaElement('feed-video-p2', v2 as unknown as HTMLMediaElement, () => {
      v2Stops += 1;
      v2.pause();
    }, 'feed_video');
    registerMediaElement('home-bg-audio', bgAudio as unknown as HTMLMediaElement, () => {
      bgStops += 1;
      bgAudio.pause();
    }, 'feed_audio');
    assert.equal(getRegisteredMediaCount(), 3);

    // Activating p1 pauses p2 and bgAudio
    setActiveFeedVideoId('p1');
    assert.equal(getActiveFeedVideoId(), 'feed-video-p1');
    assert.equal(v2.paused, true);
    assert.equal(v2.muted, true);
    assert.equal(v2Stops, 1);
    assert.equal(v1.paused, false);

    // Claiming audio focus for p1 stops bgAudio
    claimAudioFocus('feed-video-p1', () => {
      v1Stops += 1;
      v1.pause();
    });
    assert.equal(getActivePlaybackId(), 'feed-video-p1');
    assert.equal(bgAudio.paused, true);
    assert.equal(bgStops, 1);

    // Custom sound overlay with preserveFeedVideo keeps v1 unpaused!
    v1.paused = false;
    v1.muted = false;
    claimAudioFocus(
      'home-bg-audio',
      () => {
        bgStops += 1;
        bgAudio.pause();
      },
      { preserveFeedVideo: true }
    );
    assert.equal(v1.paused, false, 'preserveFeedVideo must NOT pause the active video element');

    // Switching active video to p2 immediately pauses & mutes p1
    v1.paused = false;
    v2.paused = false;
    setActiveFeedVideoId('p2');
    assert.equal(getActiveFeedVideoId(), 'feed-video-p2');
    assert.equal(v1.paused, true);
    assert.equal(v1.muted, true);
    assert.equal(v2.paused, false);

    // stopAllPlayback pauses every registered element (e.g., navigating to Profile/Chat)
    v1.paused = false;
    v2.paused = false;
    bgAudio.paused = false;
    stopAllPlayback();
    assert.equal(v1.paused, true);
    assert.equal(v2.paused, true);
    assert.equal(bgAudio.paused, true);
    assert.equal(getActivePlaybackId(), null);

    // stopAllPlayback with exceptId preserves target (e.g., switching to Live)
    v1.paused = false;
    v2.paused = false;
    stopAllPlayback('feed-video-p2');
    assert.equal(v1.paused, true);
    assert.equal(v2.paused, false);

    // Unregister cleans up activeFeedVideoId and focus
    unregisterMediaElement('feed-video-p2');
    assert.equal(getActiveFeedVideoId(), null);
    assert.equal(getRegisteredMediaCount(), 2);

    // releaseAudioFocus clears only matching ID
    claimAudioFocus('feed-video-p1', () => {});
    releaseAudioFocus('other-id');
    assert.equal(getActivePlaybackId(), 'feed-video-p1');
    releaseAudioFocus('feed-video-p1');
    assert.equal(getActivePlaybackId(), null);

    // pauseAndReleaseMediaElement clears src & reloads decoder
    const rel = createMockMedia();
    pauseAndReleaseMediaElement(rel as unknown as HTMLMediaElement, { releaseSource: true });
    assert.equal(rel.paused, true);
    assert.equal(rel.muted, true);
    assert.equal(rel.srcRemoved, true);
    assert.equal(rel.loadCalled, 1);

    // Volume persistence & clamping
    assert.equal(setPersistedVolume(0.45), 0.45);
    assert.equal(getPersistedVolume(), 0.45);
    assert.equal(setPersistedVolume(2.5), 1);
    assert.equal(setPersistedVolume(-1), 0);
    setPersistedVolume(0.9);

    resetPlaybackControllerForTests();
    passed += 1;
    console.log('✓ Test 2: Centralized playback controller & audio lifecycle passed');
  }

  // 3. HTTP Byte-Range parsing & buffer streaming (200 / 206 / 416 / HEAD)
  {
    const sample = Buffer.from('0123456789ABCDEF'); // 16 bytes
    assert.deepEqual(parseHttpByteRange(undefined, 16), {
      status: 200,
      start: 0,
      end: 15,
      length: 16,
      total: 16,
    });
    assert.deepEqual(parseHttpByteRange('bytes=0-3', 16), {
      status: 206,
      start: 0,
      end: 3,
      length: 4,
      total: 16,
    });
    assert.deepEqual(parseHttpByteRange('bytes=10-', 16), {
      status: 206,
      start: 10,
      end: 15,
      length: 6,
      total: 16,
    });
    assert.deepEqual(parseHttpByteRange('bytes=-4', 16), {
      status: 206,
      start: 12,
      end: 15,
      length: 4,
      total: 16,
    });
    assert.equal(parseHttpByteRange('bytes=99-120', 16).status, 416);

    // sendBufferWithByteRange 206
    const m206 = createMockRes();
    sendBufferWithByteRange(
      { method: 'GET', headers: { range: 'bytes=4-9' } } as unknown as Request,
      m206.res,
      sample,
      'video/mp4'
    );
    await m206.done;
    assert.equal(m206.getStatus(), 206);
    assert.equal(m206.getBody().toString(), '456789');
    assert.equal(m206.getHeaders().get('accept-ranges'), 'bytes');
    assert.equal(m206.getHeaders().get('vary'), 'Range');
    assert.equal(
      m206.getHeaders().get('access-control-expose-headers'),
      'Accept-Ranges, Content-Range, Content-Length'
    );
    assert.equal(m206.getHeaders().get('content-range'), 'bytes 4-9/16');
    assert.equal(m206.getHeaders().get('content-length'), '6');

    // sendBufferWithByteRange 416
    const m416 = createMockRes();
    sendBufferWithByteRange(
      { method: 'GET', headers: { range: 'bytes=200-300' } } as unknown as Request,
      m416.res,
      sample,
      'video/mp4'
    );
    await m416.done;
    assert.equal(m416.getStatus(), 416);
    assert.equal(m416.getHeaders().get('content-range'), 'bytes */16');

    // sendBufferWithByteRange HEAD
    const mHead = createMockRes();
    sendBufferWithByteRange(
      { method: 'HEAD', headers: {} } as unknown as Request,
      mHead.res,
      sample,
      'video/mp4'
    );
    await mHead.done;
    assert.equal(mHead.getStatus(), 200);
    assert.equal(mHead.getBody().length, 0);
    assert.equal(mHead.getHeaders().get('content-length'), '16');

    passed += 1;
    console.log('✓ Test 3: HTTP Range buffer responses (200/206/416/HEAD + headers) passed');
  }

  // 4. sendFileWithByteRange streaming test with temp file
  {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-range-test-'));
    const tmpFile = path.join(tmpDir, 'sample.mp4');
    try {
      const payload = Buffer.from('abcdefghijklmnopqrstuvwxyz0123456789'); // 36 bytes
      fs.writeFileSync(tmpFile, payload);

      const mFile = createMockRes();
      sendFileWithByteRange(
        { method: 'GET', headers: { range: 'bytes=26-35' } } as unknown as Request,
        mFile.res,
        tmpFile,
        'video/mp4'
      );
      await mFile.done;
      assert.equal(mFile.getStatus(), 206);
      assert.equal(mFile.getBody().toString(), '0123456789');
      assert.equal(mFile.getHeaders().get('accept-ranges'), 'bytes');
      assert.equal(mFile.getHeaders().get('vary'), 'Range');
      assert.equal(
        mFile.getHeaders().get('access-control-expose-headers'),
        'Accept-Ranges, Content-Range, Content-Length'
      );
      assert.equal(mFile.getHeaders().get('content-range'), 'bytes 26-35/36');
      assert.ok(mFile.getHeaders().get('etag'));
      assert.ok(mFile.getHeaders().get('last-modified'));

      // Missing file returns 404
      const m404 = createMockRes();
      sendFileWithByteRange(
        { method: 'GET', headers: {} } as unknown as Request,
        m404.res,
        path.join(tmpDir, 'missing.mp4'),
        'video/mp4'
      );
      await m404.done;
      assert.equal(m404.getStatus(), 404);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    passed += 1;
    console.log('✓ Test 4: File Byte-Range streaming & 404 handling passed');
  }

  console.log(`\nALL ${passed} VIDEO PLAYBACK TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('VIDEO PLAYBACK TEST FAILED:', err);
  process.exit(1);
});
