import { onPhone, moveHistory, mobileFlight } from './mobile-flight'
import type { Attachment } from './attachments'
import type { Ev } from './matrix'
import { pinnedDate, sendTiming, revealStamp, softenFlight } from './send-motion'

export function matchesPhoto(e: Ev, file: Attachment) {
  return (
    e.unsigned?.transaction_id === file.txn ||
    (!e.unsigned?.transaction_id && !!file.url && e.content.url === file.url)
  )
}
const rect = (e: Element) => e.getBoundingClientRect()
export function capturePhotos(field: HTMLElement, files: Attachment[]) {
  // The live editor may already contain a different, unsent message.
  const caption = field.querySelector<HTMLElement>('.pending-caption')
  const editor = caption ?? field.querySelector('textarea') ?? field
  const voice = field.querySelector('.voice-preview .row')
  const draft = Array.from(field.querySelectorAll<HTMLElement>('.attachment'))
  // Voice is sent first but its playback controls sit below the other files.
  const byId = new Map(draft.map((node) => [node.dataset.draftId, node]))
  const nodes = files
    .map((file, i) => (file.txn && byId.get(file.txn)) || draft[i])
    .filter(Boolean)
  const clip = field.querySelector('[data-files]')?.getBoundingClientRect()
  const waveform = voice?.querySelector('.voice-bars')?.cloneNode(true) as
    HTMLElement | undefined
  waveform?.querySelectorAll(':not(i)').forEach((el) => el.remove())
  const style = getComputedStyle(editor)
  const box = rect(field)
  const tag = field.querySelector('.quote-link')
  const text = rect(editor)
  if (caption) box.height = text.bottom - box.top
  const left = parseFloat(style.paddingLeft)
  return {
    files,
    box,
    tag: tag && rect(tag),
    color: getComputedStyle(field).backgroundColor,
    oldBottom: field
      .closest('.chat')
      ?.querySelector('.day-group:last-child .entry:last-child')
      ?.getBoundingClientRect().bottom,
    font: style.fontSize,
    line: style.lineHeight,
    text: new DOMRect(
      text.x + left,
      text.y + parseFloat(style.borderTopWidth),
      text.width - left - parseFloat(style.paddingRight),
      text.height,
    ),
    waveform,
    clip,
    clock: voice?.querySelector('.voice-duration')?.textContent,
    play: voice?.querySelector('button:nth-of-type(2) svg')?.cloneNode(true),
    tiles: nodes.map((node) => {
      const tile = rect(node)
      if (!clip || node === voice) return tile
      const y = Math.max(clip.top, Math.min(clip.bottom, tile.top))
      return new DOMRect(
        tile.x,
        y,
        tile.width,
        Math.max(0, Math.min(tile.bottom, clip.bottom) - y),
      )
    }),
    controls: Array.from(
      field.querySelectorAll<HTMLElement>(
        '.quote-dismiss,.primary,.draft-remove,.voice-resume,.voice-send,.voice-preview .row > button:first-of-type',
      ),
      (e) => {
        const css = getComputedStyle(e)
        const svg = e.querySelector('svg')
        return {
          remove: e.classList.contains('draft-remove'),
          box: rect(e),
          color: css.color,
          background: css.background,
          icon: svg?.cloneNode(true) as SVGElement | undefined,
          size: svg && rect(svg),
        }
      },
    ),
  }
}

