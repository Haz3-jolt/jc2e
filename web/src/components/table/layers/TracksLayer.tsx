// Every quantity of the Company and of the game is a piece on the printed track: red pawns for Standing, Debt and Balance, black pawns for the
// turn and the votes, a silver pawn for the phase, family VP discs, the four Power tokens on the Power tree. Nothing here is a dashboard.
import { DEBT, STANDING } from '../../../../../engine/src/data/index.js'
import type { GameState, PlayerId } from '../../../../../engine/src/types.js'
import * as L from '../../../boardLayout.js'
import { assignFamilies } from '../../../lib/families.js'
import { playerName } from '../../../lib/format.js'
import { Art } from '../../Art.js'
import { Pawn, VpMarker } from '../../TablePieces.js'
import { useGhost, type GhostPawn } from '../ghost.js'
import { At, Ink, fan, useTable } from '../kit.js'
import { useHop } from '../MotionKit.js'

const OP_PHASE = ['chairman', 'director_of_trade', 'manager_of_shipping', 'military_affairs', 'crown_bombay', 'crown_madras', 'crown_bengal', 'china'] as const

/** The printed phase-track space the silver pawn stands on (null when the game is not in a turn phase). */
export function phaseSpace(s: GameState): L.PhaseId | null {
  switch (s.phase) {
    case 'special_session': case 'london': return 'london_season'
    case 'family': return 'family'
    case 'firms': return 'firms'
    case 'hiring': return 'hiring'
    case 'operation': { const i = s.ctx?.idx; return typeof i === 'number' && OP_PHASE[i] ? OP_PHASE[i]! : 'chairman' }
    case 'upkeep': return 'upkeep_refresh'
    case 'parliament': return 'parliament_meets'
    case 'events': return 'events_in_india'
    case 'revenue': return 'revenue'
    case 'bonuses': return 'bonuses'
    default: return null
  }
}

/** A pawn is about one track space tall (vertical Standing track spaces are 61 pt apart, the Debt / Balance / Turn rows 54 pt): large enough to read on a 1500 px board. */
export const PAWN = 60
/** Pawns of the 54 pt tracks (Balance, Turn, Votes). */
export const PAWN_S = 54
/** Family VP discs sit on spaces about 50 pt across; several families on one space are fanned. */
export const VP_DISC = 44
export const VP_FAN = 15
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
/** The printed VP track runs 0..20; past 20 the family's marker is turned over to its printed "+20" side and goes round again (21 VP = "+20" on space 1, 41 VP = "+40" on space 1). Negative VP use the three black diamonds. */
export function vpSpace(vp: number): { space: number; laps: number } {
  if (vp <= 20) return { space: vp < 0 ? Math.max(-3, vp) : vp, laps: 0 }
  const laps = Math.ceil(vp / 20) - 1
  return { space: vp - 20 * laps, laps }
}
const POWER_VAL = [2, 1, 0, 0]
const POWER_NAME: Record<string, string> = { social: 'Social', company_share: 'Company Share', shipping: 'Shipping', manufacturing: 'Manufacturing' }

/** A pawn on a printed track: when it moves it hops through the spaces between (never slides diagonally across the board), lifted a little while it travels. `index` is the space it stands on (`track[index]`). */
function TrackPawn(p: { id: string; track: readonly L.Pt[] | Readonly<Record<number, L.Pt>>; index: number; z?: number; title: string; color: 'red' | 'black' | 'silver'; size: number; forwardOnly?: boolean }) {
  const track = p.track as readonly L.Pt[]
  const via = useHop(track, p.index, { forwardOnly: p.forwardOnly })
  return <At key={p.id} p={track[p.index]!} via={via} z={p.z ?? 30} title={p.title}><Pawn color={p.color} size={p.size} /></At>
}

/** A family's VP disc: hops along the VP track (a lap past 20 turns the marker over: that jump is not a walk, so it glides straight). */
function VpDisc(p: { at: L.Pt; space: number; laps: number; z: number; title: string; family: string; size: number; label: string }) {
  const via = useHop(L.vp, p.laps === 0 && p.space >= 0 ? p.space : -1000)
  return <At p={p.at} via={via} z={p.z} title={p.title}><VpMarker family={p.family} size={p.size} label={p.label} /></At>
}

/** The silver phase pawn walks the printed phase track space by space; the wrap back to the London Season at the end of a turn is a plain glide. */
const PHASE_POS = L.PHASE_ORDER.map((id) => L.phase[id])
function PhasePawn({ phase }: { phase: L.PhaseId }) {
  const i = L.PHASE_ORDER.indexOf(phase)
  const via = useHop(PHASE_POS, i, { forwardOnly: true, max: 6 })
  return <At key="phase" p={L.phase[phase]} via={via} z={30} title="The current phase"><Pawn color="silver" size={PAWN} /></At>
}

