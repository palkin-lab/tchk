import { onPhone } from './mobile-flight'
import { DocumentItem } from './DocumentItem'
import { tr, ui } from './i18n.ts'
import { FoldText } from './FoldText'
import { VideoItem } from './VideoItem'
import { cachedMedia } from './media-cache'
import { pastedMessage } from './message-clipboard'
import { flushSync } from 'react-dom'
import { prepareCodeBlocks, copyCode } from './code-copy'
import { prepareTables, TableViewer, useChatTables, type ChatTable } from './chat-tables'
import { DraftUploads, type UploadState } from './draft-uploads'
import { editorHeight } from './editor-height'
import { ComposeIcon } from './MicroMotion'
import { RecordingWave, sampleMs, type Signal } from './RecordingWave'
import { VoiceDraft, VoiceMessage } from './VoiceDraft'
import type { FileReceiver } from './file-drop'
import { Tray, ImagePreview, sendFiles, type Attachment } from './attachments'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useId,
  useImperativeHandle,
} from 'react'
import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import hl from 'highlight.js/lib/common'
import {
  Play,
  Pause,
  Trash2,
  Paperclip,
  Mic,
  Image as Picture,
  File as Doc,
  X,
} from 'lucide-react'
import {
  Client,
  Room,
  type Content,
  type Ev,
  body,
  msg,
  poll,
  start,
  plain,
} from './matrix'
const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  highlight: (s, lang) =>
    lang && hl.getLanguage(lang)
      ? hl.highlight(s, { language: lang }).value
      : '',
}).disable('lheading')
md.renderer.rules.image = (t, i) =>
  md.utils.escapeHtml(t[i].content || tr('image'))
md.renderer.rules.table_open = () => '<div class="table"><table>'
md.renderer.rules.table_close = () => '</table></div>'
md.renderer.rules.link_open = (tokens, i, options, _env, self) => {
  const t = tokens[i]
  if (!/^https?:\/\//i.test(String(t.attrGet('href') || '')))
    t.attrSet('href', '#')
  t.attrSet('target', '_blank')
  t.attrSet('rel', 'noopener noreferrer')
  return self.renderToken(tokens, i, options)
}
export const err = (e: unknown) =>
  toast.error(
    e instanceof Error && !(e instanceof TypeError)
      ? e.message
      : tr('networkError'),
  )
const previewLimit = 600
const graphemes =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ru') : null

// Cut the rendered text so that links and formatting remain valid. Never
// expose a copy button for a partially visible code block.
function messagePreview(el: HTMLElement) {
  const text = (el.textContent || '').trimEnd()
  if (text.length <= previewLimit) return
  let end = 0
  if (graphemes) {
    let count = 0
    for (const part of graphemes.segment(text)) {
      if (count++ === previewLimit) break
      end += part.segment.length
    }
  } else end = Array.from(text).slice(0, previewLimit).join('').length
  if (end >= text.length) return
  const copy = el.cloneNode(true) as HTMLElement
  const nodes = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT)
  while (nodes.nextNode()) {
    const n = nodes.currentNode
    const size = n.textContent?.length || 0
    if (end > size) {
      end -= size
      continue
    }
    const tail = document.createRange()
    tail.setStart(n, end)
    tail.setEnd(copy, copy.childNodes.length)
    tail.deleteContents()
    n.textContent += '…'
    return copy.innerHTML
  }
}

