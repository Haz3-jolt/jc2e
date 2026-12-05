// Full-screen card viewer: the real printed face (and, where one exists, the real back), next/previous within a set, keyboard
// (arrows, F to turn over, +/-/0 to zoom, Escape), wheel / pinch / double-click zoom and drag-to-pan. Opens from anywhere with
// openCardViewer(); mounts itself on document.body, so no shell wiring is needed. Rules text stays in the sidebar. (Owner: cards.)
import { render } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { asset, assetPath, assetUrl, onManifest } from '../lib/assets.js'
import { backKey, cardAspect, cardFacts, cardKind, cardText, cardTitle, faceKey, hasBack, KIND_LABEL, whereIsCard } from '../lib/cardfaces.js'
import { createStore, useStore } from '../lib/store.js'
import { canSeePrivate, session } from '../session.js'
import { Icon } from './Art.js'
import '../styles/cardviewer.css'

/** One card in a viewer set. `faceDown` shows the back only and never reveals the identity. */
export interface ViewerCard { id: string; faceDown?: boolean; /** start on the back (e.g. an invested workshop) */ showBack?: boolean; note?: string }
interface Open { cards: ViewerCard[]; index: number; label?: string; nonce: number }
const viewer = createStore<{ open: Open | null }>({ open: null })
let nonce = 0
let mounted = false
let lastFocus: HTMLElement | null = null

/** Open the viewer on `cards[index]`. `label` names the set ("Laws in force"). Safe to call from any click handler. */
export function openCardViewer(cards: (string | ViewerCard)[], index = 0, label?: string): void {
  const list = cards.map((c) => (typeof c === 'string' ? { id: c } : c))
  if (!list.length) return
  if (typeof document !== 'undefined') {
    lastFocus = document.activeElement as HTMLElement | null
    if (!mounted) {
      mounted = true
      const el = document.createElement('div')
      el.id = 'card-viewer-root'
      document.body.appendChild(el)
      render(<CardViewerHost />, el)
    }
  }
  viewer.set({ open: { cards: list, index: Math.max(0, Math.min(list.length - 1, index)), label, nonce: ++nonce } })
}
export function closeCardViewer(): void {
  viewer.set({ open: null })
  const f = lastFocus
  lastFocus = null
  if (f && typeof f.focus === 'function') setTimeout(() => f.focus(), 0)
}
export const cardViewerIsOpen = (): boolean => viewer.get().open !== null

