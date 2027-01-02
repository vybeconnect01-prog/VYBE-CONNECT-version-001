import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Languages, Loader2, RotateCcw } from 'lucide-react';
import { getLanguageDisplayName, isRtlLanguage } from '../data/languageCatalogue';
import { useLanguagePreferences } from '../hooks/useLanguagePreferences';

interface CommentTranslationPayload {
  ok: boolean;
  translatedText?: string;
  sourceLanguageCode?: string;
  sourceLanguageName?: string;
  targetLanguageCode?: string;
  targetLanguageName?: string;
  sameLanguage?: boolean;
  cached?: boolean;
  supportStatus?: 'verified' | 'experimental' | 'unsupported';
  error?: string;
}

// Client-side memory cache & in-flight deduplication to prevent duplicate requests.
const clientTranslationCache = new Map<string, CommentTranslationPayload>();
const clientInFlight = new Map<string, Promise<CommentTranslationPayload>>();

function makeClientKey(text: string, targetLanguage: string): string {
  return `${targetLanguage}|${text.trim()}`;
}

async function requestCommentTranslation(
  text: string,
  targetLanguage: string,
  sourceLanguageHint?: string
): Promise<CommentTranslationPayload> {
  const key = makeClientKey(text, targetLanguage);
  const cached = clientTranslationCache.get(key);
  if (cached && cached.ok) return cached;

  const existing = clientInFlight.get(key);
  if (existing) return existing;

  const promise = fetch('/api/translate/comment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      targetLanguage,
      sourceLanguageHint: sourceLanguageHint && sourceLanguageHint !== 'auto' ? sourceLanguageHint : undefined,
    }),
  })
    .then(async (res) => {
      const data = (await res.json().catch(() => ({}))) as CommentTranslationPayload;
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          error: data.error || 'Could not translate this comment right now.',
        };
      }
      clientTranslationCache.set(key, data);
      return data;
    })
    .catch(() => ({
      ok: false,
      error: 'Network error while translating. Please retry.',
    }))
    .finally(() => {
      clientInFlight.delete(key);
    });

  clientInFlight.set(key, promise);
  return promise;
}

interface CommentTranslateControlProps {
  commentId: string;
  text: string;
  compact?: boolean;
}

export const CommentTranslateControl: React.FC<CommentTranslateControlProps> = ({
  commentId,
  text,
  compact = false,
}) => {
  const { prefs } = useLanguagePreferences();
  const targetLang = prefs.preferredLanguage || 'en';
  const [status, setStatus] = useState<'idle' | 'loading' | 'translated' | 'same' | 'error'>('idle');
  const [showOriginal, setShowOriginal] = useState(false);
  const [result, setResult] = useState<CommentTranslationPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const autoTriedRef = useRef<string | null>(null);

  const handleTranslate = useCallback(async () => {
    const clean = String(text || '').trim();
    if (!clean || status === 'loading') return;
    setStatus('loading');
    setErrorMsg(null);

    const resp = await requestCommentTranslation(clean, targetLang, prefs.originalLanguage);
    if (!resp.ok) {
      setStatus('error');
      setErrorMsg(resp.error || 'Translation failed.');
      return;
    }

    setResult(resp);
    if (resp.sameLanguage) {
      setStatus('same');
      setShowOriginal(false);
    } else {
      setStatus('translated');
      setShowOriginal(false);
    }
  }, [prefs.originalLanguage, status, targetLang, text]);

  // Reset translation state if comment text or viewer target language changes.
  useEffect(() => {
    const key = makeClientKey(text, targetLang);
    const cached = clientTranslationCache.get(key);
    if (cached && cached.ok) {
      setResult(cached);
      setStatus(cached.sameLanguage ? 'same' : 'translated');
      setShowOriginal(false);
      setErrorMsg(null);
      return;
    }
    setResult(null);
    setStatus('idle');
    setShowOriginal(false);
    setErrorMsg(null);
  }, [text, targetLang]);

  // Optional auto-translate when enabled in Language & Translation settings.
  useEffect(() => {
    if (!prefs.autoTranslateComments) return;
    const clean = String(text || '').trim();
    if (!clean || clean.length < 4) return;
    const attemptKey = `${commentId}|${targetLang}|${clean}`;
    if (autoTriedRef.current === attemptKey) return;
    if (status === 'idle') {
      autoTriedRef.current = attemptKey;
      void handleTranslate();
    }
  }, [commentId, handleTranslate, prefs.autoTranslateComments, status, targetLang, text]);

  const sourceLabel =
    result?.sourceLanguageName ||
    (result?.sourceLanguageCode ? getLanguageDisplayName(result.sourceLanguageCode) : 'detected language');
  const translatedIsRtl = isRtlLanguage(targetLang);

  return (
    <div className="mt-0.5" data-testid={`comment-translate-${commentId}`}>
      {status === 'translated' && !showOriginal && result?.translatedText && (
        <div
          dir={translatedIsRtl ? 'rtl' : 'ltr'}
          className={`mt-1 mb-1 pl-2.5 border-l-2 border-vybeCyan/50 ${
            compact ? 'text-[11px]' : 'text-xs'
          } text-zinc-100 leading-relaxed break-words`}
        >
          {result.translatedText}
        </div>
      )}

      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 mt-0.5">
        {status === 'idle' && (
          <button
            type="button"
            onClick={() => void handleTranslate()}
            data-testid={`comment-translate-btn-${commentId}`}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-400 hover:text-vybeCyan transition cursor-pointer"
          >
            <Languages className="w-3 h-3" />
            Translate
          </button>
        )}

        {status === 'loading' && (
          <span className="inline-flex items-center gap-1 text-[10px] text-vybeCyan">
            <Loader2 className="w-3 h-3 animate-spin" />
            Translating…
          </span>
        )}

        {status === 'translated' && (
          <>
            <span className="text-[10px] text-zinc-500">
              Translated from {sourceLabel}
              {result?.supportStatus === 'experimental' ? ' · beta' : ''}
            </span>
            <button
              type="button"
              onClick={() => setShowOriginal((prev) => !prev)}
              className="text-[10px] font-semibold text-vybeCyan hover:underline cursor-pointer"
            >
              {showOriginal ? 'See translation' : 'See original'}
            </button>
          </>
        )}

        {status === 'same' && (
          <span className="text-[10px] text-zinc-500">
            Already in {getLanguageDisplayName(targetLang)}
          </span>
        )}

        {status === 'error' && (
          <div className="inline-flex items-center gap-2 text-[10px]">
            <span className="text-amber-300/90">{errorMsg || 'Translation unavailable'}</span>
            <button
              type="button"
              onClick={() => void handleTranslate()}
              className="inline-flex items-center gap-0.5 font-semibold text-vybeCyan hover:underline cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
