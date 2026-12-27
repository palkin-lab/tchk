import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { expect } from 'playwright/test'
import { preview } from 'vite'
import { readdirSync } from 'node:fs'
const server = await preview({
  base: '/chat/',
  preview: { host: '127.0.0.1', port: 0 },
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const allow = new Set([
  '/chat/',
  ...readdirSync('dist', { recursive: true }).map((path) => '/chat/' + path.replaceAll('\\', '/')),
])
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      for (const width of [1200, 393]) {
        const mobile = width < 700
        console.log(engine.name(), width, 'web')
        const ctx = await browser.newContext({ locale: 'ru-RU',
          viewport: { width, height: 810 },
          isMobile: mobile,
          hasTouch: mobile,
          serviceWorkers: 'block',
        })
        const p = await ctx.newPage()
        const errors = [],
          requests = []
        p.setDefaultTimeout(5000)
        p.on('pageerror', (e) => {
          console.error(e.message.slice(0, 180))
          errors.push(e.message.slice(0, 180))
        })
        p.on('console', (m) => {
          if (m.type() === 'error') console.error(m.text().slice(0, 190))
        })
        ctx.on('request', (req) => {
          const u = new URL(req.url())
          if (
            ['http:', 'https:'].includes(u.protocol) &&
            (u.origin !== origin || !allow.has(u.pathname))
          )
            requests.push(u.pathname)
        })
        await ctx.route('**/*', (route) => {
          const req = route.request(),
            u = new URL(req.url())
          if (
            req.method() === 'GET' &&
            u.origin === origin &&
            allow.has(u.pathname)
          )
            return route.continue()
          requests.push(req.url().slice(0, 160))
          return route.abort()
        })
        await p.goto(origin + '/chat/')
        await p.locator('input[type=url]').waitFor()
        assert.equal(await p.locator('.workspace').count(), 0)
        await p.getByRole('button', { name: 'Открыть демо', exact: true }).click()
        await p.locator('.workspace').waitFor()
        await p.evaluate(() => document.fonts.ready)
        await p.waitForTimeout(300)
        if (process.env.SHOTS)
          await p.screenshot({
            path: process.env.SHOTS + '/' + engine.name() + width + '.png',
          })
        assert.equal(
          await p
            .locator('input[type=password],input[autocomplete=username]')
            .count(),
          0,
        )
        if (mobile) {
          assert.equal(await p.locator('.panel-link').count(), 0)
          assert.equal(await p.locator('.workspace.multi').count(), 0)
          await p.locator('aside .room').filter({ hasText: 'Редактор' }).first().tap()
        } else await p.locator('.panel-link').waitFor()
        const chat = p.locator('.chat[data-pane=editor]')
        await chat.locator('textarea:not([inert])').waitFor()
        const developer = p.locator('.chat[data-pane=developer]')
        if (!mobile) assert(await developer.isVisible())
        await chat.locator('textarea:not([inert])').fill('Проверяю демо без сети')
        await chat
          .getByRole('button', { name: 'Отправить', exact: true })
          .click()
        const bubble = chat.locator('article.mine > .bubble').last()
        await bubble
          .getByText('Проверяю демо без сети', { exact: true })
          .waitFor()
        await p.waitForTimeout(550)
        await bubble.locator('.meta > button').click()
        await p.locator('.message-reactions button').first().click()
        await bubble.locator('.reaction-strip button.sel').waitFor()
        await p.waitForTimeout(300)
        if (mobile) {
          await chat.getByRole('button', { name: 'Все чаты' }).tap()
          await p.locator('aside .room').filter({ hasText: 'Разработчик' }).first().tap()
        }
        await developer.locator('textarea:not([inert])').fill('Мой черновик')
        if (!mobile) {
          await developer.locator('.clip-island').click()
          const chooser = p.waitForEvent('filechooser')
          await p.getByRole('menuitem', { name: 'Файл', exact: true }).click()
          await (
            await chooser
          ).setFiles({
            name: 'example.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('sample'),
          })
          await expect(developer.locator('.file-tray .file-symbol b')).toHaveText('TXT')
          await developer
            .getByRole('button', { name: 'Отправить', exact: true })
            .click()
          // The send animation briefly paints an inert copy over the card.
          // Only the message in the timeline is a download target.
          const file = developer.locator('article .download[title="example.txt"]')
          await expect(file).toHaveCount(1)
          await expect(developer.locator('.photo-flight')).toHaveCount(0)
          await expect(developer.locator('.download[title="example.txt"]')).toHaveCount(1)
          await expect(file.locator('.file-symbol b')).toHaveText('TXT')
          const icon = file.locator('.document-icon')
          const action = icon.locator('.document-action')
          await expect(action).toHaveCSS('opacity', '0')
          await icon.hover()
          await expect(action).toHaveCSS('opacity', '1')
          const download = p.waitForEvent('download')
          await file.click()
          const saved = await download
          assert.equal(saved.suggestedFilename(), 'example.txt')
          assert.equal(await saved.failure(), null)
          await developer.locator('textarea:not([inert])').fill('Мой черновик')
          await p.locator('aside [title="Настройки"]').click()
          await p.getByText('О приложении', { exact: true }).first().click()
          await p.getByText('Автономное демо', { exact: true }).waitFor()
          await p.keyboard.press('Escape')
        }
        await p.reload()
        await p.getByRole('button', { name: 'Открыть демо', exact: true }).click()
        await developer.locator('textarea:not([inert])').waitFor()
        assert.equal(
          await developer.locator('textarea:not([inert])').inputValue(),
          'Мой черновик',
        )
        assert.equal(
          await p.getByText('Проверяю демо без сети', { exact: true }).count(),
          0,
        )
        if (!mobile) {
          await p.locator('aside [title="Настройки"]').click()
          await p.getByRole('button', { name: 'Сбросить демо' }).click()
          await Promise.all([
            p.waitForEvent('load'),
            p.getByRole('button', { name: 'Подтвердить' }).click(),
          ])
          await p.getByRole('button', { name: 'Открыть демо', exact: true }).click()
          await expect(developer.locator('textarea:not([inert])')).toHaveValue('', { timeout: 12000 })
        }
        assert.deepEqual(errors, [])
        assert.deepEqual(requests, [])
        await ctx.close()
      }
      // A broken server policy must not open the workspace or allow arbitrary login.
      {
        const page = await browser.newPage({ locale: 'es-ES', serviceWorkers: 'block' })
        page.setDefaultTimeout(7000)
        const config = '**/chat/servers.json'
        await page.route(config, r => r.fulfill({ status: 503, body: '' }))
        await page.goto(origin + '/chat/')
        const demo = page.getByRole('button', { name: 'Abrir demo' })
        await demo.waitFor()
        assert.equal(await page.title(), 'DOT')
        assert.equal(await page.locator('form, .workspace').count(), 0)
        await page.unroute(config)
        await page.getByRole('button', { name: 'Reintentar' }).click()
        await page.locator('input[type=url]').waitFor()
        await page.getByRole('heading', { name: 'Servidor de Matrix' }).waitFor()
        await demo.click()
        await page.locator('.workspace').waitFor()
        await page.close()
        console.log(engine.name(), 'Spanish welcome, config retry and explicit demo OK')
      }
      if (engine === chromium) {
        const ctx = await browser.newContext({locale:'ru-RU'})
        const p = await ctx.newPage()
        p.setDefaultTimeout(7000)
        const bad = []
        ctx.on('request', (req) => {
          const u = new URL(req.url())
          if (
            u.origin !== origin ||
            !allow.has(u.pathname) ||
            req.method() !== 'GET'
          )
            bad.push(u.pathname)
        })
        await ctx.addInitScript(() => {
          localStorage.setItem(
            'tchk-demo:visitor:keys',
            '["removed","removed"]',
          )
          localStorage.setItem('tchk-demo:visitor:active', '"removed"')
        })
        await p.goto(origin + '/chat/')
        await p.locator('input[type=url]').waitFor()
        assert.equal(await p.locator('.workspace').count(), 0)
        await p.getByRole('button', { name: 'Открыть демо', exact: true }).click()
        await p.locator('.workspace').waitFor()
        assert.equal(await p.locator('.chat:visible').count(), 2)
        await p.waitForFunction(() => !!navigator.serviceWorker.controller)
        await p.locator('aside [title="Настройки"]').click()
        await p.locator('.language-picker:visible').first().click()
        await p.locator('.language-options [data-language=en]').click()
        await ctx.setOffline(true)
        await p.reload()
        await p.getByRole('button', { name: 'Open demo', exact: true }).click()
        await p.locator('.workspace').waitFor()
        assert.equal(await p.title(), 'DOT')
        const installName = await p.locator('link[rel="manifest"]').evaluate(async (link) => {
          const response = await fetch(link.href)
          return (await response.json()).name
        })
        assert.equal(installName, 'DOT')
        await p.locator('aside [title="Settings"]').click()
        await p.locator('.language-picker:visible').first().click()
        await p.locator('.language-options [data-language=ru]').click()
        assert.equal(await p.title(), 'ТЧК')
        assert.deepEqual(bad, [])
        await ctx.close()
        console.log('Offline reload OK')
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
