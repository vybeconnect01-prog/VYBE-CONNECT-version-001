import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Check, RefreshCw, AlertCircle, X } from 'lucide-react';

export const VYBE_REFRESH_THRESHOLD_PX = 72;
export const VYBE_REFRESH_MAX_PULL_PX = 108;
export const VYBE_REFRESH_RING_SIZE = 40;
const RING_RADIUS = 14;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface VybeRefreshContextValue {
  isRefreshing: boolean;
  justRefreshed: boolean;
  refreshError: string | null;
  sectionLabel: string;
  triggerRefresh: () => void;
  dismissError: () => void;
}

const VybeRefreshContext = createContext<VybeRefreshContextValue | null>(null);

export function useVybeRefresh(): VybeRefreshContextValue | null {
  return useContext(VybeRefreshContext);
}

/**
 * Compact, tactile refresh icon button styled for Vybe Connect headers.
 * Uses a single smooth spinning icon while syncing and a brief check flash when done.
 */
export function VybeRefreshButton({
  onClick,
  isRefreshing: isRefreshingProp,
  justRefreshed: justRefreshedProp,
  label,
  size = 'sm',
  className = '',
  variant = 'surface',
}: {
  onClick?: () => void;
  isRefreshing?: boolean;
  justRefreshed?: boolean;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
  variant?: 'surface' | 'overlay';
}) {
  const ctx = useVybeRefresh();
  const isRefreshing = isRefreshingProp ?? ctx?.isRefreshing ?? false;
  const justRefreshed = justRefreshedProp ?? ctx?.justRefreshed ?? false;
  const resolvedLabel = label || ctx?.sectionLabel || 'page';
  const handleClick = onClick ?? ctx?.triggerRefresh;

  if (!handleClick) return null;

  const dim = size === 'sm' ? 'w-9 h-9' : 'w-10 h-10';
  const surfaceStyles =
    variant === 'overlay'
      ? 'rounded-full hover:bg-white/15 text-white hover:text-vybeCyan drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]'
      : 'rounded-xl bg-[#1F1A36]/90 border border-vybePurple/30 hover:border-vybeCyan/60 text-zinc-200 hover:text-vybeCyan';

  return (
    <button
      type="button"
      data-testid="vybe-refresh-button"
      onClick={handleClick}
      disabled={isRefreshing}
      aria-label={
        isRefreshing
          ? `Refreshing ${resolvedLabel}`
          : justRefreshed
          ? `${resolvedLabel} updated`
          : `Refresh ${resolvedLabel}`
      }
      title={
        isRefreshing
          ? `Refreshing ${resolvedLabel}`
          : justRefreshed
          ? 'Up to date'
          : `Refresh ${resolvedLabel}`
      }
      className={`${dim} ${surfaceStyles} flex items-center justify-center transition duration-150 active:scale-90 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed shrink-0 ${className}`}
    >
      {justRefreshed && !isRefreshing ? (
        <Check className="w-4 h-4 text-vybeCyan" />
      ) : (
        <RefreshCw
          className={`w-4 h-4 transition-transform duration-150 ${
            isRefreshing ? 'animate-spin text-vybeCyan' : ''
          }`}
        />
      )}
    </button>
  );
}

/**
 * Razor-thin top-edge shimmer progress bar (2.5px) using compositor animations only.
 * Never shifts layout or blocks underlying videos/controls.
 */
export function VybeTopSyncBar({
  active,
  className = '',
}: {
  active: boolean;
  className?: string;
}) {
  if (!active) return null;

  return (
    <div
      data-testid="vybe-top-sync-bar"
      role="status"
      aria-live="polite"
      aria-label="Syncing latest content"
      className={`pointer-events-none absolute top-0 left-0 right-0 z-50 h-[2.5px] overflow-hidden bg-white/5 ${className}`}
    >
      <div
        className="h-full w-1/2 rounded-full bg-[linear-gradient(90deg,transparent_0%,#00F0FF_28%,#A020F0_62%,#FF2A85_85%,transparent_100%)] shadow-[0_0_12px_rgba(0,240,255,0.65)] animate-[vybe-sync-slide_1.05s_cubic-bezier(0.4,0,0.2,1)_infinite]"
      />
    </div>
  );
}

