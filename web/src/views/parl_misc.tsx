// Parliament: Power swap, unpaid Tax / Window Tax, War Against France, Military Oversight.
import { useState } from 'preact/hooks'
import { PRESIDENCIES } from '../../../engine/src/types.js'
import type { Action, GameState, PlayerId, PolicyTarget, Presidency } from '../../../engine/src/types.js'
import { Callout } from '../components/ui.js'
import { cap, gbp, playerName } from '../lib/format.js'
import { registerView, where, type DecisionProps } from './registry.js'
import { PeopleTargets } from './people_targets_ui.js'
import { add, newPlan, powerAnchor, returnAnchors, specOf } from './people_targets.js'
import { useTableTargets } from './table_targets.js'
import { matAnchor } from '../components/table/mat_layout.js'
import { ItemFace, PlayerTag, PowerTree, TARGET_NAME, armyName, itemInfo, plural, zoneName } from './parl_shared.js'
import { Tok } from '../components/ArtKit.js'
import { RegimentToken, OfficerPiece } from '../components/Pieces.js'
import { shipToken } from './art_ids.js'

const isType = (t: string) => (a: Action) => a.type === t

// ───────────────────────────── Power swap ─────────────────────────────
/** The Power tree on the board: a ring on each swappable marker; the two chosen markers carry the real swap option. */
export function powerSwapSpec(tokens: PolicyTarget[], picked: number[], idx: number, pick: (pos: number) => void) {
  const plan = newPlan()
  const local: Record<string, { label?: string; onPick: () => void }> = {}
  for (const pos of [1, 2, 3]) {
    const anchor = powerAnchor(pos)
    const name = TARGET_NAME[tokens[pos]!]
    if (idx >= 0 && picked.includes(pos)) add(plan, anchor, idx, `Swap ${name}`)
    else local[anchor] = { label: picked.includes(pos) ? `${name}: chosen` : name, onPick: () => pick(pos) }
  }
  return specOf(plan, local)
}
function PowerSwap(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const tokens = (pending.data.tokens as PolicyTarget[]) ?? s.power.tokens
  const [picked, setPicked] = useState<number[]>([])
  const pick = (pos: number) => setPicked((cur) => (cur.includes(pos) ? cur.filter((x) => x !== pos) : cur.length >= 2 ? [cur[1]!, pos] : [...cur, pos]))
  const sorted = [...picked].sort((x, y) => x - y)
  const a = picked.length === 2 ? sorted[0]! : -1
  const b = picked.length === 2 ? sorted[1]! : -1
  const idx = options.findIndex((o) => o.type === 'parl_power_swap' && o.a === a && o.b === b)
  const after = [...tokens]
  if (a > 0 && b > 0) [after[a], after[b]] = [after[b]!, after[a]!]
  // the Power tree on the board is the control: click two markers (the pair is then a real option: click either to swap), the third replaces the older pick
  useTableTargets(powerSwapSpec(tokens, picked, idx, pick))
  return (
    <div class="pv">
      <p class="pv-intro">
        <b>{TARGET_NAME[tokens[0]!]}</b> is already on top of the Power track, so you swap any <b>two other</b> markers. Enterprises and shares of a kind score the power printed at their marker's position (2, 1, 0, 0), so a swap changes who is strong at the end.
      </p>
      <div class="pv-twotrees">
        <div>
          <div class="vsection-title">Choose two markers to swap</div>
          <PowerTree tokens={tokens} picked={picked} onPick={pick} disabledPos={[0]} />
        </div>
        {idx >= 0 ? (
          <div>
            <div class="vsection-title">After the swap</div>
            <PowerTree tokens={after} disabledPos={[0, 1, 2, 3]} />
          </div>
        ) : null}
      </div>
      <button type="button" class="btn primary big" disabled={idx < 0} onClick={() => idx >= 0 && act(options[idx]!)}>
        {idx >= 0 ? `Swap ${TARGET_NAME[tokens[a]!]} and ${TARGET_NAME[tokens[b]!]}` : picked.length === 1 ? 'Pick one more marker' : 'Pick two markers'}
      </button>
    </div>
  )
}
registerView('parl_power_swap', (p) => ({ node: <PowerSwap {...p} />, handled: where(p.options, isType('parl_power_swap')) }))

