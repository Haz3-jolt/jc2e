// Each structural invariant must actually fire when its rule is broken (mutation tests), and a fresh game of every scenario/size must satisfy all of them.
import { describe, expect, it } from 'vitest'
import { newGame } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
import type { GameState, ScenarioId } from '../src/types.js'

const fresh = (): GameState => newGame({ scenario: '1813', players: 4, seed: 21 })
const SC: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']

describe('strict invariants', () => {
  it('hold in a fresh game of every scenario and player count', () => {
    for (const sc of SC) for (let n = 3; n <= 6; n++) expect(checkInvariants(newGame({ scenario: sc, players: n, seed: n }), true), `${sc}/${n}`).toEqual([])
  })
  const cases: [string, RegExp, (s: GameState) => void][] = [
    ['prestige card in two places', /is both in/, (s) => s.prestigeDeck.push(s.londonDisplay[0]!)],
    ['prestige card lost', /is nowhere/, (s) => s.londonDisplay.shift()],
    ['blackmail held twice', /is both in/, (s) => s.players[1]!.blackmail.push(s.players[0]!.blackmail[0] ?? { id: s.prestigeDeck.find((x) => x.startsWith('bm_'))!, faceUp: false }), ],
    ['law in deck and passed', /law .* is both/, (s) => s.company.passedLaws.push(s.parliament.lawDeck[0]!)],
    ['law lost', /law .* is nowhere/, (s) => s.parliament.lawDeck.shift()],
    ['unknown law', /unknown law/, (s) => s.parliament.lawDeck.push('law_nonsense')],
    ['enterprise owned and in supply', /also in the .* supply/, (s) => { s.enterprises[s.workshopSupply[0]!]!.owner = 0 }],
    ['unowned enterprise in no supply', /is in no supply/, (s) => s.luxurySupply.shift()],
    ['invested non-workshop', /is invested/, (s) => { s.enterprises[s.luxurySupply[0]!]!.invested = true }],
    ['ship sails from an unowned yard', /unowned, non-orphaned shipyard/, (s) => { s.ships[Object.keys(s.ships)[0]!]!.location = 'W' }],
    ['ship on a non-existent firm charter', /charter of non-firm/, (s) => { s.ships[Object.keys(s.ships)[0]!]!.location = 'firm:2' }],
    ['both Governor General and Director of Trade', /both in play/, (s) => { s.offices.governor_general.inPlay = true; s.offices.director_of_trade.inPlay = true }],
    ['neither GG nor DoT', /neither Governor General/, (s) => { s.offices.governor_general.inPlay = false; s.offices.director_of_trade.inPlay = false }],
    ['both GG and DoT held', /both held/, (s) => { s.offices.governor_general.holder = 0; s.offices.director_of_trade.holder = 1 }],
    ['office held by a non-player', /non-player/, (s) => { s.offices.military_affairs.holder = 17 }],
    ['governor in play without control', /not Company-controlled|Governor General exists/, (s) => { s.offices.governor_punjab.inPlay = true }],
    ['treasury on a treasury-less office', /no treasury box/, (s) => { s.offices.chairman.treasury = 3 }],
    ['china ships outside the China office', /ships/, (s) => { s.offices.chairman.ships = 1 }],
    ['alliance missing', /is in no army/, (s) => { s.armies.bombay.pieces = s.armies.bombay.pieces.filter((p) => p.kind !== 'alliance') }],
    ['alliance in the wrong army', /sits in the/, (s) => { s.armies.madras.pieces.push({ kind: 'alliance', id: 'sikhs', exhausted: true }) }],
    ['commander is not a player', /commander/, (s) => { s.armies.bengal.commander = 9 }],
    ['writer box holds a non-player', /writer box/, (s) => s.writers.bombay.push(-3)],
    ['bad order writer', /bad writer/, (s) => { s.orders[Object.keys(s.orders)[0]!]!.writer = { player: 99, presidency: 'bombay' } }],
    ['too many family pieces', /family pieces on board/, (s) => { for (let i = 0; i < 20; i++) s.pensioners.push(1) }],
    ['Chairman without a share', /no share in the Chairman slot/, (s) => { s.chairmanShare = false }],
    ['immature shares exceed Court shares', /immature shares/, (s) => { s.immatureShares.push(2, 2, 2, 2, 2) }],
    ['events deck wrong size', /expected 20/, (s) => s.events.stack.pop()],
    ['event tile in two places', /two places/, (s) => s.events.discard.push(s.events.stack[0]!)],
    ['promise card lost', /promise cards left the game/, (s) => { s.promises.splice(0, 2) }],
    ['promise guarantor has six', /guarantees 6/, (s) => { s.promises.push({ ...s.promises[0]!, id: 'promise:x' }) }],
    ['negative cash', /cash/, (s) => { s.players[0]!.cash = -1 }],
    ['negative treasury', /negative treasury/, (s) => { s.offices.president_bengal.treasury = -1 }],
    ['standing out of range', /standing out of range/, (s) => { s.company.standing = 9 }],
    ['debt out of range', /debt out of range/, (s) => { s.company.debt = -1 }],
  ]
  for (const [name, re, mutate] of cases) {
    it(`detects: ${name}`, () => {
      const s = fresh()
      mutate(s)
      const errs = checkInvariants(s, true)
      expect(errs.some((e) => re.test(e)), `${name}: got ${JSON.stringify(errs)}`).toBe(true)
    })
  }
})
