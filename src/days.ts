import { tr, ui, formatLocale } from './i18n.ts'
import { useEffect, useState } from 'react'
import type { Ev } from './matrix'

const dayKey = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
let locale = ''
let formatter: Intl.DateTimeFormat
export function formatDay(time: number) {
  const tag = formatLocale()
  if (locale !== tag) {
    locale = tag
    formatter = new Intl.DateTimeFormat(tag, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  }
  return formatter.format(time)
}
// Use the named time zone for historical events, including changes of offset.
export function groupDays(items: Ev[], albums: Map<string, Ev[]>) {
  const groups = new Map<string, Ev[]>()
  for (const e of items) {
    const batch = albums.get(e.event_id)
    if (batch && batch[0] !== e) continue
    const date = dayKey.format(e.origin_server_ts)
    if (!groups.has(date)) groups.set(date, [])
    groups.get(date)!.push(e)
  }
  return Array.from(groups)
}
function relativeDates() {
  const now = new Date()
  return new Map(
    [tr('today'), tr('yesterday'), tr('twoDaysAgo')].map((label, i) => [
      dayKey.format(
        new Date(now.getFullYear(), now.getMonth(), now.getDate() - i),
      ),
      label,
    ]),
  )
}
export function useDayLabels() {
  const [labels, set] = useState(relativeDates)
  useEffect(() => {
    let timer: number
    function refresh() {
      window.clearTimeout(timer)
      set(relativeDates())
      const midnight = new Date()
      midnight.setHours(24, 0, 0, 20)
      timer = window.setTimeout(refresh, midnight.getTime() - Date.now())
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [ui.language])
  return labels
}
