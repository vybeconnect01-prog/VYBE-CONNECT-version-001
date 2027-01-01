import {
  CommunityItem,
  MembershipTierId,
  PremiumPlanConfig,
  PremiumProfileThemeId,
  SubscriptionPlan,
  SubscriptionPlanId,
  SupportedDisplayCurrency,
} from '../types/vybe';

export const DEFAULT_PREMIUM_PLAN_CONFIG: PremiumPlanConfig = {
  enabled: true,
  monthlyPriceKes: 450,
  annualPriceKes: 3400,
  additionalDailyBoosts: 4,
  freeDailyBoosts: 1,
  googlePlayMonthlySku: 'vybe_plus_monthly',
  googlePlayAnnualSku: 'vybe_plus_annual',
  benefits: {
    adFree: true,
    discoverBoosts: true,
    profileCustomization: true,
    creatorAnalytics: true,
    connectionPreferences: true,
    communityFeatures: true,
    createStudioTools: true,
  },
};

export type ActiveMembershipTierId = 'free' | 'plus' | 'pro' | 'black';

export interface MembershipTierDefinition {
  tier: ActiveMembershipTierId;
  rank: number;
  name: string;
  subtitle: string;
  badgeLabel: string;
  tagline: string;
  monthlyPlanId: SubscriptionPlanId | null;
  annualPlanId: SubscriptionPlanId | null;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  monthlyPriceKesPpp: number;
  annualPriceKesPpp: number;
  annualDiscountPercent: number;
  trialDaysAnnual: number;
  dailyBoosts: number;
  monthlyBoosts: number;
  adExperience: 'standard' | 'ad_light' | 'minimal' | 'ad_free';
  analyticsLevel: 'basic' | 'standard' | 'additional' | 'advanced' | 'ultra';
  prioritySupport: boolean;
  dedicatedSupport: boolean;
  ultraCommunityAccess: boolean;
  earlyAccess: boolean;
  animatedProfileEffects: boolean;
  promotionalToolsLimit: number;
  globalPassport: boolean;
  seeWhoViewed: boolean;
  incognitoMode: boolean;
  priorityMessaging: boolean;
  vipLoungesAccess: boolean;
  giftablePlusPassesPerMonth: number;
  accentHex: string;
  highlight?: boolean;
  includesPrefix?: string;
  features: string[];
}

