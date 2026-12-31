import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Type } from 'lucide-react';
import { VerifiedBadge } from './VerifiedBadge';
import { UserAvatar } from './UserAvatar';
import { isOfficialVybeAccount } from '../utils/verification';
import { clearMediaSession, hardenInAppMediaElement } from '../lib/mediaPlaybackManager';

const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
const VIEWED_STORAGE_KEY = 'vybe_viewed_status_ids_v1';

const TEXT_STATUS_GRADIENTS = [
  'linear-gradient(135deg, #6d28d9, #db2777)',
  'linear-gradient(135deg, #0ea5e9, #4f46e5)',
  'linear-gradient(135deg, #059669, #0891b2)',
  'linear-gradient(135deg, #18181b, #581c87)',
];

function readViewedStatusIds(): Set<string> {
  try {
    const raw = localStorage.getItem(VIEWED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed.slice(-300) : []);
  } catch {
    return new Set();
  }
}

function saveViewedStatusIds(ids: Set<string>): void {
  try {
    localStorage.setItem(VIEWED_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-300)));
  } catch {
    // Ignore storage quota errors
  }
}

export interface StatusSlide {
  id: string;
  url: string;
  type: 'image' | 'video' | 'audio' | 'text';
  caption?: string;
  bgColor?: string;
  createdAt: number;
  viewed: boolean;
}

export interface StatusCreator {
  id: string;
  threadId?: string;
  name: string;
  handle?: string;
  avatar: string;
  verified?: boolean;
  isOfficialAccount?: boolean;
  slides: StatusSlide[];
}

interface ActiveStoryState {
  isMine: boolean;
  userIndex: number;
  slideIndex: number;
}

interface SegmentedRingProps {
  total: number;
  viewedCount: number;
  size?: number;
}

