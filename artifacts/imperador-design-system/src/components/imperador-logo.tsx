import * as React from 'react';
import { cn } from '../lib/utils';

export interface ImperadorLogoProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /** Render icon mark only or full horizontal lockup with IMPERADOR wordmark. */
  showWordmark?: boolean;
  /** Subtitle shown under the wordmark when showWordmark is true. */
  subtitle?: string;
  /** Visual variant: 'auto' adapts to light/dark theme via CSS variables. */
  variant?: 'auto' | 'dark' | 'light';
  /** Emblem size in pixels. */
  size?: number;
}

export function ImperadorMark({
  className,
  size = 32,
  variant = 'auto',
}: {
  className?: string;
  size?: number;
  variant?: 'auto' | 'dark' | 'light';
}) {
  const tileFill =
    variant === 'dark'
      ? '#12151E'
      : variant === 'light'
        ? '#FFFFFF'
        : 'hsl(var(--card))';
  const tileStroke =
    variant === 'dark'
      ? '#282E42'
      : variant === 'light'
        ? '#DDE2EC'
        : 'hsl(var(--border))';
  const crownFill =
    variant === 'dark'
      ? '#ECEFF6'
      : variant === 'light'
        ? '#0F1219'
        : 'hsl(var(--foreground))';
  const accentFill =
    variant === 'dark'
      ? '#6366F1'
      : variant === 'light'
        ? '#4F46E5'
        : 'hsl(var(--primary))';
  const barFill =
    variant === 'dark'
      ? '#818CF8'
      : variant === 'light'
        ? '#4F46E5'
        : 'hsl(var(--ring))';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Imperador"
      className={cn('shrink-0', className)}
    >
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        fill={tileFill}
        stroke={tileStroke}
        strokeWidth="2"
      />
      <path
        d="M18 22L25 28L32 16L39 28L46 22L43 34H21L18 22Z"
        fill={crownFill}
      />
      <polygon points="32,20 35.5,27 32,30 28.5,27" fill={accentFill} />
      <rect x="21" y="38" width="22" height="4" rx="1.5" fill={barFill} />
      <rect
        x="27"
        y="45"
        width="10"
        height="5"
        rx="1.5"
        fill={crownFill}
        fillOpacity="0.86"
      />
    </svg>
  );
}

export function ImperadorLogo({
  showWordmark = true,
  subtitle,
  variant = 'auto',
  size = 32,
  className,
  ...props
}: ImperadorLogoProps) {
  const textTone =
    variant === 'dark'
      ? 'text-[#ECEFF6]'
      : variant === 'light'
        ? 'text-[#0F1219]'
        : 'text-foreground';
  const subTone =
    variant === 'dark'
      ? 'text-[#8D96AB]'
      : variant === 'light'
        ? 'text-[#5A647A]'
        : 'text-muted-foreground';

  return (
    <div
      className={cn('inline-flex items-center gap-2.5 select-none', className)}
      {...props}
    >
      <ImperadorMark size={size} variant={variant} />
      {showWordmark ? (
        <div className="flex flex-col leading-none">
          <span
            className={cn(
              'text-sm font-semibold tracking-[0.14em] uppercase',
              textTone,
            )}
          >
            Imperador
          </span>
          {subtitle ? (
            <span className={cn('mt-1 text-[11px] font-medium', subTone)}>
              {subtitle}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