export const MEMBERSHIP_TIER_DEFINITIONS: MembershipTierDefinition[] = [
  {
    tier: 'free',
    rank: 0,
    name: 'VYBE Free',
    subtitle: 'Casual Explorers',
    badgeLabel: '',
    tagline: 'Core access, limited discovery, standard profile.',
    monthlyPlanId: null,
    annualPlanId: null,
    monthlyPriceUsd: 0,
    annualPriceUsd: 0,
    monthlyPriceKesPpp: 0,
    annualPriceKesPpp: 0,
    annualDiscountPercent: 0,
    trialDaysAnnual: 0,
    dailyBoosts: 1,
    monthlyBoosts: 0,
    adExperience: 'standard',
    analyticsLevel: 'basic',
    prioritySupport: false,
    dedicatedSupport: false,
    ultraCommunityAccess: false,
    earlyAccess: false,
    animatedProfileEffects: false,
    promotionalToolsLimit: 0,
    globalPassport: false,
    seeWhoViewed: false,
    incognitoMode: false,
    priorityMessaging: false,
    vipLoungesAccess: false,
    giftablePlusPassesPerMonth: 0,
    accentHex: '#A1A1AA',
    features: [
      'Core social feed, chat & community access',
      'Limited daily discovery & connection cap',
      'Standard profile with 1 daily Discover boost',
      'Receive virtual gifts (70% net creator split)',
    ],
  },
  {
    tier: 'plus',
    rank: 1,
    name: 'VYBE Plus',
    subtitle: 'Active Networkers',
    badgeLabel: 'PLUS',
    tagline: 'Removes friction, boosts visibility, adds controls.',
    monthlyPlanId: 'vybe_plus_monthly',
    annualPlanId: 'vybe_plus_annual',
    monthlyPriceUsd: 7.99,
    annualPriceUsd: 59.99,
    monthlyPriceKesPpp: 450,
    annualPriceKesPpp: 3400,
    annualDiscountPercent: 37,
    trialDaysAnnual: 7,
    dailyBoosts: 5,
    monthlyBoosts: 1,
    adExperience: 'ad_free',
    analyticsLevel: 'standard',
    prioritySupport: false,
    dedicatedSupport: false,
    ultraCommunityAccess: false,
    earlyAccess: false,
    animatedProfileEffects: false,
    promotionalToolsLimit: 0,
    globalPassport: true,
    seeWhoViewed: true,
    incognitoMode: false,
    priorityMessaging: false,
    vipLoungesAccess: false,
    giftablePlusPassesPerMonth: 0,
    accentHex: '#00F0FF',
    features: [
      'Unlimited connections, swipes, and pings',
      'See who viewed / liked your profile',
      'Global Passport: connect in any city worldwide',
      'Ad-free experience',
      '1 monthly Boost (60-min peak-hour visibility spike)',
      'Custom app icons and profile themes',
    ],
  },
  {
    tier: 'pro',
    rank: 2,
    name: 'VYBE Pro',
    subtitle: 'Power Users & Creators',
    badgeLabel: 'PRO',
    tagline: 'Heavy discovery, analytics, monetization & priority.',
    monthlyPlanId: 'vybe_pro_monthly',
    annualPlanId: 'vybe_pro_annual',
    monthlyPriceUsd: 19.99,
    annualPriceUsd: 149.99,
    monthlyPriceKesPpp: 1200,
    annualPriceKesPpp: 9000,
    annualDiscountPercent: 37,
    trialDaysAnnual: 7,
    dailyBoosts: 15,
    monthlyBoosts: 5,
    adExperience: 'ad_free',
    analyticsLevel: 'advanced',
    prioritySupport: true,
    dedicatedSupport: false,
    ultraCommunityAccess: false,
    earlyAccess: false,
    animatedProfileEffects: false,
    promotionalToolsLimit: 5,
    globalPassport: true,
    seeWhoViewed: true,
    incognitoMode: true,
    priorityMessaging: true,
    vipLoungesAccess: false,
    giftablePlusPassesPerMonth: 0,
    accentHex: '#A855F7',
    highlight: true,
    includesPrefix: 'Everything in VYBE Plus, plus:',
    features: [
      'Priority Messaging / Direct Pings (bypass requests)',
      'Verified "Pro" badge',
      'Deep analytics (views, demographics, top posts)',
      'Advanced search filters (industry, intent, verified)',
      '5 monthly Boosts + Incognito Mode',
      'Creator Monetization unlock (paid rooms, tips, tickets)',
    ],
  },
  {
    tier: 'black',
    rank: 3,
    name: 'VYBE Black',
    subtitle: 'Global VIP · Elites, Brands & Founders',
    badgeLabel: 'BLACK',
    tagline: 'Status symbol, global concierge, exclusive access.',
    monthlyPlanId: 'vybe_black_monthly',
    annualPlanId: 'vybe_black_annual',
    monthlyPriceUsd: 49.99,
    annualPriceUsd: 399.99,
    monthlyPriceKesPpp: 3500,
    annualPriceKesPpp: 28000,
    annualDiscountPercent: 33,
    trialDaysAnnual: 7,
    dailyBoosts: 50,
    monthlyBoosts: 10,
    adExperience: 'ad_free',
    analyticsLevel: 'ultra',
    prioritySupport: true,
    dedicatedSupport: true,
    ultraCommunityAccess: true,
    earlyAccess: true,
    animatedProfileEffects: true,
    promotionalToolsLimit: 10,
    globalPassport: true,
    seeWhoViewed: true,
    incognitoMode: true,
    priorityMessaging: true,
    vipLoungesAccess: true,
    giftablePlusPassesPerMonth: 2,
    accentHex: '#F5D76E',
    includesPrefix: 'Everything in VYBE Pro, plus:',
    features: [
      'Exclusive "Black" animated profile ring & badge',
      'Invitation-only VIP lounges & global circles',
      'Real-world event priority & partner venue perks',
      'Dedicated 24/7 human concierge / priority support',
      '2 giftable 7-day VYBE Plus passes every month',
    ],
  },
];

