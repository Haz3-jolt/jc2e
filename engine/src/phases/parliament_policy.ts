// Policy consequences (rules p34): Tax, Window Tax, Bonus, Power.
// Pending kinds: parl_tax_return, parl_window_return, parl_power_swap.
import { DIAL } from '../data/index.js'
import { Game, assert } from '../game.js'
import { gain, pay } from '../mech/basic.js'
import type { PendingHandler } from '../protocol.js'
import type { Action, PlayerId } from '../types.js'
import {
  act,
  combos,
  fromPm,
  inEffect,
  isSubMultiset,
  pctx,
  returnItem,
  targetItems,
  totalWindows,
  windowItems,
  windowWeight,
} from './parliament_util.js'

interface ConsCtx {
  index: number
  extraWindow: boolean
  tasks: ('tax' | 'window' | 'bonus' | 'power')[]
  ti: number
  pi: number
  order: PlayerId[]
}
const cons = (g: Game) => pctx(g).cons as ConsCtx

/** Does enacting dial space `index` involve a window tax right now? */
export function hasWindowTax(g: Game, index: number, extraWindow: boolean): boolean {
  const d = DIAL[index]!
  if (d.consequence !== 'tax') return false
  const repealed = inEffect(g.s, 'law_window_tax_repeal')
  return (d.windowTax && !repealed) || extraWindow
}

/** Begin enacting the policy consequence of dial space `index` (ctx.cons); then call consAdvance until it returns true. */
export function consStart(g: Game, index: number, extraWindow: boolean): void {
  const d = DIAL[index]!
  const tasks: ConsCtx['tasks'] = []
  if (d.consequence === 'tax') {
    tasks.push('tax')
    if (hasWindowTax(g, index, extraWindow)) tasks.push('window')
  } else tasks.push(d.consequence)
  pctx(g).cons = { index, extraWindow, tasks, ti: 0, pi: 0, order: fromPm(g) } satisfies ConsCtx
  g.log(`Policy: ${d.consequence}${tasks.includes('window') ? ' + window tax' : ''} on ${d.target.replace('_', ' ')}`)
}

/** Continue the consequence. Returns true when finished; may pend (returns false). */
export function consAdvance(g: Game): boolean {
  const s = g.s
  const c = cons(g)
  const target = DIAL[c.index]!.target
  while (c.ti < c.tasks.length) {
    const task = c.tasks[c.ti]!
    if (task === 'bonus') {
      for (const p of c.order) {
        const n = targetItems(s, p, target).length
        if (n > 0) {
          gain(g, p, n)
          g.log(`Bonus: player ${p} takes £${n}`)
        }
      }
      c.ti++
      c.pi = 0
    } else if (task === 'tax') {
      while (c.pi < c.order.length) {
        const p = c.order[c.pi]!
        const n = targetItems(s, p, target).length
        if (n === 0) {
          c.pi++
        } else if (s.players[p]!.cash >= n) {
          pay(g, p, n)
          g.log(`Tax: player ${p} pays £${n}`)
          c.pi++
        } else {
          g.pend('parl_tax_return', p, `Player ${p}: you cannot pay the tax of £${n}; choose what is returned to the supply`, {
            owed: n,
            cash: s.players[p]!.cash,
            items: targetItems(s, p, target),
          })
          return false
        }
      }
      c.ti++
      c.pi = 0
    } else if (task === 'window') {
      while (c.pi < c.order.length) {
        const p = c.order[c.pi]!
        const w = totalWindows(s, p)
        if (w === 0) {
          c.pi++
        } else if (s.players[p]!.cash >= w) {
          pay(g, p, w)
          g.log(`Window tax: player ${p} pays £${w}`)
          c.pi++
        } else {
          g.pend('parl_window_return', p, `Player ${p}: you cannot pay the window tax of £${w}; choose what is returned to the supply`, {
            owed: w,
            cash: s.players[p]!.cash,
            items: windowItems(s, p),
          })
          return false
        }
      }
      c.ti++
      c.pi = 0
    } else {
      // power
      const i = s.power.tokens.indexOf(target)
      if (i > 0) {
        // The Power track is a tree (rules board): Social on top, Company Share below it, Shipping and Manufacturing (positions 2 and 3)
        // both hang under Company Share, so the next higher marker of either bottom marker is the one in position 1.
        const up = i === 3 ? 1 : i - 1
        const t = s.power.tokens
        ;[t[up], t[i]] = [t[i]!, t[up]!]
        g.log(`Power: ${target} swaps with ${t[i]} on the Power track`)
        c.ti++
        continue
      }
      g.pend('parl_power_swap', s.parliament.pm, `Player ${s.parliament.pm}: ${target} is already top of the Power track; swap any two other markers`, {
        tokens: [...s.power.tokens],
      })
      return false
    }
  }
  return true
}

