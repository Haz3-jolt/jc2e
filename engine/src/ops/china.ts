// Superintendent of Trade in China: Trade in China (rules p25).
// Ships sent to China live in offices.superintendent_china.ships (see ops_helpers.placeCompanyShip). The check may be
// attempted once per turn, and only when a ship is present and Company-controlled regions have export icons.
import { assert } from '../game.js'
import { rollCheck, vacate, gain, addBalance } from '../mech/basic.js'
import type { OpUnit } from '../protocol.js'
import { dropOfficeBonus, noteOfficeBonus } from '../phases/contracts.js'
import { exportIcons, sub } from './ops_helpers.js'
import { diceWord, effect, payout, playerName } from './ops_beats.js'

interface Sub {
  asked?: boolean
}

const unit: OpUnit = {
  id: 'china',
  advance(g) {
    const s = g.s
    const off = s.offices.superintendent_china
    const who = off.holder
    if (!off.inPlay || who === null) return true
    const c = sub<Sub>(g)
    if (c.asked) return true
    if (off.ships < 1 || exportIcons(s) < 1) return true // no dead actions
    c.asked = true
    g.pend('ops_china_action', who, `Superintendent: trade in China with ${off.ships} dice? (once per turn)`, { ships: off.ships, icons: exportIcons(s) })
    return false
  },
  handlers: {
    ops_china_action: {
      options(_g, p) {
        return [
          { type: 'trade', player: p.player! },
          { type: 'pass', player: p.player! },
        ]
      },
      apply(g, p, a) {
        const s = g.s
        if (a.type === 'pass') return
        assert(a.type === 'trade', 'trade or pass')
        const off = s.offices.superintendent_china
        const icons = exportIcons(s)
        assert(off.ships >= 1 && icons >= 1, 'cannot trade')
        const r = rollCheck(g, off.ships)
        if (g.beatsOn) {
          g.beat(
            'trade_roll',
            {
              player: p.player,
              office: 'superintendent_china',
              action: 'china_trade',
              dice: r.rolls,
              pool: off.ships,
              ships: off.ships,
              successes: r.successes,
              success: r.result === 'success',
              result: r.result,
            },
            `${playerName(s, p.player!)}, Superintendent in China, trades with ${off.ships} ship${off.ships === 1 ? '' : 's'} (${diceWord(off.ships)}): ${r.result === 'success' ? 'success' : r.result === 'failure' ? 'the trade fails' : 'a catastrophic failure, the Superintendent is dismissed'}`,
            p.player,
          )
        }
        if (r.result === 'success') {
          const per = s.company.passedLaws.includes('law_envoy_to_china') ? 5 : 4 // Envoy to China law: £5 per export icon
          addBalance(g, per * icons)
          payout(g, 'bank', 'balance', per * icons, 'china_trade', `Trade in China pays £${per} for each of the ${icons} export icon${icons === 1 ? '' : 's'} in Company regions: £${per * icons} into the Company Balance`, { player: p.player, icons }, p.player!)
          gain(g, p.player!, icons)
          noteOfficeBonus(g, p.player!, 'superintendent_china', icons)
          g.log(`Trade in China succeeds: Company Balance +£${per * icons}, Superintendent takes £${icons}`)
          payout(g, 'bank', `player:${p.player}`, icons, 'china_pay', `${playerName(s, p.player!)}, the Superintendent, takes £${icons}`, { player: p.player }, p.player!)
        } else if (r.result === 'failure') {
          g.log('Trade in China fails')
        } else {
          g.log('Trade in China fails catastrophically')
          dropOfficeBonus(g, p.player!, 'superintendent_china')
          vacate(g, 'superintendent_china', 'supply')
          effect(g, 'office_lost', `${playerName(s, p.player!)} is dismissed as Superintendent of Trade in China`, { player: p.player, office: 'superintendent_china', cause: 'catastrophe' }, p.player)
        }
      },
    },
  },
}
export default unit
