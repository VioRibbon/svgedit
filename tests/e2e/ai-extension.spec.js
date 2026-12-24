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
  const original = 'M58 40 Q55 18 40 12 Q54 10 65 25 Q77 10 90 12 Q75 22 72 40 Z'
  const edited = 'M58 40 Q53 31 31 10 Q57 17 65 30 Q78 17 98 10 Q76 29 72 40 Z'
  let content = `<svg viewBox="0 0 100 100"><rect x="20" y="39" width="52" height="38" fill="#ddd"/><path d="${original}" fill="#abc"/></svg>`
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
  const group = page.locator('#svgcontent g.layer > g')
  const tail = group.locator('path')
  await expect(tail).toHaveAttribute('d', original)
  const body = () => group.locator('rect').evaluate(el => el.outerHTML)
  const untouched = await body()
  const box = await tail.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height * 0.8
  await page.mouse.dblclick(x, y)
  await page.mouse.click(x, y)
  content = `<path d="${edited}" fill="#123"/>`
  await panel.locator('#prompt').fill('widen the tail and change its color')
  await panel.locator('#edit').click()
  await expect(tail).toHaveAttribute('fill', '#123')
  await expect(tail).toHaveAttribute('d', edited)
  expect(await body()).toEqual(untouched)
  const sent = JSON.stringify(requests[1])
  expect(sent).toContain('<path')
  expect(sent).not.toMatch(/<rect|svg_\d|test-only|draw an icon/)
  await page.locator('#tool_undo').click()
  await expect(tail).toHaveAttribute('fill', '#abc')
  await expect(tail).toHaveAttribute('d', original)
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
  await expect(group).toHaveCount(0)
  await panel.locator('#base').fill('https://example.invalid/v1')
  await expect(panel.locator('#key')).toHaveValue('')
})
