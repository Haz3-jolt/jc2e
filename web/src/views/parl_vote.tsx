// Parliament voting: the composer (side, cash, enterprise cards, coalition), coalition consent and "another round?".
// The engine offers a representative set of vote actions; the composer maps its controls onto the nearest offered option,
// so only legal, engine-enumerated votes are ever sent.
import { useState } from 'preact/hooks'
import { DIAL, LAWS } from '../../../engine/src/data/index.js'
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { ParliamentPanel, supportText } from '../components/ParliamentPanel.js'
import { Coins } from '../components/ArtKit.js'
import { Callout, Segmented, ValueSlider } from '../components/ui.js'
import { gbp, playerName } from '../lib/format.js'
import { registerView, where, type DecisionProps } from './registry.js'
import { ItemFace, PlayerTag, TARGET_NAME, effectOn, effectText, plural, voteInfo } from './parl_shared.js'
import { trackVotesAnchor } from './people_targets.js'
import { specOf, newPlan } from './people_targets.js'
import { useTableTargets } from './table_targets.js'
import { askConfirm, commitNote } from '../lib/autoadvance.js'

/** The Votes track on the board: a ghost black pawn shows where the vote would put Support; the track spaces you can reach are the controls. */
interface BoardSpace { anchor: string; label: string; pick: () => void }
function VoteBoard(p: { show: boolean; after: number; spaces: BoardSpace[] }) {
  const ghost = p.show ? { coins: {}, pawn: { track: 'votes' as const, index: Math.max(-10, Math.min(10, p.after)) } } : undefined
  useTableTargets(specOf(newPlan(), Object.fromEntries(p.spaces.map((x) => [x.anchor, { label: x.label, onPick: x.pick }])), { ghost }))
  return null
}

interface VoteOpt {
  i: number
  side: 'for' | 'against' | 'none'
  cash: number
  cards: string[]
  onBehalf: PlayerId | null
}
interface CardInfo { id: string; votes: number; owner: PlayerId }

const parseOpts = (options: Action[]): VoteOpt[] =>
  options.flatMap((a, i) =>
    a.type === 'parl_vote' && !a.bonus
      ? [{ i, side: a.side as VoteOpt['side'], cash: Number(a.cash ?? 0), cards: [...((a.cards as string[]) ?? [])].sort(), onBehalf: a.onBehalf === undefined || a.onBehalf === null ? null : Number(a.onBehalf) }]
      : [],
  )
const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])
const symdiff = (a: string[], b: string[]): number => a.filter((x) => !b.includes(x)).length + b.filter((x) => !a.includes(x)).length

export interface Draft { cash: number; cards: string[]; onBehalf: PlayerId | null }
interface Need { side?: VoteOpt['side']; cash?: number; cards?: string[]; onBehalf?: PlayerId | null }

/** The offered option that satisfies `need` exactly and is closest to `draft` on everything else. */
export function nearest(opts: VoteOpt[], need: Need, draft: Draft): VoteOpt | null {
  let best: VoteOpt | null = null
  let bestScore = Infinity
  for (const o of opts) {
    if (need.side !== undefined && o.side !== need.side) continue
    if (need.cash !== undefined && o.cash !== need.cash) continue
    if (need.cards !== undefined && !sameSet(o.cards, need.cards)) continue
    if (need.onBehalf !== undefined && o.onBehalf !== need.onBehalf) continue
    const score = Math.abs(o.cash - draft.cash) + 4 * symdiff(o.cards, draft.cards) + (o.onBehalf === draft.onBehalf ? 0 : 30)
    if (score < bestScore) {
      bestScore = score
      best = o
    }
  }
  return best
}

