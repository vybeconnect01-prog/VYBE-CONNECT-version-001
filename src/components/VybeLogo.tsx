import React from 'react';

export const OFFICIAL_VYBE_LOGO_SRC =
  '/assets/aistudio/file_000000003eb89210b639f86ed9683275_c35009be.png';

export type VybeLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'splash';

interface VybeLogoProps {
  size?: VybeLogoSize;
  className?: string;
  alt?: string;
  rounded?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';
  glow?: boolean;
}

const SIZE_MAP: Record<VybeLogoSize, { px: number; cls: string }> = {
  xs: { px: 24, cls: 'w-6 h-6' },
  sm: { px: 28, cls: 'w-7 h-7' },
  md: { px: 32, cls: 'w-8 h-8' },
  lg: { px: 40, cls: 'w-10 h-10' },
  xl: { px: 48, cls: 'w-12 h-12' },
  splash: { px: 96, cls: 'w-24 h-24' },
};

const ROUNDED_CLASSES: Record<NonNullable<VybeLogoProps['rounded']>, string> = {
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  full: 'rounded-full',
};

export function VybeLogo({
  size = 'md',
  className = '',
  alt = 'Vybe Connect logo',
  rounded = 'lg',
  glow = false,
}: VybeLogoProps) {
  const { px, cls } = SIZE_MAP[size];
  return (
    <img
      src={OFFICIAL_VYBE_LOGO_SRC}
      alt={alt}
      width={px}
      height={px}
      draggable={false}
      className={`${cls} shrink-0 object-contain bg-transparent select-none ${ROUNDED_CLASSES[rounded]} ${
        glow
          ? 'drop-shadow-[0_0_22px_rgba(160,32,240,0.58)] drop-shadow-[0_0_32px_rgba(0,240,255,0.28)]'
          : ''
      } ${className}`}
    />
  );
}
