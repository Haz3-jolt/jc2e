// Visual tracks for the Company panel: Debt, Standing, the Power tree, the policy dial, the firm Value track, family dots.
// Pure presentational components (props in, markup out); styles in styles/company.css. (Owner: company_mats.)
import { DEBT, DIAL, STANDING } from '../../../engine/src/data/index.js'
import type { Consequence, GameState, PlayerId, PolicyTarget } from '../../../engine/src/types.js'
import { playerColor, playerName } from '../lib/format.js'
import '../styles/company.css'
import { DialWheel } from './DialWheel.js'
import { Icon } from './Art.js'
import { PowerTreeArt, TrackStrip, type StripMarker } from './TrackStrip.js'

export const TARGET_ICON: Record<PolicyTarget, string> = { social: '🎩', company_share: '🛡️', shipping: '⚓', manufacturing: '⚙️' }
export const TARGET_LABEL: Record<PolicyTarget, string> = { social: 'Social', company_share: 'Company Share', shipping: 'Shipping', manufacturing: 'Manufacturing' }
export const TARGET_NOUN: Record<PolicyTarget, string> = {
  social: 'Social enterprise', company_share: 'Company share', shipping: 'Shipping enterprise', manufacturing: 'Manufacturing enterprise',
}
export const CONSEQUENCE_LABEL: Record<Consequence, string> = { tax: 'Tax', power: 'Power', bonus: 'Bonus' }
export const CONSEQUENCE_ICON: Record<Consequence, string> = { tax: '−£', power: '⚡', bonus: '+£' }

/** What enacting a dial space does, in plain words. */
export function consequenceText(index: number): string {
  const d = DIAL[index]
  if (!d) return ''
  const noun = TARGET_NOUN[d.target]
  if (d.consequence === 'tax') return `Tax: every family pays £1 per ${noun.toLowerCase()} it owns${d.windowTax ? ', plus window tax (£1 per window icon)' : ''}.`
  if (d.consequence === 'bonus') return `Bonus: every family collects £1 per ${noun.toLowerCase()} it owns.`
  return `Power: the ${TARGET_LABEL[d.target]} marker climbs the Power track (swaps with the marker above it).`
}

/** A family piece: a disc in the family colour with the family's initial (the seat index is an internal 0-based id and means nothing to a player). */
export function FamilyDot(p: { s: GameState; id: PlayerId | null; empty?: boolean; hollow?: boolean; title?: string; size?: 'sm' | 'md' }) {
  if (p.id === null || p.empty) return <span class={`fdot fempty ${p.size ?? ''}`} aria-hidden="true" />
  const name = playerName(p.s, p.id)
  return (
    <span class={`fdot ${p.hollow ? 'hollow' : ''} ${p.size ?? ''}`} style={{ '--pc': playerColor(p.s, p.id) }} title={p.title ? `${name}, ${p.title}` : name} role="img" aria-label={name}>
      {name.charAt(0)}
    </span>
  )
}

const CO_RED = '#8c1d18'

/** Debt 0..8 on the real strip: lined spaces (weak Company shares), star (forces the Deregulation vote). */
export function DebtTrack(p: { debt: number }) {
  return (
    <TrackStrip k="board/track_debt" crop={[0, 56, 1400, 250]} size={104}
      markers={[{ at: p.debt, colour: CO_RED, title: `Debt ${p.debt}` }]}
      label={`Company debt ${p.debt} of ${DEBT.max}${DEBT.lined.includes(p.debt) ? ', on a lined space: Company shares are weak' : ''}`} />
  )
}

