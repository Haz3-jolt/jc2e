// crown_favor: a window in which the human(s) may trade promise cubes with the Crown (Crown Handbook / rules p46).
import { useMemo, useState } from 'preact/hooks'
import { ALLIANCE_BY_ID, HOME_PORT } from '../../../engine/src/data/index.js'
import type { Offer } from '../../../engine/src/crown/favors.js'
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { CrownCube } from '../components/FamilyArt.js'
import { Rule, openZoom } from '../components/ArtKit.js'
import { Callout } from '../components/ui.js'
import { cap, fmtVal, playerName } from '../lib/format.js'
import { actorsNow, batch, session } from '../session.js'
import { CubeBoard, ClimateBadge } from './crown_parts.js'
import { Q } from './firms_parts.js'
import { crownActionText, crownIntent, favorOffers, favorText, humanize, offerFor, windowInfo } from './crown_util.js'
import { registerView, type DecisionProps } from './registry.js'

interface WindowData { window: string; actors: PlayerId[]; done: string[]; passed: PlayerId[]; data?: Record<string, unknown> }
interface Item { i: number; a: Action; n: number }
export interface Group { key: string; favor: string; player: PlayerId; n: number; items: Item[] }

/** Value of a favor parameter in words (an enterprise id becomes "Shipyard Diligence", an office its name, ...). */
export function paramText(s: GameState, k: string, v: unknown): string {
  if (k === 'position' && typeof v === 'string') return cap(crownActionText(s, { type: 'pres_pick', player: 0, position: v }))
  if (k === 'order' && typeof v === 'string') { const home = Object.entries(HOME_PORT).find(([, id]) => id === v)?.[0]; return `${fmtVal(s, k, v)}${home ? ` (home port of ${cap(home)}: a Presidency can only Trade from its home port)` : ''}` }
  if (typeof v === 'string' && ALLIANCE_BY_ID[v]) { const al = ALLIANCE_BY_ID[v]!; return `${al.name} (${cap(al.army)} Army, strength ${al.strength}, £${al.cost})` }
  if (typeof v === 'string') {
    const e = s.enterprises[v]
    if (e) return e.kind === 'shipyard' ? `Shipyard ${String(e.ship ?? '')}` : `${cap(e.type)} ${e.kind}`
  }
  if (typeof v === 'number' && k === 'amount') return `£${v}`
  if (typeof v === 'number' && k === 'delta') return v > 0 ? `${v} more` : `${-v} fewer`
  return fmtVal(s, k, v)
}
const PARAM_LABEL: Record<string, string> = { delta: 'Dice' }
const paramLabel = (k: string): string => PARAM_LABEL[k] ?? cap(k)
export const paramsText = (s: GameState, params: Record<string, unknown>): string => typeof params.type === 'string' ? cap(crownActionText(s, params as unknown as Action)) : Object.entries(params).map(([k, v]) => `${k === 'id' ? (ALLIANCE_BY_ID[String(v)] ? 'Alliance' : 'Enterprise') : paramLabel(k)}: ${paramText(s, k, v)}`).join(', ')

/** Groups the engine's favor options by (player, favor); each group lists its parameter variants. */
export function groupFavors(options: Action[], offers: Offer[], type = 'crown_favor'): { groups: Group[]; pass: Map<PlayerId, number> } {
  const groups = new Map<string, Group>()
  const pass = new Map<PlayerId, number>()
  options.forEach((a, i) => {
    if (a.type === 'crown_favor_pass') return void pass.set(a.player, i)
    if (a.type !== type) return
    const key = `${a.player}|${a.favor}`
    const n = offerFor(offers, a)?.n ?? 0
    const g = groups.get(key) ?? { key, favor: String(a.favor), player: a.player, n, items: [] }
    g.items.push({ i, a, n })
    groups.set(key, g)
  })
  return { groups: [...groups.values()], pass }
}

