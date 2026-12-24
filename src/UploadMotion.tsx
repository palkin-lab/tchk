import { tr } from './i18n.ts'
import {
  FileText,
  FileCode2,
  File as GenericFile,
  FileSpreadsheet,
  FileArchive,
  AudioLines,
  X,
  CircleAlert,
} from 'lucide-react'
import type { FileProgress } from './draft-uploads'
import { useMorph } from './MicroMotion'

export function splitName(name: string) {
  const dot = name.lastIndexOf('.')
  return dot > 0 && /^[a-z0-9]{1,12}$/i.test(name.slice(dot + 1))
    ? [name.slice(0, dot), name.slice(dot)]
    : [name, '']
}

export function FileIcon({ file, children }: { file: Pick<File, 'name' | 'type'>; children?: React.ReactNode }) {
  const ext = splitName(file.name)[1].slice(1, 6).toUpperCase()
  const [Icon, color] =
    file.type.startsWith('audio/') || /^(M4A|MP3|WAV|OGG|FLAC)$/.test(ext)
      ? [AudioLines, '#9658c5']
      : /^(ZIP|7Z|RAR|TAR|GZ)$/.test(ext)
        ? [FileArchive, '#ae680c']
        : /^(XLSX?|CSV|ODS)$/.test(ext)
          ? [FileSpreadsheet, '#19835e']
          : /^(HTML?|CSS|JS|TS|JSON|XML)$/.test(ext)
            ? [FileCode2, '#4358c9']
            : /^(PDF|DOCX?|TXT|MD|ODT|RTF|PPTX?)$/.test(ext)
              ? [FileText, ext === 'PDF' ? '#d84240' : '#3768ad']
              : [GenericFile, '#646c80']
  return (
    <div className="file-symbol" style={{ '--doc-color': color } as React.CSSProperties} aria-hidden="true">
      <Icon />
      {ext && <b>{ext}</b>}
      {children}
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
      data-pending={(loading && (!upload?.value || upload.confirming)) || undefined}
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
