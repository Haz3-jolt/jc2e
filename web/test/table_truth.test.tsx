// table_truth: the board never lies. Plays bot games (all scenarios / seat counts / Crown / draft) with the real engine and, at many steps, renders every layer of the
// table (what TableShell mounts) with renderToString, reads the pieces back out of the html (test/table_truth_dom.ts) and asserts that EVERY quantity in the
// GameState has its piece on the right printed anchor of boardLayout.ts: the Company's pawns, VP discs, Power tokens, office holders and treasuries, writers, officers,
// army pieces by exhausted flag, prizes, Stock / Court / Chairman shares, Pensioners, Debtors' Prison, region towers / flags / unrest / control / loot, every order,
// ships per zone, the Elephant and the London display. The expectations are derived from the state and from boardLayout anchors only (not from the layers' own planners).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { beforeEach, describe, expect, it } from 'vitest'
import { chooseAction, makeRng } from '../../engine/src/bot.js'
import { ALLIANCE_BY_ID, BLACKMAIL, EVENT_TILES, LAWS, ORDER_LINKS, REGION_DEFS } from '../../engine/src/data/index.js'
import { apply, isOver, legalActions, newGame } from '../../engine/src/engine.js'
import type { GameConfig, GameState, OfficeId, PlayerId, Presidency, RegionId } from '../../engine/src/types.js'
import { PRESIDENCIES, REGIONS } from '../../engine/src/types.js'
import * as L from '../src/boardLayout.js'
import { LAYERS } from '../src/components/table/layers/index.js'
import { holderSize } from '../src/components/table/layers/offices_geom.js'
import { spaceLabel } from '../src/components/DialWheel.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { Parliament } from '../src/components/table/Tray.js'
import { asset, cardKey, setManifest } from '../src/lib/assets.js'
import { assignFamilies, coinsFor } from '../src/lib/families.js'
import { FAMILY_COLORS, FLAG_METALS } from '../src/lib/familyColors.js'
import { stormZones } from '../src/lib/mapState.js'
import { loadState } from '../src/session.js'
import { ui } from '../src/ui.js'
import { piecesOf, type Piece } from './table_truth_dom.js'

const root = join(import.meta.dirname, '..')
if (existsSync(join(root, 'assets/manifest.json'))) setManifest(JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')))
beforeEach(() => { ui.set({ boardTargets: {}, modal: null }) })

// ───────────────────────────── helpers ─────────────────────────────
type Pt = readonly [number, number]
type Layers = Record<string, Piece[]>
const TOL = 0.75
const dist = (p: Piece, q: Pt): number => Math.hypot(p.x - q[0], p.y - q[1])
const near = (p: Piece, q: Pt, tol = TOL): boolean => dist(p, q) <= tol
const inRect = (p: { x: number; y: number }, r: L.Rect, pad = 0): boolean => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad
const count = <T,>(xs: readonly T[], f: (x: T) => boolean): number => xs.reduce((n, x) => n + (f(x) ? 1 : 0), 0)
const tally = <T extends string | number>(xs: readonly T[]): Map<T, number> => { const m = new Map<T, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m }
const sameMap = <T,>(a: Map<T, number>, b: Map<T, number>): boolean => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v)
const fmtMap = (m: Map<unknown, number>): string => `{${[...m].map(([k, v]) => `${String(k)}:${v}`).join(', ')}}`

const isFam = (p: Piece): boolean => p.roles.some((r) => /\bpc-fam\b/.test(r.cls))
const famBg = (p: Piece): string => p.roles.find((r) => /\bpc-fam\b/.test(r.cls))?.bg ?? ''
const isPawn = (p: Piece, color: string): boolean => p.roles.some((r) => /\bpc-pawn\b/.test(r.cls) && r.label === `${color} pawn`)
const isCube = (p: Piece, what: string): boolean => p.roles.some((r) => /\bpc-cube\b/.test(r.cls) && r.label.includes(what))
const ownerBg = (s: GameState, o: PlayerId): string => {
  const f = assignFamilies(s)[o]!
  return FAMILY_COLORS[f.id as keyof typeof FAMILY_COLORS].bg
}
const ownerName = (s: GameState, o: PlayerId): string => assignFamilies(s)[o]!.name
const bgTally = (s: GameState, owners: readonly PlayerId[]): Map<string, number> => tally(owners.map((o) => ownerBg(s, o)))
const inkTexts = (ps: Piece[]): string[] => ps.filter((p) => p.cls.includes('t-ink')).map((p) => p.text)
const artFile = (key: string): string => { const a = asset(key); return a ? `/assets/${a.file}` : `MISSING(${key})` }
const coinValue = (p: Piece): number => { const m = /£(\d+) coin/.exec(p.imgs[0]?.alt ?? ''); return m ? Number(m[1]) : 0 }
const isCoin = (p: Piece): boolean => p.imgs.length === 1 && /£\d+ coin/.test(p.imgs[0]!.alt)

/** A pile that spills over the printed slots shows "+n" / "×n" ink on the last slot (a number the player can read). */
const hasCountInk = (ps: Piece[], near_: Pt, n: number, rad = 40): boolean => ps.some((p) => p.cls.includes('t-ink') && dist(p, near_) <= rad && new RegExp(`(^|\\D)${n}($|\\D)`).test(p.text))

// ───────────────────────────── rendering ─────────────────────────────
function renderLayers(s: GameState, cfg: GameConfig): Layers {
  loadState(s, cfg)
  const out: Layers = {}
  for (const { id, C } of LAYERS) out[id] = piecesOf(renderToString(<C />))
  return out
}

// ───────────────────────────── checks: each returns a list of "category: what" strings ─────────────────────────────
const TRACK_PHASE: Partial<Record<GameState['phase'], L.PhaseId>> = {
  special_session: 'london_season', london: 'london_season', family: 'family', firms: 'firms', hiring: 'hiring', upkeep: 'upkeep_refresh', parliament: 'parliament_meets', events: 'events_in_india', revenue: 'revenue', bonuses: 'bonuses',
}
const OP_ORDER: L.PhaseId[] = ['chairman', 'director_of_trade', 'manager_of_shipping', 'military_affairs', 'crown_bombay', 'crown_madras', 'crown_bengal', 'china']

export function checkTracks(s: GameState, ps: Piece[]): string[] {
  const errs: string[] = []
  const co = s.company
  const want: { color: string; at: Pt; what: string }[] = [
    { color: 'red', at: L.standing[co.standing]!, what: `standing ${co.standing}` },
    { color: 'red', at: L.debt[co.debt]!, what: `debt ${co.debt}` },
    { color: 'red', at: L.balance[Math.min(co.balance, 40)]!, what: `balance ${co.balance}` },
    { color: 'black', at: L.turn[s.turn]!, what: `turn ${s.turn}` },
  ]
  if (s.parliament.current) want.push({ color: 'black', at: L.votes[Math.max(-10, Math.min(10, s.parliament.current.support))]!, what: `support ${s.parliament.current.support}` })
  const ph = s.phase === 'operation' ? OP_ORDER[(s.ctx.idx as number) ?? 0] : TRACK_PHASE[s.phase]
  if (ph) want.push({ color: 'silver', at: L.phase[ph], what: `phase ${s.phase}` })
  const pawns = ps.filter((p) => p.pcs.includes('pc-pawn'))
  const used = new Set<Piece>()
  for (const w of want) {
    const hit = pawns.find((p) => !used.has(p) && isPawn(p, w.color) && near(p, w.at))
    if (hit) used.add(hit)
    else errs.push(`tracks/pawn: no ${w.color} pawn at ${w.what} [${w.at}]; have ${pawns.map((p) => `${p.roles[0]?.label}@${p.x},${p.y}`).join(' | ')}`)
  }
  for (const p of pawns) if (!used.has(p)) errs.push(`tracks/pawn: stray ${p.roles[0]?.label} at ${p.x},${p.y} (${p.title})`)
  // a balance beyond the printed 40 squares must be readable in ink next to the pawn at the end of the track
  if (co.balance > 40 && !ps.some((p) => p.cls.includes('t-ink') && p.text.includes(String(co.balance)))) errs.push(`tracks/balance: balance £${co.balance} is past the end of the 40-square track and no number is printed`)
  return errs
}

export function checkVp(s: GameState, ps: Piece[]): string[] {
  const errs: string[] = []
  const players = s.players.filter((p) => !p.isCrown)
  const discs = ps.filter((p) => p.pcs.includes('pc-vp'))
  if (discs.length !== players.length) errs.push(`vp: ${discs.length} VP discs for ${players.length} families`)
  const space = (vp: number): { at: Pt; laps: number } => {
    if (vp < 0) return { at: L.vpNeg[Math.max(1, Math.min(3, -vp)) as 1 | 2 | 3], laps: 0 }
    if (vp <= 20) return { at: L.vp[vp]!, laps: 0 }
    const laps = Math.ceil(vp / 20) - 1 // the marker is turned to its printed "+20" side and goes round again
    return { at: L.vp[vp - 20 * laps]!, laps }
  }
  const onSpace = new Map<string, number>()
  for (const p of players) { const k = String(space(p.vp).at); onSpace.set(k, (onSpace.get(k) ?? 0) + 1) }
  for (const pl of players) {
    const mine = discs.filter((d) => d.roles[0]?.label === `${ownerName(s, pl.id)} victory point marker`)
    if (mine.length !== 1) { errs.push(`vp: ${mine.length} discs for ${pl.name}`); continue }
    const d = mine[0]!
    const sp = space(pl.vp)
    const n = onSpace.get(String(sp.at)) ?? 1
    const reach = ((n - 1) / 2) * 15 * 1.01 + TOL
    if (Math.abs(d.x - sp.at[0]) > reach || Math.abs(d.y - sp.at[1]) > reach * 0.35 + TOL) errs.push(`vp: ${pl.name} has ${pl.vp} VP, disc at ${d.x},${d.y}, space is ${sp.at} (${n} on it)`)
    const wantText = sp.laps ? `+${20 * sp.laps}` : ''
    if (d.text !== wantText) errs.push(`vp: ${pl.name} has ${pl.vp} VP: disc prints '${d.text}', should print '${wantText}'`)
  }
  return errs
}

