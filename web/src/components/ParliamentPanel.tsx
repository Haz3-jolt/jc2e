// The vote in progress: the law, the support meter (−10…+10 with the Pass line), who has voted and the Opposition Leader.
// Used inside the Parliament decision views (voting, coalition consent, continue/resolve).
import { LAWS } from '../../../engine/src/data/index.js'
import { hasAsset } from '../lib/assets.js'
import { faceKey } from '../lib/cardfaces.js'
import { CardThumb } from './CardParts.js'
import { useManifestTick } from './Art.js'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { playerColor, playerName } from '../lib/format.js'
import { SpaceChip, SupportBadge, voteInfo } from '../views/parl_shared.js'
import '../styles/views_parl.css'

export const supportText = (n: number): string => (n > 0 ? `+${n}` : String(n))

/** Horizontal support track: cells −10…+10, a Pass line between −1 and 0, a marker for the current support and an optional ghost for a preview. */
export function SupportMeter(p: { value: number; preview?: number | null }) {
  const cells: number[] = []
  for (let v = -10; v <= 10; v++) cells.push(v)
  const clamp = (v: number) => Math.max(-10, Math.min(10, v))
  const pos = (v: number) => `${((clamp(v) + 10.5) / 21) * 100}%`
  const show = p.preview !== undefined && p.preview !== null && p.preview !== p.value
  const verdict = (v: number) => (v >= 0 ? 'passes' : 'fails')
  return (
    <div class="pv-meter" role="meter" aria-valuemin={-10} aria-valuemax={10} aria-valuenow={clamp(p.value)} aria-label={`Support ${p.value}, the law ${verdict(p.value)}`}>
      <div class="pv-meter-track">
        {cells.map((v) => <i key={v} class={`${v < 0 ? 'neg' : 'pos'} ${v === 0 ? 'zero' : ''} ${v % 5 === 0 ? 'tick' : ''}`} />)}
        <span class="pv-passline" aria-hidden="true" />
        {show ? <span class="pv-mk ghost" style={{ left: pos(p.preview!) }}><b>{supportText(p.preview!)}</b></span> : null}
        <span class={`pv-mk ${p.value >= 0 ? 'ok' : 'bad'}`} style={{ left: pos(p.value) }}><b>{supportText(p.value)}</b></span>
      </div>
      <div class="pv-meter-axis small muted" aria-hidden="true">
        <span>−10</span><span class="bad">fails ← −1 | 0 → passes</span><span>+10</span>
      </div>
    </div>
  )
}

export function VoterStrip(p: { s: GameState; you?: PlayerId | null }) {
  const s = p.s
  const v = voteInfo(s)
  if (!v) return null
  const pm = s.parliament.pm
  const ol = s.parliament.oppositionLeader
  return (
    <ol class="pv-voters" aria-label={`Voting order, round ${v.round}`}>
      {v.order.map((id, i) => {
        const stance = v.stance[id]
        const against = v.against[id] ?? 0
        const state = i < v.idx ? 'done' : i === v.idx ? 'now' : 'wait'
        return (
          <li key={id} class={`pv-voter ${state} ${p.you === id ? 'you' : ''}`} style={{ '--pc': playerColor(s, id) }}>
            <span class="pv-v-name"><i class="dot" />{playerName(s, id)}{p.you === id && playerName(s, id).toLowerCase() !== 'you' ? ' (you)' : ''}</span>
            <span class="pv-v-badges">
              {id === pm ? <span class="pv-tag pm" title="Prime Minister (cannot vote against)">PM</span> : null}
              {id === ol ? <span class="pv-tag ol" title="Opposition Leader: cast the most votes against">Opposition Leader</span> : null}
              {stance === 'against' ? <span class="pv-tag against">against, {against}</span> : stance === 'for' ? <span class="pv-tag for">for</span> : null}
              {state === 'now' ? <span class="pv-tag now">voting</span> : state === 'wait' ? <span class="pv-tag wait">to vote</span> : <span class="pv-tag wait">{stance ? 'voted' : 'abstained'}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function ParliamentPanel(p: { s: GameState; preview?: number | null; you?: PlayerId | null; compact?: boolean; hideText?: boolean }) {
  useManifestTick()
  const s = p.s
  const cur = s.parliament.current
  if (!cur) return null
  const law = LAWS[cur.lawId]
  const v = voteInfo(s)
  const art = hasAsset(faceKey(cur.lawId))
  return (
    <section class="pv-panel" aria-label="Vote in progress">
      <div class={`pv-panel-top ${art ? 'art' : ''}`}>
        {art ? <CardThumb id={cur.lawId} size={p.compact ? 'md' : 'lg'} setLabel="On the floor of Parliament" /> : null}
        <div class="pv-panel-main">
          <header class="pv-panel-head">
            <span class="pv-eyebrow">{v?.special ? 'Special session' : 'Parliament'}{v ? `, round ${v.round}` : ''}</span>
            <h3 class="pv-lawname">{law?.name ?? cur.lawId}</h3>
            {law?.dilemma ? <span class="pv-tag dilemma">Dilemma</span> : null}
            <SupportBadge n={cur.support} label="Support" />
          </header>
          {/* the printed card carries the text; it stays here for screen readers */}
          {p.hideText || p.compact ? null : <p class={art ? 'cart-sr' : 'pv-lawtext'}>{law?.text}</p>}
        </div>
      </div>
      <SupportMeter value={cur.support} preview={p.preview} />
      <p class="small muted pv-passrule">Passes at 0 or more; −1 or less fails. Each £1 is a vote{s.company.passedLaws.includes('law_masses_demand_franchise') ? ' (£2 after the franchise law)' : ''}.</p>
      {cur.policyIndex >= 0 ? (
        <div class="pv-policyline"><span class="small muted">Proposed policy:</span> <SpaceChip s={s} index={cur.policyIndex} extra={!!(s.ctx as { extraWindow?: boolean }).extraWindow} /></div>
      ) : v?.special ? <div class="pv-policyline muted small">No policy is attached to this law.</div> : null}
      <VoterStrip s={s} you={p.you} />
    </section>
  )
}
