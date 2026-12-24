import { useLayoutEffect, useRef, type RefObject } from 'react'

export const sampleMs = 90
export type Signal = { bars: number[]; onSample?: () => void }

const pitch = 5
const runway = 32

// Paint only when audio arrives. The compositor can advance the existing
// strip even when WebKit is busy scrolling the conversation.
export function RecordingWave({
  signal, paused,
}: { signal: RefObject<Signal>; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const el = canvas.current!
    const box = el.parentElement!
    const ctx = el.getContext('2d')
    if (!ctx) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const source = signal.current
    let width = 0, height = 0
    let motion: Animation | undefined
    let tick = 0, base = 0
    // Keep a bounded display history independent of the audio samples saved
    // with the message. A delayed callback must not move old bars backwards.
    const trace: number[] = []
    function paint() {
      if (!width || !height) return
      const bars = source.bars
      const limit = Math.ceil(width / pitch) + 4
      const time = Number(motion?.currentTime ?? 0)
      const next = motion ? Math.max(tick, Math.round(time / sampleMs)) : 0
      if (!motion || !trace.length || next - tick >= limit) {
        trace.splice(0, trace.length, ...bars.slice(-limit))
      } else if (next > tick) {
        for (let i = tick; i < next; i++) trace.push(bars.at(-1) ?? 0)
        if (trace.length > limit) trace.splice(0, trace.length - limit)
      } else {
        trace[trace.length - 1] = bars.at(-1) ?? 0
      }
      tick = next
      // Shift the small backing canvas and its contents by equal and opposite
      // amounts. Keep the same compositor animation and its fractional phase.
      if (tick - base >= runway - 4) {
        base = tick
        el.style.left = base * pitch + 'px'
      }
      const offset = tick - base
      const count = trace.length
      ctx!.clearRect(0, 0, width + runway * pitch, height)
      ctx!.beginPath()
      // The two leading dots never enter the audio or the saved waveform.
      for (let i = count - 1; i >= -2; --i) {
        const age = count - 1 - i
        const x = width - 3 + pitch * (offset - age)
        if (age * pitch > width + pitch) break
        const t = reduced.matches ? 1 : Math.min(1, (age + 0.5) * sampleMs / 235)
        const h = 3 + (trace[i] ?? 0) / 40 * t * (2 - t)
        ctx!.roundRect(x, (height - h) / 2, 3, h, 1.5)
      }
      ctx!.fill()
    }
    function resize() {
      width = box.clientWidth
      height = box.clientHeight
      if (!width || !height) return
      const scale = window.devicePixelRatio || 1
      const span = width + runway * pitch
      el.style.width = span + 'px'
      el.width = Math.round(span * scale)
      el.height = Math.round(height * scale)
      ctx!.setTransform(scale, 0, 0, scale, 0, 0)
      ctx!.fillStyle = getComputedStyle(el).color
      trace.length = 0
      paint()
    }
    function start() {
      motion?.cancel()
      motion = undefined
      tick = base = 0
      el.style.left = '0px'
      if (!paused && !reduced.matches) {
        const steps = 240000
        motion = el.animate(
          [{ transform: 'translate3d(0,0,0)' },
           { transform: `translate3d(-${steps * pitch}px,0,0)` }],
          { duration: steps * sampleMs, easing: 'linear', fill: 'forwards' },
        )
        if (document.timeline.currentTime != null)
          motion.startTime = document.timeline.currentTime
      }
      resize()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(box)
    reduced.addEventListener('change', start)
    source.onSample = paint
    start()
    return () => {
      delete source.onSample
      observer.disconnect()
      reduced.removeEventListener('change', start)
      motion?.cancel()
    }
  }, [signal, paused])
  return <span className="wave-window" aria-hidden="true">
    <canvas className="wave" ref={canvas} />
  </span>
}
