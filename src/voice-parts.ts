import type { Attachment } from './attachments'
import { tr } from './i18n.ts'

// Each stopped MediaRecorder produces its own container. Joining container
// bytes loses everything after the first part in some players.
export type VoicePart = { audio: Blob; duration: number; bars: number[] }
const rate = 24000
const decoded = new WeakMap<Blob, Blob>()

async function mono(audio: Blob) {
  const cached = decoded.get(audio)
  if (cached) return cached
  const decoder = new OfflineAudioContext(1, 1, rate)
  const buffer = await decoder.decodeAudioData(await audio.arrayBuffer())
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i),
  )
  const pcm = new DataView(new ArrayBuffer(buffer.length * 2))
  for (let i = 0; i < buffer.length; i++) {
    let value = 0
    for (const channel of channels) value += channel[i]
    const sample = Math.round((value / channels.length) * 32768)
    pcm.setInt16(i * 2, Math.max(-32768, Math.min(32767, sample)), true)
  }
  const block = new Blob([pcm])
  decoded.set(audio, block)
  return block
}

// Reuse the immutable blocks when appending audio. Keep the original
// compressed format for recordings made in one take.
function wave(blocks: Blob[]) {
  const size = blocks.reduce((n, b) => n + b.size, 0)
  if (size > 0xffffffff - 36) throw Error(tr('fileTooLarge'))
  const header = new DataView(new ArrayBuffer(44))
  header.setUint32(0, 0x52494646) // RIFF
  header.setUint32(4, size + 36, true)
  header.setUint32(8, 0x57415645) // WAVE
  header.setUint32(12, 0x666d7420) // fmt
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, rate, true)
  header.setUint32(28, rate * 2, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  header.setUint32(36, 0x64617461) // data
  header.setUint32(40, size, true)
  return new Blob([header, ...blocks], { type: 'audio/wav' })
}

// For clients whose media player cannot seek a local Ogg voice message.
export async function playableWave(audio: Blob) {
  return wave([await mono(audio)])
}

export async function voiceAttachment(parts: VoicePart[]): Promise<Attachment> {
  let audio = parts[0].audio
  let duration = parts[0].duration
  if (parts.length > 1) {
    const blocks: Blob[] = []
    for (const part of parts) blocks.push(await mono(part.audio))
    audio = wave(blocks)
    duration = ((audio.size - 44) * 1000) / (rate * 2)
  }
  const mime = audio.type.split(';')[0]
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' :
    mime.includes('wav') ? 'wav' : 'webm'
  const bars = parts.flatMap(p => p.bars)
  const step = Math.max(1, Math.ceil(bars.length / 100))
  return {
    type: 'm.audio',
    txn: crypto.randomUUID(),
    file: new File([audio], tr('voiceFilename') + ext, { type: mime }),
    voiceParts: parts,
    info: {
      duration: Math.max(1, Math.round(duration)),
      waveform: bars.filter((_, i) => i % step === 0),
    },
  }
}
