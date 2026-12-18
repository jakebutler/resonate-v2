import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const tones = {
  neutral: 'bg-rs-sunken text-rs-ink-muted',
  action: 'bg-rs-action-soft text-rs-action-hover',
  success: 'bg-rs-success-soft text-rs-success',
  attention: 'bg-rs-attention-soft text-rs-attention',
  danger: 'bg-rs-danger-soft text-rs-danger',
  yours: 'bg-rs-yours-soft text-rs-yours',
}
export type StatusPillProps = ComponentProps<'span'> & { tone?: keyof typeof tones }
export function StatusPill({ tone = 'neutral', children, className, ...props }: StatusPillProps) {
  return <span {...props} data-tone={tone} className={cn('inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-1 text-rs-xs font-medium', tones[tone], className)}>
    <span aria-hidden="true" data-slot="status-dot" className="size-1.5 shrink-0 rounded-full bg-current" />{children}
  </span>
}