/** Standing F, £4 … £16 expectations on the real strip. */
export function StandingTrack(p: { standing: number }) {
  const lined = STANDING.lined.includes(p.standing)
  return (
    <TrackStrip k="board/track_standing" crop={[0, 62, 1400, 272]} size={104}
      markers={[{ at: p.standing, colour: CO_RED, title: p.standing === 0 ? 'Standing F' : `Standing: expects £${STANDING.expectations[p.standing]}` }]}
      label={`Company standing ${p.standing === 0 ? 'F, failed' : `expecting £${STANDING.expectations[p.standing]}`}${lined ? ', on a lined space: Company shares are weak' : ''}`} />
  )
}

/** Company Balance 0..40: the printed strip scrolls sideways and follows the marker. */
export function BalanceStrip(p: { balance: number }) {
  const at = Math.max(0, Math.min(40, Math.round(p.balance)))
  return <TrackStrip k="board/track_balance" visible={9} size={38} markers={[{ at, colour: CO_RED, title: `Balance £${p.balance}` }]} label={`Company balance £${p.balance}${p.balance > 40 ? ' (off the end of the track)' : ''}`} />
}

/** The turn track laid on its side: turn 1 at the left. */
export function TurnStrip(p: { turn: number; finalTurn: number }) {
  return (
    <TrackStrip k="board/track_turn" rotate={-90} crop={[0, 100, 1300, 258]} size={92}
      markers={[{ at: Math.max(1, Math.min(8, p.turn)), colour: '#1f1a14', title: `Turn ${p.turn}` }]}
      label={`Turn ${p.turn} of ${p.finalTurn}`} />
  )
}

/** The Victory Point track with one disc per family in its colour (the family's initial inside). */
export function VpStrip(p: { s: GameState }) {
  const s = p.s
  const markers: StripMarker[] = s.players.filter((pl) => !pl.isCrown).map((pl) => ({
    at: Math.max(0, Math.min(20, pl.vp)), colour: playerColor(s, pl.id), label: playerName(s, pl.id).charAt(0),
    title: `${playerName(s, pl.id)}: ${pl.vp} VP`,
  }))
  return <TrackStrip k="board/track_vp" visible={11} size={52} markers={markers} label={`Victory points: ${s.players.filter((pl) => !pl.isCrown).map((pl) => `${playerName(s, pl.id)} ${pl.vp}`).join(', ')}`} />
}

/** The Power track tree with the real Power tokens (values 2, 1, 0, 0). */
export function PowerTree(p: { tokens: PolicyTarget[]; values?: number[] }) {
  return <PowerTreeArt tokens={p.tokens} />
}

/** The Prime Minister's policy dial: the real wheel with the arm on the current policy. */
export function PolicyDial(p: { dial: number }) {
  return <DialWheel current={p.dial} />
}

/** Real printed icon for a Power / policy target (top hat, heart-shield, anchor, cog), with a text fallback. */
export function TargetIcon(p: { target: PolicyTarget; size?: number; class?: string }) {
  return <Icon name={p.target} size={p.size ?? 18} class={p.class} title={TARGET_LABEL[p.target]} fallback={<span class="tgt-fb">{TARGET_LABEL[p.target]}</span>} />
}

/** Value track printed under the markers on the firm charter, in half victory points (mirrors engine firms_core VALUE_HALVES). */
const VALUE_HALVES = [-2, 0, 1, 1, 2, 2, 2, 3, 3, 4]
/** Firm Value track (10 spaces); VP shown are half-points as printed (final scoring halves). */
export function ValueTrack(p: { index: number }) {
  return (
    <div class="track vtrack" role="img" aria-label={`Firm value space ${p.index + 1} of 10`}>
      <div class="track-cells">
        {VALUE_HALVES.map((h, i) => (
          <div key={i} class={`tcell ${i === p.index ? 'now' : ''} ${i < p.index ? 'tpast' : ''}`}>
            <span class="tcell-n">{i + 1}</span>
            <span class="tcell-sub">{h / 2 > 0 ? '+' : ''}{h / 2}</span>
            {i === p.index ? <span class="tcell-mark" aria-hidden="true" /> : null}
          </div>
        ))}
      </div>
    </div>
  )
}
