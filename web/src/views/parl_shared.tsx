// Shared pieces for the Parliament decision views: law cards, the policy dial ring, who-pays tables, the Power tree, item labels.
// Pure presentation over engine state; nothing here constructs an action.
import type { ComponentChildren } from 'preact'
import { DIAL, LAWS, PRESTIGE, PRIZES, OFFICE_DEFS } from '../../../engine/src/data/index.js'
import { rotateTo, targetItems, totalWindows } from '../../../engine/src/phases/parliament_util.js'
import type { GameState, PlayerId, PolicyTarget } from '../../../engine/src/types.js'
import { cap, cardName, gbp, playerColor, playerName } from '../lib/format.js'
import { Art, Icon } from '../components/Art.js'
import { Medal } from '../components/ArtKit.js'
import { CardThumb } from '../components/CardParts.js'
import { DialKeys, DialWheel } from '../components/DialWheel.js'
import { PowerTreeArt } from '../components/TrackStrip.js'
import { TargetIcon } from '../components/Tracks.js'
import '../styles/views_parl.css'

export type Cons = 'tax' | 'bonus' | 'power'

/** printed icon names (icons/icon_<name>) */
export const TARGET_ICON: Record<string, string> = { social: 'social', shipping: 'shipping', manufacturing: 'manufacturing', company_share: 'company_share' }
export const TARGET_NAME: Record<string, string> = { social: 'Social', shipping: 'Shipping', manufacturing: 'Manufacturing', company_share: 'Company shares' }
const TARGET_NOUN: Record<string, [string, string]> = {
  social: ['social enterprise', 'social enterprises'],
  shipping: ['shipping enterprise', 'shipping enterprises'],
  manufacturing: ['manufacturing enterprise', 'manufacturing enterprises'],
  company_share: ['Company share', 'Company shares'],
}
export const targetNoun = (t: string, n = 2): string => TARGET_NOUN[t]?.[n === 1 ? 0 : 1] ?? t
export const CONS_NAME: Record<string, string> = { tax: 'Tax', bonus: 'Bonus', power: 'Power' }
export const CONS_ICON: Record<string, string> = { tax: 'policy_tax', bonus: 'policy_bonus', power: 'policy_power' }
export const plural = (n: number, one: string, many = one + 's'): string => `${n} ${n === 1 ? one : many}`

export const lawRepealed = (s: GameState): boolean => s.company.passedLaws.includes('law_window_tax_repeal')
export const hasWindow = (s: GameState, index: number, extra = false): boolean => {
  const d = DIAL[index]!
  return d.consequence === 'tax' && ((d.windowTax && !lawRepealed(s)) || extra)
}

/** "Tax on Shipping + window tax" */
export function spaceTitle(s: GameState, index: number, extra = false): string {
  const d = DIAL[index]!
  return `${CONS_NAME[d.consequence]} on ${TARGET_NAME[d.target]}${hasWindow(s, index, extra) ? ' + window tax' : ''}`
}

export function spaceExplain(s: GameState, index: number, extra = false): string {
  const d = DIAL[index]!
  const win = hasWindow(s, index, extra)
  if (d.consequence === 'tax') {
    return `Everyone pays £1 for each ${d.target === 'company_share' ? 'Company share (the Chairman included)' : targetNoun(d.target, 1)} they own${win ? ', plus £1 for each window icon on their enterprises and prize family members' : ''}. What cannot be paid for goes back to the supply.`
  }
  if (d.consequence === 'bonus') return `Everyone gains £1 for each ${targetNoun(d.target, 1)} they own.`
  return `${TARGET_NAME[d.target]} moves up one step on the Power track, swapping with the marker above it. If it is already on top, the Prime Minister swaps any two other markers.`
}