function taxOptions(g: Game, pd: { player: PlayerId | null }): Action[] {
  const p = pd.player!
  const c = cons(g)
  const items = targetItems(g.s, p, DIAL[c.index]!.target)
  const unpaid = Math.max(0, items.length - g.s.players[p]!.cash)
  return combos(items, unpaid).map((it) => act('parl_tax_return', p, { items: it }))
}

/** Subsets of window items to return: remaining windows must fit the cash and no returned item could have been kept. */
function windowReturnSets(g: Game, p: PlayerId): string[][] {
  const s = g.s
  const items = windowItems(s, p)
  const cash = s.players[p]!.cash
  const total = items.reduce((n, x) => n + x.w, 0)
  const out: string[][] = []
  const seen = new Set<string>()
  const n = items.length
  for (let mask = 0; mask < 1 << Math.min(n, 12); mask++) {
    const ret = items.filter((_, i) => mask & (1 << i))
    const retW = ret.reduce((m, x) => m + x.w, 0)
    const kept = total - retW
    if (kept > cash) continue
    if (ret.some((x) => kept + x.w <= cash)) continue
    const key = ret.map((x) => x.item).sort().join('|')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(ret.map((x) => x.item))
    if (out.length >= 40) break
  }
  // greedy fallback (always valid, also covers players with more than 12 window items)
  const order = [...items].sort((a, b) => b.w - a.w)
  const ret: typeof items = []
  let kept = total
  for (const it of order) {
    if (kept <= cash) break
    ret.push(it)
    kept -= it.w
  }
  for (const it of [...ret]) {
    if (kept + it.w <= cash) {
      ret.splice(ret.indexOf(it), 1)
      kept += it.w
    }
  }
  const gkey = ret.map((x) => x.item).sort().join('|')
  if (!seen.has(gkey)) out.push(ret.map((x) => x.item))
  return out
}

export const policyHandlers: Record<string, PendingHandler> = {
  parl_tax_return: {
    options: taxOptions,
    apply(g, pd, a) {
      const p = pd.player!
      const c = cons(g)
      assert(a.type === 'parl_tax_return', 'expected parl_tax_return')
      const have = targetItems(g.s, p, DIAL[c.index]!.target)
      const paid = Math.min(have.length, g.s.players[p]!.cash)
      const items: string[] = Array.isArray(a.items) ? a.items : []
      assert(items.length === have.length - paid, `you must return exactly ${have.length - paid} item(s)`)
      assert(isSubMultiset(items, have), 'you can only return targets you own')
      pay(g, p, paid)
      g.log(`Tax: player ${p} pays £${paid} and returns ${items.length} item(s)`)
      for (const it of items) returnItem(g, p, it)
      c.pi++
    },
  },
  parl_window_return: {
    options: (g, pd) => windowReturnSets(g, pd.player!).map((it) => act('parl_window_return', pd.player!, { items: it })),
    apply(g, pd, a) {
      const p = pd.player!
      const c = cons(g)
      assert(a.type === 'parl_window_return', 'expected parl_window_return')
      const have = windowItems(g.s, p)
      const items: string[] = Array.isArray(a.items) ? a.items : []
      assert(isSubMultiset(items, have.map((x) => x.item)), 'you can only return items that carry window icons')
      const total = have.reduce((n, x) => n + x.w, 0)
      const retW = items.reduce((n, it) => n + windowWeight(g.s, it), 0)
      const kept = total - retW
      const cash = g.s.players[p]!.cash
      assert(kept <= cash, 'the remaining window tax must be payable')
      for (const it of items) assert(kept + windowWeight(g.s, it) > cash, 'you may only return what you cannot pay for')
      pay(g, p, kept)
      g.log(`Window tax: player ${p} pays £${kept} and returns ${items.length} item(s)`)
      for (const it of items) returnItem(g, p, it)
      c.pi++
    },
  },
  parl_power_swap: {
    options: (_g, pd) =>
      [
        [1, 2],
        [1, 3],
        [2, 3],
      ].map(([i, j]) => act('parl_power_swap', pd.player!, { a: i, b: j })),
    apply(g, _pd, a) {
      assert(a.type === 'parl_power_swap', 'expected parl_power_swap')
      const i = Number(a.a)
      const j = Number(a.b)
      assert([1, 2, 3].includes(i) && [1, 2, 3].includes(j) && i !== j, 'choose two different positions among the other three markers')
      const t = g.s.power.tokens
      ;[t[i], t[j]] = [t[j]!, t[i]!]
      g.log(`Power: markers at positions ${i} and ${j} swap (${t.join(', ')})`)
      cons(g).ti++
    },
  },
}
