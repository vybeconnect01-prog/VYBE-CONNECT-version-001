import React, { useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  Camera,
  Crown,
  ExternalLink,
  EyeOff,
  Film,
  Footprints,
  Globe,
  Grid3X3,
  Heart,
  History,
  Image as ImageIcon,
  Link2,
  Lock,
  MapPin,
  Pencil,
  Play,
  Repeat2,
  Settings,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { VerifiedBadge } from './VerifiedBadge';
import { VybeLogo } from './VybeLogo';
import { ProfileWaveHeader } from './ProfileWaveHeader';
import { ResilientPostMedia } from './ResilientMedia';
import { isOfficialVybeAccount } from '../utils/verification';
import { VIBE_THEMES } from '../data/seedData';
import {
  ProfileTab,
  UserProfile,
  UserSubscriptionState,
  VybePost,
} from '../types/vybe';
import { formatNumber, getInitials } from '../utils/formatters';
import { VybePremiumBadge } from './VybePremiumBadge';

export interface ProfileViewerEntry {
  id: string;
  uid?: string;
  name: string;
  handle: string;
  avatarUrl?: string;
  viewedAt: string;
}

function toSafeHttpUrl(raw?: string): { href: string; label: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.replace(/^www\./i, '');
    const pathPart = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    return {
      href: parsed.toString(),
      label: `${host}${pathPart}`.slice(0, 36),
    };
  } catch {
    return null;
  }
}

interface ProfileViewProps {
  user: UserProfile;
  posts: VybePost[];
  profileTab: ProfileTab;
  profileViewers?: ProfileViewerEntry[];
  profileViewHistoryEnabled?: boolean;
  followedHandles?: string[];
  followerHandles?: string[];
  pendingFriendRequestsCount?: number;
  premiumState?: UserSubscriptionState | null;
  getAuthToken?: () => Promise<string | null>;
  onOpenPremium?: () => void;
  onOpenFriends?: () => void;
  onOpenSettings?: () => void;
  onShareProfile?: () => void;
  onToggleFollowHandle?: (handle: string) => void;
  onToggleLikePost?: (postId: string) => void;
  onToggleProfileViewHistory?: (enabled: boolean) => void;
  onSwitchProfileTab: (tab: ProfileTab) => void;
  onOpenEditProfile: () => void;
  onOpenWatchHistory?: () => void;
  watchHistoryCount?: number;
  onOpenHub: () => void;
  onOpenSearch: () => void;
  unreadNotificationsCount?: number;
  onOpenNotifications?: () => void;
  onJumpToPost: (postId: string) => void;
  onDeletePost: (postId: string) => void;
  onUploadAvatar?: (file: File) => void;
  onUploadCover?: (file: File) => void;
  onRemoveCover?: () => void;
  onOpenCreatorProfileByHandle?: (
    handle: string,
    meta?: { uid?: string; name?: string; avatarUrl?: string }
  ) => void;
}

