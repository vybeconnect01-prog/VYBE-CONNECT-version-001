import React, { useState } from 'react';
import {
  BellOff,
  Play,
  RotateCcw,
  Smartphone,
  Vibrate,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_TONE_OPTIONS,
  VIBRATION_PATTERN_OPTIONS,
  type VibrationIntensity,
} from '../data/notificationCatalogue';
import { notificationFeedback } from '../lib/notificationFeedback';
import { useNotificationPreferences } from '../hooks/useNotificationPreferences';

export const NotificationSoundsSettings: React.FC = () => {
  const {
    prefs,
    saving,
    isSignedIn,
    updatePrefs,
    updateCategory,
    toggleConversationMute,
    restoreDefaults,
  } = useNotificationPreferences();
  const [notice, setNotice] = useState<string | null>(null);
  const vibrationSupported = notificationFeedback.isVibrationSupported();
  const mutedIds = Object.keys(prefs.mutedConversations);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2400);
  };

  return (
    <section
      data-testid="notification-sounds-settings"
      className="rounded-2xl bg-card border border-white/10 p-4 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-vybeCyan/12 border border-vybeCyan/25 flex items-center justify-center shrink-0">
            <Volume2 className="w-4 h-4 text-vybeCyan" />
          </div>
          <div>
            <h3 className="font-display font-bold text-sm text-white">
              Sounds &amp; Vibration
            </h3>
            <p className="text-[11px] text-zinc-400">
              Distinct tones and smart vibration patterns across 12 alert categories.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            await restoreDefaults();
            flash('Restored default notification sounds and vibrations.');
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] font-semibold text-zinc-300 cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
          Defaults
        </button>
      </div>

      {/* Master controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-surface border border-white/10 cursor-pointer">
          <div className="flex items-center gap-2">
            {prefs.masterSoundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-vybeCyan shrink-0" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            )}
            <span className="text-xs font-semibold text-white">Master sound</span>
          </div>
          <input
            type="checkbox"
            checked={prefs.masterSoundEnabled}
            onChange={(e) => void updatePrefs({ masterSoundEnabled: e.target.checked })}
            className="accent-vybeCyan w-4 h-4 cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-surface border border-white/10 cursor-pointer">
          <div className="flex items-center gap-2">
            <Vibrate className="w-3.5 h-3.5 text-vybeCyan shrink-0" />
            <span className="text-xs font-semibold text-white">Master vibration</span>
          </div>
          <input
            type="checkbox"
            checked={prefs.masterVibrationEnabled}
            onChange={(e) => void updatePrefs({ masterVibrationEnabled: e.target.checked })}
            className="accent-vybeCyan w-4 h-4 cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-surface border border-white/10 cursor-pointer">
          <div className="flex items-center gap-2">
            <BellOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-white">Do Not Disturb</div>
              <div className="text-[10px] text-zinc-500">Silence sounds &amp; vibrations</div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.doNotDisturb}
            onChange={(e) => void updatePrefs({ doNotDisturb: e.target.checked })}
            className="accent-vybeCyan w-4 h-4 cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-surface border border-white/10 cursor-pointer">
          <div className="flex items-center gap-2">
            <Smartphone className="w-3.5 h-3.5 text-vybeCyan shrink-0" />
            <div>
              <div className="text-xs font-semibold text-white">Call vibration</div>
              <div className="text-[10px] text-zinc-500">Incoming voice &amp; video calls</div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.callVibrationEnabled}
            onChange={(e) => void updatePrefs({ callVibrationEnabled: e.target.checked })}
            className="accent-vybeCyan w-4 h-4 cursor-pointer"
          />
        </label>
      </div>

      {/* Signature tone & vibration intensity */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="px-3 py-2.5 rounded-xl bg-surface border border-white/10 space-y-1.5">
          <div className="text-[10px] font-semibold text-zinc-400">
            Signature notification sound
          </div>
          <div className="flex items-center gap-2">
            <select
              value={prefs.defaultSignatureTone}
              onChange={(e) =>
                void updatePrefs({
                  defaultSignatureTone: e.target.value as typeof prefs.defaultSignatureTone,
                })
              }
              className="flex-1 bg-obsidian border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-vybeCyan"
            >
              {NOTIFICATION_TONE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                notificationFeedback.unlockAudio();
                notificationFeedback.playTone(prefs.defaultSignatureTone, { forcePreview: true });
              }}
              aria-label="Preview signature sound"
              className="p-2 rounded-lg bg-vybeCyan/15 text-vybeCyan hover:bg-vybeCyan/25 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="px-3 py-2.5 rounded-xl bg-surface border border-white/10 space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-semibold text-zinc-400">Vibration intensity</span>
            {!vibrationSupported && (
              <span className="text-zinc-500">Not supported on this browser</span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(['low', 'medium', 'high'] as VibrationIntensity[]).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => {
                  void updatePrefs({ vibrationIntensity: level });
                  notificationFeedback.triggerVibration('single_short', level);
                }}
                className={`py-1.5 rounded-lg text-[11px] font-semibold capitalize border transition cursor-pointer ${
                  prefs.vibrationIntensity === level
                    ? 'bg-vybeCyan/20 border-vybeCyan/70 text-vybeCyan'
                    : 'bg-obsidian border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {level}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 12 Category Controls */}
      <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
        {NOTIFICATION_CATEGORIES.map((cat) => {
          const catPref = prefs.categories[cat.id];
          return (
            <div
              key={cat.id}
              data-testid={`notif-category-${cat.id}`}
              className="rounded-xl bg-surface border border-white/8 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{cat.label}</div>
                  <div className="text-[10px] text-zinc-500 truncate">{cat.description}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1 text-[10px] text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={catPref.soundEnabled}
                      onChange={(e) =>
                        void updateCategory(cat.id, { soundEnabled: e.target.checked })
                      }
                      className="accent-vybeCyan w-3.5 h-3.5"
                    />
                    Sound
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10px] text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={catPref.vibrationEnabled}
                      onChange={(e) =>
                        void updateCategory(cat.id, { vibrationEnabled: e.target.checked })
                      }
                      className="accent-vybeCyan w-3.5 h-3.5"
                    />
                    Vibrate
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <div className="flex items-center gap-1.5">
                  <select
                    value={catPref.tone}
                    disabled={!catPref.soundEnabled}
                    onChange={(e) =>
                      void updateCategory(cat.id, {
                        tone: e.target.value as typeof catPref.tone,
                      })
                    }
                    className="flex-1 bg-obsidian border border-white/10 rounded-lg px-2 py-1 text-[11px] text-zinc-200 disabled:opacity-50 focus:outline-none focus:border-vybeCyan"
                  >
                    {NOTIFICATION_TONE_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`Preview sound for ${cat.label}`}
                    onClick={() => {
                      notificationFeedback.unlockAudio();
                      notificationFeedback.playTone(catPref.tone, { forcePreview: true });
                    }}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-vybeCyan/20 text-zinc-300 hover:text-vybeCyan cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={catPref.vibrationPattern}
                    disabled={!catPref.vibrationEnabled}
                    onChange={(e) =>
                      void updateCategory(cat.id, {
                        vibrationPattern: e.target.value as typeof catPref.vibrationPattern,
                      })
                    }
                    className="flex-1 bg-obsidian border border-white/10 rounded-lg px-2 py-1 text-[11px] text-zinc-200 disabled:opacity-50 focus:outline-none focus:border-vybeCyan"
                  >
                    {VIBRATION_PATTERN_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`Preview vibration for ${cat.label}`}
                    disabled={!vibrationSupported}
                    onClick={() => {
                      const ok = notificationFeedback.triggerVibration(
                        catPref.vibrationPattern,
                        prefs.vibrationIntensity
                      );
                      if (!ok) {
                        flash('Vibration preview is unavailable on this device/browser.');
                      }
                    }}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-vybeCyan/20 text-zinc-300 hover:text-vybeCyan cursor-pointer disabled:opacity-40"
                  >
                    <Vibrate className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Muted Conversations */}
      {mutedIds.length > 0 && (
        <div className="rounded-xl bg-surface border border-white/10 p-3 space-y-2">
          <div className="text-[11px] font-bold text-zinc-300">
            Muted conversations ({mutedIds.length})
          </div>
          <div className="space-y-1.5">
            {mutedIds.map((threadId) => (
              <div key={threadId} className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-400 truncate max-w-[70%]">{threadId}</span>
                <button
                  type="button"
                  onClick={() => void toggleConversationMute(threadId, false)}
                  className="text-vybeCyan font-semibold hover:underline cursor-pointer"
                >
                  Unmute
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-[10px] text-zinc-500 leading-relaxed">
        {isSignedIn
          ? 'Synced to your account. '
          : 'Saved on this device until you sign in. '}
        Background sounds and vibration patterns depend on your device silent mode, browser
        autoplay rules, and Android PWA or desktop OS notification support.
      </p>

      {notice && <p className="text-[11px] font-medium text-vybeCyan">{notice}</p>}
    </section>
  );
};