export interface AlaCarteAddOn {
  id: string;
  name: string;
  priceLabel: string;
  priceUsd: number;
  bundleLabel?: string;
  bundlePriceUsd?: number;
  description: string;
  category: 'boost' | 'ping' | 'event';
}

export const A_LA_CARTE_ADDONS: AlaCarteAddOn[] = [
  {
    id: 'addon_spotlight_boost',
    name: 'Spotlight Boost',
    priceLabel: '$2.99 (1 hour)',
    priceUsd: 2.99,
    bundleLabel: '5-pack for $11.99',
    bundlePriceUsd: 11.99,
    description: 'Peak-hour visibility spike across Discover and nearby feeds.',
    category: 'boost',
  },
  {
    id: 'addon_super_ping',
    name: 'Super Pings / Priority Notes',
    priceLabel: '$1.99 each',
    priceUsd: 1.99,
    description: 'Guaranteed notification alert that stands out above standard requests.',
    category: 'ping',
  },
  {
    id: 'addon_event_pass',
    name: 'Event Access Passes',
    priceLabel: '$5–$50',
    priceUsd: 5,
    description: 'One-off entry for live workshops, creator sessions, or VIP parties.',
    category: 'event',
  },
];

export const GLOBAL_BILLING_CHANNELS = [
  { region: 'East & West Africa', methods: 'M-Pesa / Flutterwave / Paystack', webDiscountNote: '10–15% off web checkout' },
  { region: 'Brazil', methods: 'PIX', webDiscountNote: '10–15% off web checkout' },
  { region: 'India', methods: 'UPI', webDiscountNote: '10–15% off web checkout' },
  { region: 'Global Web', methods: 'Stripe / PayPal', webDiscountNote: '10–15% off web checkout' },
  { region: 'Mobile Stores', methods: 'Apple App Store & Google Play Billing', webDiscountNote: 'Standard store billing' },
] as const;

export const SMART_TRIAL_POLICY = {
  annualPlansOnly: true,
  trialDays: 7,
  reminderDay: 5,
  summary: '7-day free trial on Annual plans only, with an automatic Day 5 reminder before billing.',
} as const;

export const RETENTION_SAVE_OFFERS = [
  {
    id: 'pause_plan',
    title: 'Pause for 1–3 months',
    description: 'Keep your profile, saved chats, and loyalty streak intact while taking a break.',
    ctaLabel: 'Pause Instead',
  },
  {
    id: 'discount_50_2mo',
    title: '50% off next 2 months',
    description: 'Stay active at half price for your next two billing cycles before canceling.',
    ctaLabel: 'Claim 50% Off',
  },
] as const;

export const LOYALTY_PERK_POLICY = {
  consecutiveMonthsRequired: 6,
  extraMonthlyBoosts: 1,
  badgeLabel: 'Loyalty Badge',
  summary: 'After 6 consecutive paid months, earn a Loyalty Badge plus 1 extra monthly Boost.',
} as const;

export const TIER_ORDER_MAP: Record<MembershipTierId, number> = {
  free: 0,
  plus: 1,
  pro: 2,
  vip: 2, // legacy alias -> pro
  elite: 2, // legacy alias -> pro
  black: 3,
  ultra: 3, // legacy alias -> black
};

export interface DisplayCurrencyMeta {
  code: SupportedDisplayCurrency;
  symbol: string;
  label: string;
  decimals: number;
  note: string;
}

