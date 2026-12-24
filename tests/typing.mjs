import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'

const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const mobile of [false, true]) {
        const page = await browser.newPage({
          locale: 'ru-RU', hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block',
          viewport: mobile ? { width: 393, height: 852 } : { width: 1920, height: 992 },
        })
        page.setDefaultTimeout(12000)
        const errors = []
        page.on('pageerror', (e) => errors.push(e.message))
        await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/chat/')
        await page.getByRole('button', { name: 'Открыть демо', exact: true }).click()
        await page.locator('.workspace').waitFor()
        if (mobile) await page.locator('.room:not(.panel-link)').filter({ hasText: 'Редактор' }).first().tap()
        else {
          await page.locator('.chat:visible').nth(1).waitFor()
        }
        const root = page.locator('.chat[data-pane=editor]')
        const editor = root.locator('textarea:not([inert])')
        await editor.click()
        await page.waitForTimeout(500)
        const glass = () => root.evaluate((r) => {
          const filter = (sel, pseudo) => {
            const css = getComputedStyle(r.querySelector(sel), pseudo)
            return (css.backdropFilter || css.webkitBackdropFilter).includes('blur')
          }
          return [filter('textarea:not([inert])'), filter('.clip-island'), filter('.chat-dock', '::before')]
        })
        assert.deepEqual(await glass(), [true, true, true])
        // The mobile layout can settle on its first measurement. Track subsequent
        // keystrokes after the field has its final width and the font has loaded.
        await editor.pressSequentially('Test')
        await editor.fill('')
        const phrase = mobile ? 'Первая строка' : 'Проверяю, как быстро текст появляется в окне чата'
        await page.keyboard.insertText(phrase[0])
        await page.evaluate(() => document.fonts.ready)
        await editor.evaluate(e => {
          window.probes = 0
          new MutationObserver(ms => {
            for (const m of ms) for (const n of m.addedNodes)
              if (n.tagName === 'TEXTAREA') window.probes++
          }).observe(e.parentElement, { childList: true })
        })
        for (const char of phrase.slice(1)) await page.keyboard.insertText(char)
        await page.keyboard.insertText('а')
        await editor.press('Backspace')
        assert.equal(await editor.inputValue(), phrase)
        assert.equal(await editor.textContent(), '')
        assert.equal(await page.evaluate(() => window.probes), 0)
        assert.deepEqual(await glass(), [true, false, false])
        await editor.evaluate(e => e.setSelectionRange(0, 1))
        await page.keyboard.insertText('п')
        const draft = 'п' + phrase.slice(1)
        assert.equal(await editor.inputValue(), draft)
        assert(await page.evaluate(value => Object.keys(localStorage).some(
          k => k.endsWith(':draft') && localStorage.getItem(k) === value), draft))
        if (!mobile) assert.equal(await page.locator('.chat:visible textarea:not([inert])').nth(1).inputValue(), '')
        const feed = root.locator('.feed')
        await feed.evaluate(e => { e.querySelector('.stream').style.minHeight = '3500px' })
        await page.waitForTimeout(250)
        await feed.evaluate(e => { e.scrollTop = e.scrollHeight - e.clientHeight - 250 })
        await root.locator('[data-slot="scroll-area"][data-overflow-y-end]').waitFor()
        assert.deepEqual(await glass(), [true, true, true])
        await feed.evaluate(e => { e.scrollTop = e.scrollHeight })
        await root.locator('[data-slot="scroll-area"]:not([data-overflow-y-end])').waitFor()
        assert.deepEqual(await glass(), [true, false, false])
        await editor.fill('Один\nДва\nТри')
        await page.waitForFunction(([e,h]) => e.offsetHeight === h && !e.style.overflowY, [await editor.elementHandle(), 92])
        await editor.fill('Один')
        await page.waitForFunction(([e,h]) => e.offsetHeight === h && !e.style.overflowY, [await editor.elementHandle(), 48])
        await editor.fill('')
        assert.deepEqual(await glass(), [true, true, true])
        assert.deepEqual(errors, [])
        await page.close()
        console.log('PASS', engine.name(), mobile ? 'phone' : 'panel')
      }
    } finally { await browser.close() }
  }
} finally { await server.close() }