export function Text({
  value,
  term,
  mine,
  reveal,
  onToggle,
}: {
  value: string
  term: string
  mine: boolean
  reveal: boolean
  onToggle: () => () => void
}) {
  const id = useId()
  const [expanded, expand] = useState(false)
  useLayoutEffect(() => {
    if (reveal) expand(true)
  }, [reveal])
  const html = useMemo(() => {
    const el = document.createElement('div')
    el.innerHTML = DOMPurify.sanitize(md.render(value), {
      USE_PROFILES: { html: true },
      ADD_ATTR: ['target'],
    })
    if (term) {
      const it = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      const nodes: Node[] = []
      while (it.nextNode()) nodes.push(it.currentNode)
      const regex = new RegExp(
        term.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'),
        'gi',
      )
      for (const n of nodes) {
        const s = n.textContent || '',
          frag = document.createDocumentFragment()
        let k = 0
        for (const m of s.matchAll(regex)) {
          const mark = document.createElement('mark')
          mark.textContent = m[0]
          frag.append(s.slice(k, m.index), mark)
          k = m.index + m[0].length
        }
        if (k) {
          frag.append(s.slice(k))
          n.parentNode?.replaceChild(frag, n)
        }
      }
    }
    const preview =
      mine && value.length > previewLimit ? messagePreview(el) : undefined
    prepareCodeBlocks(el)
    const tables = prepareTables(el)
    return { full: el.innerHTML, preview, tables }
  }, [value, term, mine, ui.language])
  const [detail, setDetail] = useState<ChatTable>()
  const shown = expanded ? html.full : (html.preview ?? html.full)
  const mdRoot = useChatTables(shown)
  return (
    <>
      <div
        id={id}
        className="md" dir="auto"
        ref={mdRoot}
        onClick={(e) => {
          const b = e.target as HTMLElement
          const index = b.closest<HTMLElement>('[data-expand-table]')?.dataset.expandTable
          if (index !== undefined) setDetail(html.tables[Number(index)])
          const copy = b.closest<HTMLButtonElement>('pre button.code-copy')
          if (copy) void copyCode(copy)
        }}
        dangerouslySetInnerHTML={{
          __html: shown,
        }}
      />
      {detail && <TableViewer data={detail} close={() => setDetail(undefined)} />}
      {html.preview && (
        <FoldText
          id={id}
          preview={html.preview}
          expanded={expanded}
          expand={expand}
          onToggle={onToggle}
        />
      )}
    </>
  )
}
export function Media({
  c,
  content: o,
  local,
}: {
  c: Client
  content: Content
  local?: File
}) {
  const localMedia = useRef(local)
  const [url, set] = useState(''),
    [error, fail] = useState(false),
    [retry, reload] = useState(0)
  const video = o.msgtype === 'm.video',
    audio = o.msgtype === 'm.audio',
    image = o.msgtype === 'm.image'
  useEffect(() => {
    if (!audio && !image) return
    let gone = false,
      link = ''
    const kind = image ? 'image' : 'audio'
    if (localMedia.current && !retry) {
      const file = localMedia.current
      if (!c.demo && o.url?.startsWith('mxc://'))
        void cachedMedia(c, kind, o.url, async () => file).catch(() => {})
      const src = URL.createObjectURL(file)
      set(src)
      return () => URL.revokeObjectURL(src)
    }
    const ctrl = new AbortController()
    const loading = c.demo
      ? c.media(o.url)
      : cachedMedia(c, kind, o.url, () => c.mediaBlob(o.url, ctrl.signal), ctrl.signal)
          .then(({ blob }) => URL.createObjectURL(blob))
    loading
      .then((u) => {
        link = u
        if (!gone) set(u)
        else if (!c.demo) URL.revokeObjectURL(u)
      })
      .catch(() => { if (!gone) fail(true) })
    return () => {
      gone = true
      ctrl.abort()
      if (link && !c.demo) URL.revokeObjectURL(link)
    }
  }, [o.url, retry, audio, image])
  function retryLoad() {
    fail(false)
    reload(retry + 1)
  }
  // Keep the actual preview mounted. Removing a group of placeholders
  // before inserting the images can briefly clamp WebKit's scrollTop.
  if (image)
    return (
      <ImagePreview
        src={url}
        name={String(o.filename || o.body || tr('image'))}
        retry={error ? retryLoad : undefined}
      />
    )
  if (error)
    return (
      <Button variant="ghost" onClick={retryLoad}>
        {tr('retryLoad')}
      </Button>
    )
  if (video) return <VideoItem key={o.url} c={c} content={o} local={local} />
  if (!audio) return <DocumentItem key={o.url} c={c} content={o} onError={err} />
  if (o['org.matrix.msc3245.voice'])
    return (
      <VoiceMessage src={url} info={o['org.matrix.msc1767.audio'] || o.info} />
    )
  return (
    <audio
      controls
      preload={url ? 'metadata' : 'none'}
      src={url || undefined}
      aria-busy={!url || undefined}
    />
  )
}
export function Vote({
  c,
  r,
  e,
  rels,
}: {
  c: Client
  r: Room
  e: Ev
  rels: Ev[]
}) {
  const q = e.content[start],
    v =
      rels
        .filter((a) => a.type === poll + 'response' && a.sender === c.uid)
        .at(-1)?.content[poll + 'response']?.answers || []
  const end = rels.some((a) => a.type === poll + 'end' && a.sender === e.sender)
  const [picked, choose] = useState<string[]>(v),
    [busy, set] = useState(false)
  if (!q || !Array.isArray(q.answers)) return null
  return (
    <div className="poll">
      <strong>{q.question?.[plain]}</strong>
      {q.answers.map((a: Content) => (
        <Button
          variant="ghost"
          key={a.id}
          disabled={busy || end}
          className={picked.includes(a.id) ? 'sel' : ''}
          onClick={() =>
            choose(
              picked.includes(a.id)
                ? picked.filter((x) => x !== a.id)
                : [...picked, a.id].slice(-(q.max_selections || 1)),
            )
          }
        >
          {a[plain]}
        </Button>
      ))}
      <Button
        variant="ghost"
        disabled={!picked.length || busy || end}
        onClick={() => {
          set(true)
          c.send(
            r,
            {
              [poll + 'response']: { answers: picked },
              'm.relates_to': { rel_type: 'm.reference', event_id: e.event_id },
            },
            poll + 'response',
          )
            .catch(err)
            .finally(() => set(false))
        }}
      >
        {end ? tr('pollClosed') : v.length ? tr('changeVote') : tr('vote')}
      </Button>
    </div>
  )
}
export const blockers = new Set<string>()
let occupied = ''

