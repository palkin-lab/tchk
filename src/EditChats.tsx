import { tr } from './i18n.ts'
import { useLayoutEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'

export function EditChats({
  edit,
  toggle,
}: {
  edit: boolean
  toggle: () => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const button = ref.current!
    const [a, b] = button.children
    const measure = () => {
      const first = a.getBoundingClientRect().width
      const second = b.getBoundingClientRect().width
      // Keep the last real sizes while a conversation hides the sidebar.
      if (!first || !second) return
      button.style.setProperty('--label-a', first + 'px')
      button.style.setProperty('--label-b', second + 'px')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(a)
    observer.observe(b)
    return () => observer.disconnect()
  }, [])
  return (
    <Button
      className="surface edit-chats"
      variant="ghost"
      ref={ref}
      aria-label={edit ? tr('done') : tr('edit')}
      aria-pressed={edit}
      onClick={toggle}
    >
      <span aria-hidden="true">{tr('edit')}</span>
      <span aria-hidden="true">{tr('done')}</span>
    </Button>
  )
}
