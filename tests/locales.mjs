import assert from 'node:assert/strict'
import { locales, resolveLanguage, tr, ui } from '../src/i18n.ts'
import { readFileSync, readdirSync } from 'node:fs'

const keys = Object.keys(locales.en.translation)
const plural = /_(zero|one|two|few|many|other)$/
const groups = new Set(
  keys.filter((k) => plural.test(k)).map((k) => k.replace(plural, '')),
)
const params = (s) => (s.match(/{{[^}]+}}/g) ?? []).sort()
assert.deepEqual(
  readdirSync('src/locales')
    .filter((f) => f.endsWith('.json'))
    .sort(),
  Object.keys(locales)
    .map((k) => k + '.json')
    .sort(),
)
assert.equal(resolveLanguage(['ru-RU']), 'ru')
assert.equal(resolveLanguage(['bad tag', 'en-GB']), 'en')
assert.equal(resolveLanguage(['zz-ZZ', 'ru']), 'ru')
assert.equal(resolveLanguage([]), 'en')
for (const tag of ['es-ES', 'es-MX', 'es-419'])
  assert.equal(resolveLanguage(['zz-ZZ', tag, 'en']), 'es')
assert.equal(resolveLanguage(['ru', 'es']), 'ru')
const baseManifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))
for (const [id, { translation, dir }] of Object.entries(locales)) {
  const suffix = id === 'ru' ? '' : '.' + id
  const manifest = JSON.parse(readFileSync('public/manifest' + suffix + '.webmanifest', 'utf8'))
  assert.deepEqual(manifest, {
    ...baseManifest, lang: id, name: translation.brand, short_name: translation.brand,
  })
  assert.ok(['rtl', 'ltr'].includes(dir))
  const rules = new Intl.PluralRules(id)
  const expected = keys.filter((k) => !plural.test(k))
  for (const group of groups) {
    for (const suffix of rules.resolvedOptions().pluralCategories)
      expected.push(group + '_' + suffix)
  }
  assert.deepEqual(Object.keys(translation).sort(), expected.sort(), id)
  for (const [key, value] of Object.entries(translation)) {
    const reference = locales.en.translation[key.replace(plural, '_other')]
    assert.ok(value.trim(), id + ' ' + key)
    assert.deepEqual(params(value), params(reference), id + ' ' + key)
  }
  await ui.changeLanguage(id)
  for (const count of [0, 1, 1.5, 2, 5, 11, 21, 22, 101, 1_000_000]) {
    for (const group of groups)
      assert.equal(
        tr(group, { count }),
        translation[group + '_' + rules.select(count)].replace(
          '{{count}}',
          String(count),
        ),
      )
  }
  assert.equal(tr('brand'), translation.brand)
  console.log('PASS', id, expected.length, 'translations and plural forms')
}
