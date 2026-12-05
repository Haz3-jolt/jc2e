// negotiation_art: the trade table, promise/blackmail panels, chronicle, notices and help drawn with the real art.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { beforeAll, describe, expect, it } from 'vitest'
import { BLACKMAIL } from '../../engine/src/data/index.js'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { HelpModal, PhaseBadge, PHASE_BADGE } from '../src/components/Help.js'
import { LogLine } from '../src/components/LogPanel.js'
import { Dice, Die, LogMark, MARK } from '../src/components/Marks.js'
import { PlayerModal } from '../src/components/Modals.js'
import { Negotiation } from '../src/components/Negotiation.js'
import { BlackmailPanel, PromisePanel } from '../src/components/TradeCards.js'
import { asset, hasAsset, setManifest } from '../src/lib/assets.js'
import { KIND_META } from '../src/lib/logfmt.js'
import { botSpeech, BLACKMAIL_BACK, blackmailFaceKey, enterpriseCardKey, promiseCardKey } from '../src/lib/tradeArt.js'
import { emptyBundle } from '../src/lib/trade.js'
import { freshDraft, tradeUi } from '../src/lib/tradeUi.js'
import { loadState, session } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
const have = existsSync(mp)
beforeAll(() => {
  if (have) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
})
const fx = (n: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../fixtures', n), 'utf8')) as { state: GameState; config: GameConfig }
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u

describe('dice and marks', () => {
  it.skipIf(!have)('uses the printed die icons for 1, 3, 5 and a drawn red die for the other faces', () => {
    for (const n of [1, 3, 5]) expect(renderToString(<Die n={n} />)).toContain(`icon_die_${n}`)
    for (const n of [2, 4, 6]) {
      const h = renderToString(<Die n={n} />)
      expect(h).toContain('die-drawn')
      expect(h).toContain('#bc1f2d')
    }
  })
  it('rings the lowest die and labels the row for screen readers', () => {
    const h = renderToString(<Dice rolls={[6, 3, 1, 3]} />)
    expect(h).toContain('aria-label="dice: 6, 3, 1, 3"')
    expect(h.match(/dice-cell lowest/g)).toHaveLength(1)
  })
  it.skipIf(!have)('every log category has a printed icon (or a plain mark) and no emoji', () => {
    for (const [kind, m] of Object.entries(MARK)) {
      if (m.icon) expect(hasAsset(m.icon), `${kind}: ${m.icon}`).toBe(true)
      expect(EMOJI.test(m.glyph)).toBe(false)
      expect(EMOJI.test(renderToString(<LogMark kind={kind as keyof typeof KIND_META} />))).toBe(false)
    }
    // the five marks the owner asked for
    expect(MARK.money.coin).toBe(true)
    expect([MARK.dice.icon, MARK.retire.icon, MARK.trade.icon, MARK.hiring.icon, MARK.law.icon]).toEqual(['icons/icon_die_3', 'icons/icon_trophy', 'icons/icon_shipping', 'icons/icon_writer', 'icons/icon_crown'])
  })
  it.skipIf(!have)('chronicle lines show £ amounts with a real coin and dice as real dice', () => {
    const { state } = fx('family_action-2.json')
    const money = renderToString(<LogLine state={state} e={{ turn: 1, phase: 'operation', text: 'Chairman allocates £7 to president_bengal' }} />)
    expect(money).toContain('coins/coin_5_back')
    expect(money).toContain('£7')
    const dice = renderToString(<LogLine state={state} e={{ turn: 1, phase: 'operation', text: 'Check with 4 dice: [6,3,1,3] → success' }} />)
    expect(dice).toContain('icon_die_1')
    expect(dice).toContain('Success')
    expect(EMOJI.test(money + dice)).toBe(false)
  })
})

describe('modals', () => {
  it('the family sheet shows the printed family heading and the purse as coins', () => {
    const { state, config } = fx('family_action-2.json')
    loadState(state, config)
    const h = renderToString(<PlayerModal id={0} />)
    expect(h).toContain('families/hastings_head')
    expect(h).toContain('moneystack')
    expect(EMOJI.test(h)).toBe(false)
  })
})

describe('help', () => {
  it.skipIf(!have)('uses the real phase badges, the printed odds table and the player-aid pages', () => {
    for (const [ph, keys] of Object.entries(PHASE_BADGE)) for (const k of keys!) expect(hasAsset(k), `${ph}: ${k}`).toBe(true)
    const h = renderToString(<HelpModal />)
    expect(h).toContain('phase_family')
    expect(h).toContain('phase_parliament_meets')
    expect(h).toContain('Chances of Success')
    expect(h).toContain('Catastrophic Failure')
    expect(h).toContain('&lt;1%')
    expect(h).toContain('player_aid_front')
    expect(h).toContain('lowest die')
    expect(EMOJI.test(h)).toBe(false)
    expect(renderToString(<PhaseBadge phase="operation" all />).match(/<img/g)!.length).toBeGreaterThan(1)
  })
})

describe('trade art', () => {
  it('speech lines follow the verdict', () => {
    expect(botSpeech({ accept: true, gain: 0, shortfall: 0 }, true)).toMatch(/gift/i)
    expect(botSpeech({ accept: false, gain: -3, shortfall: 4 }, false)).toContain('£4')
    expect(botSpeech({ accept: true, gain: 5, shortfall: 0 }, false)).toMatch(/Capital/)
  })
  it.skipIf(!have)('every enterprise, promise and blackmail card in play has a real face (and blackmail a back)', () => {
    for (const f of ['family_action-2.json', 'london_prestige-1.json', 'econ_dividends-1.json']) {
      const { state } = fx(f)
      for (const e of Object.values(state.enterprises)) expect(asset(enterpriseCardKey(e)), `${f}: ${e.id} -> ${enterpriseCardKey(e)}`).toBeTruthy()
      for (const c of state.promises) expect(asset(promiseCardKey(state, c.guarantor, c.kind)), `${f}: ${c.id}`).toBeTruthy()
    }
    for (const id of Object.keys(BLACKMAIL)) expect(asset(blackmailFaceKey(id)), id).toBeTruthy()
    expect(asset(BLACKMAIL_BACK)).toBeTruthy()
  })
  it.skipIf(!have)('the offer table draws cards, coins and the share icon, with no emoji', () => {
    const { state, config } = fx('family_action-2.json')
    loadState(state, config)
    const me = session.get().viewer ?? 2
    tradeUi.set({ draft: { ...freshDraft(me), other: me === 0 ? 1 : 0, give: { ...emptyBundle(), cash: 3 } } })
    const h = renderToString(<Negotiation />)
    expect(h).toContain('Negotiating as')
    expect(h).toContain('cards/promise_')
    expect(h).toContain('cards/ship_')
    expect(h).toContain('coins/coin_')
    expect(h).toContain('icon_company_share')
    expect(h).toContain('You give')
    expect(h).toContain('aria-pressed')
    expect(EMOJI.test(h)).toBe(false)
  })
  it.skipIf(!have)('promise and blackmail panels show the real card faces', () => {
    const { state, config } = fx('family_action-2.json')
    state.players[0]!.blackmail.push({ id: 'bm_company_fraud', faceUp: false }) // somebody else's secret card
    loadState(state, config)
    const me = session.get().viewer ?? 2
    const p = renderToString(<PromisePanel me={me} />)
    expect(p).toContain('cards/promise_')
    expect(EMOJI.test(p)).toBe(false)
    const b = renderToString(<BlackmailPanel me={me} />)
    expect(b).toContain('cards/bm_mercantile_connection')
    expect(b).toContain('cards/back_blackmail') // other families' face-down cards are shown as backs...
    expect(b).not.toContain('bm_company_fraud') // ...and never named
    expect(EMOJI.test(b)).toBe(false)
  })
  it('renders for every counterparty of every fixture without throwing (trade, promises, blackmail)', () => {
    const files = readdirSync(join(import.meta.dirname, '../fixtures')).filter((f) => f.endsWith('.json') && /-1\.json$/.test(f))
    expect(files.length).toBeGreaterThan(20)
    for (const f of files) {
      const { state, config } = fx(f)
      loadState(state, config)
      const me = session.get().viewer ?? session.get().seatKinds.findIndex((k) => k === 'human')
      if (me < 0) continue
      for (const o of state.players) {
        if (o.id === me) continue
        tradeUi.set({ draft: { ...freshDraft(me), other: o.id, give: { ...emptyBundle(), cash: Math.min(1, state.players[me]!.cash) }, get: { ...emptyBundle(), shares: Math.min(1, state.court.filter((x) => x === o.id).length) } } })
        expect(() => renderToString(<Negotiation />), `${f} vs ${o.id}`).not.toThrow()
      }
      expect(() => renderToString(<PromisePanel me={me} />)).not.toThrow()
      expect(() => renderToString(<BlackmailPanel me={me} />)).not.toThrow()
    }
  })
})