/**
 * Minimal elastic radial pull ring shown strictly during downward touch pull
 * or brief "Updated" confirmation right after manual sync finishes.
 */
export function VybeElasticRefreshIndicator({
  pullDistance,
  isRefreshing,
  justRefreshed,
  topClassName = 'top-1/2',
}: {
  pullDistance: number;
  isRefreshing: boolean;
  justRefreshed: boolean;
  topClassName?: string;
}) {
  const showPull = pullDistance > 8;
  const showDone = justRefreshed && !isRefreshing && !showPull;
  const showActive = isRefreshing;

  if (!showPull && !showActive && !showDone) return null;

  const progress = Math.max(0, Math.min(1, pullDistance / VYBE_REFRESH_THRESHOLD_PX));
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - (showActive ? 0.72 : progress));
  const scale = showActive || showDone ? 1 : 0.82 + progress * 0.22;
  const reached = progress >= 1;

  return (
    <div
      data-testid="vybe-elastic-refresh-indicator"
      className={`pointer-events-none absolute left-1/2 z-40 transition-[transform,opacity] duration-150 ease-out ${topClassName}`}
      style={{
        transform: `translate(-50%, -50%) scale(${scale})`,
        opacity: showActive || showDone ? 1 : Math.min(1, progress * 1.25),
      }}
    >
      {showDone ? (
        <div
          role="status"
          aria-live="polite"
          className="h-12 px-4 rounded-full bg-[#17132A]/95 border border-vybeCyan/50 backdrop-blur-md shadow-[0_10px_32px_rgba(0,0,0,0.58),0_0_20px_rgba(0,240,255,0.22)] flex items-center gap-2 text-xs font-bold text-vybeCyan whitespace-nowrap"
        >
          <Check className="w-4 h-4" />
          <span>Updated</span>
        </div>
      ) : (
        <div
          role="status"
          aria-live="polite"
          aria-label={
            showActive
              ? 'Refreshing'
              : reached
              ? 'Release to refresh'
              : 'Pull down to refresh'
          }
          className={`w-14 h-14 rounded-full bg-[#17132A]/95 backdrop-blur-md border flex items-center justify-center shadow-[0_10px_34px_rgba(0,0,0,0.62)] transition-colors ${
            reached || showActive
              ? 'border-vybeCyan/65 shadow-[0_10px_34px_rgba(0,0,0,0.62),0_0_24px_rgba(0,240,255,0.38)]'
              : 'border-vybePurple/45 shadow-[0_10px_34px_rgba(0,0,0,0.62),0_0_18px_rgba(160,32,240,0.28)]'
          }`}
        >
          <svg
            width={VYBE_REFRESH_RING_SIZE}
            height={VYBE_REFRESH_RING_SIZE}
            viewBox="0 0 40 40"
            className={showActive ? 'animate-spin' : ''}
            style={
              !showActive
                ? { transform: `rotate(${progress * 240}deg)` }
                : undefined
            }
          >
            <defs>
              <linearGradient id="vybeRefreshRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#00F0FF" />
                <stop offset="55%" stopColor="#A020F0" />
                <stop offset="100%" stopColor="#FF2A85" />
              </linearGradient>
            </defs>
            <circle
              cx="20"
              cy="20"
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="2.5"
            />
            <circle
              cx="20"
              cy="20"
              r={RING_RADIUS}
              fill="none"
              stroke="url(#vybeRefreshRingGrad)"
              strokeWidth="2.75"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
              transform="rotate(-90 20 20)"
            />
          </svg>
        </div>
      )}
    </div>
  );
}

