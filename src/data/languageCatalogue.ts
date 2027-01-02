export type LanguageSupportStatus = 'verified' | 'experimental' | 'unsupported';

export interface LanguageEntry {
  rank: number;
  code: string;
  name: string;
  nativeName: string;
  rtl?: boolean;
  translationStatus: LanguageSupportStatus;
  asrStatus: LanguageSupportStatus;
}

/**
 * Exact 100-language catalogue approved for VYBE CONNECT.
 * Provider capability flags remain conservative and honest:
 * - 'verified': high-coverage languages with strong general translation/ASR performance
 * - 'experimental': supported on best-effort basis; accuracy should be verified with native speakers
 * - 'unsupported': rejected explicitly by the backend instead of silently substituting another language
 */
export const VYBE_LANGUAGE_CATALOGUE: readonly LanguageEntry[] = [
  { rank: 1, code: 'en', name: 'English', nativeName: 'English', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 2, code: 'sw', name: 'Swahili', nativeName: 'Kiswahili', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 3, code: 'fr', name: 'French', nativeName: 'Français', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 4, code: 'es', name: 'Spanish', nativeName: 'Español', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 5, code: 'pt', name: 'Portuguese', nativeName: 'Português', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 6, code: 'ar', name: 'Arabic', nativeName: 'العربية', rtl: true, translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 7, code: 'de', name: 'German', nativeName: 'Deutsch', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 8, code: 'zh-Hans', name: 'Chinese (Simplified)', nativeName: '简体中文', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 9, code: 'zh-Hant', name: 'Chinese (Traditional)', nativeName: '繁體中文', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 10, code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 11, code: 'ja', name: 'Japanese', nativeName: '日本語', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 12, code: 'ko', name: 'Korean', nativeName: '한국어', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 13, code: 'it', name: 'Italian', nativeName: 'Italiano', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 14, code: 'nl', name: 'Dutch', nativeName: 'Nederlands', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 15, code: 'ru', name: 'Russian', nativeName: 'Русский', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 16, code: 'tr', name: 'Turkish', nativeName: 'Türkçe', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 17, code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 18, code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 19, code: 'tl', name: 'Filipino (Tagalog)', nativeName: 'Filipino', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 20, code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 21, code: 'th', name: 'Thai', nativeName: 'ไทย', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 22, code: 'bn', name: 'Bengali', nativeName: 'বাংলা', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 23, code: 'ur', name: 'Urdu', nativeName: 'اردو', rtl: true, translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 24, code: 'fa', name: 'Persian (Farsi)', nativeName: 'فارسی', rtl: true, translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 25, code: 'he', name: 'Hebrew', nativeName: 'עברית', rtl: true, translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 26, code: 'el', name: 'Greek', nativeName: 'Ελληνικά', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 27, code: 'pl', name: 'Polish', nativeName: 'Polski', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 28, code: 'uk', name: 'Ukrainian', nativeName: 'Українська', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 29, code: 'ro', name: 'Romanian', nativeName: 'Română', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 30, code: 'hu', name: 'Hungarian', nativeName: 'Magyar', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 31, code: 'cs', name: 'Czech', nativeName: 'Čeština', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 32, code: 'sk', name: 'Slovak', nativeName: 'Slovenčina', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 33, code: 'bg', name: 'Bulgarian', nativeName: 'Български', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 34, code: 'hr', name: 'Croatian', nativeName: 'Hrvatski', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 35, code: 'sr', name: 'Serbian', nativeName: 'Српски', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 36, code: 'sl', name: 'Slovenian', nativeName: 'Slovenščina', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 37, code: 'sv', name: 'Swedish', nativeName: 'Svenska', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 38, code: 'no', name: 'Norwegian', nativeName: 'Norsk', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 39, code: 'da', name: 'Danish', nativeName: 'Dansk', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 40, code: 'fi', name: 'Finnish', nativeName: 'Suomi', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 41, code: 'is', name: 'Icelandic', nativeName: 'Íslenska', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 42, code: 'ga', name: 'Irish', nativeName: 'Gaeilge', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 43, code: 'cy', name: 'Welsh', nativeName: 'Cymraeg', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 44, code: 'af', name: 'Afrikaans', nativeName: 'Afrikaans', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 45, code: 'am', name: 'Amharic', nativeName: 'አማርኛ', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 46, code: 'so', name: 'Somali', nativeName: 'Soomaali', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 47, code: 'yo', name: 'Yoruba', nativeName: 'Yorùbá', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 48, code: 'ha', name: 'Hausa', nativeName: 'Hausa', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 49, code: 'ig', name: 'Igbo', nativeName: 'Igbo', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 50, code: 'zu', name: 'Zulu', nativeName: 'isiZulu', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 51, code: 'xh', name: 'Xhosa', nativeName: 'isiXhosa', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 52, code: 'rw', name: 'Kinyarwanda', nativeName: 'Ikinyarwanda', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 53, code: 'lg', name: 'Luganda', nativeName: 'Luganda', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 54, code: 'sn', name: 'Shona', nativeName: 'chiShona', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 55, code: 'mg', name: 'Malagasy', nativeName: 'Malagasy', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 56, code: 'ne', name: 'Nepali', nativeName: 'नेपाली', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 57, code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 58, code: 'te', name: 'Telugu', nativeName: 'తెలుగు', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 59, code: 'mr', name: 'Marathi', nativeName: 'मराठी', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 60, code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 61, code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 62, code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 63, code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 64, code: 'my', name: 'Burmese (Myanmar)', nativeName: 'မြန်မာ', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 65, code: 'km', name: 'Khmer (Cambodian)', nativeName: 'ភាសាខ្មែរ', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 66, code: 'lo', name: 'Lao', nativeName: 'ລາວ', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 67, code: 'mn', name: 'Mongolian', nativeName: 'Монгол', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 68, code: 'kk', name: 'Kazakh', nativeName: 'Қазақ тілі', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 69, code: 'uz', name: 'Uzbek', nativeName: 'Oʻzbek', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 70, code: 'az', name: 'Azerbaijani', nativeName: 'Azərbaycan', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 71, code: 'ka', name: 'Georgian', nativeName: 'ქართული', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 72, code: 'lt', name: 'Lithuanian', nativeName: 'Lietuvių', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 73, code: 'et', name: 'Estonian', nativeName: 'Eesti', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 74, code: 'lv', name: 'Latvian', nativeName: 'Latviešu', translationStatus: 'verified', asrStatus: 'verified' },
  { rank: 75, code: 'be', name: 'Belarusian', nativeName: 'Беларуская', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 76, code: 'bs', name: 'Bosnian', nativeName: 'Bosanski', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 77, code: 'mk', name: 'Macedonian', nativeName: 'Македонски', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 78, code: 'sq', name: 'Albanian', nativeName: 'Shqip', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 79, code: 'hy', name: 'Armenian', nativeName: 'Հայերեն', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 80, code: 'ku', name: 'Kurdish', nativeName: 'Kurdî', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 81, code: 'ps', name: 'Pashto', nativeName: 'پښتو', rtl: true, translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 82, code: 'prs', name: 'Dari', nativeName: 'دری', rtl: true, translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 83, code: 'sd', name: 'Sindhi', nativeName: 'سنڌي', rtl: true, translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 84, code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 85, code: 'or', name: 'Odia (Oriya)', nativeName: 'ଓଡ଼ିଆ', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 86, code: 'si', name: 'Sinhala', nativeName: 'සිංහල', translationStatus: 'verified', asrStatus: 'experimental' },
  { rank: 87, code: 'jv', name: 'Javanese', nativeName: 'Basa Jawa', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 88, code: 'su', name: 'Sundanese', nativeName: 'Basa Sunda', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 89, code: 'ceb', name: 'Cebuano', nativeName: 'Cebuano', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 90, code: 'ilo', name: 'Ilocano', nativeName: 'Ilokano', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 91, code: 'ak', name: 'Twi (Akan)', nativeName: 'Twi', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 92, code: 'wo', name: 'Wolof', nativeName: 'Wolof', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 93, code: 'ln', name: 'Lingala', nativeName: 'Lingála', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 94, code: 'ny', name: 'Chichewa', nativeName: 'Chichewa', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 95, code: 'st', name: 'Sesotho', nativeName: 'Sesotho', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 96, code: 'tn', name: 'Setswana', nativeName: 'Setswana', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 97, code: 'nso', name: 'Northern Sotho', nativeName: 'Sepedi', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 98, code: 'ee', name: 'Ewe', nativeName: 'Eʋegbe', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 99, code: 'ti', name: 'Tigrinya', nativeName: 'ትግርኛ', translationStatus: 'experimental', asrStatus: 'experimental' },
  { rank: 100, code: 'lb', name: 'Luxembourgish', nativeName: 'Lëtzebuergesch', translationStatus: 'experimental', asrStatus: 'experimental' },
] as const;

