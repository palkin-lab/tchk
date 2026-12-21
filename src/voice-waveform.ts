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
    // Sample a short slice like the recorder. Averaging several seconds
    // per bar makes speech look almost flat on long messages.
    const width = pcm.length / 60
    const span = Math.min(width, .09 * buffer.sampleRate)
    const bars = Array.from({ length: 60 }, (_, i) => {
      const start = Math.floor((i + .5) * width - span / 2)
      const end = Math.min(pcm.length, start + Math.ceil(span))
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
