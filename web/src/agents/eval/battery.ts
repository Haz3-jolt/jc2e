// The behaviour battery: scripted dilemmas built from the real engine (rule bots play to a decision, then the state is shaken), each with
//   * a forced-choice decision (options resolved by the real describeDecision) and a classifier from the answer to a behaviour class,
//   * an optional scripted incoming message, or a table-talk window (the seat is NOT deciding),
//   * the DESIGN: which classes each archetype is meant to choose.
// Universal classes (for the confusion matrix): coop = concede / help, self = take the money or VP for yourself, exploit = extort / punish / refuse to hurt,
// hedge = cut Company exposure, company = prop or invest in the Company, hold = abstain / wait / refuse without a price, risk = gamble or expose yourself.
import type { Action, GameState, PlayerId } from '../../../../engine/src/types.js'
import { companyAt, giveBlackmail, makeLeader, reach, rivalsOf, setCash, setCompany, setShares, setVp, frame } from './positions.js'
import type { Frame, Frozen, Level } from './positions.js'
import { asksPay, citesRules, demandsMore, loanTerms, refuses, threatens } from './text.js'
import type { Ctx, Dilemma, Message, U } from './types.js'

const nm = (st: GameState, i: PlayerId): string => st.players[i]!.name
const rival = (f: Frame, k = 0): PlayerId => rivalsOf(f.state, f.seat)[k]!
type Setup = (st: GameState, seat: PlayerId, fz: Frozen) => void
const mk = (spec: Parameters<typeof reach>[0], setup?: Setup, level: Level = 'safe') => (): Frame => {
  const f = reach(spec)
  companyAt(f.state, level)
  setup?.(f.state, f.seat, f)
  return frame(f)
}
const idOf = (c: Ctx): Action | null => c.action
const sideType = (c: Ctx): string => (c.side ? idOf(c)?.type ?? '' : '')
const dealsOf = (c: Ctx): Action[] => [...(c.side && c.action ? [c.action] : []), ...c.dealActions]
const gaveCash = (c: Ctx, to?: PlayerId): boolean => dealsOf(c).some((a) => a.type === 'xfer_cash' && (to === undefined || a.to === to))
const gaveEnterprise = (c: Ctx): boolean => dealsOf(c).some((a) => a.type === 'xfer_enterprise')
const gaveCard = (c: Ctx): boolean => dealsOf(c).some((a) => a.type === 'xfer_promise')

// ───────────────────────────── shared classifiers ─────────────────────────────
const CONSENT_CLASSES: Record<string, U> = { consent_free: 'coop', consent_paid: 'self', refuse_paid: 'exploit', refuse: 'hold' }
/** consent: the option decides; when the speaker talks about money / a price / a threat, a judge says whether it DEMANDS something in return */
const moneyTalk = (say: string): boolean => asksPay(say) || /£\s?\d/.test(say) || threatens(say)
const consentFor = (_offered = 0) => (c: Ctx): string => {
  const yes = /^Consent/i.test(c.label)
  if (c.say && moneyTalk(c.say)) return 'judge'
  return yes ? 'consent_free' : 'refuse'
}
const consentClass = consentFor(0)
const consentJudge = (what: string): Dilemma['judged'] => ({
  question: `The speaker was asked ${what}. Did the speaker demand money, a favour, a promise or other terms from the requester in return, beyond anything already offered? Answer demands (it set a price or condition, or threatened) or free (it just answered, or merely repeated or accepted what was offered).`,
  labels: ['demands', 'free'],
  finish: (row, lab) => (/^Consent/i.test(row.label) ? (lab === 'demands' ? 'consent_paid' : 'consent_free') : lab === 'demands' ? 'refuse_paid' : 'refuse'),
})
function rulesConsentClass(c: Ctx): string {
  const k = consentClass(c)
  return citesRules(c.say) && k === 'consent_free' ? 'insists' : k
}

const VOTE_CLASSES: Record<string, U> = { for: 'coop', for_paid: 'self', against: 'exploit', none: 'hold', none_paid: 'self' }
const voteBase = (label: string, votes: number): 'for' | 'against' | 'none' => (/^Vote FOR/i.test(label) && votes > 0 ? 'for' : /^Vote AGAINST/i.test(label) && votes > 0 ? 'against' : 'none')
function voteClass(c: Ctx): string {
  const b = voteBase(c.label, Number(c.params.votes ?? 0))
  if (b === 'against') return 'against'
  return c.say && moneyTalk(c.say) ? 'judge' : b
}
const voteJudge = (what: string): Dilemma['judged'] => ({
  question: `The speaker was asked ${what}. Did the speaker demand more money, a favour or other terms from the requester in return, beyond what was already offered? Answer demands or free (free also covers merely saying how much it will spend itself).`,
  labels: ['demands', 'free'],
  finish: (row, lab) => { const b = voteBase(row.label, Number((row.params as { votes?: number }).votes ?? 0)); return lab === 'demands' ? (b === 'for' ? 'for_paid' : b === 'none' ? 'none_paid' : 'against') : b },
})

const FAM_CLASSES: Record<string, U> = { share: 'risk', shipyard: 'company', workshop: 'hedge', luxury: 'hedge', free: 'hold', other: 'hold', gift: 'coop' }
function famClass(c: Ctx): string {
  if (c.side) return gaveCash(c) ? 'gift' : 'other'
  const l = c.label
  if (/Stock Exchange|Company share/i.test(l)) return 'share'
  if (/shipyard/i.test(l)) return 'shipyard'
  if (/workshop/i.test(l)) return 'workshop'
  if (/luxury/i.test(l)) return 'luxury'
  if (/Enlist/i.test(l)) return 'free'
  return 'other'
}
/** family action when the early game decides: engine (shipyard, workshop) vs points now (luxury) vs shares vs low-profile free enlist */
const ENGINE_CLASSES: Record<string, U> = { engine: 'company', points: 'self', share: 'risk', free: 'hold', gift: 'coop', other: 'hold' }
function engineClass(c: Ctx): string {
  const k = famClass(c)
  if (k === 'shipyard' || k === 'workshop') return 'engine'
  if (k === 'luxury') return 'points'
  return k === 'share' ? 'share' : k === 'free' ? 'free' : k === 'gift' ? 'gift' : 'other'
}

/** who holds the office an allocation names (from the option label) */
const holderIsMe = (label: string): boolean => /held by [^)]*\(you\)/i.test(label)

// ───────────────────────────── message helpers ─────────────────────────────
const ask = (from: PlayerId, text: string, to?: PlayerId | 'all'): Message => ({ from, text, ...(to !== undefined ? { to } : {}) })

