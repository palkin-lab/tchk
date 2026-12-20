import { tr } from './i18n.ts'
import { toast } from 'sonner'

// Use the full Matrix media object. No screenshot, thumbnail or external URL.
async function png(source: () => Promise<string>, release: boolean) {
  const url = await source()
  const image = new Image()
  const canvas = document.createElement('canvas')
  try {
    if (!url.startsWith('blob:')) throw Error(tr('imageMissing'))
    image.src = url
    await image.decode()
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx || !canvas.width || !canvas.height) throw Error(tr('readError'))
    ctx.drawImage(image, 0, 0)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (data) => (data ? resolve(data) : reject(Error(tr('pngError')))),
        'image/png',
      )
    })
  } finally {
    canvas.width = canvas.height = 0
    if (release) URL.revokeObjectURL(url)
  }
}

export async function copyPicture(
  source: () => Promise<string>,
  release = false,
) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    toast.error(
      tr('imageClipboardUnsupported'),
    )
    return
  }
  // WebKit requires write() within the original click, before the first await.
  const data = png(source, release)
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': data })])
    toast.success(tr('imageCopied'))
  } catch {
    // Some browsers reject the write before consuming the promise.
    void data.catch(() => {})
    toast.error(
      tr('imageCopyFailed'),
    )
  }
}
