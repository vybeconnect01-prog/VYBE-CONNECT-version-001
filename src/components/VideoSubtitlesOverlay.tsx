import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Captions, Check, Languages, Loader2, Sparkles, Upload } from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  getLanguageDisplayName,
  isRtlLanguage,
} from '../data/languageCatalogue';
import {
  SubtitleTrackPayload,
  findActiveSubtitleCue,
} from '../utils/subtitles';
import { useLanguagePreferences } from '../hooks/useLanguagePreferences';

interface SubtitleJobStatus {
  id: string;
  status: 'queued' | 'processing' | 'ready' | 'failed';
  detectedLanguageCode?: string | null;
  errorMessage?: string | null;
}

interface VideoSubtitlesOverlayProps {
  videoId: string;
  mediaUrl?: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  isActive: boolean;
  isCreator?: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  controlContainerClassName?: string;
}

export const VideoSubtitlesOverlay: React.FC<VideoSubtitlesOverlayProps> = ({
  videoId,
  mediaUrl,
  videoRef,
  isActive,
  isCreator = false,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  controlContainerClassName,
}) => {
  const { prefs } = useLanguagePreferences();
  const [tracks, setTracks] = useState<SubtitleTrackPayload[]>([]);
  const [latestJob, setLatestJob] = useState<SubtitleJobStatus | null>(null);
  const [asrConfigured, setAsrConfigured] = useState(false);
  const [ccEnabled, setCcEnabled] = useState<boolean>(prefs.defaultSubtitlesOn);
  const [selectedLang, setSelectedLang] = useState<string>('original');
  const [currentTime, setCurrentTime] = useState(0);
  const [busyAction, setBusyAction] = useState<'generate' | 'translate' | 'upload' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchSubtitles = useCallback(async () => {
    if (!videoId) return;
    try {
      const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/subtitles`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        tracks?: SubtitleTrackPayload[];
        latestJob?: SubtitleJobStatus | null;
        asrConfigured?: boolean;
      };
      if (data.ok) {
        setTracks(Array.isArray(data.tracks) ? data.tracks : []);
        setLatestJob(data.latestJob || null);
        setAsrConfigured(Boolean(data.asrConfigured));
      }
    } catch {
      // ignore transient network errors
    }
  }, [videoId]);

  useEffect(() => {
    setCcEnabled(prefs.defaultSubtitlesOn);
  }, [prefs.defaultSubtitlesOn, videoId]);

  useEffect(() => {
    if (!isActive) return;
    void fetchSubtitles();
  }, [isActive, fetchSubtitles]);

  // Poll while an async subtitle generation job is running.
  useEffect(() => {
    if (!isActive || !latestJob) return;
    if (latestJob.status !== 'queued' && latestJob.status !== 'processing') return;
    const timer = window.setInterval(() => {
      void fetchSubtitles();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isActive, latestJob, fetchSubtitles]);

  // Sync active subtitle cue with video playback (timeupdate, seeked, pause, play).
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !isActive || !ccEnabled) return;

    const syncTime = () => {
      setCurrentTime(Number(el.currentTime) || 0);
    };
    syncTime();
    el.addEventListener('timeupdate', syncTime);
    el.addEventListener('seeked', syncTime);
    el.addEventListener('play', syncTime);
    el.addEventListener('pause', syncTime);
    return () => {
      el.removeEventListener('timeupdate', syncTime);
      el.removeEventListener('seeked', syncTime);
      el.removeEventListener('play', syncTime);
      el.removeEventListener('pause', syncTime);
    };
  }, [videoRef, isActive, ccEnabled]);

  const originalTrack = useMemo(
    () => tracks.find((t) => t.isOriginal) || tracks[0] || null,
    [tracks]
  );

  const activeTrack = useMemo(() => {
    if (tracks.length === 0) return null;
    if (selectedLang === 'original') return originalTrack;
    return tracks.find((t) => t.languageCode === selectedLang) || originalTrack;
  }, [originalTrack, selectedLang, tracks]);

  const handleTranslateSubtitles = useCallback(
    async (targetCode: string) => {
      if (!originalTrack || busyAction) return;
      setBusyAction('translate');
      setActionError(null);
      try {
        const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/subtitles/translate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetLanguage: targetCode }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          track?: SubtitleTrackPayload;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.track) {
          setActionError(data.error || 'Could not translate subtitles.');
          return;
        }
        setTracks((prev) => {
          const filtered = prev.filter(
            (t) => !(t.languageCode === data.track!.languageCode && t.isOriginal === data.track!.isOriginal)
          );
          return [...filtered, data.track!];
        });
        setSelectedLang(data.track.languageCode);
        setCcEnabled(true);
      } catch {
        setActionError('Network error while translating subtitles.');
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, originalTrack, videoId]
  );

  // Auto-translate subtitles when user enabled preference and track exists in another language.
  useEffect(() => {
    if (!isActive || !ccEnabled || !prefs.autoTranslateSubtitles || !originalTrack) return;
    const pref = prefs.preferredLanguage || 'en';
    if (originalTrack.languageCode === pref) return;
    if (tracks.some((t) => t.languageCode === pref)) {
      setSelectedLang(pref);
      return;
    }
    if (!busyAction) {
      void handleTranslateSubtitles(pref);
    }
  }, [
    isActive,
    ccEnabled,
    prefs.autoTranslateSubtitles,
    prefs.preferredLanguage,
    originalTrack,
    tracks,
    busyAction,
    handleTranslateSubtitles,
  ]);

  const handleGenerateAuto = async () => {
    const user = auth?.currentUser;
    if (!user) {
      setActionError('Sign in to generate automatic subtitles.');
      return;
    }
    setBusyAction('generate');
    setActionError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/subtitles/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mediaUrl,
          languageHint: prefs.originalLanguage || 'auto',
          durationSec: videoRef.current?.duration || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        job?: SubtitleJobStatus;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setActionError(data.error || 'Could not start subtitle generation.');
        return;
      }
      if (data.job) setLatestJob(data.job);
      setCcEnabled(true);
    } catch {
      setActionError('Network error while starting subtitle generation.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const user = auth?.currentUser;
    if (!user) {
      setActionError('Sign in to upload subtitles.');
      return;
    }
    if (file.size > 512 * 1024) {
      setActionError('Subtitle file must be under 512 KB.');
      return;
    }
    setBusyAction('upload');
    setActionError(null);
    try {
      const content = await file.text();
      const token = await user.getIdToken();
      const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/subtitles/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          content,
          languageCode: prefs.originalLanguage !== 'auto' ? prefs.originalLanguage : prefs.preferredLanguage,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        track?: SubtitleTrackPayload;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.track) {
        setActionError(data.error || 'Invalid SRT or WebVTT file.');
        return;
      }
      await fetchSubtitles();
      setSelectedLang('original');
      setCcEnabled(true);
    } catch {
      setActionError('Failed to upload subtitle file.');
    } finally {
      setBusyAction(null);
    }
  };

  const activeCue = useMemo(() => {
    if (!ccEnabled || !activeTrack) return null;
    return findActiveSubtitleCue(activeTrack.cues, currentTime);
  }, [ccEnabled, activeTrack, currentTime]);

  const prefLang = prefs.preferredLanguage || 'en';
  const isJobRunning = latestJob?.status === 'queued' || latestJob?.status === 'processing';

  return (
    <>
      {/* Live synchronized plain-text subtitle pill (above bottom caption rail) */}
      {isActive && ccEnabled && activeCue && (
        <div
          className="pointer-events-none absolute inset-x-4 bottom-[155px] sm:bottom-[142px] z-20 flex justify-center"
        >
          <div
            dir={activeTrack && isRtlLanguage(activeTrack.languageCode) ? 'rtl' : 'ltr'}
            data-testid={`video-subtitle-cue-${videoId}`}
            className="max-w-[90%] rounded-lg bg-black/80 px-3 py-1.5 text-center text-[13px] sm:text-sm font-medium leading-snug text-white shadow-sm whitespace-pre-line"
          >
            {activeCue.text}
          </div>
        </div>
      )}

      {/* Discreet CC Button + Popover */}
      <div
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className={controlContainerClassName || 'relative z-30'}
      >
        <button
          type="button"
          onClick={onToggleMenu}
          aria-label="Closed captions and subtitles"
          aria-expanded={menuOpen}
          data-testid={`video-cc-btn-${videoId}`}
          className={`px-2 py-1 rounded-full border text-[10px] font-bold tracking-wide inline-flex items-center gap-1 transition cursor-pointer backdrop-blur-sm shadow-md ${
            ccEnabled && tracks.length > 0
              ? 'bg-vybeCyan/25 border-vybeCyan/75 text-vybeCyan'
              : 'bg-black/65 border-white/20 text-white/90 hover:bg-black/85'
          }`}
        >
          <Captions className="w-3 h-3" />
          CC
        </button>

        {menuOpen && (
          <div
            className="absolute top-full right-0 mt-1.5 w-56 rounded-xl bg-zinc-950/95 border border-white/15 p-2 shadow-xl space-y-1 text-left backdrop-blur-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-2 py-1 border-b border-white/10">
              <span className="text-[11px] font-bold text-white">Subtitles (CC)</span>
              <button
                type="button"
                onClick={onCloseMenu}
                className="text-[10px] text-zinc-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCcEnabled(false)}
              className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer"
            >
              <span>Off</span>
              {!ccEnabled && <Check className="w-3 h-3 text-vybeCyan" />}
            </button>

            {originalTrack && (
              <button
                type="button"
                onClick={() => {
                  setSelectedLang('original');
                  setCcEnabled(true);
                }}
                className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer"
              >
                <span className="truncate">
                  {originalTrack.languageName} (Original)
                </span>
                {ccEnabled && selectedLang === 'original' && (
                  <Check className="w-3 h-3 text-vybeCyan shrink-0" />
                )}
              </button>
            )}

            {tracks
              .filter((t) => !t.isOriginal)
              .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedLang(t.languageCode);
                    setCcEnabled(true);
                  }}
                  className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  <span className="truncate">{t.languageName}</span>
                  {ccEnabled && selectedLang === t.languageCode && (
                    <Check className="w-3 h-3 text-vybeCyan shrink-0" />
                  )}
                </button>
              ))}

            {originalTrack &&
              originalTrack.languageCode !== prefLang &&
              !tracks.some((t) => t.languageCode === prefLang) && (
                <button
                  type="button"
                  disabled={busyAction === 'translate'}
                  onClick={() => void handleTranslateSubtitles(prefLang)}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium text-vybeCyan hover:bg-vybeCyan/10 cursor-pointer disabled:opacity-60"
                >
                  {busyAction === 'translate' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Languages className="w-3 h-3" />
                  )}
                  <span className="truncate">
                    Translate to {getLanguageDisplayName(prefLang)}
                  </span>
                </button>
              )}

            {!originalTrack && isJobRunning && (
              <div className="flex items-center gap-1.5 px-2 py-1.5 text-[10px] text-vybeCyan">
                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                <span>Generating subtitles…</span>
              </div>
            )}

            {!originalTrack && !isJobRunning && asrConfigured && (
              <button
                type="button"
                disabled={busyAction === 'generate'}
                onClick={() => void handleGenerateAuto()}
                className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium text-vybeCyan hover:bg-vybeCyan/10 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'generate' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                <span>Auto-generate captions</span>
              </button>
            )}

            {isCreator && (
              <label className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer border-t border-white/10 mt-1 pt-2">
                {busyAction === 'upload' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Upload className="w-3 h-3" />
                )}
                <span>Upload SRT / VTT</span>
                <input
                  type="file"
                  accept=".srt,.vtt,text/vtt,application/x-subrip"
                  onChange={(e) => void handleUploadFile(e)}
                  className="hidden"
                />
              </label>
            )}

            {!originalTrack && !isJobRunning && !asrConfigured && !isCreator && (
              <div className="px-2 py-1.5 text-[10px] text-zinc-500">
                No subtitles available for this video yet.
              </div>
            )}

            {latestJob?.status === 'failed' && latestJob.errorMessage && !originalTrack && (
              <div className="px-2 py-1 text-[10px] text-amber-300/90">
                {latestJob.errorMessage}
              </div>
            )}

            {actionError && (
              <div className="px-2 py-1 text-[10px] text-amber-300/90">{actionError}</div>
            )}
          </div>
        )}
      </div>
    </>
  );
};
