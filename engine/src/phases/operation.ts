// IV. Company Operation (rules p17): offices act in ribbon order, left to right, starting with the Chairman.
// This module only sequences OpUnits (see ops/*). Each unit stores its state in g.s.ctx.sub.
import type { PendingHandler, PhaseModule } from '../protocol.js'
import { OP_UNITS } from '../ops/index.js'
import { finishPhase } from './flow.js'
import { boardOfControlWindow, militaryOversightWindow } from './contracts.js'
import type { Game } from '../game.js'
import type { OfficeId } from '../types.js'

/** Office whose Company Operation just ended (for the Board of Control / Military Oversight windows, p. law cards 34 & 47). */
function officeOf(g: Game, unitId: string): OfficeId | null {
  if (unitId === 'director') return g.s.offices.governor_general.inPlay ? 'governor_general' : 'director_of_trade'
  if (unitId === 'shipping') return 'manager_of_shipping'
  if (unitId === 'military') return 'military_affairs'
  if (unitId === 'china') return 'superintendent_china'
  if (unitId.startsWith('presidency:')) return `president_${unitId.slice(11)}` as OfficeId
  return null
}

const ORDER = ['chairman', 'director', 'shipping', 'military', 'presidency:bombay', 'presidency:madras', 'presidency:bengal', 'china']

const handlers: Record<string, PendingHandler> = {}
for (const u of Object.values(OP_UNITS)) Object.assign(handlers, u.handlers)

const module: PhaseModule = {
  phase: 'operation',
  advance(g) {
    const s = g.s
    if (s.step === 'start') {
      g.step('run', { idx: 0, sub: {} })
      return
    }
    const idx = s.ctx.idx as number
    if (idx >= ORDER.length) {
      finishPhase(g)
      return
    }
    const unit = OP_UNITS[ORDER[idx]!]!
    const done = s.ctx.unitDone ? true : unit.advance(g)
    if (done && !s.pending) {
      // Law windows run once the unit has finished acting (units are not re-advanced afterwards).
      s.ctx.unitDone = true
      const id = ORDER[idx]!
      const off = officeOf(g, id)
      if (off) {
        if (!boardOfControlWindow(g, off) || s.pending) return
        if (id === 'military' && (!militaryOversightWindow(g) || s.pending)) return
      }
      s.ctx.idx = idx + 1
      s.ctx.sub = {}
      s.ctx.unitDone = false
    }
  },
  handlers,
}
export default module
