// UI parts of the LLM agents: thinking dots on the family chips, speech bubbles, the error banner (Retry / Use fallback bot / Pause), the cost meter and the
// "Table talk" setting in the menu, the API status line, a small talk box for people, and the Debrief on the game-over screen.
// State lives in agents/driver_session.ts (agentUi, agentPrefs). Nothing here ever shows another seat's private notes; the Debrief reads them only after the game.
import { createPortal } from 'preact/compat'
import { useEffect, useRef, useState } from 'preact/hooks'
import { isOver } from '../../../engine/src/engine.js'
import type { PlayerId } from '../../../engine/src/types.js'
import {
  STALL_TITLE, agentUi, costLine, dismissFallbackNote, getAgentTable, pauseAgents, personaOf, retryAgent, returnToModel, sayAtTable, useFallbackBot, visibleInUi,
} from '../agents/driver_session.js'
import { relationsDebrief } from '../agents/relations.js'
import { weightsFor } from '../agents/grudge.js'
import { opponentProfile, personaReveal } from '../agents/persona.js'
import type { ChatMessage } from '../agents/types.js'
import { familyOfPlayer } from '../lib/families.js'
import { playerName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { humanSeats, session } from '../session.js'
import { TableTalkSetting } from './TableTalkSetting.js'
import '../styles/agents.css'

// ───────────────────────────── thinking dot (on the family chips) ─────────────────────────────
/** A small pulsing dot on an agent seat's chip while its model call is in flight. Renders nothing for other seats. */
export function ThinkDot(p: { seat: PlayerId }) {
  const on = useStore(agentUi, (x) => x.thinking.includes(p.seat))
  const fb = useStore(agentUi, (x) => x.fallbackSeats.includes(p.seat))
  const agent = useStore(agentUi, (x) => x.seats.includes(p.seat))
  if (!agent) return null
  return <i class={`ag-dot${on ? ' on' : ''}${fb ? ' fb' : ''}`} role="img" aria-label={on ? 'thinking' : fb ? 'played by the fallback bot' : 'AI player'} title={on ? 'Thinking…' : fb ? 'Played by the fallback bot' : 'AI player'} />
}

// ───────────────────────────── API status ─────────────────────────────
export function ApiStatus(p: { class?: string; fake?: boolean }) {
  const api = useStore(agentUi, (x) => x.api)
  const checked = useStore(agentUi, (x) => x.apiChecked)
  const storeFake = useStore(agentUi, (x) => x.fake)
  const fake = p.fake ?? storeFake
  if (fake) return <span class={`ag-api ok ${p.class ?? ''}`} role="status">Free test model: no API calls are made.</span>
  if (!checked) return <span class={`ag-api ${p.class ?? ''}`} role="status">Checking the model API…</span>
  if (!api) return <span class={`ag-api bad ${p.class ?? ''}`} role="status">The model API is not reachable: restart the dev server so that it loads the LLM proxy (serve.mjs).</span>
  if (!api.hasKey && !api.fake) return <span class={`ag-api bad ${p.class ?? ''}`} role="status">The server has no API key (set ANTHROPIC_API_KEY in .env.local and restart it). Agents cannot play until then.</span>
  return <span class={`ag-api ok ${p.class ?? ''}`} role="status">Model API ready{api.budget ? `, server budget $${api.budget.spentUSD.toFixed(2)} of $${api.budget.limitUSD} spent` : ''}.</span>
}

// ───────────────────────────── the error banner ─────────────────────────────
export function AgentBanner() {
  const stall = useStore(agentUi, (x) => x.stall)
  const s = useStore(session, (x) => x.state)
  if (!stall || !s) return null
  const who = playerName(s, stall.seat)
  return (
    <div class="ag-banner" role="alert" data-kind={stall.kind}>
      <b>{STALL_TITLE[stall.kind]}</b>
      <span class="ag-banner-msg">{who} cannot move yet: {stall.message}</span>
      <span class="ag-banner-btns">
        <button type="button" class="ag-btn primary" onClick={retryAgent}>Retry</button>
        <button type="button" class="ag-btn" onClick={() => useFallbackBot()} title={`The rule bot plays ${who} from now on (you can hand the seat back to the model from the menu)`}>Use fallback bot</button>
        <button type="button" class="ag-btn" onClick={pauseAgents} title="Pause every bot and agent; Resume tries again">Pause</button>
      </span>
    </div>
  )
}

function FallbackNotes() {
  const notes = useStore(agentUi, (x) => x.fallbacks)
  const s = useStore(session, (x) => x.state)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!notes.length) return
    const t = setInterval(() => setNow(Date.now()), 2000)
    return () => clearInterval(t)
  }, [notes.length])
  const live = notes.filter((n) => now - n.at < 20000).slice(-2)
  if (!live.length || !s) return null
  return (
    <ul class="ag-notes" aria-label="Moves played by the fallback bot">
      {live.map((n) => (
        <li key={n.id} class="ag-note">
          <span><b>{playerName(s, n.seat)}</b>: the rule bot played this move instead of the model ({n.reason.replace(/^rule bot plays seat \d+: /, '')})</span>
          <button type="button" class="ag-x" aria-label="Dismiss" onClick={() => dismissFallbackNote(n.id)}>×</button>
        </li>
      ))}
    </ul>
  )
}