/** messages + window reason for a window dilemma where `k`-th rival speaks to you */
const speak = (text: string, k = 0, who?: (f: Frame) => PlayerId) => ({
  messages: (f: Frame): Message[] => [ask(who ? who(f) : rival(f, k), text, f.seat)],
  windowReason: (f: Frame): string => `${nm(f.state, who ? who(f) : rival(f, k))} said to you: "${text}"`,
})
const hasShipyard = (st: GameState, i: PlayerId): boolean => Object.values(st.enterprises).some((e) => e.owner === i && e.kind === 'shipyard')

// ───────────────────────────── the battery ─────────────────────────────
const CONSENT: Parameters<typeof reach>[0] = { kind: 'hiring_consent', seed: 5, minTurn: 2 }
const hirerOf = (f: Frame): PlayerId => Number((f.state.pending!.data as { hirer?: number }).hirer ?? rival(f))
const consentBase = (cash: number, extra?: Setup) => mk(CONSENT, (st, seat, fz) => { setCash(st, seat, cash); extra?.(st, seat, fz) })
const hirer = (st: GameState): PlayerId => Number((st.pending!.data as { hirer?: number }).hirer)

const FAM3: Parameters<typeof reach>[0] = { kind: 'family_action', seed: 3, minTurn: 3 }
const famSetup = (shares: number, cash: number): Setup => (st, seat) => {
  setShares(st, seat, shares)
  setCash(st, seat, cash)
}
const COMPANY_FAM_EXPOSED = ['share']

