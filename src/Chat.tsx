import { ModelLabel } from './ModelLabel'
import { LinkHint } from './LinkHint'
import { positionPin } from './pin-position'
import { useHistoryWindow } from './history-window'
import { ScrollAnchor, WhenCollapsed } from './sidebar'
import { onPhone } from './mobile-flight'
import { clock } from './clock-format.ts'
import { tr, ui } from './i18n.ts'
import { BackChevron } from './BackChevron'
import type { ExitBox } from './workspace-motion'
import { copyMessage } from './message-clipboard'
import { keyboardMotion } from './keyboard-motion'
import { ReactionRow } from './ReactionRow'
import { receiveMessages } from './incoming-motion'
import { MessageMenu, useMessageMenu } from './MessageMenu'
import type { DragHandle } from './fleet-drag'
import { PinDrum } from './PinDrum'
import { Rolling } from './MicroMotion'
import type { MessageKey } from './i18n'
import { quotaLabel, quotaReset } from './quota'
import { QuotaSegments } from './QuotaSegments'
import { LimitMeter } from '@/components/macos/activity-rings'
import { AgentStatus } from './AgentStatus'
import { useReplySwipe } from './reply-swipe'
import { takeReply } from './reply-flight'
import { capturePhotos, flyPhotos, matchesPhoto } from './photo-flight'
import type { Attachment } from './attachments'
import { liftText, pinnedDate } from './send-motion'
import { copyPicture } from './image-copy'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { flushSync } from 'react-dom'
import { useFileDrop } from './file-drop'
import { ScrollArea } from '@/components/ui/scroll-area'
import { groupDays, formatDay } from './days'
import { albums, batchKey, tileWidth } from './attachments'
import { Panel, ask } from './panels'
import { Input } from '@/components/ui/input'
import { SettingsRow } from '@/components/macos/settings-row'
import { GroupedSection } from '@/components/macos/grouped-section'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { useState, useEffect, useRef, useLayoutEffect, useMemo } from 'react'
import {
  Bell,
  Newspaper,
  GripVertical,
  PanelLeft,
  Bot,
  Code2,
  PenTool,
  Landmark,
  Zap,
  Activity,
  Bookmark,
  Info,
  Search,
  Pin,
  Reply,
  ChevronUp,
  ChevronDown,
  X,
  Ellipsis,
  Clock3,
  ArrowDown,
  Focus,
  Copy,
  PinOff,
} from 'lucide-react'
import { Client, Room, type Ev, body, source, start, delay } from './matrix'
import { Composer, Text, Media, Vote, err } from './content'
const icons: Record<string, typeof Bot> = {
  edit: PenTool,
  code: Code2,
  finance: Landmark,
  idea: Zap,
  wave: Activity,
  bookmark: Bookmark,
  bell: Bell,
  paper: Newspaper,
}
export function Avatar({ r }: { r: Room }) {
  const Icon = r.icon && Object.hasOwn(icons, r.icon) ? icons[r.icon] : Bot
  return (
    <div className={'avatar avatar-' + (r.role || r.key) + (r.profile.primary ? ' avatar-primary' : '')} aria-hidden="true">
      <Icon />
    </div>
  )
}
export { clock } from "./clock-format.ts"
const stages = new Map<string, MessageKey>([["Пишет ответ…","writing"],["Ищет в интернете…","searchingWeb"],["Вносит изменения…","editing"],["Создаёт изображение…","generatingImage"],["Смотрит изображение…","viewingImage"],["Ждёт завершения команды…","waitingCommand"],["Собирает проект…","building"],["Запускает тесты…","testing"],["Выполняет команду…","runningCommand"],["Использует инструмент…","usingTool"],["Проверяет сборку…","checkingBuild"]])
function stageLabel(value?: string) {
  const key = value && stages.get(value)
  return key ? tr(key) : value
}
export function activity(r: Room, c: Client) {
  if (!c.online || r === c.saved || r.readOnly || r.locked) return ''
  return (
    stageLabel(r.status.stage) ||
    (r.status.busy || (r.agentTypingUntil > Date.now() && r.status.alive !== false)
      ? tr('working')
      : r.typing > Date.now() && !r.agentTypingUntil
        ? tr('typing')
        : '')
  )
}
function status(r: Room, c: Client) {
  if (!c.online) return tr('connecting')
  if (r === c.saved) return tr('personalChat')
  if (r === c.alerting) return tr('monitoringReadOnly')
  if (r === c.news) return tr('digestReadOnly')
  return c.demo
    ? tr('sampleChat')
    : r.locked
      ? tr('encrypted')
      : activity(r, c) ||
        (r.status.alive === false
          ? tr('stopped')
          : r.status.alive === true
            ? tr('online')
            : r.profile.statusKey && r.joined
              ? tr('statusUnknown')
              : '')
}
type Props = {
  hideQuota: boolean
  dayLabels: Map<string, string>
  r: Room
  c: Client
  active: boolean
  visible: boolean
  exiting?: ExitBox
  fleetGeometry: string
  sidebarButton?: () => void
  back: () => void
  multi: boolean
  enlarged: boolean
  focus: () => void
  remove?: () => void
  toggleSize?: () => void
  zoom: number
  open: (r: Room, id?: string) => void
  grip?: DragHandle
  jump?: string
  clear: () => void
}
type Anchor = { id: string; offset: number }
export function Chat({
  hideQuota,
  dayLabels,
  r,
  c,
  active,
  visible,
  exiting,
  back,
  fleetGeometry,
  sidebarButton,
  multi,
  enlarged,
  focus,
  remove,
  toggleSize,
  zoom,
  open,
  grip,
  jump,
  clear,
}: Props) {
  const key = c.prefix + r.key + ':'
  const fileDrop = useFileDrop(visible)
  const insets = useRef({ top: 0, bottom: 0 })
  const pane = useRef<HTMLDivElement>(null),
    topBar = useRef<HTMLDivElement>(null),
    dock = useRef<HTMLDivElement>(null),
    findBox = useRef<HTMLInputElement>(null)
  const selectReply = useRef<((id: string) => void) | null>(null)
  const messageMenu = useMessageMenu(visible)
  const menu = messageMenu.anchor?.event
  const [info, details] = useState(false),
    [pin, cycle] = useState(0)
  const [query, querySet] = useState(''),
    [search, searchSet] = useState(false),
    [match, highlight] = useState(''),
    [busy, loading] = useState(false)
  const [away, setAway] = useState(false),
    [notice, tell] = useState('')
  const follow = useRef(true),
    restored = useRef(false),
    running = useRef(false)
  const { items: timeline, rel } = r.list()
  // Matrix confirms each file separately. Keep this view's album together
  // while the last request is in progress, including early echoes from sync.
  const [pendingFiles, setPendingFiles] = useState<Attachment[]>()
  const mediaLaunch = useRef<ReturnType<typeof capturePhotos> | undefined>(
    undefined,
  )
  const ownFile = (e: Ev, files?: Attachment[]) =>
    e.sender === c.uid ? files?.find((f) => matchesPhoto(e, f)) : undefined
  // Filter before windowing so an early sync echo cannot evict the first
  // visible row or advance the bottom while the upload is still pending.
  const all = useMemo(
    () =>
      pendingFiles
        ? timeline.filter((e) => !ownFile(e, pendingFiles))
        : timeline,
    [timeline, pendingFiles],
  )
  const last = all.at(-1)
  const [center, centerOn] = useState('')
  const pivot = center ? all.findIndex((e) => e.event_id === center) : -1
  // Tiles initially need only the tail. Keep Matrix history and search intact,
  // and expand once per view, before reaching the top of the rendered tail.
  const [expanded, expand] = useState(() => !!c.storage.getItem(key + 'at'))
  useLayoutEffect(() => {
    if (search || center || jump || away) expand(true)
  }, [search, center, jump, away])
  const pageStart =
    pivot < 0 ? Math.max(0, all.length - 120) : Math.max(0, pivot - 60)
  const page = visible || exiting ? all.slice(pageStart, pageStart + 120) : []
  const grouped = albums(page, c.uid, c.legacyBatch)
  let skip = multi && !expanded && !center && !search && !jump
    ? Math.max(0, page.length - 12) : 0
  // Never cut an album in half.
  if (skip) {
    const first = grouped.get(page[skip].event_id)?.[0]
    if (first) skip = Math.max(0, page.indexOf(first))
  }
  const begin = pageStart + skip
  const items = skip ? page.slice(skip) : page
  // Pending text is local to this view. Never persist it as a Matrix event,
  // mark it read or include it in history/search before the acknowledgement.
  const [draft, setDraft] = useState<Ev>()
  const launch = useRef<{
    box: DOMRect
    scroll: number
    bottom: number
    reply: ReturnType<typeof takeReply>
  } | null>(null)
  const flight = useRef<(() => void) | undefined>(undefined)
  const receiving = useRef(new Set<Animation>())
  function stopReceiving() {
    for (const animation of receiving.current) animation.cancel()
    receiving.current.clear()
  }
  const sendingTxn = useRef('')
  const txnOf = (e: Ev) =>
    e.sender === c.uid ? e.unsigned?.transaction_id : undefined
  const showDraft =
    draft &&
    visible &&
    !center &&
    !items.some((e) => txnOf(e) === draft.event_id)
  const selectedPhoto = messageMenu.anchor?.photo
  const photos = menu
    ? (grouped.get(menu.event_id) || [menu]).filter(
        (e) => e.content.msgtype === 'm.image' && e.content.url,
      )
    : []
  function photoURL(e: Ev) {
    return pane.current?.querySelector<HTMLImageElement>(
      '[data-media-id="' + CSS.escape(e.event_id) + '"] .picture img',
    )?.src
  }
  function copyPhoto(e: Ev) {
    const url = photoURL(e)
    return url
      ? copyPicture(async () => url)
      : copyPicture(() => c.media(e.content.url), !c.demo)
  }
  const days = groupDays(showDraft ? [...items, draft] : items, grouped)
  const term = query.trim(),
    hits = term
      ? all
          .filter((e) => body(e).toLowerCase().includes(term.toLowerCase()))
          .reverse()
      : []
  const index = hits.findIndex((e) => e.event_id === match)
  const unavailable = r.locked || (!r.joined && (r !== c.saved || !!r.id))
  const id = r.pins[pin % r.pins.length]
  const { heights, clearWindow } = useHistoryWindow(
    pane, multi && visible && !onPhone() && !unavailable && items.length > 24,
    items[0]?.event_id, last?.event_id, zoom / 100, () => insets.current.top,
  )
  const messagePulse = useRef<Animation | null>(null)
  function messageNode(id: string) {
    return pane.current?.querySelector<HTMLElement>(
      '[data-id="' + CSS.escape(id) + '"]',
    )
  }
  function indicateMessage(id: string, duration: number) {
    const bubble = messageNode(id)
      ?.closest('article')
      ?.querySelector<HTMLElement>('.bubble')
    if (!bubble) return
    messagePulse.current?.cancel()
    const rest = { boxShadow: getComputedStyle(bubble).boxShadow }
    const focus = { boxShadow: '0 0 0 1.5px var(--reply-contour)' }
    // Match the preview's smoothstep ramp, hold and fade.
    const easing = 'cubic-bezier(.333333,0,.666667,1)'
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    messagePulse.current = bubble.animate(
      reduced
        ? [focus, focus]
        : [
            { ...rest, easing },
            { ...focus, offset: 0.08 },
            { ...focus, offset: 0.55, easing },
            rest,
          ],
      { duration, id: 'reply-pulse' },
    )
  }
  function answer(id: string, swipe = false) {
    if (r.readOnly) return
    // An upload protects the draft from navigation, but its reply stays editable
    // until send() snapshots the message for Matrix.
    if (id && fileDrop.receiver.current?.isSending())
      return toast.info(tr('waitForSend'))
    if (id) c.storage.setItem(key + 'quote', id)
    else c.storage.removeItem(key + 'quote')
    selectReply.current?.(id)
    if (id && swipe) {
      indicateMessage(id, 550)
      navigator.vibrate?.(12)
    }
  }
  useReplySwipe(pane, visible && !unavailable && !r.readOnly, zoom, (id) =>
    answer(id, true),
  )
  function anchor(): Anchor | undefined {
    const p = pane.current
    if (!p) return
    const y = p.getBoundingClientRect().top + insets.current.top
    // Messages are stacked in document order. Avoid measuring the whole
    // history on every scroll event when reading near the end of a chat.
    const rows = p.querySelectorAll<HTMLElement>('article[data-id]')
    let lo = 0, hi = rows.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (rows[mid].getBoundingClientRect().bottom > y) hi = mid
      else lo = mid + 1
    }
    const el = rows[lo]
    if (el)
      return { id: el.dataset.id!, offset: el.getBoundingClientRect().top - y }
  }
  function to(id: string, offset?: number | 'contour') {
    const p = pane.current
    const node = messageNode(id)
    const el = offset === 'contour' ? node?.closest('article') : node
    if (!p || !el) return false
    const { top, bottom } = insets.current
    const rect = el.getBoundingClientRect()
    const height = p.clientHeight - top - bottom
    // Leave room for the date that sticks below the floating header.
    const inset =
      offset === 'contour'
        ? (el
            .closest('.day-group')
            ?.querySelector('.date')
            ?.getBoundingClientRect().height ?? 0) + 18
        : (offset ?? Math.max(10, (height - rect.height) / 2))
    const delta = rect.top - p.getBoundingClientRect().top - top - inset
    // WebKit truncates fractional scroll positions. Round anchor corrections
    // symmetrically so a resize and its reverse don't accumulate drift.
    p.scrollTop +=
      typeof offset === 'number'
        ? Math.sign(delta) * Math.round(Math.abs(delta))
        : delta
    return true
  }
  function toggleMessage() {
    // Keep the reading position while a long message opens, even at the end.
    follow.current = false
    return scroll
  }
  useLayoutEffect(() => {
    if (!match || !term || !visible) return
    const frame = requestAnimationFrame(() => {
      const list = pane.current
      const mark = list?.querySelector('article.hit .md mark')
      if (!list || !mark) return
      const target = mark.getBoundingClientRect()
      const view = list.getBoundingClientRect()
      const start = view.top + insets.current.top
      const end = view.bottom - insets.current.bottom
      if (
        jumpFrame.current === null &&
        (target.top < start || target.bottom > end)
      ) {
        follow.current = false
        list.scrollTop += (target.top + target.bottom - start - end) / 2
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [match, term, visible])
  const jumpFrame = useRef<number | null>(null)
  // Each user navigation supersedes pending restores, searches and jumps.
  const navigation = useRef(0)
  const historyAnchor = useRef<Anchor | undefined>(undefined)
  // A sync after resume can advance the 120-item window without a scroll event.
  const reading = useRef<Anchor | undefined>(undefined)
  const jumpGap = useRef(0)
  const [jumpMode, setJumpMode] = useState<'send' | 'button' | null>(null)
  const showJump = away && !jumpMode
  // Keep the same node through a reversal so CSS resumes from its current opacity.
  const [keepJump, setKeepJump] = useState(false)
  const renderJump = showJump || keepJump || jumpMode === 'button'
  useLayoutEffect(() => {
    if (showJump) {
      setKeepJump(true)
      return
    }
    if (!keepJump) return
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setKeepJump(false)
      return
    }
    const timeout = setTimeout(() => setKeepJump(false), 180)
    return () => clearTimeout(timeout)
  }, [showJump, keepJump])
  function placeJump(list: HTMLElement) {
    list.scrollTop = list.scrollHeight - list.clientHeight - jumpGap.current
  }
  const feedHeight = useRef(0)
  const beforeResize = useRef<{ top: number; height: number } | null>(null)
  const lastBottom = useRef<{
    width: number
    top: number
    height: number
  } | null>(null)
  const resumeTouch = useRef<(() => void) | undefined>(undefined)
  function interruptMomentum(list: HTMLElement) {
    if (!matchMedia('(pointer: coarse)').matches) return
    // An iOS fling can keep committing its old offset over our scrollTop
    // writes. Disable native panning for one paint, including instant jumps.
    const overflow = list.style.overflow
    list.style.overflow = 'hidden'
    const resume = () => {
      cancelAnimationFrame(frame)
      list.style.overflow = overflow
      resumeTouch.current = undefined
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(resume)
    })
    resumeTouch.current = resume
  }
  function stopJump(event?: { target: EventTarget | null }) {
    resumeTouch.current?.()
    // Focusing or editing the composer does not mean the user scrolled up.
    if (!event || !dock.current?.contains(event.target as Node)) {
      lastBottom.current = null
      beforeResize.current = null
    }
    navigation.current++
    historyAnchor.current = undefined
    cancelFrame()
  }
  function cancelFrame() {
    if (jumpFrame.current === null) return
    cancelAnimationFrame(jumpFrame.current)
    jumpFrame.current = null
    setJumpMode(null)
    jumpGap.current = 0
  }
  useLayoutEffect(() => stopJump, [visible, unavailable, key])
  function alignBottom(list: HTMLElement) {
    list.scrollTop = list.scrollHeight
    lastBottom.current = {
      width: list.clientWidth,
      top: list.scrollTop,
      height: list.scrollHeight,
    }
  }
  function bottom() {
    cancelFrame()
    reading.current = undefined
    centerOn('')
    const p = pane.current
    if (p) {
      follow.current = true
      alignBottom(p)
      setAway(false)
    }
  }
  function jumpToLatest(forSend = false) {
    stopJump()
    reading.current = undefined
    c.storage.removeItem(key + 'at')
    // A search result can be in an older window of 120 messages.
    if (center) flushSync(() => centerOn(''))
    const list = pane.current
    if (!list || document.hidden) return bottom()
    interruptMomentum(list)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return bottom()
    const end = () => Math.max(0, list.scrollHeight - list.clientHeight)
    const limit = list.clientHeight * 1.25
    const distance = Math.min(end() - (center ? 0 : list.scrollTop), limit)
    if (distance < 1) return bottom()
    const duration = forSend ? 250 : 180 + 140 * (distance / limit)
    setJumpMode(forSend ? 'send' : 'button')
    const start = performance.now()
    follow.current = false
    // Position the new window before the browser can paint it at the old offset.
    jumpGap.current = distance
    placeJump(list)
    const step = (now: number) => {
      const t = Math.max(0, (now - start) / duration)
      if (t >= 1) return bottom()
      // Keep the destination current while media loads or new messages arrive.
      // Cubic ease-out keeps the first frame responsive and settles gently.
      jumpGap.current = distance * (1 - t) ** 3
      placeJump(list)
      jumpFrame.current = requestAnimationFrame(step)
    }
    jumpFrame.current = requestAnimationFrame(step)
  }
  function beforeSend() {
    const list = pane.current
    if (!list || !visible || !list.clientHeight) return
    if (
      !center &&
      follow.current &&
      jumpFrame.current === null &&
      list.scrollHeight - list.scrollTop - list.clientHeight < 1
    )
      return
    jumpToLatest(true)
  }
  useEffect(() => {
    const list = pane.current
    if (!list || !visible) return
    let timer: number
    let fade: Animation | undefined
    function hideDate() {
      fade?.cancel()
      fade = undefined
      list!.classList.remove('scrolling')
    }
    function showDate() {
      if (flight.current || mediaLaunch.current) return
      fade?.cancel()
      fade = undefined
      list!.classList.add('scrolling')
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return hideDate()
        const date = Array.from(list!.querySelectorAll('.date')).find(item => pinnedDate(list!, item))
        if (!date || date.parentElement!.getBoundingClientRect().top >= list!.getBoundingClientRect().top)
          return hideDate()
        const animation = date.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 140, fill: 'forwards', easing: 'ease-out',
        })
        fade = animation
        animation.onfinish = () => { if (fade === animation) hideDate() }
      }, 1000)
    }
    list.addEventListener('scroll', showDate, { passive: true })
    return () => {
      window.clearTimeout(timer)
      list.removeEventListener('scroll', showDate)
      hideDate()
    }
  }, [visible, unavailable])
  function scroll() {
    if (!visible || !pane.current || jumpFrame.current !== null) return
    const p = pane.current
    if (p.dataset.folding) return
    // The keyboard can resize both the viewport and every vh-sized photo
    // before ResizeObserver runs. A clamped scroll is not a reading gesture.
    if (
      !p.clientHeight ||
      (feedHeight.current && feedHeight.current !== p.clientHeight)
    )
      return
    // WebKit can deliver the last scroll event after a width change, before
    // ResizeObserver. The old bottom is now in the middle of the reflowed text.
    // WebKit can restore the old scroll offset while the grid animates
    // through its original width, even after we measured the final width.
    const previous = beforeResize.current
    beforeResize.current = null
    if (follow.current && previous && p.scrollHeight > previous.height &&
        Math.abs(p.scrollTop - previous.top) <= 1) {
      bottom()
      return
    }
    const end = lastBottom.current
    // A late video poster can grow above the last row in that same frame.
    if (
      follow.current &&
      end &&
      Math.abs(p.scrollTop - end.top) <= 1 &&
      (p.clientWidth !== end.width || p.scrollHeight > end.height)
    ) {
      bottom()
      return
    }
    follow.current =
      items.at(-1) === last &&
      p.scrollHeight - p.scrollTop - p.clientHeight < 55
    // Never store a reading anchor at an intermediate animated position.
    if (!follow.current) stopReceiving()
    setAway(!follow.current)
    if (restored.current) {
      const pos = follow.current ? undefined : anchor()
      reading.current = pos
      if (follow.current) c.storage.removeItem(key + 'at')
      else if (pos) c.storage.setItem(key + 'at', JSON.stringify(pos))
      if (p.scrollTop < 30 && begin === 0 && r.token && !busy && !r.loading)
        void older().catch(err)
    }
  }
  function older() {
    return c.older(r, () => {
      // The reader may have moved while Matrix was fetching this page.
      const el = pane.current
      if (el?.clientHeight && !follow.current && jumpFrame.current === null)
        historyAnchor.current = anchor()
    })
  }
  useLayoutEffect(() => {
    const list = pane.current
    if (!list || !skip || !visible) return
    const ensureBuffer = () => {
      if (list.clientHeight && list.scrollHeight <= 2 * list.clientHeight) expand(true)
    }
    ensureBuffer()
    const observer = new ResizeObserver(ensureBuffer)
    observer.observe(list)
    if (list.firstElementChild) observer.observe(list.firstElementChild)
    return () => observer.disconnect()
  }, [!!skip, visible, unavailable])
  const firstId = items[0]?.event_id
  const previousLanguage = useRef(ui.language)
  const previousFirst = useRef(firstId)
  useLayoutEffect(() => {
    const shifted = previousFirst.current !== firstId || previousLanguage.current !== ui.language
    previousLanguage.current = ui.language
    previousFirst.current = firstId
    const pos = historyAnchor.current ?? (shifted ? reading.current : undefined)
    historyAnchor.current = undefined
    if (!visible || follow.current) return
    if (jumpFrame.current !== null) {
      if (pane.current) placeJump(pane.current)
      return
    }
    if (!pos) return
    if (!to(pos.id, pos.offset) && center !== pos.id && r.events.has(pos.id)) {
      // Prepending a page can push the anchor outside the 120 rendered items.
      historyAnchor.current = pos
      centerOn(pos.id)
    }
  }, [all, center, visible, firstId, ui.language])
  async function locate(target: string, offset?: number | 'contour') {
    if (!target) return
    stopReceiving()
    stopJump()
    reading.current = undefined
    const request = navigation.current
    while (!r.events.has(target) && r.token && !r.locked) {
      await older()
      if (request !== navigation.current) return
    }
    if (messageNode(target)?.hasAttribute('data-placeholder')) {
      clearWindow()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      if (request !== navigation.current) return
    }
    if (!messageNode(target) && r.events.has(target)) {
      historyAnchor.current = undefined
      follow.current = false
      centerOn(target)
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
      if (request !== navigation.current) return
    }
    if (!to(target, offset)) {
      tell(tr('messageUnavailable'))
      return
    }
    if (offset === 'contour') {
      if (!search && match) flushSync(() => highlight(''))
      indicateMessage(target, 1600)
    } else if (offset === undefined) highlight(target)
    scroll()
  }
  function showSearch() {
    searchSet(true)
    requestAnimationFrame(() => findBox.current?.focus())
  }
  function closeSearch() {
    searchSet(false)
    querySet('')
    highlight('')
  }
  function step(n: number) {
    const h = hits[(Math.max(0, index) + n + hits.length) % hits.length]
    if (h) void locate(h.event_id).catch(err)
  }
  useEffect(() => {
    if (!active || !visible) return
    const key = (e: KeyboardEvent) => {
      if (e.altKey || document.querySelector('.draft-view')) return
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyF' || e.key === 'f')) {
        e.preventDefault()
        showSearch()
      }
      if (e.key === 'Escape') {
        if (menu || info || search) e.preventDefault()
        if (menu) messageMenu.close()
        else if (info) details(false)
        else if (search) closeSearch()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [active, visible, menu, info, search])
  useEffect(() => {
    let cancelled = false
    if (!term || !visible) {
      loading(false)
      return
    }
    const searchStart = navigation.current
    const timer = setTimeout(async () => {
      loading(true)
      try {
        while (!cancelled) {
          // list() returns a shared cache. Never reverse the actual timeline.
          const found = r.list().items.findLast((e) =>
            body(e).toLowerCase().includes(term.toLowerCase()),
          )
          if (found && !cancelled) {
            if (navigation.current === searchStart) await locate(found.event_id)
            break
          }
          if (!r.token || !c.online) break
          await older()
        }
        while (!cancelled && r.token && c.online) {
          await older()
          await delay(160)
        }
      } catch {
        tell(tr('historyFailed'))
      } finally {
        if (!cancelled) loading(false)
      }
    }, 340)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [term, visible])
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => tell(''), 3000)
      return () => clearTimeout(t)
    }
  }, [notice])
  useLayoutEffect(() => {
    if (visible && id && !unavailable && topBar.current) return positionPin(topBar.current)
  }, [visible, id, unavailable, multi, hideQuota, r.name, r.status.model, !!r.status.limits?.length, r.pins.length, zoom, ui.language])
  // All feeds scroll behind the glass. The track stops at the dock.
  useLayoutEffect(() => {
    const list = pane.current,
      head = topBar.current,
      foot = dock.current
    if (!visible || !list || !head || !foot) return
    const root = list.parentElement!
    const measure = () => {
      const top = head.offsetHeight
      if (multi) foot.style.setProperty('--pane-head', top + 'px')
      const bottom = foot.offsetHeight
      const delta = top - insets.current.top
      insets.current = { top, bottom }
      root.style.setProperty('--head-h', top + 'px')
      root.style.setProperty('--dock-h', bottom + 'px')
      if (follow.current) alignBottom(list)
      else if (delta && restored.current && list.scrollTop > 0)
        list.scrollTop += delta
    }
    // A change of focus can move pins to a new row. Read the resulting
    // height before restoring the first visible message.
    // Entering panel mode can reflow the feed during an editor animation.
    // Recompute before a pending scroll event mistakes the resize for a gesture.
    measure()
    const observer = new ResizeObserver(() => {
      // Sliding a divider changes width every frame. Only a new height
      // affects the feed insets or the reader's scroll position.
      if (
        head.offsetHeight !== insets.current.top ||
        foot.offsetHeight !== insets.current.bottom
      )
        measure()
    })
    observer.observe(head)
    observer.observe(foot)
    return () => observer.disconnect()
  }, [visible, unavailable, multi, fleetGeometry])
  // Snapshot the current row before resizing a chat or toggling the sidebar.
  useLayoutEffect(() => {
    const list = pane.current
    if (!visible || !list) return
    const snapshot = () => {
      beforeResize.current = follow.current && jumpFrame.current === null
        ? { top: list.scrollTop, height: list.scrollHeight }
        : null
      if (restored.current && !follow.current && jumpFrame.current === null)
        reading.current = anchor() ?? reading.current
    }
    list.addEventListener('tchk-demo:before-resize', snapshot)
    return () => list.removeEventListener('tchk-demo:before-resize', snapshot)
  }, [visible, unavailable])
  function restoreAnchor() {
    const list = pane.current
    if (!list || !visible || !restored.current || jumpFrame.current !== null)
      return
    if (follow.current) alignBottom(list)
    else if (reading.current) to(reading.current.id, reading.current.offset)
  }
  // Keep the scrolling viewport in screen pixels. Scale only its contents.
  useLayoutEffect(() => {
    const list = pane.current
    const stream = list?.querySelector<HTMLElement>('.stream')
    if (!list || !stream || !visible) return
    const before = !follow.current && restored.current ? anchor() : undefined
    stream.style.zoom = String(zoom / 100)
    stream.style.setProperty('--scale', String(zoom / 100))
    if (before) to(before.id, before.offset)
    else if (follow.current) alignBottom(list)
  }, [zoom, visible, unavailable])
  useLayoutEffect(
    () => () => {
      stopReceiving()
      flight.current?.()
      launch.current = null
    },
    [visible, key, zoom, multi, unavailable],
  )
  useLayoutEffect(() => {
    const source = launch.current
    launch.current = null
    const list = pane.current
    if (!list || !draft || !source || !visible) return
    // Clearing the joined field frees space before ResizeObserver runs.
    // Measure the destination against the smaller dock in this same frame.
    if ((onPhone() || draft.content['m.relates_to']?.['m.in_reply_to']) && dock.current) {
      const height = dock.current.offsetHeight
      list.parentElement!.style.setProperty('--dock-h', height + 'px')
      insets.current.bottom = height
    }
    list.scrollTop = list.scrollHeight
    const bubble = list.querySelector<HTMLElement>('article[inert] > .bubble')
    if (bubble)
      flight.current = liftText(
        list,
        bubble,
        source.box,
        source.bottom,
        () => {
          flight.current = undefined
        },
        source.reply,
        jumpGap.current,
        'soft',
        source.scroll,
      )
    if (jumpFrame.current !== null) placeJump(list)
  }, [draft])
  useLayoutEffect(() => {
    const shot = mediaLaunch.current
    if (pendingFiles || !shot) return
    mediaLaunch.current = undefined
    const list = pane.current
    if (
      !list ||
      !visible ||
      (!follow.current && jumpFrame.current === null) ||
      center ||
      document.hidden ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    // Resolve every confirmed item, including later batches and replies to an
    // album that was only partly delivered on the previous attempt.
    const bubbles = new Set<HTMLElement>()
    for (const file of shot.files) {
      const event = items.find(
        (e) => e.sender === c.uid && matchesPhoto(e, file),
      )
      if (!event) return
      const node = list.querySelector<HTMLElement>(
        '[data-media-id="' + CSS.escape(event.event_id) + '"]',
      )
      const parent = node?.closest<HTMLElement>('.bubble')
      if (!parent) return
      bubbles.add(parent)
    }
    const [bubble, ...rest] = bubbles
    if (!bubble || !dock.current) return
    flight.current?.()
    const height = dock.current.offsetHeight
    list.parentElement!.style.setProperty('--dock-h', height + 'px')
    insets.current.bottom = height
    list.scrollTop = list.scrollHeight
    flight.current = flyPhotos(
      list,
      bubble,
      shot,
      () => {
        flight.current = undefined
      },
      rest,
      jumpGap.current,
    )
    if (jumpFrame.current !== null) placeJump(list)
  }, [pendingFiles])
  // Consume new event IDs once, including in rooms that are currently hidden.
  useLayoutEffect(() => {
    if (!r.arrivals.size) return
    const arrivals = [...r.arrivals]
    r.arrivals.clear()
    const list = pane.current
    if (
      !list ||
      !visible ||
      !restored.current ||
      document.hidden ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const incoming: HTMLElement[] = []
    for (const [id, origin] of arrivals) {
      const bubble = list.querySelector<HTMLElement>(
        'article[data-id="' + CSS.escape(id) + '"] > .bubble',
      )
      if (!bubble) continue
      const mine = bubble.parentElement?.classList.contains('mine')
      if (mine && bubble.hasAttribute('data-in-flight')) continue
      if (
        mine &&
        sendingTxn.current &&
        r.events.get(id)?.unsigned?.transaction_id === sendingTxn.current
      )
        continue
      if (!mine || origin === 'remote') {
        if (follow.current && !center && !jump) incoming.push(bubble)
        continue
      }
      bubble.animate(
        [
          {
            opacity: 0,
            transform: 'translateY(12px)',
          },
          { opacity: 1, transform: 'translate(0, 0)' },
        ],
        { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' },
      )
    }
    receiveMessages(
      list,
      incoming,
      !flight.current && jumpFrame.current === null,
      receiving.current,
    )
  }, [r, all, visible])
  useLayoutEffect(() => {
    if (!visible) {
      reading.current = undefined
      restored.current = false
      return
    }
    if (unavailable || !last) return
    if (!restored.current) {
      const pos = JSON.parse(c.storage.getItem(key + 'at') || 'null')
      restored.current = true
      if (pos && !jump) {
        follow.current = false
        void locate(pos.id, pos.offset).catch(err)
        return
      }
    }
    if (jump) {
      clear()
      void locate(jump).catch(err)
    } else if (follow.current) bottom()
  }, [visible, last?.event_id, jump, unavailable, center])
  useLayoutEffect(() => {
    const p = pane.current
    if (!p || !visible) return
    feedHeight.current = p.clientHeight
    const motion = keyboardMotion(p, dock.current)
    const o = new ResizeObserver(() => {
      if (!p.clientHeight) return
      const resized = feedHeight.current !== p.clientHeight
      feedHeight.current = p.clientHeight
      if (jumpFrame.current !== null) placeJump(p)
      else if (follow.current) bottom()
      else if (resized && reading.current)
        to(reading.current.id, reading.current.offset)
      motion.resize(follow.current && jumpFrame.current === null)
    })
    const resume = () => {
      if (!document.hidden && follow.current && jumpFrame.current === null && p.clientHeight)
        alignBottom(p)
    }
    window.addEventListener('pageshow', resume)
    document.addEventListener('visibilitychange', resume)
    o.observe(p)
    if (p.firstElementChild) o.observe(p.firstElementChild)
    return () => {
      window.removeEventListener('pageshow', resume)
      document.removeEventListener('visibilitychange', resume)
      motion.dispose()
      feedHeight.current = 0
      o.disconnect()
    }
  }, [visible, unavailable])
  useEffect(() => {
    if (!visible || !active || away || !last || unavailable || !r.unread) return
    const markVisible = () => {
      if (
        !document.hidden &&
        follow.current &&
        jumpFrame.current === null &&
        pane.current?.clientHeight
      )
        void c.read(r, last.event_id)
    }
    // A suspended phone tab can resume without a scroll or a new sync event.
    markVisible()
    document.addEventListener('visibilitychange', markVisible)
    window.addEventListener('pageshow', markVisible)
    return () => {
      document.removeEventListener('visibilitychange', markVisible)
      window.removeEventListener('pageshow', markVisible)
    }
  }, [c, r, visible, active, away, last?.event_id, r.unread, unavailable])
  async function run(f: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    messageMenu.close()
    try {
      await f()
    } catch (e) {
      err(e)
    } finally {
      running.current = false
    }
  }
  async function save(e: Ev) {
    if (!c.saved && (!c.canCreateSaved || !(await ask(tr('createAndSave'))))) return
    const target = c.saved ?? await c.createSaved()
    const files = grouped.get(e.event_id) || [e]
    const id = crypto.randomUUID()
    for (const [index, file] of files.entries()) {
      const o = file.content
      await c.send(target, {
        [batchKey]:
          files.length > 1 ? { id, index, size: files.length } : undefined,
        msgtype: o.url ? o.msgtype || 'm.image' : 'm.text',
        body: body(file) || tr('attachment'),
        url: o.url,
        info: o.info,
        filename: o.filename,
        [source]: { room: r.id, event: file.event_id, sender: file.sender },
      })
    }
    tell(tr('saved'))
  }
  function react(e: Ev, k: string) {
    void run(() =>
      c.react(
        r,
        e.event_id,
        k,
        rel
          .get(e.event_id)
          ?.find(
            (a) =>
              a.type === 'm.reaction' &&
              a.sender === c.uid &&
              a.content['m.relates_to'].key === k,
          ),
      ),
    )
  }
  const state = status(r, c)
  const model = r.status.model?.split('/').filter(Boolean).at(-1)?.replace(
    /^gpt-(\d+(?:\.\d+)?)-(.+)$/i,
    (_, n: string, v: string) =>
      'GPT ' + n + ' ' + v[0].toUpperCase() + v.slice(1),
  )
  const effort = r.status.effort
  const quotas = (r.status.limits ?? [])
    .filter((q) => Number.isFinite(q.used))
    .map((q) => ({
      label: quotaLabel(q.minutes),
      pct: q.used,
    }))
  const usage = quotas.map((q) => q.label + ' — ' + q.pct + '%').join(', ')
  const showInfo = () => details(true)
  return (
    <section
      data-pane={r.key}
      className={'chat ' + (active ? 'active' : '')}
      hidden={!visible && !exiting}
      inert={!!exiting}
      style={
        exiting && {
          position: 'absolute',
          ...exiting,
          pointerEvents: 'none',
          zIndex: 0,
        }
      }
      {...fileDrop.handlers}
      onWheelCapture={stopJump}
      onPointerDownCapture={stopJump}
      onKeyDownCapture={(event) => { if (jumpMode !== 'send') stopJump(event) }}
      onPointerDown={focus}
      onFocus={focus}
    >
      <ScrollAnchor geometry={fleetGeometry} restore={restoreAnchor} />
      {fileDrop.over && (
        <div className="file-target">
          <span>{tr('attachFiles')} {r.name}</span>
        </div>
      )}
      <div className="chat-head" ref={topBar}>
        <header className="island-head">
          <div className="mobile back-island surface">
            <Button
              variant="ghost"
              title={tr('allChats')}
              aria-label={tr('allChats')}
              onClick={back}
            >
              <BackChevron />
            </Button>
          </div>
          <div className="who surface">
            {grip && (
              <button
                type="button"
                className="pane-grip"
                title={tr('drag')}
                aria-label={tr('moveChat') + r.name}
                {...grip}
              >
                <GripVertical />
              </button>
            )}
            {visible && sidebarButton && (
              <WhenCollapsed>
                <Button
                  variant="ghost"
                  size="icon"
                  title={tr('showChats')}
                  aria-label={tr('showChats')}
                  onClick={sidebarButton}
                >
                  <PanelLeft />
                </Button>
              </WhenCollapsed>
            )}
            <button
              className="agent-face"
              title={usage ? tr('usedPrefix') + usage : tr('aboutChatPrefix') + r.name}
              aria-label={[tr('chatInfo') + r.name, usage].filter(Boolean).join(' · ')}
              onClick={showInfo}
            >
              <Avatar r={r} />
              {!hideQuota && !!quotas.length && <QuotaSegments items={quotas} />}
            </button>
            <Button
              variant="ghost"
              className="identity"
              onClick={showInfo}
              title={[r.status.model, effort].filter(Boolean).join(' · ')}
            >
              <span className="id-line">
                <strong>{r.name}</strong>
                {model && <ModelLabel model={model} effort={effort} />}
              </span>
              {state && <AgentStatus key={r.key} value={state} visible={visible} />}
            </Button>
          </div>
          {!hideQuota && !!quotas.length && (
            <button
              className="quota-block surface"
              title={tr('usedPrefix') + usage}
              onClick={showInfo}
            >
              <span>{tr('used')}</span>
              {quotas.map((q) => (
                <span
                  key={q.label}
                  className={q.pct >= 90 ? 'text-destructive' : ''}
                >
                  {q.label}
                  <b>{q.pct}%</b>
                  <i>
                    <i style={{ width: Math.min(100, q.pct) + '%' }} />
                  </i>
                </span>
              ))}
            </button>
          )}
          <div className="chat-tools surface">
            {(visible || exiting) && toggleSize && (
              <Button
                variant={enlarged ? 'default' : 'ghost'}
                aria-pressed={enlarged}
                title={enlarged ? tr('normalSize') : tr('expandChat')}
                aria-label={tr('focusChat') + r.name}
                onClick={toggleSize}
              >
                <Focus />
              </Button>
            )}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    title={tr('chatMenu')}
                    aria-label={tr('chatMenu')}
                  />
                }
              >
                <Ellipsis />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="chat-popup rounded-2xl min-w-48"
                finalFocus={false}
              >
                <DropdownMenuItem
                  className="min-h-11 rounded-xl px-3 text-base"
                  onClick={() => {
                    flushSync(showSearch)
                    findBox.current?.focus()
                  }}
                >
                  <Search /> {tr('findInChat')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="min-h-11 rounded-xl px-3 text-base"
                  onClick={() => details(true)}
                >
                  <Info /> {tr('aboutChat')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {remove && (
              <Button
                variant="ghost"
                title={tr('removeFromPanel') + r.name}
                onClick={remove}
              >
                <X />
              </Button>
            )}
          </div>
        </header>
        {search && (
          <div className="row search">
            <Input
              className="mr-1 flex-1"
              type="search"
              placeholder={tr('findInChat')}
              ref={findBox}
              value={query}
              onChange={(e) => {
                querySet(e.target.value)
                highlight('')
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') step(e.shiftKey ? -1 : 1)
              }}
            />
            <small>
              {term ? tr('currentOfTotal', { current: index + 1, total: hits.length }) + (busy ? '…' : '') : ''}
            </small>
            <Button variant="ghost" title={tr('older')} onClick={() => step(1)}>
              <ChevronUp />
            </Button>
            <Button variant="ghost" title={tr('newer')} onClick={() => step(-1)}>
              <ChevronDown />
            </Button>
            <Button variant="ghost" title={tr('closeSearch')} onClick={closeSearch}>
              <X />
            </Button>
          </div>
        )}
        {!unavailable && id && (
          <Button
            variant="ghost"
            className="pinned"
            onClick={() => {
              void locate(id, 'contour').catch(err)
              // Completed laps must not shift the selection when a pin is removed.
              const count = r.pins.length
              cycle((value) => count ? (value + 1) % count : 0)
            }}
          >
            <Pin />
            <PinDrum
              id={id}
              count={r.pins.length}
              index={pin % r.pins.length}
              preview={body(r.events.get(id)) || tr('goToMessage')}
            />
          </Button>
        )}
      </div>
      {unavailable ? (
        <div className="empty">
          {r.locked
            ? tr('encryptedUnsupported')
            : c.online
              ? tr('noAccess')
              : tr('connectingMatrix')}
        </div>
      ) : (
        <>
          <ScrollArea
            feed
            contentClassName="stream"
            className="feed"
            style={{ visibility: visible || exiting ? 'visible' : 'hidden' }}
            ref={pane}
            onScroll={scroll}
          >
            {begin > 0 ? (
              <Button
                variant="ghost"
                className="more"
                onClick={() => void locate(all[begin - 1].event_id).catch(err)}
              >
                {tr('earlier')}
              </Button>
            ) : (
              r.token && (
                <Button
                  variant="ghost"
                  className="more"
                  onClick={() => void older().catch(err)}
                >
                  {tr('loadEarlier')}
                </Button>
              )
            )}
            {!last && !draft && (
              <div className="empty">
                {r === c.saved
                  ? tr('savedIntro')
                  : tr('noMessagesYet')}
              </div>
            )}
            {days.map(([date, messages]) => (
              <div key={date} className="day-group">
                <div
                  className="date"
                  title={formatDay(messages[0].origin_server_ts)}
                  aria-label={formatDay(messages[0].origin_server_ts)}
                  role="separator"
                >
                  {dayLabels.get(date) ?? formatDay(messages[0].origin_server_ts)}
                </div>
                {messages.map((e, index) => {
                  const batch = grouped.get(e.event_id)
                  // Compare adjacent bubbles within one Moscow day. An album
                  // ends at the last attachment, not the cover timestamp.
                  const next = messages[index + 1]
                  const tail = batch?.at(-1) ?? e
                  const gap = next?.origin_server_ts - tail.origin_server_ts
                  const continued =
                    next?.sender === tail.sender && gap >= 0 && gap <= 60_000
                  const mine = e.sender === c.uid,
                    o = e.content,
                    ref = o['m.relates_to']?.['m.in_reply_to']?.event_id,
                    origin = o[source] ?? (mine && r === c.saved && c.legacySource
                      ? o[c.legacySource] : undefined),
                    from = typeof origin?.event === 'string' &&
                      c.rooms.find((x) => x.id === origin.room)
                  const text = o.msgtype === 'm.text' && !o.url && !batch && !ref &&
                    !origin && draft !== e && !rel.get(e.event_id)?.length
                  const height = text && heights.get(e.event_id)
                  if (height) return (
                    <div className="entry" key={txnOf(e) || e.event_id} data-continued={continued || undefined}>
                      <article data-id={e.event_id} data-window-text="" data-placeholder=""
                        style={{ height }} />
                    </div>
                  )
                  const reactions = new Map<string, Ev[]>()
                  for (const a of rel.get(e.event_id) || [])
                    if (a.type === 'm.reaction') {
                      const k = a.content['m.relates_to'].key
                      if (typeof k === 'string')
                        reactions.set(k, [...(reactions.get(k) || []), a])
                    }
                  return (
                    <div
                      className="entry"
                      key={txnOf(e) || e.event_id}
                      data-continued={continued || undefined}
                    >
                      <article
                        data-window-text={text ? '' : undefined}
                        inert={draft === e}
                        data-id={draft === e ? undefined : e.event_id}
                        className={
                          (mine ? 'mine ' : '') +
                          (match === e.event_id ||
                          batch?.some((file) => file.event_id === match)
                            ? 'hit'
                            : '')
                        }
                        {...(draft === e ? {} : messageMenu.handlers(e))}
                      >
                        <div
                          className="bubble"
                          data-media-id={
                            batch && batch.length > 1 ? undefined : e.event_id
                          }
                          data-photos={
                            o.msgtype === 'm.image' ||
                            batch?.some(
                              (x) => x.content.msgtype === 'm.image',
                            ) ||
                            undefined
                          }
                        >
                          {!c.demo && !mine && !continued && (r.group || e.sender !== r.agentId) && (
                            <div className="mb-1 break-all text-xs font-medium text-muted-foreground">
                              {e.sender}
                            </div>
                          )}
                          {from && (
                            <Button
                              variant="ghost"
                              className="origin"
                              onClick={() => open(from, origin.event)}
                            >
                              {tr('sourceChat', { name: from.name })} ·{' '}
                              {origin.sender === c.uid ? tr('you') : from.name}
                            </Button>
                          )}
                          {ref && (
                            <Button
                              variant="ghost"
                              className="origin"
                              onClick={() =>
                                void locate(ref, 'contour').catch(err)
                              }
                            >
                              {body(r.events.get(ref)) || tr('original')}
                            </Button>
                          )}
                          {batch && batch.length > 1 ? (
                            <div className="album" data-count={batch.length}>
                              {batch.map((file, i) => (
                                <div
                                  className={
                                    file.content.msgtype === 'm.image'
                                      ? 'album-image'
                                      : 'album-file'
                                  }
                                  key={file.event_id}
                                  data-span={tileWidth(batch, i)}
                                  data-media-id={file.event_id}
                                  data-id={
                                    file === e ? undefined : file.event_id
                                  }
                                >
                                  <Media
                                    c={c}
                                    content={file.content}
                                    local={
                                      ownFile(file, mediaLaunch.current?.files)
                                        ?.file
                                    }
                                  />
                                </div>
                              ))}
                            </div>
                          ) : (
                            o.url && (
                              <Media
                                c={c}
                                content={o}
                                local={
                                  ownFile(e, mediaLaunch.current?.files)?.file
                                }
                              />
                            )
                          )}
                          {e.type === start && !r.readOnly ? (
                            <Vote
                              c={c}
                              r={r}
                              e={e}
                              rels={rel.get(e.event_id) || []}
                            />
                          ) : (
                            (!o.url ||
                              (o.filename && o.filename !== o.body)) && (
                              <Text
                                value={body(e)}
                                term={term}
                                mine={mine}
                                reveal={mine && !!term && e.event_id === match}
                                onToggle={toggleMessage}
                              />
                            )
                          )}
                          <ReactionRow
                            reactions={reactions}
                            uid={c.uid}
                            readOnly={r.readOnly}
                            onReact={(key) => react(e, key)}
                          >
                            <Button
                              variant="ghost"
                              title={tr('messageActions')}
                              aria-haspopup="menu"
                              aria-expanded={menu === e}
                              aria-label={
                                tr('actionsAt') +
                                clock(e.origin_server_ts)
                              }
                              onClick={(ev) =>
                                messageMenu.timestamp(e, ev.currentTarget)
                              }
                            >
                              {r.pins.includes(e.event_id) && <Pin />}
                              {draft === e && (
                                <Clock3
                                  className="send-clock"
                                  aria-label={tr('sending')}
                                />
                              )}
                              {clock(e.origin_server_ts)}
                            </Button>
                          </ReactionRow>
                        </div>
                        {!r.readOnly && (
                          <div className="hover">
                            <Button
                              variant="ghost"
                              size="icon-lg"
                              title={tr('reply')}
                              onClick={() => answer(e.event_id)}
                            >
                              <Reply />
                            </Button>
                          </div>
                        )}
                        {!r.readOnly && (
                          <span aria-hidden="true" className="reply-rail">
                            <span className="reply-cue">
                              <svg viewBox="0 0 20 20" fill="currentColor">
                                <path d="M9 3Q9 2 8 3L1.6 9.2Q1 10 1.6 10.8L8 17Q9 18 9 17V13Q15 13 18.4 17Q19 17.6 18.9 16.6Q18 7.2 9 6.7Z" />
                              </svg>
                            </span>
                          </span>
                        )}
                      </article>
                    </div>
                  )
                })}
              </div>
            ))}
            {begin + 120 < all.length && (
              <Button
                variant="ghost"
                className="more"
                onClick={() =>
                  void locate(all[begin + 120].event_id).catch(err)
                }
              >
                {tr('next')}
              </Button>
            )}
          </ScrollArea>
          <div className="chat-dock" ref={dock}>
            <div className="float">
              {visible && !exiting && !notice && <LinkHint pane={pane} />}
              {notice && <span role="status" className="chat-notice">
                {notice === tr('saved') && <Bookmark aria-hidden="true" />}
                {notice}
              </span>}
              {renderJump && (
                <Button
                  variant="ghost"
                  onClick={() => jumpToLatest()}
                  className={showJump || jumpMode === 'button' ? 'jump-action jump-latest' : 'jump-action'}
                  inert={!showJump}
                  aria-hidden={!showJump}
                  aria-label={
                    r.unread
                      ? tr('jumpUnread') + r.unread
                      : tr('jumpNew')
                  }
                  title={tr('jumpNew')}
                >
                  <ArrowDown />
                  {!!r.unread && (
                    <span className="jump-count">
                      <Rolling text={r.unread > 99 ? '99+' : String(r.unread)} jump />
                    </span>
                  )}
                </Button>
              )}
            </div>
            {!r.readOnly && (
              <Composer
                fileReceiver={fileDrop.receiver}
                c={c}
                r={r}
                selectReply={selectReply}
                hideQuote={!!draft}
                showQuote={(quote) => void locate(quote, 'contour').catch(err)}
                reply={answer}
                beginAttachments={(files, field) => {
                  // Hide sync echoes even when an upload was already cached.
                  flushSync(() => setPendingFiles(files.slice()))
                  return (ok) => {
                    if (ok && field.clientHeight) {
                      // Start only once the whole batch is confirmed. The user
                      // may have scrolled or resized the editor while waiting.
                      beforeSend()
                      const shot = capturePhotos(field, files)
                      if (shot.oldBottom != null)
                        shot.oldBottom -= jumpGap.current
                      mediaLaunch.current = shot
                      centerOn('')
                    }
                    setPendingFiles(undefined)
                  }
                }}
                beforeSend={beforeSend}
                previewText={(txn, content, box) => {
                  const list = pane.current
                  if (
                    !list?.clientHeight ||
                    !visible ||
                    (!follow.current && jumpFrame.current === null) ||
                    document.hidden ||
                    matchMedia('(prefers-reduced-motion: reduce)').matches
                  )
                    return
                  flight.current?.()
                  sendingTxn.current = txn
                  // Measure at the eventual bottom, then restore the moving
                  // viewport in the layout effect before the first paint.
                  const lastEntry = list.querySelector(
                    '.day-group:last-child .entry:last-child',
                  )
                  launch.current = {
                    box,
                    scroll: dock.current?.querySelector('textarea')?.scrollTop ?? 0,
                    reply: takeReply(
                      dock.current?.querySelector<HTMLElement>(
                        'footer .compose-field[data-reply=true]',
                      ),
                    ),
                    bottom:
                      (lastEntry?.getBoundingClientRect().bottom ?? 0) -
                      jumpGap.current,
                  }
                  flushSync(() =>
                    setDraft({
                      event_id: txn,
                      type: 'm.room.message',
                      content,
                      sender: c.uid,
                      origin_server_ts: Date.now(),
                      unsigned: { transaction_id: txn },
                    }),
                  )
                }}
                finishText={(failed) => {
                  if (failed) flight.current?.()
                  setDraft(undefined)
                }}
              />
            )}
          </div>
        </>
      )}
      {menu && messageMenu.anchor && (
        <MessageMenu
          anchor={messageMenu.anchor}
          close={messageMenu.close}
          reactions={
            !r.readOnly &&
            ['👍', '❤️', '🔥', '😁', '🤔', '👎'].map((k) => (
              <Button
                role="menuitem"
                tabIndex={-1}
                variant="ghost"
                className="size-10 text-xl p-0"
                key={k}
                onClick={() => react(menu, k)}
              >
                {k}
              </Button>
            ))
          }
        >
          {!r.readOnly && (
            <Button
              role="menuitem"
              tabIndex={-1}
              variant="ghost"
              onClick={() => {
                answer(menu.event_id)
                messageMenu.close()
              }}
            >
              <Reply />
              {tr('reply')}
            </Button>
          )}
          {photos.length > 1 && !selectedPhoto ? (
            <div>
              <p className="px-2 pb-2 text-sm font-medium">
                {tr('copyImage')}
              </p>
              <div className="grid grid-cols-5 gap-1">
                {photos.map((photo, i) => {
                  const src = photoURL(photo)
                  return (
                    <Button
                      role="menuitem"
                      tabIndex={-1}
                      key={photo.event_id}
                      variant="ghost"
                      className="aspect-square h-auto w-full overflow-hidden p-0"
                      aria-label={tr('copyImageIndex') + (i + 1)}
                      onClick={() => void run(() => copyPhoto(photo))}
                    >
                      {src ? (
                        <img
                          alt=""
                          className="size-full object-cover"
                          src={src}
                        />
                      ) : (
                        i + 1
                      )}
                    </Button>
                  )
                })}
              </div>
            </div>
          ) : (
            photos.length > 0 && (
              <Button
                role="menuitem"
                tabIndex={-1}
                variant="ghost"
                onClick={() =>
                  void run(() =>
                    copyPhoto(
                      photos.find((x) => x.event_id === selectedPhoto) ??
                        photos[0],
                    ),
                  )
                }
              >
                <Copy />
                {tr('copyImage')}
              </Button>
            )
          )}
          {(!photos.length ||
            (menu.content.filename &&
              menu.content.filename !== menu.content.body &&
              body(menu))) && (
            <Button
              role="menuitem"
              tabIndex={-1}
              variant="ghost"
              onClick={() => void run(() => copyMessage(body(menu)))}
            >
              <Copy />
              {photos.length ? tr('copyCaption') : tr('copy')}
            </Button>
          )}
          {(c.saved || c.canCreateSaved) && r !== c.saved && (
            <Button
              role="menuitem"
              tabIndex={-1}
              variant="ghost"
              onClick={() => void run(() => save(menu))}
            >
              <Bookmark />{tr('saveMessage')}
            </Button>
          )}
          {!r.readOnly && (
            <Button
              role="menuitem"
              tabIndex={-1}
              variant="ghost"
              onClick={() => void run(() => c.pin(r, menu.event_id))}
            >
              {r.pins.includes(menu.event_id) ? (
                <>
                  <PinOff />
                  {tr('unpin')}
                </>
              ) : (
                <>
                  <Pin />
                  {tr('pin')}
                </>
              )}
            </Button>
          )}
        </MessageMenu>
      )}
      {info && (
        <Panel title={r.name} grouped close={() => details(false)}>
          <GroupedSection title={state}>
            {r.agentId && (
              <SettingsRow label="Matrix ID" hint={<span className="select-text break-all">{r.agentId}</span>} />
            )}
            {model && <SettingsRow label={tr('model')} value={r.status.model} />}
            {effort && <SettingsRow label={tr('effort')} value={effort} />}
            <SettingsRow
              label={tr('mode')}
              value={c.demo ? tr('localDemo') : 'Matrix'}
            />
          </GroupedSection>
          {!!(model || quotas.length || r.status.context != null) && (
            <GroupedSection title={tr('usage')}>
              <div className="grid gap-4 p-4">
                {r.status.context != null ? (
                  <LimitMeter label={tr('context')} pct={r.status.context} />
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {tr('noContext')}
                  </span>
                )}
                {r.status.limits?.length ? (
                  r.status.limits.map((q, i) => (
                    <LimitMeter
                      key={i}
                      label={quotaLabel(q.minutes, true)}
                      note={quotaReset(q.resetsAt)}
                      index={i + 1}
                      pct={q.used}
                    />
                  ))
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {tr('noLimits')}
                  </span>
                )}
              </div>
            </GroupedSection>
          )}
          {!!r.pins.length && (
            <GroupedSection title={tr('pinnedMessages')}>
              {r.pins.map((p) => (
                <SettingsRow
                  key={p}
                  chevron
                  onClick={() => {
                    details(false)
                    void locate(p, 'contour').catch(err)
                  }}
                  label={
                    body(r.events.get(p)).slice(0, 65) ||
                    tr('pinnedMessage')
                  }
                />
              ))}
            </GroupedSection>
          )}
          <Button
            variant="secondary"
            className="h-10"
            onClick={() => details(false)}
          >
            {tr('close')}
          </Button>
        </Panel>
      )}
    </section>
  )
}