function VoteComposer(p: DecisionProps) {
  const { state: s, pending, act } = p
  const you = pending.player as PlayerId
  // The engine enumerates only representative amounts (1, 2, half, all); it accepts any affordable amount, so the composer adds
  // exact-amount variants (copies of an offered vote with another cash/cards value) as the player moves the slider.
  const [synth, setSynth] = useState<Action[]>([])
  const options = synth.length ? [...p.options, ...synth] : p.options
  const opts = parseOpts(options)
  const abstain = opts.find((o) => o.side === 'none')
  const cards = (pending.data.cards as CardInfo[]) ?? []
  const cost = Number(pending.data.cost ?? 1)
  // live cash, not the snapshot taken when the vote opened: a trade made meanwhile changes what can be spent
  const cash = s.players[you]?.cash ?? Number(pending.data.cash ?? 0)
  const cur = s.parliament.current!
  const v = voteInfo(s)
  const sideOfferedAgainst = opts.some((x) => x.side === 'against')
  const base: Draft = { cash: cost, cards: [], onBehalf: null }
  // the Prime Minister can only support: start from one vote for the law (shown in the preview, nothing is sent until the button is pressed)
  const start = you === s.parliament.pm && !sideOfferedAgainst ? nearest(opts, { side: 'for' }, base) : null
  const [sel, setSel] = useState<number>(start?.i ?? abstain?.i ?? opts[0]?.i ?? 0)
  const [draft, setDraft] = useState<Draft>(start ? { cash: start.cash, cards: start.cards, onBehalf: null } : base)
  const o = opts.find((x) => x.i === sel) ?? abstain ?? opts[0]
  if (!o) return null

  const choose = (n: VoteOpt | null) => {
    if (!n) return
    setSel(n.i)
    if (n.side !== 'none') setDraft({ cash: n.cash, cards: n.cards, onBehalf: n.onBehalf })
  }
  const sideOffered = (side: 'for' | 'against') => opts.some((x) => x.side === side)
  const setSide = (side: 'for' | 'against' | 'none') => {
    if (side === 'none') return setSel(abstain?.i ?? sel)
    choose(nearest(opts, { side, ...(side === 'for' ? { onBehalf: null } : {}) }, draft))
  }
  const sameCtx = (x: VoteOpt) => x.side === o.side && x.onBehalf === o.onBehalf
  const maxK = Math.floor(cash / cost)
  const cashValues = Array.from({ length: Math.max(0, maxK - (o.cards.length ? 0 : 1) + 1) }, (_, k) => (k + (o.cards.length ? 0 : 1)) * cost)
  const cardVotes = (ids: string[]): number => ids.reduce((n, id) => n + (cards.find((c) => c.id === id)?.votes ?? 0), 0)
  /** Select the vote with cash `c` and cards `ids` (same side and credit as now): an offered option when there is one, else a copy of the current one. */
  const variant = (c: number, ids: string[]): VoteOpt | null => {
    const hit = opts.find((x) => sameCtx(x) && x.cash === c && sameSet(x.cards, ids))
    if (hit) return hit
    if (c / cost + cardVotes(ids) < 1 || c > cash) return null
    const a = { ...options[o.i]!, cash: c, cards: ids }
    setSynth([...synth, a])
    return { i: options.length, side: o.side, cash: c, cards: ids, onBehalf: o.onBehalf }
  }
  const toggled = (id: string): string[] => (o.cards.includes(id) ? o.cards.filter((c) => c !== id) : [...o.cards, id].sort())
  const canToggle = (id: string): boolean => opts.some((x) => sameCtx(x) && x.cash === o.cash && sameSet(x.cards, toggled(id))) || o.cash / cost + cardVotes(toggled(id)) >= 1
  const proxies = [...new Set(opts.filter((x) => x.side === 'against' && x.onBehalf !== null).map((x) => x.onBehalf as PlayerId))]

  const votes = o.cash / cost + cardVotes(o.cards)
  const signed = o.side === 'for' ? votes : o.side === 'against' ? -votes : 0
  const after = cur.support + signed
  const active = o.side !== 'none'

  // opposition leadership (the engine credits coalition votes to the beneficiary)
  const credited = o.onBehalf ?? you
  const had = v?.against[credited] ?? 0
  const total = had + votes
  const leader = s.parliament.oppositionLeader
  const leaderVotes = leader !== null ? (v?.against[leader] ?? 0) : 0
  let oppNote: string | null = null
  if (o.side === 'against') {
    if (leader === credited) oppNote = `${credited === you ? 'You stay' : `${playerName(s, credited)} stays`} Opposition Leader with ${total} votes against.`
    else if (leader === null || total > leaderVotes) oppNote = `${credited === you ? 'You' : playerName(s, credited)} would become Opposition Leader (${plural(total, 'vote')} against${leader !== null ? `, ahead of ${playerName(s, leader)}'s ${leaderVotes}` : ''}). If the law fails ${credited === you ? 'you become' : 'they become'} Prime Minister.`
    else oppNote = `${leader !== null ? `${playerName(s, leader)} leads the opposition with ${leaderVotes}` : 'Nobody leads yet'}; ${credited === you ? 'you' : playerName(s, credited)} would have ${total}. A tie does not take the lead.`
  }
  const isPm = you === s.parliament.pm
  /** who would lead the opposition if this vote were cast (the stakes box must not say "no opposition leader" when this very vote creates one) */
  const olAfter = o.side === 'against' && (leader === null || total > leaderVotes) ? credited : leader

  const label = !active
    ? 'Abstain for now'
    : `${o.side === 'for' ? 'Support' : 'Oppose'} with ${plural(votes, 'vote')}${o.cash ? ` (pay ${gbp(o.cash)})` : ''}${o.onBehalf !== null ? ` for ${playerName(s, o.onBehalf)}` : ''}`

  // The Votes track is the control and ONE click casts the vote (flow_friction.md): the space `N` places left or right of the pawn = "N votes against / for". The undo toast takes it back;
  // spending ALL your cash on it asks first. The panel below composes the unusual ones (enterprise cards, credit for a coalition partner) and keeps its own button.
  const spaces: BoardSpace[] = []
  const space = (target: number, label: string, pick: () => void) => {
    const t = Math.max(-10, Math.min(10, target))
    const anchor = trackVotesAnchor(t)
    if (!spaces.some((x) => x.anchor === anchor)) spaces.push({ anchor, label, pick })
  }
  const cast = (a: Action, c: number, n: number, side: 'for' | 'against') => () => {
    const go = () => { commitNote(`${side === 'for' ? 'Supported' : 'Opposed'} with ${plural(n, 'vote')}${c ? ` (paid ${gbp(c)})` : ''}`); act(a) }
    if (c >= 3 && c >= cash) askConfirm({ label: `Spend all your ${gbp(cash)} on ${plural(n, 'vote')} ${side === 'for' ? 'for' : 'against'} the law?`, detail: 'You keep nothing for later rounds.', confirm: 'Vote', onConfirm: go })
    else go()
  }
  for (const side of ['for', 'against'] as const) {
    if (!sideOffered(side)) continue
    const t = o.side === side && o.onBehalf === null ? o : (nearest(opts, { side, onBehalf: null }, base) ?? nearest(opts, { side }, base))
    if (!t) continue
    for (let k = t.cards.length ? 0 : 1; k <= maxK; k++) {
      const c = k * cost
      const n = k + cardVotes(t.cards)
      if (n < 1) continue
      const hit = opts.find((x) => x.side === side && x.onBehalf === t.onBehalf && x.cash === c && sameSet(x.cards, t.cards))
      const a = hit ? options[hit.i]! : { ...options[t.i]!, cash: c, cards: t.cards }
      space(cur.support + (side === 'for' ? n : -n), `${side === 'for' ? 'Support' : 'Oppose'} with ${plural(n, 'vote')}${c ? `, ${gbp(c)}` : ''}`, cast(a, c, n, side))
    }
  }
  return (
    <div class="pv">
      <VoteBoard show={active && signed !== 0} after={after} spaces={spaces} />
      <ParliamentPanel s={s} you={you} preview={active ? after : null} />
      <div class="pv-you">
        <span><PlayerTag s={s} id={you} you={you} />, your turn, round {Number(pending.data.round ?? 1)}</span>
        <span>Cash <Coins n={cash} size={16} />, {gbp(cost)} per vote</span>
      </div>

      <div class="vsection-title">How do you vote?</div>
      <Segmented
        label="Side"
        value={o.side}
        onChange={(side) => setSide(side)}
        options={[
          { value: 'for' as const, label: 'Support', disabled: !sideOffered('for') },
          { value: 'against' as const, label: 'Oppose', disabled: !sideOffered('against') },
          { value: 'none' as const, label: 'Abstain', disabled: !abstain },
        ]}
      />
      {isPm && !v?.special ? <p class="small muted">As Prime Minister you cannot vote against your own law.</p> : null}
      {s.crown && s.parliament.pm === s.crown.seat ? <p class="small"><b>The Crown is Prime Minister.</b> Only the Prime Minister can call an extra round, and the Crown never does: when everyone has voted once, the vote is resolved. This is your one chance to vote{v?.special ? ' (in the special session the Crown votes last)' : ''}.</p> : null}
      {o.side === 'for' && v?.stance[you] === undefined && !isPm ? <p class="small muted">Once you vote against, you can never vote for this law again.</p> : null}

      {active ? (
        <>
          <div class="vsection-title">Votes from cash</div>
          {cashValues.length > 1 ? (
            <ValueSlider values={cashValues} value={o.cash} onChange={(c) => choose(variant(c, o.cards))} format={(c) => `${c / cost}, ${gbp(c)}`} label="votes and cost" />
          ) : (
            <p class="small muted">{o.cash ? `${plural(o.cash / cost, 'vote')} for ${gbp(o.cash)}` : 'No cash spent with this combination.'}</p>
          )}

          {cards.length ? (
            <>
              <div class="vsection-title">Enterprises that carry votes</div>
              <div class="pv-items">
                {cards.map((c) => {
                  const on = o.cards.includes(c.id)
                  const can = canToggle(c.id)
                  return (
                    <ItemFace key={c.id} s={s} item={c.id} on={on} disabled={!can} onClick={() => can && choose(variant(o.cash, toggled(c.id)))} size={92}
                      caption={<><b class="pv-item-votes">+{c.votes} {c.votes === 1 ? 'vote' : 'votes'}</b>{c.owner !== you ? `, lent by ${playerName(s, c.owner)}` : on ? ', rotated to vote' : ', tap to rotate'}</>} />
                  )
                })}
              </div>
            </>
          ) : null}

          {o.side === 'against' && proxies.length ? (
            <>
              <div class="vsection-title">Credit these votes to</div>
              <Segmented
                label="Credit votes to"
                value={o.onBehalf === null ? -1 : o.onBehalf}
                onChange={(q) => choose(nearest(opts, { side: 'against', onBehalf: q < 0 ? null : q }, draft))}
                options={[{ value: -1, label: 'Myself' }, ...proxies.map((q) => ({ value: q as number, label: playerName(s, q) }))]}
              />
              {o.onBehalf !== null ? <p class="small muted">Coalition vote: {playerName(s, o.onBehalf)} must consent, and then counts these votes towards leading the opposition.</p> : null}
            </>
          ) : null}
        </>
      ) : null}

      <div class={`pv-preview ${active ? (after >= 0 ? 'ok' : 'bad') : ''}`} aria-live="polite">
        {active ? (
          <>
            <div><b>{plural(votes, 'vote')}</b> {o.side === 'for' ? 'for' : 'against'}: support {supportText(cur.support)} → <b>{supportText(after)}</b>. If voting ended now the law would <b>{after >= 0 ? 'PASS' : 'FAIL'}</b>.</div>
            <div class="small">You pay {gbp(o.cash)} and keep {gbp(cash - o.cash)}{o.cards.length ? `; ${plural(o.cards.length, 'enterprise')} rotated` : ''}.</div>
            {oppNote ? <div class="small">{oppNote}</div> : null}
          </>
        ) : (
          <div class="small">You cast no votes this round. Support stays at {supportText(cur.support)}.</div>
        )}
      </div>

      <Stakes s={s} you={you} after={active ? after : cur.support} ol={olAfter} />

      <button type="button" class="btn primary big pv-go" onClick={() => act(options[o.i]!)}>{label}</button>
    </div>
  )
}