export interface Effect {
  /** how many of the target the player owns */
  owned: number
  /** cash change if enacted now (tax and window tax negative, bonus positive) */
  cash: number
  windows: number
  /** what the player cannot afford (items that would return to the supply) */
  shortfall: number
}
export function effectOn(s: GameState, p: PlayerId, index: number, extra = false): Effect {
  const d = DIAL[index]!
  const owned = d.consequence === 'power' ? 0 : targetItems(s, p, d.target).length
  const windows = hasWindow(s, index, extra) ? totalWindows(s, p) : 0
  if (d.consequence === 'bonus') return { owned, cash: owned, windows: 0, shortfall: 0 }
  if (d.consequence === 'tax') {
    const cash = s.players[p]!.cash
    const paidTax = Math.min(owned, cash)
    const left = cash - paidTax
    const shortW = Math.max(0, windows - left)
    return { owned, cash: -(owned + windows), windows, shortfall: owned - paidTax + (shortW > 0 ? shortW : 0) }
  }
  return { owned: 0, cash: 0, windows: 0, shortfall: 0 }
}
export function effectText(e: Effect, cons: Cons): ComponentChildren {
  if (cons === 'power') return <span class="muted">–</span>
  if (cons === 'bonus') return e.cash > 0 ? <b class="good">+{gbp(e.cash)}</b> : <span class="muted">nothing</span>
  if (e.cash === 0) return <span class="muted">nothing</span>
  return (
    <span>
      <b class="bad">−{gbp(-e.cash)}</b>
      {e.shortfall > 0 ? <span class="bad">, can't pay {e.shortfall}</span> : null}
    </span>
  )
}

export function powerAfter(tokens: PolicyTarget[], target: PolicyTarget): { next: PolicyTarget[]; topAlready: boolean } {
  const t = [...tokens]
  const i = t.indexOf(target)
  if (i <= 0) return { next: t, topAlready: true }
  const up = i === 3 ? 1 : i - 1
  ;[t[up], t[i]] = [t[i]!, t[up]!]
  return { next: t, topAlready: false }
}

export function PlayerTag(p: { s: GameState; id: PlayerId; you?: PlayerId | null }) {
  return (
    <span class="pv-ptag" style={{ '--pc': playerColor(p.s, p.id) }}>
      <i class="dot" />
      {playerName(p.s, p.id)}
      {p.you === p.id && playerName(p.s, p.id).toLowerCase() !== 'you' ? <span class="muted"> (you)</span> : null}
    </span>
  )
}

/** One line "Tax on Shipping + 🪟" chip. */
export function SpaceChip(p: { s: GameState; index: number; extra?: boolean }) {
  const d = DIAL[p.index]!
  return (
    <span class={`pv-space c-${d.consequence}`}>
      <TargetIcon target={d.target} size={16} /> {spaceTitle(p.s, p.index, p.extra)}
    </span>
  )
}

// ───────────────────────────── law card ─────────────────────────────
export function PolicyResult(p: { s: GameState; lawId: string }) {
  const s = p.s
  const cw = rotateTo(p.lawId, s.parliament.dial, 1)
  const ccw = rotateTo(p.lawId, s.parliament.dial, -1)
  if (cw === null || ccw === null) return <div class="pv-policyline muted">No policy icon: nothing is taxed, paid or moved.</div>
  if (cw === ccw) {
    return <div class="pv-policyline"><span class="small muted">Policy (either way):</span> <SpaceChip s={s} index={cw} /></div>
  }
  return (
    <div class="pv-policyline">
      <span class="small muted">Policy on passing:</span>
      <span class="pv-pol"><span class="pv-dir" title="clockwise" aria-label="clockwise">↻</span> <SpaceChip s={s} index={cw} /></span>
      <span class="pv-pol"><span class="pv-dir" title="counter-clockwise" aria-label="counter-clockwise">↺</span> <SpaceChip s={s} index={ccw} /></span>
    </div>
  )
}

export function PolicyIcon(p: { lawId: string }) {
  const l = LAWS[p.lawId]!
  if (l.target) return <span class="pv-icon" title={`Policy icon: ${TARGET_NAME[l.target]}`}><Icon name={TARGET_ICON[l.target]!} size={18} /> {TARGET_NAME[l.target]}</span>
  if (l.label) return <span class="pv-icon" title={`Policy icon: ${CONS_NAME[l.label]}`}><Icon name={CONS_ICON[l.label]!} size={20} /> {CONS_NAME[l.label]}</span>
  return <span class="pv-icon muted">No policy icon</span>
}

export const EXTRA_ACTION_NAME: Record<string, string> = {
  enlist_writer: 'Enlist writer', enlist_officer: 'Enlist officer', seek_share: 'Seek Company share', purchase_shipyard: 'Purchase shipyard',
  purchase_workshop: 'Purchase workshop', purchase_luxury: 'Purchase luxury',
}

export function SupportBadge(p: { n: number | null; label?: string }) {
  if (p.n === null) return null
  const tone = p.n >= 0 ? 'ok' : 'bad'
  return <span class={`pv-support ${tone}`} title={p.n >= 0 ? 'Starting support: already passing' : 'Starting support: it needs votes to pass'}>{p.label ?? 'Starts at'} {p.n > 0 ? '+' : ''}{p.n}</span>
}

export function LawBody(p: { lawId: string; s?: GameState; showPolicy?: boolean; startSupport?: number | null }) {
  const l = LAWS[p.lawId]!
  return (
    <>
      <div class="pv-lawhead">
        <h3 class="pv-lawname">{l.name}</h3>
        {l.dilemma ? <span class="pv-tag dilemma" title="A dilemma must be brought to a vote, and has an effect if it fails">Dilemma</span> : null}
        <SupportBadge n={p.startSupport !== undefined ? p.startSupport : l.support} />
      </div>
      <p class="pv-lawtext">{l.text}</p>
      <div class="pv-lawmeta">
        <PolicyIcon lawId={p.lawId} />
        {l.extraAction ? <span class="pv-icon" title="While this is the most recent passed law with an extra action, every family may take it after their main action">Extra action: {EXTRA_ACTION_NAME[l.extraAction] ?? cap(l.extraAction)}</span> : null}
      </div>
      {p.showPolicy && p.s ? <PolicyResult s={p.s} lawId={p.lawId} /> : null}
    </>
  )
}

export function LawCard(p: { lawId: string; s: GameState; children?: ComponentChildren; showPolicy?: boolean; class?: string }) {
  return (
    <article class={`pv-law ${LAWS[p.lawId]?.dilemma ? 'dilemma' : ''} ${p.class ?? ''}`}>
      <div class="pv-law-grid">
        <CardThumb id={p.lawId} size={112} />
        <div class="pv-law-body"><LawBody lawId={p.lawId} s={p.s} showPolicy={p.showPolicy} /></div>
      </div>
      {p.children ? <div class="pv-lawfoot">{p.children}</div> : null}
    </article>
  )
}

// ───────────────────────────── the policy dial ─────────────────────────────
export interface DialMark {
  index: number
  /** short label drawn on the rim (e.g. ↻) */
  tag: string
  onPick?: () => void
  label: string
}

/** The Policy dial: the real wheel, the real arm on the current policy, ghost arms and outlined sectors on the spaces on offer. */
export function DialRing(p: { s: GameState; current: number; marks: DialMark[]; selected?: number | null; extraWindowAt?: number | null }) {
  return (
    <DialWheel
      current={p.current}
      selected={p.selected}
      windowAt={p.extraWindowAt}
      candidates={p.marks.map((m) => ({ index: m.index, tag: m.tag, label: m.label, onPick: m.onPick }))}
    />
  )
}

export function Legend() {
  return <DialKeys />
}

// ───────────────────────────── who pays / gains ─────────────────────────────
export function EffectTable(p: { s: GameState; columns: { index: number; head: ComponentChildren; extra?: boolean }[]; you?: PlayerId | null }) {
  const s = p.s
  return (
    <div class="pv-table-wrap">
      <table class="pv-table">
        <thead>
          <tr>
            <th scope="col">Player</th>
            {p.columns.map((c, i) => <th key={i} scope="col">{c.head}</th>)}
          </tr>
        </thead>
        <tbody>
          {s.players.map((pl) => (
            <tr key={pl.id} class={p.you === pl.id ? 'you' : ''}>
              <th scope="row"><PlayerTag s={s} id={pl.id} you={p.you} /></th>
              {p.columns.map((c, i) => {
                const d = DIAL[c.index]!
                const e = effectOn(s, pl.id, c.index, c.extra)
                return (
                  <td key={i}>
                    {effectText(e, d.consequence)}
                    {d.consequence !== 'power' ? <span class="small muted block">{plural(e.owned, 'target')}{e.windows ? `, ${plural(e.windows, 'window')}` : ''}</span> : null}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ───────────────────────────── Power tree ─────────────────────────────
export function PowerTree(p: {
  tokens: PolicyTarget[]
  picked?: number[]
  onPick?: (pos: number) => void
  highlight?: PolicyTarget | null
  disabledPos?: number[]
  ghost?: PolicyTarget[]
}) {
  return <PowerTreeArt tokens={p.tokens} picked={p.picked} onPick={p.onPick} highlight={p.highlight} disabledPos={p.disabledPos} labels class="pv-ptree-art" />
}

// ───────────────────────────── item labels ─────────────────────────────
export interface ItemInfo {
  label: string
  sub: string
  /** what is lost when returned */
  loss: string
  icon: string
}
export function itemInfo(s: GameState, item: string): ItemInfo {
  if (item === 'share:court') return { label: 'Company share', sub: 'Court', loss: 'a Company share goes back to the supply', icon: 'company_share' }
  if (item === 'share:chairman') return { label: "Chairman's share", sub: 'the Chairman', loss: 'you lose the Chairmanship', icon: 'chairman' }
  if (item.startsWith('prize:')) {
    const i = Number(item.slice(6))
    const pr = PRIZES[i]
    return { label: `Family member on prize ${i + 1}`, sub: pr ? `worth ${pr.vp} VP` : '', loss: pr ? `−${pr.vp} VP` : 'a family member returns', icon: 'vp_space' }
  }
  const e = s.enterprises[item]
  if (!e) return { label: cardName(item), sub: '', loss: '', icon: '' }
  const icon = TARGET_ICON[e.type] ?? ''
  if (e.kind === 'shipyard') return { label: `Shipyard, ${item.replace(/^ship:/, '')}`, sub: 'shipping enterprise', loss: 'the shipyard returns to the supply', icon }
  if (e.kind === 'workshop') return { label: 'Workshop', sub: 'manufacturing enterprise', loss: 'the workshop returns to the supply', icon }
  if (e.kind === 'luxury') return { label: 'Luxury', sub: 'social enterprise', loss: '−2 VP', icon }
  const pd = PRESTIGE[item]
  return { label: cardName(item), sub: `${cap(e.type)} enterprise`, loss: pd?.vp ? `−${pd.vp} VP` : 'the card goes back to the supply', icon }
}

export const officeLabel = (o: string): string => OFFICE_DEFS[o as keyof typeof OFFICE_DEFS]?.name ?? cap(o)
export const armyName = (a: string): string => `Army of ${cap(a)}`
export const zoneName = (z: string): string => (z === 'W' ? 'Western seas' : z === 'S' ? 'Southern seas' : z === 'E' ? 'Eastern seas' : z === 'china' ? 'China' : z === 'yard' ? 'in port' : z.startsWith('firm:') ? 'trading for a firm' : cap(z))

/** Ctx helper: the vote in progress (null outside voting). */
export interface VoteInfo {
  order: PlayerId[]
  idx: number
  round: number
  stance: Record<number, 'for' | 'against'>
  against: Record<number, number>
  special: boolean
  coalition?: { voter: PlayerId; target: PlayerId; cash: number; cards: string[] }
}
export const voteInfo = (s: GameState): VoteInfo | null => ((s.ctx as { vote?: VoteInfo }).vote ?? null)

/** A printed icon for an item (an empty string when there is none). */
export const ItemGlyph = (p: { name: string; size?: number }) => (p.name ? <Icon name={p.name} size={p.size ?? 18} /> : null)

/** One item (an enterprise card, a share, a prize family member) as the real thing: card face, prize painting or a share medallion. */
export function ItemFace(p: {
  s: GameState
  item: string
  on?: boolean
  danger?: boolean
  disabled?: boolean
  onClick?: () => void
  caption?: ComponentChildren
  size?: number
}) {
  const info = itemInfo(p.s, p.item)
  const cls = `pv-item ${p.on ? 'on' : ''} ${p.danger ? 'danger' : ''} ${p.disabled ? 'off' : ''}`
  const w = p.size ?? 96
  let face: ComponentChildren
  if (p.item.startsWith('prize:')) {
    const n = Number(p.item.slice(6)) + 1
    face = (
      <button type="button" class="pv-item-btn" aria-pressed={p.on} disabled={p.disabled || !p.onClick} onClick={p.onClick} aria-label={info.label}>
        <Art k={`board/prize_${n}`} width={Math.round(w * 1.6)} alt={info.label} fallback={<b>{info.label}</b>} />
      </button>
    )
  } else if (p.item.startsWith('share:')) {
    face = (
      <button type="button" class="pv-item-btn share" aria-pressed={p.on} disabled={p.disabled || !p.onClick} onClick={p.onClick} aria-label={info.label}>
        <Medal icon={info.icon || 'company_share'} size={Math.round(w * 0.7)} />
      </button>
    )
  } else {
    face = <CardThumb id={p.item} size={w} selected={p.on} dim={p.disabled} onClick={p.onClick} title={info.label} />
  }
  return (
    <div class={cls}>
      {face}
      <div class="pv-item-cap"><b>{info.label}</b>{p.caption ? <span>{p.caption}</span> : null}</div>
    </div>
  )
}
