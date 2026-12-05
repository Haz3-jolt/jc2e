// TableShell + Tray: renders for fixtures and a fresh game, the Tray puts the PM / Opposition Leader / laws on real pieces and cards (no text dashboard),
// and the shell keeps the Shell behaviours (skip link, decision slot, tabs).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameState } from '../../engine/src/types.js'
import { TableShell } from '../src/components/table/TableShell.js'
import { Parliament, Tray } from '../src/components/table/Tray.js'
import { setManifest } from '../src/lib/assets.js'
import { loadState, session, startGame } from '../src/session.js'
import '../src/views/index.js'

const dir = join(import.meta.dirname, '../fixtures')
const mp = join(import.meta.dirname, '../assets/manifest.json')
if (existsSync(mp)) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json') : []
const pick = (re: RegExp) => files.filter((f) => re.test(f)).slice(0, 2)
const load = (f: string) => {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; state: GameState; config: GameConfig }
  loadState(d.state, d.config)
  return d
}

describe('TableShell', () => {
  const sample = [...pick(/^parl/), ...pick(/^econ/), ...pick(/^crown/), ...pick(/^setup|^early/)]
  it('has fixtures to render', () => expect(sample.length).toBeGreaterThan(2))
  for (const f of sample) {
    it(`renders ${f}`, () => {
      const d = load(f)
      const html = renderToString(<TableShell />)
      expect(html).not.toContain('View error')
      expect(html).toContain('class="skip-link"')
      expect(html).toContain('tshell-table')
      expect(html).toContain('id="decision"') // wide: the decision is at the front (FrontDecision), not in the panel
      expect(html).toContain('class="fd ')
      expect(html).toContain('role="tablist"')
      expect(html).toContain(`data-kind="${d.kind}"`)
      expect(html).toContain('The game board')
      expect(html).toContain('tray-parl')
    })
  }
})

describe('Tray', () => {
  it('draws the Parliament with real art: dial wheel + arm, PM and Opposition pieces, laws as cards with passed-law tokens', () => {
    startGame({ scenario: '1710', mode: 'std', seats: [{ name: 'Hastings', kind: 'human', family: 'hastings' }, { name: 'Benyon', kind: 'human', family: 'benyon' }, { name: 'Sykes', kind: 'human', family: 'sykes' }], difficulty: 'normal', seed: 7, draftSetup: false, crownRandomDeal: false })
    const st = session.get().state!
    // put two laws in force and one on the floor, an Opposition Leader in place
    const s2: GameState = { ...st, company: { ...st.company, passedLaws: ['law_calico_acts', 'law_army_spending'] }, parliament: { ...st.parliament, oppositionLeader: 1, pm: 0, current: { lawId: 'law_ship_subsidy', policyIndex: 3, support: 2, votes: {} } } }
    loadState(s2, session.get().config!)
    const html = renderToString(<Tray />)
    expect(html).toContain('pm_dial_wheel')
    expect(html).toContain('pm_dial_arm')
    expect(html).toContain('office_opposition_leader')
    expect((html.match(/tray-law-tok/g) ?? []).length).toBe(2)
    expect(html).toContain('law_ship_subsidy')
    expect(html).toContain('law_calico_acts')
    expect(html).toContain('Prime Minister: ')
    expect(html).toContain('Leader of the Opposition: ')
    expect((html.match(/pc-fam/g) ?? []).length).toBeGreaterThanOrEqual(2) // PM and Opposition Leader family pieces
    expect(html).not.toContain('aria-label="Families"') // the family mats moved to the MatDock (hover / pin a chip), not a dashboard in the Tray
    expect(html).not.toMatch(/Support[: ]+\d/) // no text dashboard
  })
  it('no Opposition Leader and no law on the floor: each is one line of text, no grey tile or dashed slot', () => {
    const st = session.get().state!
    loadState({ ...st, parliament: { ...st.parliament, oppositionLeader: null, current: null } }, session.get().config!)
    const html = renderToString(<Parliament />)
    expect(html).toContain('No Leader of the Opposition yet')
    expect(html).not.toContain('Leader of the Opposition: ')
    expect(html).toContain('No law on the floor')
    expect(html).not.toContain('tray-slot')
  })
})