export function checkPower(s: GameState, ps: Piece[]): string[] {
  const errs: string[] = []
  s.power.tokens.forEach((tok, pos) => {
    const want = artFile(`tokens/power_${tok}`)
    const hit = ps.filter((p) => p.imgs.some((i) => i.src === want) && near(p, L.powerTree[pos]!))
    if (hit.length !== 1) errs.push(`power: node ${pos} should carry ${tok}; found ${hit.length}`)
  })
  const nTok = count(ps, (p) => p.imgs.some((i) => i.src.includes('/tokens/power_') || /power_/.test(i.src)))
  if (nTok !== 4) errs.push(`power: ${nTok} power tokens on the tree`)
  return errs
}

/** Treasury coin total of a printed coin box: the coins lying inside it, a pile capped at 5 per denomination is completed by its printed ×n. */
function coinTotal(ps: Piece[], r0: L.Rect): number {
  // the real stacks are bigger than the printed coin art (up to 4 stacks 33-38 pt apart, 36 pt coins): look a little beyond the printed box
  const r = { x: r0.x - 14, y: r0.y - 6, w: r0.w + 28, h: r0.h + 12 }
  const coins = ps.filter((p) => isCoin(p) && inRect(p, r, 4))
  const inks = ps.filter((p) => p.cls.includes('t-ink') && inRect(p, { x: r.x - 10, y: r.y, w: r.w + 20, h: r.h + 40 }) && /^×\d+$/.test(p.text))
  const byCol = new Map<number, { v: number; n: number }>()
  for (const c of coins) { const k = Math.round(c.x * 2) / 2; const e = byCol.get(k) ?? { v: coinValue(c), n: 0 }; e.n++; byCol.set(k, e) }
  let total = 0
  for (const [x, e] of byCol) {
    // a collapsed stack carries its printed ×n just right of the top coin (within one coin width of the column)
    const ink = inks.filter((i) => i.x - x >= 0 && i.x - x < 24).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0]
    total += e.v * (ink ? Number(ink.text.slice(1)) : e.n)
  }
  return total
}

const BOX_OFFICES: { box: L.OfficeBoxId; office: (s: GameState) => OfficeId }[] = [
  { box: 'chairman', office: () => 'chairman' },
  { box: 'director_of_trade', office: (s) => (s.offices.governor_general.inPlay ? 'governor_general' : 'director_of_trade') },
  { box: 'manager_of_shipping', office: () => 'manager_of_shipping' },
  { box: 'military_affairs', office: () => 'military_affairs' },
  { box: 'president_bombay', office: () => 'president_bombay' },
  { box: 'president_madras', office: () => 'president_madras' },
  { box: 'president_bengal', office: () => 'president_bengal' },
]

