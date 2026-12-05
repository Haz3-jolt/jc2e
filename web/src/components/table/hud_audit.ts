// A layout audit for the table's HUD, runnable in the browser console: `__hudAudit()` (installed by TableShell). It finds every cluster of table chrome by its data-hud
// attribute and reports: clusters that overlap each other, clusters outside the window, the centre / lower-middle of the board being covered, a page that scrolls sideways,
// controls under 32 px and buttons without a name. Popovers (data-hud ends in "pop", and the chat) are reported separately: they cover things only while open.
// Pure geometry in `auditBoxes` (tested without a browser: test/table_layout.test.tsx); `auditHud` reads the DOM.

export interface Box { zone: string; x: number; y: number; w: number; h: number; popover?: boolean; parent?: string }
export interface AuditResult { viewport: string; zones: string[]; problems: string[]; popovers: string[] }

const isPopover = (z: string): boolean => /pop$/.test(z) || z === 'chat' || z.startsWith('cinema') // the cinema bar and its tile thumbnail are transient, like a popover (NOTES/cinema.md)
const overlap = (a: Box, b: Box): { w: number; h: number } => ({
  w: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
  h: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y),
})
const fmt = (b: Box): string => `${b.zone}[${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)}x${Math.round(b.h)}]`

/** Zones that sit around the board (they are allowed over the outer edge of it); everything else must keep out of the board's centre and lower-middle. */
export const FRAME_ZONES = ['topbar', 'strip', 'dock', 'dock-handle', 'zoom', 'pill']

/** `free` = the part of the board the dock leaves free, in window px. A box is "contained" in another when it lies wholly inside it (a group within the top bar). */
export function auditBoxes(boxes: Box[], vw: number, vh: number, free: { x: number; y: number; w: number; h: number }): { problems: string[]; popovers: string[] } {
  const problems: string[] = []
  const popovers: string[] = []
  const inside = (a: Box, b: Box): boolean => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!
      const b = boxes[j]!
      if (a.zone === b.zone || a.parent === b.zone || b.parent === a.zone || inside(a, b) && (a.parent || b.parent) || inside(b, a) && (a.parent || b.parent)) continue
      const o = overlap(a, b)
      if (o.w > 1 && o.h > 1) (isPopover(a.zone) || isPopover(b.zone) ? popovers : problems).push(`${fmt(a)} overlaps ${fmt(b)} by ${Math.round(o.w)}x${Math.round(o.h)}`)
    }
  }
  for (const a of boxes) {
    if (a.x < -1 || a.y < -1 || a.x + a.w > vw + 1 || a.y + a.h > vh + 1) problems.push(`${fmt(a)} is outside the ${vw}x${vh} window`)
  }
  const cx0 = free.x + free.w * 0.3
  const cx1 = free.x + free.w * 0.7
  const cy0 = free.y + free.h * 0.3
  const cy1 = free.y + free.h * 0.85
  for (const a of boxes) {
    if (isPopover(a.zone) || FRAME_ZONES.includes(a.zone) || a.parent) continue
    const o = overlap(a, { zone: 'centre', x: cx0, y: cy0, w: cx1 - cx0, h: cy1 - cy0 })
    if (o.w > 1 && o.h > 1) problems.push(`${fmt(a)} covers the board's centre`)
  }
  return { problems, popovers }
}

const shown = (e: Element): boolean => {
  const r = e.getBoundingClientRect()
  const cs = getComputedStyle(e)
  return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05
}

/** Run the audit on the live page. */
export function auditHud(): AuditResult {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const els = [...document.querySelectorAll<HTMLElement>('[data-hud]')].filter(shown)
  const boxes: Box[] = els.map((e) => {
    const r = e.getBoundingClientRect()
    const parent = e.parentElement?.closest<HTMLElement>('[data-hud]')?.dataset.hud
    return { zone: e.dataset.hud!, x: r.x, y: r.y, w: r.width, h: r.height, parent }
  })
  const stage = document.querySelector('.tshell-stage')?.getBoundingClientRect()
  const padR = parseFloat(getComputedStyle(document.querySelector('.table') ?? document.body).getPropertyValue('--pad-r')) || 0
  const free = stage ? { x: stage.left, y: Math.max(0, stage.top), w: stage.width - padR, h: Math.min(stage.bottom, vh) - Math.max(0, stage.top) } : { x: 0, y: 0, w: vw, h: vh }
  const { problems, popovers } = auditBoxes(boxes, vw, vh, free)
  if (document.documentElement.scrollWidth > vw + 1) problems.push(`the page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`)
  for (const b of document.querySelectorAll<HTMLElement>('[data-hud] button, [data-hud] a, .table-ctl button, .table-cam button')) {
    if (!shown(b) || b.closest('.dock-scroll, [data-hud="mat-pop"], [data-hud="chat"]')) continue // the decision's own buttons, the mats and the chat are audited by their owners
    const r = b.getBoundingClientRect()
    const name = (b.getAttribute('aria-label') ?? b.textContent ?? b.title ?? '').trim()
    if (!name) problems.push(`a button without a name at ${Math.round(r.x)},${Math.round(r.y)}`)
    if (r.height < 31.5 || r.width < 31.5) problems.push(`"${name.slice(0, 24)}" is only ${Math.round(r.width)}x${Math.round(r.height)} px`)
  }
  return { viewport: `${vw}x${vh}`, zones: boxes.map(fmt), problems, popovers }
}

if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__hudAudit = auditHud
