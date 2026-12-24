/**
 * ActivityRings — вложенные кольца прогресса, как «Активность» Apple, но
 * монохромные: внешнее кольцо 100% основного цвета, дальше 75% и 50%
 * (--chart-1..3 из macos-theme.css). Значение от порога (90%) — красное.
 * LimitMeter — строка-легенда к кольцу: подпись, процент, полоска, сноска.
 *
 * Когда использовать: 1–3 доли от лимита рядом (лимиты подписки, квоты,
 * заполненность дисков), где важно «сколько осталось» и тревога у края.
 * Больше трёх колец не читается — тогда только LimitMeter списком.
 * Для динамики во времени — график, не кольца.
 *
 * Цветные кольца как в «Активности» — переопределите --chart-1..3 (например,
 * Pink / Green / Teal из references/hig-tokens.css); компонент не меняется.
 *
 * Пример:
 *   <div className="flex items-center gap-5 px-(--row-px) py-4">
 *     <ActivityRings items={limits} className="size-22 md:size-20" />
 *     <div className="grid flex-1 gap-2.5">
 *       {limits.map((l, i) => <LimitMeter key={l.label} index={i} {...l} />)}
 *     </div>
 *   </div>
 */
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

const HOT = 90

const clamp = (pct: number) => Math.min(100, Math.max(0, pct))
const tone = (index: number, pct: number, threshold: number) =>
  pct >= threshold ? "var(--destructive)" : `var(--chart-${Math.min(index, 4) + 1})`

type RingItem = { label: string; pct: number }

type ActivityRingsProps = {
  /** Снаружи внутрь. Не больше трёх. */
  items: RingItem[]
  /** С какого процента кольцо красное. */
  threshold?: number
  /** Размер задаётся классом: size-20, size-9 и т.п. */
  className?: string
}

function ActivityRings({ items, threshold = HOT, className }: ActivityRingsProps) {
  const rings = items.slice(0, 3)
  // Толщина зависит от числа колец; зазор между кольцами 0.5 в единицах viewBox.
  const w = rings.length === 3 ? 2.3 : rings.length === 2 ? 2.8 : 3
  return (
    <svg
      viewBox="0 0 20 20"
      role="img"
      aria-label={rings.map((r) => `${r.label}: ${Math.round(r.pct)}%`).join(", ")}
      className={cn("size-20 shrink-0", className)}
    >
      {rings.map((r, i) => {
        const radius = 10 - w / 2 - 0.25 - i * (w + 0.5)
        const c = 2 * Math.PI * radius
        const pct = clamp(r.pct)
        return (
          <g key={r.label} fill="none" strokeWidth={w}>
            <circle cx="10" cy="10" r={radius} style={{ stroke: "var(--fill)" }} />
            {pct > 0 && (
              <circle
                cx="10"
                cy="10"
                r={radius}
                strokeLinecap="round"
                strokeDasharray={`${(pct / 100) * c} ${c}`}
                transform="rotate(-90 10 10)"
                style={{ stroke: tone(i, r.pct, threshold) }}
                className="transition-[stroke-dasharray] duration-500 ease-out motion-reduce:transition-none"
              />
            )}
          </g>
        )
      })}
    </svg>
  )
}

type LimitMeterProps = {
  label: ReactNode
  pct: number
  /** Номер кольца, с которым связана полоска (0 — внешнее). */
  index?: number
  /** Сноска под полоской: «сброс пт 10:00». */
  note?: ReactNode
  threshold?: number
  className?: string
}

function LimitMeter({ label, pct, index = 0, note, threshold = HOT, className }: LimitMeterProps) {
  const hot = pct >= threshold
  return (
    <div className={cn("grid gap-1", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[15px] text-foreground md:text-[13px]">{label}</span>
        {/* Процент всегда основным цветом: бледные 75/50% как текст не читаются. */}
        <span className={cn("text-[15px] font-semibold tabular-nums md:text-[13px]", hot ? "text-destructive" : "text-foreground")}>
          {hot && "⚠︎ "}
          {Math.round(pct)}%
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-fill">
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{ width: `${clamp(pct)}%`, background: tone(index, pct, threshold) }}
        />
      </div>
      {note && <span className="text-[12px] text-muted-foreground md:text-[11px]">{note}</span>}
    </div>
  )
}

export { ActivityRings, LimitMeter }
