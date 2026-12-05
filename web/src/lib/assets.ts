// Real game art (extracted from the print-and-play PDFs) via the generated manifest (web/assets/manifest.json).
// Every accessor returns null/undefined when an asset is missing so components can fall back to their drawn versions.
import { PLAYER_ONLY } from './flags.js'

/** URL of a file under web/assets/ (`rel` like 'cards/x.webp'). The dev server serves it from the site root ('/assets/...'); the static player build is base-aware
 *  (relative to the page, so it works from any sub-path) and returns an absolute URL so that a CSS `url()` set from script resolves the same way everywhere. */
let assetRoot: string | null = null
export function assetPath(rel: string): string {
  if (!PLAYER_ONLY) return `/assets/${rel}`
  assetRoot ??= typeof document !== 'undefined' && document.baseURI ? new URL('assets/', document.baseURI).href : 'assets/'
  return assetRoot + rel
}
export interface AssetEntry {
  file: string
  w: number
  h: number
  kind?: string
  side?: string
  alt?: string
  [k: string]: unknown
}
let manifest: Record<string, AssetEntry> = {}
const listeners = new Set<() => void>()
let version = 0
/** bumps every time a manifest is set (lets late-mounting components notice a manifest that arrived before they subscribed) */
export const manifestVersion = (): number => version

export function setManifest(m: Record<string, AssetEntry>): void {
  manifest = m
  version++
  for (const f of listeners) f()
}
export async function loadManifest(): Promise<void> {
  try {
    const r = await fetch(assetPath('manifest.json'), { cache: 'no-cache' })
    if (r.ok) setManifest((await r.json()) as Record<string, AssetEntry>)
  } catch {
    /* no assets: components use their drawn fallbacks */
  }
}
export const onManifest = (f: () => void): (() => void) => (listeners.add(f), () => listeners.delete(f))

export function asset(key: string): AssetEntry | undefined {
  const e = manifest[key]
  return e && typeof e === 'object' && typeof e.file === 'string' ? e : undefined
}
export const assetUrl = (key: string): string | null => {
  const e = asset(key)
  return e ? assetPath(e.file) : null
}
export const hasAsset = (key: string): boolean => !!asset(key)

// ── engine id → manifest key ──
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
/** Card face key for any engine card id: law_*, spouse_*, ent_*, bm_*, office ids, ship:Name shipyards, setup card ids. */
export function cardKey(id: string): string {
  if (id.startsWith('ship:')) return `cards/ship_${slug(id.slice(5))}`
  if (/^\d{4}_(base|extra)_\d+$/.test(id) || /^long_1710_/.test(id)) return `cards/setup_${id}`
  return `cards/${id}`
}
export const cardUrl = (id: string): string | null => assetUrl(cardKey(id))
export const tokenKey = (name: string): string => `tokens/${name}`
export const tokenUrl = (name: string): string | null => assetUrl(tokenKey(name))

/** Raw manifest value for any key (incl. the `_cards_by_engine_id` style metadata entries); undefined when not loaded. (cards task) */
export const manifestRaw = (key: string): unknown => (manifest as Record<string, unknown>)[key]
