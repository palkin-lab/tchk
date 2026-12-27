import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
const desktopWidths = [
  245, 260, 320, 340, 341, 356, 357, 390, 440, 441, 500, 620, 621, 675, 820,
  960,
]

function measure(chat) {
  const box = (selector) => chat.querySelector(selector).getBoundingClientRect()
  const who = box('.who'),
    tools = box('.chat-tools'),
    head = box('.island-head')
  const buttons = [...chat.querySelectorAll('.chat-tools button')].map((b) =>
    b.getBoundingClientRect(),
  )
  return {
    width: chat.clientWidth,
    gap: tools.left - who.right,
    right: head.right - tools.right,
    heightDiff: Math.abs(who.height - tools.height),
    topDiff: Math.abs(who.top - tools.top),
    round: buttons.length !== 1 || Math.abs(tools.width - tools.height) < 1,
    controls:
      buttons.length > 0 &&
      buttons.every(
        (r) =>
          r.left >= tools.left - 0.5 &&
          r.right <= tools.right + 0.5 &&
          Math.abs(r.width - r.height) < 1 &&
          r.width >= 27.5 &&
          Math.abs(r.top + r.height / 2 - tools.top - tools.height / 2) < 1,
      ),
  }
}

async function check(chat, phone, width) {
  const m = await chat.evaluate(measure)
  const detail = JSON.stringify(m)
  if (width) assert(Math.abs(m.width - width) < 1, detail)
  assert(m.gap >= 4 && m.right >= 4 && m.round && m.controls, detail)
  if (!phone) assert(m.heightDiff < 1 && m.topDiff < 1, detail)
}

try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const mode of ['single', 2, 6, 'phone']) {
        const phone = mode === 'phone'
        const count = typeof mode === 'number' ? mode : 1
        const page = await browser.newPage({
          locale: 'ru-RU',
          serviceWorkers: 'block',
          viewport: { width: phone ? 390 : 1360, height: 850 },
          isMobile: phone,
          hasTouch: phone,
        })
        const errors = []
        page.on('pageerror', (e) => errors.push(e.message))
        page.setDefaultTimeout(8000)
        await page.goto(
          'http://127.0.0.1:' + server.httpServer.address().port + '/chat/',
        )
        await page.evaluate((n) => {
          const keys = [
            'editor',
            'developer',
            'art',
            'budget',
            'research',
            'audio',
          ]
          for (const [k, v] of Object.entries({
            keys: keys.slice(0, n),
            active: 'editor',
            multi: n > 1,
            opened: 1,
          }))
            localStorage.setItem('tchk-demo:visitor:' + k, JSON.stringify(v))
        }, count)
        await page
          .getByRole('button', { name: 'Открыть демо', exact: true })
          .click()
        await page.locator('.workspace').waitFor()
        if (phone && !(await page.locator('.chat:visible .who').count()))
          await page
            .locator('.room:not(.panel-link)')
            .filter({ hasText: 'Редактор' })
            .first()
            .tap()
        const chats = page.locator('.chat:visible')
        await chats.first().locator('.who').waitFor()
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(420)
        assert.equal(await chats.count(), count)
        for (let i = 0; i < count; i++) await check(chats.nth(i), phone)
        const chat = chats.nth(count > 1 ? 1 : 0)
        // Isolate container-query breakpoints from the grid's own minimum width.
        for (const w of phone ? [320, 356, 390, 430] : desktopWidths) {
          if (phone) await page.setViewportSize({ width: w, height: 800 })
          else
            await chat.evaluate(
              (el, w) =>
                Object.assign(el.style, {
                  boxSizing: 'content-box',
                  width: w + 'px',
                  maxWidth: 'none',
                  minWidth: '0',
                }),
              w,
            )
          await page.evaluate(
            () =>
              new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(() => r())),
              ),
          )
          await check(chat, phone, phone ? undefined : w)
        }
        assert.deepEqual(errors, [])
        await page.close()
        console.log(engine.name(), mode, 'OK')
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