export function ProfileView({
  user,
  posts,
  profileTab,
  profileViewers = [],
  profileViewHistoryEnabled = true,
  followedHandles = [],
  followerHandles = [],
  pendingFriendRequestsCount = 0,
  premiumState = null,
  getAuthToken,
  onOpenPremium,
  onOpenFriends,
  onOpenSettings,
  onShareProfile,
  onToggleFollowHandle,
  onToggleLikePost,
  onToggleProfileViewHistory,
  onSwitchProfileTab,
  onOpenEditProfile,
  onOpenWatchHistory,
  watchHistoryCount = 0,
  onOpenHub,
  onOpenSearch,
  unreadNotificationsCount = 0,
  onOpenNotifications,
  onJumpToPost,
  onDeletePost,
  onUploadAvatar,
  onUploadCover,
  onRemoveCover,
  onOpenCreatorProfileByHandle,
}: ProfileViewProps) {
  const [deleteTargetPost, setDeleteTargetPost] = useState<VybePost | null>(null);
  const [profileViewsOpen, setProfileViewsOpen] = useState(false);
  const [serverProfileVisitors, setServerProfileVisitors] = useState<ProfileViewerEntry[]>([]);
  const [statsModal, setStatsModal] = useState<'following' | 'followers' | 'likes' | null>(null);
  const [postSort, setPostSort] = useState<'latest' | 'popular'>('latest');
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const isOwnedPost = (p: VybePost) =>
    Boolean(
      p.isMine ||
        (user.uid && user.uid !== 'guest-preview' && p.authorUid === user.uid) ||
        (user.handle && p.handle.toLowerCase() === user.handle.toLowerCase())
    );

  const startPostLongPress = (post: VybePost) => {
    if (profileTab !== 'posted' && profileTab !== 'videos' && profileTab !== 'private') return;
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setDeleteTargetPost(post);
    }, 550);
  };

  const cancelPostLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const myPosts = posts
    .filter((p) => isOwnedPost(p) && !p.isPrivate && p.status !== 'removed')
    .sort((a, b) => (postSort === 'popular' ? b.likes - a.likes : 0));
  const myVideos = myPosts.filter((p) => p.mediaType === 'video' || !p.mediaUrl);
  const privatePosts = posts.filter((p) => isOwnedPost(p) && p.isPrivate && p.status !== 'removed');
  const repostedPosts = posts.filter((p) => p.reposted && p.status !== 'removed');
  const savedPosts = posts.filter((p) => p.saved && p.status !== 'removed');
  const likedPosts = posts.filter((p) => p.liked && p.status !== 'removed');

  const visibleItems =
    profileTab === 'posted'
      ? myPosts
      : profileTab === 'videos'
      ? myVideos
      : profileTab === 'private'
      ? privatePosts
      : profileTab === 'reposts'
      ? repostedPosts
      : profileTab === 'saved'
      ? savedPosts
      : likedPosts;

  const initials = getInitials(user.name);
  const isPremiumActive = Boolean(premiumState?.entitlements?.isActive);
  const showPremiumBadge = isPremiumActive && premiumState?.preferences?.showBadge !== false;
  const customTagline = isPremiumActive
    ? premiumState?.preferences?.customTagline?.trim() || ''
    : '';

  const followingMap = new Map<string, string>();
  followedHandles.forEach((h) => {
    const clean = h.trim();
    if (clean) followingMap.set(clean.toLowerCase(), clean);
  });
  posts.forEach((p) => {
    if (p.followed && p.handle) {
      followingMap.set(p.handle.toLowerCase(), p.handle);
    }
  });
  const followingList = Array.from(followingMap.values());
  const followingSet = new Set(followingList.map((h) => h.toLowerCase()));

  const suggestedCreatorsMap = new Map<string, { handle: string; creatorName: string; tag: string }>();
  posts.forEach((p) => {
    if (!p.handle) return;
    const norm = p.handle.toLowerCase();
    if (norm === user.handle.toLowerCase() || followingSet.has(norm)) return;
    if (!suggestedCreatorsMap.has(norm)) {
      suggestedCreatorsMap.set(norm, {
        handle: p.handle,
        creatorName: p.authorName || p.handle.replace(/^@/, ''),
        tag: p.visualTag?.split('·')[0]?.trim() || 'Creator',
      });
    }
  });
  const suggestedCreators = Array.from(suggestedCreatorsMap.values()).slice(0, 8);

  const followerList = Array.from(
    new Set(followerHandles.map((h) => h.trim()).filter(Boolean))
  );
  const myLikesReceived = posts
    .filter((p) => isOwnedPost(p))
    .reduce((sum, p) => sum + Math.max(0, Number(p.likes) || 0), 0);
  const displayFollowing = Math.max(user.followingCount || 0, followingList.length);
  const displayFollowers =
    followerList.length > 0 && (!user.followersCount || user.followersCount === '0')
      ? formatNumber(followerList.length)
      : user.followersCount || '0';
  const numericLikes = Number(String(user.likesCount).replace(/[^0-9.]/g, ''));
  const hasSuffixLikes = /[KMB]/i.test(String(user.likesCount));
  const displayLikes =
    !hasSuffixLikes && !Number.isNaN(numericLikes) && myLikesReceived > numericLikes
      ? formatNumber(myLikesReceived)
      : user.likesCount || formatNumber(myLikesReceived);

  const displayLocation = (user.location || user.country || '').trim();
  const safeWebsite = toSafeHttpUrl(user.websiteUrl);
  const safeSocial = toSafeHttpUrl(user.socialLink);

  const primaryTabs: Array<{
    id: ProfileTab;
    label: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      id: 'posted',
      label: 'Posts',
      count: myPosts.length,
      icon: <Grid3X3 className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'videos',
      label: 'Videos',
      count: myVideos.length,
      icon: <Film className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'reposts',
      label: 'Reposts',
      count: repostedPosts.length,
      icon: <Repeat2 className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'liked',
      label: 'Likes',
      count: likedPosts.length,
      icon: <Heart className="w-4 h-4 shrink-0" />,
    },
  ];

  return (
    <section
      className="relative w-full h-full overflow-y-auto no-scrollbar bg-[#10101B] pb-24 lg:pb-8"
      style={{
        backgroundImage:
          'radial-gradient(65% 40% at 15% 8%, rgba(160,32,240,0.16) 0%, transparent 65%), radial-gradient(55% 38% at 88% 12%, rgba(0,240,255,0.11) 0%, transparent 65%), radial-gradient(55% 40% at 50% 95%, rgba(255,42,133,0.10) 0%, transparent 70%)',
      }}
    >
      {/* Flagship Profile Brand Header */}
      <header className="sticky top-0 z-30 bg-[#0B0B14]/95 backdrop-blur-md border-b border-white/8 px-4 lg:px-8 h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <VybeLogo size="sm" rounded="lg" className="bg-transparent" />
          <span className="font-display font-extrabold text-[17px] sm:text-lg tracking-tight text-white truncate">
            Vybe <span className="text-vybeCyan">Connect</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Open notifications${unreadNotificationsCount > 0 ? ` (${unreadNotificationsCount} unread)` : ''}`}
              title="Notifications"
              className="relative w-10 h-10 rounded-xl bg-transparent hover:bg-white/10 flex items-center justify-center text-zinc-100 hover:text-vybeCyan transition cursor-pointer shrink-0"
            >
              <Bell className="w-5 h-5" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#FF2A5F] text-[10px] font-extrabold text-white flex items-center justify-center leading-none shadow-[0_2px_8px_rgba(255,42,95,0.6)]">
                  {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenHub}
            aria-label="Open Shop and platform sections menu"
            title="Shop & All Sections"
            className="w-10 h-10 rounded-xl bg-[#191628] border border-white/10 hover:border-vybeCyan/50 flex items-center justify-center text-white hover:text-vybeCyan transition cursor-pointer shrink-0"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-4.5 h-4.5" aria-hidden="true">
              <rect x="2" y="2" width="7" height="7" rx="1.8" />
              <rect x="11" y="2" width="7" height="7" rx="1.8" />
              <rect x="2" y="11" width="7" height="7" rx="1.8" />
              <rect x="11" y="11" width="7" height="7" rx="1.8" />
            </svg>
          </button>
        </div>
      </header>

      <div className="max-w-4xl mx-auto">
        <ProfileWaveHeader
          uid={user.uid}
          handle={user.handle}
          name={user.name}
          avatarUrl={user.avatarUrl}
          coverUrl={user.coverUrl}
          isVerified={isOfficialVybeAccount({ uid: user.uid, handle: user.handle })}
          editable
          onUploadAvatar={onUploadAvatar}
          onUploadCover={onUploadCover}
          onRemoveCover={onRemoveCover}
        />

        {/* Profile Identity & Action Controls Below Wave Header */}
        <div className="px-4 lg:px-8 pt-3.5">
          {/* Primary Centered Edit Profile Pill */}
          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenEditProfile}
              className="min-h-[42px] px-7 py-2 rounded-full bg-[linear-gradient(90deg,#D916D8_0%,#8B2CF5_52%,#00E5FF_100%)] border border-white/20 hover:brightness-110 active:scale-[0.98] text-sm font-extrabold text-white inline-flex items-center gap-2 cursor-pointer transition shadow-[0_6px_26px_rgba(160,32,240,0.45),0_0_20px_rgba(0,229,255,0.22)] whitespace-nowrap"
            >
              <Pencil className="w-4 h-4" />
              <span>Edit Profile</span>
            </button>

            {/* Compact Secondary Owner Utility Controls */}
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {onOpenFriends && (
                <button
                  type="button"
                  onClick={onOpenFriends}
                  className="relative min-h-[34px] px-3 py-1 rounded-full bg-[#17132A]/90 hover:bg-vybePurple/25 border border-vybePurple/35 hover:border-vybeCyan/50 text-[11px] font-bold text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5 text-vybeCyan" />
                  <span>Add Friends</span>
                  {pendingFriendRequestsCount > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-vybePink text-[9px] font-mono font-bold text-white tabular-nums">
                      {pendingFriendRequestsCount}
                    </span>
                  )}
                </button>
              )}

              {onShareProfile && (
                <button
                  type="button"
                  onClick={onShareProfile}
                  aria-label="Share profile"
                  title="Share profile"
                  className="min-h-[34px] px-3 py-1 rounded-full bg-[#17132A]/90 hover:bg-vybePurple/25 border border-vybePurple/35 hover:border-vybeCyan/50 text-[11px] font-bold text-zinc-200 hover:text-vybeCyan inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setProfileViewsOpen(true);
                  if (getAuthToken) {
                    void getAuthToken().then(async (token) => {
                      if (!token) return;
                      try {
                        const res = await fetch('/api/profile/views?limit=50', {
                          headers: { Authorization: `Bearer ${token}` },
                        });
                        if (!res.ok) return;
                        const data = (await res.json()) as {
                          enabled?: boolean;
                          visitors?: Array<{
                            id: string;
                            viewerUid?: string;
                            viewerName?: string;
                            viewerHandle: string;
                            viewerAvatarUrl?: string;
                            viewedAt: string;
                          }>;
                        };
                        const rows = data.visitors ?? [];
                        setServerProfileVisitors(
                          rows.map((r) => ({
                            id: r.id,
                            uid: r.viewerUid,
                            name: r.viewerName || r.viewerHandle,
                            handle: r.viewerHandle,
                            avatarUrl: r.viewerAvatarUrl,
                            viewedAt: new Date(r.viewedAt).toLocaleString(),
                          }))
                        );
                      } catch {
                        // Non-blocking fallback to current list
                      }
                    });
                  }
                }}
                aria-label="Profile views"
                title="Profile views (Footsteps)"
                className="min-h-[34px] px-3 py-1 rounded-full bg-[#17132A]/90 hover:bg-vybePurple/25 border border-vybePurple/35 hover:border-vybeCyan/50 text-[11px] font-bold text-zinc-200 hover:text-vybeCyan inline-flex items-center gap-1.5 transition cursor-pointer shrink-0"
              >
                <Footprints className="w-3.5 h-3.5 text-vybeCyan" />
                <span>Views</span>
                {(serverProfileVisitors.length > 0 ? serverProfileVisitors.length : profileViewers.length) > 0 && (
                  <span className="text-[10px] font-mono font-bold tabular-nums text-vybeCyan">
                    {serverProfileVisitors.length > 0 ? serverProfileVisitors.length : profileViewers.length}
                  </span>
                )}
              </button>

              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  aria-label="Open settings"
                  title="Settings & Privacy"
                  className="min-h-[34px] w-9 rounded-full bg-[#17132A]/90 hover:bg-vybePurple/25 border border-vybePurple/35 hover:border-vybeCyan/50 flex items-center justify-center text-zinc-200 hover:text-vybeCyan transition cursor-pointer shrink-0"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Display Name, Username, Badge, Bio, Location & Links */}
          <div className="mt-4 space-y-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display font-extrabold text-[24px] sm:text-[26px] leading-tight tracking-tight text-white">
                  {user.name}
                </h1>
                {isOfficialVybeAccount({ uid: user.uid, handle: user.handle }) && (
                  <VerifiedBadge size="lg" isOfficial />
                )}
                {showPremiumBadge && (
                  <VybePremiumBadge active={isPremiumActive} showBadge size="xs" />
                )}
              </div>
              <div className="inline-flex items-center gap-1.5 text-sm font-bold text-vybeCyan mt-0.5">
                <span>{user.handle}</span>
                {isOfficialVybeAccount({ uid: user.uid, handle: user.handle }) && (
                  <VerifiedBadge size="xs" isOfficial />
                )}
              </div>
            </div>

            {customTagline && (
              <div className="text-xs font-semibold text-[#D8B4FE]">
                {customTagline}
              </div>
            )}

            {user.bio && (
              <p className="text-[13px] sm:text-sm text-zinc-100/90 max-w-xl leading-relaxed">
                {user.bio}
              </p>
            )}

            {(displayLocation || safeWebsite || safeSocial) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-300 pt-0.5">
                {displayLocation && (
                  <span className="inline-flex items-center gap-1.5 text-zinc-300">
                    <MapPin className="w-4 h-4 text-vybePink shrink-0" />
                    <span>{displayLocation}</span>
                  </span>
                )}
                {safeWebsite && (
                  <a
                    href={safeWebsite.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-vybeCyan hover:text-white underline-offset-2 hover:underline transition"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span>{safeWebsite.label}</span>
                    <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                  </a>
                )}
                {safeSocial && (
                  <a
                    href={safeSocial.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-purple-300 hover:text-white underline-offset-2 hover:underline transition"
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{safeSocial.label}</span>
                    <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                  </a>
                )}
              </div>
            )}

            {user.interests.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {user.interests.map((interest) => (
                  <span
                    key={interest}
                    className="text-[11px] font-medium text-purple-200 bg-vybePurple/15 border border-vybePurple/35 rounded-lg px-2.5 py-0.5"
                  >
                    {interest}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Stats Card (Followers / Following / Likes) */}
          <div className="grid grid-cols-3 divide-x divide-vybePurple/35 mt-5 py-3 px-1 rounded-2xl bg-[#131026]/95 border border-vybePurple/40 shadow-[0_8px_28px_rgba(160,32,240,0.18)]">
            <button
              type="button"
              onClick={() => setStatsModal('followers')}
              aria-label={`View Followers (${displayFollowers})`}
              className="flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl hover:bg-vybePurple/15 active:scale-95 transition cursor-pointer"
            >
              <div className="inline-flex items-center gap-1.5 font-display font-extrabold text-base sm:text-lg text-white font-mono tabular-nums">
                <Users className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                <span>{displayFollowers}</span>
              </div>
              <div className="text-xs font-medium text-zinc-200/90">Followers</div>
            </button>

            <button
              type="button"
              onClick={() => setStatsModal('following')}
              aria-label={`View Following (${displayFollowing})`}
              className="flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl hover:bg-vybeCyan/10 active:scale-95 transition cursor-pointer"
            >
              <div className="inline-flex items-center gap-1.5 font-display font-extrabold text-base sm:text-lg text-white font-mono tabular-nums">
                <UserCheck className="w-4 h-4 text-vybeCyan shrink-0" />
                <span>{formatNumber(displayFollowing)}</span>
              </div>
              <div className="text-xs font-medium text-zinc-200/90">Following</div>
            </button>

            <button
              type="button"
              onClick={() => setStatsModal('likes')}
              aria-label={`View Likes (${displayLikes})`}
              className="flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl hover:bg-vybePink/10 active:scale-95 transition cursor-pointer"
            >
              <div className="inline-flex items-center gap-1.5 font-display font-extrabold text-base sm:text-lg text-white font-mono tabular-nums">
                <Heart className="w-4 h-4 text-vybePink shrink-0" />
                <span>{displayLikes}</span>
              </div>
              <div className="text-xs font-medium text-zinc-200/90">Likes</div>
            </button>
          </div>

          {/* Profile Content Tabs: Posts, Videos, Reposts, Likes, Private, Saved */}
          <div className="border-b border-white/10 mt-2">
            <div
              role="tablist"
              aria-label="Profile content sections"
              className="grid grid-cols-6 w-full items-stretch"
            >
              {[
                ...primaryTabs,
                {
                  id: 'private' as ProfileTab,
                  label: 'Private',
                  count: privatePosts.length,
                  icon: <Lock className="w-4 h-4 shrink-0" />,
                },
                {
                  id: 'saved' as ProfileTab,
                  label: 'Saved',
                  count: savedPosts.length,
                  icon: <Bookmark className="w-4 h-4 shrink-0" />,
                },
              ].map((t) => {
                const active = profileTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    data-testid={`profile-tab-${t.id}`}
                    aria-selected={active}
                    aria-label={`${t.label} (${t.count})`}
                    title={`${t.label} (${t.count})`}
                    onClick={() => {
                      if ((t.id === 'posted' || t.id === 'videos') && active) {
                        setPostSort((s) => (s === 'latest' ? 'popular' : 'latest'));
                      } else {
                        onSwitchProfileTab(t.id);
                      }
                    }}
                    className={`relative min-w-0 w-full min-h-[64px] py-2.5 px-1 flex flex-col items-center justify-center gap-0.5 text-center transition cursor-pointer ${
                      active ? 'text-vybeCyan' : 'text-zinc-300/85 hover:text-white'
                    }`}
                  >
                    <span className={`flex items-center justify-center ${active ? 'text-vybeCyan' : 'text-zinc-200'}`}>{t.icon}</span>
                    <span className="text-[10px] sm:text-[11px] font-bold leading-tight whitespace-nowrap">
                      {t.label}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-bold tabular-nums leading-none ${
                        active ? 'text-vybeCyan' : 'text-zinc-300'
                      }`}
                    >
                      {t.count}
                    </span>
                    {active && (
                      <span className="absolute bottom-0 left-1 right-1 h-[3px] rounded-full bg-vybeCyan shadow-[0_0_12px_rgba(0,240,255,0.75)]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Watch History access cleanly located inside Videos tab */}
          {profileTab === 'videos' && onOpenWatchHistory && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-[#17132A]/90 border border-vybePurple/30 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-vybeCyan/10 border border-vybeCyan/25 flex items-center justify-center text-vybeCyan shrink-0">
                  <History className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">Watch History</div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {watchHistoryCount > 0
                      ? `${watchHistoryCount} recently watched video${watchHistoryCount === 1 ? '' : 's'}`
                      : 'View videos you recently watched'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenWatchHistory}
                aria-label="Open watch history"
                className="px-3 py-1.5 min-h-[34px] rounded-xl bg-white/8 hover:bg-white/15 border border-white/10 hover:border-vybeCyan/40 text-xs font-bold text-vybeCyan shrink-0 cursor-pointer transition"
              >
                Open{watchHistoryCount > 0 ? ` (${watchHistoryCount})` : ''}
              </button>
            </div>
          )}

          {/* Media Grid */}
          {visibleItems.length === 0 ? (
            <div className="py-14 text-center space-y-1.5">
              <div className="text-xs font-semibold text-zinc-300">
                {profileTab === 'videos'
                  ? 'No videos posted yet'
                  : profileTab === 'private'
                  ? 'Your private Vybes are visible only to you'
                  : profileTab === 'reposts'
                  ? 'No reposted posts yet'
                  : profileTab === 'saved'
                  ? 'No saved posts yet'
                  : profileTab === 'liked'
                  ? 'No liked posts yet'
                  : 'No posts published yet'}
              </div>
              <div className="text-[11px] text-zinc-500">
                {profileTab === 'videos'
                  ? 'Record or upload a video using Create to showcase it here.'
                  : profileTab === 'private'
                  ? 'Drafts or private videos saved only for you appear here.'
                  : profileTab === 'reposts'
                  ? 'Posts you repost from the feed appear here.'
                  : profileTab === 'saved'
                  ? 'Bookmark posts on the feed to keep them here.'
                  : profileTab === 'liked'
                  ? 'Tap the heart or double-tap any post on the feed to like it.'
                  : 'Create your first post to showcase it on your profile.'}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 md:grid-cols-4 gap-2 mt-3">
              {visibleItems.map((post) => {
                const theme = VIBE_THEMES[post.themeIndex % VIBE_THEMES.length];
                const canDelete =
                  isOwnedPost(post) &&
                  (profileTab === 'posted' ||
                    profileTab === 'videos' ||
                    profileTab === 'private');
                return (
                  <div
                    key={post.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        return;
                      }
                      onJumpToPost(post.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onJumpToPost(post.id);
                      }
                    }}
                    onTouchStart={() => startPostLongPress(post)}
                    onTouchEnd={cancelPostLongPress}
                    onTouchMove={cancelPostLongPress}
                    onTouchCancel={cancelPostLongPress}
                    onMouseDown={() => startPostLongPress(post)}
                    onMouseUp={cancelPostLongPress}
                    onMouseLeave={cancelPostLongPress}
                    onContextMenu={(e) => {
                      if (canDelete) {
                        e.preventDefault();
                        cancelPostLongPress();
                        setDeleteTargetPost(post);
                      }
                    }}
                    className="relative aspect-[3/4] rounded-xl overflow-hidden border border-white/10 hover:border-vybeCyan/60 p-2.5 flex flex-col justify-between text-left cursor-pointer group transition select-none"
                    style={{ background: theme.gradient }}
                  >
                    <ResilientPostMedia
                      mediaUrl={post.mediaUrl}
                      posterUrl={post.posterUrl}
                      mediaType={post.mediaType}
                      storagePath={post.storagePath}
                      videoStatus={post.videoStatus}
                      alt={post.visualTag}
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none group-hover:scale-105 transition duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/25" />

                    <div className="relative z-10 flex items-start justify-between gap-1 w-full">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-white/90 truncate">
                        {post.mediaType === 'image' ? (
                          <ImageIcon className="w-3 h-3 text-vybeCyan shrink-0" />
                        ) : (
                          <Film className="w-3 h-3 text-vybePink shrink-0" />
                        )}
                        <span className="truncate">
                          {post.visualTag.split('·')[0].trim()}
                        </span>
                      </span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTargetPost(post);
                          }}
                          aria-label={`Delete ${post.caption}`}
                          title="Delete uploaded content"
                          className="w-7 h-7 rounded-full bg-black/60 hover:bg-rose-500 border border-white/15 flex items-center justify-center text-white transition cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="relative z-10 w-full">
                      <p className="text-[11px] text-white font-medium line-clamp-2 leading-snug mb-1.5">
                        {post.caption}
                      </p>
                      <div className="flex items-center justify-between text-[11px] font-bold font-mono tabular-nums">
                        <span className="text-vybeCyan flex items-center gap-1">
                          <Play className="w-3 h-3 fill-vybeCyan" />
                          <span>{formatNumber(post.views || post.likes)}</span>
                        </span>
                        <span className="text-zinc-300 flex items-center gap-1">
                          <Heart className="w-3 h-3 text-vybePink fill-vybePink" />
                          <span>{formatNumber(post.likes)}</span>
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Delete Uploaded Content Confirmation Modal */}
      {deleteTargetPost && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Delete uploaded content confirmation"
          onClick={() => setDeleteTargetPost(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#121218] border border-white/15 p-5 shadow-2xl animate-slide-up space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display font-extrabold text-sm text-white">
                  Delete uploaded{' '}
                  {deleteTargetPost.mediaType === 'video'
                    ? 'video'
                    : deleteTargetPost.mediaUrl
                    ? 'image'
                    : 'Vybe'}
                  ?
                </h3>
                <p className="text-xs text-zinc-400 mt-1 line-clamp-2">
                  {deleteTargetPost.caption}
                </p>
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTargetPost(null)}
                className="flex-1 py-2.5 min-h-[42px] rounded-xl bg-white/8 hover:bg-white/15 text-xs font-bold text-zinc-200 cursor-pointer transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deleteTargetPost.id;
                  setDeleteTargetPost(null);
                  onDeletePost(id);
                }}
                className="flex-1 py-2.5 min-h-[42px] rounded-xl bg-rose-500 hover:brightness-110 text-xs font-extrabold text-white cursor-pointer transition"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Profile Views (Two Footsteps) Modal */}
      {profileViewsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Profile views"
          onClick={() => setProfileViewsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#121218] border border-white/15 p-5 shadow-2xl animate-slide-up space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-vybeCyan/15 border border-vybeCyan/30 flex items-center justify-center text-vybeCyan">
                  <Footprints className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="font-display font-extrabold text-sm text-white">
                    Profile Views
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Creators who viewed your profile in the last 30 days
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileViewsOpen(false)}
                aria-label="Close profile views"
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {onToggleProfileViewHistory && (
              <div className="flex items-center justify-between p-3 rounded-2xl bg-card border border-white/10">
                <div className="text-xs text-zinc-200 font-semibold">
                  Profile view history
                </div>
                <button
                  type="button"
                  onClick={() => onToggleProfileViewHistory(!profileViewHistoryEnabled)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                    profileViewHistoryEnabled
                      ? 'bg-vybePurple text-white'
                      : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {profileViewHistoryEnabled ? 'On' : 'Off'}
                </button>
              </div>
            )}

            {!profileViewHistoryEnabled ? (
              <div className="py-6 text-center space-y-1.5">
                <EyeOff className="w-6 h-6 text-zinc-500 mx-auto" />
                <div className="text-xs font-bold text-zinc-300">
                  Profile view history is turned off
                </div>
                <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
                  Turn on Profile view history above to see who viewed your profile when mutual visitors have it enabled too.
                </p>
              </div>
            ) : (serverProfileVisitors.length > 0 ? serverProfileVisitors : profileViewers).length === 0 ? (
              <div className="py-6 text-center space-y-1.5">
                <Footprints className="w-6 h-6 text-zinc-500 mx-auto" />
                <div className="text-xs font-bold text-zinc-300">
                  No recent profile views yet
                </div>
                <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
                  {isPremiumActive
                    ? 'Real profile visits from verified VYBE CONNECT members will appear here.'
                    : 'Upgrade to VYBE+ for detailed profile visitor analytics and 30-day history.'}
                </p>
                {!isPremiumActive && onOpenPremium && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileViewsOpen(false);
                      onOpenPremium();
                    }}
                    className="mt-2 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#A020F0] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>Unlock VYBE+</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto no-scrollbar">
                {(serverProfileVisitors.length > 0 ? serverProfileVisitors : profileViewers).map((viewer) => (
                  <button
                    key={viewer.id}
                    type="button"
                    onClick={() => {
                      if (onOpenCreatorProfileByHandle && viewer.handle) {
                        setProfileViewsOpen(false);
                        onOpenCreatorProfileByHandle(viewer.handle, {
                          uid: viewer.uid,
                          name: viewer.name,
                          avatarUrl: viewer.avatarUrl,
                        });
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-card border border-white/10 hover:border-vybeCyan/40 transition cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full vybe-gradient-bg p-0.5 shrink-0 overflow-hidden">
                        {viewer.avatarUrl ? (
                          <img
                            src={viewer.avatarUrl}
                            alt={viewer.name}
                            className="w-full h-full rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full rounded-full bg-zinc-900 flex items-center justify-center text-[11px] font-bold text-white">
                            {getInitials(viewer.name)}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {viewer.name}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate">
                          {viewer.handle}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-zinc-400 tabular-nums shrink-0">
                      {viewer.viewedAt}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Following / Followers / Likes Interactive Modal */}
      {statsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            statsModal === 'following'
              ? 'Following list'
              : statsModal === 'followers'
              ? 'Followers list'
              : 'Likes summary'
          }
          onClick={() => setStatsModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#121218] border border-white/15 p-5 shadow-2xl animate-slide-up space-y-4 max-h-[82vh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-vybePurple/20 border border-vybePurple/40 flex items-center justify-center text-vybeCyan">
                  {statsModal === 'likes' ? (
                    <Heart className="w-4 h-4 text-rose-400 fill-rose-400" />
                  ) : (
                    <Users className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3 className="font-display font-extrabold text-sm text-white">
                    {statsModal === 'following'
                      ? `Following (${formatNumber(displayFollowing)})`
                      : statsModal === 'followers'
                      ? `Followers (${displayFollowers})`
                      : `Likes (${displayLikes})`}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    {statsModal === 'following'
                      ? 'Creators you follow across Vybe Connect'
                      : statsModal === 'followers'
                      ? 'Creators & members following your profile'
                      : 'Likes received on your Vybes & videos you liked'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStatsModal(null)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto no-scrollbar space-y-3 pr-0.5">
              {statsModal === 'following' && (
                <>
                  {followingList.length === 0 ? (
                    <div className="py-5 text-center rounded-2xl bg-card border border-white/10 px-4">
                      <div className="text-xs font-bold text-zinc-200">
                        Not following anyone yet
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1">
                        Follow creators below or tap Follow on any video in the Feed.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {followingList.map((handle) => {
                        const matchPost = posts.find(
                          (p) => p.handle.toLowerCase() === handle.toLowerCase()
                        );
                        const label =
                          matchPost?.authorName || handle.replace(/^@/, '');
                        return (
                          <div
                            key={handle}
                            className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-card border border-white/10"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-9 h-9 rounded-full vybe-gradient-bg p-0.5 shrink-0">
                                <div className="w-full h-full rounded-full bg-zinc-900 flex items-center justify-center text-[11px] font-bold text-white">
                                  {getInitials(label)}
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {label}
                                </div>
                                <div className="text-[11px] text-zinc-400 truncate">
                                  {handle}
                                </div>
                              </div>
                            </div>
                            {onToggleFollowHandle && (
                              <button
                                type="button"
                                onClick={() => onToggleFollowHandle(handle)}
                                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-rose-500/20 border border-white/15 hover:border-rose-400/40 text-[11px] font-bold text-zinc-200 hover:text-rose-200 inline-flex items-center gap-1 cursor-pointer transition shrink-0"
                              >
                                <UserCheck className="w-3.5 h-3.5 text-vybeCyan" />
                                <span>Following</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {suggestedCreators.length > 0 && onToggleFollowHandle && (
                    <div className="pt-2 border-t border-white/10 space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                        Suggested Creators
                      </div>
                      {suggestedCreators.map((creator) => (
                        <div
                          key={creator.handle}
                          className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-card/70 border border-white/10"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-zinc-800 border border-white/10 flex items-center justify-center text-[11px] font-bold text-white shrink-0">
                              {getInitials(creator.creatorName)}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {creator.creatorName}
                              </div>
                              <div className="text-[11px] text-zinc-400 truncate">
                                {creator.handle} · {creator.tag}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onToggleFollowHandle(creator.handle)}
                            className="px-3 py-1.5 rounded-xl vybe-gradient-bg text-[11px] font-extrabold text-white inline-flex items-center gap-1 cursor-pointer hover:brightness-110 transition shrink-0"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Follow</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {statsModal === 'followers' && (
                <>
                  {followerList.length === 0 ? (
                    <div className="py-7 text-center space-y-2 rounded-2xl bg-card border border-white/10 px-4">
                      <Users className="w-6 h-6 text-vybeCyan mx-auto" />
                      <div className="text-xs font-bold text-white">
                        {displayFollowers === '0'
                          ? 'No followers yet'
                          : `${displayFollowers} Followers`}
                      </div>
                      <p className="text-[11px] text-zinc-400 max-w-xs mx-auto">
                        {displayFollowers === '0'
                          ? 'Post Vybes and connect in Discover to grow your followers.'
                          : 'Verified members following your profile will appear here as they connect.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {followerList.map((handle) => {
                        const isFollowingBack = followingSet.has(handle.toLowerCase());
                        const label = handle.replace(/^@/, '');
                        return (
                          <div
                            key={handle}
                            className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-card border border-white/10"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-9 h-9 rounded-full vybe-gradient-bg p-0.5 shrink-0">
                                <div className="w-full h-full rounded-full bg-zinc-900 flex items-center justify-center text-[11px] font-bold text-white">
                                  {getInitials(label)}
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {label}
                                </div>
                                <div className="text-[11px] text-zinc-400 truncate">
                                  {handle}
                                </div>
                              </div>
                            </div>
                            {onToggleFollowHandle && (
                              <button
                                type="button"
                                onClick={() => onToggleFollowHandle(handle)}
                                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition shrink-0 ${
                                  isFollowingBack
                                    ? 'bg-white/10 border border-white/15 text-zinc-200'
                                    : 'vybe-gradient-bg text-white'
                                }`}
                              >
                                {isFollowingBack ? (
                                  <>
                                    <UserCheck className="w-3.5 h-3.5 text-vybeCyan" />
                                    <span>Following</span>
                                  </>
                                ) : (
                                  <>
                                    <UserPlus className="w-3.5 h-3.5" />
                                    <span>Follow back</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {statsModal === 'likes' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-2xl bg-card border border-white/10">
                      <div className="text-[11px] text-zinc-400">Likes on your Vybes</div>
                      <div className="font-display font-extrabold text-lg text-white font-mono tabular-nums mt-0.5">
                        {displayLikes}
                      </div>
                    </div>
                    <div className="p-3 rounded-2xl bg-card border border-white/10">
                      <div className="text-[11px] text-zinc-400">Vybes you liked</div>
                      <div className="font-display font-extrabold text-lg text-vybeCyan font-mono tabular-nums mt-0.5">
                        {formatNumber(likedPosts.length)}
                      </div>
                    </div>
                  </div>

                  {likedPosts.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                          Videos you liked
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onSwitchProfileTab('liked');
                            setStatsModal(null);
                          }}
                          className="text-[11px] font-bold text-vybeCyan hover:underline cursor-pointer"
                        >
                          Open Liked tab
                        </button>
                      </div>
                      {likedPosts.slice(0, 8).map((post) => (
                        <div
                          key={post.id}
                          className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-card border border-white/10"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setStatsModal(null);
                              onJumpToPost(post.id);
                            }}
                            className="min-w-0 text-left flex-1 cursor-pointer"
                          >
                            <div className="text-xs font-bold text-white truncate">
                              {post.caption}
                            </div>
                            <div className="text-[11px] text-zinc-400 truncate">
                              {post.handle} · {formatNumber(post.likes)} likes
                            </div>
                          </button>
                          {onToggleLikePost && (
                            <button
                              type="button"
                              onClick={() => onToggleLikePost(post.id)}
                              aria-label={`Unlike ${post.caption}`}
                              className="w-8 h-8 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 hover:bg-rose-500/25 cursor-pointer shrink-0"
                            >
                              <Heart className="w-4 h-4 fill-rose-400" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-5 text-center rounded-2xl bg-card border border-white/10 px-4">
                      <Heart className="w-5 h-5 text-rose-400 mx-auto mb-1" />
                      <div className="text-xs font-bold text-zinc-200">
                        No liked videos yet
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1">
                        Tap the heart or double-tap any video on the Feed to like it.
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
