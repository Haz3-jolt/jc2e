// The ship card: click a ship token (or a sea) on the board and a small card opens beside it with the real token art large, what it is, who owns it, which sea it
// is in, whether a storm struck there this turn, which shipyard built it and what it does. Wide screens: a popover anchored to the ship (it follows the ship while the
// camera moves); touch / narrow screens: a bottom sheet. Clicking a sea lists all its ships (and the board rings them). Mounts itself on document.body (like the
// card viewer), so no shell wiring is needed. State lives in `shipUi`; the board reads `open` to ring ships.
import { render } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { SeaZone } from '../../../../engine/src/types.js'
import { assignFamilies } from '../../lib/families.js'
import { playerName } from '../../lib/format.js'
import { createStore, useStore } from '../../lib/store.js'
import { session } from '../../session.js'
import { openCardViewer } from '../CardViewer.js'
import { Art } from '../Art.js'
import { designIndex, FamilyPiece } from '../TablePieces.js'
import { seaPlan } from './layers/map_logic.js'
import { shipFacts, specOf, zoneFacts, zoneName, type ShipFacts } from './ship_details.js'
import { tableView } from './view.js'
import '../../styles/table_ships.css'

export type ShipCardTarget = { kind: 'ship'; id: string } | { kind: 'zone'; zone: SeaZone }
export const shipUi = createStore<{ open: ShipCardTarget | null; nonce: number }>({ open: null, nonce: 0 })

let mounted = false
let lastFocus: HTMLElement | null = null
function mount(): void {
  if (mounted || typeof document === 'undefined') return
  mounted = true
  const el = document.createElement('div')
  el.id = 'ship-card-root'
  document.body.appendChild(el)
  render(<ShipCardHost />, el)
}
const same = (a: ShipCardTarget | null, b: ShipCardTarget): boolean => !!a && a.kind === b.kind && (a.kind === 'ship' ? a.id === (b as { id: string }).id : a.zone === (b as { zone: SeaZone }).zone)

/** Open (or, when it is already open, close) the card of one ship; `el` = the element that was clicked (the card focus returns to it). */
export function openShip(id: string, el?: HTMLElement | null): void {
  toggle({ kind: 'ship', id }, el)
}
/** Open the list card of a sea zone. */
export function openZone(zone: SeaZone, el?: HTMLElement | null): void {
  toggle({ kind: 'zone', zone }, el)
}
function toggle(t: ShipCardTarget, el?: HTMLElement | null): void {
  if (same(shipUi.get().open, t)) { closeShipCard(); return }
  lastFocus = el ?? (typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null)
  mount()
  shipUi.set({ open: t, nonce: shipUi.get().nonce + 1 })
}
export function closeShipCard(): void {
  if (!shipUi.get().open) return
  shipUi.set({ open: null })
  const f = lastFocus
  lastFocus = null
  if (f && typeof f.focus === 'function' && f.isConnected) setTimeout(() => f.focus(), 0)
}

const CARD_W = 330
const isNarrow = (): boolean => typeof window !== 'undefined' && (window.innerWidth <= 720 || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && window.innerWidth <= 900))

/** The anchor of the open ship / zone on screen (client px), found in the DOM so the card follows the piece while the camera moves. */
function anchorRect(t: ShipCardTarget): DOMRect | null {
  const sel = t.kind === 'ship' ? `[data-ship="${t.id.replace(/"/g, '')}"]` : `[data-zone-tray="${t.zone}"]`
  const el = document.querySelector(sel)
  return el ? el.getBoundingClientRect() : null
}

export function ShipCardHost() {
  const open = useStore(shipUi, (v) => v.open)
  const nonce = useStore(shipUi, (v) => v.nonce)
  return open ? <Card key={nonce} target={open} /> : null
}

