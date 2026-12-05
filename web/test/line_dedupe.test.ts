import { describe, expect, it } from 'vitest'
import { isRepeatLine, similarity } from '../src/agents/line_dedupe'
import type { ChatMessage } from '../src/agents/types'

const m = (id: number, from: number, to: 'all' | number, text: string, turn = 3): ChatMessage => ({ id, turn, from, to, text, atAction: 0 })
const A = 'Hastings, darling, Madras and Bengal are where the orders are. Fund those two first and I will keep my voice sweet at the next vote, cross my heart.'
const B = 'Hastings, darling, Madras and Bengal are where the orders are. Fund those two and I will keep my voice sweet at the next vote, cross my heart.'

describe('isRepeatLine', () => {
  it('drops a near-copy of the seat\'s own recent public line of this turn', () => {
    expect(similarity(A, B)).toBeGreaterThan(0.8)
    expect(isRepeatLine([m(1, 2, 'all', A)], 2, B, 3)).toBe(true)
  })
  it('keeps a different line, another seat\'s line, a whisper and a new turn', () => {
    expect(isRepeatLine([m(1, 2, 'all', A)], 2, 'Larkins has the better claim on the Balance this turn, I think.', 3)).toBe(false)
    expect(isRepeatLine([m(1, 1, 'all', A)], 2, B, 3)).toBe(false)
    expect(isRepeatLine([m(1, 2, 0, A)], 2, B, 3)).toBe(false)
    expect(isRepeatLine([m(1, 2, 'all', A, 2)], 2, B, 3)).toBe(false)
  })
})
