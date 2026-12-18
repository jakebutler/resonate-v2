import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { cn } from '@/lib/utils'

export type PageHeaderProps = {
  title: string
  description?: ReactNode
  actions?: ReactNode
  back?: { href: string; label: string }
  className?: string
}

export function PageHeader({ title, description, actions, back, className }: PageHeaderProps) {
  return <header className={cn('min-w-0 space-y-3', className)}>
    {back && <a href={back.href} className="inline-flex items-center gap-2 rounded-control text-rs-sm text-rs-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rs-action"><ArrowLeft aria-hidden="true" className="size-4" />{back.label}</a>}
    <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-2">
        <h1 className="text-rs-2xl font-semibold break-words text-rs-ink">{title}</h1>
        {description && <div className="text-rs-md break-words text-rs-ink-muted">{description}</div>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  </header>
}
