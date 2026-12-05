// Commander decisions: buying local alliances (and the President's consent) and the Deploy action (rules p22-23).
import { useEffect, useMemo, useState } from 'preact/hooks'
import { ALLIANCE_BY_ID, REGION_DEFS } from '../../../engine/src/data/index.js'
import type { Action, ArmyPiece, GameState, Pending, PlayerId, Presidency, RegionId } from '../../../engine/src/types.js'
import { AllianceToken, PieceToken, Pic, RegionEmblem } from '../components/Pieces.js'
import { Callout, OddsBar, Section } from '../components/ui.js'
import { atLeastOneSix, checkOdds, pct } from '../lib/odds.js'
import { playerName, regionName } from '../lib/format.js'
import { useBoardTargets } from '../ui.js'
import { DicePips, Facts, Outcome, Who } from './pres_bits.js'
import {
  closedOrders, deployReach, deployStrength, empireOthers, findPiecesOption, hasLaw, lootBase, lootPreview, pieceDice, presName, presTreasury, presidentOfPres, readyDice, sameSet,
} from './pres_lib.js'
import { registerView, where } from './registry.js'
import { PeopleTargets } from './people_targets_ui.js'
import { add, newPlan, specOf } from './people_targets.js'
import { useTableTargets } from './table_targets.js'
import { armyPieceAnchor } from '../components/table/layers/armies_slots.js'

interface P {
  state: GameState
  pending: Pending
  options: Action[]
  act: (a: Action) => boolean
}
const allianceName = (id: string): string => ALLIANCE_BY_ID[id]?.name ?? id
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function ArmyFacts({ state, pres }: { state: GameState; pres: Presidency }) {
  const army = state.armies[pres]
  const ready = army.pieces.filter((p) => !p.exhausted)
  return (
    <Facts items={[
      { label: 'Ready dice', value: readyDice(state, pres) },
      { label: 'Officers', value: ready.filter((p) => p.kind === 'officer').length },
      { label: 'Regiments', value: ready.filter((p) => p.kind === 'regiment').length },
      { label: 'Allies', value: ready.filter((p) => p.kind === 'alliance').length },
    ]} />
  )
}

