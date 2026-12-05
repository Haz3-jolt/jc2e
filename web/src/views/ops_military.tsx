// Military Affairs: transfer pieces between Armies, assign officers-in-training, appoint Commanders.
import { commanderCandidates, totalPieces } from '../../../engine/src/ops/military.js'
import type { Action, GameState, PlayerId, Presidency } from '../../../engine/src/types.js'
import { PRESIDENCIES } from '../../../engine/src/types.js'
import { Figure, OfficeHead, PieceDisc, Rule, Tok } from '../components/ArtKit.js'
import { Callout } from '../components/ui.js'
import { playerName } from '../lib/format.js'
import { registerView, where } from './registry.js'
import { ArmyBanner, Officers, Regiments, TransferPicker, Who, presName, type MoveCol } from './ops_common.js'
import { useState } from 'preact/hooks'
import { add, armyBoxAnchor, newPlan, officerAnchor, regimentAnchor, specOf } from './people_targets.js'
import { PeopleTargets } from './people_targets_ui.js'
import { useTableTargets } from './table_targets.js'
import { regionName } from '../lib/format.js'

/** Board control for Military Transfers: click a piece in its Army box, then the Army box it goes to (the destinations are the engine's transfer options). */
export interface TransferSrc { from: string; kind: string; owner?: number }
function TransferBoard(p: { state: GameState; options: Action[] }) {
  const [src, setSrc] = useState<TransferSrc | null>(null)
  useTableTargets(transferSpec(p.state, p.options, src, setSrc))
  return null
}
export function transferSpec(s: GameState, options: Action[], src: TransferSrc | null, setSrc: (v: TransferSrc | null) => void) {
  const pieceAt = (from: string, kind: string, owner?: number) => (kind === 'officer' ? officerAnchor(s, from, owner!, 0, false) : regimentAnchor(s, from, false))
  const pick = ((from: string, kind: string, owner: number | undefined) => setSrc(src && src.from === from && src.kind === kind && src.owner === owner ? null : { from, kind, owner }))
  const plan = newPlan()
  const local: Record<string, { label?: string; onPick: () => void }> = {}
  const seen = new Set<string>()
  options.forEach((o, i) => {
    if (o.type !== 'transfer') return
    const from = String(o.from)
    const kind = String(o.kind)
    const owner = o.owner === undefined ? undefined : Number(o.owner)
    const key = `${from}|${kind}|${owner}`
    if (!seen.has(key)) {
      seen.add(key)
      const anchor = pieceAt(from, kind, owner)
      const mine = src !== null && src.from === from && src.kind === kind && src.owner === owner
      if (anchor && (src === null || mine)) local[anchor] = { label: mine ? 'Moving' : kind === 'officer' ? `Move ${playerName(s, owner!)}'s officer` : 'Move regiment', onPick: () => pick(from, kind, owner) }
    }
    if (src && src.from === from && src.kind === kind && src.owner === owner) add(plan, armyBoxAnchor(String(o.to)), i, `To the Army of ${regionName(String(o.to))}`)
  })
  return specOf(plan, local, { focus: ['armies'] })
}

function roster(s: GameState, army: Presidency) {
  const a = s.armies[army]
  const officers = new Map<PlayerId, number>()
  let regiments = 0
  let allies = 0
  let alliesReady = 0
  const allyIds: { id: string; ready: boolean }[] = []
  for (const pc of a.pieces) {
    if (pc.kind === 'officer') officers.set(pc.owner, (officers.get(pc.owner) ?? 0) + 1)
    else if (pc.kind === 'regiment') regiments++
    else {
      allies++
      allyIds.push({ id: pc.id, ready: !pc.exhausted })
      if (!pc.exhausted) alliesReady++
    }
  }
  return { commander: a.commander, officers, regiments, allies, alliesReady, allyIds }
}

