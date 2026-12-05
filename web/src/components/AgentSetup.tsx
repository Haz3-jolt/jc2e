// New-game screen parts for LLM agents (used by Setup.tsx): the per-seat picker (model, persona) and the options panel (difficulty, free test model, table talk, API status).
// The archetype of a randomly seeded seat is NOT shown here: it is revealed in the Debrief after the game.
import { useEffect } from 'preact/hooks'
import { agentUi, refreshApiStatus } from '../agents/driver_session.js'
import { ARCHETYPES, archetypeTagline } from '../agents/persona.js'
import { setTableTalkMode, talkSetting } from '../agents/talk_mode.js'
import { TABLE_TALK_MODES, type TableTalkMode } from '../agents/types.js'
import { useStore } from '../lib/store.js'
import type { AgentSeatSetup, NewGameSetup, SeatConfig } from '../session.js'
import { estimateGame, modelPrefs, setWindowsModel, usd } from '../agents/model_prefs.js'
import type { WindowsModelPref } from '../agents/model_prefs.js'
import { ApiStatus } from './AgentBits.js'
import { haikuWindowRatio } from './TableTalkSetting.js'
import '../styles/agents.css'

export const DEFAULT_AGENT: AgentSeatSetup = { model: 'claude-sonnet-5-5' }
const MODELS: { id: AgentSeatSetup['model']; label: string }[] = [
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5 (sharper, costs more)' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5 (faster, much cheaper)' },
]
const TALK: Record<TableTalkMode, string> = { quiet: 'Quiet', normal: 'Normal', lively: 'Lively' }

/** Rough dollars for one game (approximate), from prices.json and the measured per-call token profile of the real-model games (agents/model_prefs.ts). The seats' models, the table talk and the windows model all count. */
export function estimateCost(setup: NewGameSetup, talk: TableTalkMode): { lo: number; hi: number; total: number; allSonnet: number; allHaiku: number } | null {
  if (setup.agentFake) return null
  const agents = setup.seats.filter((s, i) => s.kind === 'agent' && (setup.mode === 'std' || i < (setup.mode === 'solo' ? 1 : 2)))
  if (!agents.length) return null
  const e = estimateGame({ models: agents.map((s) => (s.agent ?? DEFAULT_AGENT).model), talk, windowsModel: modelPrefs.get().windowsModel, scenario: setup.scenario })
  return { lo: Math.max(0.05, e.lo), hi: e.hi, total: e.total, allSonnet: e.allSonnet, allHaiku: e.allHaiku }
}

export function AgentSeatPicker(p: { seat: SeatConfig; seatNo: number; onChange: (patch: Partial<SeatConfig>) => void }) {
  const a = p.seat.agent ?? DEFAULT_AGENT
  const set = (patch: Partial<AgentSeatSetup>) => p.onChange({ agent: { ...a, ...patch } })
  const arch = a.archetype && a.archetype !== 'random' ? a.archetype : 'random'
  const tag = arch === 'random' ? '' : archetypeTagline(arch)
  return (
    <div class="ag-seatpick">
      <label>
        Model
        <select aria-label={`Model for seat ${p.seatNo}`} value={a.model} onChange={(e) => set({ model: (e.currentTarget as HTMLSelectElement).value as AgentSeatSetup['model'] })}>
          {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <label>
        Persona
        <select aria-label={`Persona for seat ${p.seatNo}`} value={arch} onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; set({ archetype: v === 'random' ? undefined : v }) }}>
          <option value="random">Random (seeded, revealed after the game)</option>
          {ARCHETYPES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <p class="ag-tag">{arch === 'random' ? 'Its risk appetite, honesty and temper come from the game seed. You will learn who it was in the Debrief.' : tag}</p>
    </div>
  )
}

export function AgentSetupOptions(p: { setup: NewGameSetup; patch: (x: Partial<NewGameSetup>) => void }) {
  const talk = useStore(talkSetting, (x) => x.mode)
  const checked = useStore(agentUi, (x) => x.apiChecked)
  useEffect(() => {
    if (!checked) void refreshApiStatus()
  }, [checked])
  const winModel = useStore(modelPrefs, (x) => x.windowsModel)
  const est = estimateCost(p.setup, talk)
  return (
    <section class="panel ag-setup" aria-label="AI players">
      <h2>AI players</h2>
      <div class="row">
        <label>
          Skill{' '}
          <select value={p.setup.agentDifficulty ?? 'standard'} onChange={(e) => p.patch({ agentDifficulty: (e.currentTarget as HTMLSelectElement).value as NonNullable<NewGameSetup['agentDifficulty']> })}>
            <option value="novice">Novice (trusting, short-sighted)</option>
            <option value="standard">Standard</option>
            <option value="sharp">Sharp (patient, harder to fool)</option>
          </select>
        </label>
        <label>
          Table talk{' '}
          <select value={talk} onChange={(e) => setTableTalkMode((e.currentTarget as HTMLSelectElement).value as TableTalkMode)}>
            {TABLE_TALK_MODES.map((m) => <option key={m} value={m}>{TALK[m]}</option>)}
          </select>
        </label>
        <label title="Which model answers the table-talk windows (asked of every AI seat, so they decide the bill). Decisions always use the seat's own model.">
          Windows model{' '}
          <select aria-label="Windows model" value={winModel} onChange={(e) => setWindowsModel((e.currentTarget as HTMLSelectElement).value as WindowsModelPref)}>
            <option value="haiku">Haiku 5.5 (default, ~{Math.round(haikuWindowRatio())}x cheaper)</option>
            <option value="same">Same as seat</option>
          </select>
        </label>
        <label class="check" title="A scripted stand-in plays the agents: no API calls, no cost. For trying the screens.">
          <input type="checkbox" checked={!!p.setup.agentFake} onChange={(e) => p.patch({ agentFake: (e.currentTarget as HTMLInputElement).checked })} /> Free test model (no API calls)
        </label>
      </div>
      <p class="small muted">
        Each AI player is a language model with its own temperament: some keep their word, some lie, some deny it afterwards. They decide for themselves when a word at the table is worth the trouble, so Quiet keeps them to the essentials and Lively lets them work every deal.
        {est ? <> Rough cost for this game: about {usd(est.total)} ({usd(est.lo)} to {usd(est.hi)}); the same table all Sonnet 5.5 about {usd(est.allSonnet)}, all Haiku 5.5 about {usd(est.allHaiku)} (approximate list prices; the menu shows what you have spent and lets you set a soft budget).</> : null}
      </p>
      <ApiStatus fake={!!p.setup.agentFake} />
    </section>
  )
}
