import { downloadTarget } from './file-download'
import { tr, formatLocale } from './i18n.ts'
import type { DraftUploads, UploadState } from './draft-uploads'
import { copyPicture } from './image-copy'
import { useEffect, useState, useRef } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import {
  Film,
  Play,
  X,
  ZoomIn,
  ZoomOut,
  Download,
  Copy,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { UploadBadge, FileIcon } from './UploadMotion'
import { Button } from '@/components/ui/button'
import { Client, Room, type Content, type Ev, msg } from './matrix'

export const batchKey = 'app.tchk.batch'
export const batchLimit = 10
type Group = { id: string; index: number; size: number }
export type Attachment = {
  file: File
  voiceParts?: import('./voice-parts').VoicePart[]
  type: string
  txn: ReturnType<typeof crypto.randomUUID>
  url?: string
  info?: Content
  group?: Group
  sent?: boolean
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((done, fail) => {
    signal.throwIfAborted()
    const t = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      done()
    }, ms)
    function stop() {
      clearTimeout(t)
      fail(signal.reason)
    }
    signal.addEventListener('abort', stop, { once: true })
  })
}

export function assignGroups(files: Attachment[]) {
  for (let start = 0; start < files.length; start += batchLimit) {
    const chunk = files.slice(start, start + batchLimit)
    const id = crypto.randomUUID()
    chunk.forEach(
      (item, index) => (item.group = { id, index, size: chunk.length }),
    )
  }
}

export type Transfer = { loaded: number; total: number; confirmed: number; count: number }
export async function sendFiles(
  c: Client,
  r: Room,
  files: Attachment[],
  caption: string,
  quote: string,
  signal: AbortSignal,
  report: (s: string) => void,
  uploads: DraftUploads,
) {
  await uploads.ready(files, signal)
  signal.throwIfAborted()
  await c.check(r)
  if (!files[0].group) assignGroups(files)
  const groups = new Map<string, Attachment[]>()
  for (const file of files) {
    const id = file.group!.id
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(file)
  }
  let sent = 0,
    part = 0
  for (const group of groups.values()) {
    const title =
      groups.size > 1 ? tr('uploadGroup', {current: ++part, total: groups.size}) + ' · ' : ''
    for (const item of group) {
      const o: Content = {
        msgtype: item.type,
        filename: item.file.name,
        body: sent === 0 && caption ? caption : item.file.name,
        url: item.url,
        info: { mimetype: item.file.type, size: item.file.size, ...item.info },
      }
      if (item.type === 'm.audio') {
        o['org.matrix.msc3245.voice'] = {}
        o['org.matrix.msc1767.audio'] = item.info
      }
      if (files.length > 1 || item.group!.size > 1) o[batchKey] = item.group
      if (quote && item.group!.id === files[0].group!.id)
        o['m.relates_to'] = { 'm.in_reply_to': { event_id: quote } }
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted()
        report(title + tr('sendingCount', {current: sent + 1, total: files.length}))
        try {
          await c.send(r, o, msg, item.txn)
          break
        } catch (e) {
          const error = e as { status?: number; retry?: number }
          if (error.status !== 429 || attempt >= 4) throw e
          const ms = Math.max(1000, error.retry || 2000)
          report(
            title +
              tr('retryIn', {seconds: Math.ceil(ms / 1000)}),
          )
          await delay(ms, signal)
        }
      }
      item.sent = true
      sent++
    }
    // Allow the agent bridge to finish assembling the previous album.
    if (sent < files.length && !c.demo && r.profile.commands && r !== c.saved) {
      report(title + tr('nextGroup'))
      await delay(3500, signal)
    }
  }
}

