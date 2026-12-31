import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { RefreshCw } from 'lucide-react';

export const APP_REFRESH_PULL_TRIGGER_PX = 68;
export const APP_REFRESH_PULL_MAX_PX = 96;

export const VYBE_STATUS_TONES = {
  info: 'bg-obsidian/90 border-vybeCyan/40 text-white',
  progress: 'bg-gradient-to-r from-[#0E1A2B]/95 to-[#1D0B33]/95 border-vybeCyan/35 text-white',
  warning: 'bg-amber-950/60 border-amber-400/35 text-amber-100',
  error: 'bg-rose-950/80 border-rose-400/45 text-rose-100',
} as const;

interface AppRefreshContextValue {
  isRefreshing: boolean;
  refreshError: string | null;
  sectionLabel: string;
  triggerRefresh: () => void;
  dismissError: () => void;
}

const AppRefreshContext = createContext<AppRefreshContextValue | null>(null);

export function useAppRefresh(): AppRefreshContextValue | null {
  return useContext(AppRefreshContext);
}

export function FeedStyleRefreshButton({
  className = '',
  size = 'md',
  label,
}: {
  className?: string;
  size?: 'sm' | 'md';
  label?: string;
}) {
  const ctx = useAppRefresh();
  if (!ctx) return null;

  const { isRefreshing, sectionLabel, triggerRefresh } = ctx;
  const resolvedLabel = label || sectionLabel || 'page';
  const dim = size === 'sm' ? 'w-9 h-9' : 'w-10 h-10';

  return (
    <button
      type="button"
      onClick={triggerRefresh}
      disabled={isRefreshing}
      aria-label={isRefreshing ? `Refreshing ${resolvedLabel}` : `Refresh ${resolvedLabel}`}
      title={isRefreshing ? `Refreshing ${resolvedLabel}` : `Refresh ${resolvedLabel}`}
      className={`${dim} rounded-full hover:bg-white/15 flex items-center justify-center text-white hover:text-vybeCyan transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0 ${className}`}
    >
      <RefreshCw
        className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-vybeCyan' : ''}`}
      />
    </button>
  );
}

export function AppRefreshPill({
  pullDistance,
  isRefreshing,
  label = 'page',
  className = '',
}: {
  pullDistance: number;
  isRefreshing: boolean;
  label?: string;
  className?: string;
}) {
  if (pullDistance <= 6 && !isRefreshing) return null;

  return (
    <div
      className={`pointer-events-none absolute top-[max(14px,calc(env(safe-area-inset-top)+10px))] left-1/2 -translate-x-1/2 z-40 transition-transform duration-150 ${className}`}
      style={{
        transform: `translate(-50%, ${isRefreshing ? 4 : Math.min(28, pullDistance * 0.35)}px)`,
      }}
    >
      <div
        role="status"
        aria-live="polite"
        className="px-3.5 py-1.5 rounded-full bg-obsidian/90 border border-white/15 backdrop-blur-md text-white text-[11px] font-bold shadow-[0_6px_20px_rgba(0,0,0,0.45)] inline-flex items-center gap-2 whitespace-nowrap"
      >
        <RefreshCw
          className={`w-3.5 h-3.5 text-vybeCyan ${isRefreshing ? 'animate-spin' : ''}`}
          style={
            !isRefreshing
              ? { transform: `rotate(${Math.min(180, pullDistance * 2.5)}deg)` }
              : undefined
          }
        />
        <span>
          {isRefreshing
            ? `Refreshing ${label}...`
            : pullDistance >= APP_REFRESH_PULL_TRIGGER_PX
            ? 'Release to refresh'
            : 'Pull to refresh'}
        </span>
      </div>
    </div>
  );
}

export function AppRefreshErrorBanner({
  error,
  isRefreshing,
  onRetry,
  onDismiss,
}: {
  error: string | null;
  isRefreshing: boolean;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  if (!error) return null;

  return (
    <div className="absolute top-[max(16px,calc(env(safe-area-inset-top)+12px))] inset-x-3 z-40 flex justify-center">
      <div
        role="alert"
        className={`max-w-sm w-full px-3.5 py-2.5 rounded-2xl border backdrop-blur-md text-xs flex items-center justify-between gap-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.5)] ${VYBE_STATUS_TONES.error}`}
      >
        <span className="leading-snug flex-1">{error}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {onRetry && (
            <button
              type="button"
              disabled={isRefreshing}
              onClick={onRetry}
              className="px-2.5 py-1 rounded-full bg-rose-400/20 hover:bg-rose-400/35 border border-rose-300/30 text-white font-bold text-[11px] cursor-pointer transition disabled:opacity-50"
            >
              Retry
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss error"
              className="px-1.5 py-1 text-rose-200/80 hover:text-white text-xs font-bold cursor-pointer"
            >
              ✕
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
    const isScrollable =
      (overflowY === 'auto' || overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 2;
    if (isScrollable) {
      return el;
    }
    el = el.parentElement;
  }
  return boundary;
}

function shouldIgnorePullTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="dialog"], [data-no-pull-refresh="true"]'
    )
  ) {
    return true;
  }
  return false;
}

