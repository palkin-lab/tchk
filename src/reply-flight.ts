// Read everything before React clears the reply. No draft text or controls are
// copied into a second quote. The actual outgoing bubble supplies both rows.
export function takeReply(field?: HTMLElement | null) {
  const quote = field?.querySelector<HTMLElement>('.quote-link')
  if (!field || !quote) return
  const editor = field.querySelector('textarea')!
  const style = getComputedStyle(field)
  const text = getComputedStyle(editor)
  const tagStyle = getComputedStyle(quote)
  return {
    box: field.getBoundingClientRect(),
    tag: quote.getBoundingClientRect(),
    tagFont: parseFloat(tagStyle.fontSize),
    tagLine: parseFloat(tagStyle.lineHeight),
    tagPaddingX: parseFloat(tagStyle.paddingLeft),
    tagPaddingY: parseFloat(tagStyle.paddingTop),
    tagBar: parseFloat(tagStyle.borderLeftWidth),
    tagMargin:
      parseFloat(text.borderTopWidth) +
      editor.getBoundingClientRect().top -
      quote.getBoundingClientRect().bottom,
    radius: parseFloat(style.borderTopLeftRadius),
    background: style.backgroundColor,
    shadow: style.boxShadow,
    font: parseFloat(text.fontSize),
    line: parseFloat(text.lineHeight),
    right: parseFloat(text.paddingRight),
    controls: Array.from(
      field.querySelectorAll<HTMLElement>('.primary,.quote-dismiss'),
      (button) => {
        const css = getComputedStyle(button)
        const svg = button.querySelector('svg')
        const icon = svg?.cloneNode(true) as SVGElement | undefined
        const size = svg?.getBoundingClientRect()
        if (icon && svg)
          icon.style.strokeWidth = getComputedStyle(svg).strokeWidth
        return {
          rect: button.getBoundingClientRect(),
          background: css.backgroundColor,
          color: css.color,
          border: parseFloat(css.borderLeftWidth),
          icon,
          size,
        }
      },
    ),
  }
}

export function flyReply(
  layer: HTMLElement,
  target: DOMRect,
  zoom: number,
  source: NonNullable<ReturnType<typeof takeReply>>,
  duration: number,
) {
  const bubble = layer.querySelector<HTMLElement>('.bubble')!
  const quote = bubble.querySelector<HTMLElement>('.origin')!
  const body = bubble.querySelector<HTMLElement>('.md')!
  const meta = bubble.querySelector<HTMLElement>('.meta')!
  const dest = quote.getBoundingClientRect()
  const end = meta.getBoundingClientRect()
  const { box, tag } = source
  const px = (n: number) => n / zoom + 'px'
  const phase = (ms: number, delay = 0) => ({
    duration: ms,
    delay,
    fill: 'both' as const,
    easing: 'cubic-bezier(.333333,0,.666667,1)',
  })
  const fade = [{ opacity: 1 }, { opacity: 0 }]
  layer.classList.add('joined-flight')

  const radius = px(source.radius)
  // The same parent carries the quote and message throughout. Width settles
  // early, with no scale transform on glyphs or independent vertical tracks.
  const style = getComputedStyle(bubble)
  const shape = {
    paddingTop: style.paddingTop,
    paddingLeft: style.paddingLeft,
    paddingRight: style.paddingRight,
    borderRadius: style.borderRadius,
    boxShadow: style.boxShadow,
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
  }
  const bg = style.backgroundColor
  const bar = getComputedStyle(quote)
  const quoteShape = {
    fontSize: bar.fontSize,
    lineHeight: bar.lineHeight,
    padding: bar.padding,
    marginBottom: bar.marginBottom,
    borderLeftWidth: bar.borderLeftWidth,
  }
  bubble.animate(
    [{ backgroundColor: source.background }, { backgroundColor: bg }],
    phase(115),
  )
  bubble.animate(
    [
      {
        paddingTop: px(tag.top - box.top),
        paddingLeft: px(tag.left - box.left),
        paddingRight: px(tag.left - box.left),
        borderRadius: radius,
        boxShadow: source.shadow,
        fontSize: px(source.font),
        lineHeight: px(source.line),
      },
      shape,
    ],
    phase(225),
  )
  quote.animate(
    [
      {
        width: px(tag.width),
        fontSize: px(source.tagFont),
        lineHeight: px(source.tagLine),
        padding: px(source.tagPaddingY) + ' ' + px(source.tagPaddingX),
        marginBottom: px(source.tagMargin),
        borderLeftWidth: px(source.tagBar),
      },
      { width: px(dest.width), ...quoteShape },
    ],
    phase(205),
  )
  body.animate(
    [
      { marginRight: px(source.right - (tag.left - box.left)) },
      { marginRight: '0px' },
    ],
    phase(205),
  )
  Object.assign(meta.style, {
    top: px(end.top - target.top),
    right: px(target.right - end.right),
    margin: 0,
  })
  for (const {
    rect,
    icon,
    size,
    background,
    color,
    border,
  } of source.controls) {
    if (!icon || !size) continue
    icon.style.width = px(size.width)
    icon.style.height = px(size.height)
    const button = document.createElement('div')
    Object.assign(button.style, {
      position: 'absolute',
      display: 'grid',
      placeItems: 'center',
      right: px(box.right - rect.right + border),
      width: px(rect.width - 2 * border),
      height: px(rect.height - 2 * border),
      borderRadius: '50%',
      background,
      color,
      ...(rect.top < tag.bottom
        ? { top: px(rect.top - box.top + border) }
        : { bottom: px(box.bottom - rect.bottom + border) }),
    })
    button.append(icon)
    layer.append(button)
    button.animate(fade, phase(96))
  }
  const path = Array.from({ length: 31 }, (_, i) => {
    const t = i / 30,
      a = Math.min(1, (t * duration) / 205),
      b = Math.min(1, (t * duration) / 285)
    const x = 1 - a * a * (3 - 2 * a),
      y = (1 - t) ** 3
    return {
      transform:
        'translate(' +
        px((box.left - target.left) * x) +
        ',' +
        px((box.top - target.top) * y) +
        ')',
      width: px(target.width + (box.width - target.width) * x),
      height: px(
        box.height + (target.height - box.height) * b * b * (3 - 2 * b),
      ),
    }
  })
  return layer.animate(path, { duration, fill: 'both' })
}
