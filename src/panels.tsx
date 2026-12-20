import { tr } from './i18n.ts'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Toaster } from '@/components/ui/sonner'
import { cn } from '@/lib/utils'

type PanelProps = {
  title: string
  close: () => void
  children: ReactNode
  grouped?: boolean
}
export function Panel({ title, close, children, grouped }: PanelProps) {
  const phone = matchMedia('(max-width:767px)').matches
  const onOpenChange = (open: boolean) => {
    if (!open) close()
  }
  const body = (
    <ScrollArea
      className="min-h-0 overflow-y-auto overscroll-contain"
      contentClassName="flex flex-col gap-3 p-4 pt-0 [&>*]:shrink-0"
    >
      {children}
    </ScrollArea>
  )
  const heading = 'px-5 py-4 text-lg leading-tight font-semibold tracking-tight'
  const cls = cn(
    'flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 ring-0',
    grouped ? 'bg-grouped' : 'bg-card',
  )
  if (phone)
    return (
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className={cn(cls, 'rounded-t-3xl pb-[env(safe-area-inset-bottom)]')}
        >
          <SheetTitle className={heading}>{title}</SheetTitle>
          {body}
        </SheetContent>
      </Sheet>
    )
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className={cn(cls, 'sm:max-w-[440px] rounded-2xl')}>
        <DialogTitle className={heading}>{title}</DialogTitle>
        {body}
      </DialogContent>
    </Dialog>
  )
}
type Prompt = { message: string; done: (ok: boolean) => void }
let confirmDialog: ((p: Prompt) => void) | undefined
export function ask(message: string) {
  return new Promise<boolean>((done) =>
    confirmDialog ? confirmDialog({ message, done }) : done(false),
  )
}
export function Feedback() {
  const [prompt, show] = useState<Prompt>()
  const [dark, setDark] = useState(
    document.documentElement.classList.contains('dark'),
  )
  useEffect(() => {
    confirmDialog = (p) => show(p)
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains('dark')),
    )
    observer.observe(document.documentElement, { attributeFilter: ['class'] })
    return () => {
      observer.disconnect()
      confirmDialog = undefined
    }
  }, [])
  function finish(ok: boolean) {
    prompt?.done(ok)
    show(undefined)
  }
  return (
    <>
      <Toaster theme={dark ? 'dark' : 'light'} position="top-center" />
      {prompt && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) finish(false)
          }}
        >
          <DialogContent className="sm:max-w-sm">
            <DialogTitle>{tr('confirmTitle')}</DialogTitle>
            <DialogDescription className="whitespace-pre-line">
              {prompt.message}
            </DialogDescription>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => finish(false)}>
                {tr('cancel')}
              </Button>
              <Button onClick={() => finish(true)}>{tr('confirm')}</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
