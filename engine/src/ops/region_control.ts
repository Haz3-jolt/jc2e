// Region state changes caused by a successful Deploy: flags, governorships (rules p23).
import { governorOf } from '../data/index.js'
import type { Game } from '../game.js'
import { empireMembers } from '../mech/world.js'
import type { Presidency, RegionId } from '../types.js'
import { REGIONS } from '../types.js'
import { pext } from './pres_common.js'

/** Remove the flag of a conquered region: a capital loses its whole empire's flags; a dominated region just its own
 *  (and an empire reduced to its capital alone ceases to exist). */
export function removeFlags(g: Game, r: RegionId): void {
  const s = g.s
  const f = s.regions[r].flag
  if (!f) return
  if (f.kind === 'capital') {
    for (const m of REGIONS) {
      const mf = s.regions[m].flag
      if (mf && mf.kind === 'dominated' && mf.capital === r) s.regions[m].flag = null
    }
    s.regions[r].flag = null
  } else {
    const cap = f.capital
    s.regions[r].flag = null
    if (empireMembers(s, cap).length === 1) s.regions[cap].flag = null
  }
}

/** Make `r` Company-controlled and associated with `pres` (rules p23 "Form Governorship"). */
export function formGovernorship(g: Game, r: RegionId, pres: Presidency): void {
  const s = g.s
  const rg = s.regions[r]
  rg.controlled = true
  rg.presidency = pres
  rg.loot = 'controlled'
  rg.tower = 0
  rg.flag = null
  // Elephant Redirect (rules p23): an Elephant standing in the invaded region and facing another region now sits in its centre
  if (s.elephant.region === r && s.elephant.facing !== null) s.elephant = { region: r, facing: null }
  if (!s.offices.governor_general.inPlay) {
    const off = s.offices[governorOf(r)]
    off.inPlay = true
  }
  const e = pext(g)
  if (!e.govOrder.includes(r)) e.govOrder.push(r)
  g.log(`${r} becomes a Company-controlled region of the ${pres} Presidency`)
}
