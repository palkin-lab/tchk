import { tr } from './i18n.ts'
import {
  FileText,
  FileSpreadsheet,
  FileArchive,
  AudioLines,
  X,
  CircleAlert,
} from 'lucide-react'
import type { FileProgress } from './draft-uploads'
import { useMorph } from './MicroMotion'

export function FileIcon({ file }: { file: File }) {
  const ext = file.name.split('.').pop()?.slice(0, 5).toUpperCase() || 'FILE'
  const [Icon, color] = file.type.startsWith('audio/')
    ? ([AudioLines, '#9658c5'] as const)
    : /^(ZIP|7Z|RAR|TAR|GZ)$/.test(ext)
      ? ([FileArchive, '#be740c'] as const)
      : /^(XLSX?|CSV|ODS)$/.test(ext)
        ? ([FileSpreadsheet, '#19835e'] as const)
        : ([FileText, ext === 'PDF' ? '#d84240' : '#4274b8'] as const)
  return (
    <div className="file-symbol" style={{ color }}>
      <Icon />
      <b>{ext}</b>
    </div>
  )
}

export function UploadBadge({
  upload,
  label,
  name,
  remove,
}: {
  upload?: FileProgress
  label: string
  name: string
  remove?: () => void
}) {
  const status = upload?.status ?? 'waiting'
  const done = status === 'done'
  const loading = status === 'loading'
  const ref = useMorph(done, 260, (svg, p) => {
    const [disc, track, mark] = svg.children
    const t = Math.min(1, p / 0.62)
    disc.setAttribute(
      'fill',
      `rgba(24,${24 + 119 * t},${33 + 56 * t},${0.82 + 0.18 * t})`,
    )
    disc.setAttribute('stroke-width', String(t * 2.6))
    track.setAttribute('opacity', String(1 - t))
    mark.setAttribute(
      'd',
      `M${14 - 3 * t} ${14 + 6 * t} L${26 - 8.5 * t} 26 M${14 + 3.5 * t} 26 L${26 + 3.5 * t} 14`,
    )
    mark.setAttribute('stroke-width', String(2.65 + 1.25 * p))
  })
  return (
    <button
      type="button"
      className="draft-remove upload-badge"
      data-state={status}
      data-pending={(loading && !upload?.value) || undefined}
      disabled={!remove}
      onMouseDown={(e) => e.preventDefault()}
      onClick={remove}
      title={loading ? tr('cancelUploadFile') + name : label}
      aria-label={loading ? tr('cancelUploadFile') + name : label}
    >
      <svg
        ref={ref}
        className="upload-glyph"
        viewBox="0 0 40 40"
        stroke="white"
        fill="none"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="20" cy="20" r="18.6" />
        <g strokeWidth="2.5">
          <circle cx="20" cy="20" r="16" opacity=".25" />
          <circle
            cx="20"
            cy="20"
            r="16"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={100 * (1 - (upload?.value || 0))}
            transform="rotate(-90 20 20)"
          />
        </g>
        <path />
      </svg>
      {status === 'failed' ? (
        <CircleAlert className="badge-failure" />
      ) : (
        <X className="badge-remove" />
      )}
    </button>
  )
}
