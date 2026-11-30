import type { HTMLAttributes } from 'react'

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  shadow?: boolean
}

/** Surface container with 1.5px ink border and optional hard shadow. */
export function Card({
  shadow = false,
  className = '',
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={`bg-surface border-[1.5px] border-ink ${shadow ? 'shadow-hard' : ''} ${className}`}
      {...props}
    >
      {children}
    </div>
  )
}
