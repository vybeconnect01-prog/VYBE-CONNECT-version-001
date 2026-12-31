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
  monthlyPriceKes: 129,
  annualPriceKes: 1235,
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

export interface MembershipTierDefinition {
  tier: MembershipTierId;
  rank: number;
  name: string;
  badgeLabel: string;
  tagline: string;
  monthlyPlanId: SubscriptionPlanId | null;
  annualPlanId: SubscriptionPlanId | null;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  dailyBoosts: number;
  adExperience: 'standard' | 'ad_light' | 'minimal' | 'ad_free';
  analyticsLevel: 'basic' | 'standard' | 'additional' | 'advanced' | 'ultra';
  prioritySupport: boolean;
  dedicatedSupport: boolean;
  ultraCommunityAccess: boolean;
  earlyAccess: boolean;
  animatedProfileEffects: boolean;
  promotionalToolsLimit: number;
  accentHex: string;
  highlight?: boolean;
  features: string[];
}

export const MEMBERSHIP_TIER_DEFINITIONS: MembershipTierDefinition[] = [
  {
    tier: 'free',
    rank: 0,
    name: 'VYBE FREE',
    badgeLabel: '',
    tagline: 'Everything essential to watch, connect, chat and create.',
    monthlyPlanId: null,
    annualPlanId: null,
    monthlyPriceUsd: 0,
    annualPriceUsd: 0,
    dailyBoosts: 1,
    adExperience: 'standard',
    analyticsLevel: 'basic',
    prioritySupport: false,
    dedicatedSupport: false,
    ultraCommunityAccess: false,
    earlyAccess: false,
    animatedProfileEffects: false,
    promotionalToolsLimit: 0,
    accentHex: '#A1A1AA',
    features: [
      'Watch videos and explore content',
      'Upload photos and videos',
      'Chat, connect and join communities',
      'Access Discover and Match (1 daily boost)',
      'Receive virtual gifts & keep 70% creator split',
      'Basic creator tools',
    ],
  },
  {
    tier: 'plus',
    rank: 1,
    name: 'VYBE PLUS',
    badgeLabel: 'PLUS',
    tagline: 'Affordable upgrade with cyan identity and daily boosts.',
    monthlyPlanId: 'vybe_plus_monthly',
    annualPlanId: 'vybe_plus_annual',
    monthlyPriceUsd: 0.99,
    annualPriceUsd: 9.5,
    dailyBoosts: 5,
    adExperience: 'ad_light',
    analyticsLevel: 'standard',
    prioritySupport: false,
    dedicatedSupport: false,
    ultraCommunityAccess: false,
    earlyAccess: false,
    animatedProfileEffects: false,
    promotionalToolsLimit: 0,
    accentHex: '#00F0FF',
    features: [
      'Everything in Free',
      'Ad-light experience',
      '5 daily Discover boosts',
      'Premium profile themes',
      'Additional profile customisation',
      'Exclusive cyan PLUS badge',
    ],
  },
  {
    tier: 'vip',
    rank: 2,
    name: 'VYBE VIP',
    badgeLabel: 'VIP',
    tagline: 'Stand out with rich purple styling, insights and priority care.',
    monthlyPlanId: 'vybe_vip_monthly',
    annualPlanId: 'vybe_vip_annual',
    monthlyPriceUsd: 2.49,
    annualPriceUsd: 23.9,
    dailyBoosts: 12,
    adExperience: 'ad_light',
    analyticsLevel: 'additional',
    prioritySupport: true,
    dedicatedSupport: false,
    ultraCommunityAccess: false,
    earlyAccess: false,
    animatedProfileEffects: false,
    promotionalToolsLimit: 0,
    accentHex: '#A855F7',
    highlight: true,
    features: [
      'Everything in Plus',
      '12 daily Discover boosts',
      'Exclusive purple VIP badge',
      'Advanced profile customisation',
      'Additional creator insights',
      'Priority support access',
    ],
  },
  {
    tier: 'elite',
    rank: 3,
    name: 'VYBE ELITE',
    badgeLabel: 'ELITE',
    tagline: 'Dark metallic precision with deep analytics for active creators.',
    monthlyPlanId: 'vybe_elite_monthly',
    annualPlanId: 'vybe_elite_annual',
    monthlyPriceUsd: 4.99,
    annualPriceUsd: 47.9,
    dailyBoosts: 25,
    adExperience: 'minimal',
    analyticsLevel: 'advanced',
    prioritySupport: true,
    dedicatedSupport: false,
    ultraCommunityAccess: false,
    earlyAccess: false,
    animatedProfileEffects: false,
    promotionalToolsLimit: 0,
    accentHex: '#D4D4D8',
    features: [
      'Everything in VIP',
      '25 daily Discover boosts',
      'Exclusive dark metallic Elite themes',
      'Advanced creator analytics',
      'Premium profile customisation',
      'Priority customer support',
    ],
  },
  {
    tier: 'ultra',
    rank: 4,
    name: 'VYBE PREMIUM ULTRA',
    badgeLabel: 'ULTRA',
    tagline: 'Exclusive black & gold identity with dedicated concierge support.',
    monthlyPlanId: 'vybe_ultra_monthly',
    annualPlanId: 'vybe_ultra_annual',
    monthlyPriceUsd: 99,
    annualPriceUsd: 950,
    dailyBoosts: 50,
    adExperience: 'ad_free',
    analyticsLevel: 'ultra',
    prioritySupport: true,
    dedicatedSupport: true,
    ultraCommunityAccess: true,
    earlyAccess: true,
    animatedProfileEffects: true,
    promotionalToolsLimit: 10,
    accentHex: '#D4AF37',
    features: [
      'Everything in Elite (ad-free)',
      'Exclusive black & gold Ultra identity',
      'Animated profile effects & effects suite',
      'Full creator performance dashboard',
      'Enhanced promo tools (up to 10 campaign slots/mo)*',
      'Dedicated premium support & Ultra community',
      'Early access to selected new features',
    ],
  },
];

