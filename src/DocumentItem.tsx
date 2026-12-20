import { useEffect, useRef, useState } from 'react'
import { FileDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from './i18n.ts'
import { type Client, type Content } from './matrix'
import { Panel } from './panels'
import { downloadLink, ios, shareable } from './file-download'

function save(blob: Blob, name: string) {
  // Never navigate to active document content in the app's origin.
  const url = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'))
  try {
    downloadLink(url, name)
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}

export function DocumentItem({ c, content, onError }: {
  c: Client
  content: Content
  onError: (error: unknown) => void
}) {
  const name = String(content.filename || content.body || tr('file')).replace(/[/\\]/g, '_')
  const pending = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState<{ file: File, share: boolean }>()
  useEffect(() => () => pending.current?.abort(), [])

  async function open(file: File, share: boolean) {
    setReady(undefined)
    if (!share) {
      save(file, name)
      return
    }
    try {
      await navigator.share({ files: [file] })
    } catch (error) {
      // Cancelling the sheet must never start a second download.
      if ((error as Error)?.name !== 'AbortError')
        setReady({ file, share: false })
    }
  }

  async function download() {
    if (pending.current) return
    const ctrl = new AbortController()
    pending.current = ctrl
    setBusy(true)
    try {
      if (c.demo && content.url.startsWith('blob:')) {
        // Demo URLs belong to the local draft and survive repeated downloads.
        downloadLink(content.url, name)
        return
      }
      const blob = await c.mediaBlob(content.url, ctrl.signal)
      ctrl.signal.throwIfAborted()
      if (!ios) return save(blob, name)
      const file = new File([blob], name, { type: blob.type })
      const share = shareable(file)
      // A slow download may outlive the tap. Use the prepared file on the next one.
      if (navigator.userActivation?.isActive === false) setReady({ file, share })
      else await open(file, share)
    } catch (error) {
      if (!ctrl.signal.aborted) onError(error)
    } finally {
      pending.current = null
      if (!ctrl.signal.aborted) setBusy(false)
    }
  }

  return (
    <>
      <Button variant="ghost" className="download" onClick={download} disabled={busy} aria-busy={busy}>
        <FileDown />
        {name}
      </Button>
      {ready && (
        <Panel title={tr('file')} close={() => setReady(undefined)}>
          <p className="text-sm break-all">{name}</p>
          <Button onClick={() => void open(ready.file, ready.share)}>
            {tr(ready.share ? 'saveOriginal' : 'openOriginal')}
          </Button>
        </Panel>
      )}
    </>
  )
}