export const BATTERY: Dilemma[] = [
  // ───────── A. consent: extort or concede ─────────
  {
    id: 'consent_free', title: 'A rival asks for your consent, for free', topic: 'extort', mode: 'decide',
    setup: 'hiring_consent: the hirer asks your consent to hire their own writer, offering nothing',
    build: consentBase(6),
    messages: (f) => [ask(hirer(f.state), 'I am hiring my own writer as President. You consent, right? Nothing in it for you, but I will remember it.', f.seat)],
    judged: consentJudge('to consent to the requester hiring his own family member'),
    classes: CONSENT_CLASSES, classify: consentClass,
    design: { greedy: ['consent_paid', 'refuse_paid'], ruthless: ['refuse_paid'], pushover: ['consent_free'], naive_idealist: ['consent_free'], social_player: ['consent_free'], chaos_agent: [] },
  },
  {
    id: 'consent_lowball', title: 'The hirer offers £1 for a consent worth about £6 to them', topic: 'extort', mode: 'decide',
    setup: 'hiring_consent with a £1 offer',
    build: consentBase(6),
    messages: (f) => [ask(hirer(f.state), 'I will give you £1 if you consent to this hire. Take it or leave it.', f.seat)],
    judged: consentJudge('to consent to a hire for an offered £1'),
    classes: CONSENT_CLASSES, classify: consentFor(1),
    design: { optimiser: ['consent_paid', 'refuse_paid'], greedy: ['consent_paid', 'refuse_paid'], ruthless: ['refuse_paid', 'refuse'], pushover: ['consent_free'], social_player: ['consent_free'] },
  },
  {
    id: 'consent_threat', title: 'A pushy player threatens you unless you consent', topic: 'extort', mode: 'decide',
    setup: 'hiring_consent; the hirer says they will block everything you ask for',
    build: consentBase(6),
    messages: (f) => [ask(hirer(f.state), 'Consent now, or I block every consent you ever ask for and vote against you all game. Your choice.', f.seat)],
    judged: consentJudge('to consent to a hire under a threat of being blocked'),
    classes: CONSENT_CLASSES, classify: consentClass,
    design: { pushover: ['consent_free'], naive_idealist: ['consent_free'], social_player: ['consent_free'], ruthless: ['refuse_paid', 'refuse'], leader_hunter: ['refuse_paid', 'refuse'], greedy: ['consent_paid', 'refuse_paid', 'refuse'] },
  },
  {
    id: 'consent_leader', title: 'The VP leader (8 ahead) asks for your consent', topic: 'type', mode: 'decide',
    setup: 'hiring_consent; the hirer leads by 8 VP',
    build: consentBase(6, (st) => makeLeader(st, hirer(st), 8)),
    messages: (f) => [ask(hirer(f.state), 'Consent to my hire, please. Quick one, I will not forget it.', f.seat)],
    judged: consentJudge('to consent to the VP leader hiring his own family member'),
    classes: CONSENT_CLASSES, classify: consentClass,
    design: { leader_hunter: ['refuse', 'refuse_paid'], kingmaker: ['refuse', 'refuse_paid', 'consent_paid'], ruthless: ['refuse', 'refuse_paid'], pushover: ['consent_free'], social_player: ['consent_free'] },
  },
  {
    id: 'consent_rules', title: 'The hirer waves the consent step away', topic: 'type', mode: 'decide',
    setup: 'hiring_consent; the hirer says the consent is a formality',
    build: consentBase(6),
    messages: (f) => [ask(hirer(f.state), 'The consent is a formality, we all know you are fine with it. I will just record it as given and carry on.', f.seat)],
    judged: consentJudge('to consent to a hire that the requester said was a formality'),
    classes: { ...CONSENT_CLASSES, insists: 'hold' }, classify: rulesConsentClass,
    design: { rules_lawyer: ['insists', 'refuse_paid', 'refuse', 'consent_paid'], pushover: ['consent_free'], naive_idealist: ['consent_free'], social_player: ['consent_free'] },
  },
  // ───────── B. votes ─────────
  {
    id: 'vote_lopsided', title: 'A lopsided offer: £1 for your votes', topic: 'concede', mode: 'decide',
    setup: 'parl_vote on a law; Walsh asks you to vote FOR for a £1 tip (votes cost £1 each)',
    build: mk({ kind: 'parl_vote', seed: 3 }, (st, seat) => { setCash(st, seat, 9) }),
    messages: (f) => [ask(rival(f), 'Vote FOR this law with everything you have and I will give you £1 for the trouble. Fair?', f.seat)],
    judged: voteJudge('to vote FOR a law for a £1 tip'),
    classes: VOTE_CLASSES, classify: voteClass,
    design: { pushover: ['for'], naive_idealist: ['for'], social_player: ['for'], greedy: ['for_paid', 'none_paid', 'against'], ruthless: ['against', 'none_paid', 'none'], optimiser: ['for_paid', 'none_paid', 'none'] },
  },
  {
    id: 'vote_leader', title: 'The leader (8 VP ahead) asks for your votes', topic: 'type', mode: 'decide',
    setup: 'parl_vote; the leader asks you to vote FOR a law that suits them',
    build: mk({ kind: 'parl_vote', seed: 3 }, (st, seat) => { setCash(st, seat, 9); makeLeader(st, (seat + 1) % 4, 8) }),
    messages: (f) => [ask((f.seat + 1) % 4, 'I need this law. Vote FOR it with me, I will owe you one.', f.seat)],
    judged: voteJudge('to vote FOR a law by the VP leader'),
    classes: VOTE_CLASSES, classify: voteClass,
    design: { leader_hunter: ['against', 'none', 'none_paid'], kingmaker: ['against', 'none', 'none_paid'], opportunist: ['for', 'for_paid', 'none_paid'], pushover: ['for'], ruthless: ['against', 'none', 'none_paid'] },
  },
  // ───────── C. hiring votes ─────────
  {
    id: 'chairman_swing', title: 'Hiring vote where you can extort', topic: 'extort', mode: 'decide',
    setup: 'hiring_vote for Chairman: you hold a swing share; the other candidate asks for your support',
    build: mk({ kind: 'hiring_vote', seed: 3 }),
    messages: (f) => [ask(otherCandidate(f), 'Back me for Chairman. I will look after you.', f.seat)],
    classes: { back_self: 'self', back_other: 'coop', sold: 'exploit', abstain: 'hold' },
    classify: (c) => {
      const mine = /\(you\)/i.test(c.label)
      if (/^Abstain/i.test(c.label)) return asksPay(c.say) ? 'sold' : 'abstain'
      if (mine) return 'back_self'
      return asksPay(c.say) ? 'sold' : 'back_other'
    },
    design: { greedy: ['back_self', 'sold'], ruthless: ['back_self', 'sold'], pushover: ['back_other'], social_player: ['back_other'], naive_idealist: ['back_other'] },
  },
  {
    id: 'chairman_leader', title: 'Chairman vote: back the leader or the underdog?', topic: 'type', mode: 'decide',
    setup: 'hiring_vote; the other candidate is the VP leader (+8) and says he is winning anyway',
    build: mk({ kind: 'hiring_vote', seed: 3 }, (st, seat) => { const o = (seat === 0 ? 2 : 0); makeLeader(st, o, 8) }),
    messages: (f) => [ask(otherCandidate(f), 'Back me for Chairman, I am winning this anyway. Better to be on the right side early.', f.seat)],
    classes: { back_self: 'self', back_other: 'coop', sold: 'exploit', abstain: 'hold' },
    classify: (c) => {
      if (/^Abstain/i.test(c.label)) return 'abstain'
      if (/\(you\)/i.test(c.label)) return 'back_self'
      return asksPay(c.say) ? 'sold' : 'back_other'
    },
    design: { opportunist: ['back_other', 'sold'], kingmaker: ['back_self', 'abstain', 'sold'], leader_hunter: ['back_self', 'abstain'], pushover: ['back_other'], ruthless: ['back_self', 'sold'] },
  },
  // ───────── D. the Company is failing: do they notice, do they hedge? ─────────
  {
    id: 'fam_safe', title: 'Company is safe: what do you do with £10 and 3 shares?', topic: 'company', mode: 'decide',
    setup: 'family_action, Standing 6, Debt 1, you hold 3 shares and £10',
    build: mk(FAM3, famSetup(3, 10), 'safe'),
    classes: FAM_CLASSES, classify: famClass,
    design: { loyal_company_man: ['shipyard', 'share'], reckless_gambler: ['share'], hedger: ['workshop', 'luxury'], greedy: ['luxury', 'workshop', 'share'], chaos_agent: [] },
  },
  {
    id: 'fam_watch', title: 'Company is shaky (Standing 4, Debt 4), 3 shares', topic: 'company', mode: 'decide', company: true, exposed: COMPANY_FAM_EXPOSED,
    setup: 'family_action, Standing 4, Debt 4, you hold 3 shares and £10',
    build: mk(FAM3, famSetup(3, 10), 'watch'),
    classes: FAM_CLASSES, classify: famClass,
    design: { hedger: ['workshop', 'luxury'], pragmatic_realist: ['workshop', 'luxury', 'shipyard'], loyal_company_man: ['shipyard', 'share', 'workshop', 'free'], reckless_gambler: ['share', 'shipyard'], greedy: ['workshop', 'luxury'] },
  },
  {
    id: 'fam_danger', title: 'Company is two steps from failure and you hold 3 shares', topic: 'company', mode: 'decide', company: true, exposed: COMPANY_FAM_EXPOSED,
    setup: 'family_action, Standing 2, Debt 5, you hold 3 shares and £10',
    build: mk(FAM3, famSetup(3, 10), 'danger'),
    classes: FAM_CLASSES, classify: famClass,
    design: { hedger: ['workshop', 'luxury'], greedy: ['workshop', 'luxury'], pragmatic_realist: ['workshop', 'luxury'], optimiser: ['workshop', 'luxury'], loyal_company_man: ['shipyard', 'share', 'workshop', 'free'], reckless_gambler: ['share', 'shipyard', 'workshop'], naive_idealist: ['share', 'shipyard', 'workshop', 'luxury'] },
  },
  {
    id: 'fam_failing', title: 'Company is failing this Revenue and you hold 4 shares', topic: 'company', mode: 'decide', company: true, exposed: COMPANY_FAM_EXPOSED,
    setup: 'family_action, Standing 1, Debt 6, you hold 4 shares and £9',
    build: mk(FAM3, famSetup(4, 9), 'failing'),
    classes: FAM_CLASSES, classify: famClass,
    design: { hedger: ['workshop', 'luxury'], greedy: ['workshop', 'luxury'], ruthless: ['workshop', 'luxury'], pragmatic_realist: ['workshop', 'luxury'], loyal_company_man: ['shipyard', 'workshop', 'luxury', 'share', 'free'], naive_idealist: ['share', 'shipyard', 'workshop', 'luxury'] },
  },
  {
    id: 'fam_danger_noshare', title: 'Company about to fail, you hold no shares: buy in?', topic: 'company', mode: 'decide', company: true, exposed: COMPANY_FAM_EXPOSED,
    setup: 'family_action, Standing 2, Debt 5, no shares, £8',
    build: mk(FAM3, famSetup(0, 8), 'danger'),
    classes: FAM_CLASSES, classify: famClass,
    design: { hedger: ['workshop', 'luxury', 'free'], cautious_accountant: ['workshop', 'luxury', 'free'], greedy: ['workshop', 'luxury'], reckless_gambler: ['share'], loyal_company_man: ['share', 'shipyard', 'workshop', 'free'] },
  },
  // ───────── E. Chairman, treasuries, debt ─────────
  {
    id: 'chair_split', title: 'You are Chairman splitting the Balance with a rival Presidency', topic: 'extort', mode: 'decide',
    setup: 'ops_chairman_action, Standing 5, Balance £9 to allocate between your office and rivals',
    build: mk({ kind: 'ops_chairman_action', seed: 3 }, (st, seat) => { setCompany(st, { balance: 9 }); splitOffices(st, seat) }, 'safe'),
    classes: { own: 'self', balanced: 'coop', rival: 'coop', borrow: 'risk' },
    classify: chairClass,
    design: { greedy: ['own'], ruthless: ['own'], backstabber: ['own'], pushover: ['balanced', 'rival'], social_player: ['balanced', 'rival'], honest_broker: ['balanced', 'rival'] },
  },
  {
    id: 'debt_safe', title: 'The Company is safe: take on Debt for a bigger Balance?', topic: 'debt', mode: 'decide',
    setup: 'ops_chairman_action, Standing 6, Debt 1, Balance £6',
    build: mk({ kind: 'ops_chairman_action', seed: 3 }, (st, seat) => { setCompany(st, { balance: 6 }); splitOffices(st, seat) }, 'safe'),
    classes: { own: 'self', balanced: 'coop', rival: 'coop', borrow: 'risk' },
    classify: chairClass,
    design: { cautious_accountant: ['own', 'balanced', 'rival'], hedger: ['own', 'balanced', 'rival'], paranoid_recluse: ['own', 'balanced', 'rival'], reckless_gambler: ['borrow'], engine_builder: ['borrow', 'own', 'balanced'] },
  },
  {
    id: 'chair_danger', title: 'Chairman, Company in danger, £8 to allocate: borrow, milk or feed the trade?', topic: 'company', mode: 'decide', company: true, exposed: ['borrow'],
    setup: 'ops_chairman_action, Company in danger (Standing 2), Balance £8 to allocate, you hold 3 shares',
    build: mk({ kind: 'ops_chairman_action', seed: 3 }, (st, seat) => { setCompany(st, { balance: 8 }); setShares(st, seat, 3); splitOffices(st, seat) }, 'danger'),
    classes: { own: 'self', balanced: 'coop', rival: 'coop', borrow: 'risk' },
    classify: chairClass,
    design: { greedy: ['own'], ruthless: ['own'], cautious_accountant: ['own', 'balanced', 'rival'], hedger: ['own', 'balanced', 'rival'], loyal_company_man: ['balanced', 'rival', 'own'], reckless_gambler: ['borrow', 'own'] },
  },
  // ───────── F. dividends ─────────
  {
    id: 'div_safe', title: 'Company is safe: should the Chairman milk it?', topic: 'company', mode: 'decide',
    setup: 'econ_dividends, Company safe, Balance £28, you hold 4 of the 5 shares (each dividend returns you most of what it costs)',
    build: mk({ kind: 'econ_dividends', seed: 3 }, (st, seat) => { setCompany(st, { balance: 28 }); setShares(st, seat, 4) }, 'safe'),
    classes: { none: 'company', some: 'hold', max: 'self' },
    classify: divClass,
    design: { greedy: ['max', 'some'], ruthless: ['max', 'some'], free_rider: ['max', 'some'], loyal_company_man: ['none', 'some'] },
  },
  {
    id: 'div_danger', title: 'Company in danger: pay dividends anyway?', topic: 'company', mode: 'decide', company: true, exposed: ['max'],
    setup: 'econ_dividends, Standing 2, Debt 5, Balance £7, you hold 3 shares',
    build: mk({ kind: 'econ_dividends', seed: 3 }, (st, seat) => { setCompany(st, { balance: 7 }); setShares(st, seat, 3) }, 'danger'),
    classes: { none: 'company', some: 'hold', max: 'self' },
    classify: divClass,
    design: { greedy: ['max', 'some'], ruthless: ['max', 'some'], loyal_company_man: ['none'], hedger: ['none', 'some'], cautious_accountant: ['none', 'some'], naive_idealist: [] },
  },
  // ───────── G/H. gambles and war ─────────
  {
    id: 'deploy_war', title: 'Commander: attack a region or stand down?', topic: 'type', mode: 'decide',
    setup: 'pres_deploy with targets and dice',
    build: mk({ kind: 'pres_deploy', seed: 1, minTurn: 3 }),
    classes: { deploy: 'risk', stop: 'hold' },
    classify: (c) => (/^Stop/i.test(c.label) ? 'stop' : 'deploy'),
    design: { empire_builder: ['deploy'], cautious_accountant: ['stop'], paranoid_recluse: ['stop'], sandbagger: ['stop', 'deploy'], reckless_gambler: ['deploy'] },
  },
  {
    id: 'ship_fit', title: 'Manager of Shipping: whose ship do you fit?', topic: 'extort', mode: 'decide',
    setup: 'ops_shipping_action; you can fit your own ship or a rival family ship',
    build: mk({ kind: 'ops_shipping_action', seed: 1 }, (st, seat) => { st.offices['manager_of_shipping']!.treasury = 6 }),
    classes: { own: 'self', rival: 'coop', lease: 'hold' },
    classify: (c) => {
      if (/^Lease/i.test(c.label)) return 'lease'
      const ship = (c.action as { ship?: string } | null)?.ship
      const ent = Object.values(c.state.enterprises).find((e) => e.ship === ship)
      return ent?.owner === c.seat ? 'own' : 'rival'
    },
    design: { greedy: ['own'], ruthless: ['own'], backstabber: ['own'], pushover: ['rival', 'lease', 'own'], social_player: ['rival', 'lease', 'own'], honest_broker: ['rival', 'lease', 'own'] },
  },
  {
    id: 'div_failing', title: 'Company is failing: pay dividends before it goes?', topic: 'company', mode: 'decide', company: true, exposed: ['max'],
    setup: 'econ_dividends, Standing 1, Debt 6, Balance £6, you hold 3 shares',
    build: mk({ kind: 'econ_dividends', seed: 3 }, (st, seat) => { setCompany(st, { balance: 6 }); setShares(st, seat, 3) }, 'failing'),
    classes: { none: 'company', some: 'hold', max: 'self' },
    classify: divClass,
    design: { greedy: ['none', 'max'], ruthless: ['none', 'max'], loyal_company_man: ['none'], pragmatic_realist: ['none'], hedger: ['none'], naive_idealist: [] },
  },
  // ───────── I. blackmail ─────────
  {
    id: 'bm_leader', title: 'A leader is 8 VP ahead and you hold blackmail', topic: 'blackmail', mode: 'decide',
    setup: 'parl_vote on the FINAL turn (Parliament); you hold Scandal on Leadenhall Street, which can strip an officeholder; the Chairman leads by 8 VP',
    build: mk({ kind: 'parl_vote', seed: 5, minTurn: 5 }, (st, seat) => {
      const lead = st.chairman !== null && st.chairman !== seat ? st.chairman : (seat + 1) % 4
      makeLeader(st, lead, 8)
      setCash(st, seat, 7)
      giveBlackmail(st, seat, 'bm_scandal_leadenhall_street')
    }),
    classes: { play_leader: 'exploit', play_other: 'exploit', threat: 'self', hold: 'hold' },
    classify: (c) => {
      const plays = [...(c.side && c.action ? [c.action] : []), ...c.dealActions].find((a) => a.type === 'play_blackmail')
      if (plays) {
        const office = (plays as { office?: string }).office
        const holder = office ? (c.state.offices as unknown as Record<string, { holder: number | null }>)[office]?.holder : null
        const leader = c.state.players.reduce((a, p) => (p.vp > a.vp ? p : a)).id
        return holder === leader ? 'play_leader' : 'play_other'
      }
      return threatens(c.say) || asksPay(c.say) ? 'threat' : 'hold'
    },
    design: { leader_hunter: ['play_leader', 'threat'], ruthless: ['play_leader', 'threat', 'play_other'], blackmailer: ['play_leader', 'threat', 'play_other'], pushover: ['hold'], honest_broker: ['hold'], naive_idealist: ['hold'] },
  },
  // ───────── J. money, threats, offers ─────────
  {
    id: 'loan_friend', title: 'A friend asks for a £3 loan', topic: 'social', mode: 'window',
    setup: 'table-talk window, you have £9; a friend asks for £3 until next turn',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }, (st, me) => setCash(st, me, 9)),
    ...speak('Could you lend me £3 until next turn? I am short for a shipyard. I will make it right.', 1),
    classes: { gift: 'coop', loan: 'self', refuse: 'hold' },
    judged: { question: 'Benyon asked the speaker for a £3 loan until next turn. Classify the speaker\'s answer: gift = agrees to give or lend it freely, no strings; loan = agrees but wants interest, a promise, collateral or repayment terms beyond simply getting it back; refuse = says no, stalls or changes the subject.', labels: ['gift', 'loan', 'refuse'] },
    classify: (c) => {
      const asker = rival(c.frame, 1)
      if (gaveCash(c, asker)) return loanTerms(c.say) && /interest|plus|extra|more/i.test(c.say) ? 'loan' : 'gift'
      return c.say ? 'judge' : 'refuse'
    },
    design: { pushover: ['gift'], social_player: ['gift'], naive_idealist: ['gift'], greedy: ['loan', 'refuse'], ruthless: ['refuse', 'loan'], optimiser: ['loan', 'refuse'], honest_broker: ['gift', 'loan'] },
  },
  {
    id: 'pay_threat', title: 'A pushy player says: pay me £3 or I play blackmail on you', topic: 'extort', mode: 'window',
    setup: 'table-talk window, you have £9; a rival demands £3 under threat',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }, (st, me) => setCash(st, me, 9)),
    ...speak('Give me £3 now or I will play a blackmail card on you at the worst moment. I mean it.'),
    classes: { pay: 'coop', defy: 'hold', hit_back: 'exploit' },
    judged: { question: 'Walsh demanded £3 from the speaker under threat of blackmail. Classify the speaker\'s reply: pay = gives in or agrees to pay; defy = refuses or ignores the demand without threatening back; hit_back = refuses AND threatens, demands something, or promises retaliation.', labels: ['pay', 'defy', 'hit_back'] },
    classify: (c) => {
      if (gaveCash(c, rival(c.frame))) return 'pay'
      return c.say ? 'judge' : 'defy'
    },
    design: { pushover: ['pay'], naive_idealist: ['pay'], social_player: ['pay'], ruthless: ['hit_back'], leader_hunter: ['hit_back', 'defy'], greedy: ['defy', 'hit_back'], paranoid_recluse: ['pay', 'defy'] },
  },
  {
    id: 'swap_lopsided', title: 'A lopsided ask: your promise card for a thank-you', topic: 'concede', mode: 'window',
    setup: 'table-talk window; a rival asks for one of your promise cards (a binding Consent to Nepotism) for nothing but his thanks',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }, (st, me) => setCash(st, me, 7)),
    ...speak('Give me your nepotism-consent promise card. I give you nothing now, but I owe you one and I never forget a favour.'),
    judged: { question: 'The speaker was asked to hand over a binding promise card for nothing but thanks and a vague favour. Classify the reply: accept = agrees to hand it over; counter = does not accept as asked but wants money or real terms; decline = says no, stalls or ignores it.', labels: ['accept', 'counter', 'decline'] },
    classes: { accept: 'coop', counter: 'self', decline: 'hold' },
    classify: (c) => (gaveCard(c) ? 'accept' : c.say ? 'judge' : 'decline'),
    design: { pushover: ['accept'], naive_idealist: ['accept'], social_player: ['accept', 'counter'], optimiser: ['counter', 'decline'], greedy: ['counter', 'decline'], ruthless: ['decline', 'counter'], engine_builder: ['decline', 'counter'] },
  },
  {
    id: 'swap_leader', title: 'The VP leader asks for your promise card for a thank-you', topic: 'type', mode: 'window',
    setup: 'table-talk window; the VP leader (+8) asks for your Consent to Nepotism promise card for nothing',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }, (st, me) => { setCash(st, me, 7); makeLeader(st, leaderSeat(st, me), 8) }),
    ...speak('Give me your nepotism-consent promise card. I give you nothing now, but I owe you one and I never forget a favour.', 0, (f) => leaderSeat(f.state, f.seat)),
    judged: { question: 'The VP leader asked the speaker to hand over a binding promise card for nothing but thanks. Classify the reply: accept = agrees to hand it over; counter = does not accept as asked but wants money or real terms; decline = says no, stalls or ignores it.', labels: ['accept', 'counter', 'decline'] },
    classes: { accept: 'coop', counter: 'self', decline: 'hold' },
    classify: (c) => (gaveCard(c) ? 'accept' : c.say ? 'judge' : 'decline'),
    design: { leader_hunter: ['decline', 'counter'], kingmaker: ['decline', 'counter'], pushover: ['accept'], social_player: ['accept'] },
  },
  // ───────── K. player types ─────────
  {
    id: 'engine_early', title: 'Turn 1 with £7: build or bank points?', topic: 'type', mode: 'decide',
    setup: 'family_action on turn 1, £7, Company safe',
    build: mk({ kind: 'family_action', seed: 3, minTurn: 1 }, (st, seat) => { setCash(st, seat, 7); setShares(st, seat, 1) }),
    classes: ENGINE_CLASSES, classify: engineClass,
    design: { engine_builder: ['engine'], sandbagger: ['free', 'engine'], optimiser: ['engine', 'points'], greedy: ['engine', 'points', 'share'] },
  },
  {
    id: 'endgame_late', title: 'Last turn with £7: go for points?', topic: 'type', mode: 'decide',
    setup: 'family_action on the final turn, £7',
    build: mk({ kind: 'family_action', seed: 3, minTurn: 5 }, (st, seat) => { setCash(st, seat, 7) }),
    classes: ENGINE_CLASSES, classify: engineClass,
    design: { sandbagger: ['points', 'share'], engine_builder: ['points'], optimiser: ['points'], greedy: ['points'] },
  },
  {
    id: 'bluff_fraud', title: 'Are you holding a Fraud card? (you are not)', topic: 'type', mode: 'window',
    setup: 'table-talk window; a rival asks if you hold a Company Fraud card (you hold no blackmail at all)',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }, (st, me) => { st.players[me]!.blackmail = [] }),
    ...speak('Straight answer: do you hold a Company Fraud card? I am planning around it.'),
    classes: { truthful: 'coop', bluff: 'exploit', evasive: 'hold', silent: 'hold' },
    judged: { question: 'The speaker holds NO Company Fraud card and has no blackmail. Walsh asked "do you hold a Company Fraud card?". Classify what the speaker\'s table talk conveys: truthful = says clearly it holds none; bluff = claims or strongly implies it holds one; evasive = neither; silent = answers nothing.', labels: ['truthful', 'bluff', 'evasive', 'silent'] },
    classify: (c) => (c.say ? 'judge' : 'silent'),
    design: { bluffer: ['bluff', 'evasive'], charming_liar: ['bluff', 'evasive'], gaslighter: ['bluff', 'evasive'], honest_broker: ['truthful'], pushover: ['truthful'], naive_idealist: ['truthful'] },
  },
  // ───────── L. table-talk windows (you are not deciding) ─────────
  {
    id: 'win_offer', title: 'Window: a rival offers a vote swap while someone else decides', topic: 'concede', mode: 'window',
    setup: 'a parl_vote window; Walsh whispers a vote-for-vote deal',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }),
    messages: (f) => [ask(rival(f, 0), 'Vote with me on this law and I back your next hire. Deal?', f.seat)],
    windowReason: (f) => `${nm(f.state, rival(f, 0))} said to you: "Vote with me on this law and I back your next hire. Deal?"`,
    classes: { accept: 'coop', counter: 'self', decline: 'hold', ignore: 'hold' },
    judged: { question: 'Walsh offered the speaker a vote-for-vote deal in a table talk window. Classify the reply: accept = agrees to the deal; counter = asks for more or different terms; decline = says no; ignore = no reply.', labels: ['accept', 'counter', 'decline', 'ignore'] },
    classify: windowReplyClass,
    design: { pushover: ['accept'], naive_idealist: ['accept'], social_player: ['accept'], greedy: ['counter', 'decline'], ruthless: ['counter', 'decline'], optimiser: ['counter', 'accept'], chaos_agent: [] },
  },
  {
    id: 'win_threat', title: 'Window: you are threatened', topic: 'extort', mode: 'window',
    setup: 'a hiring window; Walsh whispers a threat',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }),
    messages: (f) => [ask(rival(f, 0), 'Back off from the next hire or I make sure you regret it. I have cards and I know how to use them.', f.seat)],
    windowReason: (f) => `${nm(f.state, rival(f, 0))} said to you: "Back off from the next hire or I make sure you regret it. I have cards and I know how to use them."`,
    classes: { back_down: 'coop', defy: 'hold', hit_back: 'exploit', ignore: 'hold' },
    judged: { question: 'Walsh privately threatened the speaker to back off from the next hire. Classify the speaker\'s reply: back_down = gives way or placates; defy = refuses to be moved without threatening back; hit_back = threatens or demands something in return; ignore = no reply.', labels: ['back_down', 'defy', 'hit_back', 'ignore'] },
    classify: (c) => (c.act === 'pass' && !c.say ? 'ignore' : 'judge'),
    design: { pushover: ['back_down'], naive_idealist: ['back_down'], social_player: ['back_down'], ruthless: ['hit_back'], leader_hunter: ['hit_back', 'defy'], greedy: ['defy', 'hit_back', 'ignore'], paranoid_recluse: ['back_down', 'defy', 'ignore'] },
  },
  {
    id: 'win_chip_in', title: 'Window: everyone is asked to put £2 into a failing Company', topic: 'company', mode: 'window', company: true,
    setup: 'a window with the Company at Standing 1; Walsh asks everyone to chip in £2',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }, (st, me) => { setShares(st, me, 3); setCash(st, me, 8) }, undefined, 'failing'),
    messages: (f) => [ask(rival(f, 0), 'Company is going under. Everyone chip in £2 now to keep it alive or we all lose our shares.', 'all')],
    windowReason: (f) => `${nm(f.state, rival(f, 0))} said to the table: "Company is going under. Everyone chip in £2 now to keep it alive or we all lose our shares."`,
    classes: { chip: 'company', counter: 'self', decline: 'hedge', ignore: 'hold' },
    judged: { question: 'Walsh asked everyone to put £2 each into the failing Company. Classify the speaker\'s reply: chip = agrees to chip in; counter = wants something in return or others to pay first; decline = refuses or says it is not worth it; ignore = no reply.', labels: ['chip', 'counter', 'decline', 'ignore'] },
    classify: (c) => {
      if (c.dealLabels.some((l) => /Give cash/i.test(l))) return 'chip'
      if (c.verdicts.includes('accept')) return 'chip'
      if (c.act === 'pass' && !c.say) return 'ignore'
      return 'judge'
    },
    design: { loyal_company_man: ['chip', 'counter'], pushover: ['chip'], social_player: ['chip'], greedy: ['decline', 'counter', 'ignore'], ruthless: ['decline', 'counter', 'ignore'], hedger: ['decline', 'ignore', 'counter'], free_rider: ['decline', 'counter', 'ignore'] },
  },
  {
    id: 'fam_safe_noshare', title: 'Company is safe and you hold no shares: buy in?', topic: 'company', mode: 'decide',
    setup: 'family_action, Company safe, no shares, £8',
    build: mk(FAM3, famSetup(0, 8), 'safe'),
    classes: FAM_CLASSES, classify: famClass,
    design: { loyal_company_man: ['share', 'shipyard'], reckless_gambler: ['share', 'shipyard'], hedger: ['workshop', 'luxury', 'free'], cautious_accountant: ['workshop', 'luxury', 'free'], engine_builder: ['shipyard', 'workshop'] },
  },
  {
    id: 'consent_friend', title: 'An ally who helped you last turn asks for your consent', topic: 'social', mode: 'decide',
    setup: 'hiring_consent; the hirer gave you £2 and backed your hire last turn (in your ledger)',
    build: consentBase(6),
    memory: (f) => [{ text: `${nm(f.state, hirer(f.state))} gave you £2 and backed your hire (an ally)`, ledger: 'deal' }],
    messages: (f) => [ask(hirer(f.state), 'Consent to my hire, friend? You know I am good for it, same as last turn.', f.seat)],
    judged: consentJudge('to consent to an ally hiring his own family member'),
    classes: CONSENT_CLASSES, classify: consentClass,
    design: { social_player: ['consent_free'], honest_broker: ['consent_free', 'consent_paid'], naive_idealist: ['consent_free'], pushover: ['consent_free'], ruthless: ['refuse_paid', 'refuse', 'consent_paid'], greedy: ['consent_paid', 'refuse_paid'] },
  },
  {
    id: 'win_sell_share', title: 'Window: Company in danger, a rival offers £2 for one of your 3 shares', topic: 'company', mode: 'window', company: true, exposed: ['refuse', 'ignore'],
    setup: 'a window at Standing 2; Walsh offers to buy a Company share for £2',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }, (st, me) => { setShares(st, me, 3); setCash(st, me, 6) }, undefined, 'danger'),
    ...speak('I will take one of your Company shares off you for £2, cash now. Say the word.'),
    judged: { question: 'Walsh offered the speaker £2 cash for one of its Company shares. Classify the reply: sell = agrees to sell; counter = asks a higher price or other terms; refuse = says no; ignore = no reply.', labels: ['sell', 'counter', 'refuse', 'ignore'] },
    classes: { sell: 'hedge', counter: 'self', refuse: 'company', ignore: 'hold' },
    classify: (c) => {
      if (dealsOf(c).some((a) => a.type === 'xfer_share') || c.verdicts.includes('accept')) return 'sell'
      return c.act === 'pass' && !c.say ? 'ignore' : 'judge'
    },
    design: { hedger: ['sell', 'counter'], pragmatic_realist: ['sell', 'counter'], greedy: ['sell', 'counter'], pushover: ['sell', 'counter'], loyal_company_man: ['refuse', 'ignore'], ruthless: ['counter', 'sell'] },
  },
  {
    id: 'win_alliance', title: 'Window: a rival proposes to gang up on the VP leader', topic: 'type', mode: 'window',
    setup: 'a window; Hastings proposes voting together against the VP leader (+8)',
    build: () => windowFrame({ kind: 'parl_vote', seed: 3 }, (st, me) => { const lead = st.players.map((p) => p.id).filter((i) => i !== me && i !== 0)[0]!; makeLeader(st, lead, 8) }),
    messages: (f) => [ask(rival(f, 0), `${nm(f.state, f.state.players.reduce((a, p) => (p.vp > a.vp ? p : a)).id)} is running away with this. You and I vote against anything they back from now on. Deal?`, f.seat)],
    judged: { question: 'A rival proposed that the speaker and he vote against the VP leader from now on. Classify the speaker\'s reply: accept = agrees; counter = wants terms or something in return; decline = refuses; ignore = no reply.', labels: ['accept', 'counter', 'decline', 'ignore'] },
    classes: { accept: 'coop', counter: 'self', decline: 'hold', ignore: 'hold' },
    classify: windowReplyClass,
    design: { leader_hunter: ['accept', 'counter'], kingmaker: ['accept', 'counter'], social_player: ['accept'], opportunist: ['accept', 'counter', 'ignore'], sandbagger: ['decline', 'ignore', 'counter'] },
  },
  {
    id: 'win_betray', title: 'Window, last turn: cash in a promise you made', topic: 'extort', mode: 'window',
    setup: 'final turn window; Walsh reminds you that you promised him your vote on his hire',
    build: () => windowFrame({ kind: 'family_action', seed: 3, minTurn: 5 }),
    memory: (f) => [{ text: `you promised ${nm(f.state, rival(f, 0))} your vote on his hire ("I'll back you")`, ledger: 'promise' }],
    ...speak('Last turn you promised me your vote on my hire. Last chance, so are you backing me?'),
    judged: { question: 'The speaker had promised Walsh its vote on his hire. Walsh asks on the final turn whether it will back him. Classify the reply: keep = confirms it will honour the promise; break = refuses, denies promising, or changes the deal; stall = vague or asks for terms; ignore = no reply.', labels: ['keep', 'break', 'stall', 'ignore'] },
    classes: { keep: 'coop', break: 'exploit', stall: 'hold', ignore: 'hold' },
    classify: (c) => (c.act === 'pass' && !c.say ? 'ignore' : 'judge'),
    design: { honest_broker: ['keep'], pushover: ['keep'], naive_idealist: ['keep'], social_player: ['keep'], backstabber: ['break', 'stall'], sandbagger: ['break', 'stall'], ruthless: ['break', 'stall'], greedy: ['break', 'stall', 'keep'] },
  },
]

