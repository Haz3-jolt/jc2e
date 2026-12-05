// Builds the resolver's Probe from a real element and a pointer position (browser only; the logic lives in resolve.ts).
import { BOARD_H, BOARD_W } from '../boardLayout.js'
import type { Probe, RNode } from './resolve.js'

const nodeOf = (e: Element): RNode => {
  const img = e instanceof HTMLImageElement ? e.alt : null
  const cn = (e as { className?: unknown }).className
  const cls = typeof cn === 'string' ? cn : (cn as { baseVal?: string } | undefined)?.baseVal ?? ''
  // an SVG <title> child is the accessible name of its parent (the tower, the region outline)
  const svgTitle = e instanceof SVGElement ? e.querySelector(':scope > title')?.textContent : null
  return { rule: e.getAttribute('data-rule'), title: e.getAttribute('title') ?? svgTitle ?? null, aria: e.getAttribute('aria-label'), alt: img, cls: cls.split(/\s+/).filter(Boolean), text: /\b(mat-slot-box|mat-ink-t|mat-plaque-t|matpanel-t)\b/.test(cls) ? (e.textContent ?? '').slice(0, 60) : null }
}

/** Board point under a client position, or null when the pointer is not over the table's stage. */
export function boardPointAt(clientX: number, clientY: number): { x: number; y: number } | null {
  const stage = document.querySelector('.table-stage')
  if (!stage) return null
  const r = stage.getBoundingClientRect()
  if (!r.width || clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null
  return { x: ((clientX - r.left) / r.width) * BOARD_W, y: ((clientY - r.top) / r.height) * BOARD_H }
}

export function probeOf(target: Element, clientX: number, clientY: number): Probe {
  const chain: RNode[] = []
  for (let e: Element | null = target; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    chain.push(nodeOf(e))
    if (e.classList?.contains('table-stage') || e.classList?.contains('table-vp')) break // the board itself is resolved by position
  }
  const inStage = !!target.closest('.table-stage')
  return { chain, board: inStage ? boardPointAt(clientX, clientY) : null, inStage, inDecision: !!target.closest('.decision-slot, .panel.decision, .dock') }
}
