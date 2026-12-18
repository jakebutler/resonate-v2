import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export type PageContainerProps = ComponentProps<'div'> & { width?: 'default' | 'narrow' }

export function PageContainer({ width = 'default', className, children, ...props }: PageContainerProps) {
  return <div className={cn('min-w-0 w-full bg-rs-canvas px-4 py-6 text-rs-md text-rs-ink sm:px-6 sm:py-8', className)} {...props}>
    <div className={cn('mx-auto min-w-0 w-full space-y-6', width === 'narrow' ? 'max-w-2xl' : 'max-w-6xl')}>{children}</div>
  </div>
}