function CubeCost(p: { n: number }) {
  if (p.n === 0) return <span class="c">free</span>
  const pay = p.n < 0
  return <span class="c" aria-label={pay ? `costs ${-p.n} cubes` : `earns ${p.n} cubes`}>{pay ? `−${-p.n}` : `+${p.n}`} <span class="small">{Math.abs(p.n) === 1 ? 'cube' : 'cubes'}</span> <span class={`pcube ${pay ? '' : 'ghost'}`} aria-hidden="true"><CrownCube size={18} /></span></span>
}

export function FavorCard(p: { state: GameState; g: Group; options: Action[]; act: (a: Action) => boolean }) {
  const { g, state, options, act } = p
  const keys = [...new Set(g.items.flatMap((it) => Object.keys((it.a.params ?? {}) as object)))]
  const values: Record<string, unknown[]> = {}
  for (const k of keys) {
    const seen = new Map<string, unknown>()
    for (const it of g.items) {
      const v = ((it.a.params ?? {}) as Record<string, unknown>)[k]
      seen.set(JSON.stringify(v), v)
    }
    values[k] = [...seen.values()]
  }
  const varying = keys.filter((k) => values[k]!.length > 1)
  const product = varying.reduce((n, k) => n * values[k]!.length, 1)
  const form = varying.length > 0 && g.items.length > 3 && product === g.items.length
  const [sel, setSel] = useState<Record<string, string>>({})
  const [pick, setPick] = useState(0)
  const cls = g.n < 0 ? 'pay' : 'gain'
  const title = favorText(g.favor)
  if (g.items.length === 1 && keys.length === 0) {
    const it = g.items[0]!
    return (
      <button type="button" class={`fcc-favor ${cls}`} onClick={() => act(options[it.i]!)}>
        <span class="t">{title}</span><CubeCost n={it.n} />
      </button>
    )
  }
  const current = form
    ? g.items.find((it) => varying.every((k) => JSON.stringify(((it.a.params ?? {}) as Record<string, unknown>)[k]) === (sel[k] ?? JSON.stringify(values[k]![0]))))
    : g.items[Math.min(pick, g.items.length - 1)]
  return (
    <div class={`fcc-favor ${cls}`} role="group" aria-label={title}>
      <span class="t">{title}</span><CubeCost n={current?.n ?? g.n} />
      <div class="s fcc-row">
        {form ? (
          varying.map((k) => (
            <label key={k} class="small">
              {paramLabel(k)}{' '}
              <select value={sel[k] ?? JSON.stringify(values[k]![0])} onChange={(e) => setSel({ ...sel, [k]: (e.currentTarget as HTMLSelectElement).value })}>
                {values[k]!.map((v) => <option key={JSON.stringify(v)} value={JSON.stringify(v)}>{paramText(state, k, v)}</option>)}
              </select>
            </label>
          ))
        ) : (
          <select aria-label={`${title}: choose`} value={String(pick)} onChange={(e) => setPick(Number((e.currentTarget as HTMLSelectElement).value))}>
            {g.items.map((it, j) => <option key={it.i} value={j}>{paramsText(state, (it.a.params ?? {}) as Record<string, unknown>) || `Option ${j + 1}`}</option>)}
          </select>
        )}
        <button class="btn primary" disabled={!current} onClick={() => current && act(options[current.i]!)}>Do it</button>
      </div>
    </div>
  )
}

/** Both players decline in one click: each pass is still the engine's own option, applied one after the other (the options are re-read after every action). */
function passAll(players: PlayerId[], act: (a: Action) => boolean): void {
  const holder = session.get().viewer
  batch(() => {
    for (const pl of players) {
      const o = session.get().options.find((a) => a.type === 'crown_favor_pass' && a.player === pl)
      if (!o || !act(o)) break
    }
  })
  // the device has not moved: whoever held it still does (only matters if the next decision is theirs)
  const now = session.get().state
  if (holder !== null && now && actorsNow(now).includes(holder)) session.set({ viewer: holder })
}

