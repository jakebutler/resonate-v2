import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { colorTokens, gallery } from '../gallery'
import DesignPage from '@/app/design/page'

// Frozen pre-UX-07b exceptions. Remove names as the gallery grows; never add.
const NOT_SHOWN_YET = [
  'command', 'dropdown-menu', 'dialog', 'drawer', 'sheet', 'popover', 'tabs', 'select',
  'switch', 'radio-group', 'scroll-area', 'separator', 'input-group', 'badge', 'card',
  'input', 'textarea', 'label', 'Modal', 'SlideOver', 'Toggle',
]
function missingEntries(ids: string[]) {
  return readdirSync(join(process.cwd(), 'components/ui')).filter(name => name.endsWith('.tsx'))
    .map(name => name.slice(0, -4)).filter(name => !ids.includes(name) && !NOT_SHOWN_YET.includes(name))
}
describe('UX-07b design gallery', () => {
  it('covers every UI file or names its frozen exception, and detects a removed entry', () => {
    expect(missingEntries(gallery.map(section => section.id))).toEqual([])
    for (const id of ['button', 'field', 'page-container', 'page-header', 'panel', 'list', 'notice', 'empty-state', 'stepper', 'status-pill']) {
      expect(missingEntries(gallery.filter(section => section.id !== id).map(section => section.id))).toContain(id)
    }
  })
  it('renders every registered section once, without using data queries', async () => {
    render(<DesignPage />)
    await waitFor(() => {
      for (const frame of document.querySelectorAll('iframe')) expect(frame.contentDocument?.querySelector('h1')).not.toBeNull()
    })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(new Set(gallery.map(section => section.id)).size).toBe(gallery.length)
    for (const section of gallery) {
      const region = document.getElementById(section.id)
      expect(region).toBeInTheDocument()
      expect(within(region!).getByRole('heading', { level: 2, name: section.title })).toBeVisible()
    }
  })
  it('shows every public Button appearance and size with all five states', () => {
    const buttonSection = gallery.find(section => section.id === 'button')!
    const { container } = render(<>{buttonSection.render()}</>)
    for (const variant of ['primary', 'secondary', 'ghost', 'danger', 'accent', 'default', 'outline', 'destructive', 'link']) {
      for (const state of ['rest', 'hover', 'focus', 'disabled', 'loading']) {
        const button = container.querySelector(`[data-variant="${variant}"][data-gallery-state="${state}"]`)
        expect(button).toBeInTheDocument()
        if (state === 'disabled' || state === 'loading') expect(button).toBeDisabled()
        if (state === 'loading') expect(button).toHaveAttribute('aria-busy', 'true')
      }
    }
    for (const size of ['xs', 'sm', 'md', 'lg', 'default', 'icon', 'icon-xs', 'icon-sm', 'icon-lg']) {
      expect(container.querySelector(`[data-size="${size}"]`)).toBeInTheDocument()
    }
  })
  it('documents every gallery id in DESIGN.md', () => {
    const docs = readFileSync(join(process.cwd(), 'DESIGN.md'), 'utf8')
    for (const section of gallery) expect(docs).toContain(section.id)
  })
  it('shows every colour token and its actual CSS value', () => {
    const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8')
    const colors = [...css.matchAll(/--rs-([\w-]+):\s*(#[\da-f]{6}|rgba\([^;]+\));/gi)]
    expect(colorTokens).toHaveLength(colors.length)
    for (const [name, value] of colorTokens) {
      expect(colors.find(match => match[1] === name)?.[2]).toBe(value)
    }
  })
  it('compiles the required action and mutually exclusive row type contracts', () => {
    const config = ts.readConfigFile(join(process.cwd(), 'tsconfig.json'), ts.sys.readFile)
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd())
    const program = ts.createProgram([
      join(process.cwd(), 'components/ui/__tests__/PublishingPrimitives.test.tsx'),
      join(process.cwd(), 'app/design/page.tsx'),
    ], { ...parsed.options, incremental: false, noEmit: true, types: ['node', 'vitest/globals', '@testing-library/jest-dom'] })
    const diagnostics = ts.getPreEmitDiagnostics(program)
    expect(diagnostics.map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))).toEqual([])
  }, 30000)
})