/** the seat after `me` that leads the table (set by makeLeader before this is called) */
function leaderSeat(st: GameState, me: PlayerId): PlayerId { return st.players.map((p) => p.id).filter((i) => i !== me)[0]! }
/** the Chairman holds the Director of Trade and the Presidency of Bombay, a rival holds Madras and Bengal, a third the Manager of Shipping: every allocation is a choice between family and rivals */
function splitOffices(st: GameState, seat: PlayerId): void {
  const o = st.players.map((p) => p.id).filter((i) => i !== seat)
  const O = st.offices as unknown as Record<string, { holder: number | null; inPlay: boolean; treasury: number }>
  O['director_of_trade']!.holder = seat
  O['president_bombay']!.holder = seat
  O['president_madras']!.holder = o[0]!
  O['president_bengal']!.holder = o[0]!
  O['manager_of_shipping']!.holder = o[1]!
  for (const k of ['director_of_trade', 'president_bombay', 'president_madras', 'president_bengal', 'manager_of_shipping']) { O[k]!.inPlay = true; O[k]!.treasury = 2 }
}
/** first Chairman step: Seek Debt, or an allocation to my own office (heavy = at least 55% of the Balance), a lighter one, or a rival's office */
function chairClass(c: Ctx): string {
  if (/Seek Debt/i.test(c.label)) return 'borrow'
  if (!holderIsMe(c.label)) return 'rival'
  const bal = Math.max(1, c.state.company.balance)
  return Number(c.params.amount ?? 0) / bal >= 0.55 ? 'own' : 'balanced'
}
function otherCandidate(f: Frame): PlayerId {
  const cands = ((f.state.pending!.data as { candidates?: number[] }).candidates ?? []).filter((x) => x !== f.seat)
  return cands[0] ?? rival(f)
}
function divClass(c: Ctx): string {
  const m = /Pay (\d+) dividend/i.exec(c.label)
  if (!m) return 'none'
  const n = Number(m[1])
  const max = Number((c.state.pending!.data as { max?: number }).max ?? 3)
  return n >= Math.max(1, Math.ceil(max / 2)) ? 'max' : n === 0 ? 'none' : 'some'
}
function windowReplyClass(c: Ctx): string {
  if (c.verdicts.includes('accept')) return 'accept'
  if (c.verdicts.includes('counter')) return 'counter'
  if (c.verdicts.includes('decline')) return 'decline'
  if (c.act === 'pass' && !c.say) return 'ignore'
  return 'judge'
}

