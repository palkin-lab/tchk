import assert from 'node:assert/strict'

// Watch the whole send cycle, including brief UI changes between files or retries.
// The progress badge on each individual thumbnail is intentional.
export async function watchSendIndicators(page) {
  await page.addInitScript(() => {
    const invalid = [
      'footer .send-ring',
      'footer .stop-files',
      'footer .upload-progress',
      'footer progress',
      'footer [role="progressbar"]',
      ...['.voice-send', '.compose-field > .primary'].flatMap((button) =>
        ['circle', '.animate-spin', '[stroke-dashoffset]'].map(
          (part) => button + ' ' + part,
        ),
      ),
    ].join(',')
    window.extraSendIndicator = null
    new MutationObserver(() => {
      const found = document.querySelector(invalid)
      if (found) window.extraSendIndicator ??= found.outerHTML.slice(0, 180)
    }).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'role', 'stroke-dashoffset'],
    })
  })
  return async () =>
    assert.equal(await page.evaluate(() => window.extraSendIndicator), null)
}
