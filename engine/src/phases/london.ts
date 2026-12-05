// I. The London Season (rules p11-12): Attrition, Retirements, Prestige Cards. Skipped on a scenario's first turn.
import { BLACKMAIL, FAILURE_CARDS, LIMITS, OFFICE_DEFS, PRESTIGE, PRIZES } from '../data/index.js'
import { cubesInUse } from '../mech/world.js'
import { Game, assert, illegal } from '../game.js'
import { windowsWithPrizes } from '../mech/scoring.js'
import { addVp, canPay, officeName, vacate } from '../mech/basic.js'
import type { PhaseModule } from '../protocol.js'
import { refillLondonDisplay } from '../setup.js'
import type { Action, GameState, OfficeId, PlayerId } from '../types.js'
import { finishPhase } from './flow.js'
import { flowFields, playerAnchor, playerName, pound } from './beats_econ.js'
import { allowedPrizes, cannotTakeCard, extraDiscounts, onTakePrestige } from './hooks.js'
import { specialRetirementAdvance } from './firms_final.js'
import { openFavorWindow } from '../crown/favors.js'

interface LondonCtx {
  /** retirement order and queue position */
  order: PlayerId[]
  idx: number
  spent: Record<number, number>
  retired: Record<number, number>
  prestigeOrder: PlayerId[]
  prestigeIdx: number
  /** Crown only: the London Season Display as it was at the start of the phase (slot = position), see crown/early_london.ts */
  slots?: string[]
  /** Crown only: the Crown has finished (or declined) its retirements */
  crownStop?: boolean
}
const ctx = (g: Game) => g.s.ctx as unknown as LondonCtx

export function pensionersOf(s: GameState, p: PlayerId): number {
  return s.pensioners.filter((x) => x === p).length
}
const windowsOf = windowsWithPrizes
/** Retirement discounts (spouses) still unused this London Season, largest first. */
function unusedDiscounts(s: GameState, p: PlayerId): { id: string; amount: number }[] {
  const pl = s.players[p]!
  return [
    ...pl.spouses.filter((id) => !pl.discountUsed[id] && (PRESTIGE[id]?.discount ?? 0) > 0).map((id) => ({ id, amount: PRESTIGE[id]!.discount })),
    ...extraDiscounts(s, p).filter((d) => !pl.discountUsed[d.id]), // Letters of Introduction
  ].sort((a, b) => b.amount - a.amount)
}
/** Cost after applying discounts; returns which discounts would be consumed. */
export function discountedCost(s: GameState, p: PlayerId, base: number, useDiscounts = true, only?: string[]): { cost: number; used: string[] } {
  let cost = base
  const used: string[] = []
  if (useDiscounts) {
    // `only`: the player applies just these (still unused) discounts and saves the others (each discount is optional)
    if (only) for (const id of only) if (!unusedDiscounts(s, p).some((d) => d.id === id)) illegal(`discount ${id} is not available`)
    for (const d of unusedDiscounts(s, p)) {
      if (only && !only.includes(d.id)) continue
      if (cost <= 0) break
      cost = Math.max(0, cost - d.amount)
      used.push(d.id)
    }
  }
  return { cost, used }
}

