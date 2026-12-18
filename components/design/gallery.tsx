'use client'

import { useState, type ComponentProps, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageContainer } from '@/components/ui/page-container'
import { PageHeader } from '@/components/ui/page-header'
import { Panel } from '@/components/ui/panel'
import { List, ListRow } from '@/components/ui/list'
import { Notice } from '@/components/ui/notice'
import { EmptyState } from '@/components/ui/empty-state'
import { Stepper, type Step } from '@/components/ui/stepper'
import { StatusPill } from '@/components/ui/status-pill'
import { FormField } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ReviewText, ScheduleReviewPanel } from "@/components/publishing/ScheduleReview";
import { PreviewFrame } from './preview-frame'

export const colorTokens = [
  ['canvas', '#f7f7f4'], ['surface', '#ffffff'], ['sunken', '#efefe9'],
  ['ink', '#111827'], ['ink-muted', '#4b5563'], ['ink-subtle', '#646b79'],
  ['line', 'rgba(17,24,39,.12)'], ['line-strong', 'rgba(17,24,39,.22)'],
  ['action', '#15616d'], ['action-hover', '#104d56'], ['action-soft', '#e4f0f1'], ['on-action', '#ffffff'],
  ['attention', '#8a4b00'], ['attention-soft', '#fff3e2'], ['attention-mark', '#e06c00'],
  ['danger', '#a32318'], ['danger-soft', '#fdeeec'], ['success', '#17663a'], ['success-soft', '#e7f4ea'],
  ['yours', '#4a3a8c'], ['yours-soft', '#ece9f7'],
] as const

const longText = 'A careful plan for sharing what the Willow team learned while making its community garden easier to care for throughout the year'
const exampleSteps: Step[] = [
  { id: 'basics', label: 'Basics', state: 'done' },
  { id: 'outline', label: 'Outline', state: 'current' },
  { id: 'sources', label: 'Sources', state: 'upcoming' },
  { id: 'voice', label: 'Voice', state: 'upcoming' },
  { id: 'drafts', label: 'Drafts', state: 'upcoming' },
]

function StepperExamples() {
  const [selected, setSelected] = useState('No earlier step selected.')
  return <div className="space-y-5">
    <Stepper steps={exampleSteps} onSelect={id => setSelected(`Selected ${id}.`)} aria-label="Interactive series steps" />
    <p className="text-rs-sm text-rs-ink-muted" aria-live="polite">{selected}</p>
    <p className="text-rs-sm text-rs-ink-muted">Completed steps can also be shown without an action.</p>
    <Stepper steps={exampleSteps} aria-label="Read-only series steps" />
    <Stepper steps={exampleSteps.map(step => step.id === 'outline' ? { ...step, label: longText } : step)} aria-label="Long step names" />
  </div>
}

function ListExamples() {
  const [selected, setSelected] = useState(false)
  return <div className="space-y-4">
    <List header={<span>Post · Publication date</span>}>
      <ListRow title="Read the Willow outline" secondary="Five parts about a community garden" leading={<span aria-hidden="true">1</span>} trailing="Tomorrow" href="#empty-state" />
      <ListRow title={longText} secondary="A plain row has no action." />
      <ListRow title="Choose a post" secondary={selected ? 'Post selected.' : 'This whole row is a button.'} onSelect={() => setSelected(true)} />
    </List>
    <List><ListRow title="A list without a column header" /></List>
  </div>
}