export function checkOffices(s: GameState, ps: Piece[]): string[] {
  const errs: string[] = []
  const fams = ps.filter(isFam)
  const cubes = ps.filter((p) => isCube(p, 'fatigue'))
  const shown = new Set<OfficeId>()
  for (const { box, office } of BOX_OFFICES) {
    const o = office(s)
    shown.add(o)
    const st = s.offices[o]
    const b = L.offices[box]
    const exclude = [b.writers?.rect, b.officersInTraining?.rect].filter(Boolean) as L.Rect[]
    // ── holder ──
    // the holder covers its office's roundel in the red ribbon (owner, round 12); nothing else of a family stands in its printed box but writers and officers
    const holders = fams.filter((p) => near(p, b.ribbon))
    const strays = box === 'chairman' ? [] : fams.filter((p) => inRect(p, b.card) && !exclude.some((r) => inRect(p, r)))
    if (strays.length) errs.push(`offices/holder: ${strays.length} family piece(s) stand loose in the ${box} box`)
    if (st.holder === null) { if (holders.length) errs.push(`offices/holder: ${o} is vacant but ${holders.length} family piece(s) stand in its box`) }
    else if (holders.length !== 1) errs.push(`offices/holder: ${o} held by ${st.holder}, ${holders.length} pieces in its box`)
    else if (holders[0]!.roles[0] && famBg(holders[0]!) !== ownerBg(s, st.holder)) errs.push(`offices/holder: ${o} is held by ${ownerName(s, st.holder)}, piece colour ${famBg(holders[0]!)} != ${ownerBg(s, st.holder)}`)
    // ── the office card in its box (the Chairman has a marker tile instead) ──
    if (box !== 'chairman') {
      const want = artFile(`cards/office_${o}`)
      const cards = ps.filter((p) => p.kind === 'box' && p.imgs.some((i) => i.src === want) && inRect(p, b.card, 1))
      // a vacant office keeps its real card face-up on its box, faded (class of-vacant); a held one is not faded
      const should = st.inPlay
      if (should !== (cards.length === 1)) errs.push(`offices/card: ${o} card ${cards.length} in box (holder ${st.holder})`)
      else if (should && (st.holder === null) !== cards[0]!.cls.includes('of-vacant')) errs.push(`offices/card: ${o} holder ${st.holder} but the card is ${cards[0]!.cls.includes('of-vacant') ? 'faded' : 'not faded'}`)
    }
    // ── fatigue cubes ──
    const cubeRect = box === 'chairman' ? L.court.lower : b.card
    const nCubes = count(cubes, (p) => inRect(p, cubeRect))
    if (nCubes !== st.fatigue) errs.push(`offices/fatigue: ${o} has fatigue ${st.fatigue}, ${nCubes} cubes in its box`)
    // ── treasury ──
    if (b.treasury) {
      const tot = coinTotal(ps, b.treasury.rect)
      if (tot !== st.treasury) errs.push(`offices/treasury: ${o} treasury £${st.treasury}, coins on the board add up to £${tot}`)
      for (const c of ps.filter((p) => isCoin(p) && inRect(p, { x: b.treasury!.rect.x - 14, y: b.treasury!.rect.y - 6, w: b.treasury!.rect.w + 28, h: b.treasury!.rect.h + 12 }, 4))) if (Math.abs(c.x - b.treasury.spot[0]) > 60) errs.push(`offices/treasury: ${o} coin off the printed coin spot (${c.x})`)
      // the printed £N under the coins (Ink, ~30 board points = 14 px at fit zoom); an empty treasury shows a dashed box and £0
      if (st.inPlay || st.treasury > 0) {
        const nums = ps.filter((p) => p.cls.includes('t-ink') && /^£\d+$/.test(p.text) && Math.abs(p.x - b.treasury!.spot[0]) < 1 && p.y > b.treasury!.spot[1] + 20 && p.y < b.treasury!.spot[1] + 60)
        if (nums.length !== 1 || nums[0]!.text !== `£${st.treasury}`) errs.push(`offices/numeral: ${o} treasury £${st.treasury}, printed ${nums.map((n) => n.text).join(',') || 'nothing'}`)
        else if (nums[0]!.fontPx < 28) errs.push(`offices/numeral: ${o} numeral is only ${nums[0]!.fontPx} board points high`)
        const empties = ps.filter((p) => p.kind === 'box' && p.cls.includes('of-empty') && Math.abs(p.x + p.w / 2 - b.treasury!.spot[0]) < 1 && p.y < b.treasury!.spot[1] && p.y + p.h > b.treasury!.spot[1])
        if ((st.treasury === 0) !== (empties.length === 1)) errs.push(`offices/numeral: ${o} treasury £${st.treasury}, ${empties.length} empty boxes`)
        if (st.treasury > 0 && empties.length) errs.push(`offices/numeral: ${o} has coins and an empty box`)
      }
    } else if (st.treasury > 0) errs.push(`offices/treasury: ${o} has £${st.treasury} but its box has no coin spot`)
    // ── the holder covers the card's medallion (holderSize, owner round 11) and the card / Chairman tile wears a ring in the family colour ──
    if (st.holder !== null && holders.length === 1) {
      if (Math.abs(holders[0]!.roles[0]!.size - holderSize(box)) > 0.5) errs.push(`offices/holder-size: ${o} holder piece is ${holders[0]!.roles[0]!.size} board points high, not ${holderSize(box)}`)
      const faceArt = box === 'chairman' ? artFile('mats/office_chairman') : artFile(`cards/office_${o}`)
      const face = ps.filter((p) => p.kind === 'box' && p.imgs.some((i) => i.src === faceArt) && inRect(p, box === 'chairman' ? L.court.lower : b.card, 1))
      const ring = face[0] && /--of-ring:\s*([^;]+)/.exec(face[0].style)?.[1]?.trim()
      if (face.length !== 1 || !face[0]!.cls.includes('of-ringed') || ring !== ownerBg(s, st.holder)) errs.push(`offices/ring: ${o} held by ${ownerName(s, st.holder)}: ring ${ring ?? 'none'} on ${face.length} card(s)`)
    } else if (st.holder === null && ps.some((p) => p.cls.includes('of-ringed') && inRect(p, box === 'chairman' ? L.court.lower : b.card, 1))) errs.push(`offices/ring: ${o} is vacant but its card is ringed`)
  }
  // an office that is not shown anywhere must hold nothing (the Director of Trade once the Governor General exists)
  for (const o of Object.keys(s.offices) as OfficeId[]) {
    const st = s.offices[o]
    if (shown.has(o) || o === 'superintendent_china' || o.startsWith('governor_') ) continue
    if (st.inPlay && (st.holder !== null || st.treasury > 0 || st.fatigue > 0)) errs.push(`offices/hidden: ${o} is in play (holder ${st.holder}, £${st.treasury}, fatigue ${st.fatigue}) and has no box`)
  }
  if (s.offices.governor_general.inPlay && s.offices.director_of_trade.inPlay) errs.push('offices/hidden: both the Governor General and the Director of Trade are in play')
  // Governor General banner
  const gg = artFile('mats/office_governor_general')
  if (s.offices.governor_general.inPlay !== ps.some((p) => p.imgs.some((i) => i.src === gg))) errs.push('offices/gg: Governor General banner does not follow the office')

  // ── the Chairman's marker tile + share ──
  const chTile = ps.filter((p) => p.imgs.some((i) => i.src === artFile('mats/office_chairman')))
  if (chTile.length !== 1) errs.push(`offices/chairman: ${chTile.length} Chairman tiles`)
  if ((s.chairman !== null) !== s.chairmanShare) errs.push('offices/chairman: chairman vs chairmanShare differ in the state')
  if (s.chairmanShare && !fams.some((p) => near(p, L.court.chairman) && famBg(p) === ownerBg(s, s.chairman!))) errs.push(`offices/chairman: the Chairman's share of player ${s.chairman} is not in the Chairman slot`)

  // ── Superintendent in China ──
  const cn = s.offices.superintendent_china
  const cnTile = ps.filter((p) => p.imgs.some((i) => i.src === artFile('mats/office_superintendent_china')))
  if (cn.inPlay !== (cnTile.length === 1)) errs.push(`offices/china: office in play ${cn.inPlay}, ${cnTile.length} tiles`)
  const cnHolder = fams.filter((p) => inRect(p, L.china.rect))
  if (cnHolder.length !== (cn.holder !== null ? 1 : 0)) errs.push(`offices/china: holder ${cn.holder}, ${cnHolder.length} pieces on the China lane`)
  else if (cn.holder !== null && famBg(cnHolder[0]!) !== ownerBg(s, cn.holder)) errs.push('offices/china: wrong family on the China office')
  const cnShips = count(ps, (p) => p.imgs.some((i) => i.src === artFile('tokens/ship_company')) && inRect(p, L.china.rect))
  if (cnShips !== cn.ships) errs.push(`offices/china: ${cn.ships} ships in the China office, ${cnShips} drawn`)
  const cnCubes = count(cubes, (p) => inRect(p, L.china.rect))
  if (cnCubes !== cn.fatigue) errs.push(`offices/china: fatigue ${cn.fatigue}, ${cnCubes} cubes`)

  // ── Governors under their domes ──
  {
    // the red Governor overlay lies on the map in every Company-controlled region that has its Governor office (held or vacant), the Governor's piece stands on it
    const ovArt = artFile('icons/icon_governor_overlay')
    const ovs = ps.filter((p) => p.kind === 'box' && p.imgs.some((i) => i.src === ovArt))
    const inPlayGov = REGIONS.filter((r) => s.offices[`governor_${r}` as OfficeId]?.inPlay)
    if (ovs.length !== inPlayGov.length) errs.push(`offices/governor-overlay: ${inPlayGov.length} Governorships, ${ovs.length} red overlays`)
    for (const r of inPlayGov) {
      const st = s.offices[`governor_${r}` as OfficeId]
      const gp = L.GOVERNOR_POS[r]
      const ov = ovs.find((p) => Math.hypot(p.x + p.w / 2 - gp[0], p.y + p.h / 2 - gp[1]) < 40)
      if (!ov) { errs.push(`offices/governor-overlay: no red overlay under the dome of ${r}`); continue }
      const on = fams.filter((p) => inRect(p, { x: ov.x, y: ov.y, w: ov.w, h: ov.h }))
      if (on.length !== (st.holder === null ? 0 : 1)) errs.push(`offices/governor-overlay: ${r} holder ${st.holder}, ${on.length} pieces on the overlay`)
    }
  }
  for (const r of REGIONS) {
    const o = `governor_${r}` as OfficeId
    const st = s.offices[o]
    const gp = L.GOVERNOR_POS[r]
    const cards = ps.filter((p) => p.kind === 'box' && p.imgs.some((i) => i.src === artFile(`cards/office_${o}`)))
    const should = st.inPlay && st.holder !== null
    if (cards.length !== (st.inPlay ? 1 : 0)) errs.push(`offices/governor: ${o} (inPlay ${st.inPlay}, holder ${st.holder}): ${cards.length} cards`)
    else if (st.inPlay && (st.holder === null) !== cards[0]!.cls.includes('of-vacant')) errs.push(`offices/governor: ${o} holder ${st.holder} but the card is not shown as ${st.holder === null ? 'vacant' : 'held'}`)
    if (should && cards[0] && Math.hypot(cards[0].x + cards[0].w / 2 - gp[0], cards[0].y - gp[1]) > 40) errs.push(`offices/governor: ${o} card not under the dome of ${r} (${cards[0].x},${cards[0].y} vs ${gp})`)
    const rc = { x: gp[0] - 40, y: gp[1] - 14, w: 80, h: 56 }
    const hold = fams.filter((p) => inRect(p, rc))
    if (hold.length !== (should ? 1 : 0)) errs.push(`offices/governor: ${o} holder pieces ${hold.length} (holder ${st.holder})`)
    else if (should && famBg(hold[0]!) !== ownerBg(s, st.holder!)) errs.push(`offices/governor: ${o} wrong family`)
    const gc = count(cubes, (p) => inRect(p, rc))
    if (gc !== st.fatigue) errs.push(`offices/governor: ${o} fatigue ${st.fatigue}, ${gc} cubes`)
  }

  // ── offices not created yet: a face-down card back each, in the Vacant Offices box (a vacant office in play lies face-up on its own box, checked above) ──
  const unused = (Object.keys(s.offices) as OfficeId[]).filter((o) => !s.offices[o].inPlay)
  const backs = ps.filter((p) => p.kind === 'box' && p.imgs.some((i) => /\/back_office_/.test(i.src)))
  if (backs.length !== unused.length) errs.push(`offices/vacant: ${unused.length} offices not in play, ${backs.length} card backs`)
  for (const o of unused) {
    const want = artFile(`cards/back_office_${o}`)
    if (count(backs, (p) => p.imgs.some((i) => i.src === want)) !== 1) errs.push(`offices/vacant: ${o} has no card back`)
  }
  for (const b of backs) if (!inRect(b, L.vacantOffices.rect, 130)) errs.push('offices/vacant: a card back lies outside the Vacant Offices box')

  // ── writers in the Presidency boxes + officers in training ──
  for (const pres of PRESIDENCIES) {
    const box = L.offices[`president_${pres}` as L.OfficeBoxId]
    const mine = fams.filter((p) => inRect(p, box.writers!.rect, 10))
    const want = bgTally(s, s.writers[pres])
    const got = tally(mine.map(famBg))
    if (!sameMap(want, got)) errs.push(`offices/writers: ${pres} writers should be ${fmtMap(want)}, board shows ${fmtMap(got)}`)
    const slots = box.writers!.slots
    if (s.writers[pres].length > slots.length && !hasCountInk(ps, slots[slots.length - 1]!, s.writers[pres].length - slots.length + 1, 60) && !hasCountInk(ps, slots[slots.length - 1]!, s.writers[pres].length, 60)) errs.push(`offices/writers: ${pres} has ${s.writers[pres].length} writers (${slots.length} slots) and no printed count`)
  }
  {
    const box = L.offices.military_affairs.officersInTraining!
    const mine = fams.filter((p) => inRect(p, box.rect, 10))
    const want = bgTally(s, s.officersInTraining)
    const got = tally(mine.map(famBg))
    if (!sameMap(want, got)) errs.push(`offices/officers: officers in training should be ${fmtMap(want)}, board shows ${fmtMap(got)}`)
    if (s.officersInTraining.length > box.slots.length && !hasCountInk(ps, box.slots[box.slots.length - 1]!, s.officersInTraining.length - box.slots.length + 1, 60) && !hasCountInk(ps, box.slots[box.slots.length - 1]!, s.officersInTraining.length, 60)) errs.push(`offices/officers: ${s.officersInTraining.length} officers in training and no printed count`)
  }
  return errs
}

