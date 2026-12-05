// Development gallery of every extracted asset: ?assets=<prefix> filters by key substring (e.g. ?assets=icons/ or ?assets=tokens/ship).
// Folder tabs with counts, a surface switcher (parchment / dark / felt / checker: art must read on all of them), click a tile to copy its manifest key.
import { useEffect, useMemo, useState } from 'preact/hooks'
import { loadManifest, onManifest, type AssetEntry } from '../lib/assets.js'

const SURFACES = [
  { id: 'parchment', label: 'Parchment', bg: '#eadfc2' },
  { id: 'dark', label: 'Dark panel', bg: '#231e17' },
  { id: 'felt', label: 'Felt', bg: '#2f4a3a' },
  { id: 'check', label: 'Checker', bg: 'repeating-conic-gradient(#bbb 0 25%, #eee 0 50%) 0 0 / 16px 16px' },
] as const

export function AssetGallery() {
  const [m, setM] = useState<Record<string, AssetEntry> | null>(null)
  const [surface, setSurface] = useState<(typeof SURFACES)[number]['id']>('parchment')
  const [tile, setTile] = useState(150)
  const [copied, setCopied] = useState('')
  useEffect(() => {
    loadManifest()
    return onManifest(() => fetch('/assets/manifest.json').then((r) => r.json()).then(setM))
  }, [])
  const prefix = new URLSearchParams(location.search).get('assets') ?? ''
  // bare ids (`ship_atlas_fresh`) are aliases of folder keys: list each image once
  const keys = useMemo(() => (m ? Object.keys(m).filter((k) => k.includes('/') && typeof m[k] === 'object' && (m[k] as AssetEntry).file).sort() : []), [m])
  const folders = useMemo(() => {
    const c = new Map<string, number>()
    for (const k of keys) { const f = k.split('/')[0]!; c.set(f, (c.get(f) ?? 0) + 1) }
    return [...c.entries()]
  }, [keys])
  if (!m) return <main class="setup"><p>Loading…</p></main>
  const shown = keys.filter((k) => k.includes(prefix))
  const bg = SURFACES.find((s) => s.id === surface)!.bg
  const dark = surface === 'dark' || surface === 'felt'
  const copy = (k: string) => { try { navigator.clipboard?.writeText(k) } catch { /* ignore */ } setCopied(k) }
  return (
    <main class="agal">
      <header class="agal-head">
        <h1>Assets <span class="muted">({shown.length}{prefix ? `, “${prefix}”` : ''})</span></h1>
        <nav class="agal-nav" aria-label="Folders">
          <a href="?assets=" class={prefix === '' ? 'on' : ''}>All {keys.length}</a>
          {folders.map(([f, n]) => <a key={f} href={`?assets=${f}/`} class={prefix === `${f}/` ? 'on' : ''}>{f} {n}</a>)}
        </nav>
        <div class="agal-tools">
          <span class="caps">Surface</span>
          <div class="seg">{SURFACES.map((s) => <button key={s.id} type="button" class={surface === s.id ? 'on' : ''} onClick={() => setSurface(s.id)}>{s.label}</button>)}</div>
          <label class="small">Tile <input type="range" min={60} max={400} step={10} value={tile} onInput={(e) => setTile(Number((e.currentTarget as HTMLInputElement).value))} /> {tile}px</label>
          {copied ? <span class="small muted">copied <code>{copied}</code></span> : null}
        </div>
      </header>
      <div class="agal-grid" style={{ background: bg, color: dark ? '#eee' : '#2a2118' }}>
        {shown.map((k) => {
          const e = m[k]!
          return (
            <figure key={k} class="agal-tile" style={{ width: `${tile}px` }}>
              <button type="button" class="agal-img" onClick={() => copy(k)} title={`${k}, ${e.w}x${e.h}. Click to copy the key`}>
                <img src={`/assets/${e.file}`} loading="lazy" decoding="async" width={e.w} height={e.h} style={{ maxWidth: `${tile}px`, maxHeight: `${Math.round(tile * 1.3)}px`, width: 'auto', height: 'auto' }} alt={e.alt ?? k} />
              </button>
              <figcaption><b>{k.slice(k.indexOf('/') + 1)}</b><br />{e.w}x{e.h}</figcaption>
            </figure>
          )
        })}
      </div>
    </main>
  )
}