export function AppRefreshShell({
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
  const shellRef = useRef<HTMLDivElement | null>(null);
  const pullStartYRef = useRef<number | null>(null);
  const pullStartXRef = useRef<number | null>(null);
  const pullActiveRef = useRef(false);
  const scrollTargetRef = useRef<HTMLElement | null>(null);
  const [pullDistance, setPullDistance] = useState(0);

  const triggerRefresh = useCallback(() => {
    if (disabled || isRefreshing) return;
    void Promise.resolve(onRefresh()).then((res) => {
      if (res !== false) {
        scrollTargetRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }, [disabled, isRefreshing, onRefresh]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (disabled || isRefreshing || e.touches.length !== 1) return;
      if (shouldIgnorePullTarget(e.target)) return;
      const scroller = findScrollableAncestor(e.target, shellRef.current);
      if (scroller && scroller.scrollTop > 2) return;
      scrollTargetRef.current = scroller;
      pullStartYRef.current = e.touches[0].clientY;
      pullStartXRef.current = e.touches[0].clientX;
      pullActiveRef.current = false;
    },
    [disabled, isRefreshing]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (pullStartYRef.current === null || disabled || isRefreshing) return;
      if (e.touches.length !== 1) return;
      const scroller = scrollTargetRef.current;
      if (scroller && scroller.scrollTop > 2) {
        pullStartYRef.current = null;
        pullStartXRef.current = null;
        pullActiveRef.current = false;
        setPullDistance(0);
        return;
      }
      const dy = e.touches[0].clientY - pullStartYRef.current;
      const dx =
        pullStartXRef.current !== null
          ? Math.abs(e.touches[0].clientX - pullStartXRef.current)
          : 0;

      // Ignore horizontal swipes
      if (!pullActiveRef.current && dx > Math.abs(dy) && dx > 10) {
        pullStartYRef.current = null;
        pullStartXRef.current = null;
        setPullDistance(0);
        return;
      }

      if (dy > 8 && dy > dx) {
        pullActiveRef.current = true;
        setPullDistance(Math.min(APP_REFRESH_PULL_MAX_PX, Math.round(dy * 0.55)));
      } else if (dy <= 0 && pullActiveRef.current) {
        pullActiveRef.current = false;
        setPullDistance(0);
      }
    },
    [disabled, isRefreshing]
  );

  const handleTouchEnd = useCallback(() => {
    const shouldRefresh =
      !disabled &&
      pullActiveRef.current &&
      pullDistance >= APP_REFRESH_PULL_TRIGGER_PX;
    pullStartYRef.current = null;
    pullStartXRef.current = null;
    pullActiveRef.current = false;
    setPullDistance(0);
    if (shouldRefresh && !isRefreshing) {
      triggerRefresh();
    }
  }, [disabled, isRefreshing, pullDistance, triggerRefresh]);

  const contextValue = useMemo<AppRefreshContextValue>(
    () => ({
      isRefreshing,
      refreshError,
      sectionLabel,
      triggerRefresh,
      dismissError: () => onDismissError?.(),
    }),
    [isRefreshing, refreshError, sectionLabel, triggerRefresh, onDismissError]
  );

  return (
    <AppRefreshContext.Provider value={contextValue}>
      <div
        ref={shellRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className="relative w-full h-full overflow-hidden flex flex-col"
      >
        <AppRefreshPill
          pullDistance={pullDistance}
          isRefreshing={isRefreshing}
          label={sectionLabel}
        />
        <AppRefreshErrorBanner
          error={refreshError}
          isRefreshing={isRefreshing}
          onRetry={triggerRefresh}
          onDismiss={onDismissError}
        />
        {children}
      </div>
    </AppRefreshContext.Provider>
  );
}