function Preview({ item }: { item: Attachment }) {
  const [src, set] = useState('')
  const [watch, open] = useState(false)
  const [frame, setFrame] = useState(false)
  useEffect(() => {
    if (item.type === 'm.file') return
    const url = URL.createObjectURL(item.file)
    set(url)
    return () => URL.revokeObjectURL(url)
  }, [item.file, item.type])
  if (item.type === 'm.file') return <FileIcon file={item.file} />
  if (!src) return null
  if (item.type === 'm.video')
    return (
      <>
        <Button
          variant="ghost"
          size="icon-sm"
          className="draft-video"
          title={tr('viewVideo') + item.file.name}
          onClick={() => open(true)}
        >
          <video
            src={src + '#t=0.1'}
            muted
            playsInline
            preload="metadata"
            aria-hidden="true"
            onLoadedData={() => setFrame(true)}
            onError={() => setFrame(false)}
          />
          {frame ? <Play fill="currentColor" /> : <Film />}
        </Button>
        <Dialog open={watch} onOpenChange={open}>
          {watch && (
            <DialogContent className="sm:max-w-[min(90vw,800px)]">
              <DialogTitle className="truncate pr-8">
                {item.file.name}
              </DialogTitle>
              <video
                controls
                playsInline
                preload="metadata"
                className="max-h-[72dvh] w-full rounded-lg"
                src={src}
              />
            </DialogContent>
          )}
        </Dialog>
      </>
    )
  return <ImagePreview src={src} name={item.file.name} draft />
}

type Slide = { src: string; name: string }

