// Setup: setup_draft (draft variant) and crown_setup_keep (keep N of the drawn setup cards) shown as the real printed starting-position cards.
import { useState } from 'preact/hooks'
import { SETUP_CARDS } from '../../../engine/src/data/index.js'
import type { SetupCardDef, SetupItem } from '../../../engine/src/data/index.js'
import { Icon } from '../components/Art.js'
import { CardFace, Rule } from '../components/ArtKit.js'
import { officeName, regionName, playerName } from '../lib/format.js'
import { setupCardText } from '../lib/cardfaces.js'
import { officeIcon } from './art_ids.js'
import { allIdx, plural } from './early_common.js'
import { registerView, where } from './registry.js'
import type { DecisionProps } from './registry.js'

const SEA: Record<string, string> = { W: 'Western', S: 'Southern', E: 'Eastern' }

function itemRow(it: SetupItem): { ic: string | null; text: string } {
  switch (it.kind) {
    case 'office': return { ic: officeIcon(it.office), text: `${officeName(it.office)} (office)` }
    case 'company_share': return { ic: 'company_share', text: '1 Company share' }
    case 'cash': return { ic: null, text: `£${it.amount} cash` }
    case 'prime_minister': return { ic: 'vote', text: 'Prime Minister' }
    case 'blackmail': return { ic: null, text: 'A secret blackmail card' }
    case 'shipyard': return { ic: 'shipping', text: it.ship === 'unfitted' ? 'Shipyard with an unfitted ship' : `Shipyard with its ship fitted in the ${SEA[it.ship] ?? it.ship} sea zone` }
    case 'workshop': return { ic: 'manufacturing', text: 'A workshop' }
    case 'luxury': return { ic: 'social', text: 'A luxury (+2 VP)' }
    case 'writer': return { ic: 'writer', text: `Writer in ${regionName(it.presidency)}` }
    case 'officer': return { ic: 'officer', text: `Officer in the ${regionName(it.army)} army` }
    case 'officer_in_training': return { ic: 'officer_in_training', text: 'Officer-in-training' }
    case 'commander': return { ic: 'commander', text: `Commander of the ${regionName(it.army)} army` }
    case 'trophy': return { ic: 'trophy', text: plural(it.n, 'trophy', 'trophies') }
    case 'prize': return { ic: 'vp_space', text: `A family member retired on the ${it.vp} VP prize` }
    case 'private_firm': return { ic: 'manufacturing', text: 'A private firm' }
    case 'company_ship': return { ic: 'manager_of_shipping', text: 'A Company ship' }
  }
}

/** One-line summary of what a setup card gives. */
function summary(c: SetupCardDef): string[] {
  const cash = c.items.reduce((n, i) => n + (i.kind === 'cash' ? i.amount : 0), 0)
  const count = (k: SetupItem['kind']) => c.items.filter((i) => i.kind === k).length
  const out: string[] = []
  if (count('office')) out.push(plural(count('office'), 'office'))
  if (cash) out.push(`£${cash}`)
  if (count('company_share')) out.push(plural(count('company_share'), 'share'))
  const pieces = count('writer') + count('officer') + count('officer_in_training') + count('commander')
  if (pieces) out.push(plural(pieces, 'piece'))
  const ent = count('shipyard') + count('workshop') + count('luxury') + count('private_firm')
  if (ent) out.push(plural(ent, 'enterprise'))
  if (count('prime_minister')) out.push('Prime Minister')
  if (count('blackmail')) out.push('blackmail card')
  return out
}

/** Printed-style text version of a setup card (used under the art as a reading aid and when the art is missing). */
function SetupText(p: { c: SetupCardDef }) {
  return (
    <ul class="ev-items">
      {p.c.items.map((it, i) => {
        const r = itemRow(it)
        return <li key={i}><span class="ic" aria-hidden="true">{r.ic ? <Icon name={r.ic} size={16} /> : null}</span><span>{r.text}</span></li>
      })}
    </ul>
  )
}

export function SetupFace(p: { id: string; selected?: boolean; onSelect?: () => void; width?: number }) {
  const c = SETUP_CARDS.find((x) => x.id === p.id)
  if (!c) return <div class="ev-face">Setup card</div>
  const n = /(\d+)$/.exec(c.id)?.[1]
  const title = `Starting position${n ? ` ${Number(n)}` : ''}${c.extra ? ' (extra)' : ''}`
  return (
    <CardFace id={c.id} width={p.width ?? 172} label={`${title}. ${setupCardText(c.id)}`} selected={p.selected} onSelect={p.onSelect}
      note={summary(c).join(', ')}
      caption={<span class="ev-sum">{summary(c).map((t) => <span class="ev-tg" key={t}>{t}</span>)}</span>}
      fallback={
        <div class="ev-face">
          <div class="ev-face-k">Starting position, {c.scenario} set{c.extra ? ', extra' : ''}{n ? `, #${Number(n)}` : ''}</div>
          <div class="ev-sum">{summary(c).map((t) => <span class="ev-tg" key={t}>{t}</span>)}</div>
          <SetupText c={c} />
        </div>
      } />
  )
}