export const TIER_ORDER_MAP: Record<MembershipTierId, number> = {
  free: 0,
  plus: 1,
  vip: 2,
  elite: 3,
  ultra: 4,
};

export interface DisplayCurrencyMeta {
  code: SupportedDisplayCurrency;
  symbol: string;
  label: string;
  decimals: number;
  note: string;
}

export const SUPPORTED_DISPLAY_CURRENCIES: DisplayCurrencyMeta[] = [
  { code: 'USD', symbol: '$', label: 'US Dollar', decimals: 2, note: 'Global reference · PayPal settlement currency' },
  { code: 'KES', symbol: 'KES ', label: 'Kenyan Shilling', decimals: 0, note: 'Paystack KES settlement currency' },
  { code: 'NGN', symbol: '₦', label: 'Nigerian Naira', decimals: 0, note: 'Regional display estimate' },
  { code: 'UGX', symbol: 'UGX ', label: 'Ugandan Shilling', decimals: 0, note: 'Regional display estimate' },
  { code: 'TZS', symbol: 'TZS ', label: 'Tanzanian Shilling', decimals: 0, note: 'Regional display estimate' },
  { code: 'ZAR', symbol: 'R', label: 'South African Rand', decimals: 2, note: 'Regional display estimate' },
  { code: 'GBP', symbol: '£', label: 'British Pound', decimals: 2, note: 'Regional display estimate' },
  { code: 'EUR', symbol: '€', label: 'Euro', decimals: 2, note: 'Regional display estimate' },
];

// Configurable regional reference prices (tuned for purchasing-power fairness rather than raw FX multiplication).
// Checkout settlement strictly uses PayPal (USD) or Paystack (KES).
export const REGIONAL_DISPLAY_PRICES: Record<
  SupportedDisplayCurrency,
  Record<Exclude<MembershipTierId, 'free'>, { monthly: number; annual: number }>
> = {
  USD: {
    plus: { monthly: 0.99, annual: 9.5 },
    vip: { monthly: 2.49, annual: 23.9 },
    elite: { monthly: 4.99, annual: 47.9 },
    ultra: { monthly: 99, annual: 950 },
  },
  KES: {
    plus: { monthly: 129, annual: 1235 },
    vip: { monthly: 325, annual: 3110 },
    elite: { monthly: 649, annual: 6225 },
    ultra: { monthly: 12870, annual: 123500 },
  },
  NGN: {
    plus: { monthly: 1200, annual: 11500 },
    vip: { monthly: 3000, annual: 28800 },
    elite: { monthly: 6000, annual: 57600 },
    ultra: { monthly: 135000, annual: 1296000 },
  },
  UGX: {
    plus: { monthly: 3500, annual: 33600 },
    vip: { monthly: 8900, annual: 85400 },
    elite: { monthly: 17900, annual: 171800 },
    ultra: { monthly: 359000, annual: 3446000 },
  },
  TZS: {
    plus: { monthly: 2500, annual: 24000 },
    vip: { monthly: 6200, annual: 59500 },
    elite: { monthly: 12500, annual: 120000 },
    ultra: { monthly: 250000, annual: 2400000 },
  },
  ZAR: {
    plus: { monthly: 17.99, annual: 172.7 },
    vip: { monthly: 44.99, annual: 431.9 },
    elite: { monthly: 89.99, annual: 863.9 },
    ultra: { monthly: 1799, annual: 17270 },
  },
  GBP: {
    plus: { monthly: 0.79, annual: 7.58 },
    vip: { monthly: 1.99, annual: 19.1 },
    elite: { monthly: 3.99, annual: 38.3 },
    ultra: { monthly: 79, annual: 758 },
  },
  EUR: {
    plus: { monthly: 0.89, annual: 8.54 },
    vip: { monthly: 2.29, annual: 21.98 },
    elite: { monthly: 4.49, annual: 43.1 },
    ultra: { monthly: 89, annual: 854 },
  },
};