// ───────────────────────────── returning items for unpaid tax ─────────────────────────────
interface Inst { item: string; w: number; key: number }
function ReturnPicker(p: { s: GameState; you: PlayerId; insts: Inst[]; options: Action[]; act: (a: Action) => boolean; kind: 'tax' | 'window'; owed: number; cash: number }) {
  const { s, insts, options, act, kind } = p
  const optItems = (a: Action): string[] => [...((a.items as string[]) ?? [])].sort()
  const toKeys = (items: string[]): number[] => {
    const used = new Set<number>()
    for (const it of items) {
      const hit = insts.find((x) => x.item === it && !used.has(x.key))
      if (hit) used.add(hit.key)
    }
    return [...used]
  }
  const first = options.findIndex((a) => a.type === (kind === 'tax' ? 'parl_tax_return' : 'parl_window_return'))
  const [sel, setSel] = useState<number[]>(() => (first >= 0 ? toKeys((options[first]!.items as string[]) ?? []) : []))
  const chosenItems = sel.map((k) => insts.find((x) => x.key === k)!.item).sort()
  const match = options.findIndex((a) => (a.type === 'parl_tax_return' || a.type === 'parl_window_return') && optItems(a).join('|') === chosenItems.join('|'))
  const need = first >= 0 ? optItems(options[first]!).length : 0
  const retW = sel.reduce((n, k) => n + (insts.find((x) => x.key === k)?.w ?? 0), 0)
  const toggle = (k: number) => setSel((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]))
  const pays = kind === 'tax' ? Math.min(p.cash, insts.length) : p.owed - retW
  // the pieces on the printed board (Company shares in the Court, family members on prizes) are clickable: click = give it back / keep it
  const onBoard = returnAnchors(s, p.you, insts)
  const local: Record<string, { label?: string; onPick: () => void }> = {}
  for (const x of insts) { const a = onBoard[x.key]; if (a) local[a] = { label: sel.includes(x.key) ? 'Returned (click to keep)' : 'Return it', onPick: () => toggle(x.key) } }
  // enterprises lie on your own mat: a ring on each card there (the dock raises the mat when every pick is on it)
  for (const x of insts) if (s.enterprises[x.item]?.owner === p.you) local[matAnchor.ent(x.item)] = { label: sel.includes(x.key) ? 'Returned (click to keep)' : 'Return it', onPick: () => toggle(x.key) }
  useTableTargets(specOf(newPlan(), local))
  return (
    <>
      <div class="pv-items ret">
        {insts.map((x) => {
          const info = itemInfo(s, x.item)
          const on = sel.includes(x.key)
          return (
            <ItemFace key={x.key} s={s} item={x.item} on={on} danger onClick={() => toggle(x.key)} size={92}
              caption={<>{kind === 'window' ? <b class="pv-item-votes">{gbp(x.w)}, </b> : null}{on ? `Returned: ${info.loss}` : info.sub || 'keep'}</>} />
          )
        })}
      </div>
      <div class={`pv-preview ${match >= 0 ? 'ok' : 'bad'}`} aria-live="polite">
        {kind === 'tax' ? (
          <>You pay <b>{gbp(pays)}</b> and return <b>{plural(need, 'item')}</b>. Selected {sel.length} of {need}.</>
        ) : (
          <>Returned items cover {gbp(retW)} of the window tax; you pay <b>{gbp(Math.max(0, pays))}</b> and have {gbp(p.cash)}.</>
        )}
        {match < 0 ? <div class="small">{kind === 'window' ? 'You may only return what you cannot afford, and nothing more. Adjust the selection.' : 'Pick exactly the number of items to return from the allowed combinations.'}</div> : null}
      </div>
      <button type="button" class="btn primary big" disabled={match < 0} onClick={() => match >= 0 && act(options[match]!)}>
        Return {sel.length ? sel.map((k) => itemInfo(s, insts.find((x) => x.key === k)!.item).label).join(', ') : 'nothing'}
      </button>
    </>
  )
}

function TaxReturn(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const items = (pending.data.items as string[]).map((item, key) => ({ item, w: 0, key }))
  return (
    <div class="pv">
      <p class="pv-intro">
        Parliament's tax falls on you: <b>{gbp(pending.data.owed as number)}</b>, but you only have <b>{gbp(pending.data.cash as number)}</b>. You pay what you can and the rest goes back to the supply. Choose which.
      </p>
      <ReturnPicker s={s} you={pending.player as PlayerId} insts={items} options={options} act={act} kind="tax" owed={pending.data.owed as number} cash={pending.data.cash as number} />
    </div>
  )
}
registerView('parl_tax_return', (p) => ({ node: <TaxReturn {...p} />, handled: where(p.options, isType('parl_tax_return')) }))

