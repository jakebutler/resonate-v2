import { expect, test, type Locator } from '@playwright/test'

async function expectFocusMark(target: Locator) {
  await expect(target).toBeFocused()
  await target.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
  const outline = await target.evaluate(element => {
    const style = getComputedStyle(element)
    return { width: style.outlineWidth, style: style.outlineStyle, color: style.outlineColor }
  })
  expect(parseFloat(outline.width)).toBeGreaterThanOrEqual(2)
  expect(outline.style).toBe('solid')
  expect(outline.color).toBe('rgb(21, 97, 109)')
}

for (const width of [1360, 390]) {
  test(`UX-07b gallery is complete and fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/design')
    await expect(page.getByRole('heading', { name: 'Design', exact: true })).toBeVisible()
    const sections = page.locator('main section[id]')
    await expect(sections).toHaveCount(14)
    await expect(page.locator('#schedule-review').getByRole('button', { name: 'Confirm and schedule' })).toBeVisible()
    for (const section of await sections.all()) {
      const heading = section.getByRole('heading', { level: 2 }).first()
      await heading.scrollIntoViewIfNeeded()
      await expect(heading).toBeVisible()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const stepper = page.getByRole('navigation', { name: 'Interactive series steps' })
    if (width === 390) {
      await expect(stepper.getByText('Step 2 of 5 · Outline')).toBeVisible()
      await expect(stepper.getByRole('button', { includeHidden: true })).toBeHidden()
    } else {
      await expect(stepper.getByRole('list')).toBeVisible()
      await expect(stepper.getByText('Step 2 of 5 · Outline')).toBeHidden()
    }
    const phoneHeader = page.frameLocator('iframe[title="390px page header"]')
    await expect(phoneHeader.getByRole('heading', { level: 1 })).toBeVisible()
    await page.screenshot({ path: `test-results/design-gallery-${width}.png`, fullPage: true })
  })
}

test('UX-07b keyboard reaches a done step, a list row and the empty action in order with visible focus', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto('/design')
  const done = page.getByRole('navigation', { name: 'Interactive series steps' }).getByRole('button', { name: 'Completed: Basics' })
  const row = page.getByRole('link', { name: 'Read the Willow outline', exact: true })
  const emptyAction = page.getByRole('button', { name: 'Create your first post', exact: true })
  // Other shell controls may precede the page. Walk the actual tab sequence.
  for (const target of [done, row, emptyAction]) {
    let reached = false
    for (let attempt = 0; attempt < 40; attempt++) {
      await page.keyboard.press('Tab')
      if (await target.evaluate(element => element === document.activeElement)) { reached = true; break }
    }
    expect(reached).toBe(true)
    await expectFocusMark(target)
  }
})