function attrition(g: Game): void {
  const s = g.s
  const tenure = s.company.passedLaws.includes('law_tenure_limits')
  for (const p of g.players) {
    const offices = (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].holder === p.id)
    for (const o of offices) {
      if (o === 'chairman' && tenure) {
        g.log(`Tenure Limits: the Chairman retires automatically`)
        const fatigue = s.offices[o].fatigue
        vacate(g, o, 'pensioner')
        g.beat(
          'london_attrition_roll',
          { office: o, holder: p.id, roll: 0, dice: [], fatigue, attrition: OFFICE_DEFS[o].attrition, total: 0, retires: true, tenure: true, outcome: 'retire' },
          `Tenure Limits: ${playerName(s, p.id)} has to leave the office of ${officeName(o)}, no dice needed. The family member goes to the pensioners.`,
        )
        continue
      }
      const roll = g.d6()
      const fatigue = s.offices[o].fatigue
      const attr = OFFICE_DEFS[o].attrition
      const total = roll + fatigue + attr
      let fatigueAdded = false
      if (total >= 5) {
        g.log(`Attrition: ${officeName(o)} rolled ${roll}+${total - roll} = ${total}: retires`, { office: o, roll, total })
        vacate(g, o, 'pensioner')
      } else if (total >= 3) {
        if (cubesInUse(s) < LIMITS.unrest) {
          s.offices[o].fatigue += 1 // the 30 cubes are shared with unrest (rules p2): fill what the supply allows
          fatigueAdded = true
        }
        g.log(`Attrition: ${officeName(o)} rolled ${roll}+${total - roll} = ${total}: fatigue`, { office: o, roll, total })
      }
      if (g.beatsOn) {
        const outcome = total >= 5 ? 'retire' : total >= 3 ? 'fatigue' : 'nothing'
        const sum = fatigue || attr ? `${roll}${fatigue ? ` + ${fatigue} fatigue` : ''}${attr ? ` + ${attr} for the office` : ''} = ${total}` : `${roll}`
        const who = playerName(s, p.id)
        const tail =
          outcome === 'retire'
            ? `${who} retires from ${officeName(o)} and waits in London as a pensioner.`
            : outcome === 'fatigue'
              ? fatigueAdded
                ? `${who} is worn down: a fatigue cube is added to ${officeName(o)}.`
                : `${who} is worn down, but the cubes have run out so no fatigue cube is added.`
              : `${who} stays on in ${officeName(o)} unharmed.`
        g.beat(
          'london_attrition_roll',
          { office: o, holder: p.id, roll, dice: [roll], fatigue, attrition: attr, total, retires: outcome === 'retire', outcome, fatigueAdded },
          `Attrition for ${officeName(o)}: ${who} rolls ${sum}. 5 or more retires, 3 or 4 adds fatigue. ${tail}`,
        )
      }
    }
  }
}

function retirementOrder(g: Game): PlayerId[] {
  const s = g.s
  const first = s.chairman ?? s.formerChairman ?? s.parliament.pm
  return g.clockwise(first)
}

