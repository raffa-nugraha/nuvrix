import type { HTMLAttributes } from 'react'

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: 'accent' | 'alert' | 'muted' | 'outline'
}

const variantClasses: Record<NonNullable<BadgeProps['variant']>, string> = {
  accent: 'bg-accent text-ink border-ink',
  alert: 'bg-alert text-surface border-ink',
  muted: 'bg-canvas text-muted border-muted',
  outline: 'bg-surface text-ink border-ink',
}

/** Compact uppercase status badge. */
export function Badge({
  variant = 'outline',
  className = '',
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center font-mono text-[10px] leading-none font-bold uppercase tracking-wider px-1.5 py-1 border-[1.5px] ${variantClasses[variant]} ${className}`}
      {...props}
    >
      {children}
    </span>
  )
}
