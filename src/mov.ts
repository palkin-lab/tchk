// A playback copy belongs to the current player only. Matrix and IndexedDB
// keep the original. Stopping a conversion also releases the worker's buffers.
export function movCopy(blob: Blob, avc: boolean, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!blob.size || blob.size > 75 * 1024 * 1024) return Promise.resolve(null)
  return new Promise<Blob | null>((resolve) => {
    const worker = new Worker(new URL('./mov-worker.ts', import.meta.url), {
      type: 'module',
    })
    function finish(copy: Blob | null) {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      worker.terminate()
      resolve(copy)
    }
    const stop = () => finish(null)
    const timer = window.setTimeout(stop, avc ? 45000 : 15000)
    signal.addEventListener('abort', stop, { once: true })
    worker.onmessage = ({ data }) =>
      finish(
        data instanceof Blob && data.size && data.type === 'video/mp4'
          ? data
          : null,
      )
    worker.onerror = (event) => {
      event.preventDefault()
      stop()
    }
    worker.onmessageerror = stop
    try {
      worker.postMessage({ blob, avc })
    } catch {
      stop()
    }
  })
}
