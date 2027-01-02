import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Isolate SQLite test DB before importing server/store.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-i18n-test-'));
process.env.VYBE_DATA_DIR = tmpDir;
process.env.VYBE_DB_PATH = path.join(tmpDir, 'vybe-i18n-test.sqlite');

import {
  VYBE_LANGUAGE_CATALOGUE,
  getLanguageEntry,
  isRtlLanguage,
  normalizeLanguageCode,
  sanitizeUserLanguagePreferences,
} from '../src/data/languageCatalogue';
import {
  cuesToWebVtt,
  findActiveSubtitleCue,
  parseSubtitles,
  sanitizeCueText,
} from '../src/utils/subtitles';
import {
  buildTranslationCacheKey,
  getLanguageCatalogueWithCapabilities,
  setTranslationProvider,
  translateTextDeduplicated,
  type TranslationProvider,
} from '../server/translationService';
import {
  enqueueSubtitleJob,
  getCachedTranslation,
  getLatestSubtitleJob,
  getVideoSubtitleTrack,
  listVideoSubtitleTracks,
  saveCachedTranslation,
  updateSubtitleJobStatus,
  upsertVideoSubtitleTrack,
} from '../server/store';

async function runTests() {
  // 1. Exact 100-language catalogue integrity
  assert.equal(VYBE_LANGUAGE_CATALOGUE.length, 100, 'Catalogue must contain exactly 100 languages');
  assert.equal(VYBE_LANGUAGE_CATALOGUE[0].name, 'English');
  assert.equal(VYBE_LANGUAGE_CATALOGUE[1].name, 'Swahili');
  assert.equal(VYBE_LANGUAGE_CATALOGUE[99].name, 'Luxembourgish');

  const codes = new Set<string>();
  VYBE_LANGUAGE_CATALOGUE.forEach((entry, idx) => {
    assert.equal(entry.rank, idx + 1, `Rank mismatch at ${entry.name}`);
    assert.ok(!codes.has(entry.code), `Duplicate code: ${entry.code}`);
    codes.add(entry.code);
  });

  // 2. Alias normalization & RTL flags
  assert.equal(normalizeLanguageCode('zh-CN'), 'zh-Hans');
  assert.equal(normalizeLanguageCode('zh-TW'), 'zh-Hant');
  assert.equal(normalizeLanguageCode('fil'), 'tl');
  assert.equal(normalizeLanguageCode('iw'), 'he');
  assert.equal(normalizeLanguageCode('in'), 'id');
  assert.equal(normalizeLanguageCode('nb'), 'no');
  assert.equal(normalizeLanguageCode('klingon-99'), null);
  assert.equal(isRtlLanguage('ar'), true);
  assert.equal(isRtlLanguage('he'), true);
  assert.equal(isRtlLanguage('en'), false);
  assert.equal(getLanguageEntry('sw')?.name, 'Swahili');

  // 3. Language preference sanitization
  const sanitized = sanitizeUserLanguagePreferences({
    preferredLanguage: 'zh-CN',
    originalLanguage: 'invalid_code',
    autoTranslateComments: true,
    autoTranslateSubtitles: false,
    defaultSubtitlesOn: true,
  });
  assert.equal(sanitized.preferredLanguage, 'zh-Hans');
  assert.equal(sanitized.originalLanguage, 'auto');
  assert.equal(sanitized.autoTranslateComments, true);
  assert.equal(sanitized.defaultSubtitlesOn, true);

  // 4. SRT & WebVTT parsing + XSS sanitization
  const sampleSrt = [
    '1',
    '00:00:01,250 --> 00:00:04,500',
    'Habari <script>alert(1)</script><b>rafiki</b>!',
    '',
    '2',
    '00:00:05,000 --> 00:00:08,200',
    'Karibu kwenye Vybe Connect.',
  ].join('\n');

  const parsedSrt = parseSubtitles(sampleSrt);
  assert.equal(parsedSrt.ok, true);
  assert.equal(parsedSrt.detectedFormat, 'srt');
  assert.equal(parsedSrt.cues.length, 2);
  assert.equal(parsedSrt.cues[0].text, 'Habari rafiki!');
  assert.equal(parsedSrt.cues[0].startSec, 1.25);
  assert.equal(parsedSrt.cues[0].endSec, 4.5);

  const vttOut = cuesToWebVtt(parsedSrt.cues);
  assert.ok(vttOut.startsWith('WEBVTT\n\n'));
  const parsedVtt = parseSubtitles(`WEBVTT\n\nNOTE ignore me\n\n${vttOut.replace('WEBVTT\n\n', '')}`);
  assert.equal(parsedVtt.ok, true);
  assert.equal(parsedVtt.detectedFormat, 'vtt');
  assert.equal(parsedVtt.cues.length, 2);
  assert.equal(parsedVtt.cues[1].startSec, 5);
  assert.equal(parsedVtt.cues[1].endSec, 8.2);

  assert.equal(sanitizeCueText('<img src=x onerror=alert(1)>Hello\u0000 World'), 'Hello World');
  assert.equal(parseSubtitles('').ok, false);

  // 5. Binary search cue lookup
  assert.equal(findActiveSubtitleCue(parsedSrt.cues, 0.5), null);
  assert.equal(findActiveSubtitleCue(parsedSrt.cues, 2.0)?.index, 1);
  assert.equal(findActiveSubtitleCue(parsedSrt.cues, 4.75), null);
  assert.equal(findActiveSubtitleCue(parsedSrt.cues, 6.1)?.index, 2);
  assert.equal(findActiveSubtitleCue(parsedSrt.cues, 12.0), null);

  // 6. Deduplicated translation requests + SQLite cache + unsupported language rejection
  let providerCalls = 0;
  const mockProvider: TranslationProvider = {
    id: 'mock-translator-v1',
    isConfigured: () => true,
    supportsLanguage: (code) => (getLanguageEntry(code) ? 'verified' : 'unsupported'),
    async translateText({ text, targetLanguageCode }) {
      providerCalls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return {
        ok: true,
        translatedText: `[${targetLanguageCode}] ${text}`,
        sourceLanguageCode: 'sw',
        sourceLanguageName: 'Swahili',
        targetLanguageCode,
        targetLanguageName: getLanguageEntry(targetLanguageCode)?.name || targetLanguageCode,
        provider: this.id,
        cached: false,
        sameLanguage: false,
        supportStatus: 'verified',
      };
    },
    async translateCues({ cues, targetLanguageCode }) {
      return {
        ok: true,
        provider: this.id,
        cues: cues.map((c) => ({ ...c, text: `[${targetLanguageCode}] ${c.text}` })),
      };
    },
  };
  setTranslationProvider(mockProvider);

  const cap = getLanguageCatalogueWithCapabilities();
  assert.equal(cap.totalLanguages, 100);
  assert.equal(cap.translationConfigured, true);

  const readCache = (k: string) => {
    const hit = getCachedTranslation(k);
    if (!hit) return null;
    return {
      ok: true,
      translatedText: hit.translatedText,
      sourceLanguageCode: hit.sourceLanguageCode,
      sourceLanguageName: hit.sourceLanguageName,
      targetLanguageCode: hit.targetLanguageCode,
      targetLanguageName: hit.targetLanguageName,
      provider: hit.providerId,
      cached: true,
      sameLanguage: hit.sameLanguage,
      supportStatus: hit.supportStatus,
    };
  };
  const writeCache = (k: string, entry: Awaited<ReturnType<TranslationProvider['translateText']>>) => {
    if (!entry.ok || !entry.translatedText) return;
    saveCachedTranslation({
      cacheKey: k,
      providerId: entry.provider,
      sourceLanguageCode: entry.sourceLanguageCode || 'auto',
      sourceLanguageName: entry.sourceLanguageName || 'Unknown',
      targetLanguageCode: entry.targetLanguageCode || 'en',
      targetLanguageName: entry.targetLanguageName || 'English',
      translatedText: entry.translatedText,
      sameLanguage: entry.sameLanguage,
      supportStatus: entry.supportStatus,
    });
  };

  // Fire 5 concurrent identical requests -> provider must be called exactly ONCE
  const concurrent = await Promise.all(
    Array.from({ length: 5 }, () =>
      translateTextDeduplicated({
        text: 'Poa sana!',
        targetLanguageCode: 'en',
        readCache,
        writeCache,
      })
    )
  );
  assert.equal(providerCalls, 1, 'Concurrent identical requests must be deduplicated');
  assert.equal(concurrent[0].translatedText, '[en] Poa sana!');

  // Next call hits SQLite persistent cache
  const cacheHit = await translateTextDeduplicated({
    text: 'Poa sana!',
    targetLanguageCode: 'en',
    readCache,
    writeCache,
  });
  assert.equal(providerCalls, 1, 'Cached translation must not call provider again');
  assert.equal(cacheHit.cached, true);
  assert.ok(
    getCachedTranslation(
      buildTranslationCacheKey({
        text: 'Poa sana!',
        targetLanguageCode: 'en',
        providerId: 'mock-translator-v1',
      })
    )
  );

  // Unsupported language must be explicitly rejected (no silent substitution)
  const unsupported = await translateTextDeduplicated({
    text: 'Hello',
    targetLanguageCode: 'xx-INVALID',
  });
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.errorCode, 'unsupported_language');

  // 7. SQLite subtitle tracks & job lifecycle
  const savedOrig = upsertVideoSubtitleTrack({
    videoId: 'vid_test_1',
    languageCode: 'sw',
    sourceType: 'creator',
    isOriginal: true,
    cues: parsedSrt.cues,
    provider: 'creator-upload',
    createdByUid: 'user_123',
  });
  assert.equal(savedOrig.isOriginal, true);
  assert.equal(savedOrig.cues.length, 2);

  upsertVideoSubtitleTrack({
    videoId: 'vid_test_1',
    languageCode: 'en',
    sourceType: 'translated',
    sourceLanguageCode: 'sw',
    isOriginal: false,
    cues: parsedSrt.cues.map((c) => ({ ...c, text: `[en] ${c.text}` })),
    provider: 'mock-translator-v1',
  });

  const tracks = listVideoSubtitleTracks('vid_test_1');
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].isOriginal, true);
  assert.equal(getVideoSubtitleTrack('vid_test_1', 'en')?.sourceType, 'translated');

  const job = enqueueSubtitleJob({
    videoId: 'vid_test_1',
    requestedByUid: 'user_123',
    languageHint: 'sw',
  });
  assert.equal(job.status, 'queued');
  updateSubtitleJobStatus({ jobId: job.id, status: 'processing' });
  assert.equal(getLatestSubtitleJob('vid_test_1')?.status, 'processing');
  updateSubtitleJobStatus({ jobId: job.id, status: 'ready', detectedLanguageCode: 'sw' });
  const finalJob = getLatestSubtitleJob('vid_test_1');
  assert.equal(finalJob?.status, 'ready');
  assert.equal(finalJob?.detectedLanguageCode, 'sw');

  console.log('ALL translation_and_subtitles tests PASSED');
}

runTests()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup
    }
  });
