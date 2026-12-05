// Structural invariants checked by tests and the fuzz harness after every action.
import { ALLIANCES, BLACKMAIL, EVENT_TILES, LAW_IDS, LIMITS, OFFICE_DEFS, ORDER_IDS, PRESTIGE, REGION_DEFS, SCENARIOS } from './data/index.js'
import { pieceCap, piecesOnBoard, totalShares } from './mech/basic.js'
import { totalTowerLevels } from './mech/world.js'
import { checkCrownInvariants } from './crown/invariants.js'
import type { GameState } from './types.js'
import { REGIONS } from './types.js'

/**
 * `strict` (used by the fuzz harness and the property tests) adds the whole-world conservation / accounting checks of
 * checkStructuralInvariants(): every card in exactly one place, supplies, ships, offices, armies, shares, deck sizes, promises.
 * Unit tests that hand-build a state (clearing decks, moving cards by hand) call the lenient default.
 */
export function checkInvariants(s: GameState, strict = false): string[] {
  const errs: string[] = []
  for (const p of s.players) {
    const on = piecesOnBoard(s, p.id)
    if (on > pieceCap(s, p.id)) errs.push(`player ${p.id} has ${on} family pieces on board`)
    if (!Number.isFinite(p.cash) || p.cash < 0) errs.push(`player ${p.id} cash ${p.cash}`)
    if (!Number.isFinite(p.vp)) errs.push(`player ${p.id} vp ${p.vp}`)
  }
  if (totalTowerLevels(s) > LIMITS.towerLevels) errs.push('too many tower levels')
  for (const r of REGIONS) {
    const rg = s.regions[r]
    if (rg.tower < 0) errs.push(`${r} negative tower`)
    if (rg.controlled && rg.tower > 0) errs.push(`${r} controlled with tower`)
    if (rg.unrest < 0) errs.push(`${r} negative unrest`)
  }
  for (const [id, o] of Object.entries(s.orders)) {
    if (o.closed && (o.writer !== null || o.filled)) errs.push(`order ${id} is closed but holds a writer/filled token`)
  }
  for (const r of REGIONS) if (s.regions[r].controlled && s.regions[r].presidency === null) errs.push(`${r} controlled without a Presidency`)
  for (const [o, off] of Object.entries(s.offices)) {
    if (off.holder !== null && !off.inPlay) errs.push(`${o} held but not in play`)
    if (off.treasury < 0) errs.push(`${o} negative treasury`)
  }
  // events: empires and the Elephant (append-only)
  for (const r of REGIONS) {
    const f = s.regions[r].flag
    if (f && f.kind === 'dominated') {
      const cf = s.regions[f.capital].flag
      if (!cf || cf.kind !== 'capital' || cf.color !== f.color) errs.push(`${r} dominated by ${f.capital} which is not a matching capital`)
    }
  }
  if (s.elephant.facing !== null && !REGION_DEFS[s.elephant.region].neighborsClockwise.includes(s.elephant.facing)) errs.push('elephant faces a non-neighbour')
  if (s.company.balance < 0) errs.push('negative balance')
  if (s.company.standing < 0 || s.company.standing > 7) errs.push('standing out of range')
  if (s.company.debt < 0 || s.company.debt > 8) errs.push('debt out of range')
  if (s.chairman !== null && s.offices.chairman.holder !== s.chairman) errs.push('chairman mismatch')
  if (s.chairmanShare && s.chairman === null) errs.push('chairman share without chairman')
  if (totalShares(s) < 0) errs.push('shares')
  const owned = Object.values(s.enterprises).filter((e) => e.owner !== null).length
  if (owned > 22 + 20 + 16 + 20) errs.push('too many enterprises owned')
  // ops-core: Extra/Company ship tokens are a shared pool of 14 (rules p4)
  {
    let tok = s.offices.superintendent_china.ships
    for (const z of ['W', 'S', 'E'] as const) tok += s.extraShips[z] + s.companyShips[z]
    for (const r of REGIONS) if (s.regions[r].buildingShip) tok++
    if (tok > LIMITS.extraShips) errs.push(`${tok} extra/company ship tokens in play (max ${LIMITS.extraShips})`)
  }
  errs.push(...checkCrownInvariants(s))
  errs.push(...checkFinalInvariants(s))
  errs.push(...checkParliamentInvariants(s))
  if (strict && !(s.phase === 'setup' && (s.ext.crownSetup || s.ext.draft))) errs.push(...checkStructuralInvariants(s)) // cards are not placed yet while the setup cards are being chosen
  // firms (Deregulation)
  for (const pl of s.players) {
    const f = pl.firm
    if (!f) continue
    if (f.manager !== pl.id) errs.push(`firm of ${pl.id} has manager ${f.manager}`)
    if (f.shares.length < 1 || f.shares.length > 10) errs.push(`firm ${pl.id} has ${f.shares.length} shares`)
    if (f.valueIndex < 0 || f.valueIndex > 9) errs.push(`firm ${pl.id} value index ${f.valueIndex}`)
    if (f.shares.some((o) => !s.players[o])) errs.push(`firm ${pl.id} has a share owned by a non-player`)
    if (f.dividend !== null && (!Number.isInteger(f.dividend) || f.dividend < 0)) errs.push(`firm ${pl.id} dividend marker ${f.dividend}`)
    if (f.strategy && f.strategy.kind === 'sail' && (!Number.isInteger(f.strategy.bid) || f.strategy.bid < 0 || !['W', 'S', 'E'].includes(f.strategy.zone))) errs.push(`firm ${pl.id} bad strategy`)
    if (f.tradeInitiative !== null && !Number.isInteger(f.tradeInitiative)) errs.push(`firm ${pl.id} bad initiative`)
    if (f.london < 0 || f.india < 0 || !Number.isInteger(f.london) || !Number.isInteger(f.india)) errs.push(`firm ${pl.id} treasury ${f.london}/${f.india}`)
  }
  for (const [n, sh] of Object.entries(s.ships)) {
    if (typeof sh.location === 'string' && sh.location.startsWith('firm:')) {
      const m = Number(sh.location.slice(5))
      if (!s.players[m]?.firm) errs.push(`ship ${n} sits on the charter of non-firm ${m}`)
    }
  }
  return errs
}

