export const ios =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

// In standalone iOS a file preview must not replace the Matrix client.
export const downloadTarget = ios
  ? { target: '_blank', rel: 'noopener noreferrer' }
  : {}

export function downloadLink(url: string, name: string) {
  const a = document.createElement('a')
  Object.assign(a, downloadTarget)
  a.href = url
  a.download = name
  a.click()
}

export function shareable(file: File) {
  try {
    return !!navigator.share && !!navigator.canShare?.({ files: [file] })
  } catch {
    return false
  }
}