export function checkArmies(s: GameState, ps: Piece[]): string[] {
  const errs: string[] = []
  const fams = ps.filter(isFam)
  const regimentSrc = artFile('tokens/regiment')
  for (const pres of PRESIDENCIES) {
    const box = L.armies[pres]
    const a = s.armies[pres]
    const inBox = (p: Piece) => inRect(p, box.rect)
    const cmd = fams.filter((p) => inBox(p) && near(p, box.commander))
    if (cmd.length !== (a.commander !== null ? 1 : 0)) errs.push(`armies/commander: ${pres} commander ${a.commander}, ${cmd.length} pieces in the oval`)
    else if (a.commander !== null && famBg(cmd[0]!) !== ownerBg(s, a.commander)) errs.push(`armies/commander: ${pres} wrong family in the oval`)
    for (const half of ['ready', 'exhausted'] as const) {
      const rect = half === 'ready' ? box.readyRect : box.exhaustedRect
      const ex = half === 'exhausted'
      // officers: family pieces of their owner
      const offs = fams.filter((p) => inBox(p) && inRect(p, rect) && !near(p, box.commander))
      const want = bgTally(s, a.pieces.filter((pc) => pc.kind === 'officer' && pc.exhausted === ex).map((pc) => (pc as { owner: PlayerId }).owner))
      const got = tally(offs.map(famBg))
      if (!sameMap(want, got)) errs.push(`armies/officers: ${pres} ${half} officers should be ${fmtMap(want)}, board shows ${fmtMap(got)}`)
      // regiments
      const regs = ps.filter((p) => p.imgs.some((i) => i.src === regimentSrc) && inBox(p) && inRect(p, rect))
      const nReg = count(a.pieces, (pc) => pc.kind === 'regiment' && pc.exhausted === ex)
      if (regs.length !== nReg) errs.push(`armies/regiments: ${pres} ${half}: ${nReg} regiments, ${regs.length} on the board`)
      for (const r of regs) if (/\btired\b/.test(r.imgs[0]!.cls) !== ex) errs.push(`armies/regiments: ${pres} ${half} regiment drawn ${ex ? 'ready' : 'tired'}`)
      // bought local alliances stand in the ready half
      if (!ex) {
        const bought = a.pieces.filter((pc) => pc.kind === 'alliance' && !pc.exhausted).map((pc) => (pc as { id: string }).id)
        const onBoard = ps.filter((p) => inBox(p) && inRect(p, rect) && p.imgs.some((i) => /\/tokens\/alliance_/.test(i.src)))
        const wantS = tally(bought.map((id) => artFile(`tokens/alliance_${id}`)))
        const gotS = tally(onBoard.map((p) => p.imgs[0]!.src))
        if (!sameMap(wantS, gotS)) errs.push(`armies/alliances: ${pres} bought alliances should be ${fmtMap(wantS)}, board shows ${fmtMap(gotS)}`)
      }
      // overflow beyond the printed slots is counted in ink
      const slots = half === 'ready' ? box.ready : box.exhausted
      const total = (half === 'ready' ? count(a.pieces, (pc) => !pc.exhausted) : count(a.pieces, (pc) => pc.exhausted && pc.kind !== 'alliance'))
      if (total > slots.length && !ps.some((p) => p.cls.includes('t-ink') && inRect(p, rect, 30) && p.text.includes(String(total - slots.length + 1)))) errs.push(`armies/overflow: ${pres} ${half} has ${total} pieces for ${slots.length} slots and no printed count`)
    }
    // unbought / spent alliances lie side by side from the printed hexagon leftwards
    const hexed = a.pieces.filter((pc) => pc.kind === 'alliance' && pc.exhausted).map((pc) => (pc as { id: string }).id)
    const spread = (Object.keys(box.alliances).length - 1) * L.ALLIANCE_STEP
    const row = { x: box.allianceHex.x - spread, y: box.allianceHex.y, w: box.allianceHex.w + spread, h: box.allianceHex.h }
    const onHex = ps.filter((p) => inRect(p, row) && p.imgs.some((i) => /\/tokens\/alliance_/.test(i.src)))
    const wantH = tally(hexed.map((id) => artFile(`tokens/alliance_${id}`)))
    const gotH = tally(onHex.map((p) => p.imgs[0]!.src))
    if (!sameMap(wantH, gotH)) errs.push(`armies/hexagon: ${pres} unbought alliances should be ${fmtMap(wantH)}, board shows ${fmtMap(gotH)}`)
    // every alliance of the state belongs to a known token
    for (const pc of a.pieces) if (pc.kind === 'alliance' && !ALLIANCE_BY_ID[pc.id]) errs.push(`armies/alliances: unknown alliance ${pc.id}`)
    // the total number of pieces drawn in the box equals the state's
    const drawn = count(ps, (p) => inBox(p) && (isFam(p) || p.imgs.some((i) => i.src === regimentSrc || /\/tokens\/alliance_/.test(i.src))))
    const exp = a.pieces.length + (a.commander !== null ? 1 : 0)
    if (drawn !== exp) errs.push(`armies/total: ${pres}: ${exp} pieces in the state, ${drawn} drawn`)
    // two different pieces never lie on the same spot unless a printed count says so
    const pts = ps.filter((p) => inBox(p) && (isFam(p) || p.imgs.length))
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      if (Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y) < 4 && !ps.some((p) => p.cls.includes('t-ink') && inRect(p, box.rect, 30))) errs.push(`armies/hidden: ${pres} two pieces on one spot (${pts[i]!.x},${pts[i]!.y})`)
    }
  }
  return errs
}

export function checkPrizes(s: GameState, ps: Piece[]): string[] {
  const errs: string[] = []
  const fams = ps.filter(isFam)
  s.prizes.forEach((owners, i) => {
    const box = L.prizes[i]!
    if (!box) { if (owners.length) errs.push(`prizes: prize ${i} has no painting`); return }
    const mine = fams.filter((p) => inRect(p, box.rect, 6))
    const want = bgTally(s, owners)
    const got = tally(mine.map(famBg))
    if (!sameMap(want, got)) errs.push(`prizes: prize ${i + 1} should have ${fmtMap(want)}, board shows ${fmtMap(got)}`)
    if (owners.length > box.slots.length && !hasCountInk(ps, box.slots[box.slots.length - 1]!, owners.length - box.slots.length + 1, 40)) errs.push(`prizes: prize ${i + 1} has ${owners.length} pieces (${box.slots.length} slots) and no printed count`)
    mine.forEach((p) => { if (!box.slots.some((sl) => Math.hypot(sl[0] - p.x, sl[1] - p.y) < 40)) errs.push(`prizes: prize ${i + 1} piece not on a slot (${p.x},${p.y})`) })
  })
  if (s.prizes.length !== L.prizes.length) errs.push(`prizes: ${s.prizes.length} prizes in the state, ${L.prizes.length} paintings`)
  return errs
}

export function checkCourt(s: GameState, ps: Piece[]): string[] {
  const errs: string[] = []
  const fams = ps.filter(isFam)
  // Stock Exchange: one piece per occupied oval, none on an empty one
  s.stock.forEach((owner, i) => {
    const o = L.court.stock[i]!
    const here = fams.filter((p) => near(p, o.center))
    if (owner === null) { if (here.length) errs.push(`court/stock: oval ${i} is empty but has ${here.length} pieces`) }
    else if (here.length !== 1 || famBg(here[0]!) !== ownerBg(s, owner)) errs.push(`court/stock: oval ${i} (£${o.price}) should hold ${ownerName(s, owner)}, board has ${here.map(famBg).join(',') || 'nothing'}`)
  })
  // Court of Directors: slot i holds court[i] (more than 20 shares: the last slot carries "+n")
  const room = s.court.length > L.court.slots.length ? L.court.slots.length - 1 : s.court.length
  for (let i = 0; i < L.court.slots.length; i++) {
    const here = fams.filter((p) => near(p, L.court.slots[i]!))
    if (i < room) { if (here.length !== 1 || famBg(here[0]!) !== ownerBg(s, s.court[i]!)) errs.push(`court/court: slot ${i} should hold ${ownerName(s, s.court[i]!)}, board has ${here.map(famBg).join(',') || 'nothing'}`) }
    else if (here.length) errs.push(`court/court: slot ${i} should be empty, has ${here.length}`)
  }
  if (s.court.length > L.court.slots.length && !hasCountInk(ps, L.court.slots[L.court.slots.length - 1]!, s.court.length - room, 30)) errs.push(`court/court: ${s.court.length} shares and no printed overflow count`)
  // immature (this turn's) shares are dimmed, for each owner as many as the state says
  const dimmed = tally(fams.filter((p) => L.court.slots.some((sl) => near(p, sl)) && p.pcs.includes('pc-dim')).map(famBg))
  const wantDim = new Map<string, number>()
  for (const o of new Set(s.immatureShares)) {
    let left = count(s.immatureShares, (x) => x === o) // the newest shares of an owner are the last of its pieces in the Court
    for (let i = s.court.length - 1; i >= 0 && left > 0; i--) if (s.court[i] === o) { left--; if (i < room) wantDim.set(ownerBg(s, o), (wantDim.get(ownerBg(s, o)) ?? 0) + 1) }
  }
  if (!sameMap(dimmed, wantDim)) errs.push(`court/immature: dimmed shares should be ${fmtMap(wantDim)}, board shows ${fmtMap(dimmed)}`)
  // Pensioners
  {
    const slots = L.pensioners.slots
    const r = s.pensioners.length > slots.length ? slots.length - 1 : s.pensioners.length
    const mine = fams.filter((p) => inRect(p, L.pensioners.rect))
    const got = tally(mine.map(famBg))
    const want = bgTally(s, s.pensioners.slice(0, r))
    if (!sameMap(want, got)) errs.push(`court/pensioners: should be ${fmtMap(want)}, board shows ${fmtMap(got)}`)
    for (let i = 0; i < r; i++) if (!fams.some((p) => near(p, slots[i]!) && famBg(p) === ownerBg(s, s.pensioners[i]!))) errs.push(`court/pensioners: slot ${i} should hold ${ownerName(s, s.pensioners[i]!)}`)
    if (s.pensioners.length > slots.length && !hasCountInk(ps, slots[slots.length - 1]!, s.pensioners.length - r, 30)) errs.push('court/pensioners: overflow without a printed count')
  }
  // Debtors' Prison: a ruled box (our own placement) with one piece per prisoner
  {
    const prison = ps.find((p) => p.kind === 'box' && p.title === "Debtors' Prison")
    if (!prison) errs.push("court/prison: no Debtors' Prison box")
    else {
      const mine = fams.filter((p) => inRect(p, { x: prison.x, y: prison.y, w: prison.w, h: prison.h }))
      const cap = 14
      const r = s.debtorsPrison.length > cap ? cap - 1 : s.debtorsPrison.length
      const want = bgTally(s, s.debtorsPrison.slice(0, r))
      const got = tally(mine.map(famBg))
      if (!sameMap(want, got)) errs.push(`court/prison: should be ${fmtMap(want)}, board shows ${fmtMap(got)}`)
      if (s.debtorsPrison.length > cap && !inkTexts(ps).some((t) => t.includes(String(s.debtorsPrison.length - r)))) errs.push('court/prison: overflow without a printed count')
    }
  }
  // no family piece anywhere in this layer that is not accounted for above
  const accounted = s.stock.filter((x) => x !== null).length + room + Math.min(s.pensioners.length, L.pensioners.slots.length - (s.pensioners.length > L.pensioners.slots.length ? 1 : 0)) + Math.min(s.debtorsPrison.length, s.debtorsPrison.length > 14 ? 13 : 14)
  if (fams.length !== accounted) errs.push(`court/total: ${fams.length} family pieces in the Court layer, state accounts for ${accounted}`)

  // London Season Display: card i of the display lies on printed slot i; blackmail stays face-down; the identity of a face-down card is never rendered
  const disp = s.londonDisplay
  if (disp.length > L.londonSeason.cards.length) errs.push(`court/london: ${disp.length} cards in the display, only ${L.londonSeason.cards.length} printed slots`)
  disp.slice(0, L.londonSeason.cards.length).forEach((id, i) => {
    const c = L.rectCenter(L.londonSeason.cards[i]!)
    const here = ps.filter((p) => near(p, c) && p.cls.includes('t-at') && p.imgs.length)
    const bm = !!BLACKMAIL[id]
    const want = bm ? artFile('cards/back_blackmail') : artFile(cardKey(id))
    if (here.length !== 1 || here[0]!.imgs[0]!.src !== want) errs.push(`court/london: slot ${i} should show ${bm ? 'a face-down blackmail card' : id} (${want}), board has ${here.map((h) => h.imgs[0]?.src).join(',') || 'nothing'}`)
  })
  const emptyBetween = L.londonSeason.cards.slice(disp.length).filter((r) => ps.some((p) => p.imgs.length && near(p, L.rectCenter(r))))
  if (emptyBetween.length) errs.push('court/london: a card lies on an empty display slot')
  // piles: the number printed under each pile is the number of cards in it
  const pile = (name: string, n: number, atIdx: 'prestigeDeck' | 'prestigeDiscard' | 'lawDeck' | 'lawDiscard'): void => {
    const gapX = atIdx.startsWith('prestige') ? (L.londonSeason.cards[0]!.x + L.londonSeason.cards[0]!.w + L.londonSeason.cards[1]!.x) / 2 : (L.londonSeason.cards[1]!.x + L.londonSeason.cards[1]!.w + L.londonSeason.cards[2]!.x) / 2
    const y = atIdx.endsWith('Deck') ? 463 : 565
    const ink = ps.filter((p) => p.cls.includes('t-ink') && Math.abs(p.x - gapX) < 2 && Math.abs(p.y - y) < 2)
    if (n === 0) { if (ink.length) errs.push(`court/piles: ${name} is empty but prints ${ink[0]!.text}`) }
    else if (ink.length !== 1 || ink[0]!.text !== String(n)) errs.push(`court/piles: ${name} has ${n} cards, prints ${ink.map((i) => i.text).join(',') || 'nothing'}`)
  }
  pile('prestige deck', s.prestigeDeck.length, 'prestigeDeck')
  pile('prestige discard', s.prestigeDiscard.length, 'prestigeDiscard')
  pile('law deck', s.parliament.lawDeck.length, 'lawDeck')
  pile('law discard', s.parliament.lawDiscard.length, 'lawDiscard')
  // what a Company share is worth: the printed -1 / 1 ovals are covered by the token (+2/-2 front for 2, +3/-3 back for 3) and "+N VP" (or "-N VP" once the Company has failed) is printed beside it
  {
    const v = s.company.shareValue
    const front = artFile('tokens/company_share_vp_front')
    const back = artFile('tokens/company_share_vp_back')
    const toks = ps.filter((p) => p.imgs.some((i) => i.src === front || i.src === back))
    const want = v === 2 ? front : v === 3 ? back : null
    if (want === null) { if (toks.length) errs.push(`court/share-vp: shares are worth ${v} (the printed value), but a token lies in the Court`) }
    else if (toks.length !== 1 || toks[0]!.imgs[0]!.src !== want) errs.push(`court/share-vp: shares are worth ${v}: ${toks.length} tokens, ${toks.map((t) => t.imgs[0]!.src).join(',')}`)
    else if (!inRect(toks[0]!, L.court.lower)) errs.push('court/share-vp: the token lies outside the Court of Directors box')
    const txt = ps.filter((p) => p.cls.includes('t-ink') && /^[+-]\d VP$/.test(p.text))
    const wantTxt = `${s.companyFailed ? '-' : '+'}${v} VP`
    if (txt.length !== 1 || txt[0]!.text !== wantTxt) errs.push(`court/share-vp: should print "${wantTxt}", prints ${txt.map((t) => t.text).join(',') || 'nothing'}`)
    else if (!inRect(txt[0]!, L.court.lower)) errs.push('court/share-vp: the number is outside the Court box')
  }
  return errs
}

