// Match the recorder's 3px bars on a 5px pitch. Matrix clients may supply
// anything from a few samples to hundreds, independent of the displayed width.
export function messageHeights(samples: number[], count: number) {
  const at = (i: number) => Math.min(1024, Math.max(0, Number(samples[i]) || 0))
  const levels = Array.from({ length: count }, (_, i) => {
    const x = Math.max(0, (i + .5) * samples.length / count - .5)
    const k = Math.floor(x)
    if (samples.length <= count) {
      const next = Math.min(k + 1, samples.length - 1)
      return at(k) + (at(next) - at(k)) * (x - k)
    }
    const mid = Math.round(x)
    return (at(mid - 1) + 2 * at(mid) + at(mid + 1)) / 4 +
      (at(mid - 2) + at(mid + 2)) * .16
  })
  const peak = Math.max(1, ...levels)
  return levels.map(level => 3 + 25.6 * Math.pow(level / peak, .86))
}

// Some Matrix clients send a voice marker and duration but omit the samples.
// Decode only one visible clip at a time, at speech bandwidth, without opening
// an audio output. A missing decoder must never prevent playback.
let pending = Promise.resolve()

export function readWaveform(blob: Blob, signal: AbortSignal, ready: (bars: number[]) => void) {
  pending = pending.then(async () => {
    if (signal.aborted) return
    const data = await blob.arrayBuffer()
    if (signal.aborted) return
    const decoder = new OfflineAudioContext(1, 1, 8000)
    const buffer = await decoder.decodeAudioData(data)
    if (signal.aborted) return
    const pcm = buffer.getChannelData(0)
    // Keep the recorder's 90 ms rhythm until the track width is known.
    // Pre-shrinking to 60 bars would smooth over pauses a second time.
    const span = Math.round(.09 * buffer.sampleRate)
    const count = Math.min(10000, Math.max(1, Math.floor(pcm.length / span)))
    const bars = Array.from({ length: count }, (_, i) => {
      const start = count < 10000 ? i * span : Math.floor(i * pcm.length / count)
      const end = Math.min(pcm.length, start + span)
      let energy = 0
      for (let j = start; j < end; j++) energy += pcm[j] * pcm[j]
      return Math.sqrt(energy / Math.max(1, end - start))
    })
    const peak = Math.max(.01, ...bars)
    ready(bars.map(value => Math.round(1024 * value / peak)))
  }).catch(() => {
    // Keep the flat seekable track if Web Audio cannot decode the container.
  })
}
