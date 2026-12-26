import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isAudioFileNameOrMime } from '../src/lib/mediaUpload';

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  console.log(`PASS ${name}`);
}

async function runTests(): Promise<void> {
  await test('Recognizes audio metadata and legacy Firebase URLs', () => {
    assert.equal(isAudioFileNameOrMime('audio/mpeg', 'track.mp3'), true);
    assert.equal(isAudioFileNameOrMime('application/octet-stream', 'voice_note.m4a'), true);
    assert.equal(
      isAudioFileNameOrMime(
        'application/octet-stream',
        undefined,
        'https://firebasestorage.googleapis.com/v0/b/test/o/vybe-chat%2Faudio%2Ftrack.mp3?alt=media'
      ),
      true
    );
    assert.equal(isAudioFileNameOrMime('video/mp4', 'clip.mp4'), false);
  });

  await test('Keeps recognized chat audio inside the in-app player', async () => {
    const source = await readFile(
      new URL('../src/components/InboxView.tsx', import.meta.url),
      'utf8'
    );
    assert.match(source, /msg\.messageType === 'voice'/);
    assert.match(source, /isAudioFileNameOrMime\(msg\.mimeType, msg\.fileName \|\| msg\.text, msg\.mediaUrl\)/);
    assert.match(source, /<VoiceMessagePlayer/);
  });

  await test('Does not expose an external download link for recognized audio', async () => {
    const source = await readFile(
      new URL('../src/components/InboxView.tsx', import.meta.url),
      'utf8'
    );
    const audioBranch = source.slice(
      source.indexOf('const isAudioAttachment ='),
      source.indexOf('if (loading)', source.indexOf('if (isAudioAttachment'))
    );
    assert.equal(audioBranch.includes('<a'), false);
    assert.equal(audioBranch.includes('download='), false);
  });
}

runTests().catch((error) => {
  console.error(error);
  process.exit(1);
});
