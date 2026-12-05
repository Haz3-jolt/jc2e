// Rules quick-reference modal and the contextual PhaseTip. (Owner: log_header_help, art pass: negotiation_art.)
// The page is laid out like the game's own printed aids: the real phase badges for the turn, the odds table in the printed style,
// and the real player-aid pages (click for the full-size viewer).
import { useState } from 'preact/hooks'
import type { Phase } from '../../../engine/src/types.js'
import { asset } from '../lib/assets.js'
import { checkOdds } from '../lib/odds.js'
import { PHASE_INFO } from '../lib/phaseInfo.js'
import { useStore } from '../lib/store.js'
import { session } from '../session.js'
import '../styles/help.css'
import { Art, Icon } from './Art.js'
import { Zoomable } from './ArtZoom.js'
import { Dice } from './Marks.js'
import { Money, Section } from './ui.js'
import { RulesHint } from '../rules/RuleLink.js'

const TURN: Phase[] = ['london', 'family', 'hiring', 'operation', 'bonuses', 'revenue', 'events', 'parliament', 'upkeep']

/** The printed badge of each phase (board/phase_*). The Company Operation has a ribbon of office cartouches instead of one badge. */
export const PHASE_BADGE: Partial<Record<Phase, string[]>> = {
  london: ['board/phase_london_season'],
  family: ['board/phase_family'],
  firms: ['board/phase_firms'],
  hiring: ['board/phase_hiring'],
  operation: ['board/phase_chairman', 'board/phase_director_of_trade', 'board/phase_manager_of_shipping', 'board/phase_military_affairs'],
  bonuses: ['board/phase_bonuses'],
  revenue: ['board/phase_revenue'],
  events: ['board/phase_events_in_india'],
  parliament: ['board/phase_parliament_meets'],
  upkeep: ['board/phase_upkeep_refresh'],
}

/** A phase's badge (first of its set, or all when `all`), sized by height. */
export function PhaseBadge(p: { phase: Phase; size?: number; all?: boolean }) {
  const keys = PHASE_BADGE[p.phase]
  if (!keys) return null
  const size = p.size ?? 36
  return (
    <span class="phase-badge" aria-hidden="true">
      {(p.all ? keys : keys.slice(0, 1)).map((k) => {
        const a = asset(k)
        const w = a ? Math.round((size * a.w) / a.h) : undefined
        return <Art key={k} k={k} alt="" width={w} height={size} class="phase-badge-img" loading="lazy" />
      })}
    </span>
  )
}

/** "What is this phase?" card. Drop `<PhaseTip/>` into any view; without a `phase` prop it follows the game. Collapsible, remembers nothing. */
export function PhaseTip(props: { phase?: Phase; compact?: boolean }) {
  const cur = useStore(session, (x) => x.state?.phase)
  const [open, setOpen] = useState(false)
  const ph = props.phase ?? cur
  if (!ph) return null
  const info = PHASE_INFO[ph]
  return (
    <div class={`phasetip ${open ? 'open' : ''}`}>
      <button type="button" class="phasetip-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <PhaseBadge phase={ph} size={20} />
        <span>What is this phase?</span> <span class="muted small">{info.title}</span>
      </button>
      {open ? <div class="phasetip-body"><p>{info.blurb}</p><p class="muted small">{info.tip}</p></div> : null}
    </div>
  )
}

