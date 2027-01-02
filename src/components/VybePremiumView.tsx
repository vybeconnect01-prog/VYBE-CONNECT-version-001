import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Check,
  Crown,
  Diamond,
  Flame,
  Globe,
  Headphones,
  Lock,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  A_LA_CARTE_ADDONS,
  ActiveMembershipTierId,
  DEFAULT_PREMIUM_PLAN_CONFIG,
  GLOBAL_BILLING_CHANNELS,
  LOYALTY_PERK_POLICY,
  MEMBERSHIP_TIER_DEFINITIONS,
  PREMIUM_PROFILE_THEMES,
  REGIONAL_DISPLAY_PRICES,
  RETENTION_SAVE_OFFERS,
  SMART_TRIAL_POLICY,
  SUPPORTED_DISPLAY_CURRENCIES,
  TIER_ORDER_MAP,
  buildGlobalMembershipPlans,
  formatDisplayCurrency,
  getTierDefinition,
  resolveMembershipTierFromPlanId,
} from '../data/premiumConfig';
import {
  MembershipTierId,
  PremiumPlanConfig,
  PremiumProfileEffectId,
  PremiumProfileThemeId,
  PremiumUserPreferences,
  SubscriptionPlan,
  SubscriptionPlanId,
  SupportedDisplayCurrency,
  UserProfile,
  UserSubscriptionState,
} from '../types/vybe';
import { VybePremiumBadge } from './VybePremiumBadge';

interface VybePremiumViewProps {
  user: UserProfile;
  premiumState: UserSubscriptionState | null;
  planConfig?: PremiumPlanConfig;
  kesPerUsd?: number;
  paystackConfigured?: boolean;
  paypalConfigured?: boolean;
  googlePlayComingSoon?: boolean;
  loadingStatus?: boolean;
  onSubscribe: (planId: SubscriptionPlanId, provider: 'paystack' | 'paypal') => void;
  onScheduleDowngrade?: (planId: SubscriptionPlanId) => Promise<{ ok: boolean; error?: string }>;
  onCancelSubscription: (reason?: string) => Promise<{ ok: boolean; error?: string }>;
  onRestoreSubscription: () => Promise<{ ok: boolean; message?: string }>;
  onUpdatePreferences: (
    patch: Partial<PremiumUserPreferences>
  ) => Promise<{ ok: boolean; error?: string }>;
  onMarkNotificationsRead: () => Promise<void>;
  onNavigateSection?: (section: 'discover' | 'insights' | 'match' | 'communities' | 'profile') => void;
}

const PROFILE_EFFECT_OPTIONS: Array<{
  id: PremiumProfileEffectId;
  label: string;
  desc: string;
  minTier: MembershipTierId;
}> = [
  { id: 'none', label: 'Clean Frame', desc: 'Crisp minimalist border', minTier: 'free' },
  { id: 'pulse_ring', label: 'Halo Ring', desc: 'Subtle cyan/violet aura', minTier: 'plus' },
  { id: 'amethyst_shimmer', label: 'Amethyst Shimmer', desc: 'Deep purple metallic edge', minTier: 'pro' },
  { id: 'obsidian_aura', label: 'Obsidian Aura', desc: 'Monochrome contrast halo', minTier: 'pro' },
  { id: 'platinum_edge', label: 'Platinum Edge', desc: 'Brushed silver metallic rim', minTier: 'pro' },
  { id: 'gold_shimmer', label: 'Black VIP Animated Ring', desc: 'Exclusive animated Black & gold ring', minTier: 'black' },
];

