import { tr } from './i18n.ts'
import type { Attachment, Transfer } from './attachments'
import type { Client, Room } from './matrix'

type Job = {
  controller: AbortController
  loaded: number
  url?: string
  item: Attachment
  error?: Error
  done?: Promise<void>
}

export type FileProgress = {
  status: 'waiting' | 'loading' | 'done' | 'failed'
  value: number
  confirming?: boolean
}
export type UploadState = {
  items?: Map<string, FileProgress>
  label: string
  transfer?: Transfer
  confirming?: boolean
  complete?: boolean
  retry?: boolean
}

// Files are cloned when the order or grouping changes. Their transaction IDs
// are stable and unique to the draft, even for two files with the same name.
export class DraftUploads {
  private jobs = new Map<string, Job>()
  private tail = Promise.resolve()
  private files: Attachment[] = []
  constructor(
    private client: Client,
    private room: Room,
    private update: (state: UploadState) => void,
  ) {}

  sync(files: Attachment[], retry = false, sending = false) {
    // A pause is editable. Only upload the final voice message on Send.
    if (!sending) files = files.filter(f => !f.voiceParts || this.jobs.has(f.txn))
    this.files = files
    const keep = new Set<string>(files.map((f) => f.txn))
    for (const [id, job] of this.jobs) {
      if (keep.has(id)) continue
      this.jobs.delete(id)
      job.controller.abort()
      if (this.client.demo && job.url && !job.item.sent)
        URL.revokeObjectURL(job.url)
    }
    if (!files.length) return
    // Never create the private room before its confirmation dialog.
    if (this.room === this.client.saved && !this.room.joined) {
      this.update({ label: tr('savedUpload') })
      return
    }
    for (const file of files) {
      const previous = this.jobs.get(file.txn)
      if (previous && !(retry && previous.error)) {
        previous.item = file
        continue
      }
      const job: Job = {
        item: file,
        controller: new AbortController(),
        loaded: 0,
      }
      this.jobs.delete(file.txn)
      this.jobs.set(file.txn, job)
      // Limit large transfers to one at a time. A rejected draft upload
      // never becomes an unhandled rejection or blocks the next file.
      this.tail = job.done = this.tail.then(async () => {
        const { signal } = job.controller
        if (signal.aborted) return
        try {
          await this.client.check(this.room)
          signal.throwIfAborted()
          const url = await this.client.upload(file.file, signal, (bytes) => {
            if (signal.aborted || job.error || job.url) return
            job.loaded = bytes
            this.publish()
          })
          if (!url) throw Error(tr('uploadUnconfirmed'))
          signal.throwIfAborted()
          job.url = url
          job.loaded = file.file.size
        } catch (e) {
          job.error =
            e instanceof Error && !(e instanceof TypeError)
              ? e
              : Error(tr('uploadFailed'))
          job.loaded = 0
        }
        if (this.jobs.get(file.txn) === job) this.publish()
      })
    }
    this.publish()
  }

  private publish() {
    // Voice recordings move to the front of the message without jumping the upload queue.
    const queue = Array.from(this.jobs.values())
    const i = queue.findIndex((j) => !j.url && !j.error)
    const items = new Map<string, FileProgress>()
    queue.forEach((job, index) =>
      items.set(job.item.txn, {
        status: job.url
          ? 'done'
          : job.error
            ? 'failed'
            : index === i
              ? 'loading'
              : 'waiting',
        confirming: index === i && job.loaded > 0 && job.loaded === job.item.file.size,
        value: job.url
          ? 1
          : Math.min(0.99, job.loaded / Math.max(1, job.item.file.size)),
      }),
    )
    if (i < 0) {
      const failed = queue.find((j) => j.error)
      this.update(
        failed
          ? { items, label: failed.error!.message, retry: true }
          : {
              items,
              complete: queue.length > 0,
              label:
                queue.length > 1 ? tr('uploadedPrefix') + queue.length : tr('uploaded'),
            },
      )
      return
    }
    const active = queue[i].item.file
    const confirming = active.size > 0 && queue[i].loaded === active.size
    const title = confirming ? tr('waitingMatrix') : tr('uploading')
    this.update({
      items,
      confirming,
      label: title + ' · ' + tr('currentOfTotal', {current:i+1, total:queue.length}),
      transfer: {
        confirmed: queue.filter(j => j.url).length,
        count: queue.length,
        loaded: queue.reduce((sum, j) => sum + j.loaded, 0),
        total: this.files.reduce((sum, f) => sum + f.file.size, 0),
      },
    })
  }

  canCancel(id: string) {
    const job = this.jobs.get(id)
    return !!job && !job.url && !job.error
  }

  stop() {
    for (const job of this.jobs.values()) {
      if (job.url || job.error) continue
      job.controller.abort()
      job.error = Error(tr('uploadStopped'))
    }
    if (this.jobs.size) this.publish()
  }

  async ready(files: Attachment[], signal: AbortSignal) {
    signal.throwIfAborted()
    this.sync(files, true, true)
    const stop = () => this.stop()
    signal.addEventListener('abort', stop, { once: true })
    try {
      // The composer may remove a pending file while we await its upload.
      // Iterate a snapshot so that the next file never gets skipped.
      for (const file of files.slice()) {
        if (!files.includes(file)) continue
        const job = this.jobs.get(file.txn)
        if (!job) throw Error(tr('attachmentUnavailable'))
        await job.done
        signal.throwIfAborted()
        if (!files.includes(file)) continue
        if (job.error) throw job.error
        if (!job.url) throw Error(tr('uploadUnconfirmed'))
        file.url = job.url
      }
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }
}