const buttonVariants: NonNullable<ComponentProps<typeof Button>['variant']>[] = ['primary', 'secondary', 'ghost', 'danger', 'accent', 'default', 'outline', 'destructive', 'link']
const buttonSizes: NonNullable<ComponentProps<typeof Button>['size']>[] = ['xs', 'sm', 'md', 'lg', 'default', 'icon', 'icon-xs', 'icon-sm', 'icon-lg']
const buttonStates = ['rest', 'hover', 'focus', 'disabled', 'loading'] as const
function Buttons() {
  return <div className="space-y-6">
    <p className="text-rs-sm text-rs-ink-muted">Each appearance is shown at rest, on hover, with keyboard focus, disabled and while loading. Hover and focus examples keep their appearance for comparison.</p>
    {buttonVariants.map(variant => <div key={variant} className="space-y-2"><h3 className="text-rs-md font-medium">{variant}</h3><div className="flex flex-wrap gap-3">
      {buttonStates.map(state => <div key={state} className="space-y-1"><p className="text-rs-xs text-rs-ink-muted">{state}</p><Button variant={variant} data-gallery-state={state} disabled={state === 'disabled'} loading={state === 'loading'}
        className={state === 'focus' ? 'outline-2 outline-offset-2 outline-rs-action' : state === 'hover' ? variant === 'primary' || variant === 'accent' || variant === 'default' ? 'bg-rs-action-hover' : variant === 'secondary' || variant === 'outline' ? 'bg-rs-sunken' : variant === 'ghost' ? 'bg-rs-ink/5' : variant === 'link' ? 'underline' : undefined : undefined}>Continue</Button></div>)}
    </div></div>)}
    <h3 className="text-rs-md font-medium">Sizes</h3>
    <div className="flex flex-wrap items-end gap-4">{buttonSizes.map(size => <div key={size} className="space-y-2"><p className="text-rs-xs text-rs-ink-muted">{size}</p><Button size={size} aria-label={size.startsWith('icon') ? `Add post (${size})` : undefined}>{size.startsWith('icon') ? <Plus aria-hidden="true" /> : 'Add post'}</Button></div>)}</div>
  </div>
}

