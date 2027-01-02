export interface SubtitleCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface SubtitleTrackPayload {
  id: string;
  videoId: string;
  languageCode: string;
  languageName: string;
  sourceType: 'auto' | 'creator' | 'translated';
  sourceLanguageCode?: string;
  isOriginal: boolean;
  format: 'vtt';
  cues: SubtitleCue[];
  vttContent: string;
  provider?: string;
  updatedAt: string;
}

export const MAX_SUBTITLE_FILE_BYTES = 512 * 1024; // 512 KB max text subtitle file
export const MAX_SUBTITLE_CUES = 1500;
export const MAX_CUE_TEXT_CHARS = 320;

/**
 * Strip any HTML/XML tags and control characters from subtitle text so cues are
 * strictly plain text and cannot carry script or markup injection.
 */
export function sanitizeCueText(raw: string): string {
  return String(raw || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_CUE_TEXT_CHARS);
}

export function parseTimestampToSeconds(raw: string): number | null {
  const cleaned = String(raw || '').trim().replace(',', '.');
  // Supports HH:MM:SS.mmm or MM:SS.mmm
  const match = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(cleaned);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const mins = Number(match[2]);
  const secs = Number(match[3]);
  const msStr = (match[4] || '0').padEnd(3, '0').slice(0, 3);
  const ms = Number(msStr);
  if (!Number.isFinite(hours) || !Number.isFinite(mins) || !Number.isFinite(secs) || !Number.isFinite(ms)) {
    return null;
  }
  if (mins >= 60 || secs >= 60) return null;
  return hours * 3600 + mins * 60 + secs + ms / 1000;
}

export function formatSecondsToVttTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(
    2,
    '0'
  )}.${String(ms).padStart(3, '0')}`;
}

export function parseSubtitles(rawContent: string): {
  ok: boolean;
  detectedFormat: 'vtt' | 'srt' | 'unknown';
  cues: SubtitleCue[];
  error?: string;
} {
  if (typeof rawContent !== 'string' || !rawContent.trim()) {
    return { ok: false, detectedFormat: 'unknown', cues: [], error: 'Subtitle file is empty.' };
  }
  if (rawContent.length > MAX_SUBTITLE_FILE_BYTES) {
    return {
      ok: false,
      detectedFormat: 'unknown',
      cues: [],
      error: 'Subtitle file exceeds the 512 KB limit.',
    };
  }

  // Strip BOM and normalize line endings
  const text = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const isVtt = /^WEBVTT(?:\s|$)/m.test(text.split('\n')[0] || '');
  const detectedFormat: 'vtt' | 'srt' = isVtt ? 'vtt' : 'srt';

  const blocks = text.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const rawBlock of blocks) {
    if (cues.length >= MAX_SUBTITLE_CUES) break;
    const lines = rawBlock
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    // Skip WEBVTT header / NOTE / STYLE / REGION blocks
    const first = lines[0].trim();
    if (
      first.startsWith('WEBVTT') ||
      first.startsWith('NOTE') ||
      first.startsWith('STYLE') ||
      first.startsWith('REGION')
    ) {
      continue;
    }

    let timingLineIdx = 0;
    if (!lines[0].includes('-->')) {
      if (lines.length >= 2 && lines[1].includes('-->')) {
        timingLineIdx = 1;
      } else {
        continue;
      }
    }

    const timingLine = lines[timingLineIdx];
    const parts = timingLine.split('-->');
    if (parts.length !== 2) continue;

    const startRaw = parts[0].trim().split(/\s+/)[0];
    const endRaw = parts[1].trim().split(/\s+/)[0];
    const startSec = parseTimestampToSeconds(startRaw);
    const endSec = parseTimestampToSeconds(endRaw);
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const cueBody = sanitizeCueText(lines.slice(timingLineIdx + 1).join('\n'));
    if (!cueBody) continue;

    cues.push({
      index: cues.length + 1,
      startSec: Math.round(startSec * 1000) / 1000,
      endSec: Math.round(endSec * 1000) / 1000,
      text: cueBody,
    });
  }

  if (cues.length === 0) {
    return {
      ok: false,
      detectedFormat,
      cues: [],
      error: 'No valid timestamped subtitle cues found. Expected SRT or WebVTT format.',
    };
  }

  cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  const reindexed = cues.map((c, idx) => ({ ...c, index: idx + 1 }));

  return { ok: true, detectedFormat, cues: reindexed };
}

export function cuesToWebVtt(cues: SubtitleCue[]): string {
  const header = 'WEBVTT\n\n';
  const body = cues
    .map((cue, idx) => {
      const start = formatSecondsToVttTimestamp(cue.startSec);
      const end = formatSecondsToVttTimestamp(Math.max(cue.startSec + 0.2, cue.endSec));
      const cleanText = sanitizeCueText(cue.text);
      return `${idx + 1}\n${start} --> ${end}\n${cleanText}`;
    })
    .filter(Boolean)
    .join('\n\n');
  return header + body + (body ? '\n' : '');
}

export function findActiveSubtitleCue(
  cues: readonly SubtitleCue[],
  currentTimeSec: number
): SubtitleCue | null {
  if (!cues || cues.length === 0 || !Number.isFinite(currentTimeSec)) return null;
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (currentTimeSec < cue.startSec) {
      hi = mid - 1;
    } else if (currentTimeSec > cue.endSec) {
      lo = mid + 1;
    } else {
      return cue;
    }
  }
  return null;
}
