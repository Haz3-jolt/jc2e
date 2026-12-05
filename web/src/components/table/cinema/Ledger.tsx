// The Revenue ledger strip: one chip per line as it happens ("Debt −£4", "Armies −£6", "Ships −£3", "Calico −£2", "Expectations met" ...) with the running
// Company Balance on the left, so the money going out is something you can read as well as watch. The newest chip is lit; the row keeps itself scrolled to it.
import { useEffect, useRef } from 'preact/hooks'
import { gbp } from '../../../lib/format.js'
import type { LedgerLine } from './narrate.js'

const money = (n: number): string => `${n < 0 ? '−' : '+'}${gbp(Math.abs(n))}`

export function Ledger(p: { lines: LedgerLine[]; balance: number | null; start: number | null }) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => { const el = row.current; if (el) el.scrollLeft = el.scrollWidth }, [p.lines.length])
  return (
    <div class="cin-ledger" role="list" aria-label="Revenue ledger">
      <div class="cin-bal" title="The Company's Balance right now">
        <span class="k">Balance</span>
        <b>{p.balance === null ? '–' : gbp(p.balance)}</b>
        {p.start !== null && p.balance !== null && p.start !== p.balance ? <span class="was">from {gbp(p.start)}</span> : null}
      </div>
      <div class="cin-chips" ref={row}>
        {p.lines.map((l, i) => (
          <span key={`${l.at}:${l.label}`} role="listitem" class={`cin-chip ${l.tone}${i === p.lines.length - 1 ? ' new' : ''}`} title={l.detail ? `${l.label}: ${l.detail}` : l.label}>
            <b>{l.label}</b>
            {l.amount !== null ? <span class="amt">{money(l.amount)}</span> : null}
            {l.detail && l.amount === null ? <span class="det">{l.detail}</span> : null}
          </span>
        ))}
      </div>
    </div>
  )
}
