import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'

// Freeze only the reply effects. Inspect the same frames on fast and slow CI
// hosts, including the handoff from the moving plate to the actual field.
async function run(browser, origin, width, panel) {
  const phone = width < 768
  const page = await browser.newPage({
    viewport: { width, height: phone ? 844 : 960 },
    isMobile: phone,
    hasTouch: phone,
    locale: 'ru-RU',
    colorScheme: 'light',
    serviceWorkers: 'block',
    reducedMotion: 'no-preference',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
  try {
    await page.addInitScript((panel) => {
      const rooms = [
        'editor',
        'developer',
        'art',
        'budget',
        'research',
        'audio',
      ]
      for (const [name, value] of Object.entries({
        opened: 1,
        keys: rooms,
        active: rooms[0],
        multi: panel,
      }))
        localStorage.setItem('tchk-demo:visitor:' + name, JSON.stringify(value))
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, options) {
        const effect = animate.call(this, frames, options)
        if (effect.id.startsWith('reply-')) effect.pause()
        return effect
      }
    }, panel)
    await page.goto(origin + '/chat/')
    await page
      .getByRole('button', { name: 'Открыть демо', exact: true })
      .click()
    const panes = page.locator('.chat:visible')
    const pane = panes.last()
    const input = pane.locator('textarea:not([inert])')
    await input.waitFor()
    assert.equal(await panes.count(), panel ? 6 : 1)
    await page.evaluate(() => document.fonts.ready.then(() => true))
    const choose = pane.locator('article .hover button').last()
    const close = pane.locator('.quote-dismiss')
    const plate = pane.locator('.reply-plate')
    const click = (button) => button.evaluate((el) => el.click())
    const sample = () =>
      input.evaluate((t) => {
        const field = t.closest('.compose-field')
        const surface =
          field.querySelector('.reply-plate') ||
          (field.dataset.reply === 'true' ? field : t)
        const r = t.getBoundingClientRect(),
          css = getComputedStyle(t)
        const edge = surface.getBoundingClientRect()
        const px = (name) => parseFloat(css[name])
        return {
          // With identical content, font, wrapping and selection the caret
          // must keep its position relative to the text origin.
          text: [
            t.value,
            t.selectionStart,
            t.selectionEnd,
            document.activeElement === t,
            r.left + px('borderLeftWidth') + px('paddingLeft') - t.scrollLeft,
            r.top + px('borderTopWidth') + px('paddingTop') - t.scrollTop,
            t.clientWidth - px('paddingLeft') - px('paddingRight'),
            css.font,
            css.lineHeight,
          ],
          top: edge.top,
          x: edge.left + edge.width / 2,
          shadow: getComputedStyle(surface).boxShadow,
        }
      })
    // Inspect a strip across the actual upper outline, not just its CSS.
    const outline = async ({ x, top }) => {
      const bytes = await page.screenshot({
        clip: {
          x: Math.floor(x) - 4,
          y: Math.round(top) - 4,
          width: 8,
          height: 8,
        },
      })
      const contrast = await page.evaluate(async (data) => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + data
        await image.decode()
        const c = document.createElement('canvas').getContext('2d')
        c.drawImage(image, 0, 0)
        const px = c.getImageData(0, 0, 8, 8).data
        const rows = Array.from({ length: 8 }, (_, i) => {
          let sum = 0
          for (let j = 0; j < 8; j++) sum += px[(i * 8 + j) * 4]
          return sum / 8
        })
        return Math.min(rows[0], rows[7]) - Math.min(...rows.slice(2, 6))
      }, bytes.toString('base64'))
      assert(contrast > 5, 'Missing top outline, contrast ' + contrast)
    }
    const at = async (fraction) => {
      await pane.evaluate((el, fraction) => {
        for (const a of el.getAnimations({ subtree: true })) {
          if (!a.id.startsWith('reply-')) continue
          const duration = a.effect.getTiming().duration
          a.currentTime = fraction === 1 ? duration - 1 : fraction * duration
        }
      }, fraction)
      return sample()
    }
    const finish = async () => {
      await pane.evaluate((el) =>
        el
          .getAnimations({ subtree: true })
          .filter((a) => a.id.startsWith('reply-'))
          .forEach((a) => a.finish()),
      )
      await plate.waitFor({ state: 'detached' })
    }
    const check = async (draft, photo) => {
      await input.fill(draft)
      // The editor has its own height animation. Wait for it to settle before
      // measuring the independent reply motion, including on slower WebKit.
      await page.waitForFunction(
        (t) => {
          if (t.style.overflowY === 'hidden') return false
          const height = t.getBoundingClientRect().height
          return (
            Math.abs(
              height -
                Math.min(
                  t.scrollHeight + 26,
                  parseFloat(getComputedStyle(t).maxHeight),
                ),
            ) < 1
          )
        },
        await input.elementHandle(),
      )
      await input.evaluate(async (t) => {
        t.setSelectionRange(3, 3)
        t.scrollTop = 0
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        )
      })
      const initial = await sample()
      assert(initial.text[3])
      assert(
        await input.evaluate(
          (t) =>
            t.getBoundingClientRect().bottom <=
            t.closest('.chat').getBoundingClientRect().bottom,
        ),
      )
      if (!photo) await outline(initial)
      let previous = initial
      for (const opening of [true, false]) {
        await click(opening ? choose : close)
        await plate.waitFor({ state: 'attached' })
        const first = previous
        for (const f of [0, 0.25, 0.5, 0.75, 0.9, 0.98, 1]) {
          const row = await at(f)
          assert.deepEqual(row.text, initial.text)
          assert.notEqual(row.shadow, 'none')
          if (!f) assert(Math.abs(first.top - row.top) <= 1, 'jump at start')
          assert(
            (row.top - previous.top) * (opening ? -1 : 1) >= -0.5,
            'reversed motion',
          )
          previous = row
        }
        assert(Math.abs(previous.top - first.top) > 20, 'no movement')
        if (!photo) await outline(previous)
        await finish()
        const end = await sample()
        assert.deepEqual(end.text, initial.text)
        assert(Math.abs(previous.top - end.top) <= 1, 'jump on last frame')
        assert.notEqual(end.shadow, 'none')
        if (!photo) await outline(end)
        previous = end
      }
      assert.equal(previous.top, initial.top)
      // Reverse before the first transition completes.
      await click(choose)
      await plate.waitFor({ state: 'attached' })
      const halfway = await at(0.35)
      await click(close)
      await pane.locator('.quote[inert]').waitFor({ state: 'attached' })
      const reversed = await at(0)
      assert(Math.abs(halfway.top - reversed.top) <= 1, 'jump on reversal')
      await finish()
      assert.deepEqual((await sample()).text, initial.text)
      assert.equal(await pane.locator('.quote').count(), 0)
      if (photo && panel) {
        // A resize must not leave a tall caption hiding the send button
        // or the completed upload badge in the bottom row of a short panel.
        await page.setViewportSize({ width, height: 700 })
        await click(choose)
        await plate.waitFor({ state: 'attached' })
        await finish()
        await page.waitForFunction(
          (pane) => {
            const rect = (selector) =>
              pane.querySelector(selector).getBoundingClientRect()
            const box = pane.getBoundingClientRect()
            const send = rect('.primary[data-ready=true]')
            const tray = rect('.file-tray')
            const badge = rect('.upload-badge svg')
            return (
              send.bottom <= box.bottom &&
              badge.top >= tray.top &&
              badge.bottom <= tray.bottom
            )
          },
          await pane.elementHandle(),
        )
        await click(close)
        await plate.waitFor({ state: 'attached' })
        await finish()
      }
    }
    await check('Черновик до ответа', false)
    await pane.locator('input[type=file]').setInputFiles('public/icon-180.png')
    await pane.locator('.file-tray img').first().waitFor()
    await pane.locator('.tray-plate').waitFor({ state: 'detached' })
    await check('Текст и фото. '.repeat(12) + '\nПоследняя строка', true)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const before = await sample()
    await click(choose)
    await close.waitFor()
    assert.equal(await plate.count(), 0)
    await click(close)
    await close.waitFor({ state: 'detached' })
    assert.deepEqual((await sample()).text, before.text)
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      browser.browserType().name(),
      width,
      panel ? 'panel' : 'single',
      'reply frames, outline, reversal, photo, reduced motion',
    )
  } finally {
    await page.close()
  }
}
const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const [width, panel] of [
        [1440, false],
        [390, false],
        [1180, true],
      ])
        await run(
          browser,
          'http://127.0.0.1:' + server.httpServer.address().port,
          width,
          panel,
        )
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