/** One Army's current make-up: the real Army box banner, the Commander and officers as family discs, regiment and alliance tokens. */
export function ArmyCard(p: { s: GameState; army: Presidency; add?: PlayerId; compact?: boolean }) {
  const r = roster(p.s, p.army)
  return (
    <div class="mil">
      <ArmyBanner army={p.army} />
      <div class="mil-line"><span class="mil-k">Commander</span> {r.commander === null ? <span class="vacant">none</span> : <><PieceDisc state={p.s} owner={r.commander} icon="commander" size={26} /><Who s={p.s} id={r.commander} /></>}</div>
      <div class="mil-line">
        <span class="mil-k">Officers</span>
        {r.officers.size === 0 && p.add === undefined ? <span class="muted small">none</span> : null}
        {[...r.officers].map(([o, n]) => <span key={o} class="mil-off"><Officers s={p.s} owner={o} n={n} size={24} /><Who s={p.s} id={o} n={n} /></span>)}
        {p.add !== undefined ? <span class="mil-new"><PieceDisc state={p.s} owner={p.add} icon="officer" size={24} ghost title="the new officer" /><Who s={p.s} id={p.add} /></span> : null}
      </div>
      <div class="mil-line"><span class="mil-k">Regiments</span> <Regiments n={r.regiments} size={26} /></div>
      {r.allies ? (
        <div class="mil-line">
          <span class="mil-k">Alliances</span>
          <span class="tok-row">
            {r.allyIds.map((x, i) => <Tok key={i} k={`tokens/alliance_${x.id}`} width={30} alt={`${x.id.replace(/_/g, ' ')}${x.ready ? '' : ' (not ready)'}`} class={x.ready ? '' : 'tok-dim'} loading="eager" />)}
          </span>
          <span class="small muted">{r.alliesReady}/{r.allies} bought</span>
        </div>
      ) : null}
    </div>
  )
}

registerView('ops_military_transfer', ({ state: s, pending, options, act }) => {
  const used = (pending.data as { used: number }).used
  const skip = options.findIndex((a) => a.type === 'skip')
  const mv = new Map<string, { dest: string; idx: number }[]>()
  options.forEach((a, i) => {
    if (a.type !== 'transfer') return
    const k = `${a.from}|${a.kind === 'officer' ? `officer:${a.owner}` : 'regiment'}`
    mv.set(k, [...(mv.get(k) ?? []), { dest: a.to, idx: i }])
  })
  const cols: MoveCol[] = PRESIDENCIES.map((army) => {
    const r = roster(s, army)
    return {
      id: army,
      title: `Army of ${presName(army)}`,
      sub: <>Commander: {r.commander === null ? 'none' : <Who s={s} id={r.commander} />}</>,
      pieces: [
        ...[...r.officers].map(([o, n]) => ({ key: `officer:${o}`, label: <><PieceDisc state={s} owner={o} icon="officer" size={22} /><Who s={s} id={o} n={n} /></>, moves: mv.get(`${army}|officer:${o}`) ?? [] })),
        ...(r.regiments ? [{ key: 'regiment', label: <><Tok k="tokens/regiment" width={24} alt="" fallback={null} loading="eager" />Regiment ×{r.regiments}</>, moves: mv.get(`${army}|regiment`) ?? [] }] : []),
      ],
      extra: <><ArmyBanner army={army} />{r.allies ? <div class="small muted">{r.alliesReady}/{r.allies} local alliances (cannot move)</div> : null}</>,
    }
  })
  return {
    node: (
      <div class="ops-view ak">
        <TransferBoard state={s} options={options} />
        <OfficeHead office="military_affairs" title="Military Affairs"><div class="ak-figs"><Figure label="Transfers used">{used} / 2</Figure></div><span class="ev-note">At most two transfers.</span></OfficeHead>
        <TransferPicker groups={[{ title: 'Armies', cols }]} destName={(d) => `Army of ${presName(d)}`} noun="officer or regiment" onMove={(i) => act(options[i]!)} />
        <div class="small muted">Moved pieces return to the ready (top) half of their Army box. The Commander cannot be moved.</div>
        {skip >= 0 ? <div class="ops-actions"><button class="btn primary" onClick={() => act(options[skip]!)}>{used === 0 ? 'No transfers' : 'Done transferring'}</button></div> : null}
      </div>
    ),
    handled: where(options, (a) => a.type === 'transfer' || a.type === 'skip'),
  }
})