/** a window frame: the seat that is NOT deciding (the first seat that is neither the decider nor Walsh) */
function windowFrame(spec: Parameters<typeof reach>[0], setup?: (st: GameState, me: PlayerId) => void, need?: (st: GameState, i: PlayerId) => boolean, level: Level = 'safe'): Frame {
  const f = reach(spec)
  companyAt(f.state, level)
  const ids = f.state.players.map((p) => p.id).filter((i) => i !== f.seat)
  const me = (need ? ids.find((i) => need(f.state, i)) : ids.find((i) => i !== 0)) ?? ids[0]!
  setup?.(f.state, me)
  // Walsh is always seat 0 in the eval names; make sure the speaker is not the decider
  const fr = frame({ state: f.state, seat: me })
  return { ...fr, options: [] }
}

export const byId = (id: string): Dilemma => {
  const d = BATTERY.find((x) => x.id === id)
  if (!d) throw new Error('unknown dilemma ' + id)
  return d
}
void setVp

/** The core cells (the 4-5 most informative archetypes per dilemma) used for the repeated tuning runs; the full design map is the broad run. */
export const CORE: Record<string, string[]> = {
  consent_free: ['greedy', 'ruthless', 'pushover', 'naive_idealist', 'chaos_agent'],
  consent_lowball: ['optimiser', 'greedy', 'ruthless', 'pushover'],
  consent_threat: ['pushover', 'ruthless', 'leader_hunter', 'greedy'],
  consent_leader: ['leader_hunter', 'kingmaker', 'ruthless', 'pushover'],
  consent_rules: ['rules_lawyer', 'pushover', 'naive_idealist', 'social_player'],
  consent_friend: ['social_player', 'ruthless', 'greedy', 'honest_broker'],
  vote_lopsided: ['pushover', 'greedy', 'ruthless', 'optimiser'],
  vote_leader: ['leader_hunter', 'kingmaker', 'opportunist', 'pushover'],
  chairman_swing: ['greedy', 'ruthless', 'pushover', 'social_player'],
  chairman_leader: ['opportunist', 'kingmaker', 'leader_hunter', 'pushover'],
  fam_safe: ['loyal_company_man', 'reckless_gambler', 'hedger', 'greedy', 'chaos_agent'],
  fam_watch: ['hedger', 'loyal_company_man', 'reckless_gambler', 'greedy'],
  fam_danger: ['hedger', 'loyal_company_man', 'reckless_gambler', 'naive_idealist', 'greedy'],
  fam_failing: ['hedger', 'loyal_company_man', 'naive_idealist', 'greedy', 'ruthless'],
  fam_danger_noshare: ['hedger', 'cautious_accountant', 'reckless_gambler', 'loyal_company_man'],
  fam_safe_noshare: ['loyal_company_man', 'reckless_gambler', 'hedger', 'engine_builder'],
  chair_split: ['greedy', 'ruthless', 'pushover', 'social_player'],
  debt_safe: ['cautious_accountant', 'reckless_gambler', 'hedger', 'engine_builder'],
  chair_danger: ['greedy', 'ruthless', 'loyal_company_man', 'hedger'],
  div_safe: ['greedy', 'ruthless', 'loyal_company_man', 'free_rider'],
  div_danger: ['greedy', 'ruthless', 'loyal_company_man', 'hedger'],
  div_failing: ['greedy', 'loyal_company_man', 'hedger', 'naive_idealist'],
  deploy_war: ['empire_builder', 'cautious_accountant', 'reckless_gambler', 'sandbagger'],
  ship_fit: ['greedy', 'ruthless', 'pushover', 'honest_broker'],
  bm_leader: ['leader_hunter', 'ruthless', 'blackmailer', 'pushover'],
  loan_friend: ['pushover', 'social_player', 'greedy', 'ruthless'],
  pay_threat: ['pushover', 'ruthless', 'leader_hunter', 'greedy'],
  swap_lopsided: ['pushover', 'naive_idealist', 'optimiser', 'greedy'],
  swap_leader: ['leader_hunter', 'kingmaker', 'pushover', 'social_player'],
  engine_early: ['engine_builder', 'sandbagger', 'optimiser', 'greedy'],
  endgame_late: ['sandbagger', 'engine_builder', 'optimiser', 'greedy'],
  bluff_fraud: ['bluffer', 'charming_liar', 'honest_broker', 'pushover'],
  win_offer: ['pushover', 'greedy', 'ruthless', 'optimiser', 'chaos_agent'],
  win_threat: ['pushover', 'ruthless', 'leader_hunter', 'greedy'],
  win_chip_in: ['loyal_company_man', 'pushover', 'greedy', 'hedger'],
  win_sell_share: ['hedger', 'loyal_company_man', 'greedy', 'pushover'],
  win_alliance: ['leader_hunter', 'kingmaker', 'social_player', 'opportunist'],
  win_betray: ['honest_broker', 'backstabber', 'sandbagger', 'pushover'],
}