const FLAG_LABEL = (color: number): string => FLAG_METALS[((color % 3) + 3) % 3]!
export function checkMap(s: GameState, ps: Piece[]): string[] {
  const errs: string[] = []
  const stacks = ps.filter((p) => p.pcs.includes('pc-stack'))
  for (const r of REGIONS) {
    const reg = s.regions[r]
    const d = L.DOME_POS[r]
    // ── tower + dome + capital flag ──
    const mine = stacks.filter((p) => Math.abs(p.x - d[0]) < 1.5 && p.y > d[1] - 150 && p.y <= d[1] + 110)
    if (reg.controlled) { if (mine.length) errs.push(`map/tower: ${r} is Company-controlled but a tower stands there`) }
    else if (mine.length !== 1) errs.push(`map/tower: ${r}: ${mine.length} towers`)
    else {
      const st = mine[0]!
      const levels = st.masks.filter((m) => /tower\.webp/.test(m)).length / 2
      const wantLevels = Math.min(reg.tower, 6)
      if (levels !== wantLevels) errs.push(`map/tower: ${r} has tower ${reg.tower}, ${levels} levels drawn`)
      if (!st.masks.some((m) => /dome\.webp/.test(m))) errs.push(`map/tower: ${r} has no dome`)
      if (reg.tower > 6 && !ps.some((p) => p.cls.includes('t-ink') && p.text === String(reg.tower) && Math.hypot(p.x - d[0], p.y - d[1]) < 60)) errs.push(`map/tower: ${r} tower ${reg.tower} beyond the 6 drawn levels is not printed`)
      const flags = st.roles.filter((x) => /\bpc-flag\b/.test(x.cls))
      if (reg.flag?.kind === 'capital') {
        if (flags.length !== 1 || flags[0]!.label !== `${FLAG_LABEL(reg.flag.color)} flag with star (capital)`) errs.push(`map/flag: ${r} capital flag colour ${reg.flag.color}: drawn ${flags.map((f) => f.label).join(',') || 'none'}`)
      } else if (flags.length) errs.push(`map/flag: ${r} (${reg.flag?.kind ?? 'no flag'}) carries a capital flag on its dome`)
    }
    // ── dominated flag (a short flag beside the dome) ──
    const loose = ps.filter((p) => p.roles.some((x) => /\bpc-flag\b/.test(x.cls)) && !p.pcs.includes('pc-stack') && inRect(p, L.REGION_BBOX[r], 5) && Math.hypot(p.x - L.FLAG_POS[r][0], p.y - L.FLAG_POS[r][1]) < 60)
    if (reg.flag?.kind === 'dominated' && !reg.controlled) {
      if (loose.length !== 1 || loose[0]!.roles[0]!.label !== `${FLAG_LABEL(reg.flag.color)} flag`) errs.push(`map/flag: ${r} dominated by ${reg.flag.capital} (colour ${reg.flag.color}): drawn ${loose.map((f) => f.roles[0]!.label).join(',') || 'none'}`)
    } else if (loose.length) errs.push(`map/flag: ${r} has no dominated flag in the state but ${loose.length} drawn`)
    if (reg.controlled && reg.flag) errs.push(`map/flag: ${r} is controlled yet the state keeps a flag on it`)
    // ── unrest cubes ──
    const cubes = ps.filter((p) => isCube(p, 'unrest') && L.UNREST_SPOTS[r].some((sp) => near(p, sp)))
    const wantCubes = Math.min(reg.unrest, L.UNREST_SPOTS[r].length)
    if (cubes.length !== wantCubes) errs.push(`map/unrest: ${r} unrest ${reg.unrest}, ${cubes.length} cubes`)
    if (reg.unrest > L.UNREST_SPOTS[r].length && !ps.some((p) => p.cls.includes('t-ink') && p.text.includes(String(reg.unrest - L.UNREST_SPOTS[r].length)) && Math.hypot(p.x - L.UNREST_ANCHOR[r][0], p.y - L.UNREST_ANCHOR[r][1]) < 80)) errs.push(`map/unrest: ${r} unrest ${reg.unrest} beyond the cube spots, no count`)
    // ── loot / Company control token ──
    const lootKey = reg.loot === 'loot' ? `tokens/loot_${r}` : reg.loot === 'controlled' ? `tokens/control_${r}` : `tokens/loot_${r}_emblem`
    const toks = ps.filter((p) => near(p, L.LOOT_POS[r]) && p.imgs.length)
    // a governed region's control token lies on its Presidency's box (map_regions.tsx PresidencyControlTokens), not on the region's loot spot
    const onBox = reg.loot === 'controlled' && reg.presidency !== null
    if (onBox) {
      const c = L.offices[`president_${reg.presidency!}`].card
      const boxed = ps.filter((p) => p.imgs.some((i) => i.src === artFile(lootKey)) && p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h + 240)
      if (boxed.length !== 1) errs.push(`map/control: ${r} governed by ${reg.presidency}: ${boxed.length} control tokens on its Presidency box`)
    }
    const wantTok = !onBox && (reg.loot === 'controlled' || REGION_DEFS[r].lootValue > 0)
    if (toks.length !== (wantTok ? 1 : 0)) errs.push(`map/loot: ${r} loot state ${reg.loot} (value ${REGION_DEFS[r].lootValue}): ${toks.length} tokens on the loot spot`)
    else if (toks.length === 1 && toks[0]!.imgs[0]!.src !== artFile(lootKey)) errs.push(`map/loot: ${r} loot state ${reg.loot}, token ${toks[0]!.imgs[0]!.src}`)
    if (reg.controlled !== (reg.loot === 'controlled')) errs.push(`map/control: ${r} controlled=${reg.controlled} but loot state is ${reg.loot}`)
    if (reg.controlled && reg.presidency === null) errs.push(`map/control: ${r} controlled without a Presidency`)
    // ── half-built ship ──
    const nearestRegion = (p: Piece): RegionId => REGIONS.reduce((b, q) => (Math.hypot(p.x - L.DOME_POS[q][0], p.y - L.DOME_POS[q][1]) < Math.hypot(p.x - L.DOME_POS[b][0], p.y - L.DOME_POS[b][1]) ? q : b), REGIONS[0]!)
    const half = ps.filter((p) => p.imgs.some((i) => /Half-built/.test(i.alt)) && nearestRegion(p) === r && Math.hypot(p.x - d[0], p.y - d[1]) < 100)
    if (half.length !== (reg.buildingShip ? 1 : 0)) errs.push(`map/building: ${r} buildingShip=${reg.buildingShip}, ${half.length} half-built ships`)
  }
  // ── orders ──
  const ids = Object.keys(L.ORDER_POS)
  if (!sameMap(tally(ids), tally(Object.keys(s.orders)))) errs.push('map/orders: order ids of the state and of the board differ')
  const closedSrc = artFile('tokens/order_closed')
  const filledSrc = artFile('tokens/order_filled')
  const nearestOrder = (p: Piece): string => ids.reduce((best, id) => (dist(p, L.ORDER_POS[id]!) < dist(p, L.ORDER_POS[best]!) ? id : best), ids[0]!)
  for (const id of ids) {
    const o = s.orders[id]!
    const pos = L.ORDER_POS[id]!
    const mineP = ps.filter((p) => dist(p, pos) < 45 && nearestOrder(p) === id)
    const chips = mineP.filter((p) => p.imgs.some((i) => i.src === closedSrc || i.src === filledSrc))
    const open = mineP.filter((p) => p.cls.includes('tm-order-open'))
    const writers = mineP.filter(isFam)
    const wantChip = o.closed ? closedSrc : o.filled ? filledSrc : null
    if (wantChip === null) { if (chips.length) errs.push(`map/order: ${id} is open, ${chips.length} chip(s) on it`) }
    else if (chips.length !== 1 || chips[0]!.imgs[0]!.src !== wantChip) errs.push(`map/order: ${id} closed=${o.closed} filled=${o.filled}: chips ${chips.map((c) => c.imgs[0]!.alt).join(',') || 'none'}`)
    if (o.closed && o.filled) errs.push(`map/order: ${id} is both closed and filled in the state; the board shows one`)
    if (!o.closed && !o.filled && open.length !== 1) errs.push(`map/order: ${id} open but ${open.length} printed ovals`)
    if (open.length && !near(open[0]!, pos)) errs.push(`map/order: ${id} oval not on its anchor`)
    if (o.writer) {
      if (writers.length !== 1 || famBg(writers[0]!) !== ownerBg(s, o.writer.player)) errs.push(`map/order: ${id} writer of player ${o.writer.player}: board has ${writers.map(famBg).join(',') || 'none'}`)
      else if (!writers[0]!.roles[0]!.label.includes(o.writer.presidency[0]!.toUpperCase() + o.writer.presidency.slice(1))) errs.push(`map/order: ${id} writer label does not name the ${o.writer.presidency} Presidency`)
    } else if (writers.length) errs.push(`map/order: ${id} has no writer but ${writers.length} pieces`)
  }

  // ── ships ──
  const shipSrc = (p: Piece): string | null => p.imgs.find((i) => /\/tokens\/ship_/.test(i.src))?.src ?? null
  const slug = (n: string): string => n.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  const playerShipKey = (name: string): string => `tokens/ship_${slug(name)}_${s.ships[name]!.fatigued ? 'fatigued' : 'fresh'}`
  const names = Object.keys(s.ships)
  const placed = new Map<string, string>() // ship name -> where it was found
  for (const z of ['W', 'S', 'E'] as const) {
    const box = L.seaZones[z]
    const mine = ps.filter((p) => shipSrc(p) && inRect(p, box.tray))
    const wantSrc: string[] = []
    for (const n of names) if (s.ships[n]!.location === z) wantSrc.push(artFile(playerShipKey(n)))
    for (let i = 0; i < s.companyShips[z]; i++) wantSrc.push(artFile('tokens/ship_company'))
    for (let i = 0; i < s.extraShips[z]; i++) wantSrc.push(artFile('tokens/ship_extra'))
    const got = mine.map((p) => shipSrc(p)!)
    if (wantSrc.length <= box.ships.length) {
      if (!sameMap(tally(wantSrc), tally(got))) errs.push(`map/ships: zone ${z} should hold ${fmtMap(tally(wantSrc))}, board shows ${fmtMap(tally(got))}`)
    } else {
      const printed = ps.find((p) => p.cls.includes('t-ink') && inRect(p, box.tray, 10) && /^\+\d+$/.test(p.text))
      if (got.length + Number(printed?.text.slice(1) ?? 0) !== wantSrc.length) errs.push(`map/ships: zone ${z} has ${wantSrc.length} ships, ${got.length} drawn + ${printed?.text ?? 'no count'}`)
    }
    for (const n of names) if (s.ships[n]!.location === z) placed.set(n, z)
  }
  // ships waiting at their shipyard or fitted to a firm lie in the "In port" box
  {
    const portBox = ps.find((p) => p.kind === 'box' && /In port/.test(p.title))
    const wantPort = names.filter((n) => { const loc = s.ships[n]!.location as string; return loc === 'yard' || loc.startsWith('firm:') })
    const wantSrc = wantPort.map((n) => artFile(playerShipKey(n)))
    if (!wantPort.length) { if (portBox) errs.push('map/port: In port box shown with no ships waiting') }
    else if (!portBox) errs.push(`map/port: ${wantPort.length} ships in port and no box`)
    else {
      const r = { x: portBox.x, y: portBox.y, w: portBox.w, h: portBox.h }
      const got = ps.filter((p) => shipSrc(p) && inRect(p, r)).map((p) => shipSrc(p)!)
      const cap = 21
      if (wantSrc.length <= cap) { if (!sameMap(tally(wantSrc), tally(got))) errs.push(`map/port: should hold ${fmtMap(tally(wantSrc))}, board shows ${fmtMap(tally(got))}`) }
      else {
        const printed = ps.find((p) => p.cls.includes('t-ink') && inRect(p, r, 4) && /^\+\d+$/.test(p.text))
        if (got.length + Number(printed?.text.slice(1) ?? 0) !== wantSrc.length) errs.push(`map/port: ${wantSrc.length} ships, ${got.length} drawn + ${printed?.text ?? 'no count'}`)
      }
    }
    // a firm-fitted ship carries its firm's owner mark: one firm cube per ship at least
    for (const n of wantPort) placed.set(n, 'port')
  }
  for (const n of names) if (!placed.has(n)) errs.push(`map/ships: ship ${n} at '${s.ships[n]!.location}' is drawn nowhere`)
  // storms: one storm die per zone the log says was hit this turn
  const storms = stormZones(s)
  const dice = ps.filter((p) => p.pcs.includes('pc-die'))
  if (dice.length !== storms.length) errs.push(`map/storm: log says storms in ${storms.join('')}, ${dice.length} dice on the board`)

  // ── the Elephant ──
  {
    const e = s.elephant
    const els = ps.filter((p) => p.pcs.includes('pc-elephant'))
    if (els.length !== 1) errs.push(`map/elephant: ${els.length} elephants`)
    else {
      const p = els[0]!
      if (!e.facing) {
        if (!L.pointInRegion(e.region, [p.x, p.y])) errs.push(`map/elephant: should stand in ${e.region}, stands at ${p.x},${p.y} (outside, ${L.distanceToRegion(e.region, [p.x, p.y]).toFixed(0)} pt away)`)
      } else {
        const d1 = L.distanceToRegion(e.region, [p.x, p.y])
        const d2 = L.distanceToRegion(e.facing, [p.x, p.y])
        if (d1 > 90 || d2 > 90) errs.push(`map/elephant: should stand on the ${e.region}/${e.facing} border, stands ${d1.toFixed(0)} pt from ${e.region} and ${d2.toFixed(0)} pt from ${e.facing}`)
        const left = L.ELEPHANT_SPOT[e.facing][0] < L.ELEPHANT_SPOT[e.region][0]
        if (left !== /\bpc-flip\b/.test(p.roles[0]!.cls)) errs.push(`map/elephant: facing ${e.facing} from ${e.region} but drawn facing ${left ? 'right' : 'left'}`)
      }
    }
  }
  // ── Presidency dividers (rules p21): on every connection between two orders whose writers belong to different Presidencies ──
  {
    const div = artFile('tokens/divider')
    const toks = ps.filter((p) => p.imgs.some((i) => i.src === div))
    const want = ORDER_LINKS.filter(([a, b]) => { const wa = s.orders[a]!.writer; const wb = s.orders[b]!.writer; return !!wa && !!wb && wa.presidency !== wb.presidency })
    if (toks.length !== want.length) errs.push(`map/divider: ${want.length} connections join writers of different Presidencies, ${toks.length} dividers lie on the map`)
    for (const [a, b] of want) {
      const m: Pt = [(L.ORDER_POS[a]![0] + L.ORDER_POS[b]![0]) / 2, (L.ORDER_POS[a]![1] + L.ORDER_POS[b]![1]) / 2]
      if (!toks.some((t) => near(t, m))) errs.push(`map/divider: no divider on the connection ${a} - ${b}`)
    }
  }
  // ── no "next event" marker: the back of the top Events tile does not say where the next event strikes (rules, Events in India; round 13) ──
  if (ps.some((p) => p.cls.includes('tm-next-tile'))) errs.push('map/next-event: a next-event marker is drawn')
  return errs
}