/**
 * Compact dark-violet error toast with retry action shown only when a refresh fails.
 */
export function VybeRefreshErrorNotice({
  error,
  isRefreshing,
  onRetry,
  onDismiss,
  topClassName = 'top-[max(14px,calc(env(safe-area-inset-top)+10px))]',
}: {
  error: string | null;
  isRefreshing: boolean;
  onRetry?: () => void;
  onDismiss?: () => void;
  topClassName?: string;
}) {
  if (!error) return null;

  return (
    <div className={`absolute inset-x-3 z-40 flex justify-center pointer-events-none ${topClassName}`}>
      <div
        role="alert"
        data-testid="vybe-refresh-error"
        className="pointer-events-auto max-w-sm w-full px-3.5 py-2.5 rounded-2xl bg-[#221126]/95 border border-rose-400/45 backdrop-blur-md text-xs text-rose-100 flex items-center justify-between gap-2.5 shadow-[0_8px_28px_rgba(0,0,0,0.55)]"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
          <span className="leading-snug truncate">{error}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onRetry && (
            <button
              type="button"
              disabled={isRefreshing}
              onClick={onRetry}
              className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/35 text-white font-bold text-[11px] cursor-pointer transition disabled:opacity-50"
            >
              Retry
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss refresh error"
              className="w-6 h-6 rounded-full hover:bg-white/10 flex items-center justify-center text-rose-200/80 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function findScrollableAncestor(
  target: EventTarget | null,
  boundary: HTMLElement | null
): HTMLElement | null {
  if (!(target instanceof HTMLElement) || !boundary) return null;
  let el: HTMLElement | null = target;
  while (el && el !== boundary) {
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 2
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return boundary;
}

function shouldIgnorePullTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="slider"], [data-no-refresh="true"]'
    )
  );
}

/**
 * Reusable touch hook providing elastic pull-to-refresh with horizontal-swipe rejection
 * and optional Android haptic feedback when crossing the release threshold.
 */