/** A ghost pawn: where a red pawn WOULD move to if the player picks that option (components/table/ghost.ts, written by the decision views). */
const GHOST_TRACK: Record<Exclude<GhostPawn['track'], 'votes'>, readonly L.Pt[]> = { debt: L.debt, balance: L.balance, standing: L.standing }
function GhostPawns() {
  const g = useGhost()
  const list = [...(g.pawn ? [g.pawn] : []), ...(g.pawns ?? [])]
  if (!list.length) return null
  return (
    <>
      {list.map((gp) => {
        if (gp.track === 'votes') { // parl_vote: the black votes pawn at the Support the vote would reach (index = Support -10..10)
          const sup = clamp(gp.index, -10, 10)
          return <At key="ghost-votes" p={L.votes[sup]!} z={28} class="t-ghost" title={`Support would move to ${sup > 0 ? '+' : ''}${sup}`}><Pawn color="black" size={PAWN_S} /></At>
        }
        const track = GHOST_TRACK[gp.track]
        const p = track[clamp(gp.index, 0, track.length - 1)]!
        return <At key={`ghost-${gp.track}`} p={p} z={28} class="t-ghost" title={`Would move the ${gp.track} pawn to ${gp.index}`}><Pawn color="red" size={gp.track === 'balance' ? PAWN_S : PAWN} /></At>
      })}
    </>
  )
}

export function TracksLayer() {
  const t = useTable()
  if (!t) return null
  const { s } = t
  const co = s.company
  const fams = assignFamilies(s)
  const standingText = co.standing === 0 ? 'Standing F: the Company has failed' : `Standing: the Company is expected to pay £${STANDING.expectations[co.standing]} in dividends`
  const debtText = `Company Debt £${co.debt}${DEBT.lined.includes(co.debt) ? ' (lined space: Company shares are weak)' : ''}`
  const phase = phaseSpace(s)
  const cur = s.parliament.current
  const players = s.players.filter((p) => !p.isCrown)

  // VP discs: one per family on its space; several families on one space are fanned.
  const bySpace = new Map<number, PlayerId[]>()
  for (const p of players) {
    const sp = vpSpace(p.vp).space
    bySpace.set(sp, [...(bySpace.get(sp) ?? []), p.id])
  }

  return (
    <>
      <TrackPawn id="standing" track={L.standing} index={clamp(co.standing, 0, L.standing.length - 1)} title={standingText} color="red" size={PAWN} />
      <TrackPawn id="debt" track={L.debt} index={clamp(co.debt, 0, L.debt.length - 1)} title={debtText} color="red" size={PAWN} />
      <TrackPawn id="balance" track={L.balance} index={clamp(co.balance, 0, L.balance.length - 1)} title={`Company Balance £${co.balance}${co.balance > 40 ? ' (off the end of the track)' : ''}`} color="red" size={PAWN_S} />
      {co.balance > 40 ? <Ink key="balance-over" p={[L.balance[40]![0], L.balance[40]![1] - 46]} size={22} z={31} class="t-balance-over" title={`Company Balance £${co.balance}: past the last printed square`}>£{co.balance}</Ink> : null}
      <TrackPawn id="turn" track={L.turn as unknown as readonly L.Pt[]} index={clamp(s.turn, 1, 8)} title={`Turn ${s.turn} of ${s.finalTurn}`} color="black" size={PAWN_S} />
      {cur ? <TrackPawn id="votes" track={L.votes as unknown as readonly L.Pt[]} index={clamp(cur.support, -10, 10)} title={`Support for the law on the floor: ${cur.support > 0 ? '+' : ''}${cur.support}`} color="black" size={PAWN_S} /> : null}
      {phase ? <PhasePawn phase={phase} /> : null}
      <GhostPawns />

      {[...bySpace.entries()].map(([sp, ids]) =>
        ids.map((id, i) => {
          const base = sp < 0 ? L.vpNeg[clamp(-sp, 1, 3) as 1 | 2 | 3] : L.vp[sp]!
          const o = fan(i, ids.length, VP_FAN)
          const fam = fams[id]!
          const vp = players.find((p) => p.id === id)!.vp
          const laps = vpSpace(vp).laps
          return (
            <VpDisc key={`vp${id}`} at={[base[0] + o[0], base[1] + o[1]]} space={sp} laps={laps} z={20 + i} title={`${playerName(s, id)}: ${vp} VP${laps ? ` (the marker is turned to its +${20 * laps} side)` : ''}`} family={fam.id} size={VP_DISC} label={laps ? `+${20 * laps}` : ''} />
          )
        }),
      )}

      {s.power.tokens.map((tok, pos) => (
        <At key={`power${tok}`} p={L.powerTree[pos]!} z={20} title={`${POWER_NAME[tok]}: Power ${POWER_VAL[pos]}`}>
          {/* the token scans are portrait with the icon lying on its side; the printed slots are landscape, so the token is turned upright */}
          <Art k={`tokens/power_${tok}`} alt={POWER_NAME[tok] ?? tok} width={L.powerNodeSize[1] - 3} class="power-tok" loading="eager" />
        </At>
      ))}
    </>
  )
}