/** Nothing is hidden: no two physical pieces of different layers lie on one spot, and everything is on the board. */
export function checkNoHiding(lay: Layers): string[] {
  const errs: string[] = []
  const phys: { layer: string; p: Piece; what: string }[] = []
  for (const [layer, ps] of Object.entries(lay)) {
    for (const p of ps) {
      if (p.kind !== 'at' || p.cls.includes('t-ink') || p.cls.includes('t-hot')) continue
      const what = p.roles[0]?.label ?? p.imgs[0]?.alt ?? p.title
      if (!p.roles.length && !p.imgs.length) continue
      phys.push({ layer, p, what })
      if (p.x < 0 || p.y < 0 || p.x > L.BOARD_W || p.y > L.BOARD_H) errs.push(`bounds: ${what} (${layer}) at ${p.x},${p.y} is off the board`)
    }
  }
  for (let i = 0; i < phys.length; i++) for (let j = i + 1; j < phys.length; j++) {
    const a = phys[i]!; const b = phys[j]!
    if (a.layer === b.layer) continue
    // the silver phase pawn stands on top of the office holder's disc on the ribbon roundel (owner, round 12): the disc is much wider than the pawn, both read
    if ([a, b].some((x) => x.layer === 'tracks' && /silver pawn/i.test(x.what)) && [a, b].some((x) => x.layer === 'offices' && / is /.test(x.what))) continue
    if (Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) < 4) errs.push(`hidden: ${a.what} (${a.layer}) and ${b.what} (${b.layer}) on one spot ${a.p.x},${a.p.y}`)
  }
  return errs
}

