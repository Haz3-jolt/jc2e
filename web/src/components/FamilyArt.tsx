// Family identity art: the printed family-board header, board thumbnails, the printed family-action roundels, piece discs and coin purses.
// Everything is cut from the real print-and-play boards by scripts/assets/families.py (assets/families/*, assets/manifest.families.json).
import type { ComponentChildren } from 'preact'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { ACTION_ICON_FILE, CROWN_FAMILY, coinsFor, familyOfPlayer, familyUrl, type Family } from '../lib/families.js'
import { Icon } from './Art.js'
import '../styles/families.css'
import '../styles/mats.css' // (the family mats' shared rules: purse, family head, action roundels; loaded with the pieces that use them)
import '../styles/mats_family.css'

const hide = (e: Event) => ((e.currentTarget as HTMLElement).style.visibility = 'hidden')

/** The name + flourish strip of a family board (600x163), on printed parchment so it reads in both themes. */
export function FamilyHead(p: { fam: Family; compact?: boolean; class?: string }) {
  const w = p.fam.isCrown ? 760 : 600, h = p.fam.isCrown ? 177 : 163
  return (
    <span class={`fam-head ${p.compact ? 'compact' : ''} ${p.fam.isCrown ? 'crown' : ''} ${p.class ?? ''}`} style={{ '--pc': p.fam.colour }}>
      <img src={familyUrl(p.fam.head)} width={w} height={h} alt={`${p.fam.name}${p.fam.isCrown ? '' : ' family'}`} loading="lazy" decoding="async" onError={hide} />
    </span>
  )
}
export const FamilyHeadFor = (p: { s: GameState | null; id: PlayerId; compact?: boolean }) => <FamilyHead fam={familyOfPlayer(p.s, p.id)} compact={p.compact} />

/** The whole printed family board (640 px wide, 640x264) as a thumbnail. The Crown uses its head strip. */
export function FamilyThumb(p: { fam: Family; class?: string; eager?: boolean }) {
  const crown = p.fam.isCrown
  return (
    <span class={`fam-thumb ${crown ? 'crown' : ''} ${p.class ?? ''}`} style={{ '--pc': p.fam.colour }}>
      <img src={familyUrl(p.fam.thumb)} width={crown ? 760 : 640} height={crown ? 177 : 264} alt={`${p.fam.name} board`} loading={p.eager ? 'eager' : 'lazy'} decoding="async" onError={hide} />
    </span>
  )
}

export const ACTION_SHORT: Record<string, string> = {
  enlist_writer: 'Writer', enlist_officer: 'Officer', seek_share: 'Share', purchase_shipyard: 'Shipyard', purchase_workshop: 'Workshop', purchase_luxury: 'Luxury',
}
/** The printed round action icon (quill hand, musket, heart shield, anchor, cog, top hat). */
export function ActionRoundel(p: { action: string; size?: number; title?: string; class?: string }) {
  const f = ACTION_ICON_FILE[p.action]
  const s = p.size ?? 30
  if (!f) return null
  return <img class={`act-roundel ${p.class ?? ''}`} src={familyUrl(f)} width={s} height={s} alt={p.title ?? ACTION_SHORT[p.action] ?? p.action} title={p.title} loading="lazy" decoding="async" />
}

/** A family piece / role marker: printed icon (or a number) on a parchment disc ringed in the family ink. */
export function Disc(p: { colour: string; icon?: string; children?: ComponentChildren; size?: number; title?: string; solid?: boolean; class?: string }) {
  const s = p.size ?? 24
  return (
    <span class={`disc ${p.solid ? 'solid' : ''} ${p.class ?? ''}`} style={{ '--pc': p.colour, width: `${s}px`, height: `${s}px` }} title={p.title} role={p.title ? 'img' : undefined} aria-label={p.title}>
      {p.icon ? <Icon name={p.icon} size={Math.round(s * 0.7)} title={p.title} class="icon-bare" /> : p.children}
    </span>
  )
}

/** Cash as real coins, largest first (collapsing to ×n), followed by the figure. */
export function Purse(p: { cash: number; size?: number; label?: boolean }) {
  const size = p.size ?? 20
  const groups = coinsFor(p.cash)
  const tot = groups.reduce((a, g) => a + g.n, 0)
  return (
    <span class="purse" title={`£${p.cash} in the family treasury`} role="img" aria-label={`£${p.cash}`}>
      <span class="purse-coins" aria-hidden="true">
        {p.cash <= 0 ? <span class="muted">none</span> : groups.map((g) => (
          <span key={g.value} class="pcoin">
            {tot <= 6
              ? Array.from({ length: g.n }, (_, i) => <img key={i} src={familyUrl(`families/coin_${g.value}.webp`)} width={size} height={size} alt="" loading="lazy" decoding="async" style={{ marginLeft: i ? `${-Math.round(size * 0.55)}px` : 0 }} />)
              : <><img src={familyUrl(`families/coin_${g.value}.webp`)} width={size} height={size} alt="" loading="lazy" decoding="async" /><i>×{g.n}</i></>}
          </span>
        ))}
      </span>
      <b class="purse-n">£{p.cash}</b>
    </span>
  )
}

/** A Crown promise cube (cut from the printed Crown board). */
export function CrownCube(p: { n?: number; size?: number; title?: string }) {
  const s = p.size ?? 20
  return (
    <span class="ccube" title={p.title}>
      <img src={familyUrl('families/crown_cube.webp')} width={s} height={Math.round(s * 1.1)} alt="" loading="lazy" decoding="async" />
      {p.n !== undefined ? <b>×{p.n}</b> : null}
    </span>
  )
}

/** The printed climate strip of the Crown board with a promise cube on the current climate. */
export function CrownClimate(p: { climate: number; width?: number }) {
  // circle centres as fractions of the cropped strip (see centers in assets/manifest.families.json)
  const cx = [172, 337, 500, 665, 829].map((x) => (x - 60) / 880)
  const cy = (517 - 325) / 265
  return (
    <span class="crown-climate" style={p.width ? { width: `${p.width}px` } : undefined}>
      <img src={familyUrl('families/crown_climate.webp')} width={700} height={211} alt={`Climate track of the Crown board (current climate marked)`} loading="lazy" decoding="async" onError={hide} />
      <img class="cc-cube" src={familyUrl('families/crown_cube.webp')} alt="" aria-hidden="true" style={{ left: `${(cx[p.climate] ?? 0) * 100}%`, top: `${cy * 100}%` }} />
    </span>
  )
}

/** One of the five printed climate hexagons (0 bull, 1 stag, 2 lion, 3 bear, 4 peacock). */
export function ClimateHex(p: { climate: number; size?: number; title?: string; dim?: boolean }) {
  const s = p.size ?? 22
  return <img class={`climate-hex ${p.dim ? 'dim' : ''}`} src={familyUrl(`families/climate_${p.climate}.webp`)} width={s} height={s} alt={p.title ?? ''} title={p.title} loading="lazy" decoding="async" />
}