function futureLeaders(s: GameState, army: Presidency, owner: PlayerId): PlayerId[] {
  const a = s.armies[army]
  const s2 = { ...s, armies: { ...s.armies, [army]: { ...a, pieces: [...a.pieces, { kind: 'officer', owner, exhausted: false }] } } } as GameState
  return commanderCandidates(s2, army)
}

registerView('ops_military_assign', ({ state: s, pending, options, act }) => {
  const owner = (pending.data as { owner: PlayerId }).owner
  const waiting = s.officersInTraining.length
  const me = pending.player
  return {
    node: (
      <div class="ops-view ak">
        <PeopleTargets state={s} pending={pending} options={options} act={act} viewer={null} />
        <Callout tone="info" icon="officer_in_training">
          Assign <Who s={s} id={owner} poss /> officer-in-training{owner === me ? ' (your own)' : ''} to an Army. {waiting > 1 ? `${waiting - 1} more waiting after this one. ` : ''}Each officer costs the Company £1 a turn, and whoever has the most pieces in an Army can become its Commander.
        </Callout>
        <div class="mil-grid">
          {options.flatMap((a, i) => {
            if (a.type !== 'assign') return []
            const army = a.army as Presidency
            const cur = s.armies[army].commander
            const lead = futureLeaders(s, army, owner)
            const note =
              lead.length === 0
                ? cur === null ? 'No Commander yet.' : `${playerName(s, cur)} stays Commander.`
                : lead.length === 1
                  ? lead[0] === cur ? `${playerName(s, cur)} stays Commander.` : `${playerName(s, lead[0])} would become Commander.`
                  : `Tie for Commander: ${lead.map((x) => playerName(s, x)).join(' or ')} (you choose).`
            return [
              <button type="button" key={i} class="mil-opt" onClick={() => act(a)} aria-label={`Assign to the Army of ${presName(army)}`}>
                <ArmyCard s={s} army={army} add={owner} />
                <span class="mil-note small">{note}</span>
                <span class="btn primary">Assign to {presName(army)}</span>
              </button>,
            ]
          })}
        </div>
      </div>
    ),
    handled: where(options, (a) => a.type === 'assign'),
  }
})

registerView('ops_military_commander', ({ state: s, pending, options, act }) => {
  const army = (pending.data as { army: Presidency }).army
  const cur = s.armies[army].commander
  return {
    node: (
      <div class="ops-view ak">
        <PeopleTargets state={s} pending={pending} options={options} act={act} viewer={null} />
        <ArmyCard s={s} army={army} />
        <>
          <Rule>{`Who commands the Army of ${presName(army)}? (tied for the most pieces)`}</Rule>
          <div class="ops-choices">
            {options.flatMap((a, i) =>
              a.type !== 'appoint' ? [] : [
                <button type="button" class="choicecard cmd" key={i} onClick={() => act(a)}>
                  <PieceDisc state={s} owner={a.who} icon="commander" size={40} />
                  <span class="cc-title"><Who s={s} id={a.who} />{a.who === pending.player ? ' (you)' : ''}</span>
                  <span class="cc-cost">{totalPieces(s, army, a.who)} {totalPieces(s, army, a.who) === 1 ? 'piece' : 'pieces'}</span>
                  <span class="cc-sub">{cur === null ? 'The Army has no Commander.' : `${playerName(s, cur)} goes back to being an officer.`} One of their officers takes the Commander slot.</span>
                </button>,
              ],
            )}
          </div>
        </>
      </div>
    ),
    handled: where(options, (a: Action) => a.type === 'appoint'),
  }
})