export const SUPPORTED_DISPLAY_CURRENCIES: DisplayCurrencyMeta[] = [
  { code: 'USD', symbol: '$', label: 'US Dollar', decimals: 2, note: 'Global anchor pricing · PayPal settlement currency' },
  { code: 'KES', symbol: 'KES ', label: 'Kenyan Shilling', decimals: 0, note: 'East Africa PPP pricing · Paystack KES checkout' },
  { code: 'NGN', symbol: '₦', label: 'Nigerian Naira', decimals: 0, note: 'West Africa PPP reference estimate' },
  { code: 'UGX', symbol: 'UGX ', label: 'Ugandan Shilling', decimals: 0, note: 'East Africa PPP reference estimate' },
  { code: 'TZS', symbol: 'TZS ', label: 'Tanzanian Shilling', decimals: 0, note: 'East Africa PPP reference estimate' },
  { code: 'ZAR', symbol: 'R', label: 'South African Rand', decimals: 2, note: 'Regional PPP reference estimate' },
  { code: 'GBP', symbol: '£', label: 'British Pound', decimals: 2, note: 'Global reference estimate' },
  { code: 'EUR', symbol: '€', label: 'Euro', decimals: 2, note: 'Global reference estimate' },
];

// Global USD anchor + PPP regional pricing (East Africa KES exact per spec).
export const REGIONAL_DISPLAY_PRICES: Record<
  SupportedDisplayCurrency,
  Record<Exclude<ActiveMembershipTierId, 'free'>, { monthly: number; annual: number }>
> = {
  USD: {
    plus: { monthly: 7.99, annual: 59.99 },
    pro: { monthly: 19.99, annual: 149.99 },
    black: { monthly: 49.99, annual: 399.99 },
  },
  KES: {
    plus: { monthly: 450, annual: 3400 },
    pro: { monthly: 1200, annual: 9000 },
    black: { monthly: 3500, annual: 28000 },
  },
  NGN: {
    plus: { monthly: 5200, annual: 39000 },
    pro: { monthly: 13800, annual: 103000 },
    black: { monthly: 40000, annual: 320000 },
  },
  UGX: {
    plus: { monthly: 12900, annual: 97000 },
    pro: { monthly: 34500, annual: 259000 },
    black: { monthly: 100000, annual: 800000 },
  },
  TZS: {
    plus: { monthly: 9000, annual: 68000 },
    pro: { monthly: 24000, annual: 180000 },
    black: { monthly: 70000, annual: 560000 },
  },
  ZAR: {
    plus: { monthly: 99, annual: 749 },
    pro: { monthly: 249, annual: 1849 },
    black: { monthly: 699, annual: 5599 },
  },
  GBP: {
    plus: { monthly: 6.49, annual: 47.99 },
    pro: { monthly: 15.99, annual: 119.99 },
    black: { monthly: 39.99, annual: 319.99 },
  },
  EUR: {
    plus: { monthly: 7.49, annual: 55.99 },
    pro: { monthly: 18.49, annual: 139.99 },
    black: { monthly: 45.99, annual: 369.99 },
  },
};

export function resolveMembershipTierFromPlanId(raw?: string | null): ActiveMembershipTierId {
  const s = String(raw || '').toLowerCase().trim();
  if (s.includes('black') || s.includes('ultra')) return 'black';
  if (s.includes('pro') || s.includes('vip') || s.includes('elite')) return 'pro';
  if (s.includes('plus') || s === 'vybe_plus' || s === 'basic' || s === 'ultimate') {
    return 'plus';
  }
  return 'free';
}

export function getBillingCycleFromPlanId(raw?: string | null): 'monthly' | 'annual' {
  const s = String(raw || '').toLowerCase().trim();
  if (s.endsWith('_annual') || s === 'annual' || s === 'yearly' || s === 'ultimate') {
    return 'annual';
  }
  return 'monthly';
}