function SegmentedRing({ total, viewedCount, size = 68 }: SegmentedRingProps) {
  const stroke = 2.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = total > 1 ? 4 : 0;
  const segmentLength = Math.max(2, (circumference - total * gap) / Math.max(1, total));

  return (
    <svg
      width={size}
      height={size}
      className="absolute inset-0 -rotate-90 pointer-events-none"
      aria-hidden="true"
    >
      {Array.from({ length: total }).map((_, idx) => {
        const isViewed = idx < viewedCount;
        return (
          <circle
            key={idx}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={isViewed ? '#4b5563' : '#d946ef'}
            strokeWidth={stroke}
            strokeDasharray={`${segmentLength} ${circumference - segmentLength}`}
            strokeDashoffset={-(idx * (segmentLength + gap))}
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

function WaveformBadge() {
  return (
    <span className="absolute bottom-0 right-0 h-5 w-5 rounded-full bg-fuchsia-600 flex items-center justify-center border-2 border-[#120d1d]">
      <svg
        width="10"
        height="10"
        viewBox="0 0 12 12"
        fill="none"
        className="text-white"
        aria-hidden="true"
      >
        <rect x="1" y="4" width="1.5" height="4" rx="0.75" fill="currentColor" />
        <rect x="3.5" y="2" width="1.5" height="8" rx="0.75" fill="currentColor" />
        <rect x="6" y="3" width="1.5" height="6" rx="0.75" fill="currentColor" />
        <rect x="8.5" y="1.5" width="1.5" height="9" rx="0.75" fill="currentColor" />
      </svg>
    </span>
  );
}

export interface WhatsAppStatusRowProps {
  currentUser?: { name: string; initials: string; avatarUrl?: string };
  initialCreators?: StatusCreator[];
  initialMyStatuses?: StatusSlide[];
  onSendReply?: (creator: StatusCreator, replyText: string) => void;
  onCreateMediaStatus?: (file: File, type: 'image' | 'video' | 'audio') => Promise<StatusSlide | null>;
  onCreateTextStatus?: (text: string, bgColor: string) => Promise<StatusSlide | null>;
}

export function WhatsAppStatusRow({
  currentUser = { name: 'You', initials: 'YO' },
  initialCreators = [],
  initialMyStatuses = [],
  onSendReply,
  onCreateMediaStatus,
  onCreateTextStatus,
}: WhatsAppStatusRowProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [viewedIds, setViewedIds] = useState<Set<string>>(() => readViewedStatusIds());
  const [myStatuses, setMyStatuses] = useState<StatusSlide[]>(initialMyStatuses);
  const [creators, setCreators] = useState<StatusCreator[]>(initialCreators);
  const [activeStory, setActiveStory] = useState<ActiveStoryState | null>(null);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [textBgIndex, setTextBgIndex] = useState(0);

  // Sync incoming remote creators & preserve persisted viewed flags
  useEffect(() => {
    setCreators(
      initialCreators.map((c) => ({
        ...c,
        slides: c.slides.map((s) => ({
          ...s,
          viewed: s.viewed || viewedIds.has(s.id),
        })),
      }))
    );
  }, [initialCreators, viewedIds]);

  useEffect(() => {
    if (initialMyStatuses.length > 0) {
      setMyStatuses((prev) => {
        const seen = new Set(initialMyStatuses.map((s) => s.id));
        const localOnly = prev.filter((s) => !seen.has(s.id));
        return [...initialMyStatuses, ...localOnly];
      });
    }
  }, [initialMyStatuses]);

  const now = Date.now();
  const activeMyStatuses = useMemo(
    () => myStatuses.filter((s) => now - s.createdAt < TWENTY_FOUR_HOURS),
    [myStatuses, now]
  );

  const activeCreators = useMemo(
    () =>
      creators
        .map((c) => ({
          ...c,
          slides: c.slides
            .filter((s) => now - s.createdAt < TWENTY_FOUR_HOURS)
            .map((s) => ({ ...s, viewed: s.viewed || viewedIds.has(s.id) })),
        }))
        .filter((c) => c.slides.length > 0),
    [creators, now, viewedIds]
  );

  const handleAddStatus = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    let type: 'image' | 'video' | 'audio' = 'image';
    if (file.type.startsWith('video')) type = 'video';
    else if (file.type.startsWith('audio')) type = 'audio';

    if (onCreateMediaStatus) {
      setIsUploading(true);
      try {
        const saved = await onCreateMediaStatus(file, type);
        if (saved) {
          setMyStatuses((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
          return;
        }
      } finally {
        setIsUploading(false);
      }
    }

    const url = URL.createObjectURL(file);
    setMyStatuses((prev) => [
      {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        url,
        type,
        createdAt: Date.now(),
        viewed: false,
      },
      ...prev,
    ]);
  };

  const handleSubmitTextStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = textDraft.trim();
    if (!clean) return;
    const bgColor = TEXT_STATUS_GRADIENTS[textBgIndex % TEXT_STATUS_GRADIENTS.length];
    setIsUploading(true);
    try {
      if (onCreateTextStatus) {
        const saved = await onCreateTextStatus(clean, bgColor);
        if (saved) {
          setMyStatuses((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
          setTextDraft('');
          setTextModalOpen(false);
          return;
        }
      }
      setMyStatuses((prev) => [
        {
          id: `local-txt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          url: '',
          type: 'text',
          caption: clean,
          bgColor,
          createdAt: Date.now(),
          viewed: false,
        },
        ...prev,
      ]);
      setTextDraft('');
      setTextModalOpen(false);
    } finally {
      setIsUploading(false);
    }
  };

  const goNext = useCallback(() => {
    if (!activeStory) return;
    setProgress(0);

    if (activeStory.isMine) {
      if (activeStory.slideIndex + 1 < activeMyStatuses.length) {
        setActiveStory({
          ...activeStory,
          slideIndex: activeStory.slideIndex + 1,
        });
      } else if (activeCreators.length > 0) {
        setActiveStory({ isMine: false, userIndex: 0, slideIndex: 0 });
      } else {
        setActiveStory(null);
      }
      return;
    }

    const currentCreator = activeCreators[activeStory.userIndex];
    if (!currentCreator) {
      setActiveStory(null);
      return;
    }
    if (activeStory.slideIndex + 1 < currentCreator.slides.length) {
      setActiveStory({
        ...activeStory,
        slideIndex: activeStory.slideIndex + 1,
      });
    } else if (activeStory.userIndex + 1 < activeCreators.length) {
      setActiveStory({
        isMine: false,
        userIndex: activeStory.userIndex + 1,
        slideIndex: 0,
      });
    } else {
      setActiveStory(null);
    }
  }, [activeStory, activeMyStatuses.length, activeCreators]);

  const goPrev = useCallback(() => {
    if (!activeStory) return;
    setProgress(0);

    if (activeStory.slideIndex > 0) {
      setActiveStory({
        ...activeStory,
        slideIndex: activeStory.slideIndex - 1,
      });
    } else if (!activeStory.isMine && activeStory.userIndex > 0) {
      const prevUser = activeCreators[activeStory.userIndex - 1];
      setActiveStory({
        isMine: false,
        userIndex: activeStory.userIndex - 1,
        slideIndex: Math.max(0, (prevUser?.slides.length ?? 1) - 1),
      });
    } else {
      setActiveStory(null);
    }
  }, [activeStory, activeCreators]);

  useEffect(() => {
    if (!activeStory) return;

    const currentGroup = activeStory.isMine
      ? { id: 'mine', slides: activeMyStatuses }
      : activeCreators[activeStory.userIndex];

    if (!currentGroup || currentGroup.slides.length === 0) {
      setActiveStory(null);
      return;
    }

    if (!activeStory.isMine) {
      const slide = currentGroup.slides[activeStory.slideIndex];
      if (slide && !viewedIds.has(slide.id)) {
        const nextSet = new Set(viewedIds);
        nextSet.add(slide.id);
        setViewedIds(nextSet);
        saveViewedStatusIds(nextSet);
      }
      setCreators((prev) =>
        prev.map((c) =>
          c.id === currentGroup.id
            ? {
                ...c,
                slides: c.slides.map((sl, i) =>
                  i === activeStory.slideIndex ? { ...sl, viewed: true } : sl
                ),
              }
            : c
        )
      );
    }
  }, [activeStory?.isMine, activeStory?.userIndex, activeStory?.slideIndex]);

  useEffect(() => {
    if (!activeStory || isPaused) return;
    const interval = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          return 100;
        }
        return prev + 2;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [activeStory, isPaused]);

  useEffect(() => {
    if (activeStory && progress >= 100 && !isPaused) {
      goNext();
    }
  }, [progress, activeStory, isPaused, goNext]);

  const handleReplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !activeStory || activeStory.isMine) return;

    const creator = activeCreators[activeStory.userIndex];
    if (creator) {
      onSendReply?.(creator, replyText.trim());
    }
    setReplyText('');
    setActiveStory(null);
  };

  const currentViewerGroup = activeStory
    ? activeStory.isMine
      ? { name: 'My Status', slides: activeMyStatuses }
      : activeCreators[activeStory.userIndex] ?? null
    : null;

  const currentSlide =
    activeStory && currentViewerGroup ? currentViewerGroup.slides[activeStory.slideIndex] : undefined;

  return (
    <div className="px-4 py-2">
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-medium text-gray-400">Status updates</div>
        <button
          type="button"
          onClick={() => setTextModalOpen(true)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-vybeCyan hover:text-white cursor-pointer"
        >
          <Type className="w-3 h-3" />
          <span>Text</span>
        </button>
      </div>

      {/* Pinned left "Your status" avatar + separate horizontal snap-scroll carousel */}
      <div className="flex items-start gap-3">
        {/* Pinned My Status / Create */}
        <div className="flex flex-col items-center shrink-0">
          <div className="relative h-[68px] w-[68px] flex items-center justify-center">
            {activeMyStatuses.length > 0 && (
              <SegmentedRing
                total={activeMyStatuses.length}
                viewedCount={activeMyStatuses.length}
              />
            )}
            <button
              type="button"
              disabled={isUploading}
              onClick={() => {
                if (activeMyStatuses.length > 0) {
                  setProgress(0);
                  setActiveStory({
                    isMine: true,
                    userIndex: -1,
                    slideIndex: 0,
                  });
                } else {
                  fileInputRef.current?.click();
                }
              }}
              aria-label={activeMyStatuses.length > 0 ? 'View my status' : 'Create status'}
              className="h-14 w-14 rounded-full bg-[#24202e] flex items-center justify-center text-white font-bold text-lg overflow-hidden cursor-pointer border border-white/10"
            >
              {activeMyStatuses[0]?.type === 'image' && activeMyStatuses[0]?.url ? (
                <img
                  src={activeMyStatuses[0].url}
                  alt="My status"
                  className="h-full w-full object-cover"
                />
              ) : activeMyStatuses[0]?.type === 'text' ? (
                <span
                  className="h-full w-full flex items-center justify-center text-[9px] font-bold px-1 text-center leading-tight"
                  style={{ background: activeMyStatuses[0].bgColor || TEXT_STATUS_GRADIENTS[0] }}
                >
                  {(activeMyStatuses[0].caption || '').slice(0, 14)}
                </span>
              ) : currentUser.avatarUrl ? (
                <img
                  src={currentUser.avatarUrl}
                  alt={currentUser.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                currentUser.initials
              )}
            </button>

            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Add status"
              className="absolute bottom-0 right-0 h-6 w-6 rounded-full bg-fuchsia-600 text-white flex items-center justify-center text-base font-bold border-2 border-[#120d1d] cursor-pointer disabled:opacity-50"
            >
              +
            </button>
          </div>
          <span className="mt-1.5 text-xs text-gray-300">
            {isUploading ? 'Posting…' : activeMyStatuses.length > 0 ? 'Your status' : 'Create'}
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,audio/*"
            onChange={(e) => void handleAddStatus(e)}
            className="hidden"
          />
        </div>

        {/* Separate Horizontal Snap-Scrolling Container for Friends / Creators */}
        <div className="flex-1 min-w-0 flex items-center gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1 no-scrollbar">
          {activeCreators.map((creator, idx) => {
            const viewedCount = creator.slides.filter((s) => s.viewed).length;
            const hasAudio = creator.slides.some((s) => s.type === 'audio');

            return (
              <button
                key={creator.id}
                type="button"
                onClick={() => {
                  setProgress(0);
                  setActiveStory({
                    isMine: false,
                    userIndex: idx,
                    slideIndex: 0,
                  });
                }}
                className="flex flex-col items-center shrink-0 snap-start cursor-pointer"
              >
                <div className="relative h-[68px] w-[68px] flex items-center justify-center">
                  <SegmentedRing
                    total={creator.slides.length}
                    viewedCount={viewedCount}
                  />
                  <UserAvatar
                    handle={creator.handle}
                    name={creator.name}
                    src={creator.avatar}
                    sizeClass="h-14 w-14"
                  />
                  {hasAudio && <WaveformBadge />}
                </div>
                <span className="mt-1.5 inline-flex items-center justify-center gap-0.5 text-xs text-gray-200 max-w-[78px]">
                  <span className="truncate">{creator.name}</span>
                  {isOfficialVybeAccount({ uid: creator.id, handle: creator.handle }) && (
                    <VerifiedBadge size="xs" isOfficial />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Text Status Composer Modal */}
      {textModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSubmitTextStatus(e)}
            className="w-full max-w-sm rounded-3xl overflow-hidden border border-white/15 shadow-2xl"
            style={{ background: TEXT_STATUS_GRADIENTS[textBgIndex % TEXT_STATUS_GRADIENTS.length] }}
          >
            <div className="flex items-center justify-between p-3 bg-black/25">
              <button
                type="button"
                onClick={() => setTextBgIndex((i) => (i + 1) % TEXT_STATUS_GRADIENTS.length)}
                className="px-3 py-1 rounded-full bg-white/20 text-xs font-bold text-white cursor-pointer"
              >
                Color
              </button>
              <button
                type="button"
                onClick={() => setTextModalOpen(false)}
                aria-label="Close text status composer"
                className="px-2 py-1 text-sm text-white/80 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="p-6">
              <textarea
                rows={4}
                maxLength={500}
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                placeholder="Type a status update..."
                className="w-full bg-transparent text-white text-center text-lg font-bold placeholder-white/60 focus:outline-none resize-none"
                autoFocus
              />
            </div>
            <div className="p-3 bg-black/25 flex justify-end">
              <button
                type="submit"
                disabled={!textDraft.trim() || isUploading}
                className="rounded-full bg-white text-obsidian px-5 py-2 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {isUploading ? 'Posting...' : 'Post Status'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Status Viewer */}
      {activeStory && currentViewerGroup && currentSlide && (
        <div
          className="fixed inset-0 z-50 bg-black flex flex-col justify-between select-none"
          onPointerDown={() => setIsPaused(true)}
          onPointerUp={() => setIsPaused(false)}
          onPointerCancel={() => setIsPaused(false)}
        >
          {/* Progress Bars & Header */}
          <div className="p-3 pt-4 bg-gradient-to-b from-black/80 to-transparent z-10">
            <div className="flex gap-1.5 mb-3">
              {currentViewerGroup.slides.map((sl, i) => {
                const width =
                  i < activeStory.slideIndex
                    ? '100%'
                    : i === activeStory.slideIndex
                    ? `${progress}%`
                    : '0%';
                return (
                  <div
                    key={sl.id}
                    className="h-1 flex-1 rounded-full bg-white/30 overflow-hidden"
                  >
                    <div
                      className="h-full bg-fuchsia-500 transition-all duration-100"
                      style={{ width }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-white">
              <span className="inline-flex items-center gap-1 font-semibold text-sm min-w-0">
                <span className="truncate">{currentViewerGroup.name}</span>
                {'id' in currentViewerGroup &&
                  isOfficialVybeAccount({
                    uid: currentViewerGroup.id,
                    handle: 'handle' in currentViewerGroup ? currentViewerGroup.handle : undefined,
                  }) && <VerifiedBadge size="xs" isOfficial />}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveStory(null);
                }}
                aria-label="Close status viewer"
                className="px-2 py-1 text-sm text-gray-300 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Slide Content + Tap Zones */}
          <div className="relative flex-1 flex items-center justify-center overflow-hidden px-4">
            {currentSlide.type === 'video' && (
              <video
                ref={(node) => {
                  if (node) hardenInAppMediaElement(node);
                }}
                src={currentSlide.url}
                autoPlay
                playsInline
                disablePictureInPicture
                disableRemotePlayback
                controlsList="nodownload noplaybackrate noremoteplayback"
                onPlaying={() => clearMediaSession()}
                onPause={() => clearMediaSession()}
                onEnded={() => clearMediaSession()}
                className="max-h-full w-full object-contain"
              />
            )}

            {currentSlide.type === 'image' && (
              <img
                src={currentSlide.url}
                alt="Status media"
                className="max-h-full w-full object-contain"
              />
            )}

            {currentSlide.type === 'text' && (
              <div
                className="w-full max-w-md min-h-[260px] rounded-3xl p-8 flex items-center justify-center text-center shadow-2xl"
                style={{ background: currentSlide.bgColor || TEXT_STATUS_GRADIENTS[0] }}
              >
                <p className="text-xl font-bold text-white leading-relaxed break-words">
                  {currentSlide.caption}
                </p>
              </div>
            )}

            {currentSlide.type === 'audio' && (
              <div className="w-full max-w-sm rounded-2xl bg-gradient-to-br from-purple-900/90 to-fuchsia-900/90 p-6 text-center text-white shadow-xl space-y-3">
                <div className="text-sm font-medium text-fuchsia-200">Voice Status</div>
                {currentSlide.caption && (
                  <p className="text-sm text-white/90 leading-relaxed">{currentSlide.caption}</p>
                )}
                <audio
                  ref={(node) => {
                    if (node) hardenInAppMediaElement(node);
                  }}
                  src={currentSlide.url}
                  autoPlay
                  playsInline
                  controls
                  controlsList="nodownload noplaybackrate noremoteplayback"
                  onPlaying={() => clearMediaSession()}
                  onPause={() => clearMediaSession()}
                  onEnded={() => clearMediaSession()}
                  className="w-full"
                />
              </div>
            )}

            <div
              onClick={goPrev}
              className="absolute inset-y-0 left-0 w-1/3 cursor-pointer"
            />
            <div
              onClick={goNext}
              className="absolute inset-y-0 right-0 w-2/3 cursor-pointer"
            />
          </div>

          {/* Reply Bar */}
          {!activeStory.isMine && (
            <form
              onSubmit={handleReplySubmit}
              onPointerDown={(e) => e.stopPropagation()}
              className="p-3 bg-gradient-to-t from-black/90 to-transparent flex gap-2 z-10"
            >
              <input
                type="text"
                value={replyText}
                onFocus={() => setIsPaused(true)}
                onBlur={() => setIsPaused(false)}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={`Reply to ${currentViewerGroup.name}...`}
                className="flex-1 rounded-full bg-white/15 px-4 py-2.5 text-sm text-white placeholder-gray-300 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-full bg-fuchsia-600 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                Send
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
