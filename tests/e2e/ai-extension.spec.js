import { test, expect } from './fixtures.js'
import { dismissStorageDialog } from './helpers.js'

test('AI is absent from the default editor, including URL-based activation', async ({ page }) => {
  const loads = []
  page.on('request', r => { if (r.url().includes('/ext-ai/')) loads.push(r.url()) })
  await page.goto('/index.html?extensions=ext-ai')
  await page.waitForFunction(() => window.svgEditor?.isReady)
  expect(loads).toEqual([])
  await expect(page.locator('#ext-ai')).toHaveCount(0)
})

test('AI inserts editable shapes, sends only one shape and rejects invalid responses atomically', async ({ page }) => {
  await page.goto('/extensions/ext-ai/demo.html')
  await page.waitForFunction(() => window.svgEditor?.isReady)
  await dismissStorageDialog(page)
  const panel = page.locator('#ext-ai')
  const generate = panel.locator('#generate')
  const status = panel.locator('output')
  const requests = []
  let content = '<svg viewBox="0 0 100 100"><rect width="25" height="15" fill="#ddd"/><circle cx="70" cy="60" r="20" fill="#abc"/></svg>'
  await page.route('**/v1/chat/completions', async route => {
    requests.push(route.request().postDataJSON())
    await route.fulfill({ json: { choices: [{ message: { content } }] } })
  })
  await panel.locator('#base').fill(new URL('/v1', page.url()).href)
  await panel.locator('#model').fill('test')
  await panel.locator('#prompt').fill('draw an icon')
  await generate.click()
  await expect(status).toContainText('API key')
  expect(requests).toHaveLength(0)
  await panel.locator('#key').fill('test-only')
  await generate.click()
  const circle = page.locator('#svgcontent g.layer > g > circle')
  await expect(circle).toHaveAttribute('fill', '#abc')
  await circle.dblclick({ force: true })
  await circle.click({ force: true })
  content = '<circle cx="70" cy="60" r="20" fill="#123"/>'
  await panel.locator('#prompt').fill('make it blue')
  await panel.locator('#edit').click()
  await expect(circle).toHaveAttribute('fill', '#123')
  const sent = JSON.stringify(requests[1])
  expect(sent).toContain('<circle')
  expect(sent).not.toMatch(/<rect|svg_\d|test-only|draw an icon/)
  await page.locator('#tool_undo').click()
  await expect(circle).toHaveAttribute('fill', '#abc')
  const snapshot = () => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    return [c.getSvgContent().outerHTML, c.undoMgr.getUndoStackSize()]
  })
  const before = await snapshot()
  for (const body of ['invalid', '<image href="https://example.invalid/a"/>', '<rect width="20" height="10" fill="url(#ref)"/>']) {
    content = '<svg viewBox="0 0 100 100">' + body + '</svg>'
    await generate.click()
    await expect(status).toContainText('No changes')
    expect(await snapshot()).toEqual(before)
  }
  await page.locator('#tool_undo').click()
  await expect(circle).toHaveCount(0)
  await panel.locator('#base').fill('https://example.invalid/v1')
  await expect(panel.locator('#key')).toHaveValue('')
})