function WindowReturn(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const items = (pending.data.items as { item: string; w: number }[]).map((x, key) => ({ ...x, key }))
  return (
    <div class="pv">
      <p class="pv-intro">
        The window tax is <b>{gbp(pending.data.owed as number)}</b> (£1 per window icon) and you have <b>{gbp(pending.data.cash as number)}</b>. Return enterprises or prize family members until you can pay the rest.
      </p>
      <ReturnPicker s={s} you={pending.player as PlayerId} insts={items} options={options} act={act} kind="window" owed={pending.data.owed as number} cash={pending.data.cash as number} />
    </div>
  )
}
registerView('parl_window_return', (p) => ({ node: <WindowReturn {...p} />, handled: where(p.options, isType('parl_window_return')) }))

// ───────────────────────────── War Against France ─────────────────────────────
function WarShip(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const cands = pending.data.candidates as string[]
  const left = pending.data.left as number
  const you = pending.player
  return (
    <div class="pv">
      <p class="pv-intro">
        <b>War Against France.</b> Choose a ship to lose: <b>{plural(left, 'ship')} left</b> to pick. Family ships go back to their shipyard; Company ships go back to the supply. You are choosing for the whole table, so mind whose ships you take.
      </p>
      <div class="pv-grid">
        {cands.map((c) => {
          const i = options.findIndex((a) => a.type === 'parl_war_ship' && a.item === c)
          const isCo = c.startsWith('company:')
          const name = c.replace(/^ship:/, '')
          const owner = isCo ? null : (s.enterprises[c]?.owner ?? null)
          const where_ = isCo ? c.slice(8) : (s.ships[name]?.location ?? '')
          return (
            <button key={c} type="button" class="pv-pick" disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)}>
              <span class="pv-pick-title"><Tok k={isCo ? 'tokens/ship_company' : shipToken(name, s.ships[name]?.fatigued)} width={30} alt="" fallback={null} loading="eager" /> {isCo ? 'Company ship' : name}</span>
              <span class="pv-pick-sub">{isCo ? zoneName(where_) : <>{owner !== null ? <PlayerTag s={s} id={owner} you={you} /> : 'unowned'}, {zoneName(where_)}</>}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
registerView('parl_war_ship', (p) => ({ node: <><PeopleTargets {...p} /><WarShip {...p} /></>, handled: where(p.options, isType('parl_war_ship')) }))

function WarArmy(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const cands = pending.data.candidates as string[]
  const left = pending.data.left as number
  const you = pending.player
  return (
    <div class="pv">
      <p class="pv-intro">
        <b>War Against France.</b> Choose an officer or regiment to return to its supply: <b>{plural(left, 'piece')} left</b>. Pieces that have already acted this turn go first.
      </p>
      {PRESIDENCIES.map((army) => {
        const mine = cands.filter((c) => c.split(':')[1] === army)
        if (!mine.length) return null
        const a = s.armies[army]
        return (
          <div key={army} class="pv-armygroup">
            <div class="vsection-title">{armyName(army)}, {plural(a.pieces.filter((x) => x.kind === 'regiment').length, 'regiment')}{a.commander !== null ? `, Commander ${playerName(s, a.commander)}` : ''}</div>
            <div class="pv-grid">
              {mine.map((c) => {
                const [kind, , owner] = c.split(':')
                const i = options.findIndex((o) => o.type === 'parl_war_army' && o.item === c)
                return (
                  <button key={c} type="button" class="pv-pick" disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)}>
                    <span class="pv-pick-title">{kind === 'regiment' ? <><RegimentToken size={28} /> Regiment</> : <><OfficerPiece s={s} owner={Number(owner)} size={28} /> Officer</>}</span>
                    <span class="pv-pick-sub">{kind === 'regiment' ? 'Company army' : <PlayerTag s={s} id={Number(owner)} you={you} />}</span>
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
registerView('parl_war_army', (p) => ({ node: <><PeopleTargets {...p} /><WarArmy {...p} /></>, handled: where(p.options, isType('parl_war_army')) }))

// ───────────────────────────── Military Oversight ─────────────────────────────
const armyOf = (s: GameState, a: Presidency) => {
  const ar = s.armies[a]
  const officers: Record<number, number> = {}
  for (const pc of ar.pieces) if (pc.kind === 'officer') officers[pc.owner] = (officers[pc.owner] ?? 0) + 1
  return { commander: ar.commander, officers, regiments: ar.pieces.filter((x) => x.kind === 'regiment').length }
}
function Officers({ s, officers, you }: { s: GameState; officers: Record<number, number>; you: PlayerId | null }) {
  const ids = Object.keys(officers).map(Number)
  if (!ids.length) return <span class="muted">no officers</span>
  return <>{ids.map((id) => <span key={id} class="pv-officer"><PlayerTag s={s} id={id} you={you} />{officers[id]! > 1 ? ` ×${officers[id]}` : ''}</span>)}</>
}

function MoDemote(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const armies = pending.data.armies as Presidency[]
  const none = options.findIndex((a) => a.type === 'parl_mo_demote' && (a.army === null || a.army === undefined))
  const you = pending.player
  return (
    <div class="pv">
      <p class="pv-intro">
        <b>Military Oversight.</b> Military Affairs has acted. You may demote one Commander to an ordinary officer and then appoint a new Commander from that army's officers (the demoted player is among them). Appointing your own officer needs the others' consent.
      </p>
      <div class="pv-grid">
        {armies.map((army) => {
          const i = options.findIndex((a) => a.type === 'parl_mo_demote' && a.army === army)
          const info = armyOf(s, army)
          return (
            <button key={army} type="button" class="pv-pick" disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)}>
              <span class="pv-pick-title">{armyName(army)}</span>
              <span class="pv-pick-sub">Commander {info.commander !== null ? <PlayerTag s={s} id={info.commander} you={you} /> : 'none'}</span>
              <span class="pv-pick-sub">Officers: <Officers s={s} officers={info.officers} you={you} />, {plural(info.regiments, 'regiment')}</span>
              <span class="pv-pick-warn">Demote this Commander</span>
            </button>
          )
        })}
      </div>
      <button type="button" class="btn primary" disabled={none < 0} onClick={() => none >= 0 && act(options[none]!)}>Keep every Commander</button>
    </div>
  )
}
registerView('parl_mo_demote', (p) => ({ node: <><PeopleTargets {...p} /><MoDemote {...p} /></>, handled: where(p.options, isType('parl_mo_demote')) }))

function MoAppoint(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const army = pending.data.army as Presidency
  const cands = pending.data.candidates as PlayerId[]
  const info = armyOf(s, army)
  const you = pending.player
  return (
    <div class="pv">
      <p class="pv-intro">Appoint the new Commander of the <b>{armyName(army)}</b> from its officers. {cands.includes(you as number) ? 'Choosing your own officer needs the consent of the other officer owners.' : ''}</p>
      <div class="pv-grid">
        {cands.map((who) => {
          const i = options.findIndex((a) => a.type === 'parl_mo_appoint' && a.who === who)
          return (
            <button key={who} type="button" class="pv-pick" disabled={i < 0} onClick={() => i >= 0 && act(options[i]!)}>
              <span class="pv-pick-title"><PlayerTag s={s} id={who} you={you} /></span>
              <span class="pv-pick-sub">{plural(info.officers[who] ?? 1, 'officer')} in this army</span>
              {who === you ? <span class="pv-pick-warn">your own family: needs consent</span> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
registerView('parl_mo_appoint', (p) => ({ node: <><PeopleTargets {...p} /><MoAppoint {...p} /></>, handled: where(p.options, isType('parl_mo_appoint')) }))

function MoConsent(p: DecisionProps) {
  const { state: s, pending, options, act } = p
  const cand = pending.data.candidate as PlayerId
  const army = (s.ext as { parliament?: { mo?: { army?: string } } }).parliament?.mo?.army
  const yes = options.findIndex((a) => a.type === 'parl_mo_consent' && a.consent === true)
  const no = options.findIndex((a) => a.type === 'parl_mo_consent' && a.consent === false)
  return (
    <div class="pv">
      <p class="pv-intro">
        <PlayerTag s={s} id={cand} you={pending.player} />, the Prime Minister, wants to promote their <b>own</b> officer to Commander{army ? <> of the <b>{armyName(army)}</b></> : ''}. This is nepotism, so every other officer owner must consent.
      </p>
      <Callout tone="info" icon="officer">If you refuse, the Prime Minister must appoint someone else from the officers (or leave the army without a Commander).</Callout>
      <div class="pv-actions">
        <button type="button" class="btn" disabled={yes < 0} onClick={() => act(options[yes]!)}>Consent</button>
        <button type="button" class="btn primary" disabled={no < 0} onClick={() => act(options[no]!)}>Refuse</button>
      </div>
    </div>
  )
}
registerView('parl_mo_consent', (p) => ({ node: <><PeopleTargets {...p} /><MoConsent {...p} /></>, handled: where(p.options, isType('parl_mo_consent')) }))

void cap
