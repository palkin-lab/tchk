import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({
        locale: 'ru-RU',
        viewport: { width: 1200, height: 800 },
        serviceWorkers: 'block',
        colorScheme: 'light',
      })
      page.setDefaultTimeout(12000)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(
        'http://127.0.0.1:' + server.httpServer.address().port + '/chat/',
      )
      await page
        .getByRole('button', { name: 'Открыть демо', exact: true })
        .click()
      await page.locator('.workspace').waitFor()
      const root = page.locator('.chat[data-pane=editor]')
      const editor = root.locator('textarea:not([inert])')
      await editor.waitFor()
      await page.waitForTimeout(450)
      const url =
        'https://example.org/' + 'some-long-path/'.repeat(15) + 'changelog.md'
      await editor.fill(
        '[История изменений](' + url + ') и https://example.org/',
      )
      await editor.press('Enter')
      const links = root.locator('article.mine .md').last().locator('a')
      await links.first().waitFor({ timeout: 4000 })
      await page.waitForTimeout(650)
      const hint = root.locator('.link-hint')
      const rect = await editor.boundingBox()
      await links.first().hover()
      await hint.waitFor()
      await page.waitForTimeout(320)
      assert.match(
        await hint.textContent(),
        /^https:\/\/example\.org\/.*….*changelog\.md$/,
      )
      assert.equal(await links.first().getAttribute('href'), url)
      assert.deepEqual(await editor.boundingBox(), rect)
      assert.equal(
        await hint.evaluate((e) => getComputedStyle(e).pointerEvents),
        'none',
      )
      await links.last().hover()
      assert.equal(await hint.textContent(), 'https://example.org/')
      await page.keyboard.press('Escape')
      await hint.waitFor({ state: 'hidden' })
      await page.mouse.move(1, 1)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await links.first().focus()
      await hint.waitFor({ timeout: 2000 })
      assert.equal(await hint.evaluate((e) => e.getAnimations().length), 0)
      await editor.focus()
      await hint.waitFor({ state: 'hidden' })
      assert.deepEqual(errors, [])
      console.log(engine.name(), 'PASS')
      await page.close()
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
