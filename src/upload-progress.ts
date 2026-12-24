// Optional nginx uploadprogress reports. A failed report never retries the
// upload or changes its result. Only the original Matrix response can finish it.
export function monitorUpload(
  server: string,
  id: string,
  size: number,
  signal: AbortSignal,
  progress: (received: number) => void,
) {
  const endpoint = new URL('/_matrix/media/v3/upload-progress', server)
  endpoint.searchParams.set('X-Progress-ID', id)
  let bytes = 0
  let failures = 0
  let timer: number | undefined
  const controller = new AbortController()
  function stop() {
    window.clearTimeout(timer)
    controller.abort()
    signal.removeEventListener('abort', stop)
  }
  async function sample() {
    if (controller.signal.aborted) return
    try {
      const response = await fetch(endpoint, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]),
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (controller.signal.aborted) return
      if (data.state === 'error' || data.state === 'done') return stop()
      if (data.state === 'uploading') {
        if (
          data.size !== size ||
          !Number.isSafeInteger(data.received) ||
          data.received < 0 ||
          data.received > size
        )
          return stop()
        if (data.received > bytes) {
          bytes = data.received
          progress(bytes)
        }
        if (bytes === size) return stop()
      } else if (data.state !== 'starting') return stop()
      failures = 0
    } catch {
      if (controller.signal.aborted || ++failures >= 3) return stop()
    }
    if (!controller.signal.aborted)
      timer = window.setTimeout(sample, failures ? 1000 : 350)
  }
  if (!signal.aborted) {
    signal.addEventListener('abort', stop, { once: true })
    timer = window.setTimeout(sample, 300)
  }
  return stop
}
