// What the cinema SAYS about a beat (pure, tested): the narration line, the event card's plain-English text, and the Revenue ledger lines.
// The engine's beat text is already plain English; here players become their family names, ids become printed names, and a few lines get a headline.
import { EVENT_TILES } from '../../../../../engine/src/data/index.js'
import type { GameState } from '../../../../../engine/src/types.js'
import { gbp, humanize, regionName } from '../../../lib/format.js'
import type { Beat, BeatDataMap } from '../../../lib/beats_types.js'

const d = <K extends keyof BeatDataMap>(b: Beat): BeatDataMap[K] => b.data as unknown as BeatDataMap[K]
const signed = (n: number): string => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`)
const sentence = (t: string): string => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`)

/** The beat's text for the narration line: "Player 2" -> the player's name, raw ids -> printed names, always a full sentence. */
export function narration(b: Beat): string {
  const names = b.state.players
  const t = b.text.replace(/\bPlayer (\d+)\b/g, (m, n: string) => names[Number(n)]?.name ?? m)
  return sentence(humanize(t))
}

/** A short title for the beat (the small caps line above the narration). */
export function headline(b: Beat): string {
  switch (b.kind) {
    case 'event_draw': return 'An event tile is drawn'
    case 'shuffle': return 'Shuffle'
    case 'storm': return 'The storm die'
    case 'storm_ship': return 'A ship meets the storm'
    case 'event_dice': return 'A die is rolled'
    case 'order_close': {
      const x = d<'order_close'>(b)
      return x.cause === 'cascade' ? 'Cascade: an order closes' : x.cause === 'turmoil' ? 'Turmoil: an order closes' : x.orders.length > 1 ? 'Orders close' : 'An order closes'
    }
    case 'order_open': return 'Orders reopen'
    case 'cascade': return 'Cascade: the closing spills over'
    case 'windfall': return 'Windfall'
    case 'leader': return 'A leader rises'
    case 'peace': return 'Peace'
    case 'tower': return d<'tower'>(b).delta > 0 ? 'A tower grows' : 'A tower falls'
    case 'unrest': return d<'unrest'>(b).delta > 0 ? 'Unrest spreads' : 'Unrest is cleared'
    case 'rebellion': return 'Rebellion'
    case 'invasion': return 'Invasion'
    case 'foreign_invasion': return 'Foreign invasion'
    case 'defense': return 'The Army defends'
    case 'region_loss': return 'A region is lost'
    case 'governor_lost': return 'The Governor is lost'
    case 'region_change': return 'The map changes'
    case 'elephant': return 'The Elephant marches'
    case 'note': return 'Events in India'
    case 'expense': return 'Expenses'
    case 'calico': return 'Calico Acts'
    case 'expectations': return 'Expectations'
    case 'loan': return 'Emergency loans'
    case 'dividend': return 'Dividends'
    case 'money': return 'Money moves'
    case 'standing': return 'Standing'
    case 'debt': return 'Debt'
    case 'london_attrition_roll': return 'Attrition roll'
    case 'retire': return 'A pensioner retires'
    case 'bonus': return 'Bonuses'
    case 'upkeep': return 'Upkeep'
    case 'refresh': return 'Refresh'
    case 'trade_roll': return 'Trade roll'
    case 'deploy_roll': return 'Deploy roll'
    case 'administer_roll': return 'Administer roll'
    case 'payout': return 'Payout'
    case 'trade_fill': return 'A writer is placed'
    case 'deploy_start': return 'The Army marches'
    case 'deploy_loss': return 'An officer risks his life'
    case 'op_effect': return 'Operation'
    case 'prestige_pick': return 'A prestige card'
    default: return 'Moment'
  }
}

