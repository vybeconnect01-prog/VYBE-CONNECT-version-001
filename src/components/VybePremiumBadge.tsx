import React from 'react';
import { Crown, Diamond, Shield, Sparkles } from 'lucide-react';
import type { MembershipTierId } from '../types/vybe';

interface VybePremiumBadgeProps {
  active?: boolean;
  showBadge?: boolean;
  tier?: MembershipTierId;
  size?: 'xs' | 'sm' | 'md';
  label?: string;
  className?: string;
}

const TIER_STYLES: Record<
  Exclude<MembershipTierId, 'free'>,
  {
    label: string;
    title: string;
    wrapClass: string;
    iconClass: string;
    Icon: typeof Crown;
  }
> = {
  plus: {
    label: 'PLUS',
    title: 'VYBE Plus Member',
    wrapClass:
      'bg-[#06151C] text-vybeCyan border-vybeCyan/60 shadow-[0_0_12px_rgba(0,240,255,0.22)]',
    iconClass: 'text-vybeCyan',
    Icon: Sparkles,
  },
  pro: {
    label: 'PRO',
    title: 'VYBE Pro Creator',
    wrapClass:
      'bg-[#170928] text-[#E9D5FF] border-purple-400/65 shadow-[0_0_12px_rgba(168,85,247,0.3)]',
    iconClass: 'text-purple-300',
    Icon: Crown,
  },
  black: {
    label: 'BLACK',
    title: 'VYBE Black Global VIP',
    wrapClass:
      'bg-gradient-to-r from-[#0A0803] via-[#1E1606] to-[#0A0803] text-[#F5D76E] border-[#D4AF37]/80 shadow-[0_0_14px_rgba(212,175,55,0.34)]',
    iconClass: 'text-[#F5D76E]',
    Icon: Diamond,
  },
  vip: {
    label: 'PRO',
    title: 'VYBE Pro Member',
    wrapClass:
      'bg-[#170928] text-[#E9D5FF] border-purple-400/65 shadow-[0_0_12px_rgba(168,85,247,0.3)]',
    iconClass: 'text-purple-300',
    Icon: Crown,
  },
  elite: {
    label: 'PRO',
    title: 'VYBE Pro Member',
    wrapClass:
      'bg-gradient-to-r from-[#111216] via-[#22242C] to-[#111216] text-zinc-100 border-zinc-300/60 shadow-[0_0_12px_rgba(228,228,231,0.18)]',
    iconClass: 'text-zinc-200',
    Icon: Shield,
  },
  ultra: {
    label: 'BLACK',
    title: 'VYBE Black Global VIP',
    wrapClass:
      'bg-gradient-to-r from-[#0A0803] via-[#1E1606] to-[#0A0906] text-[#F5D76E] border-[#D4AF37]/80 shadow-[0_0_14px_rgba(212,175,55,0.34)]',
    iconClass: 'text-[#F5D76E]',
    Icon: Diamond,
  },
};

export function VybePremiumBadge({
  active = false,
  showBadge = true,
  tier = 'vip',
  size = 'sm',
  label,
  className = '',
}: VybePremiumBadgeProps) {
  if (!active || showBadge === false || tier === 'free') return null;

  const spec = TIER_STYLES[tier] || TIER_STYLES.vip;
  const BadgeIcon = spec.Icon;
  const displayLabel = label || spec.label;

  const sizing =
    size === 'xs'
      ? 'px-1.5 py-0.5 text-[9px] gap-1 rounded'
      : size === 'md'
      ? 'px-2.5 py-1 text-xs gap-1.5 rounded-md'
      : 'px-2 py-0.5 text-[10px] gap-1 rounded';

  const iconSizing =
    size === 'xs' ? 'w-2.5 h-2.5' : size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';

  return (
    <span
      title={spec.title}
      aria-label={spec.title}
      className={`inline-flex items-center font-display font-extrabold tracking-wider uppercase border shrink-0 whitespace-nowrap select-none ${spec.wrapClass} ${sizing} ${className}`}
    >
      <BadgeIcon className={`${iconSizing} ${spec.iconClass} shrink-0`} aria-hidden="true" />
      <span>{displayLabel}</span>
    </span>
  );
}
