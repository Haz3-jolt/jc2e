// The event tile of an Events-in-India draw: it lifts off the Events pile (where the printed board shows the next tile's painted back), grows to cover the map,
// flips to its printed face, and waits to be read (what it is, where it strikes, what it will do, in plain words). On Continue it shrinks to a corner
// thumbnail, which stays while the event resolves on the visible board (click it to read the tile again).
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Pt } from '../../../boardLayout.js'
import { Art } from '../../Art.js'
import { useStore } from '../../../lib/store.js'
import { effectiveSpeed } from '../motion.js'
import { NEXT_EVENT_SPOT, NEXT_EVENT_W } from '../layers/map_logic.js'
import { scaleOf, tableView } from '../view.js'
import type { Beat } from '../../../lib/beats_types.js'
import { tileCard } from './narrate.js'

type Stage = 'origin' | 'big' | 'thumb'
interface Box { left: number; top: number; size: number }

/** The viewport pixel of a board point, with the camera as it is right now (or about to be: the view store already holds the target of a programmed move). */
export function boardToScreen(p: Pt): { x: number; y: number } {
  const vp = typeof document !== 'undefined' ? document.querySelector('.table-vp') : null
  const r = vp?.getBoundingClientRect() ?? { left: 0, top: 0 }
  const v = tableView.get()
  const k = scaleOf(v)
  return { x: r.left + v.vw / 2 + (p[0] - v.cx) * k, y: r.top + v.vh / 2 + (p[1] - v.cy) * k }
}

/** Auto: the card is read for a while and then goes to the corner by itself (a ring on Continue shows the time left; Hold freezes it). */
export interface CardTimer { k: string; dur: number; paused: boolean; held: boolean; onHold: () => void }
export function EventCard(p: { beat: Beat; open: boolean; onContinue: () => void; onOpen: () => void; timer?: CardTimer }) {
  const card = tileCard(p.beat)
  const info = p.beat.data as { eventNo?: number; eventTotal?: number; backRegion?: string; tileId?: string }
  const slot = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Stage>(!p.open ? 'thumb' : effectiveSpeed() > 0 ? 'origin' : 'big')
  const [flipped, setFlipped] = useState(effectiveSpeed() <= 0)
  const [box, setBox] = useState<Record<Stage, Box>>({ origin: { left: 0, top: 0, size: 40 }, big: { left: 0, top: 0, size: 380 }, thumb: { left: 12, top: 56, size: 96 } })
  const k0 = useStore(tableView, (v) => scaleOf(v))

  // measure where the tile starts (its marker on the map), where it lies to be read, and where it rests
  const measure = (): void => {
    const sp = info.backRegion ? (NEXT_EVENT_SPOT as Record<string, Pt>)[info.backRegion] : undefined
    const o = sp ? boardToScreen(sp) : { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    const size0 = Math.max(24, NEXT_EVENT_W * scaleOf(tableView.get()))
    const s = slot.current?.getBoundingClientRect()
    const narrow = window.innerWidth <= 640
    const thumb = narrow ? 68 : 92
    setBox({
      origin: { left: o.x - size0 / 2, top: o.y - size0 / 2, size: size0 },
      big: s && s.width > 10 ? { left: s.left, top: s.top, size: Math.min(s.width, s.height) } : { left: window.innerWidth / 2 - 190, top: 120, size: 380 },
      thumb: { left: 12, top: 44 + 12 + (window.innerWidth <= 900 ? 48 : 0), size: thumb }, // (narrow screens keep the family strip along the top, under the bar)
    })
  }
  useLayoutEffect(() => { measure() }, [p.open, k0])
  useEffect(() => {
    const on = () => measure()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])

  // origin -> big (it flies up over the map), flips once it has arrived; closing it sends it to the corner
  useEffect(() => {
    if (!p.open) { setStage('thumb'); return }
    if (effectiveSpeed() <= 0) { setStage('big'); setFlipped(true); return }
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => { measure(); setStage('big') }))
    const t = setTimeout(() => setFlipped(true), Math.round(520 * effectiveSpeed()))
    return () => { cancelAnimationFrame(raf); clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.open])
  useEffect(() => { if (!p.open) setFlipped(true) }, [p.open])

  if (!card) return null
  const b = box[stage]
  const art = (side: 'event' | 'paint') => <Art k={`tiles/tile_${card.tileId}_${side}`} width="100%" alt={side === 'event' ? `${card.title} tile` : 'Painted back of the tile'} />
  return (
    <>
      {p.open ? (
        <div class="cin-dim" role="dialog" aria-modal="true" aria-label={`Event tile: ${card.title}`} onClick={(e) => { if (p.timer && !(e.target as HTMLElement).closest('.cin-card-text, .cin-disc')) p.onContinue() }}>
          <div class="cin-card-wrap">
            <div class="cin-slot" ref={slot} aria-hidden="true" />
            <div class={`cin-card-text${flipped ? ' on' : ''}`}>
              <div class="cin-eyebrow">{info.eventNo !== undefined && info.eventTotal !== undefined ? `Event ${info.eventNo} of ${info.eventTotal}, ` : ''}{card.stack}</div>
              <h2>{card.title}</h2>
              {card.region ? <div class="cin-where">Strikes <b>{card.region}</b></div> : null}
              <p>{card.what}</p>
              {card.steps.length ? <ul>{card.steps.map((t) => <li key={t}>{t}</li>)}</ul> : null}
              <div class="cin-go-row">
                <button type="button" class="btn primary cin-go" onClick={p.onContinue} autoFocus>
                  {p.timer ? (
                    <svg class="cin-timer" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                      <circle class="trk" cx="10" cy="10" r="8" />
                      <circle key={p.timer.k} class="arc" cx="10" cy="10" r="8" pathLength={1} style={{ animationDuration: `${p.timer.dur}ms`, animationPlayState: p.timer.paused ? 'paused' : 'running' }} />
                    </svg>
                  ) : null}
                  Continue <kbd>Space</kbd>
                </button>
                {p.timer ? <button type="button" class="btn ghost cin-hold" aria-pressed={p.timer.held} onClick={p.timer.onHold} title="Keep the tile open as long as you like; press again to go on (H)">{p.timer.held ? 'Resume' : 'Hold'} <kbd aria-hidden="true">H</kbd></button> : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
      <button type="button" class={`cin-disc ${stage}${flipped ? ' flipped' : ''}`} data-hud={stage === 'thumb' ? 'cinema-card' : undefined}
        style={{ left: `${b.left}px`, top: `${b.top}px`, width: `${b.size}px`, height: `${b.size}px` }}
        onClick={stage === 'thumb' ? p.onOpen : undefined} tabIndex={stage === 'thumb' ? 0 : -1} aria-label={stage === 'thumb' ? `This event: ${card.title}. Read the tile again` : undefined} title={stage === 'thumb' ? `${card.title}${card.region ? `, ${card.region}` : ''} (click to read again)` : undefined}>
        <span class="cin-flip">
          <span class="cin-face back">{art('paint')}</span>
          <span class="cin-face front">{art('event')}</span>
        </span>
      </button>
    </>
  )
}