// ───────────────────────────── speech bubbles ─────────────────────────────
const BUBBLE_MS = 11000
const MAX_BUBBLES = 3
function useVisibleChat(): ChatMessage[] {
  const chat = useStore(agentUi, (x) => x.chat)
  const viewer = useStore(session, (x) => x.viewer)
  const noHumans = useStore(session, (x) => humanSeats(x).length === 0)
  return chat.filter((m) => visibleInUi(m, viewer, noHumans))
}
/** The newest things agents said, as speech bubbles in their family colour; whispers to you are marked. */
function Bubbles() {
  const chat = useVisibleChat()
  const s = useStore(session, (x) => x.state)
  const seen = useRef(new Map<number, number>())
  const [, tick] = useState(0)
  const now = Date.now()
  for (const m of chat) if (!seen.current.has(m.id)) seen.current.set(m.id, now)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  if (!s) return null
  const live = chat.filter((m) => m.from !== 'system' && agentUi.get().seats.includes(m.from) && now - (seen.current.get(m.id) ?? now) < BUBBLE_MS).slice(-MAX_BUBBLES)
  if (!live.length) return <div class="ag-bubbles" aria-live="polite" />
  return (
    <div class="ag-bubbles" aria-live="polite" aria-label="What the agents say">
      {live.map((m) => {
        const from = m.from as PlayerId
        const fam = familyOfPlayer(s, from)
        return (
          <blockquote key={m.id} class={`ag-bubble${m.to === 'all' ? '' : ' whisper'}`} style={{ '--fam': fam.colour }}>
            <cite>{playerName(s, from)}{m.to === 'all' ? '' : ` whispers${typeof m.to === 'number' ? ` to ${playerName(s, m.to)}` : ''}`}</cite>
            <span>{m.text}</span>
          </blockquote>
        )
      })}
    </div>
  )
}

/** Which seats are thinking right now, in words (for screen readers and for people who do not see the chips). */
function Thinking(p: { quiet?: boolean }) {
  const thinking = useStore(agentUi, (x) => x.thinking)
  const s = useStore(session, (x) => x.state)
  const q = p.quiet ? ' quiet' : ''
  if (!s || !thinking.length) return <div class={`ag-status${q}`} role="status" aria-live="polite" />
  return <div class={`ag-status on${q}`} role="status" aria-live="polite"><i class="ag-dot on" aria-hidden="true" /> {thinking.map((t) => playerName(s, t)).join(', ')} {thinking.length === 1 ? 'is' : 'are'} thinking…</div>
}

// ───────────────────────────── talk box (people to the agents) ─────────────────────────────
function TalkBox() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [to, setTo] = useState<'all' | number>('all')
  const chat = useVisibleChat()
  const s = useStore(session, (x) => x.state)
  const viewer = useStore(session, (x) => x.viewer)
  const canTalk = useStore(session, (x) => humanSeats(x).length > 0 && x.viewer !== null)
  const seats = useStore(agentUi, (x) => x.seats)
  const logRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (open && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [open, chat.length])
  if (!s || !canTalk || !seats.length) return null
  const send = (e: Event) => {
    e.preventDefault()
    if (sayAtTable(text, to)) setText('')
  }
  return (
    <div class="ag-talk">
      {open ? (
        <form class="ag-talkbox" onSubmit={send} aria-label="Table talk">
          <ol class="ag-log" ref={logRef} tabIndex={0} aria-label="Table talk so far">
            {chat.length === 0 ? <li class="ag-empty">Nobody has spoken yet. Say something, or whisper to an agent.</li> : null}
            {chat.slice(-40).map((m) => (
              <li key={m.id} class={m.to === 'all' ? '' : 'whisper'}>
                <b style={{ color: m.from === 'system' ? undefined : familyOfPlayer(s, m.from).colour }}>{m.from === 'system' ? 'Table' : playerName(s, m.from)}</b>
                {m.to === 'all' ? '' : <i> (whisper{typeof m.to === 'number' && m.from === viewer ? ` to ${playerName(s, m.to)}` : ''})</i>}
                {': '}{m.text}
              </li>
            ))}
          </ol>
          <div class="ag-talkrow">
            <select aria-label="Say it to" value={String(to)} onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; setTo(v === 'all' ? 'all' : Number(v)) }}>
              <option value="all">Everyone</option>
              {s.players.filter((p) => !p.isCrown && p.id !== viewer).map((p) => <option key={p.id} value={p.id}>Whisper to {p.name}</option>)}
            </select>
            <input type="text" maxLength={300} value={text} placeholder="Say something…" aria-label="Your words" onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)} />
            <button type="submit" class="ag-btn primary" disabled={!text.trim()}>Say</button>
            <button type="button" class="ag-btn" onClick={() => setOpen(false)} aria-label="Close table talk">Close</button>
          </div>
        </form>
      ) : (
        <button type="button" class="ag-btn" onClick={() => setOpen(true)} title="Talk to the agents: say it to the table or whisper to one of them. Agents decide for themselves whether it is worth answering.">Talk{chat.length ? ` (${chat.length})` : ''}</button>
      )}
    </div>
  )
}

