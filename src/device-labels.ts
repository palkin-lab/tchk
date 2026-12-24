import { tr } from './i18n.ts'

// Matrix stores these prefixes independently of the current interface language.
export const qrPrefix = 'ТЧК · QR · '
export function isQrDevice(name?: string) {
  return !!name && (name.startsWith(qrPrefix) || name.startsWith('Диалоги · QR · '))
}

export function platformName(platform?: string) {
  if (platform === 'Компьютер') return tr('deviceComputer')
  if (platform === 'Телефон') return tr('devicePhone')
  if (platform === 'Браузер') return tr('deviceBrowser')
  return platform
}

// Match generated names only. Keep custom device names and QR suffixes intact.
export function deviceName(name?: string) {
  if (!name) return name
  const element = /^Element (?:Рабочий стол|Desktop): (Windows|Linux|macOS|Mac OS X)$/.exec(name)
  if (element) return tr('elementDesktop', { system: element[1] })
  const direct = /^(?:ТЧК|Диалоги) · (Компьютер|Телефон|Браузер|Matrix)$/.exec(name)
  if (direct) return tr('brand') + ' · ' + platformName(direct[1])
  const qr = /^(?:ТЧК|Диалоги) · QR · (iPhone|iPad|Android|Windows|Mac|Linux|Телефон|Браузер|Компьютер) · ([0-9]{3})$/.exec(name)
  if (qr) return tr('brand') + ' · QR · ' + platformName(qr[1]) + ' · ' + qr[2]
  return name
}
