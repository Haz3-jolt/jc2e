// Motion building blocks for the table (see NOTES/table_motion.md):
//   <Presence>        keeps a leaving piece mounted for its exit (fade / shrink / fly to a place), like AnimatePresence
//   <Fade>            a thing that changes face (the top card of a pile) fades in once the table has settled
//   useStableKeys     keys by physical piece (owner + arrival), so a piece that changes slot glides instead of popping
//   useHop            the waypoints a pawn passes between two track spaces
//   <MotionHost>      mounted once by the spectate layer: the --t-speed variable, the "table has settled" gate, coin flights and dice tumbles
import { cloneElement, isValidElement, toChildArray, type ComponentChildren, type VNode } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Pt } from '../../boardLayout.js'
import { useStore } from '../../lib/store.js'
import { moveFeed, session } from '../../session.js'
import { Coin } from '../Art.js'
import { Die } from '../TablePieces.js'
import { DUR, EASE, arcPoints, arm, assignKeys, canAnimate, disarm, easeOut, effectiveSpeed, hopPath, isArmed, ms, reserveLanding, setReduced, setSpeed, speedForDelay, tumbleFaces, type ExitSpec, type KeyEntry } from './motion.js'
import { planMotion, type CoinFlight, type DiceRoll } from './motion_plan.js'
import { describeMove, frameAnchors } from './spectate.js'
import { scaleOf, tableView } from './view.js'

// ───────────────────────────── Presence ─────────────────────────────
type Leaving = { vnode: VNode; until: number }
const holdable = (v: VNode): boolean => typeof v.type === 'function' && (v.type as unknown as { presence?: boolean }).presence === true

/** Wrap keyed `At` / `Box` / `Ink` children: when one disappears from the list it stays mounted (with its `exit` prop set) for the exit time, then goes.
 *  `exitTo(key)` says where a leaving piece flies (board point); without it the piece fades and shrinks where it stands. */
export function Presence(p: { children: ComponentChildren; exitTo?: (key: string) => Pt | undefined; exitMs?: number }) {
  const kids = toChildArray(p.children).filter(isValidElement) as VNode[]
  const prev = useRef<VNode[]>([])
  const leaving = useRef(new Map<string, Leaving>())
  const [, bump] = useState(0)
  const now = Date.now()
  const keyOf = (v: VNode): string => String(v.key ?? '')
  const cur = new Set(kids.map(keyOf))
  const speed = effectiveSpeed()
  const dur = p.exitMs ?? ms(DUR.sm)
  // pieces that came back stop leaving; pieces that vanished start leaving
  for (const k of cur) leaving.current.delete(k)
  if (canAnimate() && speed > 0) {
    for (const v of prev.current) {
      const k = keyOf(v)
      if (k && !cur.has(k) && !leaving.current.has(k) && holdable(v)) leaving.current.set(k, { vnode: v, until: now + dur + 40 })
    }
  } else leaving.current.clear()
  for (const [k, l] of leaving.current) if (l.until <= now) leaving.current.delete(k)
  prev.current = kids
  useEffect(() => {
    if (!leaving.current.size) return
    const next = Math.min(...[...leaving.current.values()].map((l) => l.until)) - Date.now()
    const t = setTimeout(() => bump((n) => n + 1), Math.max(16, next))
    return () => clearTimeout(t)
  })
  const out: VNode[] = [...kids]
  for (const [k, l] of leaving.current) {
    const spec: ExitSpec = { to: p.exitTo?.(k), ms: dur }
    out.push(cloneElement(l.vnode, { exit: spec } as Record<string, unknown>))
  }
  return <>{out}</>
}

// ───────────────────────────── Fade ─────────────────────────────
/** A wrapper that fades its content in when it mounts after the table has settled (give it a `key` that changes with the content). */
export function Fade(p: { children: ComponentChildren; drop?: boolean; class?: string }) {
  const on = useRef(isArmed() && effectiveSpeed() > 0)
  return <span class={`${on.current ? `mo-fade${p.drop ? ' drop' : ''}` : ''} ${p.class ?? ''}`} style={{ display: 'contents' }}>{p.children}</span>
}

// ───────────────────────────── stable keys ─────────────────────────────
/** Keys for a layer's pieces by physical identity. `group` = whose piece / which kind (pieces of one group are interchangeable), `slot` = where it stands now.
 *  A piece that stays in its slot keeps its key; one that changed slot takes over the key of a same-group piece that left a slot (so it glides there). */
export function useStableKeys<T>(items: readonly T[], group: (t: T) => string, slot: (t: T) => string, ns = 'p'): string[] {
  const prev = useRef<KeyEntry[]>([])
  const counter = useRef(new Map<string, number>())
  const next = assignKeys(prev.current, items, group, slot, (g) => { const n = (counter.current.get(g) ?? 0) + 1; counter.current.set(g, n); return `${ns}:${g}#${n}` })
  prev.current = next
  return next.map((e) => e.key)
}

