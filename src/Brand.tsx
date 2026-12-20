import { tr, ui } from './i18n.ts'
import dotLight from './brand/dot-on-light.svg?inline'
import dotDark from './brand/dot-on-dark.svg?inline'
import { useTheme } from '@/components/macos/theme-toggle'
import light from './brand/tchk-on-light.svg?inline'
import dark from './brand/tchk-on-dark.svg?inline'

export function Brand({ width = 158 }: { width?: number }) {
  const { isDark } = useTheme()
  return (
    <img
      src={ui.language === 'ru' ? (isDark ? dark : light) : (isDark ? dotDark : dotLight)}
      alt={tr('brand')}
      width={width}
      height={Math.round(width * 128 / 360)}
      className="block h-auto max-w-full"
    />
  )
}
