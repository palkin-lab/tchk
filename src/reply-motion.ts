// Reserve the reply's height once. During the 220 ms transition only visual
// offsets change. The input, selection and the scrollable area keep their size.
export function revealReply(row: HTMLElement, start: number, end: number) {
  const field = row.parentElement!
  const feed = field.closest('.chat')?.querySelector<HTMLElement>('.feed')
  const style = getComputedStyle(row)
  const space = parseFloat(style.height) + parseFloat(style.marginBottom) +
    (row.nextElementSibling?.matches('.file-tray') ? 2 : 0)
  const follow =
    feed && feed.scrollHeight - feed.scrollTop - feed.clientHeight < 55
  const timing = {
    duration: 220,
    easing: 'cubic-bezier(.28,.12,.25,1)',
    fill: 'both' as const,
  }
  const progress = [start, end]
  const hidden = (v: number) => (1 - v) * space
  const main = row.animate(
    progress.map((v) => ({
      opacity: v,
      transform: 'translateY(' + hidden(v) + 'px)',
      clipPath: 'inset(0 0 ' + hidden(v) + 'px)',
    })),
    { ...timing, id: 'reply-height' },
  )
  // Slide the rounded top, keeping the bottom corners fixed on ::before.
  // The two surfaces meet half a control above the bottom, even mid-reversal.
  // Land the outline on a physical pixel so a 1px stroke stays sharp.
  const scale = window.devicePixelRatio || 1
  const travel = Math.round(space * scale) / scale
  const offset = (v: number) => (1 - v) * travel
  const plate = document.createElement('div')
  plate.className = 'reply-plate'
  plate.inert = true
  field.append(plate)
  field.dataset.replyMoving = ''
  const effects = [
    main,
    plate.animate(
      progress.map((v) => ({
        transform: 'translateY(' + offset(v) + 'px)',
        clipPath: 'inset(-28px -28px calc(var(--control) / 2 + ' + offset(v) + 'px))',
      })),
      { ...timing, id: 'reply-surface' },
    ),
  ]
  // Compensate for the dock inset only for readers following the last message.
  // Move the viewport, so the scroll range stays fixed and the last line
  // is never clipped by the end of the message column.
  if (follow && feed) {
    const frames = progress.map((v) => ({
      transform: 'translateY(' + hidden(v) + 'px)',
    }))
    effects.push(
      feed.animate(frames, {
        ...timing,
        composite: 'add',
        id: 'reply-history',
      }),
    )
  }
  return {
    main,
    cancel: () => {
      effects.forEach((a) => a.cancel())
      plate.remove()
      delete field.dataset.replyMoving
    },
    finish: () => effects.forEach((a) => a.finish()),
  }
}