// ───────────────────────────── pawn hops ─────────────────────────────
/** The spaces a pawn passes on its way from where it was last drawn to `index` (empty when it did not move or the move is not a walk along the track). */
export function useHop(track: readonly Pt[], index: number, opts: { max?: number; forwardOnly?: boolean } = {}): Pt[] | undefined {
  const last = useRef(index)
  const from = last.current
  last.current = index
  if (from === index) return undefined
  if (opts.forwardOnly && index < from) return undefined
  const path = hopPath(track, from, index, opts.max ?? 8)
  return path.length ? path : undefined
}

// ───────────────────────────── flights and dice ─────────────────────────────
const COIN = 24
const FLIGHT_MS = 640

function CoinFlightPiece({ f, onDone }: { f: CoinFlight; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof el.animate !== 'function') { onDone(); return }
    const dist = Math.hypot(f.to[0] - f.from[0], f.to[1] - f.from[1])
    const pts = arcPoints(f.from, f.to, clampN(30 + dist * 0.18, 36, 120), 9)
    const kf: Keyframe[] = pts.map((q, i) => {
      const t = i / (pts.length - 1)
      const e = easeOut(t)
      const p = pts[Math.round(e * (pts.length - 1))] ?? q
      return { offset: t, translate: `${p[0] - f.to[0]}px ${p[1] - f.to[1]}px`, scale: String(1 + 0.28 * Math.sin(Math.PI * t)), rotate: `${(f.i % 2 ? -1 : 1) * 300 * t}deg`, opacity: f.vanish ? 1 - t * t : f.appear ? Math.min(1, t * 4) : 1 }
    })
    const dur = ms(FLIGHT_MS + f.i * 30)
    const a = el.animate(kf, { duration: dur, delay: ms(f.i * 70), easing: 'linear', fill: 'both' })
    const fin = () => onDone()
    a.addEventListener('finish', fin)
    a.addEventListener('cancel', fin)
    return () => { a.removeEventListener('finish', fin); a.removeEventListener('cancel', fin); a.cancel() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <div ref={ref} class="mo-fly" style={{ left: `${f.to[0]}px`, top: `${f.to[1]}px`, opacity: 0 }}><Coin value={f.value} size={COIN} front /></div>
}
const clampN = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))

/** A group of dice thrown on the place of a move: they tumble (faces change, they spin and bounce), settle on the logged results, stay a moment and fade. */
function DiceTumble({ d, size, onDone }: { d: DiceRoll; size: number; onDone: () => void }) {
  const FR = 9
  const seed = d.faces.reduce((a, n, i) => a * 7 + n + i, d.id.length)
  const frames = d.faces.map((f, i) => (d.kind === 'storm' ? [0, 1, 2, 3, 4, 3, 0, 2, f] : tumbleFaces(f, FR, seed + i * 13)))
  const [fr, setFr] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const per = Math.min(5, d.faces.length)
  const pitch = size * 1.18
  const lowest = d.kind === 'storm' ? -1 : d.faces.indexOf(Math.min(...d.faces))
  useEffect(() => {
    const step = ms(66)
    let n = 0
    const t = setInterval(() => { n++; setFr(Math.min(n, FR - 1)); if (n >= FR - 1) clearInterval(t) }, Math.max(16, step))
    const hold = setTimeout(onDone, ms(FR * 66 + 1500))
    const el = root.current
    const a = el && typeof el.animate === 'function' ? el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.82 }, { opacity: 0 }], { duration: ms(FR * 66 + 1500), fill: 'forwards' }) : null
    return () => { clearInterval(t); clearTimeout(hold); a?.cancel() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div ref={root} class="mo-dice" style={{ left: `${d.at[0]}px`, top: `${d.at[1] - size * 1.3}px` }}>
      {d.faces.map((f, i) => {
        const row = Math.floor(i / per)
        const col = i % per
        const x = (col - (Math.min(per, d.faces.length - row * per) - 1) / 2) * pitch
        const y = row * pitch
        return <TumblingDie key={i} x={x} y={y} size={size} storm={d.kind === 'storm'} value={d.kind === 'storm' ? (fr >= FR - 1 ? (d.storm ?? 'blank') : (frames[i]![fr] ?? 0)) : (frames[i]![fr] ?? f)} done={fr >= FR - 1} i={i} low={i === lowest} />
      })}
    </div>
  )
}
function TumblingDie({ x, y, size, storm, value, done, i, low }: { x: number; y: number; size: number; storm: boolean; value: number | string; done: boolean; i: number; low: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof el.animate !== 'function') return
    const dir = i % 2 ? -1 : 1
    const a = el.animate([
      { translate: `${-size * 1.6 * dir}px ${-size * 1.4}px`, rotate: `${-340 * dir}deg`, scale: '0.5', opacity: 0 },
      { translate: `${-size * 0.5 * dir}px ${size * 0.15}px`, rotate: `${-90 * dir}deg`, scale: '1.1', opacity: 1, offset: 0.45 },
      { translate: `${size * 0.1 * dir}px ${-size * 0.35}px`, rotate: `${25 * dir}deg`, scale: '1.04', offset: 0.7 },
      { translate: '0px 0px', rotate: '0deg', scale: '1', opacity: 1 },
    ], { duration: ms(560), delay: ms(i * 55), easing: EASE.out, fill: 'both' })
    return () => a.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <div ref={ref} class={`mo-die${done && low ? ' low' : ''}`} style={{ left: `${x}px`, top: `${y}px`, opacity: 0 }}><Die value={value} kind={storm ? 'storm' : 'd6'} size={size} title="" /></div>
}