/** Final Scoring invariant (econ): a finished game names a winner. */
export function checkFinalInvariants(s: GameState): string[] {
  return s.phase === 'over' && (!s.winner || s.winner.length === 0) ? ['game over without a winner'] : []
}

/** Parliament invariants: each law card is in exactly one place; the dial is on the board; no vote state outside Parliament. */
export function checkParliamentInvariants(s: GameState): string[] {
  const errs: string[] = []
  const seen = new Map<string, string>()
  const note = (id: string, where: string) => {
    if (seen.has(id)) errs.push(`law ${id} is both in ${seen.get(id)} and ${where}`)
    else seen.set(id, where)
  }
  for (const id of s.parliament.lawDeck) note(id, 'deck')
  for (const id of s.parliament.lawDiscard) note(id, 'discard')
  for (const id of s.company.passedLaws) note(id, 'passed laws')
  const pl = s.parliament
  if (!Number.isInteger(pl.dial) || pl.dial < 0 || pl.dial > 13) errs.push(`policy dial ${pl.dial}`)
  if (!s.players[pl.pm]) errs.push(`Prime Minister ${pl.pm} is not a player`)
  if (pl.current && s.phase !== 'parliament' && s.phase !== 'special_session' && s.phase !== 'operation') errs.push('a law is before Parliament outside Parliament')
  if (pl.current && !Number.isFinite(pl.current.support)) errs.push('law support not finite')
  if (s.phase !== 'parliament' && s.phase !== 'special_session' && s.players.some((p) => p.votedCards.length > 0)) errs.push('cards still rotated after the vote')
  // cards: no blackmail card is held twice; displaced decisions need a pending decision; promise cards stay at 5 per guarantor (≤5 with Lady Newcome)
  {
    const where = new Map<string, string>()
    const place = (id: string, w: string) => {
      if (where.has(id)) errs.push(`card ${id} is both in ${where.get(id)} and ${w}`)
      else where.set(id, w)
    }
    for (const pl2 of s.players) {
      for (const b of pl2.blackmail) place(b.id, `player ${pl2.id}`)
    }
    const st = s.ext.cards as { stash?: unknown[] } | undefined
    if (st && st.stash && st.stash.length > 0 && !s.pending) errs.push('a displaced decision was not restored')
    for (const pl2 of s.players) if (s.promises.filter((c) => c.guarantor === pl2.id).length > 5) errs.push(`player ${pl2.id} guarantees more than 5 promises`)
    if (new Set(s.promises.map((c) => c.id)).size !== s.promises.length) errs.push('duplicate promise card')
  }
  return errs
}

const isPlayer = (s: GameState, p: unknown): boolean => Number.isInteger(p) && (p as number) >= 0 && (p as number) < s.players.length

/**
 * Integration-level structural invariants (robustness pass): card conservation, enterprise/ship/office/army/share accounting,
 * deck sizes and promise cards. Each message names the offending object so a fuzz failure is directly debuggable.
 */
