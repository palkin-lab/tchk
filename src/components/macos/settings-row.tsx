/**
 * SettingsRow — строка сгруппированной таблицы: подпись и пояснение слева,
 * справа значение (серым, с шевроном) и/или контрол. Между строками —
 * разделитель с отступом от начала текста, у последней строки его нет.
 * SwitchRow — та же строка с MacSwitch, подпись связана с тумблером.
 *
 * Когда использовать: внутри GroupedSection.
 *  - «Тариф — Max 20×»: value.
 *  - «Продление — 14 октября ›», строка открывает экран или диалог: value +
 *    chevron + onClick (вся строка становится кнопкой).
 *  - Вкл/выкл: SwitchRow.
 *  - Действие над одной сущностью («Токен — Обновить»): children =
 *    <Button variant="outline" size="head" className="bg-transparent">
 *    (размер из button-head.snippet.tsx; без bg-transparent на белой ячейке
 *    кнопка серая — фон outline это --background страницы).
 * Не для форм с вводом текста: там Field/Input из shadcn.
 *
 * Метрики из macos-theme.css: высота --row-h (44 → 40 с 768px), текст
 * --row-label / --row-hint (17/13 → 14/12), поля --row-px.
 */
import { useId, type ReactNode } from "react"
import { ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { MacSwitch } from "./mac-switch"

type SettingsRowProps = {
  label: ReactNode
  hint?: ReactNode
  /** Текущее значение справа, вторичным цветом. */
  value?: ReactNode
  /** Шеврон: строка ведёт дальше (экран, диалог, список выбора). */
  chevron?: boolean
  /** С onClick строка — кнопка с подсветкой при нажатии. */
  onClick?: () => void
  /** Контрол справа: тумблер, кнопка, бейдж. */
  children?: ReactNode
  className?: string
  /** id подписи и пояснения — для aria-labelledby / aria-describedby контрола. */
  labelId?: string
  hintId?: string
}

function SettingsRow({ label, hint, value, chevron, onClick, children, className, labelId, hintId }: SettingsRowProps) {
  const body = (
    <>
      <span className="grid min-w-0 gap-0.5 text-left">
        <span id={labelId} className="text-(length:--row-label) leading-snug text-foreground">
          {label}
        </span>
        {hint && (
          <span id={hintId} className="text-(length:--row-hint) leading-snug text-muted-foreground">
            {hint}
          </span>
        )}
      </span>
      {(value !== undefined || chevron) && (
        <span className="flex min-w-0 shrink items-center gap-1 text-right text-(length:--row-label) text-muted-foreground tabular-nums">
          {value}
          {chevron && <ChevronRight aria-hidden className="size-4 shrink-0 opacity-50" strokeWidth={2.5} />}
        </span>
      )}
      {children && <span className="flex shrink-0 items-center">{children}</span>}
    </>
  )
  const row = "inset-sep flex min-h-(--row-h) w-full items-center justify-between gap-4 px-(--row-px) py-2"
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(row, "cursor-pointer outline-none hover:bg-accent/50 focus-visible:bg-accent active:bg-accent", className)}
      >
        {body}
      </button>
    )
  }
  return <div className={cn(row, className)}>{body}</div>
}

type SwitchRowProps = {
  label: ReactNode
  hint?: ReactNode
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  className?: string
}

function SwitchRow({ label, hint, checked, onCheckedChange, disabled, className }: SwitchRowProps) {
  const id = useId()
  return (
    <SettingsRow label={label} hint={hint} labelId={`${id}-l`} hintId={hint ? `${id}-h` : undefined} className={className}>
      <MacSwitch
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(v)}
        disabled={disabled}
        aria-labelledby={`${id}-l`}
        aria-describedby={hint ? `${id}-h` : undefined}
      />
    </SettingsRow>
  )
}

export { SettingsRow, SwitchRow }
