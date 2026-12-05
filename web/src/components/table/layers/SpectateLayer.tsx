// The spectator's marks on the printed board: a ring (in the acting family's colour) round every place the last move touched, a dashed trail and a
// travelling piece from where something was to where it is now, and the change printed next to it in ink ("Debt 1 → 4", "+£3"). The pieces themselves
// glide by their own stable keys (kit.At); this layer only adds the glow. It also mounts the controls (SpectateDock.tsx) into the table's viewport and
// starts the controller that turns the session's move feed into ticker lines and camera glides.
import { useEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import type { Rect } from '../../../boardLayout.js'
import { BOARD_H, BOARD_W } from '../../../boardLayout.js'
import { assignFamilies } from '../../../lib/families.js'
import { useStore } from '../../../lib/store.js'
import { session } from '../../../session.js'
import { FamilyPiece } from '../../TablePieces.js'
import { Ink } from '../kit.js'
import { MotionHost } from '../MotionKit.js'
import { SpectateDock, spectate, startSpectate, type Mark } from '../SpectateDock.js'
import type { Change } from '../spectate.js'
import { anchorsBBox, scaleOf, tableView } from '../view.js'

const PAD = 14
const DOT_R = 38
const ringOf = (r: Rect): { x: number; y: number; w: number; h: number; rx: number } => {
  if (r.w < 2 && r.h < 2) return { x: r.x - DOT_R, y: r.y - DOT_R, w: DOT_R * 2, h: DOT_R * 2, rx: DOT_R }
  const w = r.w + PAD * 2
  const h = r.h + PAD * 2
  return { x: r.x - PAD, y: r.y - PAD, w, h, rx: Math.min(26, w / 2, h / 2) }
}
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const centre = (r: Rect): [number, number] => [r.x + r.w / 2, r.y + r.h / 2]

interface Shape { c: Change; to: Rect | null; from: Rect | null; i: number }

function shapesOf(m: Mark): Shape[] {
  return m.changes.map((c, i) => ({ c, i, to: c.anchors.length ? anchorsBBox(c.anchors) : null, from: c.from?.length ? anchorsBBox(c.from) : null })).filter((x) => x.to || x.from)
}

/** One move's marks. `key` on the root restarts every animation when the same move is replayed. */
export function Marks(p: { mark: Mark; famOf: (player: number | null) => string; k: number }) {
  const { mark, k } = p
  // sizes in board points that stay readable at every zoom: about 3.5 px of ring stroke and 17 px of badge text on screen
  const sw = clamp(3.5 / k, 5, 13)
  const badge = clamp(17 / k, 22, 62)
  const shapes = shapesOf(mark)
  if (!shapes.length) return null
  return (
    <div class={`spec-mark${mark.holdings ? ' holds' : ''}`} key={mark.key} style={{ '--fam': mark.color, '--sw': sw }}>
      <svg class="spec-svg" width={BOARD_W} height={BOARD_H} viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} focusable="false">
        {shapes.map(({ c, to, from, i }) => {
          const at = to ?? from!
          const ring = ringOf(at)
          const [tx, ty] = centre(at)
          const trail = to && from && Math.hypot(centre(from)[0] - tx, centre(from)[1] - ty) > 24
          const [fx, fy] = from ? centre(from) : [tx, ty]
          return (
            <g key={i} style={{ '--i': i }}>
              {trail ? <path class="spec-trail halo" d={`M${fx} ${fy} L${tx} ${ty}`} /> : null}
              {trail ? <path class="spec-trail" d={`M${fx} ${fy} L${tx} ${ty}`} /> : null}
              {from && !mark.holdings && trail ? <rect class="spec-was" {...ringOf(from)} /> : null}
              <rect class="spec-ring halo" x={ring.x} y={ring.y} width={ring.w} height={ring.h} rx={ring.rx} />
              <rect class="spec-ring" x={ring.x} y={ring.y} width={ring.w} height={ring.h} rx={ring.rx} />
            </g>
          )
        })}
      </svg>
      {mark.holdings ? null : shapes.map(({ c, to, from, i }) => {
        if (!to) return null
        const [tx, ty] = centre(to)
        const trail = from && Math.hypot(centre(from)[0] - tx, centre(from)[1] - ty) > 24
        const [fx, fy] = from ? centre(from) : [tx, ty]
        const fam = c.player !== null && ['piece', 'army', 'office'].includes(c.kind) ? p.famOf(c.player) : ''
        return (
          <div key={`f${i}`}>
            {trail ? (
              <div class="spec-fly" style={{ left: `${tx}px`, top: `${ty}px`, '--dx': `${fx - tx}px`, '--dy': `${fy - ty}px` }}>
                {fam ? <FamilyPiece family={fam} design={c.player ?? 0} size={40} title="" /> : <span class="spec-disc" />}
              </div>
            ) : null}
            {c.badge ? <Ink key={`b${i}`} p={[tx, Math.max(badge, to.y - (to.h < 2 ? DOT_R : PAD) - badge * 0.7 - (i % 2) * badge * 0.9)]} size={badge} z={760} class="spec-badge">{c.badge}</Ink> : null}
          </div>
        )
      })}
    </div>
  )
}

export function SpectateLayer() {
  const mark = useStore(spectate, (x) => x.mark)
  const s = useStore(session, (x) => x.state)
  const k = useStore(tableView, (v) => scaleOf(v))
  const root = useRef<HTMLDivElement>(null)
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const vp = (root.current?.closest('.table-vp') as HTMLElement | null) ?? null
    setHost(vp)
    return startSpectate(vp)
  }, [])
  const fams = s ? assignFamilies(s) : []
  const famOf = (player: number | null): string => (player === null ? '' : (fams[player]?.id ?? ''))
  return (
    <>
      <div class="spec-root" ref={root} aria-hidden="true">{mark && s ? <Marks mark={mark} famOf={famOf} k={k} /> : null}</div>
      <MotionHost />
      {host ? createPortal(<SpectateDock />, host) : null}
    </>
  )
}
