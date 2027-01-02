export type NotificationCategoryId =
  | 'direct_message'
  | 'new_follower'
  | 'new_comment'
  | 'like'
  | 'virtual_gift'
  | 'live_invite'
  | 'incoming_video_call'
  | 'incoming_voice_call'
  | 'mention_reply'
  | 'status_reaction'
  | 'wallet_transaction'
  | 'system_announcement';

export type NotificationToneId =
  | 'vybe_signature'
  | 'soft_chat'
  | 'welcome_chime'
  | 'subtle_pop'
  | 'soft_tap'
  | 'sparkle_chime'
  | 'live_alert'
  | 'ringtone_video'
  | 'ringtone_voice'
  | 'short_ping'
  | 'gentle_pop'
  | 'confirm_tone'
  | 'system_alert'
  | 'silent';

export type VibrationPatternId =
  | 'none'
  | 'subtle'
  | 'single_short'
  | 'double_short'
  | 'double_gentle'
  | 'triple_short'
  | 'distinct'
  | 'ringtone_repeat';

export type VibrationIntensity = 'low' | 'medium' | 'high';

export interface NotificationCategorySpec {
  id: NotificationCategoryId;
  label: string;
  description: string;
  group: 'messages' | 'social' | 'calls' | 'gifts' | 'system';
  defaultTone: NotificationToneId;
  defaultVibration: VibrationPatternId;
  isCall?: boolean;
}

export const NOTIFICATION_TONE_OPTIONS: readonly {
  id: NotificationToneId;
  label: string;
  description: string;
}[] = [
  { id: 'vybe_signature', label: 'VYBE Signature', description: 'Original Vybe Connect chime' },
  { id: 'soft_chat', label: 'Soft Chat', description: 'Warm message tone' },
  { id: 'welcome_chime', label: 'Welcome Chime', description: 'Rising two-note welcome' },
  { id: 'subtle_pop', label: 'Subtle Pop', description: 'Light bubble pop' },
  { id: 'soft_tap', label: 'Soft Tap', description: 'Minimal quiet tap' },
  { id: 'sparkle_chime', label: 'Sparkle Chime', description: 'Bright gift celebration tone' },
  { id: 'live_alert', label: 'Live Alert', description: 'Distinctive broadcast cue' },
  { id: 'ringtone_video', label: 'Video Call Ring', description: 'Modern looping video ringtone' },
  { id: 'ringtone_voice', label: 'Voice Call Ring', description: 'Classic melodic voice ringtone' },
  { id: 'short_ping', label: 'Short Ping', description: 'Crisp single notification ping' },
  { id: 'gentle_pop', label: 'Gentle Pop', description: 'Soft airy confirmation pop' },
  { id: 'confirm_tone', label: 'Confirm Tone', description: 'Professional ledger confirmation' },
  { id: 'system_alert', label: 'System Alert', description: 'Clear important announcement tone' },
  { id: 'silent', label: 'Silent (No Sound)', description: 'Mute this category tone' },
];

export const VIBRATION_PATTERN_OPTIONS: readonly {
  id: VibrationPatternId;
  label: string;
  pattern: number[];
}[] = [
  { id: 'none', label: 'Off', pattern: [] },
  { id: 'subtle', label: 'Subtle pulse', pattern: [40] },
  { id: 'single_short', label: 'One short pulse', pattern: [90] },
  { id: 'double_gentle', label: 'Two gentle pulses', pattern: [60, 70, 60] },
  { id: 'double_short', label: 'Two short pulses', pattern: [100, 80, 100] },
  { id: 'triple_short', label: 'Three short pulses', pattern: [90, 70, 90, 70, 110] },
  { id: 'distinct', label: 'Distinct alert', pattern: [160, 80, 90, 80, 160] },
  { id: 'ringtone_repeat', label: 'Repeating call pulse', pattern: [420, 260, 420, 700] },
];