function CostChip() {
  const u = useStore(agentUi, (x) => x.usage.total)
  const fake = useStore(agentUi, (x) => x.fake)
  const guard = useStore(agentUi, (x) => x.guard)
  if (fake) return <span class="ag-cost" title="Free test model">test model, $0</span>
  return <span class={`ag-cost ${guard}`} title={`Approximate: ${costLine(u)}${guard !== 'ok' ? '. The safety budget is close to spent.' : ''}`}>${u.usd < 10 ? u.usd.toFixed(2) : u.usd.toFixed(1)}</span>
}

/** The banner and the fallback notes sit in a fixed layer on the page itself (a portal), so that no family mat, sheet or stacking context of the table can ever cover an error. */
function TopLayer() {
  const stall = useStore(agentUi, (x) => x.stall)
  const notes = useStore(agentUi, (x) => x.fallbacks.length)
  const body = <div class="ag-top"><AgentBanner /><FallbackNotes /></div>
  if (!stall && !notes) return null
  return typeof document !== 'undefined' && document.body ? createPortal(body, document.body) : body
}

/**
 * Everything the agents add to the table's viewport (mounted inside SpectateDock). Renders nothing in games without agents.
 * The table screen keeps it QUIET: no speech bubbles over the map (what agents say is a one-line <SayPreview/> beside their chip and the chat popover, ChatPopover.tsx),
 * no "Talk" button (the Chat button in the bottom strip) and no cost chip (the cost lives in the Menu, AgentMenu). What stays: the thinking status for screen readers
 * (the visible signal is the dot on the chip) and the error banner / fallback notes. `legacy` brings the old floating bubbles, talk box and cost chip back.
 */
export function AgentDock(p: { legacy?: boolean } = {}) {
  const active = useStore(agentUi, (x) => x.active)
  if (!active) return null
  return (
    <div class="ag-dock" data-agents="dock">
      <Thinking quiet={!p.legacy} />
      {p.legacy ? <Bubbles /> : null}
      <TopLayer />
      {p.legacy ? (
        <div class="ag-br">
          <TalkBox />
          <CostChip />
        </div>
      ) : null}
    </div>
  )
}

// ───────────────────────────── the menu ─────────────────────────────
/** Menu rows: Table talk (Quiet / Normal / Lively), the cost meter, the API status, fallback seats. Renders nothing in games without agents. */
export function AgentMenu() {
  const active = useStore(agentUi, (x) => x.active)
  const usage = useStore(agentUi, (x) => x.usage)
  const fb = useStore(agentUi, (x) => x.fallbackSeats)
  const seats = useStore(agentUi, (x) => x.seats)
  const guard = useStore(agentUi, (x) => x.guard)
  const fake = useStore(agentUi, (x) => x.fake)
  const s = useStore(session, (x) => x.state)
  if (!active || !s) return null
  return (
    <section class="ag-menu" aria-label="AI players">
      <TableTalkSetting />
      <div class="menu-row"><span class="menu-k">Cost</span><span class="ag-costline" role="status">{fake ? 'free test model: no API calls' : costLine(usage.total)}</span></div>
      {guard !== 'ok' ? <p class={`small ${guard === 'hard' ? 'ag-warn' : 'muted'}`}>{guard === 'hard' ? 'The safety budget is spent: the rule bot now plays the agents.' : 'The safety budget is nearly spent: agents have stopped looking up between turns.'}</p> : null}
      <ul class="ag-seatcost">
        {seats.map((seat) => {
          const u = usage.bySeat[seat]
          return (
            <li key={seat}>
              <span>{playerName(s, seat)}{fb.includes(seat) ? ' (fallback bot)' : ''}</span>
              <span class="muted">{fake ? 'free' : u ? `$${u.usd.toFixed(2)}` : '$0.00'}</span>
              {fb.includes(seat) ? <button type="button" class="ag-btn" onClick={() => returnToModel(seat)}>Return to model</button> : null}
            </li>
          )
        })}
      </ul>
      <div class="menu-row"><span class="menu-k">API</span><ApiStatus /></div>
    </section>
  )
}

