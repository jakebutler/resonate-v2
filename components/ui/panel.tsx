import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type PanelProps = Omit<ComponentProps<'div'>, 'title'> & {
  title?: string
  actions?: ReactNode
  footer?: ReactNode
  tone?: 'surface' | 'sunken'
}

export function Panel({ title, actions, footer, tone = 'surface', className, children, ...props }: PanelProps) {
  return <div className={cn('min-w-0 rounded-panel border border-rs-line text-rs-md text-rs-ink', tone === 'surface' ? 'bg-rs-surface' : 'bg-rs-sunken', className)} {...props}>
    {(title || actions) && <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rs-line px-4 py-3">
      {title && <h2 className="min-w-0 text-rs-lg font-semibold break-words">{title}</h2>}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>}
    <div className="min-w-0 p-4 break-words">{children}</div>
    {footer && <footer className="min-w-0 border-t border-rs-line px-4 py-3 break-words">{footer}</footer>}
  </div>
}
