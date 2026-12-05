// Parliament: choosing the law and the policy, impeachment target, Old Ideas, Deregulation call, Tax Collectors, Board of Control.
// (Views are registered as a side effect of import. Every control only SELECTS one of the engine's options.)
import { useState } from 'preact/hooks'
import { DEBT, DIAL, LAWS, OFFICE_DEFS, STANDING } from '../../../engine/src/data/index.js'
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { CardStack, CardThumb } from '../components/CardParts.js'
import { Callout, Segmented } from '../components/ui.js'
import { hasAsset } from '../lib/assets.js'
import { cardText, faceKey } from '../lib/cardfaces.js'
import { useManifestTick } from '../components/Art.js'
import { TargetIcon } from '../components/Tracks.js'
import { playerName } from '../lib/format.js'
import { useBoardTargets } from '../ui.js'
import { registerView, where, type DecisionProps } from './registry.js'
import { PeopleTargets } from './people_targets_ui.js'
import {
  CONS_NAME, DialRing, EffectTable, Legend, LawBody, LawCard, PlayerTag, PolicyResult, PowerTree, SpaceChip, SupportBadge, TARGET_NAME, effectOn, effectText,
  officeLabel, plural, powerAfter, spaceExplain, spaceTitle,
} from './parl_shared.js'

const isType = (t: string | string[]) => (a: Action) => (Array.isArray(t) ? t.includes(a.type) : a.type === t)
const currentLaw = (s: GameState): string | null => s.parliament.current?.lawId ?? ((s.ctx as { law?: string }).law ?? null)

/** A law as the REAL printed card (dilemma banner, support, policy icon, text all on the card) with where the dial would land underneath. Falls back to the text card while the art is unavailable. */
function LawArt(p: { lawId: string; s: GameState; set: string[]; index: number; setLabel: string; children?: preact.ComponentChildren }) {
  useManifestTick()
  const l = LAWS[p.lawId]!
  if (!hasAsset(faceKey(p.lawId))) return <LawCard lawId={p.lawId} s={p.s} showPolicy>{p.children}</LawCard>
  return (
    <article class={`pv-lawart ${l.dilemma ? 'dilemma' : ''}`} aria-label={l.name}>
      <CardThumb id={p.lawId} size="xl" set={p.set.map((id) => ({ id }))} index={p.index} setLabel={p.setLabel} />
      <span class="cart-sr">{l.name}. {cardText(p.lawId)}</span>
      {l.dilemma ? <span class="pv-tag dilemma" title="A dilemma must be brought to a vote, and has an effect if it fails">Dilemma</span> : null}
      <PolicyResult s={p.s} lawId={p.lawId} />
      {p.children ? <div class="pv-lawfoot">{p.children}</div> : null}
    </article>
  )
}

// ───────────────────────────── parl_law ─────────────────────────────
function LawChoice(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const revealed = pending.data.revealed as string[]
  const canDraw = !!pending.data.canDraw
  const left = s.parliament.lawDeck.length + s.parliament.lawDiscard.length
  const inEffect = s.company.passedLaws
  const drawIdx = options.findIndex(isType('parl_draw'))
  return (
    <div class="pv">
      <p class="pv-intro">
        You are Prime Minister. Pick the law to put to a vote. You may reveal up to three, one at a time, and the rest are discarded. If a <b>dilemma</b> comes up you must take it.
      </p>
      <div class="pv-laws pv-laws-art">
        {revealed.map((id, k) => {
          const i = options.findIndex((a) => a.type === 'parl_select' && a.law === id)
          const l = LAWS[id]!
          return (
            <LawArt key={id} lawId={id} s={s} set={revealed} index={k} setLabel="Laws you have drawn">
              <button type="button" class="btn primary" disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)} aria-label={`Bring “${l.name}” to a vote`} title={`Bring “${l.name}” to a vote`}>
                Put to a vote
              </button>
            </LawArt>
          )
        })}
        {drawIdx >= 0 ? (
          <div class="pv-draw">
            <button type="button" class="btn" onClick={() => act(options[drawIdx]!)}>Reveal another law</button>
            <span class="small muted">{revealed.length} of 3 revealed, {left} left in the deck and discard. A dilemma would force your hand.</span>
          </div>
        ) : !canDraw && revealed.length >= 3 ? <p class="small muted">You have revealed three laws and must choose one.</p> : null}
      </div>
      {inEffect.length ? (
        <details class="pv-details">
          <summary>Laws already in effect ({inEffect.length})</summary>
          <CardStack cards={inEffect.map((id) => ({ id }))} size="md" overlap={0.5} label="Laws already in effect" />
        </details>
      ) : null}
    </div>
  )
}
registerView('parl_law', (p) => ({ node: <LawChoice {...p} />, handled: where(p.options, isType(['parl_select', 'parl_draw'])) }))

