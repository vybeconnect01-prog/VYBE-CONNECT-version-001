export interface BaselineCreatorRecord {
  uid: string;
  handle: string;
  name: string;
  initials: string;
  bio: string;
  city: string;
  country: string;
  language: string;
  specialty: string;
  interests: string[];
  followersCountNum: number;
  followersDisplay: string;
  viewsCountNum: number;
  verified: boolean;
  isMusicCreator: boolean;
  isNewCreator?: boolean;
}

/**
 * ZERO BOTS / ZERO FAKE ENGAGEMENT POLICY:
 * Baseline dummy creators, sounds, and videos have been removed from production.
 * All recommendations, search results, and feeds come exclusively from real database records.
 */
export const BASELINE_CREATORS: BaselineCreatorRecord[] = [];

export interface BaselineSoundMetadata {
  id: string;
  title: string;
  artist: string;
  genre: string;
  durationSec: number;
  usesCount: number;
  playsCount: number;
  savesCount: number;
  uploaderHandle: string;
}

export const BASELINE_SOUNDS: BaselineSoundMetadata[] = [];

export interface BaselineVideoMetadata {
  id: string;
  authorUid: string;
  authorName: string;
  handle: string;
  category: string;
  hashtags: string[];
  sound: string;
  soundId?: string;
  caption: string;
  likes: number;
  shares: number;
  commentsCount: number;
  saves: number;
  reposts: number;
  views: number;
  watchTimeScore: number;
}

export const BASELINE_VIDEOS: BaselineVideoMetadata[] = [];
