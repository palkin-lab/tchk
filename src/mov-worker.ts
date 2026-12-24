import {
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  QTFF,
} from 'mediabunny'

// This worker receives only a local Blob. It never needs a URL or a session.
async function convert(blob: Blob, avc: boolean) {
  const input = new Input({
    formats: [QTFF, MP4],
    source: new BlobSource(blob),
  })
  try {
    const video = await input.getPrimaryVideoTrack()
    const audio = await input.getPrimaryAudioTrack()
    if (!video || !['avc', 'hevc'].includes((await video.getCodec()) ?? ''))
      return null
    if (audio && (await audio.getCodec()) !== 'aac') return null
    const width = await video.getDisplayWidth()
    const height = await video.getDisplayHeight()
    if (!(width > 0 && height > 0) || width * height > 4096 * 2304) return null
    // Preserve orientation and AAC. Re-encode video only after decoder failure.
    const scale = Math.min(1, 1280 / Math.max(width, height))
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    })
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      showWarnings: false,
      video: avc
        ? {
            codec: 'avc',
            forceTranscode: true,
            bitrate: 2500000,
            width: Math.max(2, 2 * Math.floor((width * scale) / 2)),
            height: Math.max(2, 2 * Math.floor((height * scale) / 2)),
            fit: 'contain',
            frameRate: 24,
          }
        : {},
    })
    if (!conversion.isValid || conversion.discardedTracks.length) return null
    await conversion.execute()
    const data = output.target.buffer
    return data?.byteLength ? new Blob([data], { type: 'video/mp4' }) : null
  } finally {
    input.dispose()
  }
}

self.onmessage = ({ data }) => {
  void convert(data.blob, data.avc).then(
    (copy) => self.postMessage(copy),
    () => self.postMessage(null),
  )
}