// ───────────────────────────── parl_old_ideas ─────────────────────────────
function OldIdeas(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const cands = pending.data.candidates as string[]
  return (
    <div class="pv">
      <p class="pv-intro">Old Ideas Made New! Revive any law from the discard pile (dilemmas included) and put it to a vote instead. Afterwards every discard, this turn's laws and this card are shuffled back into the deck.</p>
      <div class="pv-laws pv-laws-art">
        {cands.map((id, k) => {
          const i = options.findIndex((a) => a.type === 'parl_old_ideas' && a.law === id)
          return (
            <LawArt key={id} lawId={id} s={s} set={cands} index={k} setLabel="Laws in the discard pile">
              <button type="button" class="btn primary" disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)} aria-label={`Revive “${LAWS[id]!.name}”`} title={`Revive “${LAWS[id]!.name}”`}>Revive</button>
            </LawArt>
          )
        })}
      </div>
    </div>
  )
}
registerView('parl_old_ideas', (p) => ({ node: <OldIdeas {...p} />, handled: where(p.options, isType('parl_old_ideas')) }))

// ───────────────────────────── parl_impeach_pick ─────────────────────────────
function Impeach(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const offices = pending.data.offices as string[]
  const idx: Record<string, number> = {}
  for (const o of offices) {
    const i = options.findIndex((a) => a.type === 'parl_impeach_pick' && a.office === o)
    if (i >= 0) idx[o] = i
  }
  useBoardTargets({ offices: idx, hint: 'Click the office you want to put on trial' })
  const you = pending.player
  return (
    <div class="pv">
      <p class="pv-intro">
        <b>Public Demands Impeachment!</b> Name an officeholder now. If the law <b class="good">passes</b> they are removed and the office goes to the Vacant Offices box. If it <b class="bad">fails</b> the Company's Standing drops a space.
      </p>
      <div class="pv-grid">
        {offices.map((o) => {
          const holder = s.offices[o as keyof typeof s.offices]?.holder
          return (
            <button key={o} type="button" class="pv-pick" disabled={idx[o] === undefined} onClick={() => act(options[idx[o]!]!)}>
              <span class="pv-pick-title">{officeLabel(o)}</span>
              <span class="pv-pick-sub">{holder !== null && holder !== undefined ? <PlayerTag s={s} id={holder} you={you} /> : 'vacant'}</span>
              {holder === you ? <span class="pv-pick-warn">that is your own office</span> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
registerView('parl_impeach_pick', (p) => ({ node: <Impeach {...p} />, handled: where(p.options, isType('parl_impeach_pick')) }))

// ───────────────────────────── policy ─────────────────────────────
function PolicyCard(p: { s: GameState; index: number; dir: 'cw' | 'ccw'; you: PlayerId | null; onPick: () => void; selected?: boolean; extra?: boolean; disabled?: boolean }) {
  const { s, index, you } = p
  const d = DIAL[index]!
  const e = you !== null ? effectOn(s, you, index, p.extra) : null
  let power: string | null = null
  if (d.consequence === 'power') {
    const { next, topAlready } = powerAfter(s.power.tokens, d.target)
    power = topAlready ? `${TARGET_NAME[d.target]} is already on top: the Prime Minister swaps two other markers.` : `${TARGET_NAME[d.target]} swaps with ${TARGET_NAME[next[s.power.tokens.indexOf(d.target)]!]}.`
  }
  return (
    <button type="button" class={`pv-opt c-${d.consequence} ${p.selected ? 'on' : ''}`} onClick={p.onPick} disabled={p.disabled} aria-pressed={p.selected === undefined ? undefined : p.selected}>
      <span class="pv-opt-head"><span class="pv-dir" aria-hidden="true">{p.dir === 'cw' ? '↻' : '↺'}</span> {p.dir === 'cw' ? 'Clockwise' : 'Counter-clockwise'}</span>
      <span class="pv-opt-title"><TargetIcon target={d.target} size={22} /> {spaceTitle(s, index, p.extra)}</span>
      <span class="pv-opt-body">{spaceExplain(s, index, p.extra)}</span>
      {power ? <span class="pv-opt-body">{power}</span> : null}
      {e && d.consequence !== 'power' ? <span class="pv-opt-you">For you: {effectText(e, d.consequence)} <span class="muted small">({plural(e.owned, 'target')}{e.windows ? `, ${plural(e.windows, 'window')}` : ''})</span></span> : null}
    </button>
  )
}

function PolicyChoice(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const cw = pending.data.cw as number
  const ccw = pending.data.ccw as number
  const you = pending.player
  const pick = (dir: 'cw' | 'ccw') => {
    const i = options.findIndex((a) => a.type === 'parl_policy' && a.dir === dir)
    if (i >= 0) act(options[i]!)
  }
  const law = currentLaw(s)
  return (
    <div class="pv">
      {law ? <p class="pv-intro">Choose which way to turn the Policy dial for <b>{LAWS[law]!.name}</b>. If the law passes, this policy is enacted on everyone. The arm stops at the first space that matches the law's icon.</p> : null}
      {/* a dilemma drawn from the deck is forced on the Prime Minister: the policy step is the only place its text is shown */}
      {law && LAWS[law] ? <LawCard lawId={law} s={s} /> : null}
      <div class="pv-dialwrap">
        <DialRing
          s={s}
          current={s.parliament.dial}
          marks={[
            { index: cw, tag: '↻', label: 'Turn clockwise to', onPick: () => pick('cw') },
            { index: ccw, tag: '↺', label: 'Turn counter-clockwise to', onPick: () => pick('ccw') },
          ]}
        />
        <Legend />
      </div>
      <div class="pv-opts">
        <PolicyCard s={s} index={cw} dir="cw" you={you} onPick={() => pick('cw')} />
        <PolicyCard s={s} index={ccw} dir="ccw" you={you} onPick={() => pick('ccw')} />
      </div>
      <div class="vsection-title">Who pays or gains, space by space</div>
      <EffectTable
        s={s}
        you={you}
        columns={[
          { index: cw, head: <span>↻ <SpaceChip s={s} index={cw} /></span> },
          { index: ccw, head: <span>↺ <SpaceChip s={s} index={ccw} /></span> },
        ]}
      />
      {DIAL[cw]!.consequence === 'power' || DIAL[ccw]!.consequence === 'power' ? (
        <details class="pv-details">
          <summary>Power track now</summary>
          <PowerTree tokens={s.power.tokens} highlight={DIAL[cw]!.consequence === 'power' ? DIAL[cw]!.target : DIAL[ccw]!.target} />
        </details>
      ) : null}
    </div>
  )
}
registerView('parl_policy', (p) => ({ node: <PolicyChoice {...p} />, handled: where(p.options, isType('parl_policy')) }))

function FailPolicy(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const cw = pending.data.cw as number
  const ccw = pending.data.ccw as number
  const you = pending.player
  const from = s.parliament.current?.policyIndex ?? s.parliament.dial
  const hasWindowOpt = options.some((a) => a.type === 'parl_fail_policy' && a.window === true)
  const [dir, setDir] = useState<'cw' | 'ccw'>('cw')
  const [win, setWin] = useState(false)
  const find = (d: 'cw' | 'ccw', w: boolean) => options.findIndex((a) => a.type === 'parl_fail_policy' && a.dir === d && !!a.window === w)
  const windowOk = (d: 'cw' | 'ccw') => find(d, true) >= 0
  const chosen = find(dir, win && windowOk(dir))
  const index = dir === 'cw' ? cw : ccw
  const go = (d: 'cw' | 'ccw') => {
    const i = find(d, false)
    if (i >= 0) act(options[i]!)
  }
  return (
    <div class="pv">
      <p class="pv-intro">The law failed, so you take over as Prime Minister. You must still enact a policy: move the dial <b>one space either way</b> from <SpaceChip s={s} index={from} /> and it takes effect on everyone now.</p>
      <div class="pv-dialwrap">
        <DialRing
          s={s}
          current={from}
          selected={hasWindowOpt ? index : null}
          extraWindowAt={win && windowOk(dir) ? index : null}
          marks={[
            { index: cw, tag: '↻', label: 'Move clockwise to', onPick: () => (hasWindowOpt ? setDir('cw') : go('cw')) },
            { index: ccw, tag: '↺', label: 'Move counter-clockwise to', onPick: () => (hasWindowOpt ? setDir('ccw') : go('ccw')) },
          ]}
        />
        <Legend />
      </div>
      <div class="pv-opts">
        <PolicyCard s={s} index={cw} dir="cw" you={you} selected={hasWindowOpt ? dir === 'cw' : undefined} extra={hasWindowOpt && dir === 'cw' && win && windowOk('cw')} onPick={() => (hasWindowOpt ? setDir('cw') : go('cw'))} />
        <PolicyCard s={s} index={ccw} dir="ccw" you={you} selected={hasWindowOpt ? dir === 'ccw' : undefined} extra={hasWindowOpt && dir === 'ccw' && win && windowOk('ccw')} onPick={() => (hasWindowOpt ? setDir('ccw') : go('ccw'))} />
      </div>
      {hasWindowOpt ? (
        <>
          <label class={`pv-check ${windowOk(dir) ? '' : 'off'}`}>
            <input type="checkbox" checked={win && windowOk(dir)} disabled={!windowOk(dir)} onChange={(e) => setWin((e.currentTarget as HTMLInputElement).checked)} />
            <span>Use your <b>Tax Collectors</b> to add a window tax{windowOk(dir) ? '' : ' (not possible on this space)'}</span>
          </label>
          <button type="button" class="btn primary big" disabled={chosen < 0} onClick={() => chosen >= 0 && act(options[chosen]!)}>
            Enact {spaceTitle(s, index, win && windowOk(dir))}
          </button>
        </>
      ) : null}
      <div class="vsection-title">Who pays or gains</div>
      <EffectTable
        s={s}
        you={you}
        columns={[
          { index: cw, head: <span>↻ <SpaceChip s={s} index={cw} /></span> },
          { index: ccw, head: <span>↺ <SpaceChip s={s} index={ccw} /></span> },
        ]}
      />
    </div>
  )
}
registerView('parl_fail_policy', (p) => ({ node: <FailPolicy {...p} />, handled: where(p.options, isType('parl_fail_policy')) }))

// ───────────────────────────── Deregulation special session ─────────────────────────────
function SpecialCall(p: DecisionProps) {
  const { state: s, options, act } = p
  const c = s.company
  const standingLined = STANDING.lined.includes(c.standing)
  const debtLined = DEBT.lined.includes(c.debt)
  const lined = (standingLined ? 1 : 0) + (debtLined ? 1 : 0)
  const writer = s.company.passedLaws.includes('law_writer_privileges')
  const start = (lined >= 2 ? 6 : 2) + (writer ? 5 : 0)
  const yes = options.findIndex((a) => a.type === 'parl_special_call' && a.call === true)
  const no = options.findIndex((a) => a.type === 'parl_special_call' && a.call === false)
  return (
    <div class="pv">
      <p class="pv-intro">The Company is under strain: <b>{[standingLined ? 'Standing' : '', debtLined ? 'Debt' : ''].filter(Boolean).join(' and ')}</b> {lined > 1 ? 'are' : 'is'} on a lined space, so you may call a special session to vote on <b>Deregulation</b>. No policy is attached.</p>
      <div class="pv-law pv-lawart-row">
        {hasAsset(faceKey('law_deregulation')) ? (
          <div class="pv-lawart-head">
            <CardThumb id="law_deregulation" size="xl" />
            <div><SupportBadge n={start} /><span class="cart-sr">{cardText('law_deregulation')}</span></div>
          </div>
        ) : <LawBody lawId="law_deregulation" startSupport={start} />}
        <p class="small muted">Support starts at +2 with one lined marker, +6 with both{writer ? ', and +5 more from Writer Privileges' : ''}. Passing halves Debt, moves Standing to the S space and gives you a passed-law token; the Company loses its trade monopoly and players may start firms. If it fails you remain Prime Minister and Company shares become worth more (±VP).</p>
      </div>
      <div class="pv-actions">
        <button type="button" class="btn primary" onClick={() => yes >= 0 && act(options[yes]!)}>Call the special session</button>
        <button type="button" class="btn" onClick={() => no >= 0 && act(options[no]!)}>Not this turn</button>
      </div>
    </div>
  )
}
registerView('parl_special_call', (p) => ({ node: <SpecialCall {...p} />, handled: where(p.options, isType('parl_special_call')) }))

// ───────────────────────────── Tax Collectors ─────────────────────────────
function WindowTable({ s, index, you }: { s: GameState; index: number; you: PlayerId | null }) {
  return (
    <EffectTable
      s={s}
      you={you}
      columns={[
        { index, head: 'As proposed' },
        { index, extra: true, head: 'With window tax' },
      ]}
    />
  )
}
function TaxColl(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const idx = (pending.data.policyIndex as number) ?? s.parliament.current?.policyIndex ?? 0
  const yes = options.findIndex((a) => a.type === 'parl_taxcoll' && a.add === true)
  const no = options.findIndex((a) => a.type === 'parl_taxcoll' && a.add === false)
  const you = pending.player
  return (
    <div class="pv">
      <p class="pv-intro">Your <b>Tax Collectors</b> may add a window tax to the proposed policy <SpaceChip s={s} index={idx} />. If the law passes, everyone also pays £1 per window icon on their enterprises and prize family members.{you !== s.parliament.pm ? ' The Prime Minister must consent.' : ''}</p>
      <WindowTable s={s} index={idx} you={you} />
      <div class="pv-actions">
        <button type="button" class="btn primary" disabled={yes < 0} onClick={() => act(options[yes]!)}>Add the window tax</button>
        <button type="button" class="btn" disabled={no < 0} onClick={() => act(options[no]!)}>No window tax</button>
      </div>
    </div>
  )
}
registerView('parl_taxcoll', (p) => ({ node: <TaxColl {...p} />, handled: where(p.options, isType('parl_taxcoll')) }))

function TaxCollConsent(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const idx = s.parliament.current?.policyIndex ?? 0
  const owner = s.enterprises['ent_tax_collectors']?.owner ?? null
  const yes = options.findIndex((a) => a.type === 'parl_taxcoll_consent' && a.consent === true)
  const no = options.findIndex((a) => a.type === 'parl_taxcoll_consent' && a.consent === false)
  return (
    <div class="pv">
      <p class="pv-intro">
        {owner !== null ? <PlayerTag s={s} id={owner} you={pending.player} /> : 'The Tax Collectors owner'} wants to use the <b>Tax Collectors</b> to add a window tax to <SpaceChip s={s} index={idx} />. As Prime Minister you decide.
      </p>
      <WindowTable s={s} index={idx} you={pending.player} />
      <div class="pv-actions">
        <button type="button" class="btn" disabled={yes < 0} onClick={() => act(options[yes]!)}>Consent to the window tax</button>
        <button type="button" class="btn primary" disabled={no < 0} onClick={() => act(options[no]!)}>Refuse</button>
      </div>
    </div>
  )
}
registerView('parl_taxcoll_consent', (p) => ({ node: <TaxCollConsent {...p} />, handled: where(p.options, isType('parl_taxcoll_consent')) }))

// ───────────────────────────── Board of Control ─────────────────────────────
function Boc(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const office = pending.data.office as string
  const holder = pending.data.holder as PlayerId
  const yes = options.findIndex((a) => a.type === 'parl_boc' && a.remove === true)
  const no = options.findIndex((a) => a.type === 'parl_boc' && a.remove === false)
  const self = holder === pending.player
  return (
    <div class="pv">
      <p class="pv-intro">
        <b>Board of Control.</b> The {officeLabel(office)} (<PlayerTag s={s} id={holder} you={pending.player} />) has just acted. You may remove them, once per turn.
      </p>
      <Callout tone={self ? 'warn' : 'info'} icon="⚖️">
        Their piece goes back to its supply and the office card joins the Vacant Offices box; it is filled again in the next Hiring phase.{self ? 'This is your own family member.' : `${playerName(s, holder)} loses the office and its income.`} After you use this power it is gone for the turn.
      </Callout>
      <div class="pv-actions">
        <button type="button" class="btn danger" disabled={yes < 0} onClick={() => act(options[yes]!)}>Remove {playerName(s, holder)}</button>
        <button type="button" class="btn primary" disabled={no < 0} onClick={() => act(options[no]!)}>Leave them in office</button>
      </div>
    </div>
  )
}
registerView('parl_boc', (p) => ({ node: <><PeopleTargets {...p} /><Boc {...p} /></>, handled: where(p.options, isType('parl_boc')) }))

void Segmented
void effectText
void LawCard