/** "Shipping swaps with Social" (the policy's Power consequence), from the live Power track. */
function powerNote(s: GameState, idx: number): string {
  const tokens = s.power.tokens as string[]
  const t = DIAL[idx]!.target as string
  const i = tokens.indexOf(t)
  if (i <= 0) return `${TARGET_NAME[t]} is already on top, so the Prime Minister swaps two other markers.`
  return `${TARGET_NAME[t]} moves up one place, swapping with ${TARGET_NAME[tokens[i === 3 ? 1 : i - 1]!]}.`
}

/** What each outcome means for the viewer. */
function Stakes(p: { s: GameState; you: PlayerId; after: number; ol?: PlayerId | null }) {
  const { s, you } = p
  const cur = s.parliament.current!
  const law = LAWS[cur.lawId]!
  const special = !!voteInfo(s)?.special
  const idx = cur.policyIndex
  const extra = !!(s.ctx as { extraWindow?: boolean }).extraWindow
  const pm = s.parliament.pm
  const ol = p.ol !== undefined ? p.ol : s.parliament.oppositionLeader
  const once = idx >= 0 ? effectOn(s, you, idx, extra) : null
  const cons = idx >= 0 ? DIAL[idx]!.consequence : null
  // "Relief Demanded": if passed, the policy consequence is enacted a second time
  const twice = cur.lawId === 'law_relief_demanded_for_indian_famine' && cons !== 'power'
  const e = once && twice ? { ...once, cash: once.cash * 2, shortfall: cons === 'tax' ? Math.max(0, -once.cash * 2 - s.players[you]!.cash) : 0 } : once
  const passing = p.after >= 0
  return (
    <div class="pv-stakes">
      <div class={`pv-stake ok ${passing ? 'lead' : ''}`}>
        <div class="pv-stake-head">If it passes{passing ? ' (now)' : ''}</div>
        <ul>
          <li>{law.name} takes effect{special ? ': Debt halves, Standing moves to S, the monopoly ends' : ''}.</li>
          <li>{playerName(s, pm)} (Prime Minister) gains a passed-law token.</li>
          {e && cons === 'power' ? <li>Power track: {powerNote(s, idx)}</li> : e && cons ? <li>Policy on you{twice ? ' (enacted twice)' : ''}: {effectText(e, cons)}</li> : null}
        </ul>
      </div>
      <div class={`pv-stake bad ${!passing ? 'lead' : ''}`}>
        <div class="pv-stake-head">If it fails{!passing ? ' (now)' : ''}</div>
        <ul>
          {special ? (
            <li>Nothing changes except Company shares become worth more; the Prime Minister stays.</li>
          ) : (
            <>
              <li>The law is discarded{law.dilemma ? ' and its “if failed” penalty applies' : ''}.</li>
              <li>{ol !== null ? <>{playerName(s, ol)} (Opposition Leader) becomes Prime Minister and nudges the policy one space.</> : 'With no opposition leader the Prime Minister stays and no policy is enacted.'}</li>
            </>
          )}
        </ul>
      </div>
    </div>
  )
}