export const NOTIFICATION_CATEGORIES: readonly NotificationCategorySpec[] = [
  {
    id: 'direct_message',
    label: 'New direct messages',
    description: 'Soft chat tone, one short vibration',
    group: 'messages',
    defaultTone: 'soft_chat',
    defaultVibration: 'single_short',
  },
  {
    id: 'new_follower',
    label: 'New followers',
    description: 'Welcome chime, two short vibrations',
    group: 'social',
    defaultTone: 'welcome_chime',
    defaultVibration: 'double_short',
  },
  {
    id: 'new_comment',
    label: 'New comments',
    description: 'Subtle pop, one gentle vibration',
    group: 'social',
    defaultTone: 'subtle_pop',
    defaultVibration: 'subtle',
  },
  {
    id: 'like',
    label: 'Likes',
    description: 'Soft tap, subtle vibration',
    group: 'social',
    defaultTone: 'soft_tap',
    defaultVibration: 'subtle',
  },
  {
    id: 'virtual_gift',
    label: 'Virtual gifts received',
    description: 'Premium sparkle chime, distinct double vibration',
    group: 'gifts',
    defaultTone: 'sparkle_chime',
    defaultVibration: 'double_short',
  },
  {
    id: 'live_invite',
    label: 'Live invitations',
    description: 'Distinctive live alert, three short vibrations',
    group: 'social',
    defaultTone: 'live_alert',
    defaultVibration: 'triple_short',
  },
  {
    id: 'incoming_video_call',
    label: 'Incoming video calls',
    description: 'Dedicated ringtone, repeating vibration',
    group: 'calls',
    defaultTone: 'ringtone_video',
    defaultVibration: 'ringtone_repeat',
    isCall: true,
  },
  {
    id: 'incoming_voice_call',
    label: 'Incoming voice calls',
    description: 'Separate ringtone, repeating vibration',
    group: 'calls',
    defaultTone: 'ringtone_voice',
    defaultVibration: 'ringtone_repeat',
    isCall: true,
  },
  {
    id: 'mention_reply',
    label: 'Mentions and replies',
    description: 'Short notification tone, one short vibration',
    group: 'social',
    defaultTone: 'short_ping',
    defaultVibration: 'single_short',
  },
  {
    id: 'status_reaction',
    label: 'Status reactions',
    description: 'Gentle pop, subtle vibration',
    group: 'social',
    defaultTone: 'gentle_pop',
    defaultVibration: 'subtle',
  },
  {
    id: 'wallet_transaction',
    label: 'Wallet transactions',
    description: 'Professional confirmation tone, two gentle vibrations',
    group: 'system',
    defaultTone: 'confirm_tone',
    defaultVibration: 'double_gentle',
  },
  {
    id: 'system_announcement',
    label: 'Important system announcements',
    description: 'Professional alert tone, distinct vibration',
    group: 'system',
    defaultTone: 'system_alert',
    defaultVibration: 'distinct',
  },
] as const;

export interface NotificationCategoryPreference {
  soundEnabled: boolean;
  tone: NotificationToneId;
  vibrationEnabled: boolean;
  vibrationPattern: VibrationPatternId;
}

export interface UserNotificationPreferences {
  masterSoundEnabled: boolean;
  masterVibrationEnabled: boolean;
  doNotDisturb: boolean;
  callVibrationEnabled: boolean;
  vibrationIntensity: VibrationIntensity;
  defaultSignatureTone: NotificationToneId;
  categories: Record<NotificationCategoryId, NotificationCategoryPreference>;
  mutedConversations: Record<string, boolean>; // threadId -> muted
  updatedAt?: string;
}

const VALID_TONES = new Set<string>(NOTIFICATION_TONE_OPTIONS.map((t) => t.id));
const VALID_PATTERNS = new Set<string>(VIBRATION_PATTERN_OPTIONS.map((p) => p.id));

