import { tr } from './i18n.ts'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'

export type FileReceiver = { isSending: () => boolean; blocked: string; add: (files: File[]) => void }

// A missed drop must not open a local document over the conversation.
export function usePreventFileNavigation() {
  useEffect(() => {
    function prevent(e: globalThis.DragEvent) {
      if (!e.defaultPrevented && e.dataTransfer?.types.includes('Files')) {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'none'
      }
    }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
    }
  }, [])
}

export function useFileDrop(visible: boolean) {
  const receiver = useRef<FileReceiver | null>(null)
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!over) return
    const clear = () => setOver(false)
    if (!visible) clear()
    window.addEventListener('drop', clear, true)
    window.addEventListener('dragend', clear)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('drop', clear, true)
      window.removeEventListener('dragend', clear)
      window.removeEventListener('blur', clear)
    }
  }, [over, visible])
  function accept(e: DragEvent<HTMLElement>) {
    // Ignore chat reordering, links, selected text and dialogs rendered in portals.
    if (
      !visible ||
      !e.currentTarget.contains(e.target as Node) ||
      !e.dataTransfer.types.includes('Files')
    )
      return false
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  function hover(e: DragEvent<HTMLElement>) {
    if (!accept(e)) return
    const enabled = !!receiver.current && !receiver.current.blocked
    e.dataTransfer.dropEffect = enabled ? 'copy' : 'none'
    setOver(enabled)
  }
  return {
    receiver,
    over,
    handlers: {
      onDragEnterCapture: hover,
      onDragOverCapture: hover,
      onDragLeaveCapture(e: DragEvent<HTMLElement>) {
        if (
          e.relatedTarget instanceof Node &&
          e.currentTarget.contains(e.relatedTarget)
        )
          return
        setOver(false)
      },
      onDropCapture(e: DragEvent<HTMLElement>) {
        if (!accept(e)) return
        setOver(false)
        const target = receiver.current
        if (!target) return
        if (target.blocked) {
          toast.info(target.blocked)
          return
        }
        const data = e.dataTransfer
        const items = Array.from(data.items || []).filter(
          (item) => item.kind === 'file',
        )
        const files = items.length
          ? items.flatMap((item) => {
              if (item.webkitGetAsEntry?.()?.isDirectory) return []
              const f = item.getAsFile()
              return f ? [f] : []
            })
          : Array.from(data.files)
        if (files.length < items.length || !files.length)
          toast.info(tr('noFolders'))
        if (files.length) target.add(files)
      },
    },
  }
}
