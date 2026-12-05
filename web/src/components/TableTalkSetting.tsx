// Menu setting "Table talk": Quiet / Normal / Lively. It selects which negotiation windows the AI players are polled for (a cost control; what they say in a
// window is always their own choice). Mounted from the game menu (Header.tsx MenuContent) with one line: <TableTalkSetting />.
// Below it, the spend guard (SpendGuard): a cost meter against the user's soft budget, the "Windows model" setting (windows on Haiku or on the seat's model) and
// the per-game estimate for Sonnet vs Haiku from prices.json (agents/model_prefs.ts).
import { useStore } from '../lib/store.js'
import { agentUi, getAgentTable } from '../agents/driver_session.js'
import {
  PROFILES, SOFT_BUDGETS, WINDOW_MODEL, callUsd, estimateGame, modelPrefs, setSoftBudget, setWindowsModel, usd,
} from '../agents/model_prefs.js'
import type { WindowsModelPref } from '../agents/model_prefs.js'
import { setTableTalkMode, TALK_MODE_INFO, talkSetting } from '../agents/talk_mode.js'
import { TABLE_TALK_MODES } from '../agents/types.js'
import type { AgentModel, TableTalkMode } from '../agents/types.js'
import { session } from '../session.js'
import { Segmented } from './ui.js'
import '../styles/agents_polish.css'

/** How many times cheaper a window poll is on Haiku than on Sonnet (from prices.json and the measured call profile). */
export const haikuWindowRatio = (): number => callUsd('claude-sonnet-5-5', PROFILES.window['claude-sonnet-5-5']) / callUsd(WINDOW_MODEL, PROFILES.window[WINDOW_MODEL])

/** "Windows model": which model answers the table-talk windows. Decisions always use the seat's own model. Applies at once, also mid-game. */
export function WindowsModelSetting() {
  const pref = useStore(modelPrefs, (x) => x.windowsModel)
  const ratio = Math.round(haikuWindowRatio())
  return (
    <div class="menu-row ag-windows-model">
      <span class="menu-k">Windows model</span>
      <Segmented<WindowsModelPref>
        label="Windows model"
        value={pref}
        onChange={setWindowsModel}
        options={[{ value: 'same', label: 'Same as seat' }, { value: 'haiku', label: `Haiku 5.5 (default, ~${ratio}x cheaper)` }]}
      />
      <div class="small muted" style={{ flexBasis: '100%' }}>Table-talk windows are asked of every AI seat, so they decide the bill. Decisions always use the seat's own model.</div>
    </div>
  )
}

/** The agent seats' models of the running game. */
function liveModels(): AgentModel[] {
  const t = getAgentTable()
  if (!t) return []
  try {
    return agentUi.get().seats.map((s) => t.driver.config(s).model)
  } catch {
    return []
  }
}

/** Cost meter + soft budget + windows model + the per-game estimate. */
export function SpendGuard() {
  const spent = useStore(agentUi, (x) => x.usage.total.usd)
  const bud = useStore(agentUi, (x) => x.budget)
  const guard = useStore(agentUi, (x) => x.guard)
  const fake = useStore(agentUi, (x) => x.fake)
  const api = useStore(agentUi, (x) => x.api)
  const seats = useStore(agentUi, (x) => x.seats)
  const soft = useStore(modelPrefs, (x) => x.softBudgetUsd)
  const win = useStore(modelPrefs, (x) => x.windowsModel)
  const talk = useStore(talkSetting, (x) => x.mode)
  const scenario = useStore(session, (x) => x.setup?.scenario)
  const models = seats.length ? liveModels() : []
  const est = models.length ? estimateGame({ models, talk, windowsModel: win, scenario }) : null
  const serverLine = api?.budget ? `Server run so far: $${api.budget.spentUSD.toFixed(2)}.` : ''
  return (
    <div class="ag-spend ok" data-testid="spend-guard">
      <div class="menu-row">
        <span class="menu-k">Spend</span>
        <span class="ag-costline" role="status">{fake ? 'free test model: no API calls' : `${usd(spent)} so far this game`}</span>
      </div>
      <WindowsModelSetting />
      {est && !fake ? (
        <p class="small muted" data-testid="spend-estimate">
          Estimate for a whole game at this table: about {usd(est.total)} ({usd(est.lo)} to {usd(est.hi)}). The same table all Sonnet 5.5: about {usd(est.allSonnet)}; all Haiku 5.5: about {usd(est.allHaiku)}. Approximate list prices. {serverLine}
        </p>
      ) : serverLine ? <p class="small muted">{serverLine}</p> : null}
    </div>
  )
}

export function TableTalkSetting() {
  const mode = useStore(talkSetting, (x) => x.mode)
  const agents = useStore(talkSetting, (x) => x.agents)
  if (!agents) return null
  return (
    <>
      <div class="menu-row table-talk-setting">
        <span class="menu-k">Table talk</span>
        <Segmented<TableTalkMode> label="Table talk" value={mode} onChange={setTableTalkMode} options={TABLE_TALK_MODES.map((m) => ({ value: m, label: TALK_MODE_INFO[m].label }))} />
        <div class="small muted" style={{ flexBasis: '100%' }} data-testid="table-talk-blurb">{TALK_MODE_INFO[mode].blurb}</div>
      </div>
      <SpendGuard />
    </>
  )
}
