import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type EmptyStateProps = { title: string; body: ReactNode; action: ReactNode; secondaryAction?: ReactNode; className?: string }
export function EmptyState({ title, body, action, secondaryAction, className }: EmptyStateProps) {
  return <div className={cn('min-w-0 space-y-3 px-4 py-8 text-center text-rs-md text-rs-ink', className)}>
    <h3 className="text-rs-lg font-semibold break-words">{title}</h3>
    <div className="mx-auto max-w-lg break-words text-rs-ink-muted">{body}</div>
    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">{action}{secondaryAction}</div>
  </div>
}