function Card(p: { target: ShipCardTarget }) {
  const s = useStore(session, (x) => x.state)
  const view = useStore(tableView, (v) => `${Math.round(v.cx)}|${Math.round(v.cy)}|${Math.round(v.zoom * 100)}|${v.vw}|${v.vh}`)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; side: 'l' | 'r' } | null>(null)
  const narrow = isNarrow()
  const t = p.target
  const facts = s && t.kind === 'ship' ? (() => { const sp = specOf(t.id); return sp ? shipFacts(s, sp) : null })() : null
  const zf = s && t.kind === 'zone' ? zoneFacts(s, t.zone, seaPlan(s, t.zone).slots.map((x) => x.tok)) : null
  // a ship that sank or went home while its card was open: close it
  useEffect(() => { if (t.kind === 'ship' && s && !facts) closeShipCard() }, [t.kind, !!facts, s])
  // Escape / click elsewhere closes; focus moves into the card
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeShipCard() } }
    const down = (e: PointerEvent) => {
      const el = e.target as Element | null
      if (el?.closest?.('.shipcard, [data-ship], [data-zone-tray], .cv-root, #card-viewer-root')) return
      closeShipCard()
    }
    document.addEventListener('keydown', key, true)
    document.addEventListener('pointerdown', down, true)
    ref.current?.focus({ preventScroll: true })
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true) }
  }, [])
  // anchored placement (wide screens): beside the ship, flipped when there is no room, clamped to the window
  useLayoutEffect(() => {
    if (narrow || !ref.current) return
    const a = anchorRect(t)
    const h = ref.current.offsetHeight
    const W = window.innerWidth
    const H = window.innerHeight
    if (!a) { setPos({ left: Math.max(12, W / 2 - CARD_W / 2), top: Math.max(12, H / 2 - h / 2), side: 'r' }); return }
    const gap = 12
    const right = a.right + gap + CARD_W <= W - 8
    const left = right ? a.right + gap : Math.max(8, a.left - gap - CARD_W)
    const top = Math.max(8, Math.min(H - h - 8, a.top + a.height / 2 - h / 2))
    setPos({ left, top, side: right ? 'r' : 'l' })
  }, [view, narrow, t.kind === 'ship' ? t.id : (t as { zone: string }).zone, facts?.title, facts?.where, !!zf])
  if (!s || (!facts && !zf)) return null
  const style = narrow ? undefined : { left: `${pos?.left ?? -9999}px`, top: `${pos?.top ?? 0}px`, width: `${CARD_W}px`, visibility: pos ? ('visible' as const) : ('hidden' as const) }
  return (
    <>
      {narrow ? <div class="shipcard-backdrop" onClick={closeShipCard} aria-hidden="true" /> : null}
      <div ref={ref} class={`shipcard ${narrow ? 'sheet' : 'pop'} ${pos?.side === 'l' ? 'left' : ''}`} style={style} role="dialog" aria-label={facts ? `${facts.title}: ship` : `${zf!.name}: ships`} tabIndex={-1}>
        <button type="button" class="shipcard-x" aria-label="Close" onClick={closeShipCard}>×</button>
        {facts ? <ShipBody f={facts} /> : <ZoneBody z={zf!} />}
      </div>
    </>
  )
}

function ShipBody({ f }: { f: ShipFacts }) {
  const s = session.get().state!
  const fam = f.owner !== null ? assignFamilies(s)[f.owner] : undefined
  return (
    <>
      <header class="shipcard-head">
        <Art k={f.art} width={118} alt={`${f.title}${f.fatigued ? ', fatigued side' : ''}`} class="shipcard-art" />
        <div class="shipcard-title">
          <h3>{f.title}</h3>
          <p class="shipcard-kind">{f.kindLabel}{f.fatigued === null ? '' : f.fatigued ? ', fatigued' : ', fresh'}</p>
          {fam && f.owner !== null ? (
            <p class="shipcard-owner"><FamilyPiece family={fam.id} design={designIndex(f.owner * 3 + 1)} size={26} title={`${playerName(s, f.owner)}’s family`} /><span>{playerName(s, f.owner)}</span></p>
          ) : null}
          {f.zone && f.where !== 'yard' ? <p class="shipcard-where">{zoneName(f.zone)}</p> : f.where === 'yard' ? <p class="shipcard-where">In port</p> : null}
        </div>
      </header>
      <dl class="shipcard-facts">
        {f.facts.map((x, i) => (<div key={i}><dt>{x.head}</dt><dd>{x.text}</dd></div>))}
      </dl>
      <footer class="shipcard-foot">
        {f.yard ? <button type="button" onClick={() => openCardViewer([f.yard!], 0, 'Shipyard')}>Shipyard card</button> : null}
        {f.zone && f.where === 'sea' ? <button type="button" onClick={() => openZone(f.zone!)}>All ships here</button> : null}
      </footer>
    </>
  )
}

function ZoneBody({ z }: { z: ReturnType<typeof zoneFacts> }) {
  return (
    <>
      <header class="shipcard-head zone">
        <div class="shipcard-title">
          <h3>{z.name}</h3>
          <p class="shipcard-kind">{z.ships.length ? `${z.ships.length} ship${z.ships.length === 1 ? '' : 's'} on the board` : 'No ships'}</p>
        </div>
      </header>
      {z.ships.length ? (
        <ul class="shipcard-list">
          {z.ships.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => openShip(f.id)} aria-label={f.title1} title={f.title1}>
                <Art k={f.art} width={62} alt="" />
                <span>{f.kind === 'player' ? f.title : f.kindLabel}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <dl class="shipcard-facts">
        {z.text.map((x, i) => (<div key={i}><dd>{x}</dd></div>))}
      </dl>
    </>
  )
}
