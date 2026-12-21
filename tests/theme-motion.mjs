import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
try {
  for (const engine of [chromium, webkit]) {
    const b = await engine.launch()
    try {
      for (const phone of [false, true]) {
        const p = await b.newPage({
          locale: 'ru-RU',
          colorScheme: 'light',
          isMobile: phone,
          hasTouch: phone,
          viewport: phone
            ? { width: 393, height: 830 }
            : { width: 1920, height: 990 },
          serviceWorkers: 'block',
        })
        p.setDefaultTimeout(12000)
        const errors = []
        p.on('pageerror', (err) => errors.push(err.message))
        await p.goto('http://127.0.0.1:' + server.httpServer.address().port + '/chat/')
        await p.getByRole('button', { name: 'Открыть демо', exact: true }).click()
        await p.locator('.workspace').waitFor()
        if (phone) {
          await p.getByRole('link', { name: 'Настройки' }).tap()
          await p.getByRole('button', { name: 'Вид', exact: true }).tap()
        } else {
          await p.locator('.chat:visible').nth(1).waitFor()
          await p
            .getByTitle('Настройки', { exact: true })
            .filter({ visible: true })
            .click()
        }
        const options = p.locator(
          '[role=radiogroup][aria-label="Тема"] [role=radio]',
        )
        await options.first().waitFor()
        await p.waitForTimeout(520)
        const support = await p.evaluate(() => {
          const start = document.startViewTransition?.bind(document)
          if (!start) return false
          document.startViewTransition = (cb) => (window.lastTheme = start(cb))
          return true
        })
        for (const index of [2, 1]) {
          const stats = await options.nth(index).evaluate(async (button) => {
            window.lastTheme = null
            button.click()
            const vt = window.lastTheme
            if (!vt) return null
            await vt.ready
            const running = document.getAnimations()
            const perItem = running.filter(
              (a) =>
                a.transitionProperty &&
                /color|shadow/.test(a.transitionProperty),
            ).length
            const fade =
              running.some((a) => a.animationName === 'theme-fade') ||
              getComputedStyle(
                document.documentElement,
                '::view-transition-old(root)',
              ).animationName === 'theme-fade'
            await vt.finished
            return { perItem, fade }
          })
          console.log(engine.name(), phone, index, stats)
          if (support) {
            assert(stats?.fade)
            assert(stats.perItem < 30)
          }
          assert.equal(
            await p.evaluate(() =>
              document.documentElement.classList.contains('dark'),
            ),
            index === 2,
          )
        }
        // Two changes before the first capture commits, then another direction.
        await options.evaluateAll((o) => {
          o[2].click()
          o[1].click()
          o[2].click()
        })
        await p.waitForFunction(() =>
          document.documentElement.classList.contains('dark'),
        )
        await options.nth(1).evaluate((b) => b.click())
        await p.waitForFunction(
          () => !document.documentElement.classList.contains('dark'),
        )
        await p.waitForTimeout(450)
        assert.equal(await options.nth(1).getAttribute('aria-checked'), 'true')
        await p.emulateMedia({ reducedMotion: 'reduce' })
        const instant = await options.nth(2).evaluate((b) => {
          window.lastTheme = null
          b.click()
          return (
            !window.lastTheme &&
            document.documentElement.classList.contains('dark')
          )
        })
        assert(instant)
        await p.emulateMedia({ reducedMotion: 'no-preference' })
        assert(
          await options.nth(1).evaluate((b) => {
            Object.defineProperty(document, 'startViewTransition', {
              value: undefined,
            })
            b.click()
            return !document.documentElement.classList.contains('dark')
          }),
        )
        if (!phone) {
          await p.getByRole('button', { name: 'Готово', exact: true }).click()
          await p.waitForFunction(
            () =>
              getComputedStyle(document.querySelector('#root')).filter ===
              'none',
          )
        }
        assert.deepEqual(errors, [])
        await p.close()
        console.log('PASS', engine.name(), phone ? 'phone' : 'desktop')
      }
    } finally {
      await b.close()
    }
  }
} finally {
  await server.close()
}
