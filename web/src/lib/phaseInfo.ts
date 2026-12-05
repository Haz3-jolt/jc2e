// One-line explanations of each phase of the turn (used by the Help modal and the PhaseTip component).
import type { Phase } from '../../../engine/src/types.js'

export interface PhaseInfo { title: string; blurb: string; tip: string }

export const PHASE_INFO: Record<Phase, PhaseInfo> = {
  setup: { title: 'Setup', blurb: 'The board is being prepared.', tip: 'Choose your starting positions.' },
  special_session: { title: 'Special Session', blurb: 'Before the London Season the Company may vote on Deregulation, which lets families form their own trading firms.', tip: 'Shareholders vote; a majority of Company shares decides.' },
  london: { title: 'The London Season', blurb: 'Officeholders roll for attrition and may retire for Victory Points; retirees then compete for prestige and blackmail cards.', tip: 'Retiring converts a career into VP and a prestige card, but leaves the office vacant for others to fill.' },
  family: { title: 'Family', blurb: 'In turn, each family invests: buy shipyards, workshops or luxuries, enlist writers, seek Company shares, or take other family actions.', tip: 'Each family places its opportunity marker on an action; spend cash on what grows your income, votes and score.' },
  firms: { title: 'Firms', blurb: 'After Deregulation, family managers run private firms: set a strategy, pay dividends and consent to investments.', tip: 'Firms trade on their own account, separately from the Company.' },
  hiring: { title: 'Hiring', blurb: 'The Chairman is elected by shareholders, then every vacant office is filled by a proposed candidate whom others may veto.', tip: 'Offices bring income and power; a refused nomination goes to someone else.' },
  operation: { title: 'Company Operation', blurb: 'Each office acts in turn along the ribbon: Chairman, Director, Shipping, Military, each Presidency, then China.', tip: 'Money and orders flow through the offices; the active office decides how to spend its treasury.' },
  bonuses: { title: 'Bonuses', blurb: 'Families collect bonus income from fitted ships, workshops and office perks.', tip: 'Nothing to decide unless a card gives a choice.' },
  revenue: { title: 'Revenue', blurb: 'The Company pays its expenses, then checks Expectations. Meeting them raises Standing; missing them lowers it. The Chairman may pay dividends.', tip: 'Dividends are paid from the Balance; each costs one pound per share.' },
  events: { title: 'India', blurb: 'The storm die is rolled, then event tiles strike the subcontinent: turmoil, wars, invasions, windfalls.', tip: 'Defend regions with armies and writers where you can; lost regions hurt Standing.' },
  parliament: { title: 'Parliament Meets', blurb: 'The Prime Minister brings a law; families spend votes for or against it and the policy dial then shifts the power track.', tip: 'Votes come from enterprises and offices; laws may change the rules for everyone.' },
  upkeep: { title: 'Upkeep', blurb: 'Families pay upkeep for what they own; writers and armies refresh for the next turn.', tip: 'Pay what you owe, or lose assets.' },
  final: { title: 'Final Scoring', blurb: 'Power award, Company shares and workshops are scored, and the last retirements are played out.', tip: 'Highest Victory Points wins.' },
  over: { title: 'Game over', blurb: 'The game has ended.', tip: 'See the final scores.' },
}
