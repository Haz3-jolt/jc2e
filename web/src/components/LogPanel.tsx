// Game chronicle: grouped by turn and phase (collapsible, current open), coloured/iconised by kind, filterable and searchable.
import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { GameLogEntry, GameState, Phase } from '../../../engine/src/types.js'
import { playerColor, playerName } from '../lib/format.js'
import { KIND_META, PHASE_LABEL, classify, groupLog, parseDice, playersIn, plainText, richParts } from '../lib/logfmt.js'
import { useStore } from '../lib/store.js'
import { session } from '../session.js'
import '../styles/log.css'
import { LogMark, Dice } from './Marks.js'
import { Money } from './ui.js'

const RESULT_LABEL: Record<string, string> = { success: 'Success', failure: 'Failure', catastrophe: 'Catastrophe' }

export function LogText(p: { state: GameState | null; text: string }): preact.JSX.Element {
  return (
    <>
      {richParts(p.state, p.text).map((x, i) =>
        x.t === 'player' ? <b key={i} class="pname" style={{ '--pc': playerColor(p.state, x.id) }}>{x.s}</b>
        : x.t === 'money' ? <span key={i} class="lmoney"><Money n={Number(x.s.slice(1))} /></span>
        : x.t === 'place' || x.t === 'office' ? <span key={i} class={`l-${x.t}`}>{x.s}</span>
        : <span key={i}>{x.s}</span>,
      )}
    </>
  )
}

export function LogLine(p: { state: GameState | null; e: GameLogEntry }) {
  const kind = classify(p.e)
  const dice = parseDice(p.e.text, p.e.data)
  const meta = KIND_META[kind]
  return (
    <li class={`log-line k-${kind}`}>
      <LogMark kind={kind} label={meta.label} />
      {dice ? (
        <span class="log-tx log-dice">
          <Dice rolls={dice.rolls} size={20} />
          <span class={`log-res r-${dice.result}`}>{RESULT_LABEL[dice.result] ?? dice.result}</span>
          <span class="muted small">{dice.n} {dice.n === 1 ? 'die' : 'dice'}, lowest counts</span>
        </span>
      ) : (
        <span class="log-tx"><LogText state={p.state} text={p.e.text} /></span>
      )}
    </li>
  )
}

export function LogPanel() {
  const s = useStore(session, (x) => x.state)
  const rev = useStore(session, (x) => x.rev)
  const [q, setQ] = useState('')
  const [fam, setFam] = useState<number | null>(null)
  const [phase, setPhase] = useState<Phase | ''>('')
  const [override, setOverride] = useState<Record<string, boolean>>({})
  const [atEnd, setAtEnd] = useState(true)
  const body = useRef<HTMLDivElement>(null)
  const log = s?.log ?? []
  const filtering = !!(q.trim() || fam !== null || phase)

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return groupLog(log, (e) => {
      if (phase && e.phase !== phase) return false
      if (fam !== null && !playersIn(e).includes(fam)) return false
      if (needle && !plainText(s, e.text).toLowerCase().includes(needle)) return false
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log.length, rev, q, fam, phase])

  const phases = useMemo(() => [...new Set(log.map((e) => e.phase))].filter((x) => x !== 'setup'), [log.length])

  // keep following the newest entries while the reader is at the bottom
  useEffect(() => {
    const el = body.current
    if (el && atEnd) el.scrollTop = el.scrollHeight
  }, [log.length, groups.length, atEnd, override])
  const onScroll = () => {
    const el = body.current
    if (el) setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 40)
  }
  const jump = () => {
    const el = body.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    setAtEnd(true)
  }
  if (!s) return null
  const isOpen = (key: string, last: boolean) => override[key] ?? (filtering || last)
  const toggle = (key: string, last: boolean) => setOverride({ ...override, [key]: !isOpen(key, last) })
  const turns: ComponentChildren[] = []
  let lastTurn = -1
  groups.forEach((g, gi) => {
    const last = gi === groups.length - 1
    const open = isOpen(g.key, last)
    if (g.turn !== lastTurn) {
      lastTurn = g.turn
      turns.push(<div key={`t${g.turn}-${gi}`} class="log-turn">Turn {g.turn} <span class="muted">of {s.finalTurn}</span></div>)
    }
    turns.push(
      <section key={g.key} class={`log-group ${open ? 'open' : ''}`}>
        <button type="button" class="log-ghead" aria-expanded={open} onClick={() => toggle(g.key, last)}>
          <span class="chev" aria-hidden="true">{open ? '▾' : '▸'}</span>
          <span class="gname">{PHASE_LABEL[g.phase] ?? g.phase}</span>
          <span class="muted small">{g.entries.length}</span>
        </button>
        {open ? <ul class="log-list">{g.entries.map(({ e, i }) => <LogLine key={i} state={s} e={e} />)}</ul> : null}
      </section>,
    )
  })

  return (
    <section class="panel log">
      <h2>Chronicle</h2>
      <div class="log-filters">
        <input type="search" class="log-search" placeholder="Search the log…" aria-label="Search the log" value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />
        <select aria-label="Filter by phase" value={phase} onChange={(e) => setPhase((e.currentTarget as HTMLSelectElement).value as Phase | '')}>
          <option value="">All phases</option>
          {phases.map((ph) => <option key={ph} value={ph}>{PHASE_LABEL[ph]}</option>)}
        </select>
      </div>
      <div class="log-fams" role="group" aria-label="Filter by family">
        {s.players.map((p) => (
          <button key={p.id} type="button" class={`log-fam ${fam === p.id ? 'on' : ''}`} aria-pressed={fam === p.id} style={{ '--pc': playerColor(s, p.id) }} onClick={() => setFam(fam === p.id ? null : p.id)}>
            <i class="dot" />{playerName(s, p.id)}
          </button>
        ))}
        {filtering ? <button type="button" class="btn ghost log-clear" onClick={() => { setQ(''); setFam(null); setPhase('') }}>Clear</button> : null}
      </div>
      <div class="log-body" ref={body} onScroll={onScroll} tabIndex={0} aria-label="Game log" role="log">
        {groups.length ? turns : <p class="muted small log-empty">{filtering ? 'Nothing matches those filters.' : 'Nothing has happened yet.'}</p>}
      </div>
      {!atEnd ? <button type="button" class="btn log-jump" onClick={jump}>Jump to latest</button> : null}
    </section>
  )
}