/** The parked decision's prompt was written when it was created: refresh the numbers that favors paid since then have changed. */
function freshPrompt(s: GameState, held: { kind: string; prompt: string }): string {
  let t = humanize(s, held.prompt)
  if (held.kind === 'ops_chairman_action') t = t.replace(/\(£\d+\)/, `(£${s.company.balance} left to allocate)`)
  return t.replace(/\s*\(\d+\/\d+ used\)/, '')
}

function CrownFavor(props: DecisionProps) {
  const { state, options, act, pending, viewer } = props
  const d = pending.data as unknown as WindowData
  const cr = state.crown!
  const offers = useMemo(() => favorOffers(state, d.window, d.data ?? {}, d.actors, d.done), [state, pending.id, d.window])
  const { groups, pass } = groupFavors(options, offers)
  const info = windowInfo(d.window)
  const intent = useMemo(() => crownIntent(state), [state, pending.id])
  const held = cr.held
  const me = viewer !== null && d.actors.includes(viewer) ? viewer : pending.player!
  const two = d.actors.length > 1
  const mine = (g: Group) => (g.player === me ? 0 : 1)
  const sections: { title: string; hint: string; list: Group[] }[] = [
    { title: 'Ask the Crown (you pay cubes)', hint: 'Red cubes go to the Crown and it does what you ask.', list: groups.filter((g) => g.n < 0).sort((a, b) => mine(a) - mine(b) || b.n - a.n) },
    { title: 'Do something for the Crown (you earn cubes)', hint: 'Blue favors: you help the Crown and take cubes from it, as many as it still has.', list: groups.filter((g) => g.n >= 0).sort((a, b) => mine(a) - mine(b) || a.n - b.n) },
  ]
  return (
    <div class="fcc ak">
      <Q>Favors with the Crown</Q>
      <Callout tone="info" icon="crown">
        <div>
          <b>{info.title}.</b> {info.about}{' '}
          {held ? <span>The Crown is about to decide: <i>{freshPrompt(state, held)}</i></span> : null}
          {intent ? <div class="small fcc-intent">As things stand, the Crown will: <b>{intent.text}</b></div> : null}
          <div class="small" style={{ marginTop: '4px' }}>Its climate is <ClimateBadge climate={cr.climate} />, which steers how it decides.</div>
        </div>
      </Callout>
      <CubeBoard state={state} />
      <button type="button" class="ak-view" onClick={() => openZoom({ k: 'mats/crown_board', caption: 'The Crown board: the printed list of favors and what they cost' })}>See the printed favors on the Crown board</button>
      {sections.map((sec) => (sec.list.length ? (
        <div key={sec.title}>
          <Rule>{sec.title}</Rule>
          <p class="small muted fcc-via-what">{sec.hint}</p>
          <div class="fcc-favors">
            {sec.list.map((g) => (
              <div key={g.key}>
                {two ? <div class="small muted">{playerName(state, g.player)}</div> : null}
                <FavorCard state={state} g={g} options={options} act={act} />
              </div>
            ))}
          </div>
        </div>
      ) : null))}
      <div class="fcc-pass">
        {two && pass.size > 1 ? (
          <button type="button" class="btn big primary" onClick={() => passAll([...pass.keys()], act)}>Neither of us wants a favor</button>
        ) : null}
        {[...pass].sort(([a], [b]) => (a === me ? -1 : 0) - (b === me ? -1 : 0)).map(([pl, i]) => (
          <button key={pl} class={`btn big ${pl === me ? 'primary' : ''}`} onClick={() => act(options[i]!)}>
            {two ? `${playerName(state, pl)}: no more favors` : 'No favor'}
          </button>
        ))}
        <span class="small muted">You can never pay cubes you do not have. Cubes only ever move between you and the Crown{two ? ' (and between the two players)' : ''}.</span>
      </div>
    </div>
  )
}

registerView('crown_favor', (p) => ({ node: <CrownFavor {...p} />, handled: p.options.map((_, i) => i) }))
