import React, { useState } from 'react';
import { ExternalLink, HeartHandshake, Languages, ShieldCheck, X } from 'lucide-react';
import {
  SUBSTANCE_EDUCATION_CARDS,
  VERIFIED_SUPPORT_RESOURCES,
} from '../data/substanceSafety';
import { useLanguagePreferences } from '../hooks/useLanguagePreferences';

interface SafetyResourcesModalProps {
  open: boolean;
  onClose: () => void;
}

export const SafetyResourcesModal: React.FC<SafetyResourcesModalProps> = ({
  open,
  onClose,
}) => {
  const { prefs } = useLanguagePreferences();
  const [tab, setTab] = useState<'resources' | 'education'>('resources');
  const [translatedCardMap, setTranslatedCardMap] = useState<Record<string, string>>({});
  const [busyCardId, setBusyCardId] = useState<string | null>(null);

  if (!open) return null;

  const translateCard = async (id: string, text: string) => {
    if (busyCardId || prefs.preferredLanguage === 'en') return;
    setBusyCardId(id);
    try {
      const res = await fetch('/api/translate/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          targetLanguage: prefs.preferredLanguage,
          sourceLanguageHint: 'en',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        translatedText?: string;
      };
      if (res.ok && data.ok && data.translatedText) {
        setTranslatedCardMap((prev) => ({ ...prev, [id]: data.translatedText! }));
      }
    } catch {
      // keep English source gracefully
    } finally {
      setBusyCardId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Wellbeing and Support Resources"
      data-testid="safety-resources-modal"
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-zinc-950 border border-white/15 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-vybeCyan/15 border border-vybeCyan/30 flex items-center justify-center">
              <HeartHandshake className="w-4 h-4 text-vybeCyan" />
            </div>
            <div>
              <h2 className="font-display font-bold text-sm text-white">
                Health Education &amp; Support
              </h2>
              <p className="text-[11px] text-zinc-400">
                Confidential, respectful information &amp; verified helplines.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close safety resources"
            className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 flex gap-2 border-b border-white/10 pb-3">
          <button
            type="button"
            onClick={() => setTab('resources')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              tab === 'resources'
                ? 'bg-vybeCyan/20 border-vybeCyan/60 text-vybeCyan'
                : 'bg-white/5 border-white/10 text-zinc-300'
            }`}
          >
            Verified Support
          </button>
          <button
            type="button"
            onClick={() => setTab('education')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              tab === 'education'
                ? 'bg-vybeCyan/20 border-vybeCyan/60 text-vybeCyan'
                : 'bg-white/5 border-white/10 text-zinc-300'
            }`}
          >
            Education Cards
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {tab === 'resources' ? (
            <>
              <div className="p-3 rounded-xl bg-zinc-900 border border-vybeCyan/25 text-[11px] text-zinc-300 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-vybeCyan shrink-0 mt-0.5" />
                <span>
                  Talking openly about recovery or seeking help is respected and never penalized on
                  Vybe Connect. If someone is in immediate danger, contact local emergency services.
                </span>
              </div>

              {VERIFIED_SUPPORT_RESOURCES.map((res) => (
                <div
                  key={res.id}
                  className="p-3.5 rounded-2xl bg-zinc-900/90 border border-white/10 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">{res.name}</div>
                      <div className="text-[10px] font-medium text-vybeCyan">
                        {res.region} · {res.contact}
                      </div>
                    </div>
                    <a
                      href={res.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/15 text-[10px] font-semibold text-white shrink-0"
                    >
                      Visit
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">{res.description}</p>
                </div>
              ))}
            </>
          ) : (
            SUBSTANCE_EDUCATION_CARDS.map((card) => (
              <div
                key={card.id}
                className="p-3.5 rounded-2xl bg-zinc-900/90 border border-white/10 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-bold text-white">{card.title}</h3>
                  {prefs.preferredLanguage !== 'en' && !translatedCardMap[card.id] && (
                    <button
                      type="button"
                      disabled={busyCardId === card.id}
                      onClick={() => void translateCard(card.id, card.summary)}
                      className="inline-flex items-center gap-1 text-[10px] text-vybeCyan hover:underline cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <Languages className="w-3 h-3" />
                      {busyCardId === card.id ? 'Translating…' : 'Translate'}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-zinc-300 leading-relaxed">
                  {translatedCardMap[card.id] || card.summary}
                </p>
                <ul className="space-y-1 pl-4 list-disc text-[11px] text-zinc-400">
                  {card.keyFacts.map((fact) => (
                    <li key={fact}>{fact}</li>
                  ))}
                </ul>
                <p className="text-[10px] text-vybeCyan/90">{card.guidanceNote}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
