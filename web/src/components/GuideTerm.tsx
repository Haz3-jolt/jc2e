// <Term>: a word of the game's jargon with a dotted underline. Hover, focus or a tap opens a small card with its rulebook definition and, where there
// is real art (a printed icon or one of the wooden pieces), the picture. <GlossText> turns a guide text (with {{term:...}} markup and the plain
// spellings found by lib/guide/glossary.ts) into text and Terms, each term marked only once per card.
import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { glossify, termById, type Seg, type TermDef, type TermIcon } from '../lib/guide/glossary.js'
import { MOD_NAME } from '../rules/rules_hook.js'
import { GLOSSARY_TOPIC } from '../rules/topics.js'
import { Art } from './Art.js'
import { Cube, Flag, Tower } from './TablePieces.js'

function Icon(p: { icon: TermIcon }) {
  const i = p.icon
  if ('art' in i) return <Art k={i.art} height={i.h ?? 32} alt="" fallback={null} />
  switch (i.piece) {
    case 'fatigue': return <Cube kind="fatigue" size={32} title="fatigue cube" />
    case 'unrest': return <Cube kind="unrest" size={32} title="unrest cube" />
    case 'tower': return <Tower levels={2} size={44} />
    case 'flag': return <Flag color="gold" star size={40} />
    default: return null
  }
}

let closeOpen: (() => void) | null = null
let uid = 0

/** The gloss card for one definition, anchored under (or over) the word it explains. */
function Gloss(p: { def: TermDef; id: string; at: { left: number; top?: number; bottom?: number; w: number }; open: boolean }) {
  const { def, at } = p
  return (
    <span id={p.id} role="tooltip" class={`gd-gloss ${def.icon && 'art' in def.icon && def.icon.wide ? 'wide' : ''}`} hidden={!p.open} aria-live="off" style={{ left: `${at.left}px`, top: at.top !== undefined ? `${at.top}px` : undefined, bottom: at.bottom !== undefined ? `${at.bottom}px` : undefined, width: `${at.w}px` }}>
      {def.icon ? <span class="gd-gloss-icon" aria-hidden="true"><Icon icon={def.icon} /></span> : null}
      <span class="gd-gloss-text">
        <b class="gd-gloss-title">{def.title}</b>
        <span class="gd-gloss-def">{def.def}</span>
        {GLOSSARY_TOPIC[def.id] ? <span class="gd-gloss-rule">{MOD_NAME}-click for the rulebook</span> : null}
      </span>
    </span>
  )
}

export function Term(p: { id: string; children?: ComponentChildren }) {
  const def = termById(p.id)
  const ref = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [at, setAt] = useState({ left: 8, top: 0 as number | undefined, bottom: undefined as number | undefined, w: 280 })
  const idRef = useRef('')
  if (!idRef.current) idRef.current = `gd-gloss-${++uid}`
  const close = () => { setOpen(false); setPinned(false) }

  const show = () => {
    const el = ref.current
    if (el && typeof window !== 'undefined') {
      const r = el.getBoundingClientRect()
      const vw = document.documentElement.clientWidth, vh = window.innerHeight
      const w = Math.min(300, vw - 16)
      const left = Math.max(8, Math.min(r.left, vw - w - 8))
      setAt(r.bottom + 170 > vh && r.top > 180 ? { left, w, top: undefined, bottom: vh - r.top + 6 } : { left, w, top: r.bottom + 6, bottom: undefined })
    }
    if (closeOpen && closeOpen !== close) closeOpen()
    closeOpen = close
    setOpen(true)
  }
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    const scroll = () => close()
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    window.addEventListener('scroll', scroll, true)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key)
      window.removeEventListener('scroll', scroll, true)
      if (closeOpen === close) closeOpen = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!def) return <>{p.children}</>
  return (
    <span
      ref={ref}
      class={`gd-term ${open ? 'is-open' : ''}`}
      data-rule={GLOSSARY_TOPIC[p.id]}
      tabIndex={0}
      role="button"
      aria-describedby={idRef.current}
      aria-expanded={open}
      onMouseEnter={() => { if (!pinned) show() }}
      onMouseLeave={() => { if (!pinned) setOpen(false) }}
      onFocus={() => { if (!open) show() }}
      onBlur={close}
      onClick={(e) => { e.preventDefault(); if (pinned) close(); else { show(); setPinned(true) } }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (pinned) close(); else { show(); setPinned(true) } } }}
    >
      {p.children ?? def.title}
      <Gloss def={def} id={idRef.current} at={at} open={open} />
    </span>
  )
}

/** Already-split segments (see `glossify`) as text and Terms. */
export function Segs(p: { segs: Seg[] }) {
  return <>{p.segs.map((g, i) => (g.t === 'text' ? g.text : <Term key={i} id={g.id}>{g.label}</Term>))}</>
}

/** A guide text with its jargon glossed. `seen` is the card's set of terms already glossed (one per card render); components render in tree order, so
 *  a text that must claim its terms first is split with `glossify` by the caller and shown with <Segs>. */
export function GlossText(p: { text: string; seen: Set<string> }) {
  return <Segs segs={glossify(p.text, p.seen)} />
}