export function buildDefaultNotificationPreferences(): UserNotificationPreferences {
  const categories = {} as Record<NotificationCategoryId, NotificationCategoryPreference>;
  for (const spec of NOTIFICATION_CATEGORIES) {
    categories[spec.id] = {
      soundEnabled: true,
      tone: spec.defaultTone,
      vibrationEnabled: true,
      vibrationPattern: spec.defaultVibration,
    };
  }
  return {
    masterSoundEnabled: true,
    masterVibrationEnabled: true,
    doNotDisturb: false,
    callVibrationEnabled: true,
    vibrationIntensity: 'medium',
    defaultSignatureTone: 'vybe_signature',
    categories,
    mutedConversations: {},
  };
}

export function sanitizeNotificationPreferences(
  raw?: Partial<UserNotificationPreferences> | null
): UserNotificationPreferences {
  const defaults = buildDefaultNotificationPreferences();
  if (!raw || typeof raw !== 'object') return defaults;

  const categories = { ...defaults.categories };
  if (raw.categories && typeof raw.categories === 'object') {
    for (const spec of NOTIFICATION_CATEGORIES) {
      const incoming = raw.categories[spec.id];
      if (!incoming || typeof incoming !== 'object') continue;
      categories[spec.id] = {
        soundEnabled:
          typeof incoming.soundEnabled === 'boolean'
            ? incoming.soundEnabled
            : defaults.categories[spec.id].soundEnabled,
        tone:
          typeof incoming.tone === 'string' && VALID_TONES.has(incoming.tone)
            ? (incoming.tone as NotificationToneId)
            : defaults.categories[spec.id].tone,
        vibrationEnabled:
          typeof incoming.vibrationEnabled === 'boolean'
            ? incoming.vibrationEnabled
            : defaults.categories[spec.id].vibrationEnabled,
        vibrationPattern:
          typeof incoming.vibrationPattern === 'string' && VALID_PATTERNS.has(incoming.vibrationPattern)
            ? (incoming.vibrationPattern as VibrationPatternId)
            : defaults.categories[spec.id].vibrationPattern,
      };
    }
  }

  const mutedConversations: Record<string, boolean> = {};
  if (raw.mutedConversations && typeof raw.mutedConversations === 'object') {
    let count = 0;
    for (const [key, val] of Object.entries(raw.mutedConversations)) {
      if (count >= 200) break;
      const cleanKey = String(key || '').trim().slice(0, 128);
      if (cleanKey && val === true) {
        mutedConversations[cleanKey] = true;
        count += 1;
      }
    }
  }

  const intensityRaw = String(raw.vibrationIntensity || 'medium');
  const vibrationIntensity: VibrationIntensity =
    intensityRaw === 'low' || intensityRaw === 'high' ? intensityRaw : 'medium';

  return {
    masterSoundEnabled:
      typeof raw.masterSoundEnabled === 'boolean'
        ? raw.masterSoundEnabled
        : defaults.masterSoundEnabled,
    masterVibrationEnabled:
      typeof raw.masterVibrationEnabled === 'boolean'
        ? raw.masterVibrationEnabled
        : defaults.masterVibrationEnabled,
    doNotDisturb: Boolean(raw.doNotDisturb),
    callVibrationEnabled:
      typeof raw.callVibrationEnabled === 'boolean'
        ? raw.callVibrationEnabled
        : defaults.callVibrationEnabled,
    vibrationIntensity,
    defaultSignatureTone:
      typeof raw.defaultSignatureTone === 'string' && VALID_TONES.has(raw.defaultSignatureTone)
        ? (raw.defaultSignatureTone as NotificationToneId)
        : defaults.defaultSignatureTone,
    categories,
    mutedConversations,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : undefined,
  };
}

export function scaleVibrationPattern(
  patternId: VibrationPatternId,
  intensity: VibrationIntensity
): number[] {
  const found = VIBRATION_PATTERN_OPTIONS.find((p) => p.id === patternId);
  if (!found || found.pattern.length === 0) return [];
  const scale = intensity === 'low' ? 0.65 : intensity === 'high' ? 1.3 : 1.0;
  return found.pattern.map((ms, idx) =>
    idx % 2 === 0 ? Math.max(20, Math.round(ms * scale)) : ms
  );
}
