// Hiring phase: hiring_pick (candidate cards, nepotism warning), hiring_consent, hiring_vote (Chairman election), hiring_fallback.
import { OFFICE_DEFS } from '../../../engine/src/data/index.js'
import { sharesOf, totalShares } from '../../../engine/src/mech/basic.js'
import type { GameState, OfficeId, PlayerId } from '../../../engine/src/types.js'
import { CardFace, Coins, PieceDisc, Rule } from '../components/ArtKit.js'
import { Callout, Meter } from '../components/ui.js'
import { officeName, playerName, regionName } from '../lib/format.js'
import { Fact, Who, allIdx, plural } from './early_common.js'
import { officeCard, officeIcon, pieceIcon } from './art_ids.js'
import { registerView, where } from './registry.js'
import { PeopleTargets } from './people_targets_ui.js'
import type { DecisionProps } from './registry.js'

type Cand =
  | { kind: 'office'; office: OfficeId; owner: PlayerId }
  | { kind: 'writer'; presidency: string; owner: PlayerId }
  | { kind: 'officer'; presidency: string; owner: PlayerId; exhausted: boolean }
  | { kind: 'oit'; owner: PlayerId }
  | { kind: 'commander'; presidency: string; owner: PlayerId }

/** Plain-language job description for an office (what the hire will do). */
function officeBlurb(o: OfficeId): string {
  switch (OFFICE_DEFS[o]?.kind) {
    case 'chairman': return 'Runs the Company’s purse: borrows money (Debt) and hands the Company Balance out to the other offices.'
    case 'director': return 'Opens trade (Special Envoy: open China or a closed order) and moves writers and ships between Presidencies.'
    case 'manager_shipping': return 'Fits shipyard ships and leases extra ships so Presidents can trade.'
    case 'military_affairs': return 'Moves officers and regiments between the armies and decides who commands.'
    case 'president': return 'Trades for the Company in this Presidency: fills orders, earns Company Balance and pays writers on those orders £1 each.'
    case 'governor': return 'Governs a Company-held region: administers it for Company income and keeps order.'
    case 'superintendent': return 'Runs the China trade: fills the China orders for the Company.'
    case 'governor_general': return 'The single supreme Governor: replaces the Director of Trade and the regional Governors.'
    default: return ''
  }
}
const icon = (c: Cand): string => (c.kind === 'office' ? officeIcon(c.office) : pieceIcon(c.kind))
const title = (c: Cand): string => {
  switch (c.kind) {
    case 'office': return officeName(c.office)
    case 'writer': return `Writer, ${regionName(c.presidency)}`
    case 'officer': return `Officer, ${regionName(c.presidency)} army${c.exhausted ? ' (exhausted)' : ''}`
    case 'oit': return 'Officer-in-training'
    case 'commander': return `Commander, ${regionName(c.presidency)} army`
  }
}
const phrase = (c: Cand): string => {
  switch (c.kind) {
    case 'office': return `${officeName(c.office)} (promoted)`
    case 'writer': return `writer in ${regionName(c.presidency)}`
    case 'officer': return `officer in the ${regionName(c.presidency)} army`
    case 'oit': return 'officer-in-training'
    case 'commander': return `Commander of the ${regionName(c.presidency)} army`
  }
}
const GROUPS: { kind: Cand['kind']; label: string }[] = [
  { kind: 'office', label: 'Promote a current officeholder' },
  { kind: 'writer', label: 'Promote a writer' },
  { kind: 'commander', label: 'Promote a Commander' },
  { kind: 'officer', label: 'Promote an officer' },
  { kind: 'oit', label: 'Promote an officer-in-training' },
]
/** The other players who own a candidate (they must all consent if the hirer picks their own family member). */
const consenters = (cands: Cand[], hirer: PlayerId): PlayerId[] => [...new Set(cands.map((c) => c.owner).filter((o) => o !== hirer))].sort((a, b) => a - b)