type Props = {
  fileReceiver: React.Ref<FileReceiver>
  c: Client
  r: Room
  quote: string
  hideQuote: boolean
  showQuote: () => void
  reply: (id: string) => void
  previewText: (txn: string, content: Content, box: DOMRect) => void
  beginAttachments: (files: Attachment[], field: HTMLElement) => (ok: boolean) => void
  finishText: (failed: boolean) => void
  beforeSend: () => void
}
export function Composer({
  c,
  r,
  quote,
  hideQuote,
  showQuote,
  reply,
  beforeSend,
  previewText,
  beginAttachments,
  finishText,
  fileReceiver,
}: Props) {
  const store = c.prefix + r.key + ':draft'
  const [text, write] = useState(() => c.storage.getItem(store) || ''),
    [files, attach] = useState<Attachment[]>([]),
    [progress, report] = useState('')
  const a = files[0]
  const [mode, record] = useState(''),
    [ms, tick] = useState(0),
    signal = useRef<Signal>({ bars: [], sampledAt: 0 }),
    [sending, setBusy] = useState(false),
    [failure, fail] = useState('')
  const track = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null),
    picker = useRef<HTMLInputElement>(null),
    kind = useRef(''),
    rec = useRef<MediaRecorder | null>(null)
  const [initialTicket] = useState(() => c.storage.getItem(store + ':txn') || '')
  const ticket = useRef(initialTicket),
    guard = useRef(false)
  // The submitted draft and its retry ID stay intact until Matrix acknowledges it.
  const nextKey = store + ':following'
  const [initialFollowing] = useState(() => c.storage.getItem(nextKey) || '')
  const following = useRef(initialFollowing)
  function setFollowing(value: string) {
    following.current = value
    if (value) c.storage.setItem(nextKey, value)
    else c.storage.removeItem(nextKey)
  }
  const [draftUpload, setDraftUpload] = useState<UploadState>({ label: '' })
  const [uploads] = useState(() => new DraftUploads(c, r, setDraftUpload))
  useLayoutEffect(() => { uploads.sync(files) }, [files, uploads])
  useLayoutEffect(() => () => uploads.sync([]), [uploads])
  const [uploading, upload] = useState<AbortController>()
  const pending = useRef<Attachment[] | null>(null)
  function forget() {
    ticket.current = ''
    c.storage.removeItem(store + ':txn')
  }
  const ready = !!(text.trim() || a)
  const hasVoice = a?.type === 'm.audio'
  const fieldRef = useRef<HTMLDivElement>(null)
  const hasFiles = !!a
  const submitted = useRef({ caption: '', scrollTop: 0 })
  const pendingText = useRef<HTMLDivElement>(null)
  const [composingNext, setComposingNext] = useState(false)
  const caption = sending && hasFiles && !hasVoice ? submitted.current.caption : ''
  const splitDraft = !!caption && (!!text || composingNext)
  useLayoutEffect(() => {
    const copy = pendingText.current
    const field = fieldRef.current
    if (!caption || !copy || !field) return
    const chat = field.closest<HTMLElement>('.chat')!
    const head = chat.querySelector<HTMLElement>('.chat-head')!
    // A software keyboard or a split panel can leave less space than 100dvh.
    // Keep the text visible and let the thumbnail list take the remaining space.
    const measure = () => {
      const room = chat.clientHeight - head.offsetHeight
      field.style.setProperty('--draft-room', Math.max(0, room) + 'px')
    }
    measure()
    copy.scrollTop = submitted.current.scrollTop
    const observer = new ResizeObserver(measure)
    observer.observe(chat)
    observer.observe(head)
    return () => {
      observer.disconnect()
      field.style.removeProperty('--draft-room')
    }
  }, [caption])
  const landing = useRef(false)
  const offerVoice = !!a && !hasVoice && !text.trim() && !sending
  function change(t: string) {
    forget()
    fail('')
    write(t)
    if (t) c.storage.setItem(store, t)
    else c.storage.removeItem(store)
  }
  const prev = useRef(quote)
  // Removing a reply clears its Matrix relation immediately. Only a non-interactive
  // copy of the label remains while the field returns to its original height.
  const [closing, setClosing] = useState('')
  const replyRow = useRef<HTMLDivElement>(null)
  const rowMotion = useRef<Animation | undefined>(undefined)
  const rowProgress = useRef(quote ? 1 : 0)
  function dismissReply() {
    if (replyRow.current && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      setClosing(quote)
    reply('')
  }
  useLayoutEffect(() => {
    if (closing && (quote || mode || hasVoice || hideQuote || sending)) {
      setClosing('')
      return
    }
    const row = replyRow.current
    const end = quote ? 1 : 0
    const start = rowProgress.current
    rowProgress.current = end
    if (!row || start === end || document.hidden ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (closing) setClosing('')
      return
    }
    const height = parseFloat(getComputedStyle(row).height)
    const margin = parseFloat(getComputedStyle(row).marginBottom)
    const at = (v: number) => ({
      marginBottom: (v * (height + margin) - height) + 'px',
      opacity: v,
      clipPath: 'inset(0 0 ' + (100 * (1 - v)) + '%)',
    })
    const motion = row.animate([at(start), at(end)], {
      id: 'reply-height', duration: 180, easing: 'cubic-bezier(.333333,1,.666667,1)',
      fill: 'both',
    })
    rowMotion.current = motion
    motion.onfinish = () => {
      if (closing) setClosing('')
      else motion.cancel()
      rowMotion.current = undefined
    }
    return () => {
      if (rowMotion.current !== motion) return
      const progress = motion.effect?.getComputedTiming().progress ?? 1
      rowProgress.current = start + (end - start) * progress
      motion.onfinish = null
      motion.cancel()
      rowMotion.current = undefined
    }
  }, [!!quote, closing, mode, hasVoice, hideQuote, sending])
  useEffect(() => {
    if (quote !== prev.current) {
      prev.current = quote
      forget()
      if (quote && !mode) box.current?.focus()
    }
  }, [quote])
  const sendingText = useRef(false)
  const fitEditor = useRef<((joined: boolean) => void) | null>(null)
  useLayoutEffect(() => {
    const editor = box.current
    if (!editor) return
    const height = editorHeight(editor, track.current!)
    fitEditor.current = (joined) => {
      height.fit(sendingText.current, landing.current || ((joined || onPhone()) && sendingText.current))
      landing.current = false
      sendingText.current = false
    }
    return () => {
      fitEditor.current = null
      height.dispose()
    }
  }, [mode, hasVoice])
  useLayoutEffect(() => {
    // Native typing already set value. Reflect only external edits (restore,
    // commands, send, retry) without React rewriting the textarea's text node.
    const editor = box.current
    if (editor && editor.value !== text) editor.value = text
    fitEditor.current?.(!!quote)
  }, [text, mode, hasVoice, offerVoice, quote, hideQuote, hasFiles, splitDraft])
  useEffect(() => {
    if (mode || sending || a || failure) blockers.add(r.key)
    return () => {
      blockers.delete(r.key)
    }
  }, [mode, sending, a, failure])
  // Closing the field cannot dismiss an OS permission prompt. Dispose of
  // any late stream without touching a newer recording, even in the same room.
  const releaseMic = useRef<(() => void) | null>(null)
  useEffect(() => () => releaseMic.current?.(), [])
  function cancelMicRequest() {
    releaseMic.current?.()
    record('')
  }
  async function begin() {
    if (guard.current || mode || hasVoice || text.trim()) return
    if (occupied) return toast.error(tr('micInUse'))
    occupied = r.key
    record('ask')
    fail('')
    tick(0)
    let stream: MediaStream | undefined, ctx: AudioContext | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    const release = () => {
      if (releaseMic.current !== release) return
      releaseMic.current = null
      clearInterval(timer)
      const recorder = rec.current
      rec.current = null
      if (recorder) {
        recorder.onstart = recorder.onstop = recorder.onerror = null
        if (recorder.state !== 'inactive') recorder.stop()
      }
      stream?.getTracks().forEach((t) => t.stop())
      void ctx?.close()
      occupied = ''
    }
    releaseMic.current = release
    try {
      if (!window.MediaRecorder || !navigator.mediaDevices) throw Error()
      ctx = new AudioContext()
      await ctx.resume()
      if (releaseMic.current !== release) return
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (releaseMic.current !== release) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      forget()
      const m = new MediaRecorder(stream),
        parts: Blob[] = []
      rec.current = m
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      ctx.createMediaStreamSource(stream).connect(analyser)
      const buffer = new Uint8Array(analyser.fftSize)
      let elapsed = 0,
        last = performance.now(),
        cancel = false
      const bars: number[] = []
      signal.current = { bars, sampledAt: 0 }
      const update = () => {
        const now = performance.now()
        elapsed += now - last
        last = now
        tick(Math.floor(elapsed / 1000) * 1000)
      }
      const sample = () => {
        if (m.state !== 'recording') return
        update()
        analyser.getByteTimeDomainData(buffer)
        const volume = Math.min(
          1,
          Math.sqrt(
            buffer.reduce((sum, x) => sum + (x - 128) ** 2, 0) / buffer.length,
          ) / 44,
        )
        bars.push(Math.round(volume * 1024))
        signal.current.sampledAt = last
      }
      m.onstart = () => {
        if (releaseMic.current !== release) return
        last = performance.now()
        sample()
        timer = setInterval(sample, sampleMs)
        record('live')
      }
      m.onpause = update
      m.onresume = () => {
        last = performance.now()
      }
      m.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data)
      }
      m.onerror = () => {
        cancel = true
        fail(tr('interrupted'))
      }
      m.onstop = () => {
        if (releaseMic.current !== release) return
        release()
        record('')
        if (cancel) return
        if (!parts.length) return fail(tr('emptyRecording'))
        const mime = (m.mimeType || parts[0].type).split(';')[0],
          ext = mime.includes('mp4')
            ? 'm4a'
            : mime.includes('ogg')
              ? 'ogg'
              : 'webm'
        // Keep the recording in the first batch, even for long file lists.
        attach((old) => [
          {
            txn: crypto.randomUUID(),
            file: new File(parts, tr('voiceFilename') + ext, { type: mime }),
            type: 'm.audio',
            info: {
              duration: Math.round(elapsed),
              waveform: bars.filter(
                (_, i) => i % Math.max(1, Math.ceil(bars.length / 100)) === 0,
              ),
            },
          },
          ...old.map((item) => ({ ...item, group: undefined })),
        ])
      }
      m.start()
    } catch {
      if (releaseMic.current !== release) return
      release()
      record('')
      fail(
        tr('micUnavailable'),
      )
    }
  }
  // Release the device synchronously. Only the inert, frozen controls
  // remain above the restored composer for the duration of the transition.
  const recorderField = useRef<HTMLDivElement>(null)
  // Remove the file immediately. Keep only its inert controls for the crossfade.
  const [leavingVoice, setLeavingVoice] = useState<Attachment>()
  const preview = hasVoice ? a : leavingVoice
  useLayoutEffect(() => {
    if (!leavingVoice) return
    const field = fieldRef.current
    const player = field?.parentElement?.querySelector<HTMLElement>('.voice-preview[inert] .row')
    if (!field || !player || mode || hasVoice) {
      setLeavingVoice(undefined)
      return
    }
    const exit = player.animate([{ opacity: 1 }, { opacity: 0 }], {
      id: 'voice-remove-preview', duration: 175, easing: 'ease-in-out', fill: 'both',
    })
    // The textarea paints the glass background. Only its hint may fade.
    const controls = Array.from(field.querySelectorAll('.primary'), el =>
      el.animate([{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], {
        id: 'voice-restore-input', duration: 175, delay: 85, easing: 'ease-out', fill: 'backwards',
      }),
    )
    const finish = () => setLeavingVoice(undefined)
    const motion = controls[0] ?? exit
    motion.onfinish = motion.oncancel = finish
    return () => {
      motion.onfinish = motion.oncancel = null
      exit.cancel()
      for (const control of controls) control.cancel()
    }
  }, [leavingVoice, mode, hasVoice])
  const [returnHeight, setReturnHeight] = useState(0)
  const returning = returnHeight > 0 && !mode
  const paused = mode === 'paused' || returning
  function discardRecording() {
    if (mode !== 'paused' || !rec.current) return
    if (!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      setReturnHeight(recorderField.current?.offsetHeight ?? 0)
    releaseMic.current?.()
    record('')
  }
  useLayoutEffect(() => {
    if (!returnHeight) return
    const field = fieldRef.current
    if (!returning || !field) {
      setReturnHeight(0)
      return
    }
    const dx = -field.offsetLeft
    const dy = field.offsetHeight - returnHeight
    field.style.setProperty('--return-left', dx + 'px')
    field.style.setProperty('--return-top', dy + 'px')
    const clip = field.parentElement!.querySelector('.clip-island')!
    const motion = clip.animate([{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], {
      id: 'voice-return', duration: 150, delay: 110, fill: 'both',
      easing: 'cubic-bezier(.24,.76,.25,1)',
    })
    motion.onfinish = motion.oncancel = () => setReturnHeight(0)
    return () => {
      motion.onfinish = motion.oncancel = null
      motion.cancel()
      field.style.removeProperty('--return-left')
      field.style.removeProperty('--return-top')
    }
  }, [returnHeight, returning])
  function stop() {
    const m = rec.current
    if (m && m.state !== 'inactive') {
      m.stop()
      record('stop')
    }
  }
  const micAvailableAt = useRef(0)
  async function send() {
    if (guard.current || mode || !ready) return
    const b = text.trim()
    rowMotion.current?.finish()
    if (closing) setClosing('')
    // An immediate confirmation can turn the send button into the mic between taps.
    micAvailableAt.current = performance.now() + 300
    if (!hasFiles) beforeSend()
    guard.current = true
    sendingText.current = !a
    const field = fieldRef.current
    // A separate batch lets a cancellation change the queue without mutating React state.
    const batch = files.slice()
    pending.current = batch
    const finishAttachments = hasFiles && field ? beginAttachments(batch, field) : undefined
    submitted.current = { caption: hasFiles ? b : '', scrollTop: box.current?.scrollTop ?? 0 }
    setComposingNext(false)
    write(following.current)
    setBusy(true)
    fail('')
    try {
      if (a) {
        const controller = new AbortController()
        upload(controller)
        try {
          await sendFiles(
            c,
            r,
            batch,
            b,
            quote,
            controller.signal,
            report,
            uploads,
          )
        } finally {
          upload(undefined)
          report('')
        }
      } else {
        const o: Content = { msgtype: 'm.text', body: b }
        if (quote) o['m.relates_to'] = { 'm.in_reply_to': { event_id: quote } }
        ticket.current ||= crypto.randomUUID()
        c.storage.setItem(store + ':txn', ticket.current)
        if (box.current) previewText(ticket.current, o, box.current.getBoundingClientRect())
        await c.send(
          r,
          o,
          msg,
          ticket.current as ReturnType<typeof crypto.randomUUID>,
        )
      }
      const confirmed = () => {
        landing.current = !!finishAttachments
        finishAttachments?.(true)
        finishText(false)
        change(following.current)
        setFollowing('')
        attach([])
        reply('')
      }
      // Commit the smaller dock and the album before the first scroll frame.
      if (finishAttachments) flushSync(confirmed)
      else confirmed()
    } catch (e) {
      finishAttachments?.(false)
      finishText(true)
      const pending = batch.filter((file) => !file.sent)
      const delivered = batch.length - pending.length
      if (delivered) {
        attach(pending)
        change('')
        reply('')
      } else write(text)
      if (e instanceof DOMException && e.name === 'AbortError') {
        fail(tr('stoppedUpload') + pending.length)
        return
      }
      const reason =
        e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : tr('deliveryUnknown')
      fail(reason + tr('resend'))
    } finally {
      pending.current = null
      sendingText.current = false
      guard.current = false
      setBusy(false)
    }
  }
  function addFiles(add: Array<File>, type?: string) {
    if (guard.current) return toast.info(tr('waitForSend'))
    if (mode)
      return toast.info(tr('finishVoice'))
    if (!add.length) return
    if (
      type === 'm.image' &&
      add.some((file) => !file.type.startsWith('image/'))
    )
      return toast.error(tr('chooseImages'))
    const more = add.map((file) => ({
      file,
      txn: crypto.randomUUID(),
      type:
        type ||
        (file.type.startsWith('image/')
          ? 'm.image'
          : file.type.startsWith('video/') ||
              (!file.type && /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name))
            ? 'm.video'
            : 'm.file'),
    }))
    attach((old) => [
      ...old.map((item) => ({ ...item, group: undefined })),
      ...more,
    ])
    forget()
    fail('')
    box.current?.focus({ preventScroll: true })
  }
  useImperativeHandle(fileReceiver, () => ({
    isSending: () => guard.current,
    blocked:
      mode
        ? tr('finishVoice')
        : sending
          ? tr('waitForSend')
          : '',
    add: addFiles,
  }))
  function paste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const add = Array.from(e.clipboardData.files)
    const original = !add.length && pastedMessage(
      e.clipboardData.getData('text/plain') || e.clipboardData.getData('text/uri-list'),
    )
    if (!original && !add.length) return
    e.preventDefault()
    if (!original) return addFiles(add)
    const field = e.currentTarget
    // Native insertion retains the browser's undo history.
    if (field === document.activeElement && document.execCommand?.('insertText', false, original)) return
    field.setRangeText(original, field.selectionStart, field.selectionEnd, 'end')
    updateDraft(field.value)
  }
  function updateDraft(value: string) {
    if (!guard.current) change(value)
    else {
      setFollowing(value)
      write(value)
    }
  }
  function removeFile(item: Attachment) {
    if (guard.current) {
      const batch = pending.current
      if (!batch || !uploading || !uploads.canCancel(item.txn)) return
      const index = batch.findIndex(file => file.txn === item.txn)
      if (index === -1) return
      batch.splice(index,1)
      if (!batch.length) uploading.abort()
      uploads.sync(batch)
      attach(batch.slice())
      return
    }
    attach((old) =>
      old.filter((x) => x !== item).map((x) => ({ ...x, group: undefined })),
    )
    forget()
    fail('')
    box.current?.focus({ preventScroll: true })
  }
  function pick(t = '') {
    kind.current = t

    const i = picker.current!
    if (t === 'm.image') i.accept = 'image/*'
    else i.removeAttribute('accept')
    i.value = ''
    i.click()
  }
  const tray = a && (
        <Tray
          files={files}
          state={draftUpload}
          busy={!!uploading}
          progress={progress || draftUpload.label}
          retry={draftUpload.retry && !sending ? () => {
            fail('')
            uploads.sync(files, true)
          } : undefined}
          remove={removeFile}
        />
      )
  const citation = (quote || closing) && !hideQuote ? (
    <div className="quote" ref={mode || hasVoice ? undefined : replyRow} inert={!quote}>
      <Button
        variant="ghost"
        className={quote ? "quote-link origin" : "quote-exit origin"}
        title={tr('goToOriginal')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={showQuote}
      >
        {body(r.events.get(quote || closing)) || tr('original')}
      </Button>
      <Button
        variant="ghost"
        className="quote-dismiss"
        disabled={sending}
        title={tr('removeReply')}
        aria-label={tr('removeReply')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={dismissReply}
      >
        <X />
      </Button>
    </div>
  ) : null
  return (
    <footer data-voice-return={returning || undefined}>
      {!sending && following.current && (
        <div className="flex items-center gap-2 text-sm">
          <span className="grow truncate">
            {tr('nextDraft')} {following.current}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!!a}
            onClick={() => {
              const before = text
              change(following.current)
              setFollowing(before)
              box.current?.focus({ preventScroll: true })
            }}
          >
            {tr('swap')}
          </Button>
        </div>
      )}
      {failure && <div className="error">{failure}</div>}
      {(mode || returning) && (
        <div
          className="recorder compose-field" data-reply="true"
          ref={recorderField}
          inert={returning}
          data-mode={returning ? 'paused' : mode}
          role="group"
          aria-label={tr('voiceFor') + r.name}
        >
          {!returning && citation}
          {!returning && tray}
          {mode === 'ask' ? (
            <div className="row mic-request">
              <Button variant="ghost" aria-label={tr('cancelRecording')} onClick={cancelMicRequest}>
                <X />
              </Button>
              <span role="status">{tr('accessingMic')}</span>
              <span className="mic-wait-icon" aria-hidden="true"><Mic /></span>
            </div>
          ) : (
            <div className="row">
              <Button
                variant="ghost"
                title={tr('cancelRecording')}
                aria-label={tr('cancelRecording')}
                className="record-delete"
                disabled={!paused}
                aria-hidden={!paused}
                onClick={discardRecording}
              >
                <Trash2 />
              </Button>
              <div className="voice-time" role="timer">
                <span className="sr-only">
                  {paused ? tr('pause') : tr('recording')}
                </span>
                {Math.floor(ms / 60000)}:
                {String(Math.floor(ms / 1000) % 60).padStart(2, '0')}
              </div>
              <RecordingWave signal={signal} paused={mode !== 'live'} />
              <Button
                variant="ghost"
                disabled={!returning && !rec.current}
                title={paused ? tr('resume') : tr('pause')}
                aria-label={paused ? tr('resumeRecording') : tr('pause')}
                onClick={() => {
                  const m = rec.current!
                  if (m.state === 'recording') {
                    m.pause()
                    record('paused')
                  } else if (m.state === 'paused') {
                    m.resume()
                    record('live')
                  }
                }}
              >
                {paused ? <Mic /> : <Pause fill="currentColor" strokeWidth={0} />}
              </Button>
              <Button
                size="icon-lg"
                className="primary rounded-full"
                title={tr('finishPreview')}
                aria-label={tr('finishPreview')}
                disabled={!returning && !rec.current}
                onClick={() => stop()}
              >
                <ComposeIcon stop />
              </Button>
            </div>
          )}
        </div>
      )}
      {!mode && (
        <div className="row composer">
          <input
            type="file"
            multiple
            hidden
            ref={picker}
            onChange={(e) =>
              addFiles(Array.from(e.target.files || []), kind.current)
            }
          />
          {matchMedia('(pointer: coarse)').matches ? (
            <Button
              variant="ghost"
              size="icon-lg"
              disabled={sending}
              className="clip-island"
              title={tr('attach')}
              aria-label={tr('attach')}
              onClick={() => pick()}
            >
              <Paperclip className="size-5" />
            </Button>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    disabled={sending}
                    className="clip-island"
                    title={tr('attach')}
                    aria-label={tr('attach')}
                  />
                }
              >
                <Paperclip className="size-5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                className="min-w-48 rounded-xl"
              >
                <DropdownMenuItem
                  className="min-h-10 gap-3"
                  onClick={() => pick('m.image')}
                >
                  <Picture />
                  {tr('image')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="min-h-10 gap-3"
                  onClick={() => pick('m.file')}
                >
                  <Doc />
                  {tr('file')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {preview && (
            <VoiceDraft
              key={preview.txn}
              fieldRef={fieldRef}
              item={preview}
              busy={sending}
              removing={!hasVoice}
              remove={() => {
                if (!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches)
                  setLeavingVoice(preview)
                removeFile(preview)
              }}
              send={() => void send()}
            >
              {hasVoice && citation}
              {hasVoice && tray}
            </VoiceDraft>
          )}
          {!hasVoice && (
            <div ref={fieldRef} className="compose-field" data-reply={!!citation || hasFiles} data-voice-option={offerVoice}>
              {citation}
              {tray}
              {caption && (
                <div
                  className="pending-caption"
                  ref={pendingText}
                  dir="auto"
                  data-following={splitDraft || undefined}
                  onClick={() => {
                    if (splitDraft) return
                    setComposingNext(true)
                    box.current?.focus({ preventScroll: true })
                  }}
                >
                  {caption}
                </div>
              )}
              <textarea
                dir="auto"
                ref={box}
                onBlur={() => { if (composingNext) setComposingNext(false) }}
                placeholder={
                  sending ? tr('nextMessage') : a ? tr('caption') : tr('message')
                }
                aria-label={caption ? tr('nextMessage') : tr('messageFor') + r.name}
                rows={1}
                onPaste={paste}
                onChange={(e) => updateDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.altKey &&
                    !e.nativeEvent.isComposing &&
                    !matchMedia('(pointer:coarse)').matches
                  ) {
                    e.preventDefault()
                    if (ready) void send()
                  }
                }}
              />
              <div ref={track} className="draft-track" aria-hidden="true" hidden><div /></div>
              {offerVoice && (
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="primary voice-option"
                  data-ready="false"
                  title={tr('recordVoice')}
                  aria-label={tr('recordVoice')}
                  onClick={() => void begin()}
                >
                  <Mic />
                </Button>
              )}
              <Button
                size="icon-lg"
                className="primary rounded-full"
                disabled={sending}
                aria-busy={!!uploading || undefined}
                data-ready={ready}
                aria-label={ready ? tr('send') : tr('recordVoice')}
                title={ready ? tr('send') : tr('recordVoice')}
                onMouseDown={(e) => {
                  if (ready && box.current && e.button === 0) e.preventDefault()
                }}
                onClick={() => {
                  if (!ready) {
                    if (performance.now() >= micAvailableAt.current) void begin()
                    return
                  }
                  // Keep an open keyboard via mouseDown, but never summon a dismissed one.
                  if (!matchMedia('(pointer: coarse)').matches)
                    box.current?.focus({ preventScroll: true })
                  void send()
                }}
              >
                {sending && !hasFiles ? '…' : <ComposeIcon send={ready} />}
              </Button>
            </div>
          )}
        </div>
      )}
    </footer>
  )
}
