// Prestige cards: spouse side effects, forced trade/discard decisions, and the enterprise cards' special powers
// (Shipbuilders, Foundry, Stock Broker, ...). Rules p12-13 and the card texts.
import { PRESTIGE } from '../data/index.js'
import { Game, assert, illegal } from '../game.js'
import { gain, vacate } from '../mech/basic.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, EnterpriseState, GameState, OfficeId, PlayerId } from '../types.js'
import { playBlackmail } from './cards_blackmail.js'
import { cs, has, interrupt, resumeStash } from './cards_state.js'

// ───────────────────────────── restrictions ─────────────────────────────
/** Victory points an enterprise card is worth while owned (luxuries 2; no prestige enterprise has a diamond VP badge - the Scottish Castle's round badge is Power 3). */
export function enterpriseVp(e: EnterpriseState): number {
  if (e.kind === 'luxury') return 2
  if (e.kind === 'prestige') return PRESTIGE[e.id]?.vp ?? 0
  return 0
}

export type ItemKind = 'workshop' | 'shipyard' | 'blackmail' | 'share'
/** Why `to` may not receive an item of this kind (spouse restriction), or null. */
export function receiveBlocked(s: GameState, to: PlayerId, kind: ItemKind): string | null {
  if (kind === 'workshop' && has(s, to, 'spouse_john_thorpe')) return 'John Thorpe forbids owning workshops'
  if (kind === 'shipyard' && has(s, to, 'spouse_violet_effingham')) return 'Violet Effingham forbids owning shipyards'
  if (kind === 'blackmail' && has(s, to, 'spouse_esther_summerson')) return 'Esther Summerson forbids owning blackmail cards'
  if (kind === 'share' && has(s, to, 'spouse_joseph_sedley')) return 'Joseph Sedley forbids owning Company shares'
  return null
}

export interface Offending {
  kind: ItemKind
  id?: string
  immature?: boolean
}
/** Items `p` currently owns that a spouse forbids (must be traded or discarded). */
export function offending(s: GameState, p: PlayerId): Offending[] {
  const out: Offending[] = []
  if (has(s, p, 'spouse_john_thorpe')) for (const e of Object.values(s.enterprises)) if (e.owner === p && e.kind === 'workshop') out.push({ kind: 'workshop', id: e.id })
  if (has(s, p, 'spouse_violet_effingham')) for (const e of Object.values(s.enterprises)) if (e.owner === p && e.kind === 'shipyard') out.push({ kind: 'shipyard', id: e.id })
  if (has(s, p, 'spouse_esther_summerson')) for (const b of s.players[p]!.blackmail) if (!b.faceUp) out.push({ kind: 'blackmail', id: b.id })
  if (has(s, p, 'spouse_joseph_sedley')) {
    const imm = s.immatureShares.filter((x) => x === p).length
    const total = s.court.filter((x) => x === p).length
    if (total - imm > 0) out.push({ kind: 'share', immature: false })
    if (imm > 0) out.push({ kind: 'share', immature: true })
  }
  return out
}

/** Return an enterprise to its supply (discard). Fitted ships of discarded shipyards stay in play. */
export function discardEnterprise(g: Game, id: string): void {
  const e = g.s.enterprises[id]!
  const was = e.owner
  if (was !== null) g.s.players[was]!.vp -= enterpriseVp(e)
  e.owner = null
  if (e.kind === 'workshop') {
    e.invested = false
    if (!g.s.workshopSupply.includes(id)) g.s.workshopSupply.push(id)
  } else if (e.kind === 'shipyard') {
    if (e.ship && g.s.ships[e.ship]!.location !== 'yard') e.orphaned = true
    if (!g.s.shipyardSupply.includes(id)) g.s.shipyardSupply.push(id)
  } else if (e.kind === 'luxury') {
    g.s.luxurySupply.push(id)
  }
  g.log(`Enterprise ${id} is discarded by player ${was}`)
}
export function discardBlackmail(g: Game, p: PlayerId, id: string): void {
  const pl = g.s.players[p]!
  const i = pl.blackmail.findIndex((b) => b.id === id)
  assert(i >= 0, 'no such blackmail card')
  pl.blackmail.splice(i, 1)
  g.s.prestigeDiscard.push(id)
  g.log(`Player ${p} discards a blackmail card`)
}
/** Remove one Company share (court piece) of p back to their supply. */
export function removeShare(g: Game, p: PlayerId, immature: boolean): void {
  const s = g.s
  if (immature) {
    const k = s.immatureShares.indexOf(p)
    assert(k >= 0, 'no immature share')
    s.immatureShares.splice(k, 1)
  }
  const i = s.court.indexOf(p)
  assert(i >= 0, 'no share to remove')
  s.court.splice(i, 1)
  g.log(`Player ${p} returns a Company share to their supply`)
}

