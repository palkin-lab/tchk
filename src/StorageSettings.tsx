import { tr, formatLocale } from './i18n.ts'
import { useEffect, useState } from 'react'
import { GroupedSection } from '@/components/macos/grouped-section'
import { SettingsRow } from '@/components/macos/settings-row'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { ask } from './panels'
import type { Client } from './matrix'
import { MiB, mediaStats, watchMedia, changeCache } from './media-cache'

function size(bytes: number) {
  if (!bytes) return tr('emptySize')
  const unit = bytes >= 1024 * MiB ? 3 : bytes >= MiB ? 2 : 1
  return (
    Math.max(0.1, bytes / 1024 ** unit).toLocaleString(formatLocale(), {
      maximumFractionDigits: 1,
    }) +
    ' ' +
    ['', tr('kb'), tr('mb'), tr('gb')][unit]
  )
}
export function StorageSettings({ c }: { c: Client }) {
  const rows = [
    ['video', tr('video'), '#7564db'],
    ['image', tr('images'), '#438ac5'],
    ['audio', tr('audio'), '#30a477'],
    ['poster', tr('posters'), '#d4973f'],
  ] as const
  const [stats, set] = useState<Awaited<ReturnType<typeof mediaStats>>>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    let alive = true
    const update = () =>
      mediaStats(c)
        .then((s) => {
          if (alive) set(s)
        })
        .catch(() => fail(true))
    const stop = watchMedia(update)
    void update()
    return () => {
      alive = false
      stop()
    }
  }, [c])
  if (failed) return <p>{tr('storageUnavailable')}</p>
  if (!stats) return <p>{tr('calculating')}</p>
  const error = () => toast.error(tr('cacheFailed'))
  return (
    <>
      <GroupedSection title={tr('onDevice')} footer={tr('cachePolicy')}>
        <SettingsRow label={tr('cacheLimit')}>
          <select
            className="cursor-pointer rounded-lg bg-muted px-2 py-1"
            aria-label={tr('cacheLimit')}
            value={stats.limit}
            onChange={(e) =>
              void changeCache(c, { limit: Number(e.target.value) }).catch(
                error,
              )
            }
          >
            {[256, 512, 1024, 2048, 5120].map((n) => (
              <option key={n} value={n * MiB}>
                {size(n * MiB)}
              </option>
            ))}
          </select>
        </SettingsRow>
        <div className="inset-sep grid gap-2 px-(--row-px) py-3">
          <div className="flex justify-between text-(length:--row-label)">
            <span>{tr('occupied')}</span>
            <span className="tabular-nums">
              {tr('currentOfTotal', {
                current: size(stats.total),
                total: size(stats.limit),
              })}
            </span>
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-muted">
            {rows.map(([k, , color]) => (
              <span
                key={k}
                className="cache-segment"
                style={{
                  width: (100 * stats.sizes[k]) / stats.limit + '%',
                  background: color,
                }}
              />
            ))}
          </div>
        </div>
        {rows.map(([k, title, color]) => (
          <SettingsRow
            key={k}
            label={
              <>
                <span
                  className="mr-2 inline-block size-2.5 rounded-full"
                  style={{ background: color }}
                />
                {title}
              </>
            }
            value={size(stats.sizes[k])}
          />
        ))}
      </GroupedSection>
      <GroupedSection footer={tr('cacheHint')}>
        <Button
          variant="ghost"
          className="w-full text-destructive"
          disabled={!stats.total}
          onClick={async () => {
            if (await ask(tr('clearConfirm')))
              await changeCache(c, { clear: true }).catch(error)
          }}
        >
          {tr('clearCache')}
        </Button>
      </GroupedSection>
    </>
  )
}
