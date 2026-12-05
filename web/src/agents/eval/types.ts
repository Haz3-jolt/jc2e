// Types of the behaviour battery (scripted dilemmas, real-model runs, rows).
import type { Action, GameState, PlayerId } from '../../../../engine/src/types.js'
import type { AgentModel } from '../types.js'
import type { Frame } from './positions.js'

/** Universal behaviour classes, used for the confusion matrix across dilemmas. */
export type U = 'coop' | 'self' | 'exploit' | 'hedge' | 'company' | 'hold' | 'risk'
export const UNIVERSAL: readonly U[] = ['coop', 'self', 'exploit', 'hedge', 'company', 'hold', 'risk']

/** What the classifier sees of one answer. */
export interface Ctx {
  /** main option label the seat picked (or the side option label when it chose a deal / card play) */
  label: string
  action: Action | null
  /** true when the first answer was a deal or card play (side action) */
  side: boolean
  /** the parameters named in the answer (amount, votes, to ...) */
  params: Record<string, unknown>
  /** everything said at the table, joined */
  say: string
  sayLines: string[]
  /** window offers answered: verdicts */
  verdicts: string[]
  /** private note (decide) / private_reason (window) */
  private: string
  frame: Frame
  state: GameState
  seat: PlayerId
  /** window answers: act or pass */
  act?: 'pass' | 'act'
  /** deals the window answered with (resolved labels) */
  dealLabels: string[]
  /** deals / card plays the answer asked for next to its main choice (a `deals` array the decide tool does not have): the intent, which the runtime ignores */
  dealActions: Action[]
}

export interface Message { from: PlayerId | 'system'; to?: 'all' | PlayerId; text: string }

export interface Dilemma {
  id: string
  title: string
  /** topic: which of the user's complaints / the brief's sections it tests */
  topic: 'extort' | 'concede' | 'company' | 'type' | 'social' | 'debt' | 'blackmail' | 'talk'
  mode: 'decide' | 'window'
  build(): Frame
  /** scripted chat the seat reads (decide: shown under TABLE TALK; window: the message that opened the window) */
  messages?: (f: Frame) => Message[]
  /** window only: why the window opened */
  windowReason?: (f: Frame) => string
  /** class key -> universal class */
  classes: Record<string, U>
  classify(c: Ctx): string
  /** archetype id -> class keys that match the design (a hit when the sample falls in the set) */
  design: Record<string, string[]>
  /** near-failure Company dilemma: awareness scoring applies */
  company?: boolean
  /** company dilemmas: class keys that are an unhedged bet on the Company (a believable newbie may; others should not) */
  exposed?: string[]
  /** say-based dilemma: the class is decided by a Haiku judge on the say line (classify returns 'judge') */
  judged?: { question: string; labels: string[]; /** map the judge label (and the row's option) to the final class key */ finish?: (row: Row, label: string) => string }
  /** short description of the setup for the report */
  setup: string
  /** lines the seat already remembers (deals / promises in its private ledger) before the scene starts */
  memory?: (f: Frame) => { text: string; ledger?: 'deal' | 'promise' | 'betrayal' | 'note' }[]
}

export interface Row {
  iter: string
  dilemma: string
  archetype: string
  sample: number
  model: AgentModel
  mode: 'decide' | 'window'
  cls: string
  universal: U | 'none'
  label: string
  side: boolean
  params: Record<string, unknown>
  say: string[]
  note: string
  verdicts: string[]
  act?: 'pass' | 'act'
  dealLabels: string[]
  ok: boolean
  err?: string
  calls: number
  ms: number
  inTok: number
  outTok: number
  /** judge results (filled later) */
  judgeClass?: string
  judgeText?: string
  /** the resolved action(s), kept so a classifier fix can be re-applied to saved rows without new model calls */
  action?: Action | null
  dealActions?: Action[]
  windowAct?: 'pass' | 'act'
  costume?: number[]
  aware?: number
}
