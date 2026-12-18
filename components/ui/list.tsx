'use client'

import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type ListProps = ComponentProps<'ul'> & { header?: ReactNode }
export function List({ header, className, children, ...props }: ListProps) {
  return <ul className={cn('min-w-0 divide-y divide-rs-line rounded-panel border border-rs-line bg-rs-surface text-rs-md text-rs-ink', className)} {...props}>
    {header && <li className="rounded-t-panel bg-rs-sunken px-4 py-3 text-rs-sm font-medium text-rs-ink-muted">{header}</li>}
    {children}
  </ul>
}

export type ListRowProps = {
  title: string
  secondary?: ReactNode
  leading?: ReactNode
  trailing?: ReactNode
  className?: string
} & ({ href: string; onSelect?: never } | { href?: never; onSelect?: () => void })

export function ListRow({ title, secondary, leading, trailing, href, onSelect, className }: ListRowProps) {
  const titleId = useId()
  const secondaryId = secondary ? titleId + '-secondary' : undefined
  const trailingId = trailing ? titleId + '-trailing' : undefined
  const description = [secondaryId, trailingId].filter(Boolean).join(' ') || undefined
  const classes = 'flex min-w-0 w-full items-center gap-3 rounded-control px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rs-action'
  const contents = <>
    {leading && <span className="shrink-0">{leading}</span>}
    <span className="min-w-0 flex-1 break-words"><span id={titleId} className="block font-medium">{title}</span>{secondary && <span id={secondaryId} className="mt-1 block text-rs-sm text-rs-ink-muted">{secondary}</span>}</span>
    {trailing && <span id={trailingId} className="min-w-0 max-w-1/2 break-words text-rs-sm text-rs-ink-muted">{trailing}</span>}
  </>
  return <li className={cn('min-w-0', className)}>
    {href !== undefined ? <a href={href} aria-labelledby={titleId} aria-describedby={description} className={cn(classes, 'hover:bg-rs-sunken')}>{contents}</a> : onSelect ? <button type="button" onClick={onSelect} aria-labelledby={titleId} aria-describedby={description} className={cn(classes, 'hover:bg-rs-sunken')}>{contents}</button> : <div className={classes}>{contents}</div>}
  </li>
}
