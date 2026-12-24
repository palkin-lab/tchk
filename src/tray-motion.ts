// Measure only in add/remove handlers, never on typing, sync, or upload progress.
// Keep React's keyed previews and native controls in place throughout the change.
const windows = (field: HTMLElement) =>
  Array.from(
    field.querySelectorAll<HTMLElement>(
      '.file-tray [data-draft-id] > .draft-window',
    ),
  )
const animationsAllowed = () =>
  !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches
const bounds = (el: HTMLElement) => el.getBoundingClientRect()
const position = (x: number, y: number) => 'translate(' + x + 'px,' + y + 'px)'
const feedFor = (field: HTMLElement) =>
  field.closest('.chat')?.querySelector<HTMLElement>('.feed')
const clean = () => {}
export function beforeTray(field: HTMLElement | null) {
  if (!field || !animationsAllowed() || !field.offsetWidth) return
  const feed = feedFor(field)
  const follow =
    feed && feed.scrollHeight - feed.scrollTop - feed.clientHeight < 55
  const old = bounds(field.querySelector<HTMLElement>('.tray-plate') ?? field)
  const quote = field.querySelector<HTMLElement>('.quote')
  const summary = field.querySelector<HTMLElement>('.draft-summary')
  const prior = new Map(
    windows(field).map((node) => [
      node.parentElement!.dataset.draftId!,
      {
        node,
        box: bounds(node),
        opacity: getComputedStyle(node).opacity,
      },
    ]),
  )
  return {
    field,
    feed: follow ? feed : null,
    prior,
    old,
    quote: quote && bounds(quote),
    summary: summary && bounds(summary),
  }
}

export function animateTray(
  field: HTMLElement | null,
  before: ReturnType<typeof beforeTray>,
) {
  if (
    !field ||
    !before ||
    field !== before.field ||
    !animationsAllowed() ||
    !field.offsetWidth
  )
    return clean
  const { feed, prior, old } = before
  const end = bounds(field)
  const scale = end.width / field.offsetWidth
  if (!scale) return clean
  const delta = (old.top - end.top) / scale
  const strip = field.querySelector<HTMLElement>('.file-tray [data-files]')
  const limited =
    strip &&
    (strip.scrollHeight > strip.clientHeight + 1 ||
      strip.scrollWidth > strip.clientWidth + 1)
  const items = windows(field).map((node) => {
    const key = node.parentElement!.dataset.draftId!
    const source = prior.get(key)
    prior.delete(key)
    return { node, source, box: bounds(node) }
  })
  const reshape = items.some(
    ({ source, box }) => source && Math.abs(source.box.width - box.width) > 1,
  )
  const duration = reshape ? 285 : 220
  const timing: KeyframeAnimationOptions = {
    duration,
    easing: 'cubic-bezier(.30,.12,.24,1)',
    fill: 'both',
  }
  const effects: Animation[] = []
  const temporary: HTMLElement[] = []
  function animate(
    el: HTMLElement,
    id: string,
    frames: Keyframe[],
    options: KeyframeAnimationOptions = {},
  ) {
    const a = el.animate(frames, { ...timing, id: 'tray-' + id, ...options })
    effects.push(a)
    return a
  }
  function slide(el: HTMLElement | null, from: DOMRect | null, name: string) {
    if (!el) return
    if (!from) {
      animate(el, name, [
        { opacity: 0, transform: position(0, 7) },
        { opacity: 1, transform: 'none' },
      ])
      return
    }
    const y = (from.top - bounds(el).top) / scale
    if (Math.abs(y) > 0.3)
      animate(el, name, [{ transform: position(0, y) }, { transform: 'none' }])
  }
  slide(field.querySelector('.quote'), before.quote, 'quote')
  slide(field.querySelector('.draft-summary'), before.summary, 'summary')
  // Only the background and absolutely positioned crop windows change size.
  // Grid tracks, captions, audio controls and the feed already have final sizes.
  const plate = document.createElement('div')
  plate.className = 'tray-plate'
  plate.inert = true
  temporary.push(plate)
  field.append(plate)
  field.dataset.trayMoving = limited ? 'bounded' : 'free'
  const main = animate(plate, 'surface', [
    { height: old.height / scale + 'px' },
    { height: end.height / scale + 'px' },
  ])
  if (feed && Math.abs(delta) > 0.3)
    animate(
      feed,
      'history',
      [{ transform: position(0, old.top - end.top) }, { transform: 'none' }],
      { composite: 'add' },
    )
  for (const { node, source, box } of items) {
    if (!source) {
      animate(
        node,
        'enter',
        [
          { opacity: 0, transform: position(0, 7) },
          { opacity: 1, transform: 'none' },
        ],
        reshape ? { delay: duration * 0.51, duration: duration * 0.49 } : {},
      )
      continue
    }
    const b = source.box,
      x = (b.left - box.left) / scale,
      y = (b.top - box.top) / scale
    const start: Keyframe = {
      opacity: source.opacity,
      transform: position(x, y),
    }
    const finish: Keyframe = { opacity: 1, transform: 'none' }
    if (
      Math.abs(b.width - box.width) > 0.3 ||
      Math.abs(b.height - box.height) > 0.3
    ) {
      Object.assign(start, {
        width: b.width / scale + 'px',
        height: b.height / scale + 'px',
        zIndex: 2,
      })
      Object.assign(finish, {
        width: box.width / scale + 'px',
        height: box.height / scale + 'px',
        zIndex: 2,
      })
    } else if (Math.abs(x) + Math.abs(y) < 0.3 && source.opacity === '1')
      continue
    animate(node, 'crop', [start, finish])
  }
  // Only the already-painted thumbnail or type icon can leave the tray.
  // No active media elements, device handles, upload buttons or duplicate IDs.
  for (const { node, box, opacity } of prior.values()) {
    if (box.bottom <= old.top || box.top >= old.bottom) continue
    const image = node.querySelector('img')
    const symbol = node.querySelector<HTMLElement>('.file-symbol')
    const ghost = document.createElement('div')
    ghost.inert = true
    ghost.setAttribute('aria-hidden', 'true')
    ghost.className = 'tray-out'
    ghost.style.cssText =
      'left:' +
      (box.left - end.left) / scale +
      'px;top:' +
      (box.top - end.top) / scale +
      'px;width:' +
      box.width / scale +
      'px;height:' +
      box.height / scale +
      'px'
    if (image?.complete && image.naturalWidth) {
      const thumb = image.cloneNode(false) as HTMLImageElement
      thumb.alt = ''
      ghost.append(thumb)
    } else if (symbol) ghost.append(symbol.cloneNode(true))
    temporary.push(ghost)
    field.append(ghost)
    animate(
      ghost,
      'leave',
      [
        { opacity, transform: 'none' },
        { opacity: 0, transform: position(0, 5) },
      ],
      { duration: duration * (reshape ? 0.44 : 0.76) },
    )
  }
  const finish = () => {
    main.onfinish = null
    main.oncancel = null
    for (const a of effects) a.cancel()
    for (const el of temporary) el.remove()
    delete field.dataset.trayMoving
  }
  main.onfinish = main.oncancel = finish
  return finish
}