// ───────────────────────────── taking a prestige card ─────────────────────────────
/** Immediate effects after player `p` took prestige/blackmail card `id` (called by hooks.onTakePrestige). */
export function applyTakeEffects(g: Game, p: PlayerId, id: string): void {
  const s = g.s
  const pl = s.players[p]!
  if (pl.isCrown) return // the Crown ignores spouse text effects and keeps blackmail facedown (Crown Handbook p2): no side effects, no scandal offers
  switch (id) {
    case 'spouse_lady_glencora':
      pl.opportunity = null
      pl.opportunityRemoved = true
      break
    case 'spouse_esther_summerson': {
      for (const b of [...pl.blackmail]) if (b.faceUp) discardBlackmail(g, p, b.id)
      break
    }
    case 'spouse_lady_newcome': {
      const before = s.promises.length
      s.promises = s.promises.filter((c) => !(c.kind === 'vote_with_enterprises' && c.guarantor === p))
      if (s.promises.length !== before) g.log(`Lady Newcome: player ${p}'s "Vote with my enterprises" promise leaves the game`)
      break
    }
    case 'spouse_joseph_sedley': {
      if (s.chairman === p) {
        vacate(g, 'chairman', 'supply')
        s.court.push(p)
        g.log(`Joseph Sedley: player ${p} leaves the Chairmanship; the family member returns to the Court as a share`)
      }
      for (let i = 0; i < s.stock.length; i++) {
        if (s.stock[i] === p) {
          s.stock[i] = null
          g.log(`Joseph Sedley: player ${p}'s piece leaves the Stock Exchange`)
        }
      }
      break
    }
    default:
      break
  }
  if (id.startsWith('bm_scandal_')) offerScandalOnTake(g, p, id)
  if (offending(s, p).length > 0) {
    interrupt(g, 'cards_force_trade', p, `Player ${p}: trade (negotiate now) or discard what your new spouse forbids`, { spouse: id })
  }
}

/** If any forced-trade pending is satisfied (e.g. after a transfer), clear it and resume what it displaced. */
export function settleForcedTrades(g: Game): void {
  const pd = g.s.pending
  if (pd && pd.kind === 'cards_force_trade' && offending(g.s, pd.player!).length === 0) {
    g.s.pending = null
    resumeStash(g)
  }
}

function offerScandalOnTake(g: Game, p: PlayerId, id: string): void {
  const targets = scandalOffices(g.s, id)
  if (targets.length === 0) return
  interrupt(g, 'cards_scandal_take', p, `Player ${p}: play ${id === 'bm_scandal_in_india' ? 'Scandal in India' : 'Scandal on Leadenhall Street'} now (taken from the display) or keep it`, { card: id })
}
/** Offices that may be targeted by a scandal card. */
export function scandalOffices(s: GameState, id: string): OfficeId[] {
  const out: OfficeId[] = []
  for (const [o, off] of Object.entries(s.offices) as [OfficeId, GameState['offices'][OfficeId]][]) {
    if (off.holder === null || !off.inPlay) continue
    const india = o.startsWith('president_') || o.startsWith('governor_')
    if (id === 'bm_scandal_in_india' ? india : !india) out.push(o)
  }
  return out
}