export function resolveMembershipTierFromPlanId(raw?: string | null): MembershipTierId {
  const s = String(raw || '').toLowerCase().trim();
  if (s.includes('ultra')) return 'ultra';
  if (s.includes('elite')) return 'elite';
  if (s.includes('vip')) return 'vip';
  if (s.includes('plus') || s === 'vybe_plus' || s === 'basic' || s === 'pro' || s === 'ultimate') {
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
  return MEMBERSHIP_TIER_DEFINITIONS.find((d) => d.tier === tier) || MEMBERSHIP_TIER_DEFINITIONS[0];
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
  kesPerUsd = 130
): SubscriptionPlan[] {
  const rate = Math.max(1, Number(kesPerUsd || 130));
  const plans: SubscriptionPlan[] = [];

  for (const def of MEMBERSHIP_TIER_DEFINITIONS) {
    if (def.tier === 'free' || !def.monthlyPlanId || !def.annualPlanId) continue;
    const monthlyKes = Math.max(50, Math.round(def.monthlyPriceUsd * rate));
    const annualKes = Math.max(100, Math.round(def.annualPriceUsd * rate));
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
      highlight: def.highlight,
      audience: def.tagline,
      renewalText: `Billed monthly at $${def.monthlyPriceUsd.toFixed(2)} USD (Paystack: KES ${monthlyKes.toLocaleString()}). Auto-renews every 30 days until canceled.`,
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
      discountPercent: 20,
      dailyBoosts: def.dailyBoosts,
      highlight: def.highlight,
      audience: `Save 20% · $${savingsUsd.toFixed(2)}/yr off vs monthly`,
      renewalText: `Billed annually at $${def.annualPriceUsd.toFixed(2)} USD (Paystack: KES ${annualKes.toLocaleString()}). Auto-renews every 365 days until canceled.`,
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
    desc: 'Crisp turquoise edge built for Vybe Plus',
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
    minTier: 'vip',
    bannerClass: 'bg-gradient-to-br from-black via-[#130820] to-[#1E0A36] border-purple-500/45',
    cardBorderClass: 'border-purple-500/45',
    accentHex: '#A855F7',
  },
  {
    id: 'velvet_eclipse',
    name: 'Velvet Eclipse',
    desc: 'Subtle violet-noir gradient studio banner',
    minTier: 'vip',
    bannerClass: 'bg-gradient-to-r from-[#09090B] via-[#1B0B2E] to-[#09090B] border-purple-400/40',
    cardBorderClass: 'border-purple-400/40',
    accentHex: '#C084FC',
  },
  {
    id: 'obsidian_platinum',
    name: 'Obsidian Platinum',
    desc: 'Dark metallic finish exclusive to Elite',
    minTier: 'elite',
    bannerClass: 'bg-gradient-to-br from-[#0A0A0C] via-[#1A1B22] to-[#09090B] border-zinc-300/45',
    cardBorderClass: 'border-zinc-300/45',
    accentHex: '#E4E4E7',
  },
  {
    id: 'platinum_monolith',
    name: 'Platinum Monolith',
    desc: 'Minimalist silver frame on matte black',
    minTier: 'elite',
    bannerClass: 'bg-gradient-to-br from-zinc-950 via-zinc-900 to-black border-zinc-300/35',
    cardBorderClass: 'border-zinc-300/35',
    accentHex: '#E4E4E7',
  },
  {
    id: 'sovereign_gold',
    name: 'Sovereign Gold',
    desc: 'Black & champagne gold exclusive to Ultra',
    minTier: 'ultra',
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
    badgeText: 'VYBE+ Noir',
  },
  {
    id: 'amethyst_club',
    label: 'Amethyst Lounge',
    cardClass: 'bg-gradient-to-br from-black via-[#140923] to-zinc-950 border-purple-500/40',
    badgeText: 'VIP Amethyst',
  },
  {
    id: 'platinum_studio',
    label: 'Platinum Circle',
    cardClass: 'bg-gradient-to-br from-zinc-900/90 to-black border-zinc-300/30',
    badgeText: 'Elite Platinum',
  },
];
