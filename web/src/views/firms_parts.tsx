// Presentational pieces shared by the firms views: a firm "charter card", share pips, the value track, a funding picker.
import type { ComponentChildren } from 'preact'
import type { FirmState, GameState, PlayerId } from '../../../engine/src/types.js'
import { Art } from '../components/Art.js'
import { Coins, Figure } from '../components/ArtKit.js'
import { asset } from '../lib/assets.js'
import { familyOfPlayer } from '../lib/families.js'
import { playerColor, playerName } from '../lib/format.js'
import { shipToken } from './art_ids.js'
import { canSeePrivate, session } from '../session.js'
import {
  MAX_FIRM_SHARES, VALUE_HALVES, expensesOf, firmName, firmShipNames, halvesLabel, holdersOf, sharesIn, shipLabel, strategyRevealed, strategyText, vpPerShare,
} from './firms_util.js'
import '../styles/views_fcc.css'

/** The decision's question, shown in place of the engine's prompt (which mentions raw player numbers; the shell's heading is hidden for these kinds). */
export const Q = (p: { children: ComponentChildren }) => <h3 class="fcc-q">{p.children}</h3>

/** One pip per share, coloured by owner; empty outlines up to the 10-share limit. */
export function SharePips(p: { state: GameState; firm: FirmState }) {
  const owners = [...p.firm.shares].sort((a, b) => a - b)
  const empties = Math.max(0, MAX_FIRM_SHARES - owners.length)
  return (
    <div class="fcc-pips" role="img" aria-label={`${owners.length} of ${MAX_FIRM_SHARES} shares`}>
      {owners.map((o, i) => <i key={i} class="fcc-pip" style={{ '--pc': playerColor(p.state, o) }} title={playerName(p.state, o)} />)}
      {Array.from({ length: empties }, (_, i) => <i key={`e${i}`} class="fcc-pip empty" />)}
    </div>
  )
}

/** The printed Value track (spaces 1..10 and the VP diamonds under them) of the family's own Firm Charter, with the firm's marker on its space.
 *  The charter is one 1400x577 picture: the strip is cropped with CSS and the ten boxes sit at 67.3 px pitch from x=448 (measured on the print). */
const CH = { x0: 436, x1: 1134, y0: 34, y1: 200, first: 448, pitch: 67.3, markY: 112 }
export function CharterValue(p: { state: GameState; firm: FirmState }) {
  const fam = familyOfPlayer(p.state, p.firm.manager)
  const key = fam.isCrown ? 'mats/family_hastings_charter' : fam.charterKey
  const a = asset(key)
  if (!a) return <ValueTrack valueIndex={p.firm.valueIndex} />
  const W = CH.x1 - CH.x0, H = CH.y1 - CH.y0
  const cx = CH.first + (p.firm.valueIndex + 0.5) * CH.pitch
  return (
    <div class="fcc-charter" role="img" aria-label={`Value space ${p.firm.valueIndex + 1} of 10, ${vpPerShare(p.firm)} VP per share`} style={{ aspectRatio: `${W} / ${H}`, '--pc': playerColor(p.state, p.firm.manager) }}>
      <Art k={key} alt="" class="fcc-charter-img" loading="eager" />
      <i class="fcc-charter-mk" style={{ left: `${((cx - CH.x0) / W) * 100}%`, top: `${((CH.markY - CH.y0) / H) * 100}%`, width: `${(36 / W) * 100}%` }} />
    </div>
  )
}

/** Plain-list fallback for the Value track when the charter art is missing. */
export function ValueTrack(p: { valueIndex: number }) {
  return (
    <ol class="fcc-value" aria-label={`Value space ${p.valueIndex + 1} of 10`}>
      {VALUE_HALVES.map((h, i) => (
        <li key={i} class={i === p.valueIndex ? 'on' : i < p.valueIndex ? 'past' : ''}>
          <b>{i + 1}</b>
          <span>{halvesLabel(h)}</span>
        </li>
      ))}
    </ol>
  )
}

export function ShareholderList(p: { state: GameState; firm: FirmState }) {
  return (
    <span class="fcc-holders">
      {holdersOf(p.firm).map((h) => (
        <span key={h} class="fcc-holder" style={{ '--pc': playerColor(p.state, h) }}>
          <i class="dot" /> {playerName(p.state, h)}{h === p.firm.manager ? ' (manager)' : ''} ×{sharesIn(p.firm, h)}
        </span>
      ))}
    </span>
  )
}

export function FirmStrategy(p: { state: GameState; firm: FirmState }) {
  const f = p.firm
  if (!f.strategy) return <span class="muted">Strategy: not chosen yet</span>
  if (strategyRevealed(p.state, f.manager)) return <span>Strategy: <b>{strategyText(f)}</b></span>
  if (canSeePrivate(session.get(), f.manager)) return <span>Strategy: <b>{strategyText(f)}</b> <span class="muted small">(secret)</span></span>
  return <span class="muted">Strategy: secret</span>
}

/** A firm's charter at a glance. `children` are the actions offered on it. */
export function FirmCard(p: { state: GameState; firm: FirmState; me?: PlayerId; children?: ComponentChildren; showStrategy?: boolean; compact?: boolean }) {
  const { state, firm, me } = p
  const ex = expensesOf(state, firm)
  const ships = firmShipNames(state, firm.manager)
  const mine = me !== undefined && firm.manager === me
  const short = ex.funds < ex.total
  return (
    <article class={`fcc-firm ${mine ? 'mine' : ''}`} style={{ '--pc': playerColor(state, firm.manager) }}>
      <header class="fcc-firm-head">
        <span class="fcc-firm-name"><i class="dot" /> {mine ? 'Your firm' : firmName(state, firm.manager)}</span>
        <span class="fcc-tag" title="The Value marker. Each firm share scores this many VP at the end of the game, and the firm pays this much for expenses if it has fewer shares.">
          Value {firm.valueIndex + 1}, {vpPerShare(firm)} VP/share
        </span>
      </header>
      <CharterValue state={state} firm={firm} />
      <SharePips state={state} firm={firm} />
      <div class="small"><b>{firm.shares.length}</b> of {MAX_FIRM_SHARES} shares, <ShareholderList state={state} firm={firm} /></div>
      <div class="ak-figs fcc-figs">
        <Figure label="London"><Coins n={firm.london} size={16} /></Figure>
        <Figure label="India"><Coins n={firm.india} size={16} /></Figure>
        <Figure label="Expenses" tone={short ? 'warn' : undefined}><Coins n={ex.total} size={16} /></Figure>
      </div>
      {ships.length ? (
        <div class="fcc-ships-row">
          <span class="small muted">Ships</span>
          {ships.map((n) => <Art key={n} k={shipToken(shipLabel(n))} width={30} alt={shipLabel(n)} title={shipLabel(n)} fallback={<span class="small">{shipLabel(n)}</span>} loading="eager" />)}
        </div>
      ) : <div class="small muted">No ships yet: a firm needs one to trade.</div>}
      {p.showStrategy ? <div class="small"><FirmStrategy state={state} firm={firm} /></div> : null}
      {p.children ? <div class="fcc-firm-actions">{p.children}</div> : null}
    </article>
  )
}

/** Plain explanation of what each way of paying for an investment costs. */
export const VIA_TEXT = {
  share: {
    label: 'Return a Company share',
    what: 'One of your mature Company shares goes back to your supply. You give up its dividend, its vote and its value at the end of the game.',
  },
  workshop: {
    label: 'Flip a workshop',
    what: 'One of your workshops is flipped to its invested side. It stops giving its bonus and does not score if the Company fails.',
  },
} as const
