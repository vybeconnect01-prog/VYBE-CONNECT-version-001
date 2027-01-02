import React, { useState } from 'react';
import { HeartHandshake, Info, Languages, ShieldAlert, SkipForward } from 'lucide-react';
import {
  SUBSTANCE_EDUCATION_CARDS,
  type SubstanceAssessmentResult,
} from '../data/substanceSafety';
import { useLanguagePreferences } from '../hooks/useLanguagePreferences';

interface SubstanceAwarenessBannerProps {
  assessment: SubstanceAssessmentResult;
  onContinue?: () => void;
  onSkip?: () => void;
  onOpenResources: () => void;
  compact?: boolean;
}

export const SubstanceAwarenessBanner: React.FC<SubstanceAwarenessBannerProps> = ({
  assessment,
  onContinue,
  onSkip,
  onOpenResources,
  compact = false,
}) => {
  const { prefs } = useLanguagePreferences();
  const [translatedNote, setTranslatedNote] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);

  if (assessment.classification === 'none') return null;

  const primaryCat = assessment.matchedCategories[0];
  const card = SUBSTANCE_EDUCATION_CARDS.find((c) => c.category === primaryCat);
  const isRecovery = assessment.classification === 'educational_recovery';
  const defaultCopy =
    assessment.reason ||
    card?.summary ||
    'This content references substance topics. Support resources are always available.';

  const handleTranslate = async () => {
    if (translating || prefs.preferredLanguage === 'en') return;
    setTranslating(true);
    try {
      const res = await fetch('/api/translate/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: defaultCopy,
          targetLanguage: prefs.preferredLanguage,
          sourceLanguageHint: 'en',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        translatedText?: string;
      };
      if (res.ok && data.ok && data.translatedText) {
        setTranslatedNote(data.translatedText);
      }
    } catch {
      // keep original text gracefully
    } finally {
      setTranslating(false);
    }
  };

  return (
    <div
      data-testid="substance-awareness-banner"
      onClick={(e) => e.stopPropagation()}
      className={`rounded-2xl border backdrop-blur-md ${
        isRecovery
          ? 'bg-zinc-950/90 border-vybeCyan/35'
          : 'bg-zinc-950/92 border-white/20'
      } ${compact ? 'p-2.5 space-y-2' : 'p-3.5 space-y-2.5'}`}
    >
      <div className="flex items-start gap-2.5">
        {isRecovery ? (
          <Info className="w-4 h-4 text-vybeCyan shrink-0 mt-0.5" />
        ) : (
          <ShieldAlert className="w-4 h-4 text-vybeCyan shrink-0 mt-0.5" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-[11px] font-bold text-white">
            {isRecovery
              ? 'Educational / Recovery Context'
              : 'Sensitive Topic — Substance Awareness'}
          </div>
          <p className="text-[11px] text-zinc-300 leading-snug">
            {translatedNote || defaultCopy}
          </p>
        </div>
      </div>

      <div className="flex items-center flex-wrap gap-2">
        {onContinue && (
          <button
            type="button"
            onClick={onContinue}
            className="px-3 py-1.5 rounded-lg bg-vybeCyan/20 hover:bg-vybeCyan/30 border border-vybeCyan/50 text-[11px] font-semibold text-vybeCyan cursor-pointer transition"
          >
            Continue viewing
          </button>
        )}
        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-[11px] font-semibold text-zinc-200 cursor-pointer transition"
          >
            <SkipForward className="w-3 h-3" />
            Skip
          </button>
        )}
        <button
          type="button"
          onClick={onOpenResources}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-medium text-zinc-200 cursor-pointer transition"
        >
          <HeartHandshake className="w-3 h-3 text-vybeCyan" />
          Support resources
        </button>
        {prefs.preferredLanguage !== 'en' && !translatedNote && (
          <button
            type="button"
            disabled={translating}
            onClick={() => void handleTranslate()}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-400 hover:text-vybeCyan cursor-pointer disabled:opacity-50"
          >
            <Languages className="w-3 h-3" />
            {translating ? 'Translating…' : 'Translate'}
          </button>
        )}
      </div>
    </div>
  );
};
