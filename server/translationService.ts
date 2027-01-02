import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  LanguageSupportStatus,
  VYBE_LANGUAGE_CATALOGUE,
  getLanguageEntry,
  normalizeLanguageCode,
} from '../src/data/languageCatalogue';
import { SubtitleCue, sanitizeCueText } from '../src/utils/subtitles';

export interface TextTranslationResult {
  ok: boolean;
  translatedText?: string;
  sourceLanguageCode?: string;
  sourceLanguageName?: string;
  targetLanguageCode?: string;
  targetLanguageName?: string;
  provider: string;
  cached?: boolean;
  sameLanguage?: boolean;
  supportStatus?: LanguageSupportStatus;
  errorCode?:
    | 'invalid_input'
    | 'unsupported_language'
    | 'provider_unconfigured'
    | 'provider_error';
  error?: string;
}

export interface SubtitleTranscriptionResult {
  ok: boolean;
  detectedLanguageCode?: string;
  detectedLanguageName?: string;
  cues?: SubtitleCue[];
  provider: string;
  errorCode?: 'provider_unconfigured' | 'unsupported_language' | 'empty_audio' | 'provider_error';
  error?: string;
}

export interface TranslationProvider {
  readonly id: string;
  isConfigured(): boolean;
  supportsLanguage(code: string): LanguageSupportStatus;
  translateText(params: {
    text: string;
    targetLanguageCode: string;
    sourceLanguageHint?: string | null;
  }): Promise<TextTranslationResult>;
  translateCues(params: {
    cues: SubtitleCue[];
    sourceLanguageCode: string;
    targetLanguageCode: string;
  }): Promise<{
    ok: boolean;
    cues?: SubtitleCue[];
    provider: string;
    errorCode?: TextTranslationResult['errorCode'];
    error?: string;
  }>;
}

export interface SpeechToTextProvider {
  readonly id: string;
  isConfigured(): boolean;
  supportsLanguage(code: string): LanguageSupportStatus;
  transcribeAudioToCues(params: {
    audioBuffer: Buffer;
    mimeType: string;
    durationSec?: number;
    languageHint?: string | null;
  }): Promise<SubtitleTranscriptionResult>;
}

const MAX_COMMENT_TRANSLATION_CHARS = 1200;
const CUE_BATCH_SIZE = 35;

// Single module-scope clients (text default v1 + dedicated v1beta audio client for gemini-3.5-transcribe).
let cachedTextClient: GoogleGenAI | null = null;
let cachedTextKey = '';
let cachedAudioClient: GoogleGenAI | null = null;
let cachedAudioKey = '';

function getGeminiTextClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedTextClient || cachedTextKey !== apiKey) {
    cachedTextClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    cachedTextKey = apiKey;
  }
  return cachedTextClient;
}

function getGeminiAudioClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAudioClient || cachedAudioKey !== apiKey) {
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    cachedAudioKey = apiKey;
  }
  return cachedAudioClient;
}

