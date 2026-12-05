// Shared bits of the late-phase views: "what happened" recap, Revenue expenses preview, Standing track.
import { DEBT, STANDING } from '../../../engine/src/data/index.js'
import type { GameState, Phase } from '../../../engine/src/types.js'
import { asset } from '../lib/assets.js'
import { TrackStrip } from '../components/TrackStrip.js'
import { Coins } from '../components/ArtKit.js'
import { Meter } from '../components/ui.js'
import { playerName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { session } from '../session.js'
import { companyExpenses } from './late_logic.js'
import '../styles/views_late.css'

/** Engine log lines say "Player 3"; show the player's name instead. */
export const nameLog = (s: GameState, text: string): string =>
  text.replace(/\b[Pp]layer (\d+)/g, (_m, n: string) => playerName(s, Number(n))).replace(/£(\d+)/g, '£$1')

/** Log lines of this turn's phase(s) (falls back to what the last action printed). */
export function recapLines(s: GameState, lastLog: { turn: number; phase: Phase; text: string }[], phases: Phase[], max = 10): string[] {
  const out: string[] = []
  for (let i = s.log.length - 1; i >= 0 && out.length < max; i--) {
    const e = s.log[i]!
    if (e.turn < s.turn) break
    if (e.turn === s.turn && phases.includes(e.phase)) out.unshift(e.text)
  }
  if (out.length === 0) for (const e of lastLog) if (phases.includes(e.phase)) out.push(e.text)
  return out.slice(-max).map((t) => nameLog(s, t))
}

/** A compact "What just happened" card. */
export function Recap(p: { state: GameState; phases: Phase[]; title?: string; max?: number; /** keep only the lines that match (trades made meanwhile are logged in the same phase) */ only?: RegExp }) {
  const last = useStore(session, (x) => x.lastLog)
  const lines = recapLines(p.state, last, p.phases, p.only ? 60 : p.max ?? 8).filter((l) => !/^—.*—$/.test(l.trim())).filter((l) => !p.only || p.only.test(l)).slice(-(p.max ?? 8))
  if (lines.length === 0) return null
  return (
    <details class="recap" open={lines.length <= 5}>
      <summary>{p.title ?? 'What happened'} <span class="muted small">({lines.length})</span></summary>
      <ol>{lines.map((l, i) => <li key={i}>{l.replace(/^(Company expenses £\d+ \([^)]*\)); Balance £(\d+)$/, '$1, paid from a Balance of £$2')}</li>)}</ol>
    </details>
  )
}

/** The Company's Expenses this Revenue phase, against its Balance. */
export function RevenuePreview(p: { state: GameState }) {
  const s = p.state
  const e = companyExpenses(s)
  const bal = s.company.balance
  const short = Math.max(0, e.total - bal)
  const aids = s.company.passedLaws.includes('law_company_aids_government')
  const rows: [string, string, number][] = [
    ['Debt', `${s.company.debt} loan${s.company.debt === 1 ? '' : 's'}${aids ? ' at £2 each' : ' at £1 each'}`, e.debt],
    ['Armies', 'officers and regiments, £1 each', e.armies],
    ['Ships', 'every ship, £1 each', e.ships],
  ]
  return (
    <div class="revprev">
      <table>
        <tbody>
          {rows.map(([n, d, v]) => <tr key={n}><th>{n}<span class="muted small"> {d}</span></th><td class="num"><Coins n={v} size={16} /></td></tr>)}
          <tr class="total"><th>Expenses</th><td class="num"><Coins n={e.total} size={16} /></td></tr>
          <tr><th>Company Balance</th><td class="num"><Coins n={bal} size={16} /></td></tr>
          <tr class={short > 0 ? 'short' : 'enough'}><th>{short > 0 ? 'Shortfall' : 'Left over'}</th><td class="num"><Coins n={short > 0 ? short : bal - e.total} size={16} /></td></tr>
        </tbody>
      </table>
      <Meter value={Math.min(bal, e.total)} max={Math.max(1, e.total)} tone={short > 0 ? 'bad' : 'ok'} label="Balance against expenses" />
    </div>
  )
}

/** The printed Standing track (F, 1..7 with the expectation under each space): a marker on where it is, a ghost marker where it is heading. */
export function StandingTrack(p: { from: number; to?: number }) {
  const to = p.to ?? p.from
  const label = `Standing ${p.from === STANDING.failure ? 'F' : p.from}${to !== p.from ? ` moving to ${to === STANDING.failure ? 'F (the Company fails)' : to}` : ''}`
  if (asset('board/track_standing')) {
    return (
      <TrackStrip k="board/track_standing" label={label} class="late-strip"
        markers={[{ at: p.from, label: p.from === STANDING.failure ? 'F' : String(p.from) }, ...(to !== p.from ? [{ at: to, ghost: true, colour: to > p.from ? '#2f6b3a' : '#a3231c' }] : [])]} />
    )
  }
  const cells = Array.from({ length: STANDING.max + 1 }, (_, i) => i)
  return (
    <div class="standing" role="img" aria-label={label}>
      {cells.map((i) => (
        <div key={i} class={`st ${i === p.from ? 'cur' : ''} ${i === to && to !== p.from ? (to > p.from ? 'up' : 'down') : ''} ${i === STANDING.failure ? 'fail' : ''}`}>
          <b>{i === STANDING.failure ? 'F' : i}</b>
          <span>{i === STANDING.failure ? '' : `£${STANDING.expectations[i]}`}</span>
        </div>
      ))}
    </div>
  )
}
export const maxDebt = DEBT.max