export function getTierDefinition(tier: MembershipTierId): MembershipTierDefinition {
  const normalized: ActiveMembershipTierId =
    tier === 'ultra' || tier === 'black'
      ? 'black'
      : tier === 'vip' || tier === 'elite' || tier === 'pro'
      ? 'pro'
      : tier === 'plus'
      ? 'plus'
      : 'free';
  return MEMBERSHIP_TIER_DEFINITIONS.find((d) => d.tier === normalized) || MEMBERSHIP_TIER_DEFINITIONS[0];
}

export function formatDisplayCurrency(
  amount: number,
  currency: SupportedDisplayCurrency
): string {
  const meta =
    SUPPORTED_DISPLAY_CURRENCIES.find((c) => c.code === currency) ||
    SUPPORTED_DISPLAY_CURRENCIES[0];
  if (meta.decimals === 0) {
    return `${meta.symbol}${Math.round(amount).toLocaleString()}`;
  }
  return `${meta.symbol}${amount.toLocaleString(undefined, {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  })}`;
}

export function buildGlobalMembershipPlans(
  _config: PremiumPlanConfig = DEFAULT_PREMIUM_PLAN_CONFIG,
  _kesPerUsd = 130
): SubscriptionPlan[] {
  const plans: SubscriptionPlan[] = [];

  for (const def of MEMBERSHIP_TIER_DEFINITIONS) {
    if (def.tier === 'free' || !def.monthlyPlanId || !def.annualPlanId) continue;
    const monthlyKes = def.monthlyPriceKesPpp;
    const annualKes = def.annualPriceKesPpp;
    const savingsUsd = Math.max(
      0,
      Math.round((def.monthlyPriceUsd * 12 - def.annualPriceUsd) * 100) / 100
    );
    const savingsKes = Math.max(0, monthlyKes * 12 - annualKes);

    plans.push({
      id: def.monthlyPlanId,
      tier: def.tier,
      name: `${def.name} Monthly`,
      billingCycle: 'monthly',
      priceKes: monthlyKes,
      priceUsd: def.monthlyPriceUsd,
      dailyBoosts: def.dailyBoosts,
      monthlyBoosts: def.monthlyBoosts,
      webDiscountPercent: 12,
      highlight: def.highlight,
      audience: def.tagline,
      renewalText: `Billed monthly at $${def.monthlyPriceUsd.toFixed(2)} USD (East Africa PPP: KES ${monthlyKes.toLocaleString()}/mo). Auto-renews every 30 days until canceled.`,
      features: def.features,
    });

    plans.push({
      id: def.annualPlanId,
      tier: def.tier,
      name: `${def.name} Annual`,
      billingCycle: 'annual',
      priceKes: annualKes,
      priceUsd: def.annualPriceUsd,
      savingsKes,
      savingsUsd,
      discountPercent: def.annualDiscountPercent,
      trialDays: def.trialDaysAnnual,
      dailyBoosts: def.dailyBoosts,
      monthlyBoosts: def.monthlyBoosts,
      webDiscountPercent: 12,
      highlight: def.highlight,
      audience: `${def.trialDaysAnnual}-day free trial · Save ~${def.annualDiscountPercent}% ($${savingsUsd.toFixed(2)}/yr off)`,
      renewalText: `Includes ${def.trialDaysAnnual}-day free trial (Day 5 reminder). Then billed annually at $${def.annualPriceUsd.toFixed(2)} USD (East Africa PPP: KES ${annualKes.toLocaleString()}/yr).`,
      features: def.features,
    });
  }

  return plans;
}

export function buildOfficialVybePlusPlans(
  config: PremiumPlanConfig = DEFAULT_PREMIUM_PLAN_CONFIG,
  kesPerUsd = 130
): SubscriptionPlan[] {
  return buildGlobalMembershipPlans(config, kesPerUsd);
}

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = buildGlobalMembershipPlans(
  DEFAULT_PREMIUM_PLAN_CONFIG,
  130
);