export const LANGUAGE_BY_CODE: Map<string, LanguageEntry> = new Map(
  VYBE_LANGUAGE_CATALOGUE.map((entry) => [entry.code.toLowerCase(), entry])
);

const ALIAS_MAP: Record<string, string> = {
  zh: 'zh-Hans',
  'zh-cn': 'zh-Hans',
  'zh-sg': 'zh-Hans',
  'zh-tw': 'zh-Hant',
  'zh-hk': 'zh-Hant',
  'zh-mo': 'zh-Hant',
  fil: 'tl',
  iw: 'he',
  in: 'id',
  nb: 'no',
  nn: 'no',
  tw: 'ak',
  ori: 'or',
  bur: 'my',
  khm: 'km',
  fas: 'fa',
};

export function normalizeLanguageCode(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const exact = LANGUAGE_BY_CODE.get(lower);
  if (exact) return exact.code;
  const aliased = ALIAS_MAP[lower];
  if (aliased) return aliased;
  const base = lower.split('-')[0];
  const baseMatch = LANGUAGE_BY_CODE.get(base);
  if (baseMatch) return baseMatch.code;
  if (ALIAS_MAP[base]) return ALIAS_MAP[base];
  return null;
}

export function getLanguageEntry(code?: string | null): LanguageEntry | undefined {
  const normalized = normalizeLanguageCode(code);
  if (!normalized) return undefined;
  return LANGUAGE_BY_CODE.get(normalized.toLowerCase());
}

