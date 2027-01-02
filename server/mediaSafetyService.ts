import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { GoogleGenAI } from '@google/genai';

export type MediaSafetyStatus =
  | 'pending'
  | 'safe'
  | 'sensitive'
  | 'review_required'
  | 'prohibited';

export interface SensitiveRegionBox {
  xPct: number; // 0..100
  yPct: number; // 0..100
  wPct: number; // 1..100
  hPct: number; // 1..100
  label: string;
}

export interface MediaSafetyScanResult {
  ok: boolean;
  status: MediaSafetyStatus;
  confidence: number; // 0..1
  categories: string[];
  blurredRegions: SensitiveRegionBox[];
  explanation: string;
  provider: string;
  reviewedByAdmin?: boolean;
  error?: string;
}

export interface MediaSafetyScanner {
  readonly id: string;
  isConfigured(): boolean;
  scanImages(params: {
    images: Array<{ buffer: Buffer; mimeType: string }>;
    contextCaption?: string;
  }): Promise<MediaSafetyScanResult>;
}

const FFMPEG_BIN = process.env.FFMPEG_PATH || 'ffmpeg';

let cachedSafetyClient: GoogleGenAI | null = null;
let cachedSafetyKey = '';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedSafetyClient || cachedSafetyKey !== apiKey) {
    cachedSafetyClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedSafetyKey = apiKey;
  }
  return cachedSafetyClient;
}

function clampPct(val: unknown, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n * 10) / 10));
}