export const PREMIUM_PROFILE_THEMES: Array<{
  id: PremiumProfileThemeId;
  name: string;
  desc: string;
  minTier?: MembershipTierId;
  bannerClass: string;
  cardBorderClass: string;
  accentHex: string;
}> = [
  {
    id: 'default',
    name: 'Classic Obsidian',
    desc: 'Standard Vybe Connect dark surface',
    minTier: 'free',
    bannerClass: 'bg-zinc-950 border-white/10',
    cardBorderClass: 'border-white/10',
    accentHex: '#FFFFFF',
  },
  {
    id: 'cyan_pulse',
    name: 'Cyan Pulse',
    desc: 'Crisp turquoise edge built for VYBE Plus',
    minTier: 'plus',
    bannerClass: 'bg-gradient-to-br from-[#060E14] via-[#081A22] to-black border-vybeCyan/45',
    cardBorderClass: 'border-vybeCyan/45',
    accentHex: '#00F0FF',
  },
  {
    id: 'obsidian_noir',
    name: 'Noir Monochrome',
    desc: 'Crisp black-and-white editorial contrast',
    minTier: 'plus',
    bannerClass: 'bg-gradient-to-br from-black via-zinc-950 to-zinc-900 border-white/25',
    cardBorderClass: 'border-white/30',
    accentHex: '#F4F4F5',
  },
  {
    id: 'royal_amethyst',
    name: 'Royal Amethyst',
    desc: 'Deep black with sophisticated purple aura',
    minTier: 'pro',
    bannerClass: 'bg-gradient-to-br from-black via-[#130820] to-[#1E0A36] border-purple-500/45',
    cardBorderClass: 'border-purple-500/45',
    accentHex: '#A855F7',
  },
  {
    id: 'velvet_eclipse',
    name: 'Velvet Eclipse',
    desc: 'Subtle violet-noir gradient studio banner',
    minTier: 'pro',
    bannerClass: 'bg-gradient-to-r from-[#09090B] via-[#1B0B2E] to-[#09090B] border-purple-400/40',
    cardBorderClass: 'border-purple-400/40',
    accentHex: '#C084FC',
  },
  {
    id: 'obsidian_platinum',
    name: 'Obsidian Platinum',
    desc: 'Dark metallic finish exclusive to VYBE Pro',
    minTier: 'pro',
    bannerClass: 'bg-gradient-to-br from-[#0A0A0C] via-[#1A1B22] to-[#09090B] border-zinc-300/45',
    cardBorderClass: 'border-zinc-300/45',
    accentHex: '#E4E4E7',
  },
  {
    id: 'sovereign_gold',
    name: 'Black & Gold VIP',
    desc: 'Animated black & champagne gold exclusive to VYBE Black',
    minTier: 'black',
    bannerClass: 'bg-gradient-to-br from-black via-[#161105] to-[#0A0906] border-[#D4AF37]/60',
    cardBorderClass: 'border-[#D4AF37]/60',
    accentHex: '#D4AF37',
  },
];

export const PREMIUM_COMMUNITY_THEMES: Array<{
  id: NonNullable<CommunityItem['premiumTheme']>;
  label: string;
  cardClass: string;
  badgeText: string;
}> = [
  {
    id: 'default',
    label: 'Standard Card',
    cardClass: 'bg-card border-white/10',
    badgeText: 'Community',
  },
  {
    id: 'monochrome_noir',
    label: 'Noir Editorial',
    cardClass: 'bg-zinc-950 border-white/25',
    badgeText: 'VYBE Plus',
  },
  {
    id: 'amethyst_club',
    label: 'Pro Studio Lounge',
    cardClass: 'bg-gradient-to-br from-black via-[#140923] to-zinc-950 border-purple-500/40',
    badgeText: 'VYBE Pro',
  },
  {
    id: 'platinum_studio',
    label: 'Black VIP Circle',
    cardClass: 'bg-gradient-to-br from-zinc-900/90 to-black border-[#D4AF37]/40',
    badgeText: 'VYBE Black',
  },
];
