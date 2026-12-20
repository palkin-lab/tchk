/**
 * GroupedSection — сгруппированная таблица Apple: заголовок секции, белая
 * группа строк на сером фоне без рамки и сноска под ней.
 *
 * Когда использовать: экраны настроек и свойств, где много коротких строк
 * «подпись — значение/контрол» (SettingsRow внутри). Для свободного
 * контента (график, текст, форма в несколько колонок) — Card из shadcn
 * или GroupedSection с произвольным children и своими отступами.
 *
 * Страница под группами — bg-grouped (серый в светлой теме, чёрный в тёмной).
 * Заголовок на телефоне — капсом серым 13px, как в iOS; с 768px — обычный
 * полужирный 14px, как CardTitle панели. Угол группы 14px (rounded-xl), как
 * у карточек панели: метрики выровнены по панели 10.10.2026.
 */
import { useId, type ReactNode } from "react"

import { cn } from "@/lib/utils"

type GroupedSectionProps = {
  title?: ReactNode
  /** Пояснение под группой: что делают эти настройки, последствия. */
  footer?: ReactNode
  /** Действие справа от заголовка (ссылка «Изменить», кнопка). */
  action?: ReactNode
  className?: string
  /** Классы самой группы, например отступы для нестрочного содержимого. */
  bodyClassName?: string
  children: ReactNode
}

function GroupedSection({ title, footer, action, className, bodyClassName, children }: GroupedSectionProps) {
  const id = useId()
  return (
    <section aria-labelledby={title ? id : undefined} className={cn("grid gap-1.5", className)}>
      {(title || action) && (
        <div className="flex items-end justify-between gap-3 px-(--row-px)">
          {title && (
            <h2 id={id} className="text-[13px] text-muted-foreground uppercase md:text-sm md:font-semibold md:text-foreground md:normal-case">
              {title}
            </h2>
          )}
          {action && <div className="shrink-0 text-[13px]">{action}</div>}
        </div>
      )}
      <div className={cn("overflow-hidden rounded-xl bg-cell", bodyClassName)}>{children}</div>
      {footer && <p className="px-(--row-px) text-[13px] leading-snug text-muted-foreground md:text-xs">{footer}</p>}
    </section>
  )
}

export { GroupedSection }