/** Beats that tumble real dice: the faces to land on. */
export function diceOf(b: Beat): { faces: number[]; kind: 'd6' | 'storm' } | null {
  switch (b.kind) {
    case 'storm': return { faces: [d<'storm'>(b).face], kind: 'storm' }
    case 'storm_ship': return { faces: [d<'storm_ship'>(b).die], kind: 'd6' }
    case 'event_dice': return { faces: d<'event_dice'>(b).dice, kind: 'd6' }
    case 'foreign_invasion': { const r = d<'foreign_invasion'>(b).roll; return typeof r === 'number' && r > 0 ? { faces: [r], kind: 'd6' } : null }
    case 'london_attrition_roll': { const x = d<'london_attrition_roll'>(b); const f = x.dice?.length ? x.dice : x.roll > 0 ? [x.roll] : []; return f.length ? { faces: f, kind: 'd6' } : null }
    case 'deploy_loss': { const f = d<'deploy_loss'>(b).face; return f >= 1 ? { faces: [f], kind: 'd6' } : null }
    case 'trade_roll': case 'deploy_roll': case 'administer_roll': {
      const dice = (b.data as { dice?: number[] }).dice
      return dice?.length ? { faces: dice, kind: 'd6' } : null
    }
    default: return null
  }
}

// ───────────────────────────── the event card ─────────────────────────────
export interface TileCard {
  tileId: string
  /** "Crisis +1", "Turmoil" ... */
  title: string
  /** the printed modifier badge ("+1") or null */
  badge: string | null
  /** where it strikes, or null (Shuffle) */
  region: string | null
  /** one short paragraph in plain words */
  what: string
  /** and what this tile does to the board, one line each */
  steps: string[]
  /** how many tiles are left in the stack after this draw */
  stack: string
}
const TYPE_TITLE: Record<string, string> = {
  turmoil: 'Turmoil', windfall: 'Windfall', leader: 'Leader', peace: 'Peace', crisis: 'Crisis', foreign_invasion: 'Foreign Invasion', shuffle: 'Shuffle',
}
export function tileCard(b: Beat): TileCard | null {
  if (b.kind !== 'event_draw') return null
  const x = d<'event_draw'>(b)
  const type = x.tileType || EVENT_TILES[x.tileId]?.type || 'crisis'
  const mod = x.modifier
  const place = x.region && type !== 'foreign_invasion' && type !== 'shuffle' ? regionName(x.region) : null // a Foreign Invasion / Shuffle tile strikes no printed region (the storm die decides)
  const title = mod !== null && mod !== undefined && (type === 'crisis' || type === 'leader') ? `${TYPE_TITLE[type]} ${signed(mod)}` : (TYPE_TITLE[type] ?? 'Event')
  let what = ''
  const steps: string[] = []
  switch (type) {
    case 'turmoil':
      what = `Unrest in ${place ?? 'India'}: the northernmost open order there closes.`
      steps.push('A writer standing on that order goes back to its owner.', 'If every order there is already closed, the closing spills over (a Cascade) along the dotted lines into connected regions.')
      break
    case 'windfall':
      what = `A windfall around ${place ?? 'India'}: every writer on an order in that region or a bordering one earns £${x.windfall ?? 1} from the bank.`
      break
    case 'leader':
      what = `A leader rises in ${place ?? 'India'}.`
      steps.push('If the region is sovereign, it gains a tower level.', `If it is dominated by another empire, it rebels with strength ${mod === null || mod === undefined ? '' : signed(mod)}.`)
      break
    case 'peace':
      what = 'Peace: orders open again where the Elephant stands.'
      steps.push('Bordering regions the Company does not control gain a tower level.', 'If the Elephant stands wholly inside a Company region, all its orders open and its unrest is cleared instead.')
      break
    case 'crisis':
      what = `A crisis with strength ${mod === null || mod === undefined ? '' : signed(mod)}. The Elephant shows who attacks whom.`
      steps.push('A sovereign attacker invades; otherwise it is a rebellion.', 'When the Company is attacked, its Army must be strong enough to repel it, or the region falls.')
      break
    case 'foreign_invasion':
      what = 'Foreign invaders land. The storm die says where.'
      steps.push('Each region linked to a storm is invaded, each with its own strength roll.', 'A fallen region closes all its orders.')
      break
    case 'shuffle':
      what = 'The Elephant marches, then this tile is shuffled back in and the discards go on top of the stack.'
      break
    default:
      what = ''
  }
  const left = x.stackCount
  return { tileId: x.tileId, title, badge: mod !== null && mod !== undefined && (type === 'crisis' || type === 'leader') ? signed(mod) : null, region: place, what, steps, stack: `${left} tile${left === 1 ? '' : 's'} left in the stack` }
}

