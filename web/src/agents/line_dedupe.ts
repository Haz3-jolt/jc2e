// A public table line that says what the same seat already said a moment ago is noise (playtest-1710: one agent posted the same advice
// two or three times in a row from different windows of the same moment). `isRepeatLine` is the filter used before a window utterance is
// posted; it only looks at the seat's own recent PUBLIC lines of the same turn, so a fresh answer, a whisper or a new turn is never dropped.
import type { ChatMessage } from './types.js'

const words = (s: string): Set<string> =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9£\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2),
  )

/** Jaccard similarity of the word sets of two lines (0..1). */
export function similarity(a: string, b: string): number {
  const x = words(a)
  const y = words(b)
  if (!x.size || !y.size) return 0
  let both = 0
  for (const w of x) if (y.has(w)) both++
  return both / (x.size + y.size - both)
}

/** True when `text` (a public line of `seat`) is a near-copy of one of that seat's last few public lines of this turn. */
export function isRepeatLine(messages: readonly ChatMessage[], seat: number, text: string, turn: number, threshold = 0.6): boolean {
  let seen = 0
  for (let i = messages.length - 1; i >= 0 && seen < 4; i--) {
    const m = messages[i]
    if (!m) continue
    if (m.from !== seat || m.to !== 'all' || m.kind === 'offer-note') continue
    seen++
    if (m.turn === turn && similarity(m.text, text) >= threshold) return true
  }
  return false
}
