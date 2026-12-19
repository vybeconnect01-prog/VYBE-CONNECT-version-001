import {
  CoinPackage,
  CommunityItem,
  CreatorSummary,
  DirectMessageThread,
  GiftTier,
  InboxNotification,
  LiveChatMessage,
  MatchCandidate,
  SubscriptionPlan,
  TrendingHashtag,
  UserProfile,
  VibeTheme,
  VybePost,
} from '../types/vybe';
export { TRENDING_HASHTAGS } from './trendingHashtags';

export const COMMUNITY_CATEGORIES: string[] = [
  'Music',
  'Technology',
  'Education',
  'Business',
  'Entertainment',
  'Gaming',
  'Art',
  'Creativity',
  'Sports',
  'Lifestyle',
];

/**
 * Neutral unauthenticated default profile — zero fake counts or dummy identity.
 */
export const INITIAL_USER: UserProfile = {
  uid: 'signed-out',
  name: 'Guest',
  handle: '@guest',
  bio: '',
  interests: [],
  language: 'English',
  country: 'Kenya',
  followingCount: 0,
  followersCount: '0',
  likesCount: '0',
  verified: false,
  ageVerified: true,
  subscriptionTier: 'free',
  allowMessagesFrom: 'everyone',
  profileVisibility: 'public',
};

export const VIBE_THEMES: VibeTheme[] = [
  {
    name: 'Vybeverse Neon',
    gradient: 'linear-gradient(155deg, #2A0845 0%, #10101B 52%, #A020F0 100%)',
    accent: '#A020F0',
    secondary: '#FF2A85',
  },
  {
    name: 'Cyber Midnight',
    gradient: 'linear-gradient(155deg, #1C1C2B 0%, #10101B 55%, #00F0FF 100%)',
    accent: '#00F0FF',
    secondary: '#A020F0',
  },
  {
    name: 'Electric Orchid',
    gradient: 'linear-gradient(155deg, #10101B 0%, #310A3F 50%, #FF2A85 100%)',
    accent: '#FF2A85',
    secondary: '#A020F0',
  },
  {
    name: 'Luxury Afterglow',
    gradient: 'linear-gradient(155deg, #28104E 0%, #1C1C2B 55%, #FFD700 100%)',
    accent: '#FFD700',
    secondary: '#A020F0',
  },
];

export const SOUNDTRACK_OPTIONS: string[] = [];

export interface TrendingSoundItem {
  id: string;
  title: string;
  artist: string;
  genre: string;
  durationSec: number;
  uses: string;
  category: string;
  themeIndex: number;
}

/**
 * ZERO BOTS / ZERO FAKE ENGAGEMENT POLICY:
 * All seeded/dummy users, posts, sounds, creators, match candidates, communities,
 * notifications, messages, and live chat messages have been emptied.
 * Real data loads exclusively from authenticated server & Firestore records.
 */
export const TRENDING_SOUNDS: TrendingSoundItem[] = [];

export const INITIAL_POSTS: VybePost[] = [];

export { COIN_PACKAGES, INITIAL_GIFT_CATALOGUE as GIFT_TIERS, DEFAULT_ECONOMY_CONFIG } from './giftCatalogue';

export {
  DEFAULT_PREMIUM_PLAN_CONFIG,
  buildOfficialVybePlusPlans,
  SUBSCRIPTION_PLANS,
  PREMIUM_PROFILE_THEMES,
  PREMIUM_COMMUNITY_THEMES,
} from './premiumConfig';

export const TOP_CREATORS: CreatorSummary[] = [];

export interface SeedCreatorMetadata {
  uid: string;
  handle: string;
  name: string;
  bio: string;
  avatarUrl: string;
  avatarInitials: string;
  verified: boolean;
  isOfficialAccount?: boolean;
  city: string;
  country: string;
  specialty: string;
  interests: string[];
  followersCount: string;
  followingCount: number;
  likesCount: string;
}

export const SEED_CREATOR_DIRECTORY: SeedCreatorMetadata[] = [];

export const INITIAL_MATCH_CANDIDATES: MatchCandidate[] = [];

export const INITIAL_COMMUNITIES: CommunityItem[] = [];

export const INITIAL_NOTIFICATIONS: InboxNotification[] = [];

export const INITIAL_MESSAGES: DirectMessageThread[] = [];

export const SAMPLE_LIVE_MESSAGES: Omit<LiveChatMessage, 'id'>[] = [];

export const HELP_FAQS = [
  {
    q: 'How do Vybe Coins (VC) work?',
    a: 'Vybe Coins (VC) are digital platform credits valued at 130 VC = $1.00 USD (~$0.0077 per VC). Official Coin Packages range from Starter (50 VC / $0.38 USD) up to Elite (20,000 VC + 5,000 Bonus / $153.85 USD) and are credited strictly after backend PayPal or Paystack USD verification.',
  },
  {
    q: 'How do creators generate income on Vybe Connect?',
    a: 'Like TikTok, eligible 18+ creators earn USD across five channels: Virtual Gifts (70% creator / 30% platform split), Creator Rewards Program ($0.65 USD per 1,000 qualified views), Fan Club Subscriptions (70/30 split), Creator Shop Affiliate Commissions (80/20 split), and Brand Marketplace campaigns.',
  },
  {
    q: 'Why does Vybe Connect require users to be 18+?',
    a: 'Per Section 2 of our Terms and Conditions (effective 19 November 2026), Vybe Connect is intended for users aged 18 and above to safeguard USD digital payments, creator monetisation, live broadcasting, and open community interactions.',
  },
  {
    q: 'Can I make Audio and Video calls in Chat?',
    a: 'Yes! Open any conversation in Inbox and tap the cellphone icon in the top-right chat header to choose between an Audio Call or Video Call.',
  },
  {
    q: 'Which email should I contact for payment vs general support?',
    a: 'For coin purchase problems, Paystack or PayPal payments, failed transactions, missing coins, wallet balance issues, refunds, duplicate charges, or creator payouts, email vybepaymentshq@gmail.com. For account, login, profile, user reporting, harassment, content complaints, technical issues, or general support, email Vybeconnect01@gmail.com.',
  },
];