export function checkAll(s: GameState, lay: Layers): string[] {
  return [
    ...checkTracks(s, lay.tracks!), ...checkVp(s, lay.tracks!), ...checkPower(s, lay.tracks!), ...checkOffices(s, lay.offices!), ...checkArmies(s, lay.armies!),
    ...checkPrizes(s, lay.prizes!), ...checkCourt(s, lay.court!), ...checkMap(s, lay.map!), ...checkNoHiding(lay),
  ]
}

// ───────────────────────────── the games ─────────────────────────────
const SCEN = ['1710', '1758', '1813', 'long_1710'] as const
/** ~30 games by default; TRUTH_GAMES=300 TRUTH_STRIDE=1 runs a wide sweep (about a minute per 100 games). */
const N_GAMES = Math.max(1, Number(process.env.TRUTH_GAMES ?? 30))
const STRIDE = Math.max(1, Number(process.env.TRUTH_STRIDE ?? 2))
function configs(): GameConfig[] {
  const out: GameConfig[] = []
  const crowns: GameConfig[] = [
    { scenario: '1710', players: 2, seed: 31, crown: true, difficulty: 'normal' } as GameConfig,
    { scenario: '1758', players: 2, seed: 32, crown: true, difficulty: 'hard' } as GameConfig,
    { scenario: '1813', players: 3, seed: 33, crown: true, difficulty: 'expert' } as GameConfig,
    { scenario: 'long_1710', players: 3, seed: 34, crown: true, difficulty: 'easy' } as GameConfig,
  ]
  const plain = Math.max(0, N_GAMES - crowns.length)
  if (N_GAMES > 60) for (let i = 0; i < (N_GAMES - 30) / 4; i++) out.push({ ...crowns[i % 4]!, seed: 900 + i } as GameConfig)
  for (let i = 0; i < plain; i++) out.push({ scenario: SCEN[i % 4]!, players: 3 + (i % 4), seed: 700 + i, draftSetup: i % 5 === 4 } as GameConfig)
  out.push(...crowns)
  return out
}

const failures = new Map<string, { n: number; examples: string[]; games: Set<string> }>()
const note = (game: string, step: number, errs: string[]): void => {
  for (const e of errs) {
    const key = e.slice(0, e.indexOf(':'))
    const f = failures.get(key) ?? { n: 0, examples: [], games: new Set() }
    f.n++
    f.games.add(game)
    if (f.examples.length < 3) f.examples.push(`[${game} step ${step}] ${e}`)
    failures.set(key, f)
  }
}

describe('the board never lies: bot games, every layer rendered, every quantity checked', () => {
  for (const cfg of configs()) {
    const name = `${cfg.scenario}/${cfg.players}p seed ${cfg.seed}${cfg.crown ? ' crown' : ''}${cfg.draftSetup ? ' draft' : ''}`
    it(name, () => {
      const rng = makeRng(cfg.seed)
      let s = newGame(cfg)
      let step = 0
      let checked = 0
      const bad: string[] = []
      while (!isOver(s) && step < 4000) {
        if (step % STRIDE === 0 || s.pending === null) {
          const errs = checkAll(s, renderLayers(s, cfg))
          checked++
          if (errs.length) { note(name, step, errs); if (bad.length < 4) bad.push(`step ${step} (${s.phase}/${s.step}): ${errs[0]}`) }
        }
        s = apply(s, chooseAction(s, legalActions(s), rng)).state
        step++
      }
      const errs = checkAll(s, renderLayers(s, cfg)) // the final position
      if (errs.length) { note(name, step, errs); bad.push(`final: ${errs[0]}`) }
      expect(bad, `${checked} states checked`).toEqual([])
    }, 240000)
  }
})

describe('extreme states (beyond what bots reach): overflow is printed, nothing is dropped', () => {
  const cfg = { scenario: '1758', players: 5, seed: 99 } as GameConfig
  const base = (): GameState => {
    const rng = makeRng(99)
    let s = newGame(cfg)
    for (let i = 0; i < 120 && !isOver(s); i++) s = apply(s, chooseAction(s, legalActions(s), rng)).state
    return structuredClone(s)
  }
  const cases: Record<string, (s: GameState) => void> = {
    'balance past the end of the track': (s) => { s.company.balance = 63 },
    'balance at the last square': (s) => { s.company.balance = 40 },
    'VP past 20 (flipped +20 marker)': (s) => { s.players[0]!.vp = 27; s.players[1]!.vp = 20; s.players[2]!.vp = 7 },
    'VP exactly 20 and 21': (s) => { s.players[0]!.vp = 21; s.players[1]!.vp = 20 },
    'negative VP': (s) => { s.players[0]!.vp = -2; s.players[1]!.vp = -3; s.players[2]!.vp = -1 },
    'five families on one VP space': (s) => { for (const p of s.players) p.vp = 5 },
    'seventeen writers in a Presidency': (s) => { s.writers.madras = [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1] },
    'ten officers in training': (s) => { s.officersInTraining = [0, 1, 2, 3, 4, 0, 1, 2, 3, 4] },
    'a huge army': (s) => { s.armies.bombay.pieces = Array.from({ length: 30 }, (_, i) => (i % 2 ? { kind: 'regiment' as const, exhausted: i % 3 === 0 } : { kind: 'officer' as const, owner: i % 5, exhausted: i % 3 === 0 })) },
    'fourteen pieces on a prize': (s) => { s.prizes[2] = Array.from({ length: 14 }, (_, i) => i % 5) },
    'twenty-five shares in the Court': (s) => { s.court = Array.from({ length: 25 }, (_, i) => i % 5) },
    'twenty pensioners and sixteen in prison': (s) => { s.pensioners = Array.from({ length: 20 }, (_, i) => i % 5); s.debtorsPrison = Array.from({ length: 16 }, (_, i) => i % 5) },
    'unrest 11, tower 8 and loads of ships': (s) => {
      s.regions.mysore.unrest = 11; s.regions.mysore.tower = 8; s.regions.bombay.buildingShip = true
      s.companyShips = { W: 9, S: 9, E: 9 }; s.extraShips = { W: 3, S: 3, E: 3 }
    },
    'Elephant on every border': (s) => { s.elephant = { region: 'punjab', facing: 'delhi' } },
  }
  for (const [label, mutate] of Object.entries(cases)) {
    it(label, () => {
      const s = base()
      mutate(s)
      const errs = checkAll(s, renderLayers(s, cfg))
      expect(errs.join('\n')).toBe('')
    })
  }
})

