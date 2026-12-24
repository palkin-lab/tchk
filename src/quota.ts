import { hourCycle } from './clock-format.ts'
import { tr, formatLocale } from './i18n.ts'
const resetFormat = () => new Intl.DateTimeFormat(formatLocale(), {
  timeZone: 'Europe/Moscow',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: hourCycle(),
})
export function quotaReset(seconds?: number) {
  if (
    !seconds ||
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    seconds > 8640000000000
  )
    return tr('resetUnknown')
  const remaining = Math.ceil((seconds * 1000 - Date.now()) / 60000)
  if (remaining <= 0) return tr('resetPending')
  const days = Math.floor(remaining / 1440),
    hours = Math.floor((remaining % 1440) / 60),
    minutes = remaining % 60
  const left = [
    days && days + tr('daysShort'),
    hours && hours + tr('hoursShort'),
    !days && minutes && minutes + tr('minutes'),
  ]
    .filter(Boolean)
    .join(' ')
  return (
    tr('resetTime', { time: resetFormat().format(seconds * 1000), duration: left })
  )
}
export function quotaLabel(minutes: number, full = false) {
  if (minutes === 10080) return tr('week')
  if (minutes === 300) return full ? tr('fiveHours') : tr('fiveHoursShort')
  if (!Number.isFinite(minutes) || minutes <= 0) return tr('limit')
  if (minutes % 1440 === 0) return minutes / 1440 + tr('daysShort')
  if (minutes % 60 === 0) return minutes / 60 + tr('hoursShort')
  return minutes + tr('minutes')
}