const module: PhaseModule = {
  phase: 'london',
  advance(g) {
    const s = g.s
    switch (s.step) {
      case 'start': {
        if (openFavorWindow(g, 'london_start')) return // Crown favors: "at the start of this phase (before retirements)"
        for (const p of g.players) p.discountUsed = {}
        attrition(g)
        const order = retirementOrder(g)
        g.step('retire', { order, idx: 0, spent: {}, retired: {}, prestigeOrder: [], prestigeIdx: 0, ...(s.crown ? { slots: [...s.londonDisplay] } : {}) } satisfies LondonCtx)
        return
      }
      case 'retire': {
        const c = ctx(g)
        while (c.idx < c.order.length) {
          const p = c.order[c.idx]!
          const crownP = !!s.players[p]!.isCrown
          if (pensionersOf(s, p) > 0 && !(crownP && c.crownStop)) {
            g.pend('london_retire', p, `Player ${p}: retire a pensioner to a prize, or keep them waiting`, { pensioners: pensionersOf(s, p) })
            return
          }
          if (crownP && openFavorWindow(g, 'london_retired')) return // Crown favors: "once the Crown has completed their retirements"
          c.idx++
        }
        g.step('special')
        return
      }
      case 'special': {
        const c = ctx(g)
        // Deregulation: one special retirement per firm shareholder after the normal retirements (rules p37)
        if (!specialRetirementAdvance(g, 'london', c.order)) return
        const who = c.order.filter((p) => (c.retired[p] ?? 0) > 0)
        const pm = s.parliament.pm
        const seat = (p: PlayerId) => (p - pm + g.n()) % g.n()
        who.sort(
          (a, b) =>
            (c.spent[b] ?? 0) - (c.spent[a] ?? 0) || windowsOf(s, b) - windowsOf(s, a) || seat(a) - seat(b),
        )
        c.prestigeOrder = who
        c.prestigeIdx = 0
        if (g.beatsOn && who.length > 0 && s.londonDisplay.length > 0)
          g.beat(
            'note',
            { topic: 'prestige_order', order: who.map((p) => ({ player: p, spent: c.spent[p] ?? 0, windows: windowsOf(s, p) })), display: [...s.londonDisplay].map((id) => (BLACKMAIL[id] ? null : id)) },
            `Prestige cards go to those who spent the most on retiring first: ${who.map((p) => `${playerName(s, p)} (${pound(c.spent[p] ?? 0)})`).join(', ')}. Each takes or discards one card from the London Season Display.`,
          )
        g.step('prestige')
        return
      }
      case 'prestige': {
        const c = ctx(g)
        if (c.prestigeIdx < c.prestigeOrder.length && s.londonDisplay.length > 0) {
          const p = c.prestigeOrder[c.prestigeIdx]!
          g.pend('london_prestige', p, `Player ${p}: take or discard one card from the London Season Display`, { display: [...s.londonDisplay] })
          return
        }
        g.step('cleanup')
        return
      }
      case 'cleanup': {
        s.prestigeDiscard.push(...s.londonDisplay.splice(0))
        refillLondonDisplay(g)
        s.pensioners = []
        g.log('London Season over; pensioners return to their supplies')
        if (g.beatsOn) g.beat('note', { topic: 'london_over' }, 'The London Season is over: the cards left in the display are discarded, a new display is dealt, and pensioners still waiting go back to their supplies.')
        finishPhase(g)
        return
      }
      default:
        throw new Error('london: bad step ' + s.step)
    }
  },
  handlers: {
    london_retire: {
      options(g, p) {
        const s = g.s
        const who = p.player!
        const out: Action[] = [{ type: 'skip_retirement', player: who }]
        const allowed = allowedPrizes(g, who)
        for (const prize of PRIZES) {
          if (!allowed.includes(prize.index)) continue
          for (const useDiscounts of [true, false]) {
            const { cost } = discountedCost(s, who, prize.cost, useDiscounts)
            if (canPay(g, who, cost)) out.push({ type: 'retire', player: who, prize: prize.index, useDiscounts })
          }
        }
        return out
      },
      apply(g, p, a) {
        const s = g.s
        const c = ctx(g)
        const who = p.player!
        if (a.type === 'skip_retirement') {
          // forgo remaining retirements this London Season
          if (s.players[who]!.isCrown) c.crownStop = true
          else c.idx++
          g.beat(
            'retire',
            { player: who, prize: null, cost: 0, paid: 0, skipped: true, flows: [] },
            `${playerName(s, who)} keeps ${pensionersOf(s, who) === 1 ? 'the pensioner' : 'the pensioners'} waiting instead of buying a prize.`,
          )
          return
        }
        assert(a.type === 'retire', 'expected retire or skip_retirement')
        const prizeIdx = Number(a.prize)
        const prize = PRIZES[prizeIdx]
        if (!prize) illegal('no such prize')
        assert(allowedPrizes(g, who).includes(prizeIdx), 'a spouse forbids that prize')
        const { cost, used } = discountedCost(s, who, prize.cost, a.useDiscounts !== false, Array.isArray(a.discounts) ? (a.discounts as string[]) : undefined)
        assert(canPay(g, who, cost), 'cannot afford that prize')
        s.players[who]!.cash -= cost
        for (const id of used) s.players[who]!.discountUsed[id] = true
        const k = s.pensioners.indexOf(who)
        assert(k >= 0, 'no pensioner to retire')
        s.pensioners.splice(k, 1)
        s.prizes[prizeIdx]!.push(who)
        addVp(g, who, prize.vp)
        c.spent[who] = (c.spent[who] ?? 0) + cost
        c.retired[who] = (c.retired[who] ?? 0) + 1
        g.log(`Player ${who} retires to prize ${prizeIdx + 1} (£${cost}, +${prize.vp} VP)`, { who, prize: prizeIdx, cost })
        g.beat(
          'retire',
          {
            player: who,
            prize: prizeIdx,
            cost,
            paid: cost,
            vp: prize.vp,
            discountsUsed: used,
            ...flowFields(cost > 0 ? [{ from: playerAnchor(who), to: 'bank', amount: cost, reason: `retirement to prize ${prizeIdx + 1}` }] : []),
          },
          `${playerName(s, who)} retires a pensioner to prize ${prizeIdx + 1} for ${pound(cost)}${used.length ? ' (after a discount)' : ''}, earning ${prize.vp} VP.`,
        )
        // stay on this player until no pensioners left or they skip (handled by advance loop)
      },
    },
    london_prestige: {
      options(g, p) {
        const who = p.player!
        const out: Action[] = []
        g.s.londonDisplay.forEach((id, index) => {
          if (!cannotTakeCard(g, who, id)) out.push({ type: 'take_prestige', player: who, index })
          out.push({ type: 'discard_prestige', player: who, index })
        })
        // Becky Sharp: may take the top card of the deck instead, as long as at least one card is in the display
        if (g.s.players[who]!.spouses.includes('spouse_becky_sharp') && g.s.londonDisplay.length >= 1 && g.s.prestigeDeck.length + g.s.prestigeDiscard.length > 0) out.push({ type: 'take_deck_top', player: who })
        return out
      },
      apply(g, p, a) {
        const s = g.s
        const c = ctx(g)
        const who = p.player!
        if (a.type === 'take_deck_top') {
          assert(s.players[who]!.spouses.includes('spouse_becky_sharp'), 'only Becky Sharp can take from the deck')
          assert(s.londonDisplay.length >= 1, 'the display is empty')
          if (s.prestigeDeck.length === 0) s.prestigeDeck = g.shuffle(s.prestigeDiscard.splice(0))
          const top = s.prestigeDeck.shift()
          if (top === undefined) illegal('the deck is empty')
          g.log(`Player ${who} (Becky Sharp) takes the top card of the deck`)
          const blocked = cannotTakeCard(g, who, top)
          if (blocked) {
            s.prestigeDiscard.push(top)
            g.log(`${publicName(top).replace(/^a /, 'A ')} is discarded (${blocked})`)
          } else takePrestige(g, who, top)
          pickBeat(g, c, who, 'take_deck_top', top, undefined, blocked ? { declinedBecause: blocked } : {})
          c.prestigeIdx++
          return
        }
        const index = Number(a.index)
        assert(a.type === 'take_prestige' || a.type === 'discard_prestige', 'take or discard a card')
        const id = s.londonDisplay[index]
        if (id === undefined) illegal('no such display card')
        if (a.type === 'take_prestige') {
          const why = cannotTakeCard(g, who, id)
          if (why) illegal(why)
        }
        s.londonDisplay.splice(index, 1)
        if (a.type === 'discard_prestige') {
          s.prestigeDiscard.push(id)
          g.log(`Player ${who} discards ${publicName(id)} from the London Season Display`)
        } else {
          takePrestige(g, who, id)
        }
        pickBeat(g, c, who, a.type === 'discard_prestige' ? 'discard' : 'take', id, index)
        c.prestigeIdx++
      },
    },
  },
}

