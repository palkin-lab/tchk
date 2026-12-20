import { useLayoutEffect, useRef, type RefObject } from 'react'

export const sampleMs = 90
export type Signal = { bars: number[]; sampledAt: number }

// Draw in viewport coordinates. A long recording must never move a composited
// layer thousands of pixels away from the masked viewport on mobile WebKit.
export function RecordingWave({
  signal, paused,
}: { signal: RefObject<Signal>; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const phase = useRef(0)
  useLayoutEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')
    if (!ctx) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0, width = 0, height = 0, color = '', drawn = -1
    function paint(now: number) {
      const { bars, sampledAt } = signal.current
      if (!paused) {
        phase.current = reduced.matches ? 1 :
          Math.max(0, Math.min(1, (now - sampledAt) / sampleMs))
      }
      const progress = bars.length + phase.current
      if (progress === drawn || !width) return
      drawn = progress
      ctx!.clearRect(0, 0, width, height)
      ctx!.fillStyle = color
      ctx!.beginPath()
      // Two silent lead-in dots make even the first frame visible. They
      // belong to the display only, never to the recorded waveform.
      for (let i = bars.length - 1; i >= -2; --i) {
        const age = progress - 1 - i
        const x = width - 3 - 5 * age
        if (x <= -3) break
        const t = reduced.matches ? 1 : Math.min(1, age * sampleMs / 235)
        const h = 3 + (bars[i] ?? 0) / 40 * t * (2 - t)
        const alpha = (reduced.matches ? 1 : Math.min(1, age * sampleMs / 118))
          * Math.min(1, (x + 3) / 8)
        if (alpha < 1) {
          ctx!.fill()
          ctx!.beginPath()
          ctx!.globalAlpha = alpha
          ctx!.roundRect(x, (height - h) / 2, 3, h, 1.5)
          ctx!.fill()
          ctx!.globalAlpha = 1
          ctx!.beginPath()
        } else {
          ctx!.roundRect(x, (height - h) / 2, 3, h, 1.5)
        }
      }
      ctx!.fill()
    }
    function resize() {
      width = el.clientWidth
      height = el.clientHeight
      if (!width || !height) return
      const scale = window.devicePixelRatio || 1
      el.width = Math.round(width * scale)
      el.height = Math.round(height * scale)
      ctx!.setTransform(scale, 0, 0, scale, 0, 0)
      color = getComputedStyle(el).color
      drawn = -1
      paint(performance.now())
    }
    function animate(now: number) {
      paint(now)
      frame = requestAnimationFrame(animate)
    }
    const box = new ResizeObserver(resize)
    box.observe(el)
    resize()
    if (!paused) frame = requestAnimationFrame(animate)
    return () => {
      box.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [signal, paused])
  return <canvas className="wave" ref={canvas} aria-hidden="true" />
}
