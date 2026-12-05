// Privacy: a blackmail card taken from (or discarded off) the London Season Display is face-down and secret (rules p12, p8: everything is public
// except facedown blackmail cards), so the public log must not name it.
import { describe, expect, it } from 'vitest'
import { apply, legalActions } from '../src/engine.js'
import { stateAt, vacateAll } from './helpers.js'

const BM = 'bm_man_on_the_inside'
const prestigeState = () =>
  stateAt({}, 'london', 'start', (s) => {
    s.turn = 2
    vacateAll(s)
    s.formerChairman = 0
    s.pensioners = [1]
    s.players[1]!.cash = 10
    s.londonDisplay = [BM, s.londonDisplay[1] ?? 'spouse_joseph_sedley', s.londonDisplay[2] ?? 'ent_foundry']
  })

function toPrestige() {
  let s = prestigeState()
  s = apply(s, { type: 'retire', player: 1, prize: 0 }).state
  let guard = 0
  while (s.pending && s.pending.kind !== 'london_prestige' && guard++ < 20) s = apply(s, legalActions(s)[0]!).state
  return s
}

describe('blackmail cards from the London Season Display stay anonymous in the log', () => {
  it('taking one does not name it', () => {
    const s = toPrestige()
    expect(s.pending?.kind).toBe('london_prestige')
    const idx = s.londonDisplay.indexOf(BM)
    const r = apply(s, { type: 'take_prestige', player: s.pending!.player!, index: idx })
    expect(r.state.players[s.pending!.player!]!.blackmail.map((c) => c.id)).toContain(BM)
    const text = r.log.map((l) => l.text).join('\n')
    expect(text).toMatch(/takes a facedown blackmail card/)
    expect(text).not.toMatch(/Man on the Inside/i)
  })
  it('discarding one does not name it either', () => {
    const s = toPrestige()
    const idx = s.londonDisplay.indexOf(BM)
    const r = apply(s, { type: 'discard_prestige', player: s.pending!.player!, index: idx })
    const text = r.log.map((l) => l.text).join('\n')
    expect(text).toMatch(/discards a facedown blackmail card/)
    expect(text).not.toMatch(/Man on the Inside/i)
  })
})