registerView('parl_vote', (p) => {
  const v = voteInfo(p.state)
  const key = `${p.pending.player}:${v?.round}:${v?.idx}:${p.state.parliament.current?.support}`
  return { node: <VoteComposer key={key} {...p} />, handled: where(p.options, (a) => a.type === 'parl_vote' && !a.bonus) }
})

// ───────────────────────────── coalition consent ─────────────────────────────
function Coalition(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const voter = pending.data.voter as PlayerId
  const co = voteInfo(s)?.coalition
  const v = voteInfo(s)
  const you = pending.player as PlayerId
  const yes = options.findIndex((a) => a.type === 'parl_coalition' && a.consent === true)
  const no = options.findIndex((a) => a.type === 'parl_coalition' && a.consent === false)
  const had = v?.against[you] ?? 0
  const ol = s.parliament.oppositionLeader
  return (
    <div class="pv">
      <ParliamentPanel s={s} you={you} compact />
      <p class="pv-intro">
        <PlayerTag s={s} id={voter} you={you} /> wants to cast votes <b>against the law on your behalf</b>
        {co ? <> ({co.cash ? `£${co.cash} cash` : 'no cash'}{co.cards.length ? ` and ${plural(co.cards.length, 'enterprise card')}` : ''})</> : null}.
      </p>
      <Callout tone="info" icon="vote">
        If you consent, you join the opposition and these votes count toward <b>your</b> total (now {had}) in the race to be Opposition Leader{ol !== null ? `, currently ${ol === you ? 'you' : playerName(s, ol)}` : ''}. The Opposition Leader becomes Prime Minister if the law fails. You will not be able to vote for the law afterwards. If you refuse, {playerName(s, voter)} takes their turn again.
      </Callout>
      <div class="pv-actions">
        <button type="button" class="btn primary" disabled={yes < 0} onClick={() => act(options[yes]!)}>Consent to the coalition</button>
        <button type="button" class="btn" disabled={no < 0} onClick={() => act(options[no]!)}>Refuse</button>
      </div>
    </div>
  )
}
registerView('parl_coalition', (p) => ({ node: <Coalition {...p} />, handled: where(p.options, (a) => a.type === 'parl_coalition') }))