export type GallerySection = { id: string; title: string; render: () => ReactNode }
// Register each new part here; the route itself never needs another section.
export const gallery: GallerySection[] = [
  { id: 'stepper', title: 'Stepper', render: () => <StepperExamples /> },
  { id: 'list', title: 'List', render: () => <ListExamples /> },
  { id: 'empty-state', title: 'EmptyState', render: () => <div className="space-y-4">
    <EmptyState title="No posts yet" body="Share the first lesson from the Willow community garden." action={<Button>Create your first post</Button>} />
    <EmptyState title={longText} body="There is room for a longer explanation and another way to begin." action={<Button>Start a series</Button>} secondaryAction={<Button variant="secondary">Write one post</Button>} />
  </div> },
  { id: 'color-tokens', title: 'Colour tokens', render: () => <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">{colorTokens.map(([name, value]) => <div key={name} className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="size-10 shrink-0 rounded-control border border-rs-line" style={{ backgroundColor: `var(--rs-${name})` }} /><div className="min-w-0 break-words"><p className="text-rs-sm font-medium">--rs-{name}</p><p className="text-rs-xs text-rs-ink-muted">{value}</p></div></div>)}</div> },
  { id: 'type-scale', title: 'Type scale', render: () => <div className="space-y-3">{[
    ['xs', '12px / 16px', 'text-rs-xs'], ['sm', '13px / 18px', 'text-rs-sm'], ['md', '14px / 20px', 'text-rs-md'],
    ['lg', '16px / 24px', 'text-rs-lg'], ['xl', '20px / 28px', 'text-rs-xl'], ['2xl', '24px / 32px', 'text-rs-2xl'],
  ].map(([name, size, classes]) => <p key={name} className={`${classes} break-words`}>rs-{name} · {size} · A growing garden</p>)}</div> },
  { id: 'radii', title: 'Radii', render: () => <div className="flex flex-wrap gap-4"><div className="rounded-control border border-rs-line bg-rs-sunken p-4">Control · 8px</div><div className="rounded-panel border border-rs-line bg-rs-sunken p-4">Panel · 12px</div></div> },
  { id: 'button', title: 'Button', render: () => <Buttons /> },
  { id: 'page-container', title: 'PageContainer', render: () => <div className="space-y-4"><p className="text-rs-sm text-rs-ink-muted">Default width, then narrow width for setup and forms.</p><PageContainer><p>{longText}</p></PageContainer><PageContainer width="narrow"><p>A quiet frame for one task.</p></PageContainer></div> },
  { id: 'page-header', title: 'PageHeader', render: () => <div className="space-y-4">
    <PreviewFrame title="Page header with title only" height={110}><PageContainer><PageHeader title="Posts" /></PageContainer></PreviewFrame>
    <PreviewFrame title="Page header with all optional parts" height={190}><PageContainer><PageHeader title="Willow garden" description="Five lessons, shared one at a time." back={{ href: '#', label: 'Back to series' }} actions={<Button>Continue</Button>} /></PageContainer></PreviewFrame>
    <p className="text-rs-sm text-rs-ink-muted">390px example · long title and actions below it.</p>
    <PreviewFrame title="390px page header" phone height={430}><PageContainer><PageHeader title={longText} description="A longer description wraps within the page." actions={<><Button>Continue</Button><Button variant="secondary">Save and leave</Button></>} /></PageContainer></PreviewFrame>
  </div> },
  { id: 'schedule-review', title: 'Scheduling', render: () => <ScheduleReviewPanel autoFocus={false} footer={<><Button>Confirm and schedule</Button><Button variant="secondary">Cancel</Button></>}><ReviewText preview={{ text: 'One shared note makes the next trip easier. 🌱\n\n#Together', firstComment: 'A little more about our work together.', accountLabel: 'Willow team', date: '2035-01-23', time: '09:00', timezone: 'America/Los_Angeles' }} /></ScheduleReviewPanel> },
  { id: 'panel', title: 'Panel', render: () => <div className="space-y-4"><Panel title="Surface panel" actions={<Button variant="ghost">Edit</Button>} footer="Saved just now">A panel with a title, an action and a footer.</Panel><Panel tone="sunken" title={longText}>A sunken panel for supporting details.</Panel><Panel>A panel without a title or footer.</Panel></div> },
  { id: 'notice', title: 'Notice', render: () => <div className="space-y-4">
    <Notice>Your outline is ready to review.</Notice>
    <Notice tone="attention" title="Choose an account" action={<Button variant="secondary">Choose account</Button>}>Add an account before scheduling this post.</Notice>
    <Notice tone="danger" title="The post could not be saved" action={<Button variant="secondary">Try again</Button>}>{longText}. Your writing is still here.</Notice>
    <Notice tone="success" title="Post saved">You can return to it whenever you are ready.</Notice>
  </div> },
  { id: 'status-pill', title: 'StatusPill', render: () => <div className="flex flex-wrap items-start gap-3">{([
    ['neutral', 'Draft'], ['action', 'Scheduled'], ['success', 'Published'], ['attention', 'Needs attention'], ['danger', 'Could not publish'], ['yours', 'You post'],
  ] as const).map(([tone, word]) => <StatusPill key={tone} tone={tone}>{word}</StatusPill>)}<StatusPill>{longText}</StatusPill></div> },
  { id: 'field', title: 'FormField', render: () => <div className="max-w-xl space-y-5"><FormField label="Series name"><Input placeholder="Willow garden" /></FormField><FormField label="Post title" hint="A short title helps you find the post."><Input defaultValue="A place to begin" /></FormField><FormField label="Account name" hint="The name you use for this account." error="Enter an account name."><Input /></FormField><FormField label={longText} hint="This field is disabled."><Input disabled defaultValue="Willow" /></FormField></div> },
]

export function DesignGallery() {
  return <div className="space-y-6">{gallery.map(section => <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`} className="min-w-0 scroll-mt-6"><Panel title={section.title}>
    <div id={`${section.id}-heading`} className="sr-only">{section.title} examples</div>
    {section.render()}
  </Panel></section>)}</div>
}