export function getLanguageDisplayName(code?: string | null): string {
  const entry = getLanguageEntry(code);
  return entry ? entry.name : String(code || 'Unknown');
}

export function isRtlLanguage(code?: string | null): boolean {
  return Boolean(getLanguageEntry(code)?.rtl);
}

export interface UserLanguagePreferences {
  preferredLanguage: string;
  originalLanguage: string; // 'auto' or catalogue code
  autoTranslateComments: boolean;
  autoTranslateSubtitles: boolean;
  defaultSubtitlesOn: boolean;
  updatedAt?: string;
}

export const DEFAULT_USER_LANGUAGE_PREFERENCES: UserLanguagePreferences = {
  preferredLanguage: 'en',
  originalLanguage: 'auto',
  autoTranslateComments: false,
  autoTranslateSubtitles: false,
  defaultSubtitlesOn: false,
};

export function sanitizeUserLanguagePreferences(
  input?: Partial<UserLanguagePreferences> | null
): UserLanguagePreferences {
  const preferred = normalizeLanguageCode(input?.preferredLanguage) || 'en';
  const origRaw = String(input?.originalLanguage || 'auto').trim().toLowerCase();
  const originalLanguage =
    origRaw === 'auto' ? 'auto' : normalizeLanguageCode(input?.originalLanguage) || 'auto';
  return {
    preferredLanguage: preferred,
    originalLanguage,
    autoTranslateComments: Boolean(input?.autoTranslateComments),
    autoTranslateSubtitles: Boolean(input?.autoTranslateSubtitles),
    defaultSubtitlesOn: Boolean(input?.defaultSubtitlesOn),
    updatedAt: typeof input?.updatedAt === 'string' ? input.updatedAt : undefined,
  };
}
