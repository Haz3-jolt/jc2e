// Development gallery: every decision kind with sampled fixtures, linking to /?fixture=<file>.
import { useEffect, useState } from 'preact/hooks'
import { VIEWS } from '../views/registry.js'
import '../views/index.js'
import '../styles/ui.css'

const GROUPS: [string, RegExp][] = [
  ['London, family, hiring', /^(london|family|hiring|setup)/], ['Company operation', /^ops_/], ['Firms and dividends', /^(firms|econ)_/],
  ['Parliament', /^parl_/], ['Events and Presidencies', /^(events|pres)_/], ['Cards and Crown', /^(cards|crown)_/],
]

export function Gallery() {
  const [index, setIndex] = useState<Record<string, string[]> | null>(null)
  const [only, setOnly] = useState<'all' | 'generic'>('all')
  useEffect(() => { fetch('/fixtures/index.json').then((r) => r.json()).then(setIndex).catch(() => setIndex({})) }, [])
  if (!index) return <main class="setup"><p>Loading…</p></main>
  const kinds = Object.keys(index).sort()
  const custom = kinds.filter((k) => VIEWS[k]).length
  const groups = GROUPS.map(([name, re]) => ({ name, kinds: kinds.filter((k) => re.test(k)) }))
  const rest = kinds.filter((k) => !GROUPS.some(([, re]) => re.test(k)))
  if (rest.length) groups.push({ name: 'Other', kinds: rest })
  return (
    <main class="setup">
      <h1>Decision gallery</h1>
      <p class="muted">{kinds.length} decision kinds. {custom} have a custom view, the rest use the generic option groups. Art browser: <a href="?assets=">?assets=</a></p>
      <div class="seg" role="radiogroup" aria-label="Filter">
        <button type="button" class={only === 'all' ? 'on' : ''} onClick={() => setOnly('all')}>All</button>
        <button type="button" class={only === 'generic' ? 'on' : ''} onClick={() => setOnly('generic')}>Generic only</button>
      </div>
      {groups.filter((g) => g.kinds.length).map((g) => (
        <section key={g.name} class="panel">
          <h2>{g.name}</h2>
          <table class="offices gal-table">
            <tbody>
              {g.kinds.filter((k) => only === 'all' || !VIEWS[k]).map((k) => (
                <tr key={k}>
                  <td><b>{k}</b> {VIEWS[k] ? <span class="tag spouse">custom view</span> : <span class="tag">generic</span>}</td>
                  <td><div class="gal-links">{index[k]!.map((f, i) => <a key={f} class="btn ghost" href={`/?fixture=${encodeURIComponent(f)}`}>#{i + 1}</a>)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </main>
  )
}