export function checkStructuralInvariants(s: GameState): string[] {
  const errs: string[] = []
  const nP = s.players.length

  // ── card conservation: every prestige and blackmail card id is in exactly one place ──
  {
    const where = new Map<string, string>()
    const place = (id: string, w: string) => {
      if (where.has(id)) errs.push(`card ${id} is both in ${where.get(id)} and ${w}`)
      else where.set(id, w)
    }
    s.prestigeDeck.forEach((id) => place(id, 'prestige deck'))
    s.prestigeDiscard.forEach((id) => place(id, 'prestige discard'))
    s.londonDisplay.forEach((id) => place(id, 'London display'))
    for (const pl of s.players) {
      pl.blackmail.forEach((b) => place(b.id, `player ${pl.id}'s blackmail`))
      pl.spouses.forEach((id) => place(id, `player ${pl.id}'s spouses`))
    }
    for (const e of Object.values(s.enterprises)) if (e.kind === 'prestige' && e.owner !== null) place(e.id, `player ${e.owner}'s enterprises`)
    // a blackmail card being played while a "Man on the Inside" cancel window is open travels in the pending decision (or its stash)
    const stash = (s.ext.cards as { stash?: { kind: string; data: { id?: string } }[] } | undefined)?.stash ?? []
    for (const pd of [s.pending, ...stash]) if (pd && pd.kind === 'cards_cancel_offer' && typeof pd.data.id === 'string') place(pd.data.id, 'an open cancel window')
    for (const id of [...Object.keys(PRESTIGE), ...Object.keys(BLACKMAIL)]) if (!where.has(id)) errs.push(`card ${id} is nowhere`)
    for (const id of where.keys()) if (!PRESTIGE[id] && !BLACKMAIL[id]) errs.push(`unknown prestige/blackmail card ${id}`)
    for (const pl of s.players) for (const sp of pl.spouses) if (PRESTIGE[sp]?.kind !== 'spouse') errs.push(`${sp} is held as a spouse by player ${pl.id} but is not a spouse card`)
  }

  // ── law cards: at most one place each, and none lost (removed/deregulation cards excepted) ──
  {
    const where = new Map<string, string>()
    const place = (id: string, w: string) => {
      if (where.has(id)) errs.push(`law ${id} is both in ${where.get(id)} and ${w}`)
      else where.set(id, w)
    }
    s.parliament.lawDeck.forEach((id) => place(id, 'law deck'))
    s.parliament.lawDiscard.forEach((id) => place(id, 'law discard'))
    s.company.passedLaws.forEach((id) => place(id, 'passed laws'))
    // While Parliament is sitting, the PM's drawn/rejected laws live in ctx and the law being voted on is `current` / ctx.law; the
    // law under vote may also already be in passedLaws or the discard (it moves there before `current` is cleared), so those two only count as "somewhere".
    const held = new Set<string>()
    if (s.parliament.current) held.add(s.parliament.current.lawId)
    if (s.phase === 'parliament' || s.phase === 'special_session') {
      const c = s.ctx as { drawn?: string[]; rejected?: string[]; law?: string }
      for (const id of c.drawn ?? []) place(id, 'the PM hand')
      for (const id of c.rejected ?? []) place(id, 'the rejected laws')
      if (typeof c.law === 'string') held.add(c.law)
      if ((s.ctx as { oldIdeas?: boolean }).oldIdeas) held.add('law_old_ideas_made_new') // the card itself is shuffled back at the end of the turn
    }
    for (const id of held) if (!where.has(id)) where.set(id, 'the vote')
    const sc = SCENARIOS[s.config.scenario]
    const exempt = new Set<string>([...(sc?.removedLaws ?? []), 'law_deregulation'])
    for (const id of LAW_IDS) if (!where.has(id) && !exempt.has(id)) errs.push(`law ${id} is nowhere`)
    for (const id of where.keys()) if (!LAW_IDS.includes(id)) errs.push(`unknown law ${id}`)
  }

  // ── enterprises: owners valid; supplies hold exactly the unowned, un-orphaned cards ──
  {
    const supplies: [string, string[], string][] = [['shipyard', s.shipyardSupply, 'shipyard'], ['workshop', s.workshopSupply, 'workshop'], ['luxury', s.luxurySupply, 'luxury']]
    const inSupply = new Set<string>()
    for (const [name, list, kind] of supplies) {
      for (const id of list) {
        const e = s.enterprises[id]
        if (!e) errs.push(`${name} supply holds unknown ${id}`)
        else {
          if (e.kind !== kind) errs.push(`${id} (${e.kind}) sits in the ${name} supply`)
          if (e.owner !== null) errs.push(`${id} is owned by ${e.owner} but also in the ${name} supply`)
          // (orphaned shipyards deliberately sit in the supply; family.nextShipyard skips them while their ship sails)
          if (name === 'shipyard' && e.ship && s.ships[e.ship] && s.ships[e.ship]!.location !== 'yard' && !e.orphaned) errs.push(`${id} is in the supply, its ship sails, but it is not marked orphaned`)
        }
        if (inSupply.has(id)) errs.push(`${id} appears twice in supplies`)
        inSupply.add(id)
      }
    }
    for (const e of Object.values(s.enterprises)) {
      if (e.owner !== null && !isPlayer(s, e.owner)) errs.push(`enterprise ${e.id} owned by non-player ${e.owner}`)
      if (e.kind !== 'prestige' && e.owner === null && !e.orphaned && !inSupply.has(e.id)) errs.push(`unowned ${e.kind} ${e.id} is in no supply`)
      if (e.invested && (e.kind !== 'workshop' || e.owner === null)) errs.push(`${e.id} is invested but is not an owned workshop`)
      if (e.orphaned && (e.kind !== 'shipyard' || e.owner !== null)) errs.push(`${e.id} is orphaned but is not an unowned shipyard`)
      if (e.kind === 'shipyard' && (!e.ship || !s.ships[e.ship])) errs.push(`shipyard ${e.id} has no ship token`)
    }
  }

  // ── ships: one location each; shipyard owner / ship consistency ──
  {
    const valid = (l: string) => l === 'yard' || l === 'W' || l === 'S' || l === 'E' || l === 'china' || /^firm:\d+$/.test(l)
    for (const [name, sh] of Object.entries(s.ships)) {
      if (!valid(sh.location)) errs.push(`ship ${name} has bad location ${sh.location}`)
      const yard = Object.values(s.enterprises).filter((e) => e.kind === 'shipyard' && e.ship === name)
      if (yard.length !== 1) {
        errs.push(`ship ${name} has ${yard.length} shipyards`)
        continue
      }
      const y = yard[0]!
      if (sh.location === 'yard' && y.owner === null && !s.shipyardSupply.includes(y.id)) errs.push(`ship ${name} is in an unowned shipyard that is not in the supply`)
      if (sh.location !== 'yard' && y.owner === null && !y.orphaned) errs.push(`ship ${name} sails (${sh.location}) from an unowned, non-orphaned shipyard`)
    }
  }

  // ── offices ──
  {
    const gg = s.offices.governor_general
    const dot = s.offices.director_of_trade
    if (gg.inPlay && dot.inPlay) errs.push('Governor General and Director of Trade are both in play')
    if (!gg.inPlay && !dot.inPlay) errs.push('neither Governor General nor Director of Trade is in play')
    if (gg.holder !== null && dot.holder !== null) errs.push('Governor General and Director of Trade are both held')
    for (const o of ['chairman', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal'] as const)
      if (!s.offices[o].inPlay) errs.push(`${o} is not in play`)
    for (const [id, off] of Object.entries(s.offices) as [keyof GameState['offices'], GameState['offices'][keyof GameState['offices']]][]) {
      const def = OFFICE_DEFS[id]
      if (off.holder !== null && !isPlayer(s, off.holder)) errs.push(`${id} held by non-player ${off.holder}`)
      if (off.fatigue < 0 || !Number.isInteger(off.fatigue)) errs.push(`${id} fatigue ${off.fatigue}`)
      if (off.ships < 0 || !Number.isInteger(off.ships) || (off.ships > 0 && id !== 'superintendent_china')) errs.push(`${id} ships ${off.ships}`)
      if (!def.hasTreasury && off.treasury !== 0) errs.push(`${id} has a treasury (${off.treasury}) but no treasury box`)
      if (!Number.isInteger(off.treasury)) errs.push(`${id} treasury ${off.treasury}`)
      if (def.kind === 'governor' && off.inPlay) {
        if (gg.inPlay) errs.push(`${id} in play although a Governor General exists`)
        else if (!s.regions[def.region!].controlled) errs.push(`${id} in play but ${def.region} is not Company-controlled`)
      }
    }
  }

  // ── armies, commanders, writers, orders ──
  {
    let regiments = 0
    const seenAlliances = new Set<string>()
    for (const [pres, a] of Object.entries(s.armies)) {
      if (a.commander !== null && !isPlayer(s, a.commander)) errs.push(`${pres} commander ${a.commander} is not a player`)
      for (const pc of a.pieces) {
        if (pc.kind === 'regiment') regiments++
        else if (pc.kind === 'officer') {
          if (!isPlayer(s, pc.owner)) errs.push(`${pres} officer owned by non-player ${pc.owner}`)
        } else {
          const al = ALLIANCES.find((x) => x.id === pc.id)
          if (!al) errs.push(`${pres} holds unknown alliance ${pc.id}`)
          else if (al.army !== pres) errs.push(`alliance ${pc.id} sits in the ${pres} army`)
          if (seenAlliances.has(pc.id)) errs.push(`alliance ${pc.id} appears twice`)
          seenAlliances.add(pc.id)
        }
      }
    }
    // (regiments may exceed the 20 printed pieces: proxies are allowed, rules p6)
    for (const al of ALLIANCES) if (!seenAlliances.has(al.id)) errs.push(`alliance ${al.id} is in no army`)
    for (const [pres, w] of Object.entries(s.writers)) for (const p of w) if (!isPlayer(s, p)) errs.push(`${pres} writer box holds non-player ${p}`)
    for (const l of [s.officersInTraining, s.pensioners, s.debtorsPrison, s.court, s.immatureShares]) for (const p of l) if (!isPlayer(s, p)) errs.push(`non-player ${p} holds a family piece`)
    for (const pz of s.prizes) for (const p of pz) if (!isPlayer(s, p)) errs.push(`non-player ${p} on a prize`)
    for (const x of s.stock) if (x !== null && !isPlayer(s, x)) errs.push(`non-player ${x} on the Stock Exchange`)
    const known = new Set<string>(ORDER_IDS)
    for (const id of Object.keys(s.orders)) if (!known.has(id)) errs.push(`unknown order ${id}`)
    for (const id of ORDER_IDS) if (!s.orders[id]) errs.push(`order ${id} missing`)
    for (const [id, o] of Object.entries(s.orders)) {
      if (o.writer && (!isPlayer(s, o.writer.player) || !(o.writer.presidency in s.writers))) errs.push(`order ${id} has a bad writer ${JSON.stringify(o.writer)}`)
    }
  }

  // ── Court / Chairman share accounting ──
  {
    if (s.chairman !== null && !s.chairmanShare) errs.push('there is a Chairman but no share in the Chairman slot')
    if (s.chairmanShare && s.chairman !== s.offices.chairman.holder) errs.push('Chairman slot holder differs from the Chairman office')
    const have = new Map<number, number>()
    for (const p of s.court) have.set(p, (have.get(p) ?? 0) + 1)
    const imm = new Map<number, number>()
    for (const p of s.immatureShares) imm.set(p, (imm.get(p) ?? 0) + 1)
    for (const [p, n] of imm) if (n > (have.get(p) ?? 0)) errs.push(`player ${p} has ${n} immature shares but only ${have.get(p) ?? 0} Court shares`)
  }

  // ── deck sizes ──
  {
    const ids = [...s.events.stack, ...s.events.discard]
    const cur = s.phase === 'events' ? ((s.ctx as { tile?: { id: string } | null }).tile ?? null) : null
    if (cur && EVENT_TILES[cur.id]?.type !== 'shuffle') ids.push(cur.id)
    if (ids.length !== 20) errs.push(`events: ${ids.length} tiles across stack/discard/current (expected 20)`)
    if (new Set(ids).size !== ids.length) errs.push('events: a tile is in two places')
    if (ids.some((id) => !EVENT_TILES[id])) errs.push('events: unknown tile id')
  }

  // ── promise cards: 5 per guarantor (only Lady Newcome's "vote with my enterprises" card may have left the game) ──
  {
    let missing = 0
    for (let p = 0; p < nP; p++) {
      if (s.players[p]!.isCrown) continue // the Crown has no promise cards
      const mine = s.promises.filter((c) => c.guarantor === p)
      missing += 5 - mine.length
      if (mine.length > 5) errs.push(`player ${p} guarantees ${mine.length} promises`)
      if (new Set(mine.map((c) => c.kind)).size !== mine.length) errs.push(`player ${p} has two promises of one kind`)
    }
    missing -= s.crown?.removedPromises ?? 0 // easy mode favor: 'remove a promise card from the game'
    if (missing > 1) errs.push(`${missing} promise cards left the game (at most 1, Lady Newcome's)`)
    for (const c of s.promises) if (!isPlayer(s, c.holder) || !isPlayer(s, c.guarantor)) errs.push(`promise ${c.id} has a bad holder/guarantor`)
  }
  return errs
}