function safeParseJsonObject(raw: string | undefined | null): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function buildTranslationCacheKey(params: {
  text: string;
  targetLanguageCode: string;
  sourceLanguageHint?: string | null;
  providerId: string;
}): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${params.providerId}|${params.sourceLanguageHint || 'auto'}|${params.targetLanguageCode}|${params.text.trim()}`)
    .digest('hex');
  return hash;
}

export class GeminiTranslationProvider implements TranslationProvider {
  readonly id = 'gemini-helium';

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY?.trim());
  }

  supportsLanguage(code: string): LanguageSupportStatus {
    const entry = getLanguageEntry(code);
    return entry ? entry.translationStatus : 'unsupported';
  }

  async translateText(params: {
    text: string;
    targetLanguageCode: string;
    sourceLanguageHint?: string | null;
  }): Promise<TextTranslationResult> {
    const text = String(params.text || '').trim().slice(0, MAX_COMMENT_TRANSLATION_CHARS);
    if (!text) {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'invalid_input',
        error: 'Text to translate cannot be empty.',
      };
    }

    const targetEntry = getLanguageEntry(params.targetLanguageCode);
    if (!targetEntry || targetEntry.translationStatus === 'unsupported') {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'unsupported_language',
        error: `Target language "${params.targetLanguageCode}" is not supported by the translation provider.`,
      };
    }

    const ai = getGeminiTextClient();
    if (!ai) {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'provider_unconfigured',
        error: 'Translation service is temporarily unavailable on the server.',
      };
    }

    const sourceHintEntry = params.sourceLanguageHint ? getLanguageEntry(params.sourceLanguageHint) : undefined;
    const prompt = [
      `Detect the original language of the user comment below and translate it naturally into ${targetEntry.name} (${targetEntry.code}).`,
      sourceHintEntry ? `Source language hint: ${sourceHintEntry.name} (${sourceHintEntry.code}).` : '',
      'Rules:',
      '- Preserve mentions (@handle), hashtags (#tag), URLs, numbers, and emojis accurately.',
      '- Do not add commentary or explanations.',
      '- If the comment is already written in the target language, return the exact original text and set sameLanguage=true.',
      '- Return strictly valid JSON matching the schema.',
      `Comment:\n"""\n${text}\n"""`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'You are a precise multilingual social-media translator. Output only JSON matching the requested schema.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedLanguageCode: { type: 'string' },
              detectedLanguageName: { type: 'string' },
              translatedText: { type: 'string' },
              sameLanguage: { type: 'boolean' },
            },
            required: ['detectedLanguageCode', 'translatedText', 'sameLanguage'],
          },
        },
        store: false,
      });

      const parsed = safeParseJsonObject(interaction.output_text);
      if (!parsed || typeof parsed.translatedText !== 'string') {
        return {
          ok: false,
          provider: this.id,
          errorCode: 'provider_error',
          error: 'Translation response could not be parsed. Please try again.',
        };
      }

      const detectedNorm =
        normalizeLanguageCode(String(parsed.detectedLanguageCode || '')) ||
        sourceHintEntry?.code ||
        'en';
      const detectedEntry = getLanguageEntry(detectedNorm);
      const translatedText = sanitizeCueText(parsed.translatedText) || String(parsed.translatedText).trim();
      const sameLanguage = Boolean(parsed.sameLanguage) || detectedNorm === targetEntry.code;

      return {
        ok: true,
        translatedText: sameLanguage ? text : translatedText,
        sourceLanguageCode: detectedEntry?.code || detectedNorm,
        sourceLanguageName:
          detectedEntry?.name || String(parsed.detectedLanguageName || detectedNorm),
        targetLanguageCode: targetEntry.code,
        targetLanguageName: targetEntry.name,
        provider: this.id,
        cached: false,
        sameLanguage,
        supportStatus: targetEntry.translationStatus,
      };
    } catch (err) {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'provider_error',
        error: err instanceof Error ? err.message.slice(0, 180) : 'Translation request failed.',
      };
    }
  }

  async translateCues(params: {
    cues: SubtitleCue[];
    sourceLanguageCode: string;
    targetLanguageCode: string;
  }): Promise<{
    ok: boolean;
    cues?: SubtitleCue[];
    provider: string;
    errorCode?: TextTranslationResult['errorCode'];
    error?: string;
  }> {
    const targetEntry = getLanguageEntry(params.targetLanguageCode);
    if (!targetEntry || targetEntry.translationStatus === 'unsupported') {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'unsupported_language',
        error: `Target subtitle language "${params.targetLanguageCode}" is not supported.`,
      };
    }

    const ai = getGeminiTextClient();
    if (!ai) {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'provider_unconfigured',
        error: 'Subtitle translation service is temporarily unavailable on the server.',
      };
    }

    const sourceEntry = getLanguageEntry(params.sourceLanguageCode);
    const outCues: SubtitleCue[] = [];

    for (let i = 0; i < params.cues.length; i += CUE_BATCH_SIZE) {
      const batch = params.cues.slice(i, i + CUE_BATCH_SIZE);
      const compactInput = batch.map((c) => ({ id: c.index, text: c.text }));

      try {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: [
            `Translate each subtitle cue from ${sourceEntry?.name || params.sourceLanguageCode} into ${targetEntry.name} (${targetEntry.code}).`,
            'Keep every id identical and return concise, natural subtitle lines suitable for on-screen reading.',
            `Cues JSON:\n${JSON.stringify(compactInput)}`,
          ].join('\n\n'),
          system_instruction:
            'You translate timestamped video subtitles while preserving cue order and IDs. Output strictly valid JSON.',
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'integer' },
                      text: { type: 'string' },
                    },
                    required: ['id', 'text'],
                  },
                },
              },
              required: ['items'],
            },
          },
          store: false,
        });

        const parsed = safeParseJsonObject(interaction.output_text);
        const items = Array.isArray(parsed?.items) ? (parsed!.items as Array<{ id: number; text: string }>) : [];
        const byId = new Map<number, string>();
        for (const item of items) {
          if (item && typeof item.id === 'number' && typeof item.text === 'string') {
            byId.set(item.id, sanitizeCueText(item.text));
          }
        }

        for (const cue of batch) {
          const translated = byId.get(cue.index);
          if (!translated) {
            return {
              ok: false,
              provider: this.id,
              errorCode: 'provider_error',
              error: 'Incomplete subtitle translation returned. Please retry.',
            };
          }
          outCues.push({
            index: cue.index,
            startSec: cue.startSec,
            endSec: cue.endSec,
            text: translated,
          });
        }
      } catch (err) {
        return {
          ok: false,
          provider: this.id,
          errorCode: 'provider_error',
          error: err instanceof Error ? err.message.slice(0, 180) : 'Subtitle translation failed.',
        };
      }
    }

    return { ok: true, cues: outCues, provider: this.id };
  }
}

export class GeminiSpeechToTextProvider implements SpeechToTextProvider {
  readonly id = 'gemini-3.5-transcribe';

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY?.trim());
  }

  supportsLanguage(code: string): LanguageSupportStatus {
    const entry = getLanguageEntry(code);
    return entry ? entry.asrStatus : 'unsupported';
  }

  async transcribeAudioToCues(params: {
    audioBuffer: Buffer;
    mimeType: string;
    durationSec?: number;
    languageHint?: string | null;
  }): Promise<SubtitleTranscriptionResult> {
    if (!params.audioBuffer || params.audioBuffer.length < 128) {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'empty_audio',
        error: 'No spoken audio track was found for this video.',
      };
    }

    const audioAi = getGeminiAudioClient();
    const textAi = getGeminiTextClient();
    if (!audioAi || !textAi) {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'provider_unconfigured',
        error: 'Automatic subtitle transcription is temporarily unavailable on the server.',
      };
    }

    const hintEntry = params.languageHint ? getLanguageEntry(params.languageHint) : undefined;
    if (params.languageHint && params.languageHint !== 'auto' && (!hintEntry || hintEntry.asrStatus === 'unsupported')) {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'unsupported_language',
        error: `Speech recognition for "${params.languageHint}" is not supported.`,
      };
    }

    try {
      // Step 1: Transcribe audio using gemini-3.5-transcribe on v1beta audio client.
      const base64Audio = params.audioBuffer.toString('base64');
      const transcribeResp = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: base64Audio,
            mime_type: params.mimeType || 'audio/mp3',
          },
          {
            type: 'text',
            text: hintEntry
              ? `Transcribe all spoken words in this audio accurately in its original spoken language (hint: ${hintEntry.name}). Include approximate sentence breaks.`
              : 'Transcribe all spoken words in this audio accurately in its original spoken language. Include approximate sentence breaks.',
          },
        ],
        store: false,
      });

      const transcriptText = String(transcribeResp.output_text || '').trim();
      if (!transcriptText) {
        return {
          ok: false,
          provider: this.id,
          errorCode: 'empty_audio',
          error: 'No clear speech was detected in this video.',
        };
      }

      // Step 2: Detect spoken language and segment transcript into synchronized subtitle cues.
      const totalSec = Math.max(2, Number(params.durationSec || 0) || Math.max(4, Math.ceil(transcriptText.split(/\s+/).length / 2.4)));
      const segmentResp = await textAi.interactions.create({
        model: 'gemini-helium',
        input: [
          `Detect the language of the transcript below and split it into readable subtitle cues spanning 0 to ${totalSec.toFixed(1)} seconds.`,
          'Keep cues short (1-2 lines max, ~2 to 5 seconds each), non-overlapping, strictly ascending, and faithful verbatim to the transcript.',
          `Transcript:\n"""\n${transcriptText.slice(0, 12000)}\n"""`,
        ].join('\n\n'),
        system_instruction: 'Return strictly valid JSON matching the requested schema.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedLanguageCode: { type: 'string' },
              detectedLanguageName: { type: 'string' },
              cues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    startSec: { type: 'number' },
                    endSec: { type: 'number' },
                    text: { type: 'string' },
                  },
                  required: ['startSec', 'endSec', 'text'],
                },
              },
            },
            required: ['detectedLanguageCode', 'cues'],
          },
        },
        store: false,
      });

      const parsed = safeParseJsonObject(segmentResp.output_text);
      const rawCues = Array.isArray(parsed?.cues)
        ? (parsed!.cues as Array<{ startSec: number; endSec: number; text: string }>)
        : [];
      const cues: SubtitleCue[] = [];
      let prevEnd = 0;

      for (const rc of rawCues) {
        const clean = sanitizeCueText(rc?.text || '');
        if (!clean) continue;
        const start = Math.max(prevEnd, Number(rc.startSec) || prevEnd);
        const end = Math.max(start + 0.5, Math.min(totalSec + 1, Number(rc.endSec) || start + 2.5));
        cues.push({
          index: cues.length + 1,
          startSec: Math.round(start * 1000) / 1000,
          endSec: Math.round(end * 1000) / 1000,
          text: clean,
        });
        prevEnd = end;
      }

      if (cues.length === 0) {
        return {
          ok: false,
          provider: this.id,
          errorCode: 'provider_error',
          error: 'Could not generate timed subtitle cues from speech.',
        };
      }

      const detectedCode =
        normalizeLanguageCode(String(parsed?.detectedLanguageCode || '')) ||
        hintEntry?.code ||
        'en';
      const detectedEntry = getLanguageEntry(detectedCode);

      return {
        ok: true,
        detectedLanguageCode: detectedEntry?.code || detectedCode,
        detectedLanguageName:
          detectedEntry?.name || String(parsed?.detectedLanguageName || detectedCode),
        cues,
        provider: this.id,
      };
    } catch (err) {
      return {
        ok: false,
        provider: this.id,
        errorCode: 'provider_error',
        error: err instanceof Error ? err.message.slice(0, 180) : 'Speech transcription failed.',
      };
    }
  }
}

// Pluggable provider singletons (can be swapped via setTranslationProvider/setSpeechToTextProvider).
let activeTranslationProvider: TranslationProvider = new GeminiTranslationProvider();
let activeSpeechProvider: SpeechToTextProvider = new GeminiSpeechToTextProvider();
const inFlightTranslations = new Map<string, Promise<TextTranslationResult>>();

export function getTranslationProvider(): TranslationProvider {
  return activeTranslationProvider;
}

export function setTranslationProvider(provider: TranslationProvider): void {
  activeTranslationProvider = provider;
}

export function getSpeechToTextProvider(): SpeechToTextProvider {
  return activeSpeechProvider;
}

export function setSpeechToTextProvider(provider: SpeechToTextProvider): void {
  activeSpeechProvider = provider;
}

export function getLanguageCatalogueWithCapabilities() {
  return {
    totalLanguages: VYBE_LANGUAGE_CATALOGUE.length,
    translationProvider: activeTranslationProvider.id,
    translationConfigured: activeTranslationProvider.isConfigured(),
    asrProvider: activeSpeechProvider.id,
    asrConfigured: activeSpeechProvider.isConfigured(),
    languages: VYBE_LANGUAGE_CATALOGUE.map((lang) => ({
      ...lang,
      translationStatus: activeTranslationProvider.supportsLanguage(lang.code),
      asrStatus: activeSpeechProvider.supportsLanguage(lang.code),
    })),
  };
}

/**
 * Deduplicate concurrent translation requests for the same text/target/provider.
 */
export async function translateTextDeduplicated(params: {
  text: string;
  targetLanguageCode: string;
  sourceLanguageHint?: string | null;
  readCache?: (cacheKey: string) => TextTranslationResult | null;
  writeCache?: (cacheKey: string, result: TextTranslationResult) => void;
}): Promise<TextTranslationResult> {
  const provider = activeTranslationProvider;
  const cleanText = String(params.text || '').trim().slice(0, MAX_COMMENT_TRANSLATION_CHARS);
  const normalizedTarget = normalizeLanguageCode(params.targetLanguageCode);
  if (!normalizedTarget) {
    return {
      ok: false,
      provider: provider.id,
      errorCode: 'unsupported_language',
      error: `Language "${params.targetLanguageCode}" is not in the approved language catalogue.`,
    };
  }

  const cacheKey = buildTranslationCacheKey({
    text: cleanText,
    targetLanguageCode: normalizedTarget,
    sourceLanguageHint: params.sourceLanguageHint,
    providerId: provider.id,
  });

  if (params.readCache) {
    const hit = params.readCache(cacheKey);
    if (hit && hit.ok) {
      return { ...hit, cached: true };
    }
  }

  const existing = inFlightTranslations.get(cacheKey);
  if (existing) return existing;

  const task = provider
    .translateText({
      text: cleanText,
      targetLanguageCode: normalizedTarget,
      sourceLanguageHint: params.sourceLanguageHint,
    })
    .then((result) => {
      if (result.ok && params.writeCache) {
        params.writeCache(cacheKey, result);
      }
      return result;
    })
    .finally(() => {
      inFlightTranslations.delete(cacheKey);
    });

  inFlightTranslations.set(cacheKey, task);
  return task;
}