export function flyPhotos(
  list: HTMLElement,
  bubble: HTMLElement,
  source: ReturnType<typeof capturePhotos>,
  done: () => void,
  rest: HTMLElement[] = [],
  gap = 0,
) {
  const chat = list.closest<HTMLElement>('.chat')!
  const frame = rect(chat),
    box = source.box
  const bubbles = [bubble, ...rest]
  const bounds = bubbles.map(rect)
  const first = bounds[0]
  const left = Math.min(...bounds.map((b) => b.left))
  const dest = new DOMRect(
    left,
    first.top,
    Math.max(...bounds.map((b) => b.right)) - left,
    bounds[bounds.length - 1].bottom - first.top,
  )
  const tiles = bubbles.flatMap((node) =>
    Array.from(
      node.querySelectorAll<HTMLElement>(
        ':scope > :is(.picture,.video-item,.download,audio,.voice-message),:scope > .album > div > :is(.picture,.video-item,.download,audio,.voice-message),:scope > .payload .picture',
      ),
    ),
  )
  const z = first.width / parseFloat(getComputedStyle(bubble).width)
  if (
    !z ||
    !dest.height ||
    tiles.length !== source.files.length ||
    tiles.length !== source.tiles.length
  )
    return
  const plane = document.createElement('div')
  plane.inert = true
  plane.className = 'mine send-flight photo-flight'
  plane.setAttribute('aria-hidden', 'true')
  const px = (v: number) => v / z + 'px'
  const style = getComputedStyle(bubble)
  Object.assign(plane.style, {
    left: px(dest.left - frame.left - chat.clientLeft),
    top: px(dest.top - frame.top - chat.clientTop),
    zoom: String(z),
    color: style.color,
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
  })
  const duration = sendTiming.flight
  const phone = onPhone() ? mobileFlight(chat, plane, box, dest, z, duration) : undefined
  if (!phone) chat.append(plane)
  const smooth = (n: number) => {
    const t = Math.min(1, n)
    return t * t * (3 - 2 * t)
  }
  const path = phone ? [] : Array.from({ length: 31 }, (_, i) => {
    const t = i / 30,
      x = 1 - smooth((t * duration) / 205),
      y = 1 - smooth((t * duration) / 285)
    return {
      transform:
        'translate(' +
        px((box.left - dest.left) * x) +
        ',' +
        px((box.top - dest.top) * (1 - t) ** 3) +
        ')',
      width: px(dest.width + (box.width - dest.width) * x),
      height: px(dest.height + (box.height - dest.height) * y),
    }
  })
  const phase = (duration: number, delay = 0) => ({
    duration,
    delay: phone && !delay ? 16 : delay,
    fill: 'both' as const,
    easing: 'cubic-bezier(.333333,0,.666667,1)',
  })
  plane.animate(
    [
      { backgroundColor: source.color },
      { backgroundColor: style.backgroundColor },
    ],
    phase(115),
  )
  plane.animate(
    [{ borderRadius: px(24) }, { borderRadius: style.borderRadius }],
    phase(225),
  )
  const urls: string[] = []
  function place(
    node: HTMLElement,
    from: DOMRect,
    to: DOMRect,
    extra?: Keyframe[],
  ) {
    plane.append(node)
    node.animate(
      [
        {
          left: px(from.left - box.left),
          width: px(from.width),
          ...extra?.[0],
        },
        { left: px(to.left - dest.left), width: px(to.width), ...extra?.[1] },
      ],
      phase(205),
    )
    node.animate(
      [
        { top: px(from.top - box.top), height: px(from.height) },
        { top: px(to.top - dest.top), height: px(to.height) },
      ],
      phase(285),
    )
  }
  const quote = bubble.querySelector<HTMLElement>('.origin')
  if (quote && source.tag)
    place(quote.cloneNode(true) as HTMLElement, source.tag, rect(quote))
  tiles.forEach((tile, i) => {
    if (!tile.classList.contains('picture')) {
      // Never clone a live player or fetch the audio a second time.
      if (tile.matches('audio,.voice-message')) {
        const wave = document.createElement('div')
        wave.className = 'flight-voice'
        if (source.play) wave.append(source.play)
        if (source.waveform) wave.append(source.waveform)
        wave.append(source.clock ?? '')
        place(wave, source.tiles[i], rect(tile))
      } else if (tile.matches('.download')) {
        // Keep the real icon, title and size through the last frame.
        const copy = tile.cloneNode(true) as HTMLElement
        copy.style.overflow = 'hidden'
        place(copy, source.tiles[i], rect(tile))
      } else if (tile.querySelector('.video-frame > .video-poster')) {
        // Copy only the static artwork, never a player or its media source.
        const frame = tile.querySelector<HTMLElement>('.video-frame')!
        const copy = frame.cloneNode(false) as HTMLElement
        for (const part of frame.querySelectorAll(':scope > :is(.video-poster,.video-duration,.video-download)'))
          copy.append(part.cloneNode(true))
        copy.style.overflow = 'hidden'
        copy.style.aspectRatio = 'auto'
        copy.style.maxHeight = 'none'
        place(copy, source.tiles[i], rect(frame))
      } else {
        const copy = document.createElement('div')
        copy.className = 'flight-file'
        const icon = tile.querySelector('svg')?.cloneNode(true)
        const label = document.createElement('span')
        label.textContent = source.files[i].file.name
        if (icon) copy.append(icon)
        copy.append(label)
        place(copy, source.tiles[i], rect(tile))
      }
      return
    }
    const img = new Image()
    img.src = URL.createObjectURL(source.files[i].file)
    urls.push(img.src)
    // Match the final crop, including full-width album cells.
    img.style.borderRadius = getComputedStyle(tile).borderRadius
    const target = tile.querySelector('img')
    if (target) {
      const css = getComputedStyle(target)
      img.style.objectFit = css.objectFit
      img.style.objectPosition = css.objectPosition
    }
    place(img, source.tiles[i], rect(tile))
  })
  const text = bubble.querySelector<HTMLElement>('.md')
  if (text) {
    const target = getComputedStyle(text)
    const copy = text.cloneNode(true) as HTMLElement
    place(copy, source.text, rect(text), [
      {
        fontSize: px(parseFloat(source.font)),
        lineHeight: px(parseFloat(source.line)),
      },
      { fontSize: target.fontSize, lineHeight: target.lineHeight },
    ])
  }
  const meta = bubble.querySelector<HTMLElement>('.meta')
  if (meta) {
    const end = rect(meta),
      stamp = meta.cloneNode(true) as HTMLElement
    Object.assign(stamp.style, {
      bottom: px(dest.bottom - end.bottom),
      right: px(dest.right - end.right),
    })
    plane.append(stamp)
    revealStamp(stamp)
  }
  for (const control of phone ? [] : source.controls) {
    if (!control.icon || !control.size) continue
    const c = document.createElement('div'),
      b = control.box
    if (
      !b.width ||
      !b.height ||
      b.bottom > box.bottom + 1 ||
      b.top < box.top - 1
    )
      continue
    if (
      control.remove &&
      source.clip &&
      (b.top < source.clip.top - 1 || b.bottom > source.clip.bottom + 1)
    )
      continue
    const right = box.right - b.right < 50
    Object.assign(c.style, {
      display: 'grid',
      placeItems: 'center',
      width: px(b.width),
      height: px(b.height),
      ...(right
        ? { right: px(box.right - b.right) }
        : { left: px(b.left - box.left) }),
      top: px(b.top - box.top),
      borderRadius: '50%',
      color: control.color,
      background: control.background,
    })
    control.icon.style.width = px(control.size.width)
    control.icon.style.height = px(control.size.height)
    c.append(control.icon)
    plane.append(c)
    c.animate([{ opacity: 1 }, { opacity: 0 }], phase(96))
  }
  const current = bubble.closest('.entry')!
  const previous = current.previousElementSibling
  const moving: Animation[] = []
  if (previous && source.oldBottom) {
    const delta = source.oldBottom - rect(previous).bottom
    if (phone ? delta !== 0 : delta > 0 && delta < frame.height) {
      for (const item of list.querySelectorAll('.entry,.date')) {
        if ((phone && bubbles.some(b => item.contains(b))) || item === current || pinnedDate(list, item) || rect(item).bottom < frame.top - delta - gap) continue
        moving.push(
          phone ? moveHistory(item, delta / z) : item.animate(
            [
              { transform: 'translateY(' + px(delta) + ')' },
              { transform: 'translateY(0)' },
            ],
            {
              duration: sendTiming.history,
              easing: gap ? 'cubic-bezier(.333333,0,.666667,1)' : 'cubic-bezier(.333333,1,.666667,1)',
            },
          ),
        )
      }
    }
  }
  // Keep a single moving surface, fading to the real controls at the end.
  // Native audio controls and separate Matrix batches cannot be cloned exactly.
  const handoff = rest.length || tiles.some((el) => !el.matches('.picture'))
  const reveal: Animation[] = []
  for (const node of bubbles) {
    node.setAttribute('data-in-flight', '')
    if (handoff) {
      reveal.push(
        node.animate(
          [
            { opacity: 0 },
            { opacity: 1 },
          ],
          {
            delay: duration - 100,
            duration: 100,
            fill: 'forwards',
          },
        ),
      )
    }
  }
  if (handoff)
    plane.animate([{ opacity: 1 }, { opacity: 0 }], phase(100, duration - 100))
  const motion = phone?.motion ?? plane.animate(path, { duration, fill: 'both' })
  if (gap && !phone) softenFlight(plane)
  const events = ['pointerdown', 'wheel', 'touchstart']
  function cleanup() {
    if (!plane.parentNode) return
    motion.onfinish = null
    phone?.remove()
    plane.remove()
    moving.forEach((a) => a.cancel())
    reveal.forEach((a) => a.cancel())
    for (const node of bubbles) node.removeAttribute('data-in-flight')
    for (const url of urls) URL.revokeObjectURL(url)
    for (const name of events) list.removeEventListener(name, cleanup)
    done()
  }
  motion.onfinish = cleanup
  for (const name of events)
    list.addEventListener(name, cleanup, { passive: true })
  return cleanup
}
