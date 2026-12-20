// iOS can interpret "immers: …" as a custom URL on paste. Keep the original
// only in this tab. Never decode a URL unless the whole copied message matches.
const lifetime = 120_000
let recent = ''
let expiresAt = 0
let timer: number | undefined

function clearMessage() {
  recent = ''
  expiresAt = 0
  window.clearTimeout(timer)
}

export async function copyMessage(text: string) {
  await navigator.clipboard.writeText(text)
  clearMessage()
  if (!/^[a-z][\w.+-]*:[ \t]/i.test(text)) return
  recent = text.replace(/\r\n?/g, '\n')
  expiresAt = Date.now() + lifetime
  timer = window.setTimeout(clearMessage, lifetime)
}

const normalize = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .replace(/^[a-z][\w.+-]*:/i, (prefix) => prefix.toLowerCase())

export function pastedMessage(value: string): string | undefined {
  if (!recent || Date.now() >= expiresAt) return
  // Even if the plain flavor is intact, iOS can prefer an encoded URL.
  if (value === recent && matchMedia('(pointer: coarse)').matches) return recent
  if (!/^[a-z][\w.+-]*:%(?:20|09)/i.test(value)) return
  try {
    if (normalize(decodeURIComponent(value)) === normalize(recent))
      return recent
  } catch {
    // Malformed escapes are left to native paste.
  }
}
