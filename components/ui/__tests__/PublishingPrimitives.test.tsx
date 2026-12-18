import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { PageContainer } from '../page-container'
import { PageHeader } from '../page-header'
import { Panel } from '../panel'
import { List, ListRow } from '../list'
import { Notice } from '../notice'
import { EmptyState } from '../empty-state'
import { Stepper } from '../stepper'
import { StatusPill } from '../status-pill'
import { FormField } from '../field'
import { Input } from '../input'

// These assertions are also compiled by DesignGallery.test.tsx.
function typeContracts() {
  // @ts-expect-error Every empty state needs an action.
  const empty = <EmptyState title="No posts" body="Start a post." />
  // @ts-expect-error Headers have no label above the title.
  const label = <PageHeader title="Posts" label="Publishing" />
  // @ts-expect-error Headers have no icon prop.
  const icon = <PageHeader title="Posts" icon="star" />
  // @ts-expect-error A row must have just one interactive target.
  const row = <ListRow title="Post" href="/posts" onSelect={() => {}} />
  return [empty, label, icon, row]
}
void typeContracts

describe('UX-07b publishing primitives', () => {
  it.each(['default', 'narrow'] as const)('frames %s pages with canvas, centered width and responsive padding', width => {
    render(<PageContainer width={width} data-testid="frame">Content</PageContainer>)
    expect(screen.getByTestId('frame')).toHaveClass('bg-rs-canvas', 'px-4', 'sm:px-6')
    expect(screen.getByText('Content')).toHaveClass('mx-auto', width === 'narrow' ? 'max-w-2xl' : 'max-w-6xl')
  })

  it('gives the page one h1, optional description, back link and wrapping actions', () => {
    render(<PageHeader title="Series" description="Plan your next posts." back={{ href: '/posts', label: 'Back to posts' }} actions={<button>New series</button>} />)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1 })).toHaveClass('text-rs-2xl')
    expect(screen.getByRole('link', { name: 'Back to posts' })).toHaveAttribute('href', '/posts')
    expect(screen.getByText('Plan your next posts.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'New series' }).parentElement).toHaveClass('flex-wrap')
  })

  it.each(['surface', 'sunken'] as const)('renders %s panels with h2, actions and footer', tone => {
    render(<Panel tone={tone} title="Posts" actions={<button>Edit</button>} footer="Saved" data-testid="panel">Your drafts</Panel>)
    expect(screen.getByTestId('panel')).toHaveClass(`bg-rs-${tone}`, 'border-rs-line', 'rounded-panel')
    expect(screen.getByRole('heading', { level: 2, name: 'Posts' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible()
    expect(screen.getByText('Saved').tagName).toBe('FOOTER')
  })

  it('renders semantic list rows with one named target, plain rows and a column header', () => {
    const select = vi.fn()
    render(<List header={<span>Title · Date</span>}>
      <ListRow title="Read the outline" secondary="Five parts" leading={<span>1</span>} trailing={<span>Tomorrow</span>} href="/series/outline" />
      <ListRow title="Choose this post" onSelect={select} />
      <ListRow title="Plain post" secondary="No action yet" />
    </List>)
    const list = screen.getByRole('list')
    expect(within(list).getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByText('Title · Date').closest('li')).toHaveClass('bg-rs-sunken')
    const link = screen.getByRole('link', { name: /^Read the outline$/ })
    expect(link).toHaveAccessibleDescription('Five parts Tomorrow')
    expect(link).toHaveAttribute('href', '/series/outline')
    expect(link).toHaveClass('focus-visible:outline-2', 'focus-visible:outline-rs-action')
    expect(within(link).getByText('Five parts')).toBeVisible()
    expect(screen.getAllByRole('link')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Choose this post' }))
    expect(select).toHaveBeenCalledOnce()
    expect(screen.getByText('Plain post').closest('li')).not.toContainElement(screen.getByRole('button'))
  })

  it.each(['info', 'attention', 'danger', 'success'] as const)('renders %s notices with an icon, content and the correct live role', tone => {
    render(<Notice tone={tone} title="Check this" action={<button>Review</button>}>Your next step.</Notice>)
    const notice = screen.getByRole(tone === 'danger' ? 'alert' : 'status')
    expect(notice).toHaveAttribute('data-tone', tone)
    expect(notice.querySelector('svg')).toHaveAttribute('data-notice-icon', tone)
    expect(notice.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(notice).toHaveTextContent('Check this')
    expect(within(notice).getByRole('button', { name: 'Review' })).toBeVisible()
    expect(within(notice).queryByRole('button', { name: /dismiss|close/i })).toBeNull()
  })

  it('requires an empty-state action and supports a secondary action', () => {
    render(<EmptyState title="No posts yet" body="Write your first post." action={<button>Create post</button>} secondaryAction={<a href="/series">Start a series</a>} />)
    expect(screen.getByRole('heading', { name: 'No posts yet' })).toBeVisible()
    expect(screen.getByText('Write your first post.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Create post' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Start a series' })).toBeVisible()
  })

  const steps: ComponentProps<typeof Stepper>['steps'] = [
    { id: 'basics', label: 'Basics', state: 'done' },
    { id: 'outline', label: 'Outline', state: 'current' },
    { id: 'drafts', label: 'Drafts', state: 'upcoming' },
  ]
  it('names the step navigation, marks one current step and only allows done steps to be selected', () => {
    const select = vi.fn()
    render(<Stepper steps={steps} onSelect={select} aria-label="Series setup" />)
    const nav = screen.getByRole('navigation', { name: 'Series setup' })
    expect(within(nav).getByRole('list').tagName).toBe('OL')
    expect(nav.querySelectorAll('[aria-current="step"]')).toHaveLength(1)
    expect(nav.querySelector('[aria-current="step"]')).toHaveTextContent('Outline')
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    fireEvent.click(within(nav).getByRole('button', { name: /Basics/ }))
    expect(select).toHaveBeenCalledWith('basics')
    expect(screen.getByText('Step 2 of 3 · Outline')).toHaveClass('sm:hidden')
    expect(screen.getByText('Drafts').closest('button')).toBeNull()
    expect(screen.getByText('Basics').parentElement).toHaveTextContent('Completed')
  })
  it('keeps completed steps static without onSelect', () => {
    render(<Stepper steps={steps} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each(['neutral', 'action', 'success', 'attention', 'danger', 'yours'] as const)('shows a dot and text for %s status pills', tone => {
    render(<StatusPill tone={tone}>A clear status</StatusPill>)
    const pill = screen.getByText('A clear status')
    expect(pill).toHaveAttribute('data-tone', tone)
    expect(pill.querySelector('[data-slot="status-dot"]')).toHaveAttribute('aria-hidden', 'true')
  })

  it('associates generated ids, label, hint and error with the one control', () => {
    render(<FormField label="Series name" hint="Choose a short name." error="A name is required."><Input /></FormField>)
    const input = screen.getByRole('textbox', { name: 'Series name' })
    expect(input.id).not.toBe('')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('Choose a short name. A name is required.')
    expect(screen.getByText('Series name')).toHaveAttribute('for', input.id)
  })
  it('preserves supplied control ids and descriptions and clears errors on rerender', () => {
    const { rerender } = render(<><p id="extra">Existing help.</p><FormField label="Name" hint="A hint."><Input id="name" aria-describedby="extra" /></FormField></>)
    const input = screen.getByLabelText('Name')
    expect(input).toHaveAttribute('id', 'name')
    expect(input).toHaveAccessibleDescription('Existing help. A hint.')
    expect(input).not.toHaveAttribute('aria-invalid')
    rerender(<FormField label="Name"><Input id="name" /></FormField>)
    expect(screen.getByLabelText('Name')).not.toHaveAttribute('aria-describedby')
  })
})

const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8')
function luminance(name: string) {
  const value = css.match(new RegExp(`--rs-${name}:\\s*#([\\da-f]{6})`, 'i'))?.[1]
  if (!value) throw new Error(`Missing color ${name}`)
  return [0, 2, 4].map(offset => parseInt(value.slice(offset, offset + 2), 16) / 255)
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0)
}
describe('Notice and StatusPill contrast', () => {
  it.each([
    ['info', 'action', 'action-soft'], ['attention', 'attention', 'attention-soft'],
    ['danger', 'danger', 'danger-soft'], ['success', 'success', 'success-soft'],
    ['neutral', 'ink-muted', 'sunken'], ['action', 'action-hover', 'action-soft'], ['yours', 'yours', 'yours-soft'],
  ])('%s text exceeds 4.5:1 and is bound to those tokens', (tone, foreground, background) => {
    const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
    expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5)
    const isNotice = ['info', 'attention', 'danger', 'success'].includes(tone)
    if (isNotice) {
      const { unmount } = render(<Notice tone={tone as ComponentProps<typeof Notice>['tone']}>Notice</Notice>)
      expect(screen.getByText('Notice').closest('[data-tone]')).toHaveClass(`text-rs-${foreground}`, `bg-rs-${background}`)
      unmount()
    }
    if (tone !== 'info') {
      render(<StatusPill tone={tone as ComponentProps<typeof StatusPill>['tone']}>Status</StatusPill>)
      expect(screen.getByText('Status')).toHaveClass(`text-rs-${foreground}`, `bg-rs-${background}`)
    }
  })
})