/** The printed "Chances of Success" table: dice across, outcomes down. */
const printed = (x: number): string => (x > 0 && x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`)
export function OddsTable() {
  const dice = [1, 2, 3, 4, 5, 6, 7, 8]
  const rows: [string, (n: number) => number][] = [['Success', (n) => checkOdds(n).success], ['Failure', (n) => checkOdds(n).failure], ['Catastrophic Failure', (n) => checkOdds(n).catastrophe]]
  return (
    <table class="oddstable printed">
      <caption>Chances of Success</caption>
      <thead><tr><td class="blank" />{dice.map((n) => <th key={n} scope="col">{n}d6</th>)}</tr></thead>
      <tbody>
        {rows.map(([label, f]) => (
          <tr key={label}><th scope="row">{label}</th>{dice.map((n) => <td key={n}>{printed(f(n))}</td>)}</tr>
        ))}
      </tbody>
    </table>
  )
}

const Note = (p: { tone?: 'bad'; children: preact.ComponentChildren }) => <div class={`help-note ${p.tone ?? ''}`}>{p.children}</div>

export function HelpModal() {
  const cur = useStore(session, (x) => x.state?.phase)
  return (
    <div class="help">
      <header class="help-head">
        <Zoomable k="board/cover" alt="the rulebook cover" width={78} class="help-cover" />
        <div>
          <h2>How to play John Company</h2>
          <p class="muted">You are a family of East India Company men. Use the Company to get rich and powerful, retire in time, and make sure it does not collapse. The player with the most Victory Points (VP) wins.</p>
        </div>
      </header>

      <Section title="Each turn">
        <ol class="help-turn">
          {TURN.map((p) => (
            <li key={p} class={cur === p ? 'now' : ''}>
              <PhaseBadge phase={p} size={p === 'operation' ? 26 : 38} all={p === 'operation'} />
              <span class="help-turn-tx">
                <b>{PHASE_INFO[p].title}</b>{cur === p ? <span class="help-here">you are here</span> : null}
                <span class="muted"> {PHASE_INFO[p].blurb}</span>
              </span>
            </li>
          ))}
        </ol>
        <p class="small muted">After the last turn of the scenario comes Final Scoring.</p>
      </Section>

      <Section title="Look up a rule">
        <RulesHint />
        <p class="small muted">A card opens with the rulebook paragraph, its page number and a button that opens the real rulebook PDF at that page.</p>
      </Section>

      <Section title="Dice checks">
        <p>Trades, special envoys and many other tasks roll a handful of dice. Only the <b>lowest die</b> counts: <b class="good">1-2 success</b>, <b>3-4 failure</b>, <b class="bad">5-6 catastrophe</b>. More dice means better odds, so spending money on dice is spending money on safety.</p>
        <p class="help-dice-ex"><Dice rolls={[6, 3, 1, 3]} size={30} /> <span>Lowest is 1: success.</span></p>
        <div class="help-sheet"><OddsTable /></div>
      </Section>

      <Section title="The printed player aid">
        <p class="small muted">The game comes with a two-sided player aid: the Operation of the Company on the front, Events in India on the back. Click a page to read it at full size.</p>
        <div class="help-aids">
          <figure>
            <Zoomable k={['board/player_aid_front', 'board/player_aid_back']} alt="Player aid, front: the Operation of the Company" caption="Player aid, front: the Operation of the Company" width={190} />
            <figcaption>Front: the Operation of the Company</figcaption>
          </figure>
          <figure>
            <Zoomable k={['board/player_aid_back', 'board/player_aid_front']} alt="Player aid, back: Events in India" caption="Player aid, back: Events in India" width={190} />
            <figcaption>Back: Events in India</figcaption>
          </figure>
        </div>
      </Section>

      <Section title="How money flows">
        <ul class="help-list">
          <li><b>Your cash</b> (<Money n={1} />, <Money n={2} />, <Money n={5} />, <Money n={10} />) pays for shipyards, workshops, luxuries, shares and dice. Bonuses, dividends and office perks refill it.</li>
          <li><b>The Company Balance</b> is the shared pot: filled orders add to it, and the Chairman hands it out to office treasuries. Borrowing (raising Debt) adds cash now and costs interest every turn.</li>
          <li><b>Revenue</b>: the Company pays its expenses for debt, armies and ships. If the Balance still meets Expectations, Standing rises; if not, it falls.</li>
          <li><b>Dividends</b> move Balance into the pockets of shareholders, £1 per share per dividend, and make the public happy.</li>
        </ul>
      </Section>

      <Section title="How you win">
        <ul class="help-list">
          <li><b>Retire</b> in the London Season: each prize is worth VP and gives a prestige card. Retiring early banks points; holding office pays and gives power.</li>
          <li><b>Luxuries</b> <Icon name="social" size={15} title="luxury" /> are 2 VP each while you own them.</li>
          <li><b>Power award</b> at the end: the most (and second most) power takes bonus VP. Power comes from enterprises, shares, passed laws and the Prime Minister.</li>
          <li><b>Company shares</b> <Icon name="company_share" size={11} title="Company share" /> score VP only if the Company survives. <b>Workshops</b> <Icon name="manufacturing" size={14} title="workshop" /> score only if it fails.</li>
        </ul>
      </Section>

      <Section title="Company failure">
        <Note tone="bad">If Company Standing falls to F, the game ends: shares then cost VP instead of scoring, workshops score, and a random failure card blames one family. Think about the Company, not only your own purse.</Note>
      </Section>

      <Section title="Playing together, with bots or the Crown">
        <ul class="help-list">
          <li><b>Hot-seat</b>: with several humans a screen asks you to hand the device over, so hidden cards and secret choices stay private.</li>
          <li><b>Bots</b> fill empty seats and play at the speed you choose; pause them from the header.</li>
          <li><b>Solo and two-player</b> games add the Crown, an automatic rival family.</li>
          <li><b>Trades</b> and promises with other families can be offered at any time from the Trade tab.</li>
          <li>The ↶ Undo button rewinds to your previous decision; the game is saved on this device automatically.</li>
        </ul>
      </Section>
    </div>
  )
}
