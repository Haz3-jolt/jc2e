// Small hooks of the table game screen (TableShell): the same behaviours Shell.tsx has, plus the table-only ones (phone start camera).
import { useEffect, useState } from 'preact/hooks'
import { BOARD_H } from '../../boardLayout.js'
import { useStore } from '../../lib/store.js'
import { isHumanSeat, session } from '../../session.js'
import { ui } from '../../ui.js'
import { fitScale, focusRect, scaleOf, setView, tableView } from './view.js'

/** Keep `--tbar` (on the shell) equal to the real height of the slim top bar, so the stage is exactly the rest of the window. */
export function useTopbarHeight(): void {
  useEffect(() => {
    const bar = document.querySelector('.tshell .topbar') as HTMLElement | null
    const shell = document.querySelector('.tshell') as HTMLElement | null
    if (!bar || !shell) return
    const set = () => shell.style.setProperty('--tbar', `${Math.ceil(bar.getBoundingClientRect().height)}px`)
    set()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(set)
    ro.observe(bar)
    return () => ro.disconnect()
  }, [])
}

/** The decision key of the human decision now pending ('' when it is a bot's or none). */
export function useHumanDecisionKey(): string {
  return useStore(session, (x) => {
    const p = x.state?.pending
    return p && isHumanSeat(x, p.player) ? `${p.kind}|${p.player}|${x.actions.length}` : ''
  })
}

/** Does the open decision put anything clickable on the board? (Then the board itself is its interface.) */
export function decisionUsesBoard(): boolean {
  const t = ui.get().boardTargets
  return !!(t.anchors && Object.keys(t.anchors).length) || !!(t.orders && Object.keys(t.orders).length) || !!(t.regions && Object.keys(t.regions).length) || !!(t.zones && Object.keys(t.zones).length) || !!(t.offices && Object.keys(t.offices).length)
}

/** A phone starts on the map (the right 40% of the board), at a size you can read: the whole board would be a 200 px strip. A decision that frames something wins. */
export function usePhoneCamera(narrow: boolean): void {
  useEffect(() => {
    if (!narrow) return
    const v = tableView.get()
    const t = ui.get().boardTargets
    if (v.vw > 0 && v.vw < 700 && v.zoom <= 1.001 && !t.focus?.length && !(t.anchors && Object.keys(t.anchors).length)) focusRect({ x: 1338, y: 0, w: 927, h: BOARD_H }, 24, true)
  }, [narrow])
}

/** On a phone a framed region is never shown smaller than this (CSS px per board point): the Guide's, a decision's or the spectator's frames can be wider than the screen, and pieces at a third of a pixel per point cannot be read or tapped. The frame keeps its centre and is zoomed in; Fit (the button) still shows the whole board. */
export const PHONE_MIN_K = 0.32
export function usePhoneFloor(narrow: boolean): void {
  useEffect(() => {
    if (!narrow) return
    return tableView.subscribe(() => {
      const t = tableView.get()
      if (!t.auto || t.zoom <= 1.001 || t.vw >= 700 || scaleOf(t) >= PHONE_MIN_K - 1e-3) return
      setView({ zoom: PHONE_MIN_K / fitScale(t.vw, t.vh) }, true)
    })
  }, [narrow])
}

/** Is the stage (the board and its dock) on screen? False once the page is scrolled down to the Tray. */
export function useStageVisible(): boolean {
  const [on, setOn] = useState(true)
  useEffect(() => {
    const el = document.querySelector('.tshell-stage')
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => setOn(es[0]!.intersectionRatio > 0.25), { threshold: [0, 0.25, 0.5] })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return on
}

/** Scroll the page so the stage (board + dock) fills the window again. */
export function scrollToBoard(): void {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
/** Scroll down to the Tray (Parliament and the family mats). */
export function scrollToTray(): void {
  const el = document.querySelector('.tshell-tray')
  if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' })
}