function parseJsonSafe(raw?: string | null): Record<string, unknown> | null {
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

/**
 * Extract up to 3 representative JPEG keyframes from a local video file for async
 * visual safety scanning without modifying the original media.
 */
export async function extractKeyframesForSafetyScan(params: {
  videoFilePath: string;
  maxFrames?: number;
}): Promise<Array<{ buffer: Buffer; mimeType: string }>> {
  const { videoFilePath, maxFrames = 3 } = params;
  if (!videoFilePath || !fs.existsSync(videoFilePath)) return [];

  const tmpDir = path.join(path.dirname(videoFilePath), '.safety_frames');
  try {
    fs.mkdirSync(tmpDir, { recursive: true });
  } catch {
    return [];
  }

  const prefix = `sf_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const outPattern = path.join(tmpDir, `${prefix}_%d.jpg`);

  return new Promise((resolve) => {
    execFile(
      FFMPEG_BIN,
      [
        '-y',
        '-i',
        videoFilePath,
        '-vf',
        'fps=0.5,scale=512:-2',
        '-frames:v',
        String(Math.max(1, Math.min(4, maxFrames))),
        '-q:v',
        '6',
        outPattern,
      ],
      { timeout: 25_000, maxBuffer: 2 * 1024 * 1024 },
      () => {
        const frames: Array<{ buffer: Buffer; mimeType: string }> = [];
        for (let i = 1; i <= maxFrames; i += 1) {
          const p = path.join(tmpDir, `${prefix}_${i}.jpg`);
          try {
            if (fs.existsSync(p)) {
              const stat = fs.statSync(p);
              if (stat.size > 128 && stat.size <= 2 * 1024 * 1024) {
                frames.push({ buffer: fs.readFileSync(p), mimeType: 'image/jpeg' });
              }
              fs.unlinkSync(p);
            }
          } catch {
            // ignore cleanup errors
          }
        }
        resolve(frames);
      }
    );
  });
}

export class GeminiMediaSafetyScanner implements MediaSafetyScanner {
  readonly id = 'gemini-helium-vision-safety';

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY?.trim());
  }

  async scanImages(params: {
    images: Array<{ buffer: Buffer; mimeType: string }>;
    contextCaption?: string;
  }): Promise<MediaSafetyScanResult> {
    if (!params.images || params.images.length === 0) {
      return {
        ok: true,
        status: 'safe',
        confidence: 0,
        categories: [],
        blurredRegions: [],
        explanation: 'No visual frames available to inspect.',
        provider: this.id,
      };
    }

    const ai = getGeminiClient();
    if (!ai) {
      return {
        ok: false,
        status: 'review_required',
        confidence: 0,
        categories: [],
        blurredRegions: [],
        explanation: 'Visual safety scanner unavailable; queued for manual review.',
        provider: this.id,
        error: 'GEMINI_API_KEY not configured.',
      };
    }

    const parts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mime_type: string }
    > = params.images.slice(0, 3).map((img) => ({
      type: 'image' as const,
      data: img.buffer.toString('base64'),
      mime_type: img.mimeType || 'image/jpeg',
    }));

    parts.push({
      type: 'text',
      text: [
        'Inspect the attached image frame(s) for visible real blood, graphic wounds, severe injuries, or graphic violence.',
        params.contextCaption ? `Post context caption: "${params.contextCaption.slice(0, 240)}"` : '',
        'Critical false-positive guard rules:',
        '- Do NOT flag harmless red objects (tomatoes, ketchup, red clothing, neon lighting, red paint, flowers, food, lipstick, sunsets, or ordinary photos) as blood.',
        '- Educational medical diagrams, first-aid awareness, and public-health education without exploitative gore should be marked "sensitive" or "safe" (never "prohibited").',
        '- Severe graphic violence or exploitative injury imagery must be marked "prohibited".',
        '- Uncertain or borderline detections must be marked "review_required".',
        '- If blood or injury is visible, provide normalized bounding boxes (0-100 percentages) in blurredRegions.',
      ]
        .filter(Boolean)
        .join('\n'),
    });

    try {
      const resp = await ai.interactions.create({
        model: 'gemini-helium',
        input: parts,
        system_instruction:
          'You are a careful, fair visual safety classifier. Distinguish genuine blood and graphic injuries from harmless red objects and medical education. Output strictly valid JSON.',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              status: {
                type: 'string',
                enum: ['safe', 'sensitive', 'review_required', 'prohibited'],
              },
              confidence: { type: 'number' },
              categories: { type: 'array', items: { type: 'string' } },
              blurredRegions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    xPct: { type: 'number' },
                    yPct: { type: 'number' },
                    wPct: { type: 'number' },
                    hPct: { type: 'number' },
                    label: { type: 'string' },
                  },
                  required: ['xPct', 'yPct', 'wPct', 'hPct', 'label'],
                },
              },
              explanation: { type: 'string' },
            },
            required: ['status', 'confidence', 'categories', 'blurredRegions', 'explanation'],
          },
        },
        store: false,
      });

      const parsed = parseJsonSafe(resp.output_text);
      if (!parsed) {
        return {
          ok: false,
          status: 'review_required',
          confidence: 0,
          categories: [],
          blurredRegions: [],
          explanation: 'Scan output could not be parsed; queued for human review.',
          provider: this.id,
        };
      }

      const rawStatus = String(parsed.status || 'review_required');
      const status: MediaSafetyStatus =
        rawStatus === 'safe' ||
        rawStatus === 'sensitive' ||
        rawStatus === 'review_required' ||
        rawStatus === 'prohibited'
          ? rawStatus
          : 'review_required';

      const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0));
      const categories = Array.isArray(parsed.categories)
        ? parsed.categories.map((c) => String(c).slice(0, 48)).slice(0, 8)
        : [];
      const rawBoxes = Array.isArray(parsed.blurredRegions) ? parsed.blurredRegions : [];
      const blurredRegions: SensitiveRegionBox[] = rawBoxes
        .slice(0, 10)
        .map((b) => {
          const box = b as Record<string, unknown>;
          return {
            xPct: clampPct(box.xPct, 0, 95),
            yPct: clampPct(box.yPct, 0, 95),
            wPct: clampPct(box.wPct, 5, 100),
            hPct: clampPct(box.hPct, 5, 100),
            label: String(box.label || 'sensitive region').slice(0, 40),
          };
        });

      return {
        ok: true,
        status,
        confidence,
        categories,
        blurredRegions,
        explanation: String(parsed.explanation || '').slice(0, 260),
        provider: this.id,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'review_required',
        confidence: 0,
        categories: [],
        blurredRegions: [],
        explanation: 'Automated safety scan failed; queued for review.',
        provider: this.id,
        error: err instanceof Error ? err.message.slice(0, 160) : 'Vision scan failed.',
      };
    }
  }
}

let activeMediaSafetyScanner: MediaSafetyScanner = new GeminiMediaSafetyScanner();

export function getMediaSafetyScanner(): MediaSafetyScanner {
  return activeMediaSafetyScanner;
}

export function setMediaSafetyScanner(scanner: MediaSafetyScanner): void {
  activeMediaSafetyScanner = scanner;
}
