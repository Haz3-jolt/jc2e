// Army pieces as the real punch-out tokens (regiments, the 7 local alliances), family pieces (officers, writers: no print art, so a
// parchment disc ringed in the family colour with the printed icon), trophies and region emblems. Used by the Armies panel, the
// region dialog and the defence / Deploy decision views. Everything falls back to a plain label when an asset is missing. Owner: map_tokens.
import type { ComponentChildren } from 'preact'
import { ALLIANCE_BY_ID } from '../../../engine/src/data/index.js'
import type { ArmyPiece, GameState, PlayerId } from '../../../engine/src/types.js'
import { asset, assetPath } from '../lib/assets.js'
import { playerName } from '../lib/format.js'
import { Art, useManifestTick } from './Art.js'
import { PieceDisc, openZoom } from './ArtKit.js'
import '../styles/board.css'

/** Path of the 128 px copy of a round tile painting / event face (assets/tiles/t/, made by scripts/assets/make_thumbs.py), for small widgets. */
export const thumbSrc = (file: string, w: number): string | null => (file.startsWith('tiles/') && w <= 70 ? assetPath(`tiles/t/${file.slice(6)}`) : null)

/** A manifest image at a given CSS width; the height follows the real aspect ratio so nothing shifts when it loads. Small tile art uses the 128 px copy. */
export function Pic(p: { k: string; w: number; alt?: string; class?: string; title?: string; fallback?: ComponentChildren; loading?: 'lazy' | 'eager' }) {
  useManifestTick()
  const a = asset(p.k)
  if (!a) return <>{p.fallback ?? null}</>
  const h = Math.round((p.w * a.h) / a.w)
  const t = thumbSrc(a.file, p.w)
  if (!t) return <Art k={p.k} width={p.w} height={h} class={p.class} alt={p.alt} title={p.title} loading={p.loading} />
  return (
    <img
      class={`art ${p.class ?? ''}`} src={t} width={p.w} height={h} alt={p.alt ?? (typeof a.alt === 'string' ? a.alt : '')} title={p.title} loading={p.loading ?? 'lazy'} decoding="async" draggable={false}
      onError={(e) => { const i = e.currentTarget as HTMLImageElement; if (!i.src.endsWith(a.file)) i.src = assetPath(a.file) }}
    />
  )
}

/** A small picture that opens full size in the viewer when clicked (a real button). */
export function ZoomPic(p: { k: string; w: number; alt: string; caption?: string; class?: string; fallback?: ComponentChildren }) {
  useManifestTick()
  if (!asset(p.k)) return <>{p.fallback ?? null}</>
  return (
    <button type="button" class={`zoomable ${p.class ?? ''}`} aria-label={`View ${p.alt} full size`} title="Click to enlarge" onClick={() => openZoom({ k: p.k, caption: p.caption ?? p.alt })}>
      <Pic k={p.k} w={p.w} alt={p.alt} />
    </button>
  )
}

export const RegimentToken = (p: { size?: number; tired?: boolean; title?: string }) => (
  <Pic k={p.tired ? 'tokens/regiment_back' : 'tokens/regiment'} w={p.size ?? 30} class={`tok tok-reg ${p.tired ? 'tired' : ''}`} alt={p.tired ? 'Regiment (exhausted)' : 'Regiment'} title={p.title} fallback={<span class={`tok-fb ${p.tired ? 'tired' : ''}`}>Reg.</span>} />
)
export const AllianceToken = (p: { id: string; size?: number; tired?: boolean; title?: string }) => (
  <Pic
    k={p.tired ? `tokens/alliance_${p.id}_back` : `tokens/alliance_${p.id}`} w={p.size ?? 40} class={`tok tok-ally ${p.tired ? 'tired' : ''}`} alt={`${ALLIANCE_BY_ID[p.id]?.name ?? p.id}${p.tired ? ' (not ready)' : ''}`} title={p.title}
    fallback={<span class={`tok-fb ${p.tired ? 'tired' : ''}`}>{ALLIANCE_BY_ID[p.id]?.name ?? p.id}</span>}
  />
)
export const TrophyToken = (p: { size?: number; title?: string }) => <Pic k="tokens/trophy" w={p.size ?? 26} class="tok tok-trophy" alt="Trophy" title={p.title ?? 'Trophy'} fallback={<span class="tok-fb">T</span>} />

/** An officer: parchment disc ringed in the owning family's colour, printed musket icon. `tired` = exhausted (shown hollow, dashed ring). */
export const OfficerPiece = (p: { s: GameState | null; owner: PlayerId; size?: number; tired?: boolean; title?: string }) => (
  <PieceDisc state={p.s} owner={p.owner} icon="officer" size={p.size ?? 28} ghost={p.tired} title={p.title ?? `${p.s ? playerName(p.s, p.owner) : 'Family'}'s officer${p.tired ? ' (exhausted)' : ''}`} />
)
/** A writer: the same disc with the printed quill hand. */
export const WriterPiece = (p: { s: GameState | null; owner: PlayerId; size?: number; ghost?: boolean; title?: string }) => (
  <PieceDisc state={p.s} owner={p.owner} icon="writer" size={p.size ?? 28} ghost={p.ghost} title={p.title ?? `${p.s ? playerName(p.s, p.owner) : 'Family'}'s writer`} />
)

/** Any Army piece as its token: regiment, local alliance or officer (family disc). `exhausted` pieces are shown spent. */
export function PieceToken(p: { s: GameState | null; piece: ArmyPiece; size?: number }) {
  const { piece: pc } = p
  const size = p.size ?? 36
  if (pc.kind === 'regiment') return <RegimentToken size={size} tired={pc.exhausted} />
  if (pc.kind === 'alliance') return <AllianceToken id={pc.id} size={Math.round(size * 1.12)} tired={pc.exhausted} />
  return <OfficerPiece s={p.s} owner={pc.owner} size={size} tired={pc.exhausted} />
}

/** The round painting of a region (tiles/region_<id>_paint) as a small emblem. */
export function RegionEmblem(p: { region: string; size?: number; class?: string; title?: string }) {
  const s = p.size ?? 24
  return <Pic k={`tiles/region_${p.region}_paint`} w={s} class={`emblem ${p.class ?? ''}`} alt="" title={p.title} fallback={<span class="emblem-fb" style={{ width: `${s}px`, height: `${s}px` }} />} />
}
