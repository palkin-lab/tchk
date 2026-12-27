import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { preview } from 'vite'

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
        isMobile: true,
        hasTouch: true,
        viewport: { width: 390, height: 844 },
        serviceWorkers: 'block',
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.setDefaultTimeout(5500)
      await page.goto(
        'http://127.0.0.1:' + server.httpServer.address().port + '/chat/',
      )
      await page.evaluate(() => {
        localStorage.setItem('tchk-demo:visitor:opened', '1')
        localStorage.setItem('tchk-demo:visitor:multi', 'false')
      })
      await page
        .getByRole('button', { name: 'Открыть демо', exact: true })
        .click()
      const chat = page.locator('.chat[data-pane=editor]')
      const input = chat.locator('textarea').first()
      const feed = chat.locator('.feed')
      await input.waitFor()
      await feed
        .locator('article')
        .first()
        .evaluate((e) => (e.style.minHeight = '2000px'))
      await page.waitForTimeout(450)
      async function viewport(height, offset = 0, scale = 1) {
        await page.evaluate(
          ([height, offset, scale]) => {
            Object.defineProperties(visualViewport, {
              height: { value: height, configurable: true },
              offsetTop: { value: offset, configurable: true },
              scale: { value: scale, configurable: true },
            })
            visualViewport.dispatchEvent(new Event('resize'))
            visualViewport.dispatchEvent(new Event('scroll'))
          },
          [height, offset, scale],
        )
        await page.waitForTimeout(390)
      }
      const check = async (bottom, history = false) => {
        const info = await chat.evaluate((e) => {
          const p = e.querySelector('.feed')
          return {
            dock: e.querySelector('.chat-dock').getBoundingClientRect().bottom,
            gap: p.scrollHeight - p.scrollTop - p.clientHeight,
            top: p.scrollTop,
          }
        })
        assert(Math.abs(info.dock - bottom) < 2, JSON.stringify(info))
        assert(
          history ? Math.abs(info.top - 305) < 2 : Math.abs(info.gap) < 2,
          JSON.stringify(info),
        )
      }
      await check(844)
      await input.focus()
      await viewport(489, 34)
      await input.fill('Строка текста '.repeat(110))
      await page.waitForTimeout(360)
      await check(523)
      const button = chat.locator('.primary[data-ready=true]')
      const icon = await button.locator('.send-plane').evaluate((e) => {
        const css = getComputedStyle(e)
        return [
          css.rotate,
          css.fill,
          css.width,
          css.opacity,
          getComputedStyle(e.closest('button')).backgroundColor,
        ]
      })
      assert.deepEqual(icon, ['45deg', 'none', '22px', '1', 'rgba(0, 0, 0, 0)'])
      await input.fill('')
      await viewport(489, 0)
      await check(489)
      await input.blur()
      await viewport(844)
      await check(844)
      await feed.evaluate((p) => (p.scrollTop = 305))
      await page.waitForTimeout(260)
      await viewport(490)
      await check(490, true)
      await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
      await viewport(350, 0, 1.6)
      await check(490, true)
      await viewport(844)
      await check(844, true)
      assert.deepEqual(errors, [])
      console.log(
        engine.name(),
        'PASS viewport, input, delete, history, zoom, resume and send icon',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
