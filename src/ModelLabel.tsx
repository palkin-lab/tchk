import { useLayoutEffect, useRef } from 'react'

const codes: Record<string, string> = {
  low: 'L',
  medium: 'M',
  high: 'H',
  xhigh: 'XH',
  max: 'MX',
  ultra: 'U',
}

// Only the space left after the agent's name is available to the model.
export function ModelLabel({
  model,
  effort,
}: {
  model: string
  effort?: string
}) {
  const tag = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = tag.current!
    const name = el.children[0],
      level = el.children[1]
    const measure = document.createElement('canvas').getContext('2d')
    if (!measure) return
    const chars = Array.from(model)
    const short = effort && (codes[effort.toLowerCase()] || effort)
    function fit() {
      const width = el.clientWidth - 2
      if (width <= 0) return
      const css = getComputedStyle(el)
      measure!.font = css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily
      const fits = (s: string) => measure!.measureText(s).width <= width
      let text = model
      let suffix = effort ? ' · ' + effort : ''
      if (short && !fits(text + suffix)) suffix = ' · ' + short
      if (!fits(text + suffix)) {
        text = ''
        let low = 2,
          high = chars.length - 1
        while (low <= high) {
          const n = (low + high) >> 1
          const test =
            chars
              .slice(0, Math.ceil(n / 2))
              .join('')
              .trimEnd() +
            '…' +
            chars
              .slice(-Math.floor(n / 2))
              .join('')
              .trimStart()
          if (fits(test + suffix)) {
            text = test
            low = n + 1
          } else high = n - 1
        }
        if (!text) suffix = short && fits(short) ? short : ''
      }
      if (name.textContent !== text) name.textContent = text
      if (level.textContent !== suffix) level.textContent = suffix
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [model, effort])
  return (
    <span className="model-tag" ref={tag}>
      <span className="model-name" />
      <span className="effort" />
    </span>
  )
}
