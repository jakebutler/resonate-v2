import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Button, buttonVariants } from '../button'
import { Input } from '../input'
import { Textarea } from '../textarea'
import { Modal } from '../Modal'

const root = join(process.cwd(), 'components/ui')
function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? sources(join(directory, entry.name)) :
      entry.name.endsWith('.tsx') ? [join(directory, entry.name)] : [])
}

// This temporary primitive guard is carried forward by UX-09a.
describe('UX-07a token contract', () => {
  it('keeps every UI source on semantic colors and the type scale', () => {
    const violations = sources(root).filter(file => !file.includes('/__tests__/')).flatMap(file => {
      const source = readFileSync(file, 'utf8')
      const rules = [/#(?:[\da-f]{3,8})\b/i, /\b(?:rgba?|hsla?|oklch|oklab)\(/i,
        /(?:bg|text|border|ring|outline|fill|stroke|shadow|from|via|to)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:\b|\/)/,
        /--(?:ink-black|stormy-teal|papaya-whip|vivid-tangerine|brandy)\b/, /font-forum/,
        /\btext-(?:xs|sm|base|lg|xl|[2-9]xl|\[(?:[\d.]|length:|size:)[^\]]*\])/]
      return rules.filter(rule => rule.test(source)).map(rule => `${file}: ${rule}`)
    })
    expect(violations).toEqual([])
  })

  it('uses a shadow-free action button by default', () => {
    render(<Button>Continue</Button>)
    const button = screen.getByRole('button', { name: 'Continue' })
    expect(button).toHaveAttribute('data-variant', 'primary')
    expect(button).toHaveClass('bg-rs-action', 'text-rs-on-action', 'rounded-control', 'text-rs-md')
    expect(button.className).not.toMatch(/tangerine|shadow/)
  })

  it.each([['accent', 'primary'], ['default', 'primary'], ['outline', 'secondary'], ['destructive', 'danger']] as const)('keeps %s identical to %s', (alias, variant) => {
    expect(buttonVariants({ variant: alias })).toBe(buttonVariants({ variant }))
  })

  it.each([
    ['primary', 'bg-rs-action', 'text-rs-on-action', 'not-disabled:not-aria-disabled:hover:bg-rs-action-hover'],
    ['secondary', 'bg-rs-surface', 'text-rs-ink', 'not-disabled:not-aria-disabled:hover:bg-rs-sunken'],
    ['ghost', '', 'text-rs-ink', 'not-disabled:not-aria-disabled:hover:bg-rs-ink/5'],
    ['danger', 'bg-rs-danger-soft', 'text-rs-danger', 'border-rs-danger'],
    ['link', '', 'text-rs-action', 'not-disabled:not-aria-disabled:hover:underline'],
  ] as const)('binds %s to the tested contrast tokens', (variant, background, foreground, state) => {
    const classes = buttonVariants({ variant }).split(' ')
    expect(classes).toEqual(expect.arrayContaining([foreground, state, ...(background ? [background] : [])]))
    if (!background) expect(classes.some(value => value.startsWith('bg-') && value !== 'bg-clip-padding')).toBe(false)
  })

  it.each([['xs', 'h-6', 'text-rs-xs'], ['sm', 'h-7', 'text-rs-sm'], ['md', 'h-8', 'text-rs-md'], ['lg', 'h-9', 'text-rs-md']] as const)('preserves %s height and scaled type', (size, height, text) => {
    render(<Button size={size}>Sized</Button>)
    expect(screen.getByRole('button', { name: 'Sized' })).toHaveClass(height, text, 'rounded-control')
  })

  it.each(['dialog', 'drawer', 'sheet', 'popover', 'dropdown-menu', 'select'])('puts %s overlays on surface with overlay shadow', file => {
    const source = readFileSync(join(root, `${file}.tsx`), 'utf8')
    expect(source).toContain('bg-rs-surface')
    expect(source).toContain('shadow-overlay')
    expect(source).not.toContain('bg-background')
  })

  it.each(['primary', 'secondary', 'ghost', 'danger', 'accent', 'default', 'outline', 'destructive', 'link'] as const)('gives %s the same focus and disabled treatment', variant => {
    const classes = buttonVariants({ variant }).split(' ')
    expect(classes).toEqual(expect.arrayContaining(['focus-visible:outline-solid', 'focus-visible:outline-2', 'focus-visible:outline-offset-2', 'focus-visible:outline-rs-action', 'disabled:opacity-50']))
    expect(classes.filter(value => value.includes('hover:'))).toSatisfy((values: string[]) => values.every(value => value.includes('not-disabled:not-aria-disabled:hover:')))
  })

  it.each([[Input, 'textbox'], [Textarea, 'textbox']] as const)('puts inputs on surface with a strong line and action outline', (Control, role) => {
    render(<Control aria-label="Content" />)
    expect(screen.getByRole(role, { name: 'Content' })).toHaveClass('text-rs-lg', 'md:text-rs-md', 'bg-rs-surface', 'border-rs-line-strong', 'focus-visible:outline-solid', 'focus-visible:outline-2', 'focus-visible:outline-offset-2', 'focus-visible:outline-rs-action')
  })

  it('puts Modal on surface and titles in the sans type scale', () => {
    render(<Modal open onClose={() => {}} title="Details">Content</Modal>)
    expect(screen.getByRole('dialog')).toHaveClass('bg-rs-surface', 'shadow-overlay')
    expect(screen.getByRole('heading', { name: 'Details' })).toHaveClass('font-sans', 'text-rs-lg', 'font-semibold')
  })
})

const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8')
function color(name: string): number[] {
  const hex = css.match(new RegExp(`--rs-${name}:\\s*#([\\da-f]{6})`, 'i'))?.[1]
  if (!hex) throw new Error(`Missing token ${name}`)
  return [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16))
}
function luminance(rgb: number[]) {
  return rgb.map(channel => channel / 255).map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4).reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0)
}
describe('Button token contrast', () => {
  const pairs = [
    ['primary', 'on-action', 'action'], ['primary hover', 'on-action', 'action-hover'],
    ['secondary', 'ink', 'surface'], ['secondary hover', 'ink', 'sunken'],
    ['danger', 'danger', 'danger-soft'], ['danger hover', 'danger', 'danger-soft'],
    ...['surface', 'canvas', 'sunken'].flatMap(surface => [
      [`ghost on ${surface}`, 'ink', surface], [`ghost hover on ${surface}`, 'ink', surface],
      [`link on ${surface}`, 'action', surface], [`link hover on ${surface}`, 'action', surface],
    ]),
  ]
  it.each(pairs)('%s exceeds 4.5:1', (label, foreground, background) => {
    const rgb = color(background)
    // Ghost hover is the ink token at 5%, composited on its host surface.
    const bg = label.startsWith('ghost hover') ? rgb.map((channel, i) => channel * 0.95 + color('ink')[i] * 0.05) : rgb
    const [a, b] = [luminance(color(foreground)), luminance(bg)].sort((x, y) => y - x)
    expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(4.5)
  })
})