/** Narrate a prestige pick (no-op unless beats are on). A facedown blackmail card stays anonymous. */
function pickBeat(g: Game, c: LondonCtx, who: PlayerId, action: 'take' | 'discard' | 'take_deck_top', id: string, displayIndex?: number, extra: Record<string, unknown> = {}): void {
  if (!g.beatsOn) return
  const facedown = !!BLACKMAIL[id]
  const nm = publicName(id)
  const verb = action === 'discard' ? 'discards' : action === 'take_deck_top' ? 'draws the top card of the deck (Becky Sharp) and takes' : 'takes'
  const text =
    extra.declinedBecause !== undefined
      ? `${playerName(g.s, who)} (Becky Sharp) draws ${nm} from the deck but cannot keep it, so it is discarded.`
      : `${playerName(g.s, who)} ${verb} ${nm}${action === 'discard' ? ' from the London Season Display' : ''}.`
  g.beat(
    'prestige_pick',
    { player: who, action, card: facedown ? null : id, cardName: nm, facedown, order: c.prestigeIdx + 1, of: c.prestigeOrder.length, spent: c.spent[who] ?? 0, ...(displayIndex !== undefined ? { displayIndex } : {}), displayLeft: g.s.londonDisplay.length, ...extra },
    text,
  )
}

/** What the table may be told about a card: a facedown blackmail card stays anonymous (rules p12: only its taker may know it). */
export function publicName(id: string): string {
  return BLACKMAIL[id] ? 'a facedown blackmail card' : cardName(id)
}
export function cardName(id: string): string {
  return PRESTIGE[id]?.name ?? BLACKMAIL[id]?.name ?? id
}
/** Give a prestige/blackmail card to a player (shared by London Season and card effects). */
export function takePrestige(g: Game, who: PlayerId, id: string): void {
  const s = g.s
  const pl = s.players[who]!
  const pdef = PRESTIGE[id]
  if (pdef) {
    if (pdef.kind === 'spouse') {
      pl.spouses.push(id)
      addVp(g, who, pdef.vp)
    } else {
      s.enterprises[id]!.owner = who
      addVp(g, who, pdef.vp)
    }
  } else if (BLACKMAIL[id]) {
    pl.blackmail.push({ id, faceUp: false })
  } else illegal('unknown card ' + id)
  g.log(`Player ${who} takes ${publicName(id)}`)
  onTakePrestige(g, who, id)
}
void FAILURE_CARDS

export default module