describe('the checks are not vacuous: a lie in any single quantity is caught', () => {
  // render the board of a rich late-game state, then change ONE thing in the state: the board no longer tells the truth and the checker must say so
  const bases: { s: GameState; cfg: GameConfig; lay: Layers }[] = []
  for (const cfg of [{ scenario: 'long_1710', players: 6, seed: 715 }, { scenario: '1813', players: 5, seed: 714, draftSetup: true }, { scenario: '1758', players: 4, seed: 721 }] as GameConfig[]) {
    const rng = makeRng(cfg.seed)
    let s = newGame(cfg)
    let best: GameState = s
    let bestScore = -1
    for (let i = 0; !isOver(s) && i < 4000; i++) {
      const score = s.armies.bombay.pieces.length + s.armies.madras.pieces.length + s.armies.bengal.pieces.length + s.court.length + s.pensioners.length + s.prizes.flat().length + s.writers.bombay.length + Object.values(s.regions).filter((r) => r.controlled).length * 3 + Object.values(s.orders).filter((o) => o.closed || o.filled || o.writer).length
      if (score > bestScore) { bestScore = score; best = structuredClone(s) }
      s = apply(s, chooseAction(s, legalActions(s), rng)).state
    }
    bases.push({ s: best, cfg, lay: renderLayers(best, cfg) })
  }
  { // and one state in the middle of a vote (the votes pawn is on the track) and in the middle of a phase
    const cfg = { scenario: '1758', players: 4, seed: 721 } as GameConfig
    const rng = makeRng(cfg.seed)
    let s = newGame(cfg)
    while (!isOver(s) && !(s.parliament.current && s.phase === 'parliament')) s = apply(s, chooseAction(s, legalActions(s), rng)).state
    bases.push({ s: structuredClone(s), cfg, lay: renderLayers(s, cfg) })
  }
  const other = (s: GameState, o: PlayerId): PlayerId => (o + 1) % s.players.filter((p) => !p.isCrown).length
  const firstOrder = (s: GameState, f: (o: GameState['orders'][string]) => boolean): string | undefined => Object.keys(s.orders).find((k) => f(s.orders[k]!))
  const mutators: Record<string, (s: GameState) => boolean> = {
    'debt': (s) => { s.company.debt = s.company.debt === 8 ? 7 : s.company.debt + 1; return true },
    'standing': (s) => { s.company.standing = s.company.standing === 7 ? 6 : s.company.standing + 1; return true },
    'balance': (s) => { s.company.balance += 3; return true },
    'turn': (s) => { s.turn = s.turn === 1 ? 2 : s.turn - 1; return true },
    'support': (s) => { if (!s.parliament.current) return false; s.parliament.current.support += s.parliament.current.support >= 5 ? -2 : 2; return true },
    'phase': (s) => { if (s.phase === 'over' || s.phase === 'final') return false; s.phase = s.phase === 'revenue' ? 'bonuses' : 'revenue'; return true },
    'vp': (s) => { const p = s.players.find((x) => !x.isCrown)!; p.vp += p.vp >= 19 ? -3 : 3; return true },
    'power': (s) => { const t = s.power.tokens; [t[0], t[3]] = [t[3], t[0]]; return true },
    'holder of the Chairman': (s) => { if (s.chairman === null) return false; s.offices.chairman.holder = other(s, s.chairman); return true },
    'holder of Manager of Shipping': (s) => { const h = s.offices.manager_of_shipping.holder; if (h === null) return false; s.offices.manager_of_shipping.holder = other(s, h); return true },
    'treasury of a President': (s) => { s.offices.president_bombay.treasury += 3; return true },
    'treasury of the Manager of Shipping': (s) => { s.offices.manager_of_shipping.treasury = s.offices.manager_of_shipping.treasury > 0 ? 0 : 7; return true },
    'fatigue': (s) => { s.offices.president_madras.fatigue += 1; return true },
    'vacancy': (s) => { const o = s.offices.president_bengal; if (o.holder === null) return false; o.holder = null; return true },
    'writers': (s) => { s.writers.bombay.push(0); return true },
    'officers in training': (s) => { s.officersInTraining.push(1); return true },
    'an army piece tires': (s) => { const pc = s.armies.bombay.pieces.concat(s.armies.madras.pieces, s.armies.bengal.pieces).find((x) => x.kind !== 'alliance'); if (!pc) return false; pc.exhausted = !pc.exhausted; return true },
    'a regiment more': (s) => { s.armies.madras.pieces.push({ kind: 'regiment', exhausted: false }); return true },
    'a commander': (s) => { const c = s.armies.bengal.commander; s.armies.bengal.commander = c === null ? 0 : null; return true },
    'an alliance is bought': (s) => { const pc = s.armies.bombay.pieces.concat(s.armies.madras.pieces, s.armies.bengal.pieces).find((x) => x.kind === 'alliance'); if (!pc) return false; pc.exhausted = !pc.exhausted; return true },
    'a retired family member': (s) => { s.prizes[1]!.push(2); return true },
    'a share on the Stock Exchange': (s) => { s.stock[2] = s.stock[2] === null ? 1 : null; return true },
    'a share in the Court': (s) => { s.court.push(1); return true },
    'a pensioner': (s) => { s.pensioners.push(0); return true },
    'a prisoner': (s) => { s.debtorsPrison.push(0); return true },
    'a tower level': (s) => { const r = Object.values(s.regions).find((x) => !x.controlled); if (!r) return false; r.tower += 1; return true },
    'unrest': (s) => { s.regions.punjab.unrest += 1; return true },
    'a flag': (s) => { const r = Object.values(s.regions).find((x) => x.flag && !x.controlled); if (!r) return false; r.flag = null; return true },
    'loot state': (s) => { const r = s.regions.delhi; r.loot = r.loot === 'loot' ? 'spent' : 'loot'; return true },
    'Company control': (s) => { const r = Object.values(s.regions).find((x) => x.controlled); if (!r) return false; r.controlled = false; return true },
    'a ship half built': (s) => { s.regions.bombay.buildingShip = !s.regions.bombay.buildingShip; return true },
    'an order closes': (s) => { const k = firstOrder(s, (o) => !o.closed && !o.filled && !o.writer); if (!k) return false; s.orders[k]!.closed = true; return true },
    'an order is filled': (s) => { const k = firstOrder(s, (o) => !o.closed && !o.filled); if (!k) return false; s.orders[k]!.filled = true; return true },
    'an order reopens': (s) => { const k = firstOrder(s, (o) => o.closed || o.filled); if (!k) return false; s.orders[k]!.closed = false; s.orders[k]!.filled = false; return true },
    'an order writer': (s) => { const k = firstOrder(s, (o) => !o.closed && !o.writer); if (!k) return false; s.orders[k]!.writer = { player: 0, presidency: 'madras' }; return true },
    'a ship moves': (s) => { const n = Object.keys(s.ships).find((x) => s.ships[x]!.location === 'W' || s.ships[x]!.location === 'S' || s.ships[x]!.location === 'E'); if (!n) return false; s.ships[n]!.location = 'yard'; return true },
    'a ship tires': (s) => { const n = Object.keys(s.ships)[0]; if (!n) return false; s.ships[n]!.fatigued = !s.ships[n]!.fatigued; return true },
    'a Company ship': (s) => { s.companyShips.S += 1; return true },
    'the Elephant': (s) => { s.elephant = { region: s.elephant.region === 'mysore' ? 'bengal' : 'mysore', facing: null }; return true },
    'the London display': (s) => { if (!s.londonDisplay.length) return false; s.londonDisplay = s.londonDisplay.slice(1); return true },
    'a pile': (s) => { s.parliament.lawDeck.pop(); return true },
    'the worth of a Company share': (s) => { s.company.shareValue = s.company.shareValue >= 3 ? 1 : s.company.shareValue + 1; return true },
    'the Company has failed (sign of the share value)': (s) => { s.companyFailed = !s.companyFailed; return true },
    'a Presidency divider is needed': (s) => { const l = ORDER_LINKS.find(([a, b]) => !s.orders[a]!.writer && s.orders[b]!.writer); if (!l) return false; s.orders[l[0]]!.writer = { player: 0, presidency: s.orders[l[1]]!.writer!.presidency === 'madras' ? 'bombay' : 'madras' }; return true },
    'a discard': (s) => { s.prestigeDiscard.push('x'); return true },
  }
  for (const [label, mutate] of Object.entries(mutators)) {
    it(`catches: ${label}`, () => {
      let applied = 0
      for (const b of bases) {
        const clone = structuredClone(b.s)
        if (!mutate(clone)) continue
        applied++
        loadState(clone, b.cfg) // the families of the changed state
        expect(checkAll(clone, b.lay).length, `${b.cfg.scenario} seed ${b.cfg.seed}`).toBeGreaterThan(0)
      }
      expect(applied, 'the mutation applied in at least one rich state').toBeGreaterThan(0)
    })
  }
})

describe('the Tray (Parliament beside the board) tells the truth too', () => {
  it('laws in force, the Prime Minister, the Opposition Leader, the law on the floor and the dial agree with the state at every few steps', () => {
    const cfg = { scenario: 'long_1710', players: 5, seed: 723 } as GameConfig
    const rng = makeRng(cfg.seed)
    let s = newGame(cfg)
    let seenLaws = 0
    for (let i = 0; !isOver(s) && i < 4000; i++) {
      if (i % 4 === 0) {
        loadState(s, cfg)
        const html = renderToString(<Parliament />)
        const name = (o: PlayerId) => s.players[o]!.name
        const tokens = (html.match(/alt="Passed-law token"/g) ?? []).length
        expect(tokens, `step ${i}: passed-law tokens`).toBe(s.company.passedLaws.length)
        seenLaws = Math.max(seenLaws, tokens)
        expect(html, `step ${i}: the PM`).toContain(`Prime Minister: ${name(s.parliament.pm)}`)
        const ol = s.parliament.oppositionLeader
        if (ol === null) expect(html, `step ${i}: no Opposition Leader`).not.toContain('Leader of the Opposition:')
        else expect(html, `step ${i}: Opposition Leader`).toContain(`Leader of the Opposition: ${name(ol)}`)
        expect(html, `step ${i}: dial`).toContain(`Policy dial, pointing at ${spaceLabel(s.parliament.dial)}`)
        const cur = s.parliament.current
        if (cur) { expect(html, `step ${i}: the law on the floor`).toContain(LAWS[cur.lawId]!.name); expect(html).not.toContain('No law on the floor') }
        else expect(html, `step ${i}: nothing on the floor`).toContain('No law on the floor')
        expect(html, `step ${i}: law deck`).toContain(`Law deck`)
      }
      s = apply(s, chooseAction(s, legalActions(s), rng)).state
    }
    expect(seenLaws, 'the game passed at least one law').toBeGreaterThan(0)
  })
})

describe('TableShell mounts every layer', () => {
  it('renders the same pieces as the layers do (VP discs, pawns, regions) and survives every bot-game state', () => {
    const cfg = { scenario: '1813', players: 4, seed: 5 } as GameConfig
    const rng = makeRng(5)
    let s = newGame(cfg)
    for (let i = 0; i < 60; i++) {
      s = apply(s, chooseAction(s, legalActions(s), rng)).state
      if (i % 10 !== 0) continue
      const lay = renderLayers(s, cfg)
      const html = renderToString(<TableShell />)
      const shell = piecesOf(html)
      const sum = (f: (p: Piece) => boolean) => count(shell, f)
      expect(sum((p) => p.pcs.includes('pc-vp'))).toBe(count(lay.tracks!, (p) => p.pcs.includes('pc-vp')))
      expect(sum((p) => p.pcs.includes('pc-pawn'))).toBe(count(lay.tracks!, (p) => p.pcs.includes('pc-pawn')))
      expect(sum((p) => p.pcs.includes('pc-stack'))).toBe(count(lay.map!, (p) => p.pcs.includes('pc-stack')))
      expect(sum(isFam)).toBeGreaterThanOrEqual(LAYER_FAMS.reduce((n, id) => n + count(lay[id]!, isFam), 0))
    }
  })
})
const LAYER_FAMS = ['armies', 'court', 'prizes', 'offices', 'map']

afterAllReport()
function afterAllReport(): void {
  // the summary of every category that failed anywhere (shown even when the assertion above already failed)
  describe('summary', () => {
    it('no category of mismatch occurred in any game', () => {
      const lines = [...failures].map(([k, f]) => `${k}: ${f.n} mismatches in ${f.games.size} games\n    ${f.examples.join('\n    ')}`)
      expect(lines.join('\n')).toBe('')
    })
  })
}
