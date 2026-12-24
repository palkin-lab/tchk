type Quota = { label: string; pct: number }

const stroke = 3.5
const radius = (44 - stroke) / 2
const perimeter = 2 * Math.PI * radius
// Each pair of round caps takes up one stroke width.
const separator = stroke + 2.5

export function QuotaSegments({ items }: { items: Quota[] }) {
  const segments = items.slice(0, 3)
  if (!segments.length) return null
  const gap = segments.length > 1 ? separator : 0
  const length = perimeter / segments.length - gap
  return (
    <svg
      className="face-rings"
      viewBox="0 0 44 44"
      width="44"
      height="44"
      fill="none"
      strokeWidth={stroke}
      strokeLinecap="round"
      aria-hidden="true"
    >
      {segments.map(({ label, pct }, i) => {
        const start = -90 + (i * 360) / segments.length + (gap * 180) / perimeter
        const used = Math.min(100, Math.max(0, pct)) / 100
        return (
          <g key={label + i} transform={`rotate(${start} 22 22)`}>
            <circle
              cx="22" cy="22" r={radius}
              stroke="var(--quota-track)"
              strokeDasharray={`${length} ${perimeter}`}
            />
            {used > 0 && (
              <circle
                cx="22" cy="22" r={radius}
                stroke={pct >= 90 ? 'var(--destructive)' : `var(--chart-${i + 1})`}
                strokeDasharray={`${length * used} ${perimeter}`}
                className="transition-[stroke-dasharray] duration-500 ease-out motion-reduce:transition-none"
              />
            )}
          </g>
        )
      })}
    </svg>
  )
}