// ───────────────────────────── pres_alliance ─────────────────────────────
function Alliance({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const treasury = presTreasury(state, pres)
  const president = presidentOfPres(state, pres)
  const commander = pending.player
  const selfFunded = president === commander
  const buys = options.flatMap((o, i) => (o.type === 'alliance_buy' ? [{ i, id: o.id as string }] : []))
  const done = options.findIndex((o) => o.type === 'alliance_done')
  const dice = readyDice(state, pres)
  const denied = ((state.ctx as { sub?: { cmd?: { denied?: string[] } } }).sub?.cmd?.denied ?? []).filter((id) => !selfFunded && !!ALLIANCE_BY_ID[id])
  return (
    <div class="pr">
      <p class="pr-lede">
        Local alliances add dice to a Deploy (or defend India in the Events phase), but each one works only once, this turn.{' '}
        {selfFunded ? "You are also the President, so you pay from your own treasury." : <>The cost comes from <Who state={state} id={president} />'s treasury, so they must agree.</>}
      </p>
      <Facts items={[
        { label: `${presName(pres)} treasury`, value: `£${treasury}` },
        { label: 'Ready dice now', value: dice },
      ]} />
      <div class="pr-cards">
        {buys.map(({ i, id }) => {
          const a = ALLIANCE_BY_ID[id]!
          return (
            <button key={i} type="button" class="pr-card" onClick={() => act(options[i]!)}>
              <span class="pr-card-head">
                <span class="pr-card-tok" aria-hidden="true"><AllianceToken id={id} size={46} /></span>
                <span class="pr-card-title">{a.name}</span>
                <b class="pr-value">£{a.cost}</b>
              </span>
              <span class="pr-card-line"><DicePips n={a.strength} /> <b>+{a.strength}</b> {a.strength === 1 ? 'die' : 'dice'} for a Deploy (ready dice {dice} → <b>{dice + a.strength}</b>)</span>
              <span class="pr-card-line pr-reach">{(() => {
                const now = deployReach(state, pres, dice).length
                const reach = deployReach(state, pres, dice + a.strength)
                if (!reach.length) return <>Still too few dice for any region to attack{dice + a.strength < 2 ? '' : ' (regions subtract their strength from your dice)'}.</>
                return <>Dice left after the region's strength: {reach.map((x) => `${regionName(x.region)} ${x.net} (${pct(checkOdds(x.net).success)})`).join(', ')}{now ? '' : '. Nothing is within reach without it'}.</>
              })()}</span>
              <span class="pr-card-foot">
                <span>Treasury £{treasury} → £{treasury - a.cost}</span>
                <span>{selfFunded ? 'Paid by you' : 'Asks the President'}</span>
              </span>
            </button>
          )
        })}
      </div>
      {denied.length ? <Callout tone="warn"><Who state={state} id={president} /> refused to fund {denied.map((id) => ALLIANCE_BY_ID[id]?.name ?? id).join(' and ')} this turn.</Callout> : null}
      {treasury < 2 ? <Callout tone="warn">The treasury is nearly empty. Spending it here leaves less for the President's Trade dice.</Callout> : null}
      {done >= 0 ? (
        <div class="pr-actions">
          <button type="button" class="btn primary" onClick={() => act(options[done]!)}>{buys.length ? 'No more alliances – on to Deploy' : 'Continue'}</button>
        </div>
      ) : null}
    </div>
  )
}
registerView('pres_alliance', (p) => ({ node: <><PeopleTargets {...p} /><Alliance {...p} /></>, handled: where(p.options, (a) => a.type === 'alliance_buy' || a.type === 'alliance_done') }))

// ───────────────────────────── pres_alliance_consent ─────────────────────────────
function AllianceConsent({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const id = pending.data.id as string
  const a = ALLIANCE_BY_ID[id]!
  const commander = pending.data.commander as PlayerId
  const treasury = presTreasury(state, pres)
  const yes = options.findIndex((o) => o.type === 'alliance_consent' && o.approve === true)
  const no = options.findIndex((o) => o.type === 'alliance_consent' && o.approve === false)
  return (
    <div class="pr">
      <p class="pr-lede">
        <Who state={state} id={commander} /> commands the Army of {presName(pres)} and wants {a.name} for <b>{a.strength}</b> extra {a.strength === 1 ? 'die' : 'dice'} on a Deploy.
        The £{a.cost} would come out of the {presName(pres)} treasury.
      </p>
      <Facts items={[
        { label: 'Cost', value: `£${a.cost}` },
        { label: 'Treasury now', value: `£${treasury}` },
        { label: 'Treasury after', value: `£${treasury - a.cost}`, tone: treasury - a.cost < 2 ? 'warn' : undefined },
        { label: 'Extra dice', value: `+${a.strength}` },
      ]} />
      <p class="muted small">
        The treasury also pays for your own Trade dice. A successful Deploy brings loot and {state.offices.governor_general.inPlay ? 'a newly Company-controlled region (no new Governor: the Governor General rules)' : 'a new Governorship for the Company'}; a failed one wastes the alliance for this turn. If you refuse, the Commander cannot ask for {a.name} again this turn.
      </p>
      <div class="pr-actions two">
        {yes >= 0 ? <button type="button" class="btn primary big" onClick={() => act(options[yes]!)}>Fund {a.name} (£{a.cost})</button> : null}
        {no >= 0 ? <button type="button" class="btn big" onClick={() => act(options[no]!)}>Refuse</button> : null}
      </div>
    </div>
  )
}
registerView('pres_alliance_consent', (p) => ({ node: <><PeopleTargets {...p} /><AllianceConsent {...p} /></>, handled: where(p.options, (a) => a.type === 'alliance_consent') }))

// ───────────────────────────── pres_deploy ─────────────────────────────
function Deploy({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const dice = readyDice(state, pres)
  const targets = options.flatMap((o, i) => (o.type === 'deploy_target' ? [{ i, r: o.region as RegionId }] : []))
  const stop = options.findIndex((o) => o.type === 'deploy_stop')
  const commander = state.armies[pres].commander
  const treasure = hasLaw(state, 'law_treasure_reform')
  const infos = targets.map(({ i, r }) => {
    const rg = state.regions[r]
    const strength = deployStrength(state, r)
    return { i, r, rg, strength, net: dice - strength, loot: lootBase(state, r), others: empireOthers(state, r) }
  }).sort((a, b) => Number(a.rg.controlled) - Number(b.rg.controlled) || b.loot - a.loot)
  const regions: Record<string, number> = {}
  for (const t of targets) regions[t.r] = t.i
  useBoardTargets({ regions, hint: 'Click a region to Deploy against' })
  return (
    <div class="pr">
      <p class="pr-lede">
        The Commander ({commander !== null ? <Who state={state} id={commander} /> : 'vacant'}) may Deploy as often as pieces allow. Each ready officer or regiment gives a die, allies give their strength, and the region's strength is subtracted.
      </p>
      <ArmyFacts state={state} pres={pres} />
      <div class="pr-cards">
        {infos.map(({ i, r, rg, strength, net, loot, others }) => {
          const o = checkOdds(net)
          const closed = closedOrders(state, r)
          return (
            <button key={i} type="button" class={`pr-card ${rg.controlled ? 'calm' : ''}`} onClick={() => act(options[i]!)}>
              <span class="pr-card-head">
                <span class="pr-card-title"><RegionEmblem region={r} size={40} />{regionName(r)}</span>
                {rg.controlled ? <span class="pr-badge calm">Company-held</span> : <b class="pr-value">£{loot}</b>}
              </span>
              {rg.controlled ? (
                <span class="pr-card-line">Restore order: {closed > 0 ? plural(closed, 'closed order') + ' reopened' : ''}{closed > 0 && rg.unrest > 0 ? ' and ' : ''}{rg.unrest > 0 ? plural(rg.unrest, 'unrest cube') + ' removed' : ''}. No loot.</span>
              ) : (
                <>
                  <span class="pr-card-line">
                    Strength <b class="bad">{strength}</b>
                    {others.length ? <> (empire: {rg.tower} here{others.map((x) => ` + ${state.regions[x].tower} ${regionName(x)}`)})</> : <> ({plural(rg.tower, 'tower level')})</>}
                  </span>
                  <span class="pr-card-line">
                    Loot <b class="good">£{loot}</b> = {rg.tower}×£4{rg.loot === 'loot' ? <> + <Pic k={`tokens/loot_${r}`} w={20} class="pr-loot" alt="" fallback={null} loading="eager" /> £{REGION_DEFS[r].lootValue} loot token</> : ''}{treasure ? ' (goes to the Company Balance)' : ''}.
                    {' '}You gain <b>{rg.tower}</b> {rg.tower === 1 ? 'trophy' : 'trophies'}. The region becomes Company-held{state.offices.governor_general.inPlay ? '' : ' with a new Governor'}.
                  </span>
                </>
              )}
              <span class="pr-card-foot">
                <span>All ready pieces: <b>{dice}</b> − {strength} = <b>{net}</b> {net === 1 ? 'die' : 'dice'}</span>
                <span><span class="good">{pct(o.success)} success</span>, <span class="bad" title="A catastrophic roll removes the Commander and halves their trophies">{pct(o.catastrophe)} catastrophe</span></span>
              </span>
            </button>
          )
        })}
      </div>
      {infos.length === 0 ? <Callout tone="warn">No region can be reached with the dice you have.</Callout> : null}
      {stop >= 0 ? (
        <div class="pr-actions">
          <button type="button" class="btn" onClick={() => act(options[stop]!)}>Finish – no (more) Deploys</button>
        </div>
      ) : null}
    </div>
  )
}
registerView('pres_deploy', (p) => ({ node: <Deploy {...p} />, handled: where(p.options, (a) => a.type === 'deploy_target' || a.type === 'deploy_stop') }))

// ───────────────────────────── pres_deploy_pieces ─────────────────────────────
function pieceLabel(state: GameState, pc: ArmyPiece): { name: string; sub: string } {
  if (pc.kind === 'officer') return { name: 'Officer', sub: playerName(state, pc.owner) }
  if (pc.kind === 'regiment') return { name: 'Regiment', sub: 'Company' }
  return { name: allianceName(pc.id), sub: 'Local ally' }
}

function DeployPieces({ state, pending, options, act }: P) {
  const pres = pending.data.pres as Presidency
  const target = pending.data.target as RegionId
  const army = state.armies[pres]
  const commander = army.commander ?? pending.player ?? 0
  const strength = deployStrength(state, target)
  const rg = state.regions[target]
  const sets = options.flatMap((o, i) => (o.type === 'deploy_pieces' ? [{ i, pieces: o.pieces as number[] }] : []))
  const back = options.findIndex((o) => o.type === 'deploy_back')
  const diceOf = (idx: number[]) => idx.reduce((n, i) => n + pieceDice(army.pieces[i]!), 0)
  const defaultSel = useMemo(() => {
    const good = sets.find((s) => checkOdds(diceOf(s.pieces) - strength).success >= 0.75)
    return (good ?? sets[sets.length - 1])?.pieces ?? []
  }, [pending.id])
  const [sel, setSel] = useState<number[]>(defaultSel)
  useEffect(() => setSel(defaultSel), [pending.id])
  const toggle = (i: number) => setSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]))
  const total = diceOf(sel)
  const net = total - strength
  const o = checkOdds(net)
  const match = findPiecesOption(options, sel)
  const chosen = sel.map((i) => army.pieces[i]!).filter(Boolean)
  const officers = chosen.filter((pc): pc is Extract<ArmyPiece, { kind: 'officer' }> => pc.kind === 'officer')
  const byOwner = new Map<PlayerId, number>()
  for (const pc of officers) byOwner.set(pc.owner, (byOwner.get(pc.owner) ?? 0) + 1)
  const loot = lootPreview(state, commander, target, chosen)
  const trophies = state.players[commander]?.trophies ?? 0
  const catLoss = Math.ceil(trophies / 2)
  // the Army box on the board is the control: click the ready pieces to send (they toggle), then the region to deploy (the dome) or the button
  const plan = newPlan()
  const local: Record<string, { label?: string; onPick: () => void }> = {}
  army.pieces.forEach((pc, i) => {
    if (pc.exhausted) return
    const anchor = armyPieceAnchor(state, pres, i)
    if (anchor) local[anchor] = { label: sel.includes(i) ? `+${pieceDice(pc)}` : undefined, onPick: () => toggle(i) }
  })
  if (match >= 0 && net >= 1) add(plan, `map.domes.${target}`, match, `Deploy to ${regionName(target)}`)
  useTableTargets(specOf(plan, local, { focus: [`armies.${pres}`, `map.domes.${target}`] }))
  const ready = army.pieces.map((pc, i) => ({ pc, i })).filter((x) => !x.pc.exhausted)
  const spent = army.pieces.map((pc, i) => ({ pc, i })).filter((x) => x.pc.exhausted)
  const closed = closedOrders(state, target)
  return (
    <div class="pr">
      <div class="pr-target">
        <RegionEmblem region={target} size={44} />
        <b>{regionName(target)}</b>
        {rg.controlled ? <span class="pr-badge calm">Company-held: restore order</span> : <span>Strength <b class="bad">{strength}</b>, loot <b class="good">£{lootBase(state, target)}</b></span>}
        {back >= 0 ? <button type="button" class="btn ghost small" onClick={() => act(options[back]!)}>← Another target</button> : null}
      </div>
      <Section title="Choose the pieces to send (each exhausts until the next Refresh)">
        <div class="pr-pieces" role="group" aria-label="Army pieces">
          {ready.map(({ pc, i }) => {
            const l = pieceLabel(state, pc)
            const on = sel.includes(i)
            return (
              <button key={i} type="button" class={`pr-piece ${pc.kind} ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(i)}>
                <span class="pi" aria-hidden="true"><PieceToken s={state} piece={pc} size={38} /></span>
                <span class="pr-piece-name">{l.name}</span>
                <span class="pr-piece-sub">{pc.kind === 'officer' ? <Who state={state} id={pc.owner} /> : l.sub}</span>
                <b class="pr-piece-dice">+{pieceDice(pc)}</b>
                {pc.kind === 'officer' ? <span class="pr-piece-risk" title="Rolls a die after the Deploy: a 6 loses the officer">risk 1 in 6</span> : null}
              </button>
            )
          })}
          {spent.map(({ pc, i }) => {
            const l = pieceLabel(state, pc)
            return (
              <span key={i} class="pr-piece spent" aria-label={`${l.name} (${pc.kind === 'alliance' ? 'not purchased' : 'exhausted'})`}>
                <span class="pi" aria-hidden="true"><PieceToken s={state} piece={pc} size={38} /></span>
                <span class="pr-piece-name">{l.name}</span>
                <span class="pr-piece-sub">{pc.kind === 'alliance' ? 'not bought' : 'exhausted'}</span>
              </span>
            )
          })}
        </div>
        <div class="pr-quick">
          {sets.map((s, n) => {
            const d = diceOf(s.pieces) - strength
            return (
              <button key={s.i} type="button" class={`btn small ${sameSet(s.pieces, sel) ? 'on' : ''}`} onClick={() => setSel(s.pieces)}>
                {sets.length > 1 ? (n === 0 ? 'Lean' : n === sets.length - 1 ? 'Everything' : 'Stronger') : 'Standard'}: {plural(s.pieces.length, 'piece')}, {d} net, {pct(checkOdds(d).success)}
              </button>
            )
          })}
        </div>
      </Section>
      <Section title="The roll">
        <div class="pr-dicecalc">
          <span class="num"><b>{total}</b> {total === 1 ? 'die' : 'dice'} from {plural(sel.length, 'piece')}</span>
          <span class="num">− {strength} strength</span>
          <span class="num">= <b class={net < 1 ? 'bad' : ''}>{net}</b> {Math.abs(net) === 1 ? 'die' : 'dice'}</span>
          <DicePips n={Math.max(0, net)} />
        </div>
        {net >= 1 ? <OddsBar dice={net} /> : <p class="muted small">At least one die must be left after subtracting the strength.</p>}
      </Section>
      {net >= 1 ? (
        <div class="pr-outcomes">
          <Outcome tone="good" title="Success" pct={pct(o.success)}>
            {loot.toBalance ? <>£{loot.cash} loot goes to the Company Balance (Treasure Reform).</> : (
              <>Loot £{loot.cash}: {Object.entries(loot.pay).map(([p, n]) => `${playerName(state, Number(p))} £${n}`).join(', ')}{loot.bank > 0 ? `, £${loot.bank} to the bank (regiments & allies)` : ''}.</>
            )}{' '}
            {rg.controlled ? <>Order is restored{closed > 0 ? `: ${plural(closed, 'closed order')} reopened` : ''}{rg.unrest > 0 ? `, ${plural(rg.unrest, 'unrest cube')} removed` : ''}.</> : <>{playerName(state, commander)} takes {plural(rg.tower, 'trophy', 'trophies')}; the dome falls and {regionName(target)} joins the Company{state.offices.governor_general.inPlay ? '' : ' with a new Governor'}.</>}
          </Outcome>
          <Outcome tone="warn" title="Failure" pct={pct(o.failure)}>The pieces stay exhausted and there is no loot. You may Deploy again with other pieces.</Outcome>
          <Outcome tone="bad" title="Catastrophe" pct={pct(o.catastrophe)}>
            The Commander ({playerName(state, commander)}) is removed{catLoss > 0 ? <> and loses {plural(catLoss, 'trophy', 'trophies')} (half of {trophies})</> : ' (no trophies to lose)'}.
          </Outcome>
        </div>
      ) : null}
      {byOwner.size > 0 ? (
        <Callout tone="warn" icon="⚠">
          <b>Officer losses:</b> after the roll each officer sent rolls a die; a 6 sends it back to its owner's supply (regiments are safe).{' '}
          {[...byOwner.entries()].map(([p, n]) => <span key={p} class="pr-risk"><Who state={state} id={p} /> {plural(n, 'officer')}: {pct(atLeastOneSix(n))} to lose at least one</span>)}
        </Callout>
      ) : null}
      <div class="pr-actions">
        <button type="button" class="btn primary big" disabled={match < 0 || net < 1} onClick={() => match >= 0 && act(options[match]!)}>
          Deploy to {regionName(target)}{net >= 1 ? `, ${pct(o.success)}` : ''}
        </button>
      </div>
      {match < 0 && sel.length > 0 && net >= 1 ? <p class="muted small">That exact mix of pieces is not one of the Company's offered forces. Pick one of the force shortcuts above, or add or remove pieces until the button lights up.</p> : null}
    </div>
  )
}
registerView('pres_deploy_pieces', (p) => ({ node: <DeployPieces {...p} />, handled: where(p.options, (a) => a.type === 'deploy_pieces' || a.type === 'deploy_back') }))