function PickView(p: DecisionProps) {
  const { state, pending, options, act } = p
  const hirer = pending.player!
  const data = pending.data as { office: OfficeId; candidates: Cand[] }
  const office = data.office
  const idxOf = (c: Cand) => where(options, (o) => o.type === 'hiring_pick' && JSON.stringify(o.candidate) === JSON.stringify(c))[0] ?? -1
  const others = consenters(data.candidates, hirer)
  const anyOwn = data.candidates.some((c) => c.owner === hirer)
  return (
    <div class="ev ak">
      <div class="ev-office">
        <CardFace id={officeCard(office)} width={112} label={officeName(office)} fallback={null} />
        <div class="ev-office-t">
          <h3>{officeName(office)}</h3>
          <p class="ev-lead">{officeBlurb(office)}</p>
        </div>
      </div>
      {anyOwn && others.length ? (
        <Callout tone="warn">
          <span><b>Nepotism rule.</b> You may hire your own family member, but every other player who has a candidate here ({others.map((o) => state.players[o]?.name).join(', ')}) must consent. If anyone refuses you must pick someone else. {state.crown && others.includes(state.crown.seat) ? 'The Crown refuses unless you pay it promise cubes: a favor window opens when you pick your own family member, with the price (−2 cubes in the Handbook).' : 'Consent can be bought in the Trade tab.'}</span>
        </Callout>
      ) : null}
      {GROUPS.map((gr) => {
        const list = data.candidates.filter((c) => c.kind === gr.kind)
        if (!list.length) return null
        return (
          <div key={gr.kind}>
            <Rule>{gr.label}</Rule>
            <div class="ev-cands">
              {list.map((c, n) => {
                const i = idxOf(c)
                const own = c.owner === hirer
                const fat = c.kind === 'office' ? state.offices[c.office]?.fatigue ?? 0 : 0
                return (
                  <button key={n} type="button" class={`ev-cand-row ${own ? 'me' : ''}`} disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)}>
                    <PieceDisc state={state} owner={c.owner} icon={icon(c)} size={46} />
                    <span class="ev-cand-t">
                      <span class="ev-card-t">{title(c)}</span>
                      <span><Who state={state} id={c.owner} you={hirer} strong /></span>
                      {c.kind === 'office' ? (
                        <span class="ev-note">Leaves {officeName(c.office)} vacant (hired later this phase){fat ? `; fatigue ${fat} comes along` : ''}.</span>
                      ) : null}
                    </span>
                    {own ? <span class="ev-tag warn">Your own family: others must consent</span> : <span class="ev-tag dim">{state.players[c.owner]?.name}’s family gets the job{state.crown && c.owner === state.crown.seat && data.candidates.some((x) => x.owner !== state.crown!.seat) ? '. You earn +1 promise cube' : ''}</span>}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ConsentView(p: DecisionProps) {
  const { state, pending, options, act } = p
  const me = pending.player!
  const d = pending.data as { office: OfficeId; hirer: PlayerId; candidate: Cand }
  const yes = where(options, (o) => o.consent === true)[0] ?? -1
  const no = where(options, (o) => o.consent === false)[0] ?? -1
  const c = d.candidate
  return (
    <div class="ev ak">
      <div class="ev-office">
        <CardFace id={officeCard(d.office)} width={112} label={officeName(d.office)} fallback={null} />
        <div class="ev-office-t">
          <h3>{officeName(d.office)}</h3>
          <div class="ev-consent-c">
            <PieceDisc state={state} owner={d.hirer} icon={icon(c)} size={52} title={`${state.players[d.hirer]?.name ?? 'Player'}’s ${phrase(c)}`} />
            <div><Who state={state} id={d.hirer} strong /> wants to hire their <b>own</b> {phrase(c)} as <b>{officeName(d.office)}</b>.</div>
          </div>
          <p class="ev-lead">{officeBlurb(d.office)}</p>
        </div>
      </div>
      <div class="ev-choices">
        <button type="button" class="ev-choice" disabled={yes < 0} onClick={() => act(options[yes]!)}>
          <span class="ev-card-t">Consent</span>
          <span class="ev-note">{officeName(d.office)} goes to {state.players[d.hirer]?.name}’s family. If you were paid or promised something for this, take it now.</span>
        </button>
        <button type="button" class="ev-choice" disabled={no < 0} onClick={() => no >= 0 && act(options[no]!)}>
          <span class="ev-card-t">Refuse</span>
          <span class="ev-note">{state.players[d.hirer]?.name} may not hire their own family for this office and must choose someone else.</span>
          {no < 0 ? <span class="ev-reason">A favour obliges you to consent this time.</span> : null}
        </button>
      </div>
      {me === d.hirer ? null : <p class="ev-note">Use the Trade tab to negotiate before you answer.</p>}
    </div>
  )
}

function VoteView(p: DecisionProps) {
  const { state, pending, options, act } = p
  const me = pending.player!
  const d = pending.data as { required: number; tally: Record<string, number>; shares: number; candidates: PlayerId[] }
  const total = totalShares(state)
  const cur = (state.ext.hiring as { cur?: { voters?: PlayerId[]; vi?: number } } | undefined)?.cur
  const voters = cur?.voters ?? []
  const vi = cur?.vi ?? 0
  const voted = voters.slice(0, vi)
  const waiting = voters.slice(vi + 1)
  const nobody = where(options, (o) => o.type === 'hiring_vote' && (o.candidate === null || o.candidate === undefined))[0] ?? -1
  const idxOf = (c: number) => where(options, (o) => o.type === 'hiring_vote' && o.candidate === c)[0] ?? -1
  return (
    <div class="ev ak">
      <div class="ev-office">
        <CardFace id={officeCard('chairman')} width={112} label="Chairman" fallback={null} />
        <div class="ev-office-t">
          <h3>Chairman election</h3>
          <p class="ev-lead">The Chairman runs the Company’s money. A candidate wins the moment they have the support of <b>{d.required} of the {total} shares</b>. You hold <b>{plural(d.shares, 'share')}</b> of support to give to one candidate.</p>
        </div>
      </div>
      <div class="ev-cands" role="list" aria-label="Candidates">
        {d.candidates.map((c) => {
          const t = d.tally[String(c)] ?? 0
          const i = idxOf(c)
          const wins = t + d.shares >= d.required
          return (
            <div key={c} role="listitem" class="ev-vote-row">
              <PieceDisc state={state} owner={c} icon="company_share" size={46} />
              <div class="ev-vote-m">
                <span><Who state={state} id={c} you={me} strong /> <span class="muted small">holds {plural(sharesOf(state, c), 'share')}</span></span>
                <Meter value={t} max={d.required} label={`Support so far: ${t} of ${d.required}`} tone={wins ? 'ok' : 'brass'} />
                <span class="ev-note">{t} of {d.required} so far{wins ? '. Your support would win it.' : `. ${d.required - t} more needed.`}</span>
              </div>
              <button class="btn primary" type="button" disabled={i < 0} aria-label={`${c === me ? 'Support myself' : `Support ${playerName(state, c)}`} for Chairman${wins ? ' (elects them)' : ''}`} onClick={() => i >= 0 && act(options[i]!)}>{c === me ? 'Support myself' : 'Support'}{wins ? ' (elects)' : ''}</button>
            </div>
          )
        })}
      </div>
      <div class="ev-actions">
        <button class="btn" type="button" disabled={nobody < 0} onClick={() => nobody >= 0 && act(options[nobody]!)}>Support nobody</button>
        <span class="ev-note">{voted.length ? <>Already voted: {voted.map((v, k) => <span key={v}>{k ? ', ' : ''}{state.players[v]?.name}</span>)}. </> : null}{waiting.length ? <>Still to vote: {waiting.map((v, k) => <span key={v}>{k ? ', ' : ''}{state.players[v]?.name}</span>)}.</> : null}</span>
      </div>
      <p class="ev-note">If nobody reaches {d.required}, the former Chairman picks the new Chairman from the share-holders. Trade promises or money in the Trade tab for support.</p>
    </div>
  )
}

function FallbackView(p: DecisionProps) {
  const { state, pending, options, act } = p
  const me = pending.player!
  const d = pending.data as { candidates: PlayerId[] }
  return (
    <div class="ev ak">
      <div class="ev-office">
        <CardFace id={officeCard('chairman')} width={112} label="Chairman" fallback={null} />
        <div class="ev-office-t">
          <h3>Nobody won a majority</h3>
          <p class="ev-lead">As the former Chairman <b>you choose</b> the new Chairman from the players who hold a Company share{d.candidates.includes(me) ? ' (you may choose yourself)' : ''}.</p>
        </div>
      </div>
      <div class="ev-cands">
        {d.candidates.map((c) => {
          const i = where(options, (o) => o.candidate === c)[0] ?? -1
          const pl = state.players[c]!
          return (
            <button key={c} type="button" class="ev-cand-row" disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)}>
              <PieceDisc state={state} owner={c} icon="company_share" size={46} />
              <span class="ev-cand-t">
                <span class="ev-card-t"><Who state={state} id={c} you={me} strong /></span>
                <span class="ev-prize-facts">
                  <Fact label="Shares">{sharesOf(state, c)}</Fact>
                  <Fact label="Cash"><Coins n={pl.cash} size={16} /></Fact>
                  <Fact label="VP">{pl.vp}</Fact>
                </span>
                <span class="ev-note">Make them Chairman (they give up one share for the seat)</span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
void (null as unknown as GameState)

registerView('hiring_pick', (p) => ({ node: <><PeopleTargets {...p} /><PickView {...p} /></>, handled: allIdx(p.options.length) }))
registerView('hiring_consent', (p) => ({ node: <><PeopleTargets {...p} /><ConsentView {...p} /></>, handled: allIdx(p.options.length) }))
registerView('hiring_vote', (p) => ({ node: <><PeopleTargets {...p} /><VoteView {...p} /></>, handled: allIdx(p.options.length) }))
registerView('hiring_fallback', (p) => ({ node: <><PeopleTargets {...p} /><FallbackView {...p} /></>, handled: allIdx(p.options.length) }))