export function ImagePreview({
  src,
  name,
  draft = false,
  retry,
}: Slide & { draft?: boolean; retry?: () => void }) {
  const [open, show] = useState(false)
  const [zoom, enlarge] = useState(false)
  const cursor = useRef<{
    box: HTMLTextAreaElement
    start: number
    end: number
  } | null>(null)

  const [slides, setSlides] = useState<Slide[]>([])
  const [index, setIndex] = useState(0)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const active = slides[index] ?? { src, name }
  function move(delta: number) {
    if (slides.length < 2) return
    enlarge(false)
    setIndex((i) => (i + delta + slides.length) % slides.length)
  }
  function openPhoto() {
    const button = trigger.current
    if (!button) return
    const box = button.closest('footer')?.querySelector('textarea')
    cursor.current = box
      ? { box, start: box.selectionStart, end: box.selectionEnd }
      : null
    // Use only images loaded in this album, in display order. The owning
    // media components keep the object URLs alive while the dialog is open.
    const album = button.closest('.album')
    const photos = Array.from(
      album?.querySelectorAll<HTMLImageElement>('.picture img') ?? [],
    )
    setSlides(photos.map((img) => ({ src: img.src, name: img.alt })))
    setIndex(
      Math.max(
        0,
        photos.findIndex((img) => button.contains(img)),
      ),
    )
    enlarge(false)
    show(true)
  }
  const nav = slides.length > 1
  return (
    <>
      <button
        ref={trigger}
        className={draft ? 'draft-image' : 'picture'}
        type="button"
        aria-label={
          retry
            ? tr('retryLoad')
            : src
              ? tr('view') + name
              : tr('loadingImage')
        }
        aria-busy={(!src && !retry) || undefined}
        disabled={!src && !retry}
        onClick={retry ?? openPhoto}
      >
        {retry ? tr('retryLoad') : src && <img src={src} alt={name} />}
      </button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent
          className="draft-view"
          showCloseButton={false}
          onKeyDown={(e) => {
            if (
              !zoom &&
              nav &&
              (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
            ) {
              e.preventDefault()
              move(e.key === 'ArrowRight' ? 1 : -1)
            }
          }}
          finalFocus={() => {
            if (!draft) return trigger.current ?? false
            const saved = cursor.current
            if (!saved?.box.isConnected || !saved.box.getClientRects().length)
              return false
            saved.box.setSelectionRange(saved.start, saved.end)
            return saved.box
          }}
        >
          <div className="flex items-center gap-1 pl-3">
            <DialogTitle className="flex-1 truncate text-sm">
              {active.name}
            </DialogTitle>
            <Button
              variant="ghost"
              size="icon"
              aria-label={tr('copyImage')}
              title={tr('copyImage')}
              onClick={() => void copyPicture(async () => active.src)}
            >
              <Copy />
            </Button>
            {!draft && (
              <a
                className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-muted"
                aria-label={tr('downloadImage')}
                title={tr('downloadImage')}
                {...downloadTarget}
                href={active.src}
                download={active.name.replace(/[\/]/g, '_')}
              >
                <Download size={17} />
              </a>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={zoom ? tr('fit') : tr('zoomIn')}
              onClick={() => enlarge(!zoom)}
            >
              {zoom ? <ZoomOut /> : <ZoomIn />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={tr('closeViewer')}
              onClick={() => show(false)}
            >
              <X />
            </Button>
          </div>
          <div
            key={index}
            className={'draft-stage' + (zoom ? ' zoomed' : '')}
            onTouchStart={(e) => {
              e.stopPropagation()
              const t = e.touches[0]
              touch.current =
                !zoom && nav && e.touches.length === 1
                  ? { x: t.clientX, y: t.clientY }
                  : null
            }}
            onTouchEnd={(e) => {
              e.stopPropagation()
              const t = e.changedTouches[0],
                start = touch.current
              touch.current = null
              if (!start) return
              const dx = t.clientX - start.x
              if (
                Math.abs(dx) > 50 &&
                Math.abs(dx) > 1.5 * Math.abs(t.clientY - start.y)
              )
                move(dx < 0 ? 1 : -1)
            }}
          >
            <img
              src={active.src}
              alt={active.name}
              onClick={() => enlarge(!zoom)}
            />
          </div>
          {nav && (
            <div className="gallery-nav flex items-center justify-center gap-4">
              <Button
                variant="ghost"
                size="icon"
                aria-label={tr('previousImage')}
                onClick={() => move(-1)}
              >
                <ChevronLeft />
              </Button>
              <span className="tabular-nums" aria-live="polite">
                {index + 1} {tr('of')} {slides.length}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={tr('nextImage')}
                onClick={() => move(1)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

// Fill each image run with pairs and triples. File rows keep their order.
export function tileWidth(batch: Ev[], index: number) {
  return mediaSpan(index, (i) => batch[i]?.content.msgtype === 'm.image')
}

function mediaSpan(index: number, isImage: (i: number) => boolean) {
  if (!isImage(index)) return 6
  let left = index,
    right = index
  while (isImage(left - 1)) left--
  while (isImage(right + 1)) right++
  const count = right - left + 1
  if (count === 1) return 6
  const pairs = (3 - (count % 3)) % 3
  return index - left < 2 * pairs ? 3 : 2
}



export function Tray({
  files,
  state,
  progress,
  remove,
  busy,
  retry,
}: {
  files: Attachment[]
  state: UploadState
  progress: string
  remove: (item: Attachment) => void
  busy: boolean
  retry?: () => void
}) {
  const voice = files[0]?.type === 'm.audio'
  const attachments = voice ? files.slice(1) : files
  const mixed = attachments.some((item) => item.type !== 'm.image')
  const many = attachments.length > 1
  const size = attachments.reduce((sum, item) => sum + item.file.size, 0)
  const strip = useRef<HTMLDivElement>(null)
  const current = attachments.find(
    (item) => state.items?.get(item.txn)?.status === 'loading',
  )
  useEffect(() => {
    const node = strip.current
    if (!node || !current || node.scrollHeight <= node.clientHeight) return
    const tile = node.querySelector<HTMLElement>(
      '[data-state="loading"]',
    )?.closest<HTMLElement>('.attachment')
    if (!tile) return
    // Scroll only the attachment tray, never the chat or the page.
    const bounds = node.getBoundingClientRect()
    const rect = tile.getBoundingClientRect()
    const delta =
      rect.bottom > bounds.bottom
        ? rect.bottom - bounds.bottom
        : rect.top < bounds.top
          ? rect.top - bounds.top
          : 0
    if (Math.abs(delta) > 1)
      node.scrollBy({
        top: (delta * node.offsetHeight) / bounds.height,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      })
  }, [current?.txn])
  const status = progress || state.label
  const transfer = state.transfer
  const percent = state.complete ? 100
    : transfer?.loaded && transfer.total > 0
      ? Math.min(99, Math.floor(100 * transfer.loaded / transfer.total))
      : undefined
  const indicator = state.confirming ? tr('waitingMatrix')
    : percent !== undefined ? percent + '%' : transfer ? tr('uploading') : ''
  const showNotice = retry || progress.includes(tr('rateLimit')) ||
    state.label.startsWith(tr('uploadAfter'))
  // A voice-only draft has no thumbnail tray. Keep its live announcement
  // and still show errors and retry actions when present.
  if (!attachments.length && !showNotice)
    return <div className="sr-only" role="status">{status}</div>
  return (
    <div
      className="file-tray"
      data-list={(attachments.length > batchLimit && !mixed) || undefined}
      data-grid={mixed || undefined}
    >
      <div className="sr-only" role="status">
        {status}
      </div>
      {showNotice && (
        <div className="upload-notice">
          {status}
          {retry && (
            <Button size="xs" variant="outline" onClick={retry}>
              {tr('retry')}
            </Button>
          )}
        </div>
      )}
      {!!attachments.length && (
        <div className="draft-summary">
          <b>
            {tr(mixed ? 'fileCount' : 'photoCount', { count: attachments.length })}
          </b>
          <span className="draft-size">{size >= 1048576
            ? (size / 1048576).toLocaleString(formatLocale(), {
                maximumFractionDigits: 1,
              }) + tr('mbSuffix')
            : Math.ceil(size / 1024) + tr('kbSuffix')}</span>
          {indicator && (
            <span className="draft-progress">
              {indicator}
            </span>
          )}
        </div>
      )}
      <div
        ref={strip}
        className={many ? 'file-strip' : ''}
        data-files={attachments.length}
      >
        {attachments.map((item, i) => {
          const upload = state.items?.get(item.txn)
          const removable = !busy || upload?.status === 'loading'
          const label = many || voice ? tr('removePrefix') + item.file.name : tr('remove')
          return (
            <div
              key={item.txn}
              className="attachment"
              data-draft-id={item.txn}
              data-type={item.type}
              title={item.file.name}
              style={
                !mixed && attachments.length > batchLimit
                  ? {
                      gridColumn:
                        'span ' + mediaSpan(i, (n) => !!attachments[n]),
                    }
                  : undefined
              }
            >
              <div className="draft-window">
                <Preview item={item} />
                <UploadBadge
                  upload={upload}
                  label={label}
                  name={item.file.name}
                  remove={removable ? () => remove(item) : undefined}
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Group only consecutive attachments from the same sender, never across rooms.
// Matrix agents can send consecutive images without a Dialogs batch ID.
// Only infer a group for incoming images. Never hide a second caption or reply.
function batchInfo(c: Content, legacy?: string) {
  return c[batchKey] ?? (legacy ? c[legacy] : undefined)
}
function standalonePhoto(e: Ev, uid: string, legacy?: string) {
  const c = e.content
  return (
    e.sender !== uid &&
    e.type === msg &&
    c.msgtype === 'm.image' &&
    !!c.url &&
    !batchInfo(c, legacy) &&
    !c['m.relates_to']
  )
}
const dayInMoscow = (ms: number) => Math.floor((ms + 10800000) / 86400000)
export function albums(events: Ev[], uid: string, legacy?: string) {
  const result = new Map<string, Ev[]>()
  let group: Ev[] = []
  for (const event of events) {
    const info = batchInfo(event.content, legacy)
    if (standalonePhoto(event, uid, legacy)) {
      const prev = group.at(-1)
      const c = event.content
      if (
        !prev ||
        prev.sender !== event.sender ||
        !standalonePhoto(prev, uid, legacy) ||
        group.length >= batchLimit ||
        event.origin_server_ts - prev.origin_server_ts > 60000 ||
        dayInMoscow(prev.origin_server_ts) !==
          dayInMoscow(event.origin_server_ts) ||
        (c.filename && c.body && c.filename !== c.body)
      )
        group = []
      group.push(event)
      result.set(event.event_id, group)
      continue
    }
    if (
      !event.content.url ||
      typeof info?.id !== 'string' ||
      !Number.isInteger(info.index) ||
      info.index < 0 ||
      info.index >= batchLimit
    ) {
      group = []
      continue
    }
    const last = group.at(-1)
    const previous = last && batchInfo(last.content, legacy)
    if (
      !last ||
      last.sender !== event.sender ||
      group.length >= batchLimit ||
      previous?.id !== info.id ||
      previous.index + 1 !== info.index
    )
      group = []
    group.push(event)
    result.set(event.event_id, group)
  }
  return result
}
