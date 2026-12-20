import { useSyncExternalStore } from 'react'
import { formatLocale } from './i18n.ts'

const key = 'tchk.interface.timeFormat'
export const clockOptions = { system: 'system', h23: 'clock24', h12: 'clock12' } as const
type Choice = keyof typeof clockOptions

function read(): Choice {
  try {
    const value = localStorage.getItem(key)
    if (value === 'h12' || value === 'system') return value
  } catch { /* No persistent storage. */ }
  return 'h23' // Preserve the original default for existing installations.
}

let choice = read()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function notify() {
  listeners.forEach(listener => listener())
}
export function chooseClock(next: Choice) {
  choice = next
  try { localStorage.setItem(key, next) } catch { /* Session only. */ }
  notify()
}

function systemCycle(): 'h12' | 'h23' {
  return new Intl.DateTimeFormat(undefined, {hour:'numeric'}).resolvedOptions().hour12 ? 'h12' : 'h23'
}
let system = systemCycle()
export const hourCycle = () => choice === 'system' ? system : choice
export function useClock() {
  useSyncExternalStore(subscribe, () => choice + hourCycle())
  return choice
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) {
      choice = read()
      notify()
    }
  })
  window.addEventListener('languagechange', () => {
    system = systemCycle()
    notify()
  })
}

// Share one formatter across all visible messages and chat list entries.
let cached: {id: string; format: Intl.DateTimeFormat} | undefined
export function clock(ms: number) {
  const locale = formatLocale()
  const id = locale + ':' + hourCycle()
  if (cached?.id !== id) {
    cached = {id, format: new Intl.DateTimeFormat(locale, {
      hour: '2-digit', minute: '2-digit', hourCycle: hourCycle(),
    })}
  }
  return cached.format.format(ms)
}