function formatDateLabel(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getTierCardClass(tier: MembershipTierId, isCurrent: boolean): string {
  const ring = isCurrent ? ' ring-1 ring-offset-2 ring-offset-[#050507]' : '';
  switch (tier) {
    case 'plus':
      return `bg-gradient-to-b from-[#07161E] via-[#0B0D14] to-[#08080D] border-vybeCyan/45 hover:border-vybeCyan/75${ring} ${
        isCurrent ? 'ring-vybeCyan/70' : ''
      }`;
    case 'pro':
    case 'vip':
    case 'elite':
      return `bg-gradient-to-b from-[#170928] via-[#0E0A18] to-[#08080D] border-purple-400/55 hover:border-purple-300/80 shadow-[0_0_28px_rgba(168,85,247,0.16)]${ring} ${
        isCurrent ? 'ring-purple-400/80' : ''
      }`;
    case 'black':
    case 'ultra':
      return `bg-gradient-to-b from-[#1B1406] via-[#0E0B05] to-[#060503] border-[#D4AF37]/65 hover:border-[#F5D76E]/85 shadow-[0_0_32px_rgba(212,175,55,0.18)]${ring} ${
        isCurrent ? 'ring-[#D4AF37]/85' : ''
      }`;
    default:
      return `bg-[#0B0B10] border-white/12 hover:border-white/25${ring} ${
        isCurrent ? 'ring-white/40' : ''
      }`;
  }
}

function getTierButtonClass(tier: MembershipTierId): string {
  switch (tier) {
    case 'plus':
      return 'bg-vybeCyan text-[#050507] hover:brightness-110';
    case 'pro':
    case 'vip':
    case 'elite':
      return 'bg-gradient-to-r from-purple-500 to-fuchsia-500 text-white hover:brightness-110';
    case 'black':
    case 'ultra':
      return 'bg-gradient-to-r from-[#C99B2E] via-[#F5D76E] to-[#B8860B] text-[#090702] hover:brightness-110';
    default:
      return 'bg-white/10 text-zinc-200 hover:bg-white/15';
  }
}

function TierGlyph({ tier, className = 'w-4 h-4' }: { tier: MembershipTierId; className?: string }) {
  switch (tier) {
    case 'plus':
      return <Sparkles className={`${className} text-vybeCyan`} />;
    case 'pro':
    case 'vip':
    case 'elite':
      return <Crown className={`${className} text-purple-300`} />;
    case 'black':
    case 'ultra':
      return <Diamond className={`${className} text-[#F5D76E]`} />;
    default:
      return <Check className={`${className} text-zinc-400`} />;
  }
}

function getStatusDisplay(state: UserSubscriptionState | null, activeTierName: string): {
  label: string;
  detail: string;
  toneClass: string;
} {
  if (!state || !state.entitlements?.isActive) {
    if (state?.status === 'payment_failed') {
      return {
        label: 'Payment Failed',
        detail: 'Your last checkout did not verify. Retry with PayPal or Paystack below.',
        toneClass: 'bg-rose-950/80 text-rose-100 border-rose-400/45',
      };
    }
    if (state?.status === 'pending') {
      return {
        label: 'Payment Pending',
        detail: 'Awaiting verified server confirmation before activating membership.',
        toneClass: 'bg-amber-950/60 text-amber-100 border-amber-400/35',
      };
    }
    if (state?.status === 'expired') {
      return {
        label: 'Membership Expired',
        detail: 'Core Free features remain active. Upgrade anytime to restore perks.',
        toneClass: 'bg-zinc-900 text-zinc-200 border-white/15',
      };
    }
    if (state?.status === 'refunded') {
      return {
        label: 'Refunded · Revoked',
        detail: 'This subscription was refunded and paid perks were revoked.',
        toneClass: 'bg-rose-950/80 text-rose-100 border-rose-400/45',
      };
    }
    return {
      label: 'VYBE FREE',
      detail: 'Full core social access · 1 free Discover boost daily',
      toneClass: 'bg-zinc-900 text-zinc-200 border-white/15',
    };
  }

  if (state.status === 'canceled') {
    return {
      label: `${activeTierName} · Canceling`,
      detail: state.expirationDate
        ? `Access stays active until ${formatDateLabel(state.expirationDate)}`
        : 'Auto-renewal disabled',
      toneClass: 'bg-amber-950/60 text-amber-100 border-amber-400/35',
    };
  }

  return {
    label: `${activeTierName} Active`,
    detail: state.renewalDate
      ? `Auto-renews on ${formatDateLabel(state.renewalDate)}`
      : 'Verified membership benefits active',
    toneClass: 'bg-[#081A22] text-vybeCyan border-vybeCyan/45',
  };
}

export function VybePremiumView({
  user,
  premiumState,
  planConfig,
  kesPerUsd = 130,
  googlePlayComingSoon = true,
  loadingStatus = false,
  onSubscribe,
  onScheduleDowngrade,
  onCancelSubscription,
  onRestoreSubscription,
  onUpdatePreferences,
  onMarkNotificationsRead,
  onNavigateSection,
}: VybePremiumViewProps) {
  const effectiveConfig = premiumState?.planConfig || planConfig || DEFAULT_PREMIUM_PLAN_CONFIG;
  const plans = useMemo(
    () => buildGlobalMembershipPlans(effectiveConfig, kesPerUsd),
    [effectiveConfig, kesPerUsd]
  );

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual');
  const [displayCurrency, setDisplayCurrency] = useState<SupportedDisplayCurrency>('USD');
  const [selectedGateway, setSelectedGateway] = useState<'paypal' | 'paystack'>('paypal');
  const [confirmPlan, setConfirmPlan] = useState<SubscriptionPlan | null>(null);
  const [downgradePlan, setDowngradePlan] = useState<SubscriptionPlan | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const isEntitled = Boolean(premiumState?.entitlements?.isActive);
  const activeTier: MembershipTierId = isEntitled
    ? premiumState?.tier || resolveMembershipTierFromPlanId(premiumState?.planId)
    : 'free';
  const activeTierDef = getTierDefinition(activeTier);
  const activeRank = TIER_ORDER_MAP[activeTier];
  const statusDisplay = getStatusDisplay(premiumState, activeTierDef.name);
  const currencyMeta =
    SUPPORTED_DISPLAY_CURRENCIES.find((c) => c.code === displayCurrency) ||
    SUPPORTED_DISPLAY_CURRENCIES[0];

  // Customization draft synced with server preferences
  const [showBadge, setShowBadge] = useState<boolean>(
    premiumState?.preferences?.showBadge ?? true
  );
  const [profileTheme, setProfileTheme] = useState<PremiumProfileThemeId>(
    premiumState?.preferences?.profileTheme ?? 'default'
  );
  const [profileEffect, setProfileEffect] = useState<PremiumProfileEffectId>(
    premiumState?.preferences?.profileEffect ?? 'none'
  );
  const [customTagline, setCustomTagline] = useState<string>(
    premiumState?.preferences?.customTagline ?? ''
  );

  useEffect(() => {
    if (!premiumState?.preferences) return;
    setShowBadge(premiumState.preferences.showBadge);
    setProfileTheme(premiumState.preferences.profileTheme);
    setProfileEffect(premiumState.preferences.profileEffect);
    setCustomTagline(premiumState.preferences.customTagline);
  }, [premiumState?.preferences]);

  const unreadNotifications = (premiumState?.notifications || []).filter((n) => !n.read);
  const boostQuota = premiumState?.boostQuota;
  const totalDailyLimit = boostQuota?.totalDailyLimit ?? activeTierDef.dailyBoosts;
  const remainingToday = boostQuota?.remainingToday ?? totalDailyLimit;
  const usedToday = boostQuota?.usedToday ?? 0;

  const findPlan = (tier: MembershipTierId, cycle: 'monthly' | 'annual'): SubscriptionPlan | null => {
    if (tier === 'free') return null;
    const def = getTierDefinition(tier);
    const id = cycle === 'annual' ? def.annualPlanId : def.monthlyPlanId;
    return plans.find((p) => p.id === id) || null;
  };

  const getLocalPriceLabel = (tier: Exclude<ActiveMembershipTierId, 'free'>, cycle: 'monthly' | 'annual') => {
    const val = REGIONAL_DISPLAY_PRICES[displayCurrency]?.[tier]?.[cycle];
    if (typeof val === 'number') {
      return formatDisplayCurrency(val, displayCurrency);
    }
    const def = getTierDefinition(tier);
    return formatDisplayCurrency(cycle === 'annual' ? def.annualPriceUsd : def.monthlyPriceUsd, 'USD');
  };

  const handleTierAction = (tier: MembershipTierId) => {
    if (tier === 'free') return;
    const targetPlan = findPlan(tier, billingCycle);
    if (!targetPlan) return;
    const targetRank = TIER_ORDER_MAP[tier];
    if (isEntitled && targetRank < activeRank) {
      setDowngradePlan(targetPlan);
      return;
    }
    setConfirmPlan(targetPlan);
  };

  const handleConfirmCheckout = () => {
    if (!confirmPlan) return;
    const planId = confirmPlan.id as SubscriptionPlanId;
    setConfirmPlan(null);
    onSubscribe(planId, selectedGateway);
  };

  const handleConfirmDowngrade = async () => {
    if (!downgradePlan) return;
    const targetId = downgradePlan.id as SubscriptionPlanId;
    setBusyAction('downgrade');
    setFeedback(null);
    if (onScheduleDowngrade) {
      const res = await onScheduleDowngrade(targetId);
      setBusyAction(null);
      setDowngradePlan(null);
      setFeedback(
        res.ok
          ? {
              type: 'ok',
              text: `Plan change scheduled. You will keep ${activeTierDef.name} benefits until your current period ends.`,
            }
          : { type: 'err', text: res.error || 'Could not schedule plan change.' }
      );
      return;
    }
    setBusyAction(null);
    setDowngradePlan(null);
    setFeedback({
      type: 'warn',
      text: 'Downgrades take effect at the end of your billing period. Cancel auto-renewal to stop the current plan first.',
    });
  };

  const handleCancelConfirmed = async () => {
    setBusyAction('cancel');
    setFeedback(null);
    const res = await onCancelSubscription(cancelReason.trim() || undefined);
    setBusyAction(null);
    setCancelModalOpen(false);
    setCancelReason('');
    if (res.ok) {
      setFeedback({
        type: 'ok',
        text: `Auto-renewal canceled. Your ${activeTierDef.name} access remains active until your current billing period ends.`,
      });
    } else {
      setFeedback({
        type: 'err',
        text: res.error || 'Unable to cancel subscription.',
      });
    }
  };

  const handleRestore = async () => {
    setBusyAction('restore');
    setFeedback(null);
    const res = await onRestoreSubscription();
    setBusyAction(null);
    setFeedback({
      type: res.ok ? 'ok' : 'warn',
      text: res.message || (res.ok ? 'Subscription status synchronized.' : 'No active subscription found to restore.'),
    });
  };

  const handleSavePreferences = async () => {
    if (!isEntitled) {
      setFeedback({
        type: 'warn',
        text: 'Upgrade to Vybe Plus or higher to save custom profile themes and badges.',
      });
      return;
    }
    setBusyAction('prefs');
    setFeedback(null);
    const res = await onUpdatePreferences({
      showBadge,
      profileTheme,
      profileEffect,
      customTagline: customTagline.trim().slice(0, 60),
    });
    setBusyAction(null);
    setFeedback(
      res.ok
        ? { type: 'ok', text: 'Membership profile styling and badge preferences saved.' }
        : { type: 'err', text: res.error || 'Could not update profile preferences.' }
    );
  };

  return (
    <section className="w-full h-full overflow-y-auto no-scrollbar bg-[#050507] pt-5 pb-28 lg:pb-12 px-4 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Global Membership Hero */}
        <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0A0A12] via-[#120822] to-[#070B10] border border-white/12 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-vybeCyan">
                <Crown className="w-3.5 h-3.5" />
                <span>VYBE CONNECT MEMBERSHIP</span>
              </span>
              <VybePremiumBadge
                active={isEntitled}
                tier={activeTier}
                showBadge={premiumState?.preferences?.showBadge !== false}
                size="sm"
              />
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-4xl tracking-tight text-white">
              Global Membership Built for Every Creator &amp; Member
            </h1>
            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
              Core social features stay 100% free. Upgrade only when you want extra Discover boosts,
              refined profile styling, deeper creator insights, priority support, or the exclusive
              black &amp; gold Ultra experience. Memberships never change your coin wallet or 70/30 creator split.
            </p>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-2.5 shrink-0">
            <div className={`px-3.5 py-2 rounded-xl border text-xs font-bold ${statusDisplay.toneClass}`}>
              {loadingStatus ? 'Checking membership...' : statusDisplay.label}
            </div>
            <button
              type="button"
              onClick={handleRestore}
              disabled={busyAction === 'restore'}
              className="min-h-[40px] px-4 py-2 rounded-full bg-obsidian/90 border border-white/15 backdrop-blur-md hover:border-vybeCyan/50 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer transition disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-vybeCyan ${busyAction === 'restore' ? 'animate-spin' : ''}`} />
              <span>Sync Subscription</span>
            </button>
          </div>
        </header>

        {/* Feedback Banner */}
        {feedback && (
          <div
            role="status"
            className={`rounded-2xl px-4 py-3 border text-xs font-semibold flex items-center justify-between gap-3 ${
              feedback.type === 'ok'
                ? 'bg-[#081A22] border-vybeCyan/40 text-white'
                : feedback.type === 'warn'
                ? 'bg-amber-950/60 border-amber-400/35 text-amber-100'
                : 'bg-rose-950/80 border-rose-400/45 text-rose-100'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Dismiss notice"
              className="text-zinc-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Unread Lifecycle Notifications */}
        {unreadNotifications.length > 0 && (
          <div className="rounded-2xl bg-[#0B0B12] border border-purple-400/35 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Bell className="w-4 h-4 text-vybeCyan" />
                <span>Membership Updates ({unreadNotifications.length})</span>
              </div>
              <button
                type="button"
                onClick={() => void onMarkNotificationsRead()}
                className="text-[11px] font-bold text-vybeCyan hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            </div>
            <div className="space-y-2">
              {unreadNotifications.slice(0, 3).map((n) => (
                <div
                  key={n.id}
                  className="rounded-xl bg-black/60 border border-white/10 px-3 py-2 flex items-start justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-white">{n.title}</div>
                    <p className="text-[11px] text-zinc-400 mt-0.5">{n.message}</p>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500 whitespace-nowrap">
                    {formatDateLabel(n.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Current Plan & Boost Quota */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-2xl bg-[#0B0B12] border border-white/12 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Current Membership
                </div>
                <div className="font-display font-extrabold text-xl text-white mt-0.5 flex items-center gap-2.5">
                  <span>{activeTierDef.name}</span>
                  <VybePremiumBadge active={isEntitled} tier={activeTier} size="sm" />
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">{statusDisplay.detail}</p>
                {premiumState?.scheduledPlanId && (
                  <p className="text-[11px] text-amber-200 mt-1.5 inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Scheduled change: {getTierDefinition(resolveMembershipTierFromPlanId(premiumState.scheduledPlanId)).name} at next renewal
                    </span>
                  </p>
                )}
              </div>
              {premiumState?.status === 'active' && premiumState.autoRenew && (
                <button
                  type="button"
                  onClick={() => setCancelModalOpen(true)}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-rose-950/70 border border-white/15 hover:border-rose-400/45 text-xs font-bold text-zinc-200 hover:text-rose-100 cursor-pointer transition"
                >
                  Cancel Auto-Renewal
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-white/10">
              <div>
                <div className="text-[11px] text-zinc-400">Start Date</div>
                <div className="text-xs font-mono font-bold text-white mt-0.5 tabular-nums">
                  {formatDateLabel(premiumState?.startDate)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-400">
                  {premiumState?.status === 'canceled' ? 'Access Ends' : 'Next Renewal'}
                </div>
                <div className="text-xs font-mono font-bold text-white mt-0.5 tabular-nums">
                  {formatDateLabel(premiumState?.expirationDate || premiumState?.renewalDate)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-400">Auto-Renewal</div>
                <div className="text-xs font-bold text-white mt-0.5">
                  {premiumState?.autoRenew ? 'Enabled' : 'Off'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-400">Billing Gateway</div>
                <div className="text-xs font-bold text-white mt-0.5 uppercase">
                  {premiumState?.provider || '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#0B0B12] border border-white/12 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Daily Discover Boosts
                </span>
                <Flame className="w-4 h-4 text-vybeCyan" />
              </div>
              <div className="font-mono font-extrabold text-2xl text-white tabular-nums">
                {remainingToday}{' '}
                <span className="text-sm text-zinc-400 font-normal">/ {totalDailyLimit} left today</span>
              </div>
              <p className="text-[11px] text-zinc-400">
                Resets daily (UTC) · {activeTierDef.name} includes {totalDailyLimit} boost{totalDailyLimit === 1 ? '' : 's'}/day.
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-vybeCyan to-purple-500 transition-all"
                  style={{
                    width: `${Math.min(100, Math.round(((totalDailyLimit - usedToday) / Math.max(1, totalDailyLimit)) * 100))}%`,
                  }}
                />
              </div>
              {onNavigateSection && (
                <button
                  type="button"
                  onClick={() => onNavigateSection('discover')}
                  className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-extrabold cursor-pointer transition"
                >
                  Open Discover Boosts
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Billing Cycle, Regional Currency & Gateway Controls */}
        <div className="rounded-2xl bg-[#0B0B12] border border-white/12 p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          {/* Monthly / Annual Toggle */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex p-1 rounded-xl bg-black/70 border border-white/12">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-white text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  billingCycle === 'annual'
                    ? 'bg-gradient-to-r from-vybeCyan to-purple-500 text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <span>Annual</span>
                <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-black/40 text-vybeCyan">
                  -20%
                </span>
              </button>
            </div>

            {/* Regional Currency Selector */}
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-black/70 border border-white/12 text-xs text-zinc-200">
              <Globe className="w-3.5 h-3.5 text-vybeCyan shrink-0" />
              <select
                value={displayCurrency}
                onChange={(e) => setDisplayCurrency(e.target.value as SupportedDisplayCurrency)}
                aria-label="Display currency"
                className="bg-transparent text-white font-bold focus:outline-none cursor-pointer"
              >
                {SUPPORTED_DISPLAY_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code} className="bg-[#0A0A12] text-white">
                    {c.code} — {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Gateway Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedGateway('paypal')}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1.5 ${
                selectedGateway === 'paypal'
                  ? 'bg-white text-black border-white'
                  : 'bg-black/60 text-zinc-200 border-white/15 hover:border-white/35'
              }`}
            >
              <span>PayPal (USD)</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-600/80 text-white font-extrabold">
                Global
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedGateway('paystack')}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                selectedGateway === 'paystack'
                  ? 'bg-white text-black border-white'
                  : 'bg-black/60 text-zinc-200 border-white/15 hover:border-white/35'
              }`}
            >
              Paystack (KES M-Pesa / Card)
            </button>
            {googlePlayComingSoon && (
              <span className="px-3 py-2 rounded-xl border border-dashed border-white/15 text-[11px] text-zinc-400">
                Google Play · Coming Soon
              </span>
            )}
          </div>
        </div>

        <p className="text-[11px] text-zinc-400 -mt-3 px-1">
          {currencyMeta.note}. Verified checkout settles strictly in{' '}
          <strong className="text-zinc-200">USD (PayPal)</strong> or{' '}
          <strong className="text-zinc-200">KES (Paystack)</strong> — exact charge is shown before payment confirmation.
        </p>

        {/* 4-Tier Global VIP Membership Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {MEMBERSHIP_TIER_DEFINITIONS.map((def) => {
            const isCurrent = activeTier === def.tier && (def.tier === 'free' ? !isEntitled : isEntitled);
            const isHigher = TIER_ORDER_MAP[def.tier] > activeRank;
            const isLower = TIER_ORDER_MAP[def.tier] < activeRank && def.tier !== 'free';
            const planForCycle = findPlan(def.tier, billingCycle);
            const priceLabel =
              def.tier === 'free'
                ? formatDisplayCurrency(0, displayCurrency)
                : getLocalPriceLabel(def.tier, billingCycle);
            const usdRef = billingCycle === 'annual' ? def.annualPriceUsd : def.monthlyPriceUsd;

            return (
              <div
                key={def.tier}
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-5 transition ${getTierCardClass(
                  def.tier,
                  isCurrent
                )}`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <TierGlyph tier={def.tier} className="w-4 h-4" />
                        <h2 className="font-display font-extrabold text-sm tracking-wide text-white">
                          {def.name}
                        </h2>
                      </div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        {def.subtitle}
                      </p>
                      <p className="text-[11px] text-zinc-300 leading-snug">{def.tagline}</p>
                    </div>
                    {def.highlight && !isCurrent && (
                      <span className="px-2 py-0.5 rounded bg-purple-500/25 border border-purple-400/50 text-[9px] font-extrabold uppercase tracking-wider text-purple-200 shrink-0">
                        Popular
                      </span>
                    )}
                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded bg-white/15 text-[9px] font-extrabold uppercase tracking-wider text-white shrink-0">
                        Current
                      </span>
                    )}
                  </div>

                  <div className="space-y-0.5">
                    <div className="font-mono font-extrabold text-2xl text-white tabular-nums">
                      {priceLabel}
                      <span className="text-xs font-normal text-zinc-400">
                        /{billingCycle === 'annual' ? 'yr' : 'mo'}
                      </span>
                    </div>
                    {def.tier !== 'free' && (
                      <div className="text-[10px] font-mono text-zinc-400 tabular-nums">
                        {displayCurrency === 'USD'
                          ? `East Africa PPP: KES ${(billingCycle === 'annual' ? def.annualPriceKesPpp : def.monthlyPriceKesPpp).toLocaleString()}/${billingCycle === 'annual' ? 'yr' : 'mo'}`
                          : `Global USD: $${usdRef.toFixed(2)}/${billingCycle === 'annual' ? 'yr' : 'mo'}`}
                      </div>
                    )}
                    {def.tier !== 'free' && billingCycle === 'annual' && (
                      <div className="text-[10px] font-semibold text-vybeCyan">
                        ~{def.annualDiscountPercent}% off · {def.trialDaysAnnual}-day free trial
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    {def.includesPrefix && (
                      <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        {def.includesPrefix}
                      </div>
                    )}
                    <ul className="space-y-2 text-[11px] text-zinc-200">
                      {def.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2 leading-snug">
                          <Check
                            className="w-3.5 h-3.5 shrink-0 mt-0.5"
                            style={{ color: def.accentHex }}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {def.tier === 'free' ? (
                  <button
                    type="button"
                    disabled
                    className="w-full min-h-[40px] rounded-xl bg-white/5 border border-white/10 text-zinc-400 text-xs font-bold cursor-default"
                  >
                    {isCurrent ? 'Current Plan' : 'Included Free'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleTierAction(def.tier)}
                    disabled={!planForCycle || busyAction !== null}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-50 ${getTierButtonClass(
                      def.tier
                    )}`}
                  >
                    {isCurrent
                      ? `Renew ${def.name}`
                      : isHigher
                      ? billingCycle === 'annual'
                        ? `Start ${def.trialDaysAnnual}-Day Trial`
                        : `Choose ${def.name}`
                      : isLower
                      ? `Schedule ${def.badgeLabel}`
                      : `Upgrade to ${def.badgeLabel}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* À La Carte Add-Ons & Microtransactions */}
        <div className="rounded-2xl bg-[#0B0B12] border border-white/12 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-base text-white flex items-center gap-2">
                <Flame className="w-4 h-4 text-vybePink" />
                <span>À La Carte Add-Ons &amp; Microtransactions</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Optional one-off visibility boosts, priority notes, and event entry passes.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {A_LA_CARTE_ADDONS.map((addon) => (
              <div
                key={addon.id}
                className="rounded-xl bg-black/55 border border-white/10 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-sm font-bold text-white">{addon.name}</div>
                  <div className="text-xs font-mono font-bold text-vybeCyan">{addon.priceLabel}</div>
                  {addon.bundleLabel && (
                    <div className="text-[11px] font-mono text-purple-300">{addon.bundleLabel}</div>
                  )}
                  <p className="text-[11px] text-zinc-400 leading-relaxed pt-1">
                    {addon.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Global Payment & Retention Policies */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-[#0B0B12] border border-white/12 p-5 space-y-3">
            <h2 className="font-display font-bold text-sm text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-vybeCyan" />
              <span>Global Regional Billing (Save 10–15% on Web)</span>
            </h2>
            <div className="space-y-2 text-xs">
              {GLOBAL_BILLING_CHANNELS.map((ch) => (
                <div
                  key={ch.region}
                  className="flex items-center justify-between gap-3 py-1.5 border-b border-white/[0.06] last:border-b-0"
                >
                  <div>
                    <div className="font-semibold text-white">{ch.region}</div>
                    <div className="text-[11px] text-zinc-400">{ch.methods}</div>
                  </div>
                  <span className="text-[10px] font-semibold text-vybeCyan shrink-0">
                    {ch.webDiscountNote}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-[#0B0B12] border border-white/12 p-5 space-y-3">
            <h2 className="font-display font-bold text-sm text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#F5D76E]" />
              <span>Smart Trials, Save Flows &amp; Loyalty Perks</span>
            </h2>
            <div className="space-y-2.5 text-xs text-zinc-300 leading-relaxed">
              <div className="rounded-xl bg-black/50 border border-white/8 p-3">
                <div className="font-bold text-white">7-Day Smart Trial (Annual Only)</div>
                <p className="text-[11px] text-zinc-400 mt-0.5">{SMART_TRIAL_POLICY.summary}</p>
              </div>
              <div className="rounded-xl bg-black/50 border border-white/8 p-3">
                <div className="font-bold text-white">Save Flows Before Canceling</div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Choose <strong className="text-zinc-200">Pause for 1–3 months</strong> or{' '}
                  <strong className="text-zinc-200">50% off next 2 months</strong> anytime before full cancellation.
                </p>
              </div>
              <div className="rounded-xl bg-black/50 border border-white/8 p-3">
                <div className="font-bold text-white">{LOYALTY_PERK_POLICY.badgeLabel} (6 Months)</div>
                <p className="text-[11px] text-zinc-400 mt-0.5">{LOYALTY_PERK_POLICY.summary}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Full Feature Comparison Table */}
        <div className="rounded-2xl bg-[#0B0B12] border border-white/12 p-5 overflow-x-auto">
          <h2 className="font-display font-bold text-base text-white mb-4 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-vybeCyan" />
            <span>Compare Membership Benefits</span>
          </h2>
          <table className="w-full min-w-[600px] text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-zinc-400">
                <th className="py-2.5 pr-4 font-semibold">Feature</th>
                <th className="py-2.5 px-2 font-bold text-zinc-200">Free</th>
                <th className="py-2.5 px-2 font-bold text-vybeCyan">Plus</th>
                <th className="py-2.5 px-2 font-bold text-purple-300">Pro</th>
                <th className="py-2.5 px-2 font-bold text-[#F5D76E]">Black VIP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 text-zinc-300">
              <tr>
                <td className="py-2.5 pr-4">Global Price / East Africa PPP</td>
                <td className="py-2.5 px-2 font-mono">$0 / KES 0</td>
                <td className="py-2.5 px-2 font-mono">$7.99 / KES 450</td>
                <td className="py-2.5 px-2 font-mono">$19.99 / KES 1,200</td>
                <td className="py-2.5 px-2 font-mono text-[#F5D76E]">$49.99 / KES 3,500</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Connections, Swipes &amp; Pings</td>
                <td className="py-2.5 px-2">Daily cap</td>
                <td className="py-2.5 px-2">Unlimited</td>
                <td className="py-2.5 px-2">Unlimited</td>
                <td className="py-2.5 px-2 text-[#F5D76E]">Unlimited</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Who Viewed / Global Passport / Ad-Free</td>
                <td className="py-2.5 px-2 text-zinc-600">—</td>
                <td className="py-2.5 px-2">Included</td>
                <td className="py-2.5 px-2">Included</td>
                <td className="py-2.5 px-2 text-[#F5D76E]">Included</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Monthly Boosts (60-min Peak Spike)</td>
                <td className="py-2.5 px-2 font-mono">0</td>
                <td className="py-2.5 px-2 font-mono">1 / mo</td>
                <td className="py-2.5 px-2 font-mono">5 / mo</td>
                <td className="py-2.5 px-2 font-mono text-[#F5D76E]">10 / mo</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Priority Messaging, Incognito &amp; Deep Analytics</td>
                <td className="py-2.5 px-2 text-zinc-600">—</td>
                <td className="py-2.5 px-2 text-zinc-600">—</td>
                <td className="py-2.5 px-2">Included</td>
                <td className="py-2.5 px-2 text-[#F5D76E]">Included</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Creator Monetization Unlock</td>
                <td className="py-2.5 px-2">Gifts (70/30)</td>
                <td className="py-2.5 px-2">Gifts (70/30)</td>
                <td className="py-2.5 px-2">Rooms, Tips &amp; Tickets</td>
                <td className="py-2.5 px-2 text-[#F5D76E]">Lowest Fees</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">VIP Lounges, 24/7 Concierge &amp; Giftable Passes</td>
                <td className="py-2.5 px-2 text-zinc-600">—</td>
                <td className="py-2.5 px-2 text-zinc-600">—</td>
                <td className="py-2.5 px-2 text-zinc-600">—</td>
                <td className="py-2.5 px-2 text-[#F5D76E]">2 Plus passes/mo</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Tier-Gated Profile Customization Studio */}
        <div className="rounded-2xl bg-[#0B0B12] border border-white/12 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base text-white flex items-center gap-2">
                <Palette className="w-4 h-4 text-vybeCyan" />
                <span>Membership Profile Identity &amp; Effects</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Preview and customize themes, badges, and effects unlocked by your membership tier.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSavePreferences}
              disabled={!isEntitled || busyAction === 'prefs'}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-vybeCyan text-black text-xs font-extrabold cursor-pointer disabled:opacity-45 transition"
            >
              {busyAction === 'prefs' ? 'Saving...' : 'Save Identity'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Profile Themes
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PREMIUM_PROFILE_THEMES.map((theme) => {
                  const reqRank = TIER_ORDER_MAP[theme.minTier || 'free'];
                  const unlocked = activeRank >= reqRank;
                  const selected = profileTheme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => setProfileTheme(theme.id)}
                      className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                        selected
                          ? 'border-vybeCyan bg-white/10'
                          : 'border-white/10 bg-black/50 hover:border-white/25'
                      } ${unlocked ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span>{theme.name}</span>
                          {!unlocked && <Lock className="w-3 h-3 text-zinc-400" />}
                        </div>
                        <div className="text-[10px] text-zinc-400 truncate">
                          {unlocked ? theme.desc : `Requires ${getTierDefinition(theme.minTier || 'plus').name}`}
                        </div>
                      </div>
                      <span
                        className="w-5 h-5 rounded-full border border-white/30 shrink-0"
                        style={{ backgroundColor: theme.accentHex }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Badge &amp; Animated Effects
                </span>
                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showBadge}
                    disabled={!isEntitled}
                    onChange={(e) => setShowBadge(e.target.checked)}
                    className="accent-vybeCyan cursor-pointer"
                  />
                  <span>Show badge on profile</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PROFILE_EFFECT_OPTIONS.map((eff) => {
                  const unlocked = activeRank >= TIER_ORDER_MAP[eff.minTier];
                  const selected = profileEffect === eff.id;
                  return (
                    <button
                      key={eff.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => setProfileEffect(eff.id)}
                      className={`p-3 rounded-xl border text-left transition ${
                        selected
                          ? 'border-purple-400 bg-purple-950/30'
                          : 'border-white/10 bg-black/50 hover:border-white/25'
                      } ${unlocked ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}`}
                    >
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span>{eff.label}</span>
                        {!unlocked && <Lock className="w-3 h-3 text-zinc-400" />}
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        {unlocked ? eff.desc : `Requires ${getTierDefinition(eff.minTier).name}`}
                      </div>
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                maxLength={60}
                disabled={!isEntitled}
                value={customTagline}
                onChange={(e) => setCustomTagline(e.target.value)}
                placeholder="Optional custom member tagline (max 60 chars)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/70 border border-white/12 text-xs text-white focus:outline-none focus:border-vybeCyan disabled:opacity-50"
              />
            </div>
          </div>
        </div>

        {/* Billing History */}
        <div className="rounded-2xl bg-[#0B0B12] border border-white/12 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display font-bold text-base text-white">
                Subscription Billing History
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Server-verified charges, renewals, cancellations &amp; refunds · Separate from coins &amp; creator earnings
              </p>
            </div>
            <ShieldCheck className="w-4 h-4 text-vybeCyan" />
          </div>

          {!premiumState?.transactions || premiumState.transactions.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-white/10 rounded-xl">
              No subscription transactions recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-white/8">
              {premiumState.transactions.map((tx) => {
                const txTier = getTierDefinition(resolveMembershipTierFromPlanId(tx.planId));
                return (
                  <div
                    key={tx.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-white flex items-center gap-2">
                        <span>
                          {txTier.name} ({tx.billingCycle === 'annual' ? 'Annual' : 'Monthly'})
                        </span>
                        <span className="text-[10px] uppercase font-mono text-zinc-400">
                          · {tx.eventType.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                        Ref: {tx.reference} · {tx.provider.toUpperCase()} · {formatDateLabel(tx.createdAt)}
                      </div>
                      {tx.failureReason && (
                        <div className="text-[11px] text-rose-300">{tx.failureReason}</div>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className="font-bold text-white">
                          ${tx.usdAmount.toFixed(2)} USD
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          KES {tx.amountKes.toLocaleString()}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded text-[10px] font-extrabold uppercase border ${
                          tx.status === 'successful'
                            ? 'bg-[#081A22] text-vybeCyan border-vybeCyan/40'
                            : tx.status === 'refunded' || tx.status === 'failed'
                            ? 'bg-rose-950/80 text-rose-100 border-rose-400/45'
                            : 'bg-zinc-900 text-zinc-300 border-white/15'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Support & Security Reassurance Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-zinc-400">
          <div className="rounded-xl bg-[#0B0B12] border border-white/10 p-4 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-vybeCyan shrink-0 mt-0.5" />
            <span>Every subscription is verified server-side via PayPal or Paystack webhooks with idempotent protection.</span>
          </div>
          <div className="rounded-xl bg-[#0B0B12] border border-white/10 p-4 flex items-start gap-2.5">
            <Headphones className="w-4 h-4 text-purple-300 shrink-0 mt-0.5" />
            <span>Cancel auto-renewal anytime — paid access remains active until the end of your current period.</span>
          </div>
          <div className="rounded-xl bg-[#0B0B12] border border-white/10 p-4 flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-[#F5D76E] shrink-0 mt-0.5" />
            <span>Wallet balances, Purchased Coins, Bonus Coins, and Creator Earnings stay strictly separate.</span>
          </div>
        </div>
      </div>

      {/* Checkout Confirmation Modal */}
      {confirmPlan && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Membership Subscription"
          onClick={() => setConfirmPlan(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0B0B12] border border-vybeCyan/40 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display font-extrabold text-base text-white">
                  Confirm {confirmPlan.name}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Gateway: {selectedGateway === 'paypal' ? 'PayPal (USD)' : 'Paystack (KES M-Pesa / Card)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmPlan(null)}
                aria-label="Close confirmation"
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between font-mono tabular-nums">
                <span className="text-zinc-400">Verified Charge</span>
                <span className="font-bold text-white">
                  {selectedGateway === 'paypal'
                    ? `$${confirmPlan.priceUsd.toFixed(2)} USD`
                    : `KES ${confirmPlan.priceKes.toLocaleString()}`}
                </span>
              </div>
              <div className="flex justify-between font-mono tabular-nums text-[11px]">
                <span className="text-zinc-500">Billing Cycle</span>
                <span className="text-zinc-200 capitalize">{confirmPlan.billingCycle}</span>
              </div>
              <p className="text-[11px] text-zinc-400 pt-2 border-t border-white/10 leading-relaxed">
                {confirmPlan.renewalText} Zero Vybe Coins are credited by this membership.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmPlan(null)}
                className="flex-1 min-h-[42px] rounded-xl bg-white/8 hover:bg-white/12 text-xs font-bold text-zinc-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmCheckout}
                className="flex-1 min-h-[42px] rounded-xl bg-vybeCyan text-black text-xs font-extrabold hover:brightness-110 cursor-pointer"
              >
                Continue to Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scheduled Downgrade Modal */}
      {downgradePlan && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Schedule Plan Change"
          onClick={() => setDowngradePlan(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0B0B12] border border-amber-400/40 p-5 space-y-4 shadow-2xl"
          >
            <h3 className="font-display font-extrabold text-base text-white">
              Schedule Change to {downgradePlan.name}?
            </h3>
            <p className="text-xs text-zinc-300 leading-relaxed">
              You will keep full <strong className="text-white">{activeTierDef.name}</strong> benefits
              until <strong className="text-white">{formatDateLabel(premiumState?.expirationDate)}</strong>.
              Your next billing cycle will switch to {downgradePlan.name}.
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setDowngradePlan(null)}
                className="flex-1 min-h-[42px] rounded-xl bg-white/8 text-xs font-bold text-zinc-200 cursor-pointer"
              >
                Keep Current Plan
              </button>
              <button
                type="button"
                disabled={busyAction === 'downgrade'}
                onClick={() => void handleConfirmDowngrade()}
                className="flex-1 min-h-[42px] rounded-xl bg-amber-400 text-black text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'downgrade' ? 'Scheduling...' : 'Confirm Change'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Auto-Renewal Modal */}
      {cancelModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cancel Auto-Renewal"
          onClick={() => setCancelModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0B0B12] border border-rose-400/40 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-950/80 border border-rose-400/40 flex items-center justify-center text-rose-200 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display font-extrabold text-base text-white">
                  Cancel Auto-Renewal?
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  You will keep all {activeTierDef.name} benefits through{' '}
                  {formatDateLabel(premiumState?.expirationDate)}. Your account will then return to Vybe Free without losing posts, wallet coins, or earnings.
                </p>
              </div>
            </div>
            {/* Save Flows before full cancellation */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Before you go — Save Options
              </div>
              {RETENTION_SAVE_OFFERS.map((offer) => (
                <div
                  key={offer.id}
                  className="rounded-xl bg-black/55 border border-white/10 p-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-white">{offer.title}</div>
                    <p className="text-[10px] text-zinc-400 leading-snug mt-0.5">
                      {offer.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCancelModalOpen(false);
                      setFeedback({
                        type: 'ok',
                        text: `Save offer noted: "${offer.title}". Contact billing support to apply this to your next renewal.`,
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-vybeCyan/15 border border-vybeCyan/40 text-vybeCyan text-[11px] font-bold whitespace-nowrap cursor-pointer hover:bg-vybeCyan/25"
                  >
                    {offer.ctaLabel}
                  </button>
                </div>
              ))}
            </div>
            <textarea
              rows={2}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Optional: tell us why you're canceling"
              className="w-full rounded-xl bg-black/70 border border-white/12 p-3 text-xs text-white focus:outline-none focus:border-vybeCyan resize-none"
            />
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                className="flex-1 min-h-[42px] rounded-xl bg-white/8 text-xs font-bold text-zinc-200 cursor-pointer"
              >
                Keep Membership
              </button>
              <button
                type="button"
                disabled={busyAction === 'cancel'}
                onClick={() => void handleCancelConfirmed()}
                className="flex-1 min-h-[42px] rounded-xl bg-rose-950 hover:bg-rose-900 border border-rose-400/45 text-rose-100 text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'cancel' ? 'Canceling...' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
