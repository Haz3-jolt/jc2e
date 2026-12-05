// Generic rendering of engine options: grouped by action type; groups whose options form a full cartesian product
// become compact dropdown forms, others become buttons. Used for any option a custom view did not expose.
import { useState } from 'preact/hooks'
import type { Action, GameState } from '../../../engine/src/types.js'
import { actionText, cap, fmtVal } from '../lib/format.js'

interface Group {
  type: string
  keys: string[]
  values: Record<string, string[]>
  items: number[]
  form: boolean
}
const sig = (a: Action, keys: string[]) => JSON.stringify(keys.map((k) => (a as Record<string, unknown>)[k]))

export function buildGroups(options: Action[], indexes: number[]): Group[] {
  const byType = new Map<string, number[]>()
  for (const i of indexes) byType.set(options[i]!.type, [...(byType.get(options[i]!.type) ?? []), i])
  const out: Group[] = []
  for (const [type, idxs] of byType) {
    const keys = [...new Set(idxs.flatMap((i) => Object.keys(options[i]!)))].filter((k) => k !== 'type' && k !== 'player').sort()
    const values: Record<string, string[]> = {}
    for (const k of keys) values[k] = [...new Set(idxs.map((i) => JSON.stringify((options[i] as Record<string, unknown>)[k])))]
    const varying = keys.filter((k) => values[k]!.length > 1)
    const product = varying.reduce((n, k) => n * values[k]!.length, 1)
    const combos = new Set(idxs.map((i) => sig(options[i]!, varying))).size
    out.push({ type, keys, values, items: idxs, form: varying.length > 0 && idxs.length > 5 && product === combos && combos === idxs.length })
  }
  return out
}

export function OptionGroups(props: { state: GameState; options: Action[]; indexes: number[]; act: (a: Action) => boolean; title?: string }) {
  const { state, options, indexes, act } = props
  if (indexes.length === 0) return null
  const groups = buildGroups(options, indexes)
  return (
    <div class="optgroups">
      {props.title ? <div class="optgroups-title">{props.title}</div> : null}
      {groups.map((g) => (g.form ? <FormGroup key={g.type} g={g} state={state} options={options} act={act} /> : <ButtonGroup key={g.type} g={g} state={state} options={options} act={act} />))}
    </div>
  )
}

function ButtonGroup(p: { g: Group; state: GameState; options: Action[]; act: (a: Action) => boolean }) {
  const { g, state, options, act } = p
  return (
    <div class="optgroup">
      <div class="optgroup-name">{cap(g.type)}</div>
      <div class="optgroup-buttons">
        {g.items.map((i) => {
          const text = actionText(state, options[i]!)
          const short = text.replace(cap(g.type), '').replace(/^, /, '').trim() || cap(g.type)
          return (
            <button key={i} class="btn" onClick={() => act(options[i]!)}>
              {short}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function FormGroup(p: { g: Group; state: GameState; options: Action[]; act: (a: Action) => boolean }) {
  const { g, state, options, act } = p
  const varying = g.keys.filter((k) => g.values[k]!.length > 1)
  const [sel, setSel] = useState<Record<string, string>>(() => Object.fromEntries(varying.map((k) => [k, g.values[k]![0]!])))
  const go = () => {
    const want = JSON.stringify(varying.map((k) => JSON.parse(sel[k]!)))
    const hit = g.items.find((i) => sig(options[i]!, varying) === want)
    if (hit !== undefined) act(options[hit]!)
  }
  return (
    <div class="optgroup optform">
      <div class="optgroup-name">{cap(g.type)}</div>
      <div class="optform-row">
        {varying.map((k) => (
          <label key={k}>
            <span>{cap(k)}</span>
            <select value={sel[k]} onChange={(e) => setSel({ ...sel, [k]: (e.currentTarget as HTMLSelectElement).value })}>
              {g.values[k]!.map((v) => (
                <option key={v} value={v}>
                  {fmtVal(state, k, JSON.parse(v))}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button class="btn primary" onClick={go}>
          Do it
        </button>
      </div>
    </div>
  )
}