// ───────────────────────────── another round? ─────────────────────────────
function Continue(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const cur = s.parliament.current
  const support = Number(pending.data.support ?? cur?.support ?? 0)
  const again = options.findIndex((a) => a.type === 'parl_continue' && a.again === true)
  const stop = options.findIndex((a) => a.type === 'parl_continue' && a.again === false)
  const passing = support >= 0
  const ol = s.parliament.oppositionLeader
  const close = Math.abs(support + 0.5) <= 3
  return (
    <div class="pv">
      <ParliamentPanel s={s} you={pending.player} />
      <div class={`pv-preview ${passing ? 'ok' : 'bad'}`}>
        Everyone has voted. At support <b>{supportText(support)}</b> the law would <b>{passing ? 'PASS' : 'FAIL'}</b>.
        {!passing && ol !== null ? ` ${playerName(s, ol)} would become Prime Minister.` : ''}
        {close ? ' It is close: one more round could swing it either way.' : ''}
      </div>
      <p class="small muted">Another round lets everyone vote again (more cash, more enterprises), but opponents get the same chance to respond. If nobody casts a vote in the round, it is resolved.</p>
      <div class="pv-actions">
        <button type="button" class="btn primary" disabled={stop < 0} onClick={() => act(options[stop]!)}>Resolve the vote: {passing ? 'passes' : 'fails'}</button>
        <button type="button" class="btn" disabled={again < 0} onClick={() => act(options[again]!)}>Another round of voting</button>
      </div>
    </div>
  )
}
registerView('parl_continue', (p) => ({ node: <Continue {...p} />, handled: where(p.options, (a) => a.type === 'parl_continue') }))
