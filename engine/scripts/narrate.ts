// Turn-by-turn narrative of one bot game (for humans).
// usage: tsx scripts/narrate.ts <scenario> <players> <seed> [--full] [--turns=a-b]
//   scenario: 1710 | 1758 | 1813 | long_1710. --full also prints dice checks and per-vote lines.
import { DIAL, OFFICE_DEFS, PRIZES } from '../src/data/index.js'
import { sharesOf, totalShares } from '../src/mech/basic.js'
import { powerOf } from '../src/mech/scoring.js'
import { allShipsCount, shipsInZone } from '../src/mech/world.js'
import type { GameLogEntry, GameState, OfficeId, Phase, ScenarioId } from '../src/types.js'
import { REGIONS } from '../src/types.js'
import { failureReason, playBotGame } from './botlib.js'

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'))
const full = flags.includes('--full')
const range = flags.find((f) => f.startsWith('--turns='))?.slice(8).split('-').map(Number)
const [scenario, playersS, seedS] = [args[0] as ScenarioId, args[1], args[2]]
if (!scenario || !playersS || !seedS) {
  console.error('usage: tsx scripts/narrate.ts <scenario> <players> <seed> [--full] [--turns=a-b]')
  process.exit(2)
}
const players = Number(playersS)
const seed = Number(seedS)

const snapStart: Record<number, GameState> = {} // first state of the Operation phase
const snapEnd: Record<number, GameState> = {} // first state after Parliament (upkeep / final / over)
const res = playBotGame({
  scenario,
  players,
  seed,
  afterStep: (_b, _a, after) => {
    if (after.phase === 'operation' && !snapStart[after.turn]) snapStart[after.turn] = structuredClone(after)
    if (['upkeep', 'final', 'over'].includes(after.phase) && !snapEnd[after.turn]) snapEnd[after.turn] = structuredClone(after)
  },
})
const s = res.state

const officeShort = (o: OfficeId) => OFFICE_DEFS[o].name.replace('Superintendent of Trade in China', 'China').replace('Director of Trade', 'DoT').replace('Manager of Shipping', 'Shipping').replace('Military Affairs', 'Military').replace('President of ', 'Pres.')
function offices(st: GameState): string {
  const out: string[] = []
  for (const o of Object.keys(st.offices) as OfficeId[]) {
    const x = st.offices[o]
    if (!x.inPlay) continue
    out.push(`${officeShort(o)}=${x.holder === null ? '-' : 'P' + x.holder}${x.hasOwnProperty('treasury') && x.treasury ? `(£${x.treasury})` : ''}`)
  }
  return out.join(' ')
}
function tracks(st: GameState): string {
  const c = st.company
  return `Standing ${c.standing}/7 (expects £${[0, 4, 6, 8, 10, 12, 14, 16][c.standing]}), Debt ${c.debt}, Balance £${c.balance}, shares ${totalShares(st)}, laws [${c.passedLaws.map((l) => l.replace('law_', '')).join(', ')}]`
}
function world(st: GameState): string {
  const ctl = REGIONS.filter((r) => st.regions[r].controlled)
  const closed = Object.entries(st.orders).filter(([, o]) => o.closed).map(([id]) => id)
  return `ships W${shipsInZone(st, 'W')} S${shipsInZone(st, 'S')} E${shipsInZone(st, 'E')} (+${st.offices.superintendent_china.ships} China; ${allShipsCount(st)} total) | Company regions: ${ctl.join(', ') || 'none'} | closed orders: ${closed.length} | regiments/officers: ${(['bombay', 'madras', 'bengal'] as const).map((p) => `${p[0]!.toUpperCase()}${st.armies[p].pieces.length}${st.armies[p].commander !== null ? `+C${st.armies[p].commander}` : ''}`).join(' ')}`
}
function families(st: GameState): string {
  return st.players
    .map((p) => {
      const prizes = st.prizes.map((m, i) => m.filter((x) => x === p.id).length).map((n, i) => (n ? `${n}x${PRIZES[i]!.vp}vp` : '')).filter(Boolean).join('+')
      return `P${p.id}: ${p.vp}VP £${p.cash} sh${sharesOf(st, p.id)}${p.spouses.length ? ' sp' + p.spouses.length : ''}${prizes ? ' [' + prizes + ']' : ''}`
    })
    .join(' | ')
}
const noisy = (t: string) => /^Check with|^Storm \(|casts \d+ vote|^Player \d+ (supports|consents|refuses)|is now the Opposition Leader/.test(t)
function phaseLines(logs: GameLogEntry[], ph: Phase): string[] {
  return logs.filter((l) => l.phase === ph && (full || !noisy(l.text))).map((l) => '    ' + l.text)
}

const turns = [...new Set(s.log.map((l) => l.turn))].sort((a, b) => a - b)
console.log(`John Company bot game: ${scenario}, ${players} players, seed ${seed} (final turn ${s.finalTurn}); ${res.steps} actions${res.error ? ', ERROR ' + res.error : ''}`)
for (const t of turns) {
  if (range && (t < range[0]! || t > (range[1] ?? range[0]!))) continue
  const logs = s.log.filter((l) => l.turn === t)
  console.log(`\n=== Turn ${t} ===`)
  const st0 = snapStart[t]
  if (st0) {
    console.log(`  Offices: ${offices(st0)}`)
    console.log(`  Start of operation: ${tracks(st0)}`)
    console.log(`  ${world(st0)}`)
  }
  for (const [label, ph] of [['London Season', 'london'], ['Family', 'family'], ['Firms', 'firms'], ['Hiring', 'hiring'], ['Operation', 'operation'], ['Bonuses', 'bonuses'], ['Revenue', 'revenue'], ['Events in India', 'events'], ['Parliament', 'parliament'], ['Upkeep', 'upkeep'], ['Final scoring', 'final']] as [string, Phase][]) {
    const lines = phaseLines(logs, ph).filter((l) => !l.includes('── Turn'))
    if (lines.length) console.log(`  ${label}:\n${lines.join('\n')}`)
  }
  const st1 = snapEnd[t]
  if (st1) {
    console.log(`  End of turn: ${tracks(st1)}`)
    console.log(`  Elephant ${st1.elephant.region}->${st1.elephant.facing ?? 'centre'}; policy dial ${DIAL[st1.parliament.dial]!.consequence} on ${DIAL[st1.parliament.dial]!.target}; PM P${st1.parliament.pm}`)
    console.log(`  Families: ${families(st1)}`)
  }
}
const fail = failureReason(s)
console.log(`\nRESULT: ${fail ? 'COMPANY FAILED (' + fail + ')' : 'Company survived'}. Final VP: ${s.players.map((p) => `P${p.id} ${p.vp}`).join(', ')}. Winner: ${s.winner?.map((w) => 'P' + w).join(', ')}. Power: ${s.players.map((p) => powerOf(s, p.id)).join('/')}`)