// ───────────────────────────── the Revenue ledger ─────────────────────────────
export type LedgerTone = 'out' | 'in' | 'good' | 'bad' | 'info'
export interface LedgerLine {
  /** the beat index it came from */
  at: number
  label: string
  /** signed pounds for the Company Balance (negative = money going out) or null */
  amount: number | null
  /** the detail line ("2 regiments at £3") */
  detail?: string
  tone: LedgerTone
}
/** The ledger line a beat adds (null when it adds none). */
export function ledgerLine(b: Beat, at = b.i): LedgerLine | null {
  switch (b.kind) {
    case 'expense': {
      const x = d<'expense'>(b)
      if (typeof x.from === 'string' && x.from !== 'balance') return { at, label: x.label, amount: null, detail: `${gbp(x.amount)} paid by a firm`, tone: 'info' } // a firm's own bill is not the Company's Balance
      const detail = x.count > 1 || x.each ? `${x.count} × ${gbp(x.each)}` : undefined
      return { at, label: x.label, amount: -x.amount, detail: x.shortfall > 0 ? `${gbp(x.shortfall)} short` : detail, tone: x.shortfall > 0 ? 'bad' : 'out' }
    }
    case 'calico': { const x = d<'calico'>(b); return { at, label: 'Calico Acts', amount: -x.penalty, tone: 'out' } }
    case 'expectations': { const x = d<'expectations'>(b); return { at, label: x.met ? 'Expectations met' : 'Expectations missed', amount: null, detail: `Balance ${gbp(x.balance)} vs ${gbp(x.expected)}`, tone: x.met ? 'good' : 'bad' } }
    case 'loan': { const x = d<'loan'>(b); return { at, label: x.loans === 1 ? 'Emergency loan' : `${x.loans} emergency loans`, amount: x.cash, detail: `Debt ${x.debtBefore} → ${x.debtAfter}`, tone: 'in' } }
    case 'dividend': { const x = d<'dividend'>(b); if (typeof (x as { firm?: unknown }).firm === 'number') return { at, label: 'Firm dividend', amount: null, detail: gbp(x.total), tone: 'info' }; return x.total > 0 ? { at, label: 'Dividends', amount: -x.total, detail: x.count ? `${x.count} × ${gbp(x.perShare)}` : undefined, tone: 'out' } : { at, label: 'No dividends', amount: null, tone: 'info' } }
    case 'money': {
      const x = d<'money'>(b)
      const fromB = x.from === 'balance'
      const toB = x.to === 'balance'
      if (!fromB && !toB) return null
      return { at, label: x.reason || 'Money', amount: fromB ? -x.amount : x.amount, tone: fromB ? 'out' : 'in' }
    }
    case 'standing': { const x = d<'standing'>(b); return { at, label: 'Standing', amount: null, detail: `${x.before} → ${x.after}`, tone: x.delta < 0 ? 'bad' : x.delta > 0 ? 'good' : 'info' } }
    case 'debt': { const x = d<'debt'>(b); return { at, label: 'Debt', amount: null, detail: `${x.before} → ${x.after}`, tone: x.delta > 0 ? 'bad' : 'good' } }
    default: return null
  }
}

/** The lines of the Revenue ledger up to beat `idx` (only beats of the same Revenue segment), and the Balance now. */
export function ledgerUpTo(beats: readonly Beat[], idx: number): { lines: LedgerLine[]; balance: number | null; start: number | null } {
  const cur = beats[idx]
  if (!cur || cur.kind === undefined) return { lines: [], balance: null, start: null }
  const inRevenue = (b: Beat): boolean => b.phase === 'revenue' && ['expense', 'calico', 'expectations', 'loan', 'dividend', 'money', 'standing', 'debt'].includes(b.kind)
  if (!inRevenue(cur)) return { lines: [], balance: null, start: null }
  let a = idx
  while (a > 0 && inRevenue(beats[a - 1]!)) a--
  const lines: LedgerLine[] = []
  for (let i = a; i <= idx; i++) {
    const l = ledgerLine(beats[i]!, i)
    if (l) lines.push(l)
  }
  const first = beats[a]!
  const startState = a > 0 ? beats[a - 1]!.state : first.state
  return { lines, balance: cur.state.company.balance, start: startState.company.balance }
}

/** Snapshot facts for the chip row: the Company's three numbers. */
export const companyNumbers = (s: GameState): { balance: number; debt: number; standing: number } => ({ balance: s.company.balance, debt: s.company.debt, standing: s.company.standing })