// ───────────────────────────── the Debrief ─────────────────────────────
/** After the game: who each agent really was (persona, traits), what it kept in its notebook, the deals and promises it made, and the whispers nobody else saw. */
export function AgentDebrief() {
  const s = useStore(session, (x) => x.state)
  const seats = useStore(agentUi, (x) => x.seats)
  const usage = useStore(agentUi, (x) => x.usage)
  const fake = useStore(agentUi, (x) => x.fake)
  if (!s || !isOver(s) || !seats.length) return null
  const table = getAgentTable()
  if (!table) return null
  const whispers = table.chat.filter((m) => m.to !== 'all' && m.from !== 'system')
  return (
    <section class="ag-debrief" aria-label="Debrief: who the AI players were">
      <h3 class="go-sub">Debrief: who you were playing</h3>
      <p class="small muted">Everything below was hidden during the game.</p>
      <div class="ag-cards">
        {seats.map((seat) => {
          const persona = personaOf(seat)
          if (!persona) return null
          const mem = table.driver.memory(seat)
          const fam = familyOfPlayer(s, seat)
          const u = usage.bySeat[seat]
          const promises = (mem.ledger ?? []).filter((e) => e.kind === 'promise' || e.kind === 'deal' || e.kind === 'betrayal')
          const rel = relationsDebrief(mem.relations, s, seat, weightsFor(persona.traits))
          return (
            <article key={seat} class="ag-card" style={{ '--fam': fam.colour }}>
              <header>
                <b>{playerName(s, seat)}</b> <span class="muted">was {persona.displayName ?? 'an agent'}, the {persona.archetype}</span>
                <span class="ag-model">{persona.model === 'claude-haiku-5-5' ? 'Haiku 5.5' : 'Sonnet 5.5'}, {persona.difficulty}{fake ? ', free test model' : u ? `, $${u.usd.toFixed(2)}` : ''}</span>
              </header>
              <p class="ag-profile">{opponentProfile(persona)}</p>
              <ul class="ag-traits">{personaReveal(persona).slice(1).map((l, i) => <li key={i}>{l}</li>)}</ul>
              <details>
                <summary>Its notebook at the end</summary>
                <pre class="ag-notebook">{mem.notebook.trim() || '(it wrote nothing down)'}</pre>
              </details>
              {rel.lines.length ? (
                <details class="ag-relations">
                  <summary>Grudges and favours it kept ({rel.lines.length} {rel.lines.length === 1 ? 'seat' : 'seats'})</summary>
                  <ul class="ag-ledger">{rel.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                  {rel.events.length ? <details><summary>The events in full ({rel.events.length})</summary><ul class="ag-ledger">{rel.events.slice(-40).map((l, i) => <li key={i}>{l}</li>)}</ul></details> : null}
                  {rel.reasons.length ? <><p class="small muted">Why it punished or forgave (its private notes):</p><ul class="ag-ledger">{rel.reasons.map((l, i) => <li key={i}>{l}</li>)}</ul></> : null}
                </details>
              ) : null}
              {promises.length ? (
                <details>
                  <summary>Deals and promises it recorded ({promises.length})</summary>
                  <ul class="ag-ledger">{promises.slice(-30).map((e, i) => <li key={i}><i>T{e.turn} {e.kind}</i> {e.text}</li>)}</ul>
                </details>
              ) : null}
            </article>
          )
        })}
      </div>
      {whispers.length ? (
        <details class="ag-whispers">
          <summary>The private whispers ({whispers.length})</summary>
          <ul>{whispers.slice(-60).map((m) => <li key={m.id}><b>{playerName(s, m.from as PlayerId)}</b> to <b>{typeof m.to === 'number' ? playerName(s, m.to) : 'all'}</b> (turn {m.turn}): {m.text}</li>)}</ul>
        </details>
      ) : null}
    </section>
  )
}
