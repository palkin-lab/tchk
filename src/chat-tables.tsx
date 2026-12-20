import { tr } from './i18n.ts'
import { useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import './chat-tables.css'

export type ChatTable = { title: string; table: HTMLTableElement }

// Only decorate Markdown tables after sanitization. Keep the actual header,
// alignment, inline formatting and amounts exactly as the sender supplied.
export function prepareTables(el: HTMLElement) {
  return Array.from(
    el.querySelectorAll<HTMLTableElement>('.table > table'),
    (table, index) => {
      const wrap = table.parentElement!
      const prev = wrap.previousElementSibling
      const titleNode =
        prev?.matches('h1,h2,h3,h4,h5,h6') ||
        (prev?.matches('p') &&
          prev.firstElementChild?.matches('strong') &&
          prev.firstElementChild.textContent === prev.textContent)
          ? prev
          : null
      const title = titleNode?.textContent || tr('table')
      const bar = document.createElement('div')
      bar.className = 'table-bar'
      wrap.before(bar)
      if (titleNode) bar.append(titleNode)
      else bar.append(title)
      const action = document.createElement('button')
      action.type = 'button'
      action.title = tr('expandTable')
      action.setAttribute('aria-label', action.title)
      action.setAttribute('aria-haspopup', 'dialog')
      action.dataset.expandTable = String(index)
      action.innerHTML =
        '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>'
      bar.append(action)
      table.setAttribute('aria-label', title)
      const headings = table.tHead?.rows[0]?.cells
      if ((headings?.length || 0) > 3) table.classList.add('many-columns')
      if (headings) for (const th of headings) th.scope = 'col'
      const rows = Array.from(table.tBodies[0]?.rows || [])
      const last = rows.at(-1)
      if (
        last &&
        /^(всего|итог[ои]?|сумма|total)[:.]?$/i.test(
          last.cells[0]?.textContent?.trim() || '',
        )
      )
        last.classList.add('total')
      // Classify each column once. A numeric amount and its unit stay together.
      for (const [i, th] of Array.from(headings || []).entries()) {
        const cells = rows.map((row) => row.cells[i]).filter(Boolean)
        const values = cells.map((td) => td.textContent.trim()).filter(Boolean)
        if (
          values.length &&
          values.every((v) =>
            /^([−+–-]?\d[\s\d,.]*(?:₽|%|€|\$|руб\.?|[а-яa-z]{1,4})?|[—–-])$/i.test(
              v,
            ),
          )
        ) {
          for (const cell of [th, ...cells]) cell.classList.add('amount')
        } else if (values.some((v) => v.length > 21)) {
          th.classList.add('prose-col')
        }
      }
      const hint = document.createElement('div')
      hint.className = 'table-hint'
      hint.textContent = tr('scrollTable')
      wrap.after(hint)
      return { title, table }
    },
  )
}

function observeTables(root: HTMLElement) {
  const tables = Array.from(root.querySelectorAll<HTMLElement>('.table'))
  if (!tables.length) return
  function refresh(s: HTMLElement) {
    const max = s.scrollWidth - s.clientWidth
    const wide = max > 1
    s.classList.toggle('wide', wide)
    s.classList.toggle('moved', s.scrollLeft > 1)
    s.classList.toggle('table-more', max - s.scrollLeft > 1)
    if (s.tabIndex !== (wide ? 0 : -1)) s.tabIndex = wide ? 0 : -1
  }
  // The hint below a wide table changes the message height. Avoid
  // resizing a chat inside WebKit's current resize notification.
  let frame = 0
  const observer = new ResizeObserver(() => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      tables.forEach(refresh)
    })
  })
  const scroll = (event: Event) => refresh(event.currentTarget as HTMLElement)
  for (const s of tables) {
    refresh(s)
    observer.observe(s)
    if (s.firstElementChild) observer.observe(s.firstElementChild)
    s.addEventListener('scroll', scroll, { passive: true })
  }
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    for (const s of tables) s.removeEventListener('scroll', scroll)
  }
}

export function useChatTables(html: string) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (root.current && html.includes('class="table"'))
      return observeTables(root.current)
  }, [html])
  return root
}

function Expanded({ data }: { data: ChatTable }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const host = ref.current!
    host.firstElementChild!.replaceChildren(data.table.cloneNode(true))
    return observeTables(host)
  }, [data])
  return (
    <div ref={ref} className="md table-view">
      <div className="table" />
    </div>
  )
}
export function TableViewer({
  data,
  close,
}: {
  data: ChatTable
  close: () => void
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent showCloseButton={false} className="table-dialog">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <DialogTitle className="truncate">{data.title}</DialogTitle>
          <Button
            className="size-11 rounded-full"
            variant="secondary"
            aria-label={tr('closeTable')}
            onClick={close}
          >
            <X />
          </Button>
        </div>
        <Expanded data={data} />
      </DialogContent>
    </Dialog>
  )
}