export function useElasticPullToRefresh({
  disabled = false,
  isRefreshing,
  onTrigger,
  getScrollElement,
}: {
  disabled?: boolean;
  isRefreshing: boolean;
  onTrigger: () => void | Promise<unknown>;
  getScrollElement: (target: EventTarget | null) => HTMLElement | null;
}) {
  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const pullingRef = useRef(false);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const hapticFiredRef = useRef(false);
  const [pullDistance, setPullDistance] = useState(0);

  const resetPull = useCallback(() => {
    startYRef.current = null;
    startXRef.current = null;
    pullingRef.current = false;
    hapticFiredRef.current = false;
    setPullDistance(0);
  }, []);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (disabled || isRefreshing || e.touches.length !== 1) return;
      if (shouldIgnorePullTarget(e.target)) return;
      const scroller = getScrollElement(e.target);
      if (scroller && scroller.scrollTop > 1) return;
      scrollerRef.current = scroller;
      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      pullingRef.current = false;
      hapticFiredRef.current = false;
    },
    [disabled, isRefreshing, getScrollElement]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (startYRef.current === null || disabled || isRefreshing) return;
      if (e.touches.length !== 1) return;
      const scroller = scrollerRef.current;
      if (scroller && scroller.scrollTop > 1) {
        resetPull();
        return;
      }
      const dy = e.touches[0].clientY - startYRef.current;
      const dx =
        startXRef.current !== null ? Math.abs(e.touches[0].clientX - startXRef.current) : 0;

      // Reject horizontal gestures cleanly so carousels and feeds never drift sideways
      if (!pullingRef.current && dx > Math.abs(dy) * 0.85 && dx > 8) {
        resetPull();
        return;
      }

      if (dy > 10 && dy > dx) {
        pullingRef.current = true;
        // Smooth rubber-band damping
        const damped = Math.min(VYBE_REFRESH_MAX_PULL_PX, Math.round(Math.pow(dy, 0.86) * 1.45));
        if (damped >= VYBE_REFRESH_THRESHOLD_PX && !hapticFiredRef.current) {
          hapticFiredRef.current = true;
          try {
            navigator.vibrate?.(12);
          } catch {
            // Haptics optional
          }
        } else if (damped < VYBE_REFRESH_THRESHOLD_PX && hapticFiredRef.current) {
          hapticFiredRef.current = false;
        }
        setPullDistance(damped);
      } else if (dy <= 0 && pullingRef.current) {
        resetPull();
      }
    },
    [disabled, isRefreshing, resetPull]
  );

  const onTouchEnd = useCallback(() => {
    const shouldFire =
      !disabled && pullingRef.current && pullDistance >= VYBE_REFRESH_THRESHOLD_PX;
    const scroller = scrollerRef.current;
    resetPull();
    if (shouldFire && !isRefreshing) {
      void Promise.resolve(onTrigger()).then((res) => {
        if (res !== false) {
          scroller?.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }
  }, [disabled, isRefreshing, onTrigger, pullDistance, resetPull]);

  return {
    pullDistance,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}

/**
 * Platform-wide refresh boundary wrapping non-Feed sections.
 * Combines the top-edge shimmer bar, elastic radial pull ring, compact error retry notice,
 * and shared context so every header can embed VybeRefreshButton without prop drilling.
 */
export function VybeRefreshSurface({
  sectionLabel,
  isRefreshing,
  refreshError,
  onRefresh,
  onDismissError,
  disabled = false,
  children,
}: {
  sectionLabel: string;
  isRefreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void | Promise<unknown>;
  onDismissError?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const doneTimerRef = useRef<number | null>(null);
  const [justRefreshed, setJustRefreshed] = useState(false);

  useEffect(() => {
    return () => {
      if (doneTimerRef.current !== null) {
        window.clearTimeout(doneTimerRef.current);
      }
    };
  }, []);

  const triggerRefresh = useCallback(() => {
    if (disabled || isRefreshing) return;
    setJustRefreshed(false);
    if (doneTimerRef.current !== null) {
      window.clearTimeout(doneTimerRef.current);
    }
    return Promise.resolve(onRefresh()).then((res) => {
      if (res !== false) {
        setJustRefreshed(true);
        doneTimerRef.current = window.setTimeout(() => setJustRefreshed(false), 1400);
      }
      return res;
    });
  }, [disabled, isRefreshing, onRefresh]);

  const getScrollElement = useCallback(
    (target: EventTarget | null) => findScrollableAncestor(target, surfaceRef.current),
    []
  );

  const { pullDistance, handlers } = useElasticPullToRefresh({
    disabled,
    isRefreshing,
    onTrigger: triggerRefresh,
    getScrollElement,
  });

  const contextValue = useMemo<VybeRefreshContextValue>(
    () => ({
      isRefreshing,
      justRefreshed,
      refreshError,
      sectionLabel,
      triggerRefresh: () => {
        void triggerRefresh();
      },
      dismissError: () => onDismissError?.(),
    }),
    [isRefreshing, justRefreshed, refreshError, sectionLabel, triggerRefresh, onDismissError]
  );

  return (
    <VybeRefreshContext.Provider value={contextValue}>
      <div
        ref={surfaceRef}
        data-testid="vybe-refresh-surface"
        {...handlers}
        className="relative w-full h-full overflow-hidden flex flex-col"
      >
        <VybeTopSyncBar active={isRefreshing} />
        <VybeElasticRefreshIndicator
          pullDistance={pullDistance}
          isRefreshing={isRefreshing}
          justRefreshed={justRefreshed}
        />
        <VybeRefreshErrorNotice
          error={refreshError}
          isRefreshing={isRefreshing}
          onRetry={() => void triggerRefresh()}
          onDismiss={onDismissError}
        />
        {children}
      </div>
    </VybeRefreshContext.Provider>
  );
}
