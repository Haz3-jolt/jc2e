// events_defend: an attack on the Company. The player exhausts Army pieces (the engine enumerates the legal sets).
import { useState } from 'preact/hooks'
import { ALLIANCE_BY_ID } from '../../../engine/src/data/index.js'
import type { Action, ArmyPiece, GameState, Pending, Presidency, RegionId } from '../../../engine/src/types.js'
import { PieceToken, RegionEmblem } from '../components/Pieces.js'
import { Callout, Meter, Section } from '../components/ui.js'
import { cap, playerColor, playerName, regionName } from '../lib/format.js'
import { ui } from '../ui.js'
import { Recap, StandingTrack } from './late_shared.js'
import {
  type AttackData, attackUnrest, defenceOptions, findDefence, lossSummary, pieceStrength, readyStrength, recommendedDefence, selectionStrength,
} from './late_logic.js'
import '../styles/views_late.css'

export function attackTitle(a: AttackData): string {
  const r = regionName(a.region)
  if (a.kind === 'invasion') return `${a.by ? regionName(a.by) : 'A rival power'} invades ${r}`
  if (a.kind === 'foreign') return `Foreign invasion of ${r}`
  if (a.kind === 'rebellion') return `Leader rebellion in ${r}`
  return `Rebellion in ${r}`
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

export function pieceLabel(s: GameState, p: ArmyPiece): { icon: string; name: string; sub: string; owner: number | null } {
  // the piece itself is drawn with the real token (<PieceToken/>); `icon` is only a plain-text fallback
  if (p.kind === 'regiment') return { icon: 'Reg.', name: 'Regiment', sub: 'Company troops', owner: null }
  if (p.kind === 'officer') return { icon: 'Off.', name: 'Officer', sub: playerName(s, p.owner), owner: p.owner }
  return { icon: 'Ally', name: ALLIANCE_BY_ID[p.id]?.name ?? cap(p.id), sub: 'Alliance', owner: null }
}
/** "2 Regiments + Orissa" style summary of a piece set. */
export function setLabel(s: GameState, army: { pieces: ArmyPiece[] }, sel: number[]): string {
  if (sel.length === 0) return 'No pieces'
  const regs = sel.filter((i) => army.pieces[i]?.kind === 'regiment').length
  const parts: string[] = []
  if (regs) parts.push(plural(regs, 'Regiment'))
  for (const i of sel) {
    const p = army.pieces[i]!
    if (p.kind === 'alliance') parts.push(ALLIANCE_BY_ID[p.id]?.name ?? 'Alliance')
    else if (p.kind === 'officer') parts.push(`${playerName(s, p.owner)}'s officer`)
  }
  return parts.join(' + ')
}

export function DefendView(p: { state: GameState; pending: Pending; options: Action[]; act: (a: Action) => boolean }) {
  const { state: s, pending, options, act } = p
  const pres = pending.data.presidency as Presidency
  const attacks = pending.data.attacks as AttackData[]
  const army = s.armies[pres]
  const [ai, setAi] = useState(0)
  const [picked, setPicked] = useState<number[]>([])
  const attack = attacks[Math.min(ai, attacks.length - 1)]!
  const need = attack.strength
  const ready = readyStrength(army)
  const sum = selectionStrength(army, picked)
  const cantMeet = ready < need
  const exact = findDefence(options, attack.region, picked)
  const rec = recommendedDefence(options, army, attack.region)
  const sets = defenceOptions(options, attack.region)
  const loss = lossSummary(s, attack.region as RegionId, pres)
  const { unrest, value } = attackUnrest(s, attack)
  const commanderName = army.commander === null ? null : playerName(s, army.commander)
  const holds = sum >= need
  const toggle = (i: number) => setPicked(picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i])
  const pickAttack = (i: number) => {
    setAi(i)
    setPicked([])
  }
  const go = (idx: number) => idx >= 0 && act(options[idx]!)
  const doneState = picked.length === 0 ? 'none' : exact >= 0 ? 'ok' : sum < need && !cantMeet ? 'short' : sum >= need ? 'extra' : 'short'

  return (
    <div class="late defend ak">
      <Recap state={s} phases={['events']} title="What just happened in the Events phase" max={6} />
      {attacks.length > 1 ? (
        <Section title="Several attacks: resolve them in any order">
          <div class="atk-list">
            {attacks.map((a, i) => (
              <button key={a.region} type="button" class={`optcard ${i === ai ? 'on' : ''}`} onClick={() => pickAttack(i)} onMouseEnter={() => ui.set({ hoverRegion: a.region })} onMouseLeave={() => ui.set({ hoverRegion: null })}>
                <span class="t"><span>{attackTitle(a)}</span><span class="radio" /></span>
                <span class="small muted">Strength {a.strength}</span>
              </button>
            ))}
          </div>
          <div class="small muted">Pieces exhausted against one attack are not available against the next.</div>
        </Section>
      ) : null}

      <div class="atk-head">
        <RegionEmblem region={attack.region} size={52} />
        <div class="atk-head-t">
          <h3>{attackTitle(attack)}</h3>
          <div class="sum-line">
            {[
              attack.base > 0 ? `${attack.base} from ${attack.kind === 'invasion' ? 'the invaders' : attack.kind === 'foreign' ? 'the foreign fleet' : 'the rebels'}` : '',
              unrest > 0 ? `${unrest * value} from ${plural(unrest, 'unrest marker')}${value > 1 ? ' (counted double by Sepoy Recruitment)' : ''}` : '',
            ].filter(Boolean).join(' + ') || 'No strength'}
            . Defended by the Army of {cap(pres)}{commanderName ? `, Commander ${commanderName}` : ''}.
          </div>
        </div>
        <div class="strength" aria-label={`Attack strength ${need}`}><small>Attack</small> {need}</div>
      </div>

      {rec >= 0 && !cantMeet ? (
        <div class="actions">
          <button type="button" class="btn primary big" onClick={() => go(rec)}>
            Defend with {setLabel(s, army, options[rec]!.pieces as number[])}
          </button>
          <span class="small muted">The cheapest sufficient set: it spends regiments before alliances and officers.</span>
        </div>
      ) : null}

      <Section title={`Army of ${cap(pres)}: choose the pieces to exhaust`}>
        <div class="pieces" role="group" aria-label="Army pieces">
          {army.pieces.map((pc, i) => {
            const l = pieceLabel(s, pc)
            const on = picked.includes(i)
            return (
              <button key={i} type="button" class={`piece ${on ? 'on' : ''}`} disabled={pc.exhausted} aria-pressed={on} onClick={() => toggle(i)}
                style={l.owner !== null ? { '--pc': playerColor(s, l.owner) } : undefined} title={pc.exhausted ? 'Already exhausted (or not yet bought)' : undefined}>
                <span class="pi" aria-hidden="true"><PieceToken s={s} piece={pc} size={38} /></span>
                <span class="pn">{l.name}</span>
                <span class="ps">{pc.exhausted ? 'exhausted' : l.sub}</span>
                <span class="pv" aria-label={`strength ${pieceStrength(pc)}`}>{pc.exhausted ? '' : `+${pieceStrength(pc)}`}</span>
                {on ? <span class="ck" aria-hidden="true">✓</span> : null}
              </button>
            )
          })}
        </div>
      </Section>

      <div class="meter-wrap">
        <div class="meter-row"><span>Strength exhausted vs attack</span><b class={holds ? 'good' : picked.length ? 'bad' : ''}>{sum} / {need}</b></div>
        <div class="meter lg" role="meter" aria-valuemin={0} aria-valuemax={need} aria-valuenow={Math.min(sum, need)} aria-label="Defending strength"><i style={{ width: `${Math.min(1, sum / Math.max(1, need)) * 100}%`, background: holds ? 'var(--ok)' : 'var(--warn)' }} /></div>
      </div>
      <div class={`verdict ${doneState === 'ok' ? (holds ? 'good' : 'bad') : doneState === 'extra' ? 'warn' : 'neutral'}`} aria-live="polite">
        {doneState === 'none' ? (cantMeet ? `The Army can only muster ${ready} of the ${need} strength needed, so the region cannot be saved. You must still exhaust every ready piece.` : `Pick pieces worth at least ${need} strength, with none to spare.`)
          : doneState === 'ok' ? (holds ? `Region held. ${plural(picked.length, 'piece')} exhausted.` : `Not enough: the region will fall, but this is all the Army can do.`)
            : doneState === 'extra' ? 'More than needed: remove a piece (you may exhaust no more than necessary).'
              : cantMeet ? 'The Army cannot reach the attack strength, so every ready piece must be exhausted.' : `Needs ${need - sum} more strength.`}
      </div>
      <div class="actions">
        <button type="button" class={`btn ${exact >= 0 ? 'primary' : ''}`} disabled={exact < 0} onClick={() => go(exact)}>
          {cantMeet ? 'Exhaust everything' : 'Exhaust selected pieces'}
        </button>
        {picked.length ? <button type="button" class="btn ghost" onClick={() => setPicked([])}>Clear</button> : null}
      </div>

      {sets.length > 1 ? (
        <Section title="Other sufficient sets (click to select)">
          <div class="alts">
            {sets.slice(0, 12).map((i) => {
              const sel = options[i]!.pieces as number[]
              return <button key={i} type="button" class={`btn ${i === exact ? 'on' : ''}`} onClick={() => setPicked(sel)}>{setLabel(s, army, sel)}</button>
            })}
            {sets.length > 12 ? <span class="small muted">… and {sets.length - 12} more: pick pieces above</span> : null}
          </div>
        </Section>
      ) : null}

      <div class="outcomes">
        <div class={`outcome hold ${picked.length && !holds ? 'dim' : ''}`}>
          <h4>If the region holds</h4>
          <ul>
            {unrest > 0 ? <li>Unrest in {regionName(attack.region)} is cleared.</li> : null}
            {commanderName ? <li>{commanderName}, the Commander, earns a trophy.</li> : null}
            {attack.kind === 'invasion' && attack.by ? <li>{regionName(attack.by)} loses a tower level.</li> : null}
            <li>The Company keeps the region, its Governor and its Standing.</li>
          </ul>
        </div>
        <div class={`outcome fall ${picked.length && holds ? 'dim' : ''}`}>
          <h4>If the region falls</h4>
          <ul>
            {commanderName ? <li>{commanderName} loses {plural(loss.trophiesLost, 'trophy')} (half, rounded up) and is no longer Commander.</li> : null}
            {loss.officers.length ? <li>Each officer in the Army ({loss.officers.map((o) => playerName(s, o)).join(', ')}) rolls a die: a 6 removes it.</li> : null}
            {loss.governor !== null ? <li>{playerName(s, loss.governor)} loses the Governorship.</li> : null}
            <li>Local rulers retake {regionName(attack.region)}{attack.kind === 'invasion' && attack.by ? `, and ${regionName(attack.by)} conquers it` : ''}.</li>
            <li>Company Standing falls by {loss.standingDrop}{loss.standingDrop > 1 ? ' (one more for each region already lost this turn)' : ''}.</li>
            {attack.redirect ? <li>This rebellion then sets off an Elephant's March.</li> : null}
          </ul>
        </div>
      </div>
      {loss.companyFails ? <Callout tone="bad" icon="military_affairs">Losing this region would take Standing to F: <b>the Company would fail</b> and the game would head to final scoring.</Callout> : null}
      <Section title={`Company Standing if it falls: ${s.company.standing} → ${loss.standingAfter === 0 ? 'F' : loss.standingAfter}`}>
        <StandingTrack from={s.company.standing} to={loss.standingAfter} />
      </Section>
    </div>
  )
}
