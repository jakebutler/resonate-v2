import type { ReactNode } from 'react'
import { CircleCheck, Info, CircleX, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'

const tones = {
  info: { icon: Info, classes: 'bg-rs-action-soft text-rs-action' },
  attention: { icon: TriangleAlert, classes: 'bg-rs-attention-soft text-rs-attention' },
  danger: { icon: CircleX, classes: 'bg-rs-danger-soft text-rs-danger' },
  success: { icon: CircleCheck, classes: 'bg-rs-success-soft text-rs-success' },
}
export type NoticeProps = { tone?: keyof typeof tones; title?: string; children: ReactNode; action?: ReactNode; className?: string }
export function Notice({ tone = 'info', title, children, action, className }: NoticeProps) {
  const { icon: Icon, classes } = tones[tone]
  return <div role={tone === 'danger' ? 'alert' : 'status'} data-tone={tone} className={cn('flex min-w-0 items-start gap-3 rounded-control border border-rs-line px-3 py-3 text-rs-md', classes, className)}>
    <Icon aria-hidden="true" data-notice-icon={tone} className={cn('mt-0.5 size-4 shrink-0', tone === 'attention' && 'text-rs-attention-mark')} />
    <div className="min-w-0 flex-1 space-y-1 break-words">{title && <p className="font-semibold">{title}</p>}<div>{children}</div>{action && <div className="flex flex-wrap gap-2 pt-2">{action}</div>}</div>
  </div>
}
