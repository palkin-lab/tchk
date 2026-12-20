import { createInstance } from 'i18next'
import { initReactI18next } from 'react-i18next'
import ru from './locales/ru.json' with { type: 'json' }
import en from './locales/en.json' with { type: 'json' }
import es from './locales/es.json' with { type: 'json' }

// Keep the complete UI offline, including the first paint after an update.
export const locales = {
  ru: { name: 'Русский', dir: 'ltr', translation: ru },
  en: { name: 'English', dir: 'ltr', translation: en },
  es: { name: 'Español', dir: 'ltr', translation: es },
} as const
type Language = keyof typeof locales
type Preference = Language | 'system'
const fallback: Language = 'en'
const storageKey = 'tchk.interface.language'
const browser =
  typeof window !== 'undefined' && typeof navigator !== 'undefined'
const supported = (tag: string): tag is Language => Object.hasOwn(locales, tag)
const valid = (value: string | null): Preference =>
  value && supported(value) ? value : 'system'

export function resolveLanguage(requested: readonly string[]): Language {
  for (const raw of requested) {
    try {
      const tag = new Intl.Locale(raw)
      const script = tag.maximize().script
      for (const candidate of [
        tag.baseName,
        tag.language + '-' + script,
        tag.language,
      ])
        if (supported(candidate)) return candidate
    } catch {
      /* Skip a malformed browser preference. */
    }
  }
  return fallback
}

function readPreference() {
  try {
    return valid(localStorage.getItem(storageKey))
  } catch {
    return 'system'
  }
}
let preference: Preference = readPreference()
const detect = () =>
  preference !== 'system'
    ? preference
    : browser
      ? resolveLanguage(
          navigator.languages?.length
            ? navigator.languages
            : [navigator.language],
        )
      : 'ru'
export const ui = createInstance()
void ui.use(initReactI18next).init({
  resources: Object.fromEntries(
    Object.entries(locales).map(([id, bundle]) => [
      id,
      { translation: bundle.translation },
    ]),
  ),
  lng: detect(),
  fallbackLng: fallback,
  initAsync: false,
  returnEmptyString: false,
  interpolation: { escapeValue: false, skipOnVariables: true },
  react: { useSuspense: false },
})
export type MessageKey = keyof typeof en | 'fileCount' | 'photoCount'
export function tr(
  key: MessageKey,
  values?: Record<string, string | number>,
): string {
  return ui.t(key, values ?? {})
}

export const languageChoice = () => preference
export function formatLocale() {
  return browser
    ? (navigator.languages?.find(
        (tag) =>
          tag.toLowerCase() === ui.language.toLowerCase() ||
          tag.toLowerCase().startsWith(ui.language.toLowerCase() + '-'),
      ) ?? ui.language)
    : ui.language
}
function apply() {
  const language = detect()
  const root = document.documentElement
  root.lang = language
  root.dir = locales[language].dir
  void ui.changeLanguage(language)
  document.title = tr('brand')
  // Keep the original URL for existing Russian installs. All locales share one app ID.
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
  const suffix = language === 'ru' ? '' : '.' + language
  const href = '/chat/manifest' + suffix + '.webmanifest'
  if (manifest && manifest.getAttribute('href') !== href) manifest.href = href
  document
    .querySelectorAll(
      'meta[name="application-name"],meta[name="apple-mobile-web-app-title"]',
    )
    .forEach((node) => node.setAttribute('content', tr('brand')))
}
export function chooseLanguage(value: string) {
  preference = valid(value)
  try {
    localStorage.setItem(storageKey, preference)
  } catch {
    /* Session-only setting. */
  }
  apply()
}
if (browser && typeof document !== 'undefined' && document.documentElement) {
  apply()
  window.addEventListener('languagechange', () => {
    if (preference === 'system') apply()
  })
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey || event.key === null) {
      preference = readPreference()
      apply()
    }
  })
}
