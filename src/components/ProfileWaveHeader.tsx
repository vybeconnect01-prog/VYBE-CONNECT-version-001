import React, { useRef } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface ProfileWaveHeaderProps {
  uid?: string | null;
  handle: string;
  name: string;
  avatarUrl?: string;
  coverUrl?: string;
  isVerified: boolean;
  /** Optional owner controls — rendered subtly with zero branding/text clutter on the cover */
  editable?: boolean;
  onUploadAvatar?: (file: File) => void;
  onUploadCover?: (file: File) => void;
  onRemoveCover?: () => void;
  /** Vybe Connect obsidian surface matching the lower profile background */
  surfaceHex?: string;
}

/**
 * Vybe Connect Profile & Creator Wave Header:
 * - Full-bleed responsive cover photo across the top with vibrant purple/pink/cyan fallback aura when no cover is set.
 * - Smooth curved SVG wave separating the cover from the deep obsidian lower profile surface.
 * - Centered circular profile picture overlapping the wave with the signature Vybe Connect gradient ring.
 * - Official verification badge placed strictly at the lower-right edge of the avatar when verified.
 * - Zero logos, zero platform branding, zero names/usernames/stats inside the cover.
 */
export function ProfileWaveHeader({
  uid,
  handle,
  name,
  avatarUrl,
  coverUrl,
  isVerified,
  editable = false,
  onUploadAvatar,
  onUploadCover,
  onRemoveCover,
  surfaceHex = '#10101B',
}: ProfileWaveHeaderProps) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div
      data-testid="profile-wave-header"
      className="relative w-full select-none"
      style={{ backgroundColor: surfaceHex }}
    >
      {/* Full-bleed Cover Photo with Signature Vybe Aura Placeholder */}
      <div className="relative w-full h-44 sm:h-56 md:h-64 overflow-hidden bg-[#1B1230]">
        {coverUrl ? (
          <>
            <img
              src={coverUrl}
              alt="Profile cover photo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#10101B]/65 via-transparent to-[#17132A]/35"
              aria-hidden="true"
            />
          </>
        ) : (
          <div
            data-testid="profile-cover-placeholder"
            className="relative w-full h-full overflow-hidden bg-[linear-gradient(135deg,#2A114B_0%,#53145F_48%,#0D2E4A_100%)]"
            aria-hidden="true"
          >
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(60% 75% at 18% 22%, rgba(160,32,240,0.45) 0%, transparent 65%), radial-gradient(50% 65% at 82% 28%, rgba(0,240,255,0.34) 0%, transparent 62%), radial-gradient(55% 60% at 52% 88%, rgba(255,42,133,0.38) 0%, transparent 65%)',
              }}
            />
          </div>
        )}

        {/* Subtle Owner Cover Actions (upload/replace & remove) */}
        {editable && (onUploadCover || (coverUrl && onRemoveCover)) && (
          <div className="absolute top-3 right-3 sm:top-4 sm:right-5 z-20 flex items-center gap-2">
            {onUploadCover && (
              <label
                htmlFor="vybe-profile-cover-input"
                aria-label="Upload cover photo from phone gallery"
                title={coverUrl ? 'Replace cover photo' : 'Upload cover photo'}
                className="px-3 py-1.5 rounded-full bg-[#17132A]/80 hover:bg-[#231B3E]/90 backdrop-blur-md border border-vybePurple/40 hover:border-vybeCyan/60 text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                <Camera className="w-3.5 h-3.5 text-vybeCyan" />
                <span>{coverUrl ? 'Replace' : 'Add cover'}</span>
                <input
                  id="vybe-profile-cover-input"
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  aria-label="Choose cover photo from phone gallery"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onUploadCover(file);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
            )}
            {coverUrl && onRemoveCover && (
              <button
                type="button"
                onClick={onRemoveCover}
                aria-label="Remove cover photo"
                title="Remove cover photo"
                className="p-1.5 rounded-full bg-[#17132A]/80 hover:bg-rose-500/80 backdrop-blur-md border border-vybePurple/40 hover:border-rose-300/60 text-zinc-100 hover:text-white inline-flex items-center justify-center cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Smooth Curved SVG Wave Divider with Luminous Brand Rim */}
        <svg
          viewBox="0 0 1440 120"
          preserveAspectRatio="none"
          aria-hidden="true"
          data-testid="profile-wave-svg"
          className="pointer-events-none absolute -bottom-px left-0 right-0 z-10 w-full h-14 sm:h-16 md:h-20 block"
        >
          <defs>
            <linearGradient id="vybeProfileWaveStroke" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FF2A85" stopOpacity="0.95" />
              <stop offset="48%" stopColor="#A020F0" stopOpacity="0.98" />
              <stop offset="100%" stopColor="#00E5FF" stopOpacity="0.95" />
            </linearGradient>
            <filter id="vybeWaveGlow" x="-5%" y="-40%" width="110%" height="180%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <path
            d="M0,48 C260,112 500,108 720,76 C940,44 1180,10 1440,56"
            fill="none"
            stroke="url(#vybeProfileWaveStroke)"
            strokeWidth="5"
            filter="url(#vybeWaveGlow)"
            opacity="0.8"
          />
          <path
            d="M0,48 C260,112 500,108 720,76 C940,44 1180,10 1440,56 L1440,121 L0,121 Z"
            fill={surfaceHex}
          />
          <path
            d="M0,48 C260,112 500,108 720,76 C940,44 1180,10 1440,56"
            fill="none"
            stroke="url(#vybeProfileWaveStroke)"
            strokeWidth="3.5"
          />
        </svg>
      </div>

      {/* Centered Circular Avatar Overlapping Cover & Lower Background */}
      <div className="relative z-20 -mt-14 sm:-mt-16 md:-mt-[72px] flex justify-center px-4">
        <div className="relative w-32 h-32 sm:w-36 sm:h-36 md:w-40 md:h-40 shrink-0">
          {editable && onUploadAvatar ? (
            <label
              htmlFor="vybe-profile-avatar-input"
              aria-label="Upload profile photo from phone gallery"
              title="Change profile photo"
              className="group block w-full h-full rounded-full p-[3.5px] vybe-gradient-bg ring-4 ring-[#10101B] shadow-[0_0_28px_rgba(160,32,240,0.52),0_0_18px_rgba(0,229,255,0.22)] overflow-hidden cursor-pointer hover:brightness-110 active:scale-[0.98] transition"
            >
              <div className="w-full h-full rounded-full overflow-hidden bg-[#17132A]">
                <UserAvatar
                  uid={uid ?? undefined}
                  handle={handle}
                  name={name}
                  src={avatarUrl}
                  alt={`${name} profile`}
                  sizeClass="w-full h-full"
                  imgClassName="text-3xl sm:text-4xl font-display font-extrabold"
                />
              </div>
              <input
                id="vybe-profile-avatar-input"
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                aria-label="Choose profile photo from phone gallery"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadAvatar(file);
                  e.target.value = '';
                }}
                className="sr-only"
              />
            </label>
          ) : (
            <div className="w-full h-full rounded-full p-[3.5px] vybe-gradient-bg ring-4 ring-[#10101B] shadow-[0_0_28px_rgba(160,32,240,0.52),0_0_18px_rgba(0,229,255,0.22)] overflow-hidden">
              <div className="w-full h-full rounded-full overflow-hidden bg-[#17132A]">
                <UserAvatar
                  uid={uid ?? undefined}
                  handle={handle}
                  name={name}
                  src={avatarUrl}
                  alt={`${name} profile`}
                  sizeClass="w-full h-full"
                  imgClassName="text-3xl sm:text-4xl font-display font-extrabold"
                />
              </div>
            </div>
          )}

          {/* Owner avatar upload affordance placed on bottom-left so lower-right stays dedicated to official badge */}
          {editable && onUploadAvatar && (
            <label
              htmlFor="vybe-profile-avatar-input"
              aria-label="Edit profile photo"
              title="Upload or replace profile photo"
              className="absolute bottom-1 left-1 z-30 w-9 h-9 rounded-full bg-[#17132A] hover:bg-vybePurple/40 border-2 border-[#10101B] ring-2 ring-vybePurple/70 shadow-[0_0_14px_rgba(0,229,255,0.28)] flex items-center justify-center text-vybeCyan cursor-pointer transition"
            >
              <Camera className="w-4 h-4" />
            </label>
          )}

          {/* Official Verification Badge — strictly lower-right edge when officially verified */}
          {isVerified && (
            <span
              data-testid="profile-avatar-verified-badge"
              className="absolute bottom-1 right-1 z-30 w-9 h-9 rounded-full bg-[#10101B] flex items-center justify-center shadow-[0_2px_10px_rgba(0,0,0,0.55)]"
            >
              <VerifiedBadge size="lg" isOfficial />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
