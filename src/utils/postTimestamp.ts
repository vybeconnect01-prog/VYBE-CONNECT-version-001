import type { VybePost } from '../types/vybe';

/**
 * Safely parses a server-generated publication timestamp to numeric UTC milliseconds.
 * Handles ISO-8601 strings with differing timezone offsets or fractional seconds.
 * Returns 0 when missing or invalid so undated records sink below dated publications.
 */
export function getPostPublishedMs(post: Pick<VybePost, 'publishedAt'>): number {
  const raw = post.publishedAt;
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Deterministic descending publication-time comparator (`publishedAt DESC`, tie-break `id DESC`).
 * Ensures the newest publicly published video always appears at index 0 and older videos
 * progress monotonically downward without reversing on merge or pagination.
 */
export function comparePostsNewestFirst(
  a: Pick<VybePost, 'id' | 'publishedAt'>,
  b: Pick<VybePost, 'id' | 'publishedAt'>
): number {
  const timeDiff = getPostPublishedMs(b) - getPostPublishedMs(a);
  if (timeDiff !== 0) return timeDiff;
  return String(b.id || '').localeCompare(String(a.id || ''));
}

/**
 * Preserved Trending engagement score formula with gentle recency multiplier.
 */
export function scoreTrendingPost(post: VybePost, nowMs: number = Date.now()): number {
  const baseEngagement =
    (post.views ?? 0) * 0.15 +
    post.likes * 3 +
    post.shares * 5 +
    post.comments.length * 4 +
    (post.reposts ?? 0) * 4 +
    post.saves * 2;
  let recencyMultiplier = 1;
  const publishedMs = getPostPublishedMs(post);
  if (publishedMs > 0) {
    const ageHours = Math.max(0, (nowMs - publishedMs) / 3_600_000);
    if (Number.isFinite(ageHours)) {
      recencyMultiplier = 1 + 0.5 / (1 + ageHours / 48);
    }
  }
  return baseEngagement * recencyMultiplier;
}

/**
 * Trending "Top" comparator: preserves existing engagement score ranking while
 * falling back to newest-first publication order on ties (including 0-engagement uploads).
 */
export function comparePostsTrendingTop(
  a: VybePost,
  b: VybePost,
  nowMs: number = Date.now()
): number {
  const scoreDiff = scoreTrendingPost(b, nowMs) - scoreTrendingPost(a, nowMs);
  if (scoreDiff !== 0) return scoreDiff;
  return comparePostsNewestFirst(a, b);
}
