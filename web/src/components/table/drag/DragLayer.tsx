// The stage's drag layer: installs the pointer machinery once, works out what can be picked up for the open decision (drag_plan.ts), publishes it (the mat's supply pieces,
// the family chip and the board handles below carry `data-drag-src`), draws a soft halo over the pieces standing on the board that can be picked up, and, while a piece is
// carried, a pad on every board zone it may go to. Nothing here moves a piece: the ghost is drag_core's, the game changes only through the engine's own options.
import { useEffect, useMemo } from 'preact/hooks'
import type { GameState, Presidency } from '../../../../../engine/src/types.js'
import { assignFamilies } from '../../../lib/families.js'
import { writersBoxAnchor } from '../../../views/people_targets.js'
import { useStore, createStore } from '../../../lib/store.js'
import { isHumanSeat, needsHandover, session } from '../../../session.js'
import { LABEL_PX } from '../layers/hot_labels.js'
import { useTable } from '../kit.js'
import { anchorRect, focusRect, scaleOf, tableView } from '../view.js'
import { dragStore, installDrag, setDragPlan } from './drag_core.js'
import { dragArea, planDrags, windowHolds } from './drag_plan.js'
import { NO_PLAN } from './drag_types.js'
import { Art } from '../../Art.js'
import { FamilyPiece } from '../../TablePieces.js'
import '../../../styles/table_drag.css'

/** a pick-up spot is never smaller than this on screen (CSS px) */
const MIN_PX = 38
/** the first Presidency of a two-writer move (4+ vacant offices make the second writer free): the first drop remembers it, the second completes the pair */
const writerFirst = createStore<{ key: string; first: Presidency | null }>({ key: '', first: null })

export function DragLayer() {
  const t = useTable()
  const viewer = useStore(session, (x) => x.viewer)
  const wf = useStore(writerFirst, (x) => x)
  const active = useStore(dragStore, (x) => x.active)
  const k = useStore(tableView, (v) => Math.round(scaleOf(v) * 400) / 400)
  useEffect(() => installDrag(), [])
  const pending = t?.s.pending ?? null
  const key = pending ? `${pending.kind}|${pending.id}` : ''
  const plan = useMemo(() => {
    if (!t || !pending) return NO_PLAN
    const sess = session.get()
    const mine = isHumanSeat(sess, pending.player) && !needsHandover(sess)
    return planDrags({
      s: t.s, pending, options: t.options, targets: t.targets, mine, key,
      firstWriter: wf.key === key ? wf.first : null,
      setFirstWriter: (p) => writerFirst.set({ key, first: p }),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.s, t?.options, t?.targets, viewer, wf, key])
  useEffect(() => { setDragPlan(plan) }, [plan])
  // Escape takes back the first writer of a two-writer move
  useEffect(() => {
    if (!wf.first) return
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') writerFirst.set({ key: '', first: null }) }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [wf.first])
  // the piece and the places it goes must be on screen together: when the decision's own framing (a view's focus, the order ovals) left the piece's spot or a zone out of view
  // (the writers box under the dock, the Balance pawn off the bottom), the camera frames them all. Once per decision; a hand-placed camera is not fought.
  const sig = `${key}|${plan.board.map((b) => `${b.piece.id}:${b.piece.zones.length}`).join(',')}|${plan.family ? 'f' : ''}`
  useEffect(() => {
    const area = dragArea(plan)
    if (!area) return
    const timer = setTimeout(() => {
      const v = tableView.get()
      if (!v.auto) return
      const q = scaleOf(v)
      if (!windowHolds({ x: v.cx - v.vw / 2 / q, y: v.cy - v.vh / 2 / q, w: v.vw / q, h: v.vh / q }, area)) focusRect(area, 70, true)
    }, 120)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig])
  useEffect(() => () => setDragPlan(NO_PLAN), [])
  const fs = LABEL_PX / k
  return (
    <>
      {plan.board.map((b) => (
        <div key={b.piece.id} class={`dg-handle dg-src ${b.piece.kind}`} data-drag-src={b.piece.id} title={b.piece.label} style={{ left: `${b.p[0]}px`, top: `${b.p[1]}px`, width: `${Math.max(b.w, MIN_PX / k)}px`, height: `${Math.max(b.h, MIN_PX / k)}px` }}>
          {b.draw ? <Art k={b.draw.k} width={b.draw.w} alt="" class="dg-token" /> : null}
          {b.draw?.caption ? <span class="dg-cap">{b.draw.caption}</span> : null}
          <span class="dg-halo" />
        </div>
      ))}
      {plan.family && wf.key === key && wf.first ? <FirstWriter pr={wf.first} owner={plan.family.owner!} s={t!.s} /> : null}
      {active ? active.zones.filter((z) => z.rect).map((z) => (
        <div key={z.name} class="dg-pad" data-drop={z.name} data-dg="ok" style={{ left: `${z.rect!.x}px`, top: `${z.rect!.y}px`, width: `${z.rect!.w}px`, height: `${z.rect!.h}px`, borderWidth: `${Math.max(3, 2.4 / k)}px` }}>
          <span class="dg-pad-l" style={{ fontSize: `${fs}px` }}>{z.label}</span>
        </div>
      )) : null}
    </>
  )
}

/** The first writer of a two-writer move stands (translucent) on its Presidency's writers box until the second one is dropped (Escape takes it back). */
function FirstWriter(p: { pr: Presidency; owner: number; s: GameState }) {
  const name = writersBoxAnchor(p.pr)
  const r = anchorRect(name)
  if (!r) return null
  const fam = assignFamilies(p.s)[p.owner]?.id ?? 'hastings'
  return (
    <div class="dg-first" style={{ left: `${r.x + r.w / 2}px`, top: `${r.y + r.h / 2}px` }} title="Your first writer: drop the second (free) one, or press Escape to take it back">
      <FamilyPiece family={fam} design={p.owner * 3 + 2} size={30} />
      <span class="dg-first-n">1st</span>
    </div>
  )
}