/** Mounted once (by the spectate layer): the speed variable, the settled gate, and the flights / dice of every applied action. */
export function MotionHost() {
  const root = useRef<HTMLDivElement>(null)
  const delay = useStore(session, (x) => x.botDelayMs)
  const k = useStore(tableView, (v) => scaleOf(v))
  const [coins, setCoins] = useState<CoinFlight[]>([])
  const [dice, setDice] = useState<DiceRoll[]>([])

  // speed: --t-speed on the stage (and the root, for the panels outside it); prefers-reduced-motion forces it to 0
  useLayoutEffect(() => {
    const sp = speedForDelay(delay)
    setSpeed(sp)
    const apply = () => {
      const v = String(effectiveSpeed())
      document.documentElement.style.setProperty('--t-speed', v)
      root.current?.closest<HTMLElement>('.table-stage')?.style.setProperty('--t-speed', v)
    }
    const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
    setReduced(!!mq?.matches)
    apply()
    const on = () => { setReduced(!!mq?.matches); apply() }
    mq?.addEventListener?.('change', on)
    return () => mq?.removeEventListener?.('change', on)
  }, [delay])

  // the table animates only once it has been on screen a moment; a redraw of everything (a new game, an undo, a load) snaps
  useEffect(() => {
    arm(650)
    let prevLen = session.get().actions.length
    let prevCfg = session.get().config
    let hadState = !!session.get().state
    let t: ReturnType<typeof setTimeout> | null = null
    const unsub = session.subscribe(() => {
      const s = session.get()
      const len = s.actions.length
      const has = !!s.state
      // a redraw of everything: no game / a game just started or loaded (the config is a new object), an undo, or a jump of several actions at once
      if (!has || !hadState || s.config !== prevCfg || len < prevLen || len > prevLen + 1) {
        disarm()
        if (t) clearTimeout(t)
        t = setTimeout(() => arm(0), 700)
      }
      prevLen = len
      prevCfg = s.config
      hadState = has
    })
    return () => { unsub(); if (t) clearTimeout(t); disarm() }
  }, [])

  // coin flights and dice for every applied action
  useEffect(() => {
    let lastId = moveFeed.get().seq
    return moveFeed.subscribe(() => {
      for (const ev of moveFeed.get().events) {
        if (ev.id <= lastId) continue
        lastId = ev.id
        if (!canAnimate()) continue
        try {
          const kinds = session.get().seatKinds
          const mv = describeMove(ev, { seatKinds: kinds })
          const v = tableView.get()
          const where: Pt | null = mv.frame ? [mv.frame.x + mv.frame.w / 2, mv.frame.y + mv.frame.h / 2] : (() => { const { frame } = frameAnchors(mv.changes.flatMap((c) => c.anchors)); return frame ? ([frame.x + frame.w / 2, frame.y + frame.h / 2] as Pt) : null })()
          const plan = planMotion(ev, where, [v.cx, v.cy])
          if (plan.coins.length) {
            const landAt = Date.now() + ms(FLIGHT_MS) * 0.92
            for (const c of plan.coins) reserveLanding(c.to, 36, landAt + ms(c.i * 70))
            setCoins((x) => [...x, ...plan.coins].slice(-24))
          }
          if (plan.dice.length) setDice((x) => [...x, ...plan.dice].slice(-3))
        } catch { /* a motion must never break a move */ }
      }
    })
  }, [])
  const dieSize = clampN(40 / k, 42, 92)
  return (
    <div class="mo-root" ref={root} aria-hidden="true" data-motion={`${effectiveSpeed()}`}>
      {coins.map((c) => <CoinFlightPiece key={c.id} f={c} onDone={() => setCoins((x) => x.filter((y) => y.id !== c.id))} />)}
      {dice.map((d) => <DiceTumble key={d.id} d={d} size={dieSize} onDone={() => setDice((x) => x.filter((y) => y.id !== d.id))} />)}
    </div>
  )
}