export const prestigeHandlers: Record<string, PendingHandler> = {
  cards_force_trade: {
    options(g, p) {
      const who = p.player!
      const out: Action[] = []
      const items = offending(g.s, who)
      for (const it of items) {
        if (it.kind === 'share') out.push({ type: 'force_discard', player: who, item: 'share', immature: !!it.immature })
        else out.push({ type: 'force_discard', player: who, item: it.kind, id: it.id })
      }
      if (items.length === 0) out.push({ type: 'force_trade_done', player: who })
      return out
    },
    apply(g, p, a) {
      const who = p.player!
      const items = offending(g.s, who)
      if (a.type === 'force_trade_done') {
        assert(items.length === 0, 'you must still trade or discard forbidden items')
        resumeStash(g)
        return
      }
      assert(a.type === 'force_discard', 'expected force_discard')
      if (a.item === 'share') {
        assert(items.some((i) => i.kind === 'share' && !!i.immature === !!a.immature), 'no such share')
        removeShare(g, who, !!a.immature)
      } else if (a.item === 'blackmail') {
        assert(items.some((i) => i.kind === 'blackmail' && i.id === a.id), 'not a forbidden blackmail card')
        discardBlackmail(g, who, a.id)
      } else if (a.item === 'workshop' || a.item === 'shipyard') {
        assert(items.some((i) => i.kind === a.item && i.id === a.id), 'not a forbidden enterprise')
        discardEnterprise(g, a.id)
      } else illegal('unknown item')
      if (offending(g.s, who).length > 0) g.pend('cards_force_trade', who, p.prompt, p.data)
      else resumeStash(g)
    },
  },
  cards_scandal_take: {
    options(g, p) {
      const who = p.player!
      const id = (p.data as { card: string }).card
      const out: Action[] = [{ type: 'keep_card', player: who }]
      for (const office of scandalOffices(g.s, id)) out.push({ type: 'play_scandal', player: who, office })
      return out
    },
    apply(g, p, a) {
      const who = p.player!
      const id = (p.data as { card: string }).card
      if (a.type === 'keep_card') {
        resumeStash(g)
        return
      }
      assert(a.type === 'play_scandal', 'expected play_scandal or keep_card')
      assert(scandalOffices(g.s, id).includes(a.office), 'illegal scandal target')
      playBlackmail(g, who, id, { office: a.office }, { kind: 'take' })
      resumeStash(g)
    },
  },
}

// ───────────────────────────── enterprise powers ─────────────────────────────
function owners(g: Game, id: string): PlayerId | null {
  return g.s.enterprises[id]?.owner ?? null
}
/** Foundry: "each time any player purchases a workshop or a regiment is added to an Army, you take £1". */
function foundry(g: Game, why: string): void {
  const o = owners(g, 'ent_foundry')
  if (o === null) return
  gain(g, o, 1)
  g.log(`Foundry: player ${o} takes £1 (${why})`)
}
/** Call right after a player bought a workshop (family action, firms, ...). */
export function onWorkshopBought(g: Game, _buyer: PlayerId): void {
  foundry(g, 'workshop purchased')
}
/** Call each time a regiment is added to an Army (n regiments). */
export function onRegimentAdded(g: Game, n = 1): void {
  for (let i = 0; i < n; i++) foundry(g, 'regiment added')
}
/** Shipbuilders: "whenever the Manager of Shipping buys an extra ship or Company ship, take £1 for each". */
export function onShipBought(g: Game, n = 1): void {
  const o = owners(g, 'ent_shipbuilders')
  if (o === null || n <= 0) return
  gain(g, o, n)
  g.log(`Shipbuilders: player ${o} takes £${n}`)
}
/** Stock Broker: owner (or a player the owner permitted this turn) treats every Stock Exchange space as £1. */
export function brokerAllows(s: GameState, p: PlayerId): boolean {
  const o = s.enterprises['ent_stock_broker']?.owner
  if (o === null || o === undefined) return false
  if (o === p) return true
  const b = cs(s).broker
  return !!b && b.turn === s.turn && b.owner === o && b.players.includes(p) // permission belongs to the player who granted it (a new owner of the card has not granted it)
}