export function CardViewerHost() {
  const open = useStore(viewer, (v) => v.open)
  return open ? <Viewer key={open.nonce} open={open} /> : null
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
const MAX_ZOOM = 5

function sideAspect(id: string, back: boolean): number {
  const k = back ? backKey(id) : faceKey(id)
  const a = k ? asset(k) : undefined
  return a ? a.w / a.h : cardAspect(id)
}

function Viewer(p: { open: Open }) {
  const { cards, label } = p.open
  const [i, setI] = useState(p.open.index)
  const cur = cards[i]!
  const [back, setBack] = useState(!!cur.showBack || !!cur.faceDown)
  const [anim, setAnim] = useState<'' | 'out' | 'in'>('')
  const [tf, setTf] = useState({ s: 1, x: 0, y: 0 })
  const [, tick] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const sess = useStore(session, (x) => x)
  useEffect(() => onManifest(() => tick((n) => n + 1)), [])

  const canFlip = !cur.faceDown && hasBack(cur.id)
  const key = back || cur.faceDown ? backKey(cur.id) : faceKey(cur.id)
  const ar = sideAspect(cur.id, back || !!cur.faceDown)
  const title = cur.faceDown ? 'Face-down card' : cardTitle(cur.id)
  const kind = cur.faceDown ? 'blackmail' : cardKind(cur.id)

  const reset = () => setTf({ s: 1, x: 0, y: 0 })
  const go = (d: number) => {
    const n = i + d
    if (n < 0 || n >= cards.length) return
    setI(n)
    setBack(!!cards[n]!.showBack || !!cards[n]!.faceDown)
    reset()
  }
  const flip = () => {
    if (!canFlip || anim) return
    setAnim('out')
    setTimeout(() => { setBack((b) => !b); setAnim('in') }, 130)
    setTimeout(() => setAnim(''), 290)
  }
  const clampTf = (s: number, x: number, y: number) => {
    const r = stage.current?.getBoundingClientRect()
    const b = box.current
    s = Math.max(1, Math.min(MAX_ZOOM, s))
    if (s === 1 || !r || !b) return { s, x: 0, y: 0 }
    const mx = Math.max(0, (b.offsetWidth * s - r.width) / 2) + 80
    const my = Math.max(0, (b.offsetHeight * s - r.height) / 2) + 80
    return { s, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) }
  }
  /** zoom to `s2`, keeping the point at (cx, cy) (client coords) fixed on screen */
  const zoomAt = (s2: number, cx?: number, cy?: number) => {
    setTf((t) => {
      const r = stage.current?.getBoundingClientRect()
      const px = r && cx !== undefined ? cx - (r.left + r.width / 2) : 0
      const py = r && cy !== undefined ? cy - (r.top + r.height / 2) : 0
      const ns = Math.max(1, Math.min(MAX_ZOOM, s2))
      const k = ns / t.s
      return clampTf(ns, px - (px - t.x) * k, py - (py - t.y) * k)
    })
  }

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCardViewer(); return }
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(-1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); go(1) }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); flip() }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(tf.s * 1.35) }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomAt(tf.s / 1.35) }
      else if (e.key === '0') { e.preventDefault(); reset() }
      else if (e.key === 'Tab' && root.current) {
        const items = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null)
        if (!items.length) return
        const first = items[0]!, last = items[items.length - 1]!
        if (e.shiftKey && (document.activeElement === first || !root.current.contains(document.activeElement))) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && (document.activeElement === last || !root.current.contains(document.activeElement))) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('.cv-close')?.focus()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  // preload neighbours
  useEffect(() => {
    for (const n of [i - 1, i + 1]) {
      const c = cards[n]
      const u = c && !c.faceDown ? assetUrl(faceKey(c.id)) : null
      if (u) new Image().src = u
    }
  }, [i])

  // gestures: wheel zoom, drag-pan, pinch, swipe at 1x, double-click zoom
  const ptrs = useRef(new Map<number, { x: number; y: number }>())
  const g = useRef({ moved: false, startX: 0, startY: 0, d0: 0, s0: 1, tf0: tf, onBackdrop: false })
  const onWheel = (e: WheelEvent) => {
    e.preventDefault()
    zoomAt(tf.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY)
  }
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const h = (e: WheelEvent) => onWheel(e)
    el.addEventListener('wheel', h, { passive: false })
    return () => el.removeEventListener('wheel', h)
  })
  const onDown = (e: PointerEvent) => {
    // buttons (previous / next) keep their own clicks; the capture below would otherwise retarget them to the stage
    if ((e.target as HTMLElement).closest('button')) return
    g.current.onBackdrop = e.target === e.currentTarget
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    g.current.moved = false
    g.current.startX = e.clientX
    g.current.startY = e.clientY
    g.current.tf0 = tf
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()]
      g.current.d0 = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      g.current.s0 = tf.s
    }
  }
  const onMove = (e: PointerEvent) => {
    const pt = ptrs.current.get(e.pointerId)
    if (!pt) return
    const dx = e.clientX - pt.x, dy = e.clientY - pt.y
    pt.x = e.clientX
    pt.y = e.clientY
    if (Math.hypot(e.clientX - g.current.startX, e.clientY - g.current.startY) > 4) g.current.moved = true
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()]
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      if (g.current.d0 > 0) zoomAt(g.current.s0 * (d / g.current.d0), (a!.x + b!.x) / 2, (a!.y + b!.y) / 2)
    } else if (tf.s > 1) {
      setTf((t) => clampTf(t.s, t.x + dx, t.y + dy))
    }
  }
  const onUp = (e: PointerEvent) => {
    ptrs.current.delete(e.pointerId)
    const dx = e.clientX - g.current.startX
    const dy = e.clientY - g.current.startY
    if (ptrs.current.size === 0 && tf.s <= 1.02 && g.current.moved && Math.abs(dx) > 60 && Math.abs(dy) < 50) go(dx < 0 ? 1 : -1)
  }
  const onDouble = (e: MouseEvent) => (tf.s > 1.05 ? reset() : zoomAt(2.6, e.clientX, e.clientY))

  const facts = useMemo(() => (cur.faceDown ? [] : cardFacts(cur.id)), [cur.id, cur.faceDown])
  const s = sess.state
  const where = s && !cur.faceDown ? whereIsCard(s, cur.id, (o) => canSeePrivate(sess, o)) : ''
  const text = cur.faceDown ? 'This blackmail card is face down. Only the family holding it knows what it is.' : cardText(cur.id)
  const a = key ? asset(key) : undefined
  const alt = cur.faceDown ? 'Back of a face-down card' : `${title}${back ? ' (back)' : ''}`

  return (
    <div class="cv" ref={root} role="dialog" aria-modal="true" aria-label={`Card: ${title}`}>
      <header class="cv-top">
        <div class="cv-eyebrow">{label ?? KIND_LABEL[kind]}{cards.length > 1 ? <span class="cv-count">, {i + 1} of {cards.length}</span> : null}</div>
        <div class="cv-tools" role="toolbar" aria-label="Viewer controls">
          {canFlip ? <button type="button" class="cv-btn" onClick={flip} aria-pressed={back}>{back ? 'Show face' : 'Turn over'}</button> : null}
          <button type="button" class="cv-btn sq" onClick={() => zoomAt(tf.s / 1.35)} aria-label="Zoom out" disabled={tf.s <= 1}>−</button>
          <button type="button" class="cv-btn zoomval" onClick={reset} aria-label="Reset zoom" title="Reset zoom">{Math.round(tf.s * 100)}%</button>
          <button type="button" class="cv-btn sq" onClick={() => zoomAt(tf.s * 1.35)} aria-label="Zoom in" disabled={tf.s >= MAX_ZOOM}>+</button>
          <button type="button" class="cv-btn cv-close" onClick={closeCardViewer} aria-label="Close viewer">Close</button>
        </div>
      </header>
      <div class="cv-main">
        <div
          class="cv-stage"
          ref={stage}
          onPointerDown={onDown as never}
          onPointerMove={onMove as never}
          onPointerUp={onUp as never}
          onPointerCancel={onUp as never}
          onDblClick={onDouble as never}
          onClick={() => { if (g.current.onBackdrop && !g.current.moved) closeCardViewer() }}
        >
          <div class={`cv-card ${anim}`} ref={box} style={{ '--ar': String(ar), transform: `translate(${tf.x}px, ${tf.y}px) scale(${tf.s})` }}>
            <div class="cv-flip">
              {a ? (
                <img class="cv-img" src={assetPath(a.file)} width={a.w} height={a.h} alt={alt} draggable={false} decoding="async" />
              ) : (
                <div class="cv-textcard" role="img" aria-label={alt}>
                  <b>{title}</b>
                  {text ? <span>{text}</span> : null}
                </div>
              )}
            </div>
          </div>
          {cards.length > 1 ? (
            <>
              <button type="button" class="cv-nav prev" onClick={() => go(-1)} disabled={i === 0} aria-label="Previous card">‹</button>
              <button type="button" class="cv-nav next" onClick={() => go(1)} disabled={i === cards.length - 1} aria-label="Next card">›</button>
            </>
          ) : null}
          <div class="cv-hint" aria-hidden="true">{cards.length > 1 ? '← → browse, ' : ''}{canFlip ? 'F turn over, ' : ''}scroll or pinch to zoom, Esc closes</div>
        </div>
        <aside class="cv-side" aria-label="Card details" aria-live="polite">
          <h2 class="cv-title">{title}</h2>
          <div class="cv-kind">{KIND_LABEL[kind]}{back && !cur.faceDown ? ', back' : ''}</div>
          {text ? <p class="cv-text">{text}</p> : null}
          {facts.length ? (
            <ul class="cv-facts">
              {facts.map((f, k) => (
                <li key={k} class={f.tone ?? ''} title={f.title}>
                  {f.icon ? <Icon name={f.icon} size={18} /> : <span class="cv-bullet" aria-hidden="true">•</span>}
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {cur.note ? <p class="cv-note">{cur.note}</p> : null}
          {where ? <p class="cv-where">{where}</p> : null}
          {cards.length > 1 && cards.length <= 14 ? (
            <ol class="cv-strip" aria-label="Cards in this set">
              {cards.map((c, k) => {
                const u = c.faceDown ? assetUrl(backKey(c.id) ?? '') : assetUrl(faceKey(c.id))
                return (
                  <li key={k}>
                    <button type="button" class={`cv-sthumb ${k === i ? 'on' : ''} ${cardAspect(c.id) > 1 ? 'land' : ''}`} onClick={() => go(k - i)} aria-label={c.faceDown ? 'Face-down card' : cardTitle(c.id)} aria-current={k === i ? 'true' : undefined}>
                      {u ? <img src={u} alt="" loading="lazy" decoding="async" draggable={false} /> : <span>{k + 1}</span>}
                    </button>
                  </li>
                )
              })}
            </ol>
          ) : null}
        </aside>
      </div>
    </div>
  )
}