function DraftView(p: DecisionProps) {
  const { state, pending, options, act } = p
  const me = pending.player!
  const hand = (pending.data as { hand: string[] }).hand
  const n = state.players.length
  const taken = ((state.ext.draft as { taken?: string[][] } | undefined)?.taken?.[me] ?? [])
  const next = (me + 1) % n
  const last = hand.length === 1
  const [sel, setSel] = useState<string | null>(last ? hand[0]! : null)
  const idOf = (id: string) => where(options, (o) => o.card === id)[0] ?? -1
  const target = sel ? idOf(sel) : -1
  return (
    <div class="ev ak">
      {last ? (
        <p class="ev-lead"><b>Your last card.</b> Everyone else has taken theirs, so this is the one you end up with: look it over, then take it. Together with {taken.length ? 'the cards you already drafted' : 'your pick'} it is your family's starting position.</p>
      ) : (
        <p class="ev-lead">Pick the starting position you want. The cards you leave are passed to your left ({playerName(state, next)}), who picks next from them. {state.ext.draft ? `This is round ${((pending.data as { round: number }).round ?? 0) + 1}.` : ''}</p>
      )}
      <div class="ak-faces">
        {hand.map((id) => (
          <SetupFace key={id} id={id} selected={sel === id} onSelect={() => (idOf(id) >= 0 ? setSel(sel === id ? null : id) : undefined)} />
        ))}
      </div>
      <div class="ev-actions">
        <button class="btn primary big" type="button" disabled={target < 0} onClick={() => target >= 0 && act(options[target]!)}>{last ? 'Take my last card' : sel ? 'Draft this card' : 'Choose a card'}</button>
        <span class="ev-note">Click a card to pick it; “View card” shows it full size.</span>
      </div>
      {taken.length ? (
        <div>
          <Rule>Already yours</Rule>
          <div class="ak-faces">{taken.map((id) => <SetupFace key={id} id={id} width={110} />)}</div>
        </div>
      ) : null}
    </div>
  )
}

function KeepView(p: DecisionProps) {
  const { state, pending, options, act } = p
  const d = pending.data as { drawn: string[]; keep: number }
  const [sel, setSel] = useState<string[]>([])
  const match = (ids: string[]) => where(options, (o) => Array.isArray(o.keep) && (o.keep as string[]).length === ids.length && ids.every((x) => (o.keep as string[]).includes(x)))[0] ?? -1
  const toggle = (id: string) => {
    setSel(sel.includes(id) ? sel.filter((x) => x !== id) : sel.length < d.keep ? [...sel, id] : d.keep === 1 ? [id] : [...sel.slice(1), id])
  }
  const done = sel.length === d.keep
  const target = done ? match(sel) : -1
  const crown = state.players.find((x) => x.isCrown)
  return (
    <div class="ev ak">
      <p class="ev-lead">Keep {d.keep} of these {d.drawn.length} starting positions (click to select). {d.drawn.length - d.keep === 1 ? 'The other one goes' : 'The others go'} to {crown ? crown.name : 'the Crown'} to start its family.</p>
      <div class="ak-faces">
        {d.drawn.map((id) => (
          <SetupFace key={id} id={id} selected={sel.includes(id)} onSelect={() => toggle(id)} />
        ))}
      </div>
      <div class="ev-actions">
        <button class="btn primary big" type="button" disabled={target < 0} onClick={() => target >= 0 && act(options[target]!)}>{d.keep === 1 ? 'Keep this one' : `Keep these ${d.keep}`}</button>
        <span class="ev-note">{sel.length}/{d.keep} selected{done ? '; the rest go to the Crown' : ''}</span>
      </div>
    </div>
  )
}

registerView('setup_draft', (p) => ({ node: <DraftView key={(p.pending.data as { hand: string[] }).hand.join('|')} {...p} />, handled: allIdx(p.options.length) }))
registerView('crown_setup_keep', (p) => ({ node: <KeepView key={(p.pending.data as { drawn: string[] }).drawn.join('|')} {...p} />, handled: allIdx(p.options.length) }))
