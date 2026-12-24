import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'

// Sample the same instant in every animation, independent of frame rate.
async function checkMotion(page) {
  const geometry = await page.evaluate(() => {
    const sidebar = document.querySelector('aside')
    const card = document.querySelector('.chat:not([hidden])')
    const x = () => card.getBoundingClientRect().left
    const move = (hide) => {
      document.querySelector(hide ? 'aside .sidebar-actions button:last-child'
        : '.right button[title="Показать список чатов"]').click()
      const effects = document.getAnimations().filter(a => a.id === 'sidebar-slide')
      if (!effects.length) throw new Error('Missing sidebar transition')
      const start = x()
      for (const a of effects) {
        a.pause()
        a.currentTime = Number(a.effect.getTiming().duration) * 0.45
      }
      return { start, mid: x() }
    }
    const left = x()
    const hide = move(true)
    const reopen = move(false)
    const close = move(true)
    for (const a of document.getAnimations())
      if (a.id === 'sidebar-slide') a.finish()
    return { left, hide, reopen, close, end: x(), inert: sidebar.inert }
  })
  const { left, hide, reopen, close, end, inert } = geometry
  assert.ok(inert && Math.abs(hide.start - left) < 1)
  assert.ok(end < close.mid && close.mid < close.start)
  assert.ok(end < hide.mid && hide.mid < left)
  assert.ok(Math.abs(reopen.start - hide.mid) < 1)
  assert.ok(hide.mid < reopen.mid && reopen.mid < left)
  assert.ok(Math.abs(close.start - reopen.mid) < 1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Показать список чатов' }).click()
  await page.locator('aside .contacts').waitFor()
  assert.equal(await page.evaluate(() =>
    document.getAnimations().some(a => a.id === 'sidebar-slide')), false)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
}

const server = await preview({ base: '/chat/', preview: { host: '127.0.0.1', port: 0 } })
const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/chat/'
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const [width, format] of [[1280, 'h24'], [1280, 'h12'], [393, 'h12'], [320, 'h24']]) {
        const p = await browser.newPage({
          locale: 'ru-RU', viewport: { width, height: 640 },
          isMobile: width < 700, hasTouch: width < 700, serviceWorkers: 'block',
        })
        p.setDefaultTimeout(7000)
        await p.addInitScript(value => localStorage.setItem('tchk.interface.timeFormat', value), format)
        await p.goto(url)
        await p.getByRole('button', { name: 'Открыть демо', exact: true }).click()
        const list = p.locator('.contacts')
        await list.waitFor()
        await p.evaluate(() => document.fonts.ready)
        if (width === 1280 && format === 'h24') {
          await checkMotion(p)
          await p.locator('.room:not(.panel-link)').filter({ hasText: 'Редактор' }).first().click()
          await p.locator('.workspace:not(.multi) .chat:visible textarea:not([inert])').waitFor()
          const draft = p.locator('.chat:visible textarea:not([inert])').first()
          await draft.fill('Черновик')
          await checkMotion(p)
          assert.equal(await draft.inputValue(), 'Черновик')
        }
        const result = await list.evaluate(nav => {
          const rows = [...nav.querySelectorAll('.room:not(.panel-link) .name > small')]
          const row = rows.find(el => el.closest('.room').querySelector('time')) || rows[0]
          const room = row.closest('.room')
          for (const el of rows) el.textContent = 'Длинная строка ' + 'x'.repeat(500)
          // Force vertical overflow even when the demo contains only a few chats.
          for (let i = 0; i < 14; i++) nav.append(room.closest('.contact').cloneNode(true))
          nav.scrollLeft = 500
          nav.scrollTop = 60
          const time = room.querySelector('time')
          return {
            overflow: nav.scrollWidth - nav.clientWidth, left: nav.scrollLeft, top: nav.scrollTop,
            ellipsis: row.scrollWidth > row.clientWidth && row.clientWidth > 0 &&
              getComputedStyle(row).textOverflow === 'ellipsis' &&
              row.getBoundingClientRect().right <= room.getBoundingClientRect().right + 1,
            clock: !time || time.scrollWidth <= time.clientWidth,
          }
        })
        console.log(engine.name(), width, format, result)
        assert.equal(result.overflow, 0)
        assert.equal(result.left, 0)
        assert.ok(result.top > 0 && result.ellipsis && result.clock)
        await p.close()
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  server.httpServer.close()
}
