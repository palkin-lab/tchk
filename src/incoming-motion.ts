// «Вместе с лентой» in design/incoming/demo.js.
const duration = 340
const easing = 'cubic-bezier(.22,.67,.29,1)'

// Count only new rows at the end. A scrollHeight delta would miss short
// chats and the 120-row window dropping its oldest row.
function liftDistance(
  stream: HTMLElement,
  bubbles: HTMLElement[],
  height: number,
) {
  const rows = stream.querySelectorAll<HTMLElement>('.entry')
  const added = new Set(bubbles.map((b) => b.closest('.entry')))
  let i = rows.length - 1
  while (i >= 0 && added.has(rows[i])) i--
  const tail = rows[rows.length - 1]
  if (!tail || i === rows.length - 1) return 0
  const before =
    i >= 0
      ? rows[i].getBoundingClientRect().bottom
      : rows[0].getBoundingClientRect().top
  const distance = tail.getBoundingClientRect().bottom - before
  const scale =
    stream.getBoundingClientRect().width /
    parseFloat(getComputedStyle(stream).width)
  // After resuming a session the sync can cover many screens.
  if (distance > height && added.size > 1) return 0
  return Math.min(distance, height) / scale
}

export function receiveMessages(
  list: HTMLElement,
  bubbles: HTMLElement[],
  lift: boolean,
  running: Set<Animation>,
) {
  if (!bubbles.length) return
  const stream = list.querySelector<HTMLElement>('.stream')
  if (!stream) return
  const track = (animation: Animation) => {
    running.add(animation)
    animation.onfinish = animation.oncancel = () => {
      running.delete(animation)
    }
  }
  const delta = lift ? liftDistance(stream, bubbles, list.clientHeight) : 0
  if (delta > 0 && Number.isFinite(delta)) {
    // Clip the translated rows so they can't extend the native scroll range.
    // Additive motion lets a second sync arrive before the first lift ends.
    track(
      stream.animate([{ overflowY: 'clip' }, { overflowY: 'clip' }], {
        duration,
      }),
    )
    for (const group of stream.children) {
      track(
        group.animate(
          [
            { transform: 'translateY(' + delta + 'px)' },
            { transform: 'translateY(0)' },
          ],
          { duration, easing, composite: 'add' },
        ),
      )
    }
  }
  for (const bubble of bubbles) {
    track(
      bubble.animate(
        [{ opacity: 0 }, { opacity: 1, offset: 1 / 2.3 }, { opacity: 1 }],
        { duration },
      ),
    )
  }
}
