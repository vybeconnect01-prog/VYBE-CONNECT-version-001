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
  /** Solid charcoal surface matching the lower profile background (no gradients or color tints) */
  surfaceHex?: string;
}

/**
 * Clean, distraction-free Profile & Creator Header:
 * - Full-bleed responsive cover photo across the top (proper aspect/crop across mobile, tablet, desktop).
 * - Smooth solid black/charcoal curved SVG wave separating the cover from the lower profile surface.
 * - Centered circular profile picture overlapping the wave with a clean white/silver border.
 * - Official verification badge placed strictly at the lower-right edge of the avatar when verified.
 * - Zero logos, zero platform branding, zero names/usernames/stats inside the cover, zero colorful gradients.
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
  surfaceHex = '#0B0B0D',
}: ProfileWaveHeaderProps) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div
      data-testid="profile-wave-header"
      className="relative w-full select-none"
      style={{ backgroundColor: surfaceHex }}
    >
      {/* Full-bleed Cover Photo */}
      <div className="relative w-full h-44 sm:h-56 md:h-64 overflow-hidden bg-[#17171A]">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt="Profile cover photo"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <div
            data-testid="profile-cover-placeholder"
            className="w-full h-full bg-[#17171A]"
            aria-hidden="true"
          />
        )}

        {/* Subtle Owner Cover Actions (upload/replace & remove) */}
        {editable && (onUploadCover || (coverUrl && onRemoveCover)) && (
          <div className="absolute top-3 right-3 sm:top-4 sm:right-5 z-20 flex items-center gap-2">
            {onUploadCover && (
              <label
                htmlFor="vybe-profile-cover-input"
                aria-label="Upload cover photo from phone gallery"
                title={coverUrl ? 'Replace cover photo' : 'Upload cover photo'}
                className="px-3 py-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-sm border border-white/20 text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                <Camera className="w-3.5 h-3.5 text-zinc-200" />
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
                className="p-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-sm border border-white/20 text-zinc-200 hover:text-white inline-flex items-center justify-center cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Smooth Solid Black/Charcoal Curved Wave Divider */}
        <svg
          viewBox="0 0 1440 120"
          preserveAspectRatio="none"
          aria-hidden="true"
          data-testid="profile-wave-svg"
          className="pointer-events-none absolute -bottom-px left-0 right-0 z-10 w-full h-12 sm:h-16 md:h-20 block"
        >
          <path
            d="M0,48 C260,112 500,108 720,76 C940,44 1180,10 1440,56 L1440,121 L0,121 Z"
            fill={surfaceHex}
          />
        </svg>
      </div>

      {/* Centered Circular Avatar Overlapping Cover & Lower Background */}
      <div className="relative z-20 -mt-14 sm:-mt-16 md:-mt-[72px] flex justify-center px-4">
        <div className="relative w-28 h-28 sm:w-32 sm:h-32 md:w-36 md:h-36 shrink-0">
          {editable && onUploadAvatar ? (
            <label
              htmlFor="vybe-profile-avatar-input"
              aria-label="Upload profile photo from phone gallery"
              title="Change profile photo"
              className="group block w-full h-full rounded-full border-[3px] sm:border-4 border-zinc-200 ring-4 ring-[#0B0B0D] overflow-hidden cursor-pointer bg-[#141417] hover:brightness-105 active:scale-[0.98] transition"
            >
              <UserAvatar
                uid={uid ?? undefined}
                handle={handle}
                name={name}
                src={avatarUrl}
                alt={`${name} profile`}
                sizeClass="w-full h-full"
                imgClassName="text-3xl sm:text-4xl font-display font-extrabold"
              />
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
            <div className="w-full h-full rounded-full border-[3px] sm:border-4 border-zinc-200 ring-4 ring-[#0B0B0D] overflow-hidden bg-[#141417]">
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
          )}

          {/* Owner avatar upload affordance placed on bottom-left so lower-right stays dedicated to official badge */}
          {editable && onUploadAvatar && (
            <label
              htmlFor="vybe-profile-avatar-input"
              aria-label="Edit profile photo"
              title="Upload or replace profile photo"
              className="absolute bottom-1 left-1 z-30 w-8 h-8 rounded-full bg-[#1C1C21] hover:bg-[#2A2A32] border-2 border-[#0B0B0D] flex items-center justify-center text-zinc-100 cursor-pointer transition"
            >
              <Camera className="w-3.5 h-3.5" />
            </label>
          )}

          {/* Official Verification Badge — strictly lower-right edge when officially verified */}
          {isVerified && (
            <span
              data-testid="profile-avatar-verified-badge"
              className="absolute bottom-0.5 right-0.5 z-30 w-8 h-8 rounded-full bg-[#0B0B0D] flex items-center justify-center"
            >
              <VerifiedBadge size="lg" isOfficial />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
