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
      await page.clock.install()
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
      const pin = root.locator('.pinned')
      const waitForRest = () =>
        pin
          .locator('.pin-trail .pin-row')
          .first()
          .waitFor({ state: 'detached', timeout: 1000 })
      const messages = root.locator('article > .bubble')
      const change = async (index, remove = false, total = remove ? index : index + 1) => {
        await messages
          .nth(index)
          .dispatchEvent('contextmenu', { bubbles: true, cancelable: true })
        await page
          .getByRole('menuitem', {
            name: remove ? 'Открепить' : 'Закрепить',
            exact: true,
          })
          .click({ timeout: 3200 })
        if (!total) return pin.waitFor({ state: 'detached', timeout: 2000 })
        const title =
          total === 1 ? /^Закреплено$/ : new RegExp(' из ' + total + '$')
        await pin
          .locator('.pin-window > .pin-row b')
          .filter({ hasText: title })
          .waitFor({ timeout: 2000 })
        await waitForRest()
      }
      for (let i = 0; i < 4; i++) {
        await change(i)
        await pin.waitFor({ timeout: 2000 })
        const marks = await pin
          .locator('.pin-index rect')
          .evaluateAll(
            (items) =>
              items.filter((r) => Number(r.getAttribute('opacity')) > 0).length,
          )
        assert.equal(marks, Math.min(3, i + 1))
      }
      const heading = pin.locator('.pin-window > .pin-row b')
      const checkRail = async (position) => {
        const active = await pin.locator('.pin-index rect').evaluateAll((ticks) =>
          ticks.filter((tick) => Number(tick.getAttribute('opacity')) > 0)
            .map((tick) => Number(tick.getAttribute('opacity'))),
        )
        const slot = position === 1 ? 0 : position === 4 ? 2 : 1
        assert.deepEqual(active, [0, 1, 2].map(i => i === slot ? 1 : 0.23),
          `pin ${position}/4 should highlight slot ${slot + 1}`)
      }
      const label = async (n) =>
        assert.match(await heading.textContent(), new RegExp(n + ' из 4'))
      await label(1)
      await checkRail(1)
      for (const width of [1200, 390]) {
        await page.setViewportSize({ width, height: 800 })
        await page.waitForTimeout(350)
        if (width === 390 && !(await pin.isVisible()))
          await page
            .locator('.room:not(.panel-link)')
            .filter({ hasText: 'Редактор' })
            .first()
            .click()
        await page.waitForTimeout(400)
        const rect = await pin.boundingBox()
        assert(rect)
        const size = await pin.locator('.pin-index').boundingBox()
        assert.equal(size.width, 10)
        assert.equal(size.height, 35)
        const durations = []
        for (let i = 1; i <= 4; i++) {
          await pin.evaluate((el) => {
            const trail = el.querySelector('.pin-trail')
            let start
            window.completed = new Promise((resolve) => {
              // Playwright may wait for layout stability before dispatching.
              // Measure the actual interaction from the captured click.
              const onClick = () => {
                const timeout = setTimeout(() => {
                  observer.disconnect()
                  resolve(null)
                }, 1000)
                const observer = new MutationObserver(() => {
                  if (trail.childElementCount) start ??= performance.now()
                  else if (start !== undefined) {
                    clearTimeout(timeout)
                    observer.disconnect()
                    resolve(Math.round(performance.now() - start))
                  }
                })
                observer.observe(trail, { childList: true })
              }
              el.addEventListener('click', onClick, { capture: true, once: true })
            })
          })
          await pin.click()
          await label((i % 4) + 1)
          const elapsed = await page.evaluate(() => window.completed)
          assert(
            elapsed !== null && elapsed > 0,
            `${engine.name()} ${width} step ${i}: incomplete pin transition (${elapsed} ms)`,
          )
          await checkRail((i % 4) + 1)
          durations.push(elapsed)
          assert.equal(await pin.locator('.pin-trail .pin-row').count(), 0)
          assert.deepEqual(await pin.boundingBox(), rect)
        }
        // The four pointer interactions above run at normal speed. For the
        // geometry check, sample every 48 ms even when CI skips native frames.
        const frames = []
        await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)))
        try {
          await pin.evaluate((el) => el.click())
          await label(2)
          for (let i = 0; i <= 7; i++) {
            if (i) await page.clock.runFor(48)
            frames.push(await pin.evaluate((el) => {
              const node = el.querySelector('.pin-window > .pin-row')
              const mark = el.querySelector('.pin-index rect:nth-child(3)')
              const box = node.getBoundingClientRect()
              return [box.left, box.width, box.top, Number(mark.getAttribute('y'))]
            }))
          }
          assert.equal(await pin.locator('.pin-trail .pin-row').count(), 0)
        } finally {
          await page.clock.resume()
        }
        for (const k of [0, 1])
          assert.equal(new Set(frames.map((r) => r[k])).size, 1)
        for (const k of [2, 3])
          assert(new Set(frames.map((r) => r[k])).size > 2, JSON.stringify(frames))
        await label(2)
        for (let i = 0; i < 3; i++) {
          await pin.evaluate((el) => el.click())
          await page.waitForTimeout(60)
        }
        await waitForRest()
        await label(1)
        await checkRail(1)
        assert.equal(await pin.locator('.pin-trail .pin-row').count(), 0)
        console.log(engine.name(), width, 'cycle OK, animation (ms)', durations)
      }
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.waitForFunction(
        () => matchMedia('(prefers-reduced-motion: reduce)').matches,
      )
      await pin.click()
      await label(2)
      await checkRail(2)
      assert.equal(await pin.locator('.pin-trail .pin-row').count(), 0)
      // Return to the first pin after multiple laps, then remove it.
      for (let i = 0; i < 7; i++) await pin.evaluate(el => el.click())
      await label(1)
      await change(0, true, 3)
      assert.equal(await heading.innerText(), 'Закреплено 1 из 3')
      await checkRail(1)
      for (let i = 3; i >= 1; i--) await change(i, true, i - 1)
      assert.equal(await pin.count(), 0)
      assert.deepEqual(errors, [])
      await page.close()
      console.log(engine.name(), 'PASS')
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
