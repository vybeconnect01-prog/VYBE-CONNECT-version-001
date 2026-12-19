# Vybe Connect — Zero-Bots & Authentic Engagement Security Spec

## Core Invariants
1. **Authentic User Accounts**: Only real authenticated Firebase Auth users can write data. Known seeded/dummy accounts are purged non-destructively while preserving legitimate users, posts, messages, and financial records.
2. **Exclusive Official Verification**: Only the permanent official `@vybeconnect01` account holds `verified = true` / `isOfficialAccount = true`.
3. **Deduplicated Engagement**:
   - Likes: unique per `(post_id, uid)` in SQLite `post_likes` and `/videos/{videoId}/likes/{uid}` in Firestore.
   - Reposts: unique per `(post_id, uid)` in SQLite `post_reposts`.
   - Views: unique per `(post_id, viewer_key)` in SQLite `post_views` and `/videos/{videoId}/views/{uid}` in Firestore; qualified views require `watchMs >= 2000` and non-self viewing.
   - Follows: directed unique pair, self-follow forbidden, target account must exist.
   - Comments: authenticated only, `author_uid` bound server-side, authoritative handle pulled from account record.
4. **No Arbitrary Counter Overwrites**: Clients cannot directly mutate `likesCount`, `viewsCount`, `sharesCount`, `savesCount`, `commentsCount`, `membersCount`, `viewerCount`, `diamondsTotal`, or `followingCount` in Firestore.
5. **Anti-Bot Risk Scoring & Human Verification**:
   - Device ID + hashed IP + UID velocity tracking detects registration abuse, rapid logins, and automated interaction bursts/comment spam.
   - A single suspicious signal **never** auto-bans an account; it triggers a server-verified challenge (`HUMAN_CHALLENGE_REQUIRED`) and flags accounts for admin review.
   - Suspended accounts are blocked across write endpoints (while allowed to view status, solve challenges, and export privacy data).
6. **Authentic Creator Earnings**:
   - `claimCreatorRewardsFromViews` strictly ignores client-supplied view counts and pays out exclusively from server-verified qualified non-self views owned by the caller.
   - `promoteVideoPost` adds zero synthetic views.
   - Brand campaign submissions verify post ownership and server-verified minimum qualified views.
   - Self-purchases in Creator Shop are blocked.
