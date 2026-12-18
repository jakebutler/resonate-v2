'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export type Step = { id: string; label: string; state: 'done' | 'current' | 'upcoming' }
export type StepperProps = { steps: Step[]; onSelect?: (id: string) => void; 'aria-label'?: string; className?: string }
export function Stepper({ steps, onSelect, 'aria-label': label = 'Setup steps', className }: StepperProps) {
  return <nav aria-label={label} className={cn('min-w-0 text-rs-sm', className)}>
    <ol className="flex min-w-0 flex-wrap gap-x-5 gap-y-3">
      {steps.map((step, index) => {
        const contents = <>
          <span aria-hidden="true" className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-rs-xs font-semibold', step.state === 'done' ? 'bg-rs-success-soft text-rs-success' : step.state === 'current' ? 'bg-rs-action text-rs-on-action' : 'bg-rs-sunken text-rs-ink-muted')}>{step.state === 'done' ? <Check className="size-3.5" /> : index + 1}</span>
          {step.state === 'done' && <span className="sr-only">Completed: </span>}<span className="min-w-0 break-words">{step.label}</span>
        </>
        return <li key={step.id} aria-current={step.state === 'current' ? 'step' : undefined} className={cn('min-w-0', step.state === 'current' ? 'max-w-full font-semibold text-rs-action' : 'hidden text-rs-ink-muted sm:block')}>
          {step.state === 'current' && <p className="truncate text-rs-ink sm:hidden">Step {index + 1} of {steps.length} · {step.label}</p>}
          {step.state === 'done' && onSelect ? <button type="button" onClick={() => onSelect(step.id)} className="flex min-w-0 items-center gap-2 rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rs-action">{contents}</button> : <span className={cn('min-w-0 items-center gap-2', step.state === 'current' ? 'hidden sm:flex' : 'flex')}>{contents}</span>}
        </li>
      })}
    </ol>
  </nav>
}
