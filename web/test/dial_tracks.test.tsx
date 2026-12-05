// dial_tracks: real-art strips, Power tree, dial wheel, prize boxes, Money coins. Pure geometry + renders with the real manifest.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import { DIAL, PRIZES } from '../../engine/src/data/index.js'
import type { GameState } from '../../engine/src/types.js'
import { DialWheel, dialAngle, DIAL_STEP, spaceLabel } from '../src/components/DialWheel.js'
import { PrizeBoxes } from '../src/components/PrizeBoxes.js'
import { PowerTreeArt, TrackStrip } from '../src/components/TrackStrip.js'
import { BalanceStrip, StandingTrack, TurnStrip } from '../src/components/Tracks.js'
import { Money, MoneyStack, coinFor, coinsFor } from '../src/components/ui.js'
import { setManifest } from '../src/lib/assets.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
const have = existsSync(mp)
if (have) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures/parl_policy-1.json'), 'utf8')) as { state: GameState }

describe('dial geometry', () => {
  it('14 equal sectors, space 0 at the top, clockwise', () => {
    expect(DIAL.length).toBe(14)
    expect(dialAngle(0)).toBe(0)
    expect(DIAL_STEP).toBeCloseTo(360 / 14)
    // the 1813 mark (Tax / cog) is printed at the bottom of the wheel: seven steps from the top
    const i1813 = DIAL.findIndex((d) => d.scenarioMark === '1813')
    expect(dialAngle(i1813)).toBeCloseTo(180)
    // 1758 sits at about 3 o'clock, 1710 at about 10 o'clock
    expect(dialAngle(DIAL.findIndex((d) => d.scenarioMark === '1758'))).toBeCloseTo(77.14, 1)
    expect(dialAngle(DIAL.findIndex((d) => d.scenarioMark === '1710'))).toBeCloseTo(282.86, 1)
  })
  it('labels every space in plain words', () => {
    for (let i = 0; i < DIAL.length; i++) expect(spaceLabel(i)).toMatch(/^(Tax|Bonus|Power) on /)
  })
  it.skipIf(!have)('renders the wheel with the arm turned to the current space and ghost arms for candidates', () => {
    const html = renderToString(<DialWheel current={3} candidates={[{ index: 5, tag: '↻' }, { index: 1, tag: '↺' }]} selected={5} windowAt={1} />)
    expect(html).toContain('pm_dial_wheel')
    expect(html).toContain(`rotate(${dialAngle(3)}deg)`)
    expect(html).toContain('rotate(' + dialAngle(5) + 'deg)')
    expect(html).toContain('dw-seg offer sel')
    expect(html).not.toMatch(/undefined|NaN/)
  })
})

describe('track strips', () => {
  it.skipIf(!have)('places markers on the recorded centres (percent of the strip)', () => {
    const html = renderToString(<StandingTrack standing={3} />)
    // standing space 3 centre x = 607.9 of 1400 -> 43.42%
    expect(html).toMatch(/left:43\.4\d*%/)
    expect(html).not.toMatch(/undefined|NaN/)
    expect(renderToString(<BalanceStrip balance={12} />)).toMatch(/left:/)
    expect(renderToString(<TurnStrip turn={4} finalTurn={8} />)).toMatch(/left:/)
  })
  it.skipIf(!have)('rotated strips map the vertical turn track to a horizontal one (turn 1 at the left, turn 8 at the right)', () => {
    const left = (turn: number) => Number(/left:([\d.]+)%/.exec(renderToString(<TurnStrip turn={turn} finalTurn={8} />))![1])
    expect(left(1)).toBeLessThan(left(4))
    expect(left(4)).toBeLessThan(left(8))
  })
  it.skipIf(!have)('fans several markers on one space and ignores unknown spaces', () => {
    const html = renderToString(<TrackStrip k="board/track_vp" label="vp" markers={[{ at: 3 }, { at: 3 }, { at: 99 }]} />)
    expect((html.match(/ts-mk /g) ?? []).length).toBe(2)
  })
  it.skipIf(!have)('draws the four Power tokens on the tree', () => {
    const html = renderToString(<PowerTreeArt tokens={fx.state.power.tokens} />)
    for (const t of fx.state.power.tokens) expect(html).toContain(`power_${t}`)
  })
})

describe('prizes and money', () => {
  it.skipIf(!have)('shows all five prize paintings; as a picker, unaffordable ones are disabled with a reason', () => {
    const html = renderToString(<PrizeBoxes s={fx.state} onPick={() => {}} disabled={{ 4: 'Need £5 more' }} costs={{ 0: 2 }} />)
    for (let i = 1; i <= 5; i++) expect(html).toContain(`prize_${i}`)
    expect(html).toContain('Need £5 more')
    expect(html).toContain('disabled')
    expect(PRIZES.length).toBe(5)
  })
  it('splits an amount into the real denominations', () => {
    expect(coinsFor(17)).toEqual([{ v: 10, count: 1 }, { v: 5, count: 1 }, { v: 2, count: 1 }])
    expect(coinsFor(0)).toEqual([])
    expect(coinFor(7)).toBe(5)
    expect(coinFor(1)).toBe(1)
  })
  it.skipIf(!have)('Money keeps its plain £ text and adds a coin; MoneyStack stacks coins', () => {
    const m = renderToString(<Money n={7} />)
    expect(m).toContain('£7')
    expect(m).toContain('coin_5_back')
    expect(renderToString(<Money n={7} bare />)).not.toContain('coin_')
    const st = renderToString(<MoneyStack n={12} />)
    expect(st).toContain('coin_10_back')
    expect(st).toContain('coin_2_back')
    expect(st).toContain('£12')
  })
})
