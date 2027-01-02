import React, { useMemo, useState } from 'react';
import { Captions, Check, Globe, Languages, Search } from 'lucide-react';
import {
  VYBE_LANGUAGE_CATALOGUE,
  getLanguageEntry,
} from '../data/languageCatalogue';
import { useLanguagePreferences } from '../hooks/useLanguagePreferences';

export const LanguageSettingsPanel: React.FC = () => {
  const { prefs, saving, isSignedIn, updatePreferences } = useLanguagePreferences();
  const [search, setSearch] = useState('');
  const [pickerTarget, setPickerTarget] = useState<'preferred' | 'original' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const preferredEntry = getLanguageEntry(prefs.preferredLanguage);
  const originalEntry =
    prefs.originalLanguage === 'auto' ? null : getLanguageEntry(prefs.originalLanguage);

  const filteredLanguages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return VYBE_LANGUAGE_CATALOGUE;
    return VYBE_LANGUAGE_CATALOGUE.filter(
      (lang) =>
        lang.name.toLowerCase().includes(q) ||
        lang.nativeName.toLowerCase().includes(q) ||
        lang.code.toLowerCase().includes(q)
    );
  }, [search]);

  const handleSelectLanguage = async (code: string) => {
    const target = pickerTarget;
    setPickerTarget(null);
    setSearch('');
    if (!target) return;
    const res =
      target === 'preferred'
        ? await updatePreferences({ preferredLanguage: code })
        : await updatePreferences({ originalLanguage: code });
    setStatusMessage(
      res.persistedToCloud
        ? 'Language preferences saved to your account.'
        : 'Language preferences saved on this device.'
    );
    window.setTimeout(() => setStatusMessage(null), 2600);
  };

  const handleToggle = async (
    key: 'autoTranslateComments' | 'autoTranslateSubtitles' | 'defaultSubtitlesOn',
    nextVal: boolean
  ) => {
    const res = await updatePreferences({ [key]: nextVal });
    setStatusMessage(
      res.persistedToCloud ? 'Updated and synced.' : 'Updated on this device.'
    );
    window.setTimeout(() => setStatusMessage(null), 2000);
  };

  return (
    <section
      data-testid="language-translation-settings"
      className="rounded-2xl bg-card border border-white/10 p-4 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-vybeCyan/12 border border-vybeCyan/25 flex items-center justify-center shrink-0">
            <Languages className="w-4 h-4 text-vybeCyan" />
          </div>
          <div>
            <h3 className="font-display font-bold text-sm text-white">
              Language &amp; Translation
            </h3>
            <p className="text-[11px] text-zinc-400">
              100 global languages for comment translation and video subtitles.
            </p>
          </div>
        </div>
        {!isSignedIn && (
          <span className="text-[10px] text-zinc-500 shrink-0">Saved locally</span>
        )}
      </div>

      {/* Preferred Display / Translation Target Language */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setPickerTarget((p) => (p === 'preferred' ? null : 'preferred'))}
          className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-surface border border-white/10 hover:border-vybeCyan/50 transition text-left cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-zinc-400">
              Preferred display &amp; translation language
            </div>
            <div className="text-xs font-bold text-white truncate mt-0.5 flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-vybeCyan shrink-0" />
              <span>
                {preferredEntry?.name || prefs.preferredLanguage}{' '}
                {preferredEntry?.nativeName && preferredEntry.nativeName !== preferredEntry.name
                  ? `(${preferredEntry.nativeName})`
                  : ''}
              </span>
              {preferredEntry?.translationStatus === 'experimental' && (
                <span className="text-[10px] font-medium text-amber-300/90">Beta</span>
              )}
            </div>
          </div>
          <span className="text-[11px] font-semibold text-vybeCyan shrink-0">
            {pickerTarget === 'preferred' ? 'Close' : 'Change'}
          </span>
        </button>

        {/* Original Language Preference */}
        <button
          type="button"
          onClick={() => setPickerTarget((p) => (p === 'original' ? null : 'original'))}
          className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-surface border border-white/10 hover:border-vybeCyan/50 transition text-left cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-zinc-400">
              Original spoken / written language preference
            </div>
            <div className="text-xs font-bold text-white truncate mt-0.5">
              {prefs.originalLanguage === 'auto'
                ? 'Auto-detect language'
                : originalEntry?.name || prefs.originalLanguage}
            </div>
          </div>
          <span className="text-[11px] font-semibold text-vybeCyan shrink-0">
            {pickerTarget === 'original' ? 'Close' : 'Change'}
          </span>
        </button>

        {/* Searchable 100-Language Picker */}
        {pickerTarget && (
          <div className="rounded-xl bg-obsidian border border-white/12 overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
              <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search 100 languages…"
                autoFocus
                className="w-full bg-transparent text-xs text-white placeholder-zinc-500 focus:outline-none"
              />
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-white/5">
              {pickerTarget === 'original' && !search.trim() && (
                <button
                  type="button"
                  onClick={() => void handleSelectLanguage('auto')}
                  className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-white/5 transition cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-semibold text-white">Auto-detect language</div>
                    <div className="text-[10px] text-zinc-500">Recommended for multilingual feeds</div>
                  </div>
                  {prefs.originalLanguage === 'auto' && <Check className="w-3.5 h-3.5 text-vybeCyan" />}
                </button>
              )}
              {filteredLanguages.map((lang) => {
                const isSelected =
                  pickerTarget === 'preferred'
                    ? prefs.preferredLanguage === lang.code
                    : prefs.originalLanguage === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => void handleSelectLanguage(lang.code)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-white/5 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">
                        {lang.name}{' '}
                        <span className="text-zinc-500 font-normal">· {lang.nativeName}</span>
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        {lang.translationStatus === 'verified' ? 'Translation ready' : 'Translation beta'}
                        {' · '}
                        {lang.asrStatus === 'verified' ? 'Subtitles ready' : 'Subtitles beta'}
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-vybeCyan shrink-0" />}
                  </button>
                );
              })}
              {filteredLanguages.length === 0 && (
                <div className="px-3 py-4 text-center text-xs text-zinc-500">
                  No matching languages found.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Toggles */}
      <div className="space-y-2 pt-1">
        <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-surface border border-white/10 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-white">Auto-translate comments</div>
            <div className="text-[10px] text-zinc-400">
              Automatically show comments and replies in your preferred language.
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.autoTranslateComments}
            disabled={saving}
            onChange={(e) => void handleToggle('autoTranslateComments', e.target.checked)}
            className="accent-vybeCyan w-4 h-4 cursor-pointer shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-surface border border-white/10 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-white">Auto-translate video subtitles</div>
            <div className="text-[10px] text-zinc-400">
              Translate available captions into your preferred language automatically.
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.autoTranslateSubtitles}
            disabled={saving}
            onChange={(e) => void handleToggle('autoTranslateSubtitles', e.target.checked)}
            className="accent-vybeCyan w-4 h-4 cursor-pointer shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-surface border border-white/10 cursor-pointer">
          <div className="flex items-center gap-2">
            <Captions className="w-3.5 h-3.5 text-vybeCyan shrink-0" />
            <div>
              <div className="text-xs font-semibold text-white">Show subtitles by default (CC)</div>
              <div className="text-[10px] text-zinc-400">
                Keep closed captions enabled whenever a video has subtitles.
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.defaultSubtitlesOn}
            disabled={saving}
            onChange={(e) => void handleToggle('defaultSubtitlesOn', e.target.checked)}
            className="accent-vybeCyan w-4 h-4 cursor-pointer shrink-0"
          />
        </label>
      </div>

      {statusMessage && (
        <p className="text-[11px] font-medium text-vybeCyan">{statusMessage}</p>
      )}
    </section>
  );
};
