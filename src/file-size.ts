import { tr, formatLocale } from './i18n.ts'

export function fileSize(bytes: number) {
  if (!bytes) return tr('emptySize')
  const unit = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : 1
  return (
    Math.max(0.1, bytes / 1024 ** unit).toLocaleString(formatLocale(), {
      maximumFractionDigits: 1,
    }) +
    ' ' +
    ['', tr('kb'), tr('mb'), tr('gb')][unit]
  )
}
