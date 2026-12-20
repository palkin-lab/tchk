import { useEffect, useRef, useState } from 'react'
import { Download, Check, RefreshCw, LoaderCircle } from 'lucide-react'
import { FileIcon, splitName } from './UploadMotion'
import { fileSize } from './file-size'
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
  const [base, extension] = splitName(name)
  const size = content.info?.size
  const type = String(content.info?.mimetype || '')
  const [status, setStatus] = useState<'done' | 'failed'>()
  const timer = useRef<number | undefined>(undefined)
  function done() {
    setStatus('done')
    timer.current = window.setTimeout(() => setStatus(undefined), 1600)
  }
  const pending = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState<{ file: File, share: boolean }>()
  useEffect(() => () => {
    pending.current?.abort()
    clearTimeout(timer.current)
  }, [])

  async function open(file: File, share: boolean) {
    setReady(undefined)
    if (!share) {
      save(file, name)
      done()
      return
    }
    try {
      await navigator.share({ files: [file] })
      done()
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
    clearTimeout(timer.current)
    setStatus(undefined)
    setBusy(true)
    try {
      if (c.demo && content.url.startsWith('blob:')) {
        // Demo URLs belong to the local draft and survive repeated downloads.
        downloadLink(content.url, name)
        done()
        return
      }
      const blob = await c.mediaBlob(content.url, ctrl.signal)
      ctrl.signal.throwIfAborted()
      if (!ios) {
        save(blob, name)
        done()
        return
      }
      const file = new File([blob], name, { type: blob.type })
      const share = shareable(file)
      // A slow download may outlive the tap. Use the prepared file on the next one.
      if (navigator.userActivation?.isActive === false) setReady({ file, share })
      else await open(file, share)
    } catch (error) {
      if (!ctrl.signal.aborted) {
        setStatus('failed')
        onError(error)
      }
    } finally {
      pending.current = null
      if (!ctrl.signal.aborted) setBusy(false)
    }
  }

  const Action = busy ? LoaderCircle : status === 'failed' ? RefreshCw : status === 'done' ? Check : Download
  return (
    <>
      <Button
        className="download"
        variant="ghost"
        data-state={busy ? 'loading' : status}
        onClick={download}
        aria-disabled={busy || undefined}
        aria-busy={busy}
        title={name}
        aria-label={(status === 'failed' ? tr('retryDownload') : tr('getDocument') + ' ') + name}
      >
        <div className="document-icon">
          <FileIcon file={{ name, type }}>
            <div className="document-action"><Action /></div>
          </FileIcon>
        </div>
        <div className="document-info">
          <div className="document-name"><bdi>{base}</bdi><span>{extension}</span></div>
          <small>{status === 'failed' ? tr('retry') : Number.isFinite(size) && size >= 0 ? fileSize(size) : tr('file')}</small>
        </div>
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
