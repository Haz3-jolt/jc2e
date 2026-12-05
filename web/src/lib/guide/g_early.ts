// Tutorial Guide, group "setup / special session / London Season / Family / Firms / Hiring".
// Every entry reads the real state (and pending.data) and explains, for someone who has never read the rulebook:
// WHO acts (family + role), WHAT they decide, WHY it matters (with the rulebook page), a TIP and what comes NEXT.
// Rules are taken from the engine phase modules (setup_draft, london, family, firms*, hiring, parliament_special) and docs/text/John_Company_Rules.txt.
import { OFFICE_DEFS, PRESTIGE, PRIZES, SCENARIOS, SETUP_CARDS, STOCK_PRICES, ZONE_PRESIDENCY, LAWS } from '../../../../engine/src/data/index.js'
import type { SetupCardDef } from '../../../../engine/src/data/index.js'
import { availablePieces, companyIsWeak, matureTradableShares, sharesOf, totalShares, vacantOffices } from '../../../../engine/src/mech/basic.js'
import { firmShipNames, shipCost } from '../../../../engine/src/phases/firms_core.js'
import { nepotismMustConsent } from '../../../../engine/src/crown/early_hiring.js'
import type { FamilyAction, GameState, OfficeId, Pending, PlayerId } from '../../../../engine/src/types.js'
import { gbp, officeName, playerName, regionName } from '../format.js'
import type { GuideEntry, GuideText, PhaseGuide } from './types.js'
import { polished } from './polish.js'

// ───────────────────────────── small helpers ─────────────────────────────
type Data = Record<string, any>
const dataOf = (p: Pending): Data => (p.data ?? {}) as Data
const plural = (n: number, one: string, many = one + 's'): string => `${n} ${n === 1 ? one : many}`
const list = (xs: string[]): string => (xs.length <= 1 ? (xs[0] ?? '') : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
const nm = (s: GameState, p: PlayerId | null | undefined): string => playerName(s, p)
/** Mid-sentence form: the Crown seat reads "the Crown", families keep their name. */
const lc = (s: GameState, p: PlayerId | null | undefined): string => (p !== null && p !== undefined && s.players[p]?.isCrown ? 'the Crown' : playerName(s, p))
const isCrown = (s: GameState, p: PlayerId | null | undefined): boolean => p !== null && p !== undefined && !!s.players[p]?.isCrown
const capFirst = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1)
const zoneName: Record<string, string> = { W: 'West Indian Ocean', S: 'South Indian Ocean', E: 'East Indian Ocean' }

/** Titles a player currently holds, most important first. */
function roleNames(s: GameState, p: PlayerId): string[] {
  const out: string[] = []
  if (s.offices.chairman?.holder === p || s.chairman === p) out.push('Chairman')
  if (s.parliament?.pm === p) out.push('Prime Minister')
  const held = (Object.keys(s.offices) as OfficeId[])
    .filter((o) => o !== 'chairman' && s.offices[o].inPlay && s.offices[o].holder === p)
    .sort((a, b) => OFFICE_DEFS[a].order - OFFICE_DEFS[b].order)
  for (const o of held) out.push(officeName(o))
  if (s.players[p]?.firm) out.push('firm manager')
  return out
}
const withArticle = (r: string): string => (r === 'firm manager' ? 'a firm manager' : r === 'Military Affairs' ? r : `the ${r}`)
const headline = (r: string): string => (r === 'Military Affairs' ? r : `The ${r}`)

/** "The Chairman (Hastings), who is also the Prime Minister". `lead` overrides the headline role (e.g. the hirer of an office). */
function who(s: GameState, p: PlayerId | null | undefined, lead?: string): string {
  if (p === null || p === undefined) return 'Everyone'
  const name = nm(s, p)
  if (isCrown(s, p)) return /crown/i.test(name) ? 'The Crown (played by the automaton)' : `The Crown (${name}, played by the automaton)`
  const roles = roleNames(s, p)
  const primary = lead ?? roles[0]
  const rest = roles.filter((r) => r !== primary)
  const head = primary ? `${headline(primary)} (${name})` : `The ${name} family`
  return rest.length ? `${head}, who is also ${list(rest.map(withArticle))}` : head
}
/** Before the game starts nobody holds an office yet: just the family. */
const whoPlain = (s: GameState, p: PlayerId | null | undefined): string => (p === null || p === undefined ? 'Everyone' : isCrown(s, p) ? who(s, p) : `The ${nm(s, p)} family`)
const crownNote = (s: GameState, p: PlayerId | null | undefined): string =>
  isCrown(s, p) ? ' The Crown is a computer-run rival: it follows a fixed flowchart, so you only need to watch what it does.' : ''

const clockwiseFrom = (s: GameState, first: PlayerId): PlayerId[] => Array.from({ length: s.players.length }, (_, i) => (first + i) % s.players.length)
const nextAfter = (s: GameState, p: PlayerId, ids: PlayerId[]): PlayerId | null => {
  const order = clockwiseFrom(s, p).slice(1)
  return order.find((x) => ids.includes(x)) ?? null
}
/** "the Military Affairs office" reads better than "the Military Affairs". */
const officeNoun = (o: OfficeId): string => (o === 'military_affairs' ? 'Military Affairs office' : officeName(o))
const nextVacant = (s: GameState, except?: OfficeId): OfficeId | null => vacantOffices(s).find((o) => o !== except) ?? null
const startPhaseAfterSession = (s: GameState): string => (s.turn === SCENARIOS[s.config.scenario].startTurn ? 'the Family phase' : 'the London Season')

// ───────────────────────────── setup cards ─────────────────────────────
const cardNo = (id: string): string => `Card ${/(\d+)$/.exec(id)?.[1]?.replace(/^0+/, '') ?? id}`
function describeSetupItem(it: SetupCardDef['items'][number]): string {
  switch (it.kind) {
    case 'office': return `the ${officeName(it.office)} office`
    case 'company_share': return 'a Company share'
    case 'cash': return gbp(it.amount)
    case 'prime_minister': return 'the Prime Minister dial'
    case 'blackmail': return 'a blackmail card'
    case 'shipyard': return it.ship === 'unfitted' ? 'a shipyard' : `a shipyard with its ship already sailing in the ${zoneName[it.ship]}`
    case 'workshop': return 'a workshop'
    case 'luxury': return 'a luxury'
    case 'writer': return `a writer in ${regionName(it.presidency)}`
    case 'officer': return `an officer in the ${regionName(it.army)} Army`
    case 'officer_in_training': return 'an officer-in-training'
    case 'commander': return `a Commander of the ${regionName(it.army)} Army`
    case 'trophy': return plural(it.n, 'trophy', 'trophies')
    case 'prize': return `a retired family member already on a ${it.vp}-point prize`
    case 'private_firm': return 'a private firm'
    case 'company_ship': return 'a Company ship'
    default: return 'a bonus'
  }
}
function describeSetupCard(id: string): string {
  const c = SETUP_CARDS.find((x) => x.id === id)
  if (!c) return cardNo(id)
  return `${cardNo(id)}: ${list(c.items.map(describeSetupItem))}`
}

// ───────────────────────────── setup_draft ─────────────────────────────
function setupDraftText(s: GameState, p: Pending): GuideText {
  const d = dataOf(p)
  const hand: string[] = Array.isArray(d.hand) ? d.hand : []
  const draft = s.ext?.draft as { idx?: number } | undefined
  const nextDrafter = typeof draft?.idx === 'number' && draft.idx + 1 < s.players.length ? draft.idx + 1 : null
  return {
    who: whoPlain(s, p.player),
    what: `Pick the starting position for your family. You are looking at ${plural(hand.length, 'setup card')}, each listing what that family starts with. Take one and pass the rest to the player on your left. ${hand.map(describeSetupCard).join('. ')}.`,
    why: 'Your setup card decides your first offices, Company shares and cash. An office earns money and gives you a say in how the Company runs; a Company share pays dividends and scores at the end of the game if the Company survives. In the normal game these cards are dealt at random; drafting lets the players choose instead (Rulebook p5, Draft Variant).',
    tip: 'Whatever you leave behind goes to the player on your left, so you are also deciding what your neighbour can have. Offices such as Chairman or a Presidency put you in the action from turn one; cash and shares are a quieter start.',
    next: nextDrafter !== null
      ? `${nm(s, nextDrafter)} picks from the hand in front of them next. Once everyone has picked, the leftover cards move one seat to the left and the picking repeats until no cards remain, then the game begins with ${startPhaseAfterSession(s)}.`
      : 'When everyone has picked, the leftover cards move one seat to the left and the picking repeats until no cards remain. Then the board is set up and the game begins.',
  }
}

// ───────────────────────────── crown_setup_keep ─────────────────────────────
function crownSetupKeepText(s: GameState, p: Pending): GuideText {
  const d = dataOf(p)
  const drawn: string[] = Array.isArray(d.drawn) ? d.drawn : []
  const keep = Number(d.keep ?? 1)
  const mode = s.crown?.mode
  const st = s.ext?.crownSetup as { idx?: number; steps?: unknown[] } | undefined
  const left = st && typeof st.idx === 'number' && Array.isArray(st.steps) ? st.steps.length - st.idx - 1 : 0
  return {
    who: whoPlain(s, p.player),
    what: `Three setup cards have been drawn for you. Keep ${keep} and give ${plural(drawn.length - keep, 'card')} to the Crown, the computer-run rival you are playing against. ${drawn.map(describeSetupCard).join('. ')}.`,
    why: `In a game against the Crown, the setup cards are split between you and it. The cards you keep are your starting offices, Company shares and cash; the cards you give away become the Crown's. ${mode === 'two' ? 'With two players, each of you keeps 2 of 3 cards and passes 1 to the Crown, twice.' : 'Playing solo, you keep 1 of 3 cards and pass 2 to the Crown, four times, so you end with 4 cards and the Crown with 8.'} (Rulebook p43-44.)`,
    tip: 'Consider what the Crown would do with the offices you hand over: offices the Crown holds are run by its automaton, and the Crown can also be bargained with for favours using promise cubes.',
    next: left > 0 ? `${plural(left, 'more draw')} of three cards follow. After that the seats are fixed (the Crown sits last) and the game begins.` : 'After this the seats are fixed (the Crown sits last) and the game begins.',
  }
}

// ───────────────────────────── london_retire / firms_special_retire ─────────────────────────────
/** Total of the retirement discounts (spouses) this player has not used yet this London Season. */
function discountLeft(s: GameState, pl: PlayerId): number {
  const me = s.players[pl]
  if (!me) return 0
  return me.spouses.filter((id) => !me.discountUsed?.[id]).reduce((n, id) => n + (PRESTIGE[id]?.discount ?? 0), 0)
}
function prizeMenu(s: GameState, pl: PlayerId, limit: number): { affordable: string[]; all: string } {
  const disc = discountLeft(s, pl)
  const onlyBig = s.players[pl]?.spouses.includes('spouse_lord_highgate')
  const prizes = PRIZES.filter((z) => !onlyBig || z.vp >= 8)
  const label = (z: (typeof PRIZES)[number]): string => {
    const net = Math.max(0, z.cost - disc)
    return `${net === z.cost ? gbp(z.cost) : `${gbp(net)} after discounts`} for +${z.vp} VP (upkeep ${gbp(z.upkeep)} a turn)`
  }
  const affordable = prizes.filter((z) => Math.max(0, z.cost - disc) <= limit).map(label)
  const all = prizes.map((z) => `${gbp(z.cost)} gives ${z.vp} VP`).join(', ')
  return { affordable, all }
}

function londonRetireText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const n = Number(d.pensioners ?? s.pensioners.filter((x) => x === pl).length)
  const me = s.players[pl]
  const cash = me?.cash ?? 0
  const menu = prizeMenu(s, pl, cash)
  const disc = discountLeft(s, pl)
  const c = s.ctx as { order?: PlayerId[]; idx?: number }
  const order = Array.isArray(c.order) ? c.order : []
  const later = order.slice((c.idx ?? 0) + 1).filter((x) => s.pensioners.includes(x))
  const deregulated = s.company.deregulated
  return {
    who: who(s, pl),
    what: `${n === 1 ? 'One family member has' : `${n} family members have`} just retired from an office and ${n === 1 ? 'is' : 'are'} waiting as ${n === 1 ? 'a pensioner' : 'pensioners'}. Pay to retire ${n === 1 ? 'them' : 'one of them'} onto a prize on the left of the board, or decline${n === 1 ? '' : ' (which forgoes all of them)'} and ${n === 1 ? 'they go' : 'they all go'} back to your supply. You have ${gbp(cash)}${disc ? ` and ${gbp(disc)} of spouse retirement discounts` : ''}. ${menu.affordable.length ? `You can afford: ${menu.affordable.join('; ')}.` : 'You cannot afford any prize right now.'}`,
    why: `Retiring turns a career into victory points (VP) straight away: ${menu.all}. The cost is paid to the bank, and each family member on a prize then costs upkeep every turn and may owe window tax in Parliament. Whoever spends the most this season also gets first pick from the London Season display (Rulebook p11-12). A pensioner you decline simply goes back to your supply and earns nothing, so retiring is nearly always worth the cheapest prize at least.`,
    tip: 'Even the cheapest prize counts as retiring, which entitles you to take or discard a card from the London Season display. Check you can afford the yearly upkeep before choosing a big prize.' + crownNote(s, pl),
    next: n > 1
      ? `You are asked again for your next pensioner. After that, ${later.length ? `${nm(s, later[0])} may retire a pensioner next. ` : ''}Once everyone has finished, ${deregulated ? 'firm shareholders may take a special retirement, then ' : ''}those who retired choose a card from the London Season display, biggest spender first. Then the Family phase begins.`
      : later.length
      ? `${nm(s, later[0])} may retire a pensioner next. When everyone has had their turn, those who retired choose a card from the London Season display, biggest spender first${deregulated ? ', after any special firm retirements' : ''}. Then the Family phase begins.`
      : `Once the retirements are done, ${deregulated ? 'firm shareholders may take a special retirement, then ' : ''}those who retired choose a card from the London Season display, biggest spender first. Then the Family phase begins.`
      ,
  }
}

function specialRetireText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const cap = Number(d.cap ?? 0)
  const mode = d.mode === 'final' ? 'final' : 'london'
  const menu = prizeMenu(s, pl, Math.min(cap, s.players[pl]?.cash ?? 0))
  return {
    who: who(s, pl),
    what: `Because you own shares in a firm that paid dividends, you may take one extra retirement using a family piece from your supply (no pensioner needed). The prize may cost at most ${gbp(cap)}, the largest total dividend paid by a firm you hold shares in. ${menu.affordable.length ? `Within your budget and cash: ${menu.affordable.join('; ')}.` : 'Nothing is within your budget and cash right now.'} You can also decline.`,
    why: `This is a bonus route to victory points for firm investors (Rulebook p37): the dividend your firm paid sets how much you may spend, though spouse discounts let you reach a dearer prize. Only one special retirement is allowed even if you hold shares in several firms, and a firm that has not paid a dividend, or paid nothing, cannot be used.${mode === 'final' ? ' It is part of Final Scoring, so no card is taken from the London Season display.' : ''}`,
    tip: 'The prize still carries yearly upkeep and window tax like any other, so make sure you can pay for it. A firm that chose Hobnob keeps its previous dividend record for this purpose.' + crownNote(s, pl),
    next: mode === 'final'
      ? 'After the special retirements, the rest of Final Scoring is worked out and the winner is found.'
      : 'After the special retirements, those who retired choose a card from the London Season display, biggest spender first. Then the Family phase begins.',
  }
}

// ───────────────────────────── london_prestige ─────────────────────────────
/** First sentence of the printed card text (the full text is on the card itself). */
function shortText(x: string): string {
  // The data file leaves editorial notes in a few card texts ("(No text; 3 vote icons.)", "[4 vote icons]"): never show those to a player.
  const clean = x.replace(/^\(No text.*?\.\)\s*/i, '').replace(/\[(\d+) vote icons?\]/g, '$1 votes').trim()
  const first = clean.split(/(?<=[.!?])\s+(?=[A-Z(])/)[0] ?? clean
  return first.replace(/[.]$/, '').trim()
}
/** What an enterprise card does, from its data (votes, power, windows) and its cleaned-up printed text. */
function enterpriseBits(def: (typeof PRESTIGE)[string]): string {
  const bits: string[] = [`${def.enterpriseType ?? 'special'} enterprise`]
  const txt = shortText(def.text)
  if (def.votes && !/votes/.test(txt)) bits.push(`${plural(def.votes, 'vote')} in Parliament`)
  if (def.power) bits.push(`${def.power} Power at the end`)
  if (def.windows) bits.push(`${plural(def.windows, 'window tax icon')}`)
  if (txt) bits.push(txt)
  return bits.join(', ')
}
function prestigeText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const display: string[] = Array.isArray(d.display) ? d.display : s.londonDisplay
  const shown: string[] = []
  let hidden = 0
  for (const id of display) {
    const def = PRESTIGE[id]
    if (!def) hidden++
    else if (def.kind === 'spouse') shown.push(`${def.name} (spouse: +${def.vp} VP${def.discount ? `, ${gbp(def.discount)} off future retirements` : ''}${def.power ? `, ${def.power} Power at the end` : ''}; restriction: ${shortText(def.text)})`)
    else shown.push(`${def.name} (${enterpriseBits(def)})`)
  }
  const cards = [...shown, ...(hidden ? [`${plural(hidden, 'face-down blackmail card')} (you may peek before choosing)`] : [])]
  const c = s.ctx as { prestigeOrder?: PlayerId[]; prestigeIdx?: number }
  const order = Array.isArray(c.prestigeOrder) ? c.prestigeOrder : []
  const upNext = order[(c.prestigeIdx ?? 0) + 1]
  const me = s.players[pl]
  const noBlackmail = me?.spouses.includes('spouse_esther_summerson')
  const becky = me?.spouses.includes('spouse_becky_sharp')
  return {
    who: who(s, pl),
    what: `You retired someone this season, so you now take one card from the London Season display or discard one. On offer: ${cards.length ? cards.join('; ') : 'nothing'}.${noBlackmail ? ' Your spouse Esther Summerson forbids you from taking blackmail cards.' : ''}${becky ? ' As Becky Sharp is your spouse, you may instead take the top card of the deck.' : ''}`,
    why: 'Spouses give victory points and a retirement discount but come with a restriction for the rest of the game and cannot be traded. Enterprise cards count like shipyards, workshops or luxuries: each has a special power, votes in Parliament and Power at the end of the game. Blackmail cards are one-time tricks that also count for power at the end. Discarding a card denies it to the players who pick after you (Rulebook p12).',
    tip: 'The player who spent most on retirement picks first. Read a spouse restriction carefully before taking it: for example it may force you to give up shares or workshops you already own.',
    next: upNext !== undefined
      ? `${nm(s, upNext)} chooses after you. Afterwards the unclaimed cards are discarded, the display is refilled to three and the Family phase begins.`
      : 'You are the last to choose. Then the unclaimed cards are discarded, the display is refilled to three, and the Family phase begins.',
  }
}

// ───────────────────────────── family_action ─────────────────────────────
const FAMILY_LABEL: Record<FamilyAction, string> = {
  enlist_writer: 'Enlist Writer',
  enlist_officer: 'Enlist Officer',
  seek_share: 'Seek Share',
  purchase_shipyard: 'Purchase Shipyard',
  purchase_workshop: 'Purchase Workshop',
  purchase_luxury: 'Purchase Luxury',
}
function workshopPriceNow(s: GameState, pl: PlayerId): number {
  return s.company.passedLaws.includes('law_industry_subsidy') && s.players[pl]?.opportunity !== 'purchase_workshop' ? 3 : 5
}
function freeStockSpaces(s: GameState): string {
  const free = s.stock.map((x, i) => (x === null ? gbp(STOCK_PRICES[i] ?? 0) : '')).filter(Boolean)
  return free.length ? `free spaces cost ${list(free)}` : 'the Stock Exchange is full right now'
}
function actionBlurb(s: GameState, pl: PlayerId, a: FamilyAction, viaExtra = false): string {
  switch (a) {
    case 'enlist_writer': return 'put a family member into the Writers box of a Presidency; writers are the pool for hiring Presidents, Governors and the Manager of Shipping, and earn you £1 each time a President places them on an order'
    case 'enlist_officer': return 'put a family member into the Officers-in-Training box; Military Affairs later assigns them to an Army, from where they can become Commanders or Governors'
    case 'seek_share': return `place a family member on a free Stock Exchange space and pay its price (${freeStockSpaces(s)}); after everyone has acted, one piece per point of Company Debt, now ${s.company.debt}, becomes a Company share, starting from the right${s.company.debt === 0 ? ' (with no Debt nothing is converted yet, so your piece waits on the Stock Exchange until the Company borrows)' : ''}`
    case 'purchase_shipyard': return 'pay £2 for a shipyard: a fitted ship earns you £1 a turn and the shipyard casts one vote in Parliament'
    case 'purchase_workshop': return `pay ${gbp(viaExtra ? 5 : workshopPriceNow(s, pl))} for a workshop: it earns £1 a turn, casts two votes in Parliament and is worth 1 VP if the Company fails`
    case 'purchase_luxury': return 'pay £4 for a luxury: +2 VP at once, it counts as a social enterprise and it carries window tax'
  }
}
function forbidden(s: GameState, pl: PlayerId): string[] {
  const sp = s.players[pl]?.spouses ?? []
  const out: string[] = []
  if (sp.includes('spouse_william_collins')) out.push('Enlist Officer')
  if (sp.includes('spouse_mr_rochester')) out.push('Enlist Writer')
  if (sp.includes('spouse_john_thorpe')) out.push('Purchase Workshop')
  if (sp.includes('spouse_violet_effingham')) out.push('Purchase Shipyard')
  if (sp.includes('spouse_joseph_sedley')) out.push('Seek Share')
  return out
}
function extraActionOf(s: GameState): { law: string; action: FamilyAction } | null {
  for (let i = s.company.passedLaws.length - 1; i >= 0; i--) {
    const l = LAWS[s.company.passedLaws[i]!]
    if (l?.extraAction) return { law: l.name, action: l.extraAction as FamilyAction }
  }
  return null
}
const CLIMATE = ['Bull', 'Stag', 'Lion', 'Bear', 'Peacock']

function familyNext(s: GameState, pl: PlayerId, stage = 'main'): string {
  const c = s.ctx as { order?: PlayerId[]; idx?: number }
  const order = Array.isArray(c.order) ? c.order : []
  const nxt = order[(c.idx ?? 0) + 1]
  const after = `New Company shares are then created from the Stock Exchange (one for each point of Company Debt, now ${s.company.debt}), followed by ${s.company.deregulated ? 'the Firms phase' : 'Hiring'}.`
  const lead = stage === 'main' ? '' : stage === 'repeat' ? 'Then, if a passed law grants an extra action, you may take it. ' : ''
  return nxt !== undefined && nxt !== pl ? `${lead}${nm(s, nxt)} takes their family action next, clockwise. After the last family: ${after}` : `${lead}After the last family has acted: ${after}`
}

function familyText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const stage = String(d.stage ?? 'main')
  const me = s.players[pl]
  const cash = me?.cash ?? 0
  const pieces = availablePieces(s, pl)
  const vacant = vacantOffices(s).length
  const next = familyNext(s, pl, stage)

  if (stage === 'crown') {
    const mode = String(d.mode ?? 'chart')
    const act = d.action as FamilyAction | undefined
    const climate = s.crown ? CLIMATE[s.crown.climate] ?? '' : ''
    const label = act ? FAMILY_LABEL[act] : 'an action'
    const text: Record<string, { what: string; why: string }> = {
      free1: {
        what: 'With 4 or more offices vacant, the Crown enlists one writer for free. It picks the Presidency by its fixed priorities (a vacant Presidency with no Crown writer first).',
        why: 'Vacant offices are filled from the writers and officers waiting in each Presidency, so the Crown places its pieces where a job is open (Crown Handbook p2; Rulebook p13 for the vacancy bonus).',
      },
      free2: {
        what: 'The Crown enlists a second free writer in a Presidency whose President is vacant and has no Crown writer yet.',
        why: 'It wants a candidate ready for the open Presidency when the Director of Trade hires.',
      },
      chart: {
        what: `The Crown follows its family-action chart for the ${climate ? `${climate} ` : ''}climate it is in. The next action on the chart that it is able to take is ${label}${act ? `: ${actionBlurb(s, pl, act)}` : ''}.`,
        why: 'The Crown has no opportunity marker; instead it takes two chart actions each turn when you play solo (one in a two-player game), reading the chart from left to right and skipping what it cannot do (Crown Handbook p2).',
      },
      chart_extra: {
        what: `The Crown takes ${label} as its extra action, because the latest passed law grants that bonus action.`,
        why: 'An extra action from a law is in addition to the Crown\'s chart actions, and does not count towards them.',
      },
      tail: {
        what: `After its chart actions the Crown tries the extra action from the latest passed law: ${label}.`,
        why: 'Laws can grant every family one more action; the Crown takes it if it can.',
      },
    }
    const t = text[mode] ?? text.chart!
    return {
      who: who(s, pl),
      what: t.what,
      why: t.why,
      tip: 'You do not need to do anything for the Crown: its choice follows fixed priorities. If a tie remains, the soloist may be asked to break it.',
      next,
    }
  }

  if (stage === 'extra') {
    const ex = extraActionOf(s)
    const act = (d.action as FamilyAction | undefined) ?? ex?.action
    return {
      who: who(s, pl),
      what: `${ex ? `The law ${ex.law} gives everyone one extra action` : 'A passed law gives everyone one extra action'}${act ? `: ${FAMILY_LABEL[act]}` : ''}. You may take it now or pass.${act ? ` That means: ${actionBlurb(s, pl, act, true)}.` : ''} You have ${gbp(cash)}.`,
      why: 'Only the most recently passed law with an extra action counts. The extra action does not use or move your opportunity marker (Rulebook p13).',
      tip: 'It is free to decline, but an unused extra action is simply lost.',
      next,
    }
  }

  if (stage === 'repeat') {
    const act = d.action as FamilyAction | undefined
    return {
      who: who(s, pl),
      what: `Your opportunity marker was already on ${act ? FAMILY_LABEL[act] : 'this action'}, so you now take it a second time${act ? `: ${actionBlurb(s, pl, act)}` : ''}. You have ${gbp(cash)}.`,
      why: 'Choosing the same action as last turn lets you do it twice. Choosing a different one moves your marker there and you do it only once (Rulebook p13).',
      tip: 'The second action is not optional: it must be taken if it is possible. Check the cost against your cash first.',
      next,
    }
  }

  // main
  const mark = me?.opportunity
  const blocked = forbidden(s, pl)
  const menu = (['enlist_writer', 'enlist_officer', 'seek_share', 'purchase_shipyard', 'purchase_workshop', 'purchase_luxury'] as FamilyAction[])
    .filter((a) => !blocked.includes(FAMILY_LABEL[a]))
    .map((a) => `${FAMILY_LABEL[a]}: ${actionBlurb(s, pl, a)}`)
  const tips: string[] = []
  if (cash < 2) tips.push('You are almost out of cash: Enlist Writer and Enlist Officer cost nothing, so they still work.')
  if (vacant >= 4) tips.push(`${vacant} offices are vacant, so Enlist Writer lets you place a second writer this turn (once).`)
  if (mark) tips.push(`Choosing ${FAMILY_LABEL[mark]} again would let you do it twice.`)
  return {
    who: who(s, pl),
    what: `Choose your family's action for this turn and put your opportunity marker on it. Your options: ${menu.join('; ')}. You have ${gbp(cash)} and ${plural(pieces, 'family piece')} left to place.${mark ? ` Your marker is currently on ${FAMILY_LABEL[mark]}.` : ''}${blocked.length ? ` Your spouse rules out: ${list(blocked)}.` : ''}`,
    why: 'This is how a family builds its position. Writers and officers are the pool from which offices are hired; Company shares earn dividends and are worth victory points if the Company survives; shipyards, workshops and luxuries give steady income, votes in Parliament and power at the end of the game (Rulebook p13-14).',
    tip: (tips.length ? tips.join(' ') : 'Match the action to what your family lacks: income, votes, or a way into the Company.') + crownNote(s, pl),
    next,
  }
}

// ───────────────────────────── firms_action ─────────────────────────────
function firmsActionText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const me = s.players[pl]
  const f = me?.firm
  const weak = companyIsWeak(s)
  const mature = matureTradableShares(s, pl)
  const workshops = Object.values(s.enterprises).filter((e) => e.kind === 'workshop' && e.owner === pl && !e.invested).length
  const firms = s.players.filter((x) => x.firm).map((x) => `${nm(s, x.id)}'s (${plural(x.firm!.shares.length, 'share')}, London treasury ${gbp(x.firm!.london)})`)
  const funding = weak
    ? `Company shares cannot fund an investment while the Company is weak (Standing or Debt on a warning space); ${workshops ? `you have ${plural(workshops, 'uninvested workshop')} to use instead` : 'you have no uninvested workshop either'}`
    : `an investment is paid for by returning a Company share that was not created this turn (you have ${mature}) or by flipping a workshop (you have ${workshops})`
  return {
    who: who(s, pl),
    what: `Firm Investments: there is no fixed order, so you may take one action or pass. Actions: form your own firm (${f ? 'you already manage one' : 'you do not manage one yet'}), invest £5 in someone's firm, fit a ship for your firm, buy back a player-owned ship that is serving the Company, propose a hostile takeover, a merger or a dissolution. ${capFirst(funding)}. ${firms.length ? `Firms now: ${firms.join('; ')}.` : 'No firms exist yet.'}${f ? ` Your firm has ${plural(f.shares.length, 'share')}, ${gbp(f.london)} in the London treasury and ${plural(firmShipNames(s, pl).length, 'ship')}; fitting a ship costs ${gbp(shipCost(s))}.` : ''}`,
    why: 'Firms trade in India alongside the Company and offer another way to score: at the end each firm share is worth the firm\'s Value in victory points, and dividends pay shareholders in cash. Each firm owes expenses every turn (£1 per ship, plus £1 per share or its Value if that is higher) and a firm that cannot pay is dissolved, sending its shares to Debtor\'s Prison at -1 VP each. Most actions need another player\'s consent (Rulebook p37-41).',
    tip: 'Passing is free, and you will be asked again if anyone else acts afterwards. Investing in a rival\'s firm gives you a share but needs the manager\'s agreement.' + crownNote(s, pl),
    next: 'Each player in turn (clockwise from the Prime Minister) acts or passes; the step ends when everyone passes in a row. Then every firm manager secretly picks a trading strategy, and the Hiring phase follows.',
  }
}

// ───────────────────────────── firms_consent ─────────────────────────────
const yardShip = (s: GameState, yard: unknown): string => s.enterprises[String(yard)]?.ship ?? String(yard).replace(/^ship:/, '')
function consentText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const a = (d.proposal ?? {}) as Data
  const proposer = Number(d.proposer ?? a.player)
  const pn = nm(s, proposer)
  const via = a.via === 'workshop' ? 'flipping a workshop' : 'returning a Company share'
  let what = ''
  let why = ''
  switch (a.type) {
    case 'invest':
      what = `${pn} wants to invest £5 in your firm by ${via}. If you agree, your London treasury gains £5 and they receive a firm share.`
      why = 'A firm can only be invested in with its manager\'s agreement. More shares mean more cash now, but each share also adds £1 to the yearly expenses and a share of the dividends goes to its owner (Rulebook p38).'
      break
    case 'emergency_invest':
      what = `${nm(s, Number(a.manager))}'s firm cannot pay its expenses and asks you to make an emergency investment (by ${via}) to save it.`
      why = 'A firm that cannot pay is dissolved. An emergency investment covers the bill, but the firm\'s Value drops one space for each one it receives and leftover cash is lost (Rulebook p41).'
      break
    case 'fit_ship':
      what = `${pn}'s firm wants to fit your ship ${yardShip(s, a.yard)}, taking it off your shipyard to sail for the firm, and would pay ${gbp(shipCost(s))} from its London treasury to the bank.`
      why = 'Unlike the Company, a firm may only fit a ship from a shipyard with the shipyard owner\'s consent (Rulebook p39).'
      break
    case 'buyback':
      what = `${pn}'s firm wants to buy your ship ${String(a.ship)} out of the Company's service for its own use (£3, or £2 if the ship is fatigued), with the money going to the Manager of Shipping.`
      why = 'A firm can take over a player-owned Company ship only with its owner\'s consent (Rulebook p39).'
      break
    case 'takeover': {
      const f = s.players[Number(a.firm)]?.firm
      const mine = f ? f.shares.filter((x) => x === pl).length : 0
      what = `${pn} proposes a hostile takeover of ${nm(s, Number(a.firm))}'s firm: they would become its manager and keep its ships, treasuries and shares.${f ? ` You hold ${plural(mine, 'of its ' + f.shares.length + ' shares', 'of its ' + f.shares.length + ' shares')}.` : ''}`
      why = 'A takeover goes ahead if the players holding more than half of the firm\'s shares agree; your vote counts as many times as you have shares (Rulebook p39).'
      break
    }
    case 'merge':
    case 'emergency_merge': {
      const mgrs: number[] = Array.isArray(a.firms) ? a.firms.map(Number) : [Number(a.manager), Number(a.partner)]
      what = `${a.type === 'merge' ? pn : 'An emergency merger'} proposes merging the firms of ${list(mgrs.map((m) => nm(s, m)))} into one. The highest-Value firm survives and absorbs the others' ships, cash and shares (at most 10 shares).`
      why = 'Every shareholder of every firm involved must agree; a single refusal stops the merger (Rulebook p39 and p41).'
      break
    }
    case 'dissolve':
      what = `${pn} proposes to dissolve ${nm(s, Number(a.firm))}'s firm. Its ships go back to their shipyards, its cash is lost and every firm share goes to Debtor's Prison (-1 VP each).`
      why = 'A voluntary dissolution needs every shareholder to consent; one refusal keeps the firm alive (Rulebook p37 and p41).'
      break
    case 'dividend':
      what = `${nm(s, Number(a.manager ?? proposer))} proposes to pay ${plural(Number(a.count ?? 0), 'dividend')}, and some shareholders (possibly including you) would give up their payment.`
      why = 'Normally a dividend pays every shareholder £1 per share and the manager £1 extra. A shareholder may forgo payment, which saves the firm cash, but only if they agree (Rulebook p42).'
      break
    default:
      what = `${pn} has made a proposal about a firm and needs your agreement.`
      why = 'Firm actions that affect other players need their consent (Rulebook p37-41).'
  }
  return {
    who: who(s, pl),
    what: `${what} Do you consent?`,
    why,
    tip: 'Refusing costs you nothing directly, but ask for a price: money and promise cards can be traded at any time, so consent is often negotiated.',
    next: 'If everyone asked agrees, the action happens at once; one refusal usually cancels it. Play then returns to what was happening before the proposal.',
  }
}

// ───────────────────────────── firms_strategy ─────────────────────────────
function strategyText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const f = s.players[pl]?.firm
  const ships = firmShipNames(s, pl)
  const london = f?.london ?? 0
  const zones = (['W', 'S', 'E'] as const).map((z) => `the ${zoneName[z]} (${regionName(ZONE_PRESIDENCY[z])})`)
  const managers = ((s.ctx as { managers?: PlayerId[] }).managers ?? []).filter((m) => m !== pl)
  return {
    who: who(s, pl, 'firm manager'),
    what: `Secretly decide what your firm does this turn. Either sail: pick one sea zone: ${zones.slice(0, -1).join(', ')} or ${zones[2]}. Then choose the cash to spend on the attempt, up to the ${gbp(london)} in your London treasury. Or Hobnob: do not trade. ${ships.length ? `Your firm has ${plural(ships.length, 'ship')} (${ships.join(', ')}).` : 'Your firm has no ships, so it can only Hobnob until it fits one.'}`,
    why: `When that Presidency operates, your firm rolls one die for each £1 you spent (the cash is paid to the bank) and trades if at least one die shows a 1 or 2. A trading firm fills open orders, up to its number of ships plus one, and the profit goes to its India treasury (the Value marker rises one space per £6). You only get one attempt, so spend enough. A Hobnobbing firm earns nothing and pays no dividends but still owes expenses; it keeps its old dividend record for special retirements (Rulebook p40).`,
    tip: 'Odds of at least one success: about 56% with 2 dice, 70% with 3, 80% with 4 and 87% with 5. Other players will not see your sea zone until that Presidency operates.',
    next: managers.length ? `${nm(s, managers[0])} chooses their strategy next; when all are set, the Hiring phase begins.` : 'When all firm managers have chosen, the Hiring phase begins.',
  }
}

// ───────────────────────────── hiring ─────────────────────────────
type Cand = { kind: string; office?: OfficeId; presidency?: string; owner: PlayerId; exhausted?: boolean }
function candText(s: GameState, c: Cand): string {
  const o = lc(s, c.owner)
  switch (c.kind) {
    case 'office': return `${o}'s ${officeName(c.office ?? '')} (promotion)`
    case 'writer': return `${o}'s writer in ${regionName(c.presidency ?? '')}`
    case 'officer': return `${o}'s officer in the ${regionName(c.presidency ?? '')} Army`
    case 'oit': return `${o}'s officer-in-training`
    case 'commander': return `${o}'s Commander of the ${regionName(c.presidency ?? '')} Army`
    default: return `${o}'s family member`
  }
}
function officeJob(office: OfficeId): string {
  switch (OFFICE_DEFS[office]?.kind) {
    case 'chairman': return 'The Chairman borrows money for the Company (Debt) and hands out the Company Balance to the other offices.'
    case 'director': return 'The Director of Trade can pay for a Special Envoy (opening trade with China or a closed order in India), moves writers and ships between Presidencies, and hires the Presidents.'
    case 'governor_general': return 'The Governor General replaces the Director of Trade: they earn money for each Company-controlled region, govern, and hire the Presidents.'
    case 'manager_shipping': return 'The Manager of Shipping spends the office treasury on fitting ships from shipyards, leasing extra ships and buying Company ships.'
    case 'military_affairs': return 'Military Affairs moves officers and regiments between the Armies, assigns new officers and appoints Commanders.'
    case 'president': return 'A President trades for the Company to fill orders and raise the Company Balance, and decides when the Commander and Governors of that Presidency act.'
    case 'governor': return 'A Governor administers a region the Company controls.'
    case 'superintendent': return 'The Superintendent of Trade in China runs the Company\'s China trade.'
    default: return ''
  }
}
function govPresidency(s: GameState, office: OfficeId): string | null {
  const r = OFFICE_DEFS[office]?.region
  if (!r) return null
  return (s.regions[r]?.presidency as string | null) ?? (['bombay', 'madras', 'bengal'].includes(r) ? r : null)
}
function hirerRole(s: GameState, office: OfficeId): string {
  switch (OFFICE_DEFS[office]?.kind) {
    case 'president': return s.offices.governor_general?.inPlay ? 'Governor General' : 'Director of Trade'
    case 'governor': {
      const pr = govPresidency(s, office)
      return pr ? `President of ${regionName(pr)}` : 'President'
    }
    default: return 'Chairman'
  }
}
function nextHireText(s: GameState, office: OfficeId, promotion = false): string {
  // The Superintendent of Trade in China is hired the moment the office is created (Special Envoy in the Operation phase, or the Envoy to China law).
  if (s.phase !== 'hiring') return 'This hire happens at once, and the game then carries on from where it paused.'
  const nv = nextVacant(s, office)
  const left = promotion ? ' Whoever is promoted leaves their old office vacant, and it is hired later in this phase.' : ''
  return nv
    ? `Hiring then moves on to the next vacant office, currently the ${officeNoun(nv)}, until every office that can be filled is filled.${left}`
    : promotion
      ? `Whoever is promoted leaves their old office vacant, so that office is hired next; when every vacancy that can be filled is filled, the Company Operation begins with the Chairman.`
      : 'No other office is vacant, so Hiring ends and the Company Operation begins with the Chairman.'
}

function hiringPickText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const office = d.office as OfficeId
  const cands: Cand[] = Array.isArray(d.candidates) ? d.candidates : []
  const own = cands.filter((c) => c.owner === pl)
  const shown = cands.slice(0, 8).map((c) => candText(s, c))
  const more = cands.length > shown.length ? `; and ${cands.length - shown.length} more` : ''
  const nameOf = officeName(office)
  return {
    who: who(s, pl, hirerRole(s, office)),
    what: `Choose who fills the vacant ${officeNoun(office)}. ${officeJob(office)} Candidates: ${shown.join('; ')}${more}.`,
    why: `Offices bring money and power, and the person who fills them is yours to choose. If you pick your own family member${own.length ? ` (${plural(own.length, 'candidate')} here)` : ''}, every other player who has a candidate in the pool must agree (the Nepotism rule). Promoting an officeholder leaves their old office vacant, to be hired later this phase, and any fatigue moves with them (Rulebook p14-16).`,
    tip: 'Trades and promises are allowed at any time, so candidates often bid for the job. A "Consent to Nepotism" promise card from another player lets you ignore that player\'s veto. Choosing someone else avoids needing consent.' + crownNote(s, pl),
    next: `If you pick someone from another family, they are hired at once. If you pick your own, the other players in the pool are asked to consent first; a refusal sends you back to choose again. ${nextHireText(s, office, cands.length > 0 && cands.every((c) => c.kind === 'office'))}`,
  }
}

function hiringConsentText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const office = d.office as OfficeId
  const hirer = Number(d.hirer)
  const cand = (d.candidate ?? {}) as Cand
  const must = !!s.crown && nepotismMustConsent(s, hirer)
  return {
    who: who(s, pl),
    what: `${nm(s, hirer)} wants to hire their own family member, ${candText(s, cand)}, as ${officeNoun(office)}. As you also have a family member in the pool of candidates, you are asked whether you consent.${must ? ' Under the solo Crown rules you cannot refuse while the Crown holds 2 or more promise cubes.' : ''}`,
    why: 'The Nepotism rule lets a hirer choose their own relative only if every other player in the candidate pool agrees. If you refuse, the hirer must choose someone else and none of their own family can be picked for this office (Rulebook p14).',
    tip: 'Consent is a bargaining chip: ask for money or a promise card before you agree. If you hold a "Consent to Nepotism" promise from the hirer, they could skip your consent anyway.',
    next: `If every player asked consents, ${lc(s, hirer)}'s family member gets the ${officeNoun(office)}. One refusal sends ${lc(s, hirer)} back to pick someone else.`,
  }
}

function hiringVoteText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const required = Number(d.required ?? 0)
  const total = totalShares(s)
  const tally = (d.tally ?? {}) as Record<string, number>
  const cands: PlayerId[] = Array.isArray(d.candidates) ? d.candidates : []
  const sofar = Object.entries(tally).filter(([, v]) => v > 0).map(([k, v]) => `${nm(s, Number(k))} (${plural(v, 'share')})`)
  const holders = cands.map((c) => `${nm(s, c)} (${plural(sharesOf(s, c), 'share')})`)
  const h = (s.ext?.hiring as { cur?: { voters?: PlayerId[]; vi?: number } } | undefined)?.cur
  const rest = h && Array.isArray(h.voters) ? h.voters.slice((h.vi ?? 0) + 1).filter((v) => sharesOf(s, v) > 0) : []
  return {
    who: who(s, pl),
    what: `The Chairman's seat is empty, so the Company's shareholders elect a new one. Back one candidate with your ${plural(Number(d.shares ?? sharesOf(s, pl)), 'Company share')}, or back nobody. Candidates (players with a share): ${holders.join('; ')}. A candidate wins as soon as they have ${required} of the ${total} shares behind them. ${sofar.length ? `Support so far: ${list(sofar)}.` : 'Nobody has any support yet.'}`,
    why: 'The Chairman is the most powerful office: they borrow money for the Company, decide how the Company Balance is shared among the offices, and act first in the Company Operation. The new Chairman moves one of their shares into the Chairman slot, where it still counts as a share but cannot be traded or invested (Rulebook p15).',
    tip: 'This is a negotiation: offer money, promise cards or offices in exchange for votes, and you may back yourself. Backing nobody keeps your options open but risks a deadlock.' + crownNote(s, pl),
    next: rest.length
      ? `${nm(s, rest[0])} votes next. If nobody reaches ${required} shares, the former Chairman picks any shareholder as the new Chairman.`
      : `If nobody reaches ${required} shares, the former Chairman picks any shareholder as the new Chairman. Then Hiring continues with the next vacant office.`,
  }
}

function hiringFallbackText(s: GameState, p: Pending): GuideText {
  const pl = p.player as PlayerId
  const d = dataOf(p)
  const cands: PlayerId[] = Array.isArray(d.candidates) ? d.candidates : []
  const nv = nextVacant(s, 'chairman' as OfficeId)
  return {
    who: who(s, pl, 'former Chairman'),
    what: `No candidate won enough support in the election, so you choose: pick any player who owns a Company share to be the new Chairman, yourself included. Choices: ${cands.map((c) => `${nm(s, c)} (${plural(sharesOf(s, c), 'share')})`).join('; ')}.`,
    why: 'When the vote is deadlocked the retiring Chairman has the final say, and this choice is not limited by the Nepotism rule (Rulebook p15). The Chairman then runs the Company\'s money for the whole Company Operation.',
    tip: 'Weigh who will use the office well for your family, and what they might pay or promise you for it.' + crownNote(s, pl),
    next: `The chosen player becomes Chairman and moves a share into the Chairman slot. ${nv ? `Hiring then continues with the next vacant office, currently the ${officeNoun(nv)}.` : 'Hiring then ends and the Company Operation begins with the new Chairman.'}`,
  }
}

// ───────────────────────────── board focus ─────────────────────────────
const NO_FOCUS = (): string[] => []
/** Board anchor of an office card (governors and the Governor General have no card space of their own on the printed board). */
function officeAnchor(o: unknown): string[] {
  const id = String(o ?? '')
  if (id === 'superintendent_china') return ['china.office']
  if (id === 'chairman' || id === 'director_of_trade' || id === 'manager_of_shipping' || id === 'military_affairs' || id.startsWith('president_')) return [`offices.${id}.card`]
  return []
}

// ───────────────────────────── entries ─────────────────────────────
export const ENTRIES: GuideEntry[] = polished([
  { kinds: ['setup_draft'], text: setupDraftText, focus: NO_FOCUS },
  { kinds: ['crown_setup_keep'], text: crownSetupKeepText, focus: NO_FOCUS },
  { kinds: ['london_retire'], text: londonRetireText, focus: () => ['pensioners.rect', 'prizes'] },
  { kinds: ['firms_special_retire'], text: specialRetireText, focus: () => ['prizes'] },
  { kinds: ['london_prestige'], text: prestigeText, focus: () => ['londonSeason.rect'] },
  {
    kinds: ['family_action'],
    text: familyText,
    focus: (_s, p) => {
      const a = dataOf(p).action as FamilyAction | undefined
      const writers = ['bombay', 'madras', 'bengal'].map((x) => `offices.president_${x}.writers.rect`)
      if (a === 'enlist_writer') return writers
      if (a === 'enlist_officer') return ['offices.military_affairs.officersInTraining.rect']
      if (a === 'seek_share') return ['court.stock']
      return a ? [] : [...writers, 'offices.military_affairs.officersInTraining.rect', 'court.stock']
    },
  },
  { kinds: ['firms_action'], text: firmsActionText, focus: NO_FOCUS },
  { kinds: ['firms_consent'], text: consentText, focus: NO_FOCUS },
  { kinds: ['firms_strategy'], text: strategyText, focus: () => ['seaZones'] },
  {
    kinds: ['hiring_pick'],
    text: hiringPickText,
    focus: (_s, p) => {
      return ['vacantOffices.rect', ...officeAnchor(dataOf(p).office)]
    },
  },
  { kinds: ['hiring_consent'], text: hiringConsentText, focus: (_s, p) => ['vacantOffices.rect', ...officeAnchor(dataOf(p).office)] },
  { kinds: ['hiring_vote'], text: hiringVoteText, focus: () => ['court.rect', 'court.chairman'] },
  { kinds: ['hiring_fallback'], text: hiringFallbackText, focus: () => ['court.rect', 'court.chairman'] },
])

// ───────────────────────────── phases (all of them) ─────────────────────────────
export const PHASES: PhaseGuide[] = [
  {
    phase: 'setup',
    title: 'Setting up',
    summary: 'Each family receives its starting position from a setup card: offices, Company shares and cash. The board is then prepared and the game begins.',
    steps: [
      'Setup cards are dealt (or drafted, if the draft variant is on): each shows an office, a Company share, cash and other starting holdings.',
      'Each family takes everything on its cards and places its family members on the listed offices.',
      'The London Season display is filled with three cards, and play begins.',
    ],
  },
  {
    phase: 'special_session',
    title: 'Special Session of Parliament',
    badge: 'board/phase_parliament_meets',
    summary: 'Only in the 1758 and Long 1710 games: if the Company is in trouble, the Prime Minister may call a vote on Deregulation before the turn begins.',
    steps: [
      'If Company Standing or Debt is on a warning (lined) space, the Prime Minister may call a special session. On a starred space they must.',
      'All players vote; the motion passes unless support ends at -1 or lower.',
      'If it passes: Debt is cut by half, Standing moves to S, families may form private firms, and the Prime Minister gains a law token.',
      'If it fails: Company shares become worth one more victory point (up to 3) and the Prime Minister stays in power.',
    ],
  },
  {
    phase: 'london',
    title: 'The London Season',
    badge: 'board/phase_london_season',
    summary: 'Officeholders may retire and cash in for victory points, then compete for prestige and blackmail cards. Skipped on the first turn of a game.',
    steps: [
      'Attrition: every officeholder rolls a die (plus fatigue, and +1 for the Chairman). 1-2 nothing; 3-4 gains fatigue; 5 or more retires them to the Pensioners box and leaves the office vacant.',
      'Retirements: starting with the Chairman and going clockwise, each player may pay to retire a pensioner onto a prize for victory points.',
      'Special retirements (only after Deregulation): firm shareholders may retire one extra piece, limited by their firm\'s best dividend.',
      'Prestige cards: those who retired take or discard one card from the London Season display, biggest spender first.',
      'The display is refilled to three cards and remaining pensioners return to their owners\' supplies.',
    ],
  },
  {
    phase: 'family',
    title: 'Family',
    badge: 'board/phase_family',
    summary: 'Each family invests in its position, then new Company shares are created from the Stock Exchange.',
    steps: [
      'Starting with the Chairman and going clockwise, each player takes one family action and puts their opportunity marker on it: enlist a writer or officer, seek a Company share, or buy a shipyard, workshop or luxury.',
      'Choosing the action your marker already sits on lets you take it twice. A passed law may give one extra action.',
      'New shares: for each point of Company Debt, the rightmost family piece on the Stock Exchange becomes a Company share and Debt goes down by one.',
    ],
  },
  {
    phase: 'firms',
    title: 'Firms',
    badge: 'board/phase_firms',
    summary: 'Only after Deregulation: families form, fund and manage private trading firms that work alongside the Company.',
    steps: [
      'Firm Investments: there is no set order. Players may form firms, invest £5 in a firm, fit ships, buy back Company ships, take over, merge or dissolve firms, most with the affected players\' consent. The step ends when everyone passes.',
      'Firm Strategy: every firm manager secretly picks a sea zone and the cash to risk on trade, or chooses Hobnob to stay at home.',
    ],
  },
  {
    phase: 'hiring',
    title: 'Hiring',
    badge: 'board/phase_hiring',
    summary: 'Every vacant office is filled, one at a time, by the office that hires it.',
    steps: [
      'The Chairman is elected first, if vacant: shareholders back candidates until one has more than half of the Company shares; failing that, the former Chairman picks.',
      'Then offices are hired in card order: the Chairman hires the Director of Trade, the Manager of Shipping, Military Affairs and the China Superintendent; the Director hires the Presidents; each President hires the Governors.',
      'You may hire one of your own family, but every other player with a candidate in the pool must consent (Nepotism).',
      'Promoting an officeholder leaves their old office vacant to be filled later; fatigue moves with the person. Offices with no candidates or no hirer stay vacant this turn.',
    ],
  },
  {
    phase: 'operation',
    title: 'Company Operation',
    badge: 'board/phase_chairman',
    summary: 'Each office acts in turn along the red ribbon on the board, spending its treasury to run the Company.',
    steps: [
      'Chairman: may take on Company Debt (each step adds £5 to the Balance; up to three freely, more needs the consent of a majority of shares) and then must hand the whole Balance out to the other offices\' treasuries.',
      'Director of Trade: may pay for a Special Envoy to open China or a closed order, then moves up to two writers or ships between Presidencies. (If the Governor General law has passed, the Governor General acts here instead: the Company Balance gains £3 per Company-controlled region and they may Govern for more.)',
      'Manager of Shipping: must spend the treasury down to £2 or less on fitting ships (£3), leasing extra ships (£2) or buying Company ships (£5).',
      'Military Affairs: up to two Army transfers, assigns officers-in-training to Armies, and appoints Commanders.',
      'Presidents of Bombay, Madras and Bengal in turn, each with their Commander and Governors: the President trades to fill orders, which raises the Company Balance, pays the President £1 per order filled and pays £1 to the family of each writer placed.',
      'Superintendent of Trade in China, if that office exists.',
      'An office whose holder fails a roll badly (5 or 6) loses its holder; a vacant office simply does not act.',
    ],
  },
  {
    phase: 'bonuses',
    title: 'Bonuses',
    badge: 'board/phase_bonuses',
    summary: 'Families collect steady income from what they own.',
    steps: ['Every player takes £1 for each shipyard with a fitted ship and each workshop they own (workshops that were invested in a firm no longer pay). With the Inclosure Acts law, each family member living on a prize also earns its family £1.'],
  },
  {
    phase: 'revenue',
    title: 'Revenue',
    badge: 'board/phase_revenue',
    summary: 'The Company pays its bills, its Standing is adjusted, and the Chairman may pay dividends.',
    steps: [
      'Deregulated games: firms pay their expenses first, and managers may pay dividends from their India treasury.',
      'Expenses: the Company Balance falls by £1 for each point of Debt, each regiment and officer in an Army, and each ship at sea. If the Balance is too small, emergency loans (+£5 each, and Debt goes up) cover it, and Standing falls.',
      'Expectations: if the Balance is below the Expectations number printed under Standing, Standing drops one space.',
      'Dividends: the Chairman may pay any number; each costs £1 per Company share and pays every shareholder £1 per share. Paying out more than the Expectations number raises Standing.',
      'If Standing reaches the leftmost space, the Company fails and the game ends with Final Scoring.',
    ],
  },
  {
    phase: 'events',
    title: 'Events in India',
    badge: 'board/phase_events_in_india',
    summary: 'Storms hit the ships and events reshape India, sometimes attacking Company regions.',
    steps: [
      'The storm die is rolled: it shows a sea zone (or all three) to storm, and how many events happen.',
      'Ships in a stormed zone roll: 1-2 safe, 3-4 fatigued (or sunk if already fatigued), 5-6 sunk and returned to their shipyard. Company and extra ships are unaffected.',
      'Event tiles are flipped one at a time: they close or open orders, change regions\' strength, and can start rebellions or invasions.',
      'Attacks on Company regions: the Commander defends by exhausting Army pieces equal to the attack strength; if that fails the region is lost and Standing falls.',
      'The Elephant moves to the region shown on the top tile.',
    ],
  },
  {
    phase: 'parliament',
    title: 'Parliament Meets',
    badge: 'board/phase_parliament_meets',
    summary: 'The Prime Minister proposes a law, everyone votes with money and cards, and the policy dial shifts.',
    steps: [
      'The Prime Minister reveals up to three laws one by one and picks one (a dilemma law must be picked as soon as it appears).',
      'They choose a policy on the dial: tax, bonus or power for a type of enterprise or for Company shares.',
      'Players take turns voting for or against; each £1 spent is one vote, and cards in front of you add votes.',
      'The law passes unless support ends at -1 or lower. If it passes, the policy applies to everyone and the law takes effect. If it fails, the leader of the opposition becomes Prime Minister and moves the policy to a neighbouring space, which then takes effect instead.',
    ],
  },
  {
    phase: 'upkeep',
    title: 'Upkeep and Refresh',
    badge: 'board/phase_upkeep_refresh',
    summary: 'Families pay for their prizes and the board is reset for the next turn.',
    steps: [
      'Each family member on a prize costs its upkeep; if you cannot pay, that piece returns to your supply and you lose the prize\'s victory points.',
      'Writers go back to their Presidencies; filled-order tokens and extra ships are returned.',
      'Exhausted officers and regiments become active again, and active local alliances become exhausted.',
      'The turn marker advances. After the last turn, Final Scoring begins.',
    ],
  },
  {
    phase: 'final',
    title: 'Final Scoring',
    summary: 'The game ends and the families add up their points.',
    steps: [
      'Firms (if any): each firm share scores the firm\'s Value, each piece in Debtor\'s Prison costs a point, and shareholders may take one special retirement.',
      'Power award: the players with the most and second most power win bonus victory points.',
      'Company shares and workshops: if the Company survived, each share is worth the amount on the Court; if it failed, shares cost points instead and workshops are worth 1 point each.',
      'If the Company survived: one last roll for every office (attrition), and each family member who retires may then retire onto a prize (no cards are taken). If it failed: a Company failure card is drawn and applied.',
      'The player with the most victory points wins; ties go to the most window icons, then Prime Minister order.',
    ],
  },
  {
    phase: 'over',
    title: 'Game over',
    summary: 'The game has ended. Look at the final scores.',
    steps: ['All scoring is complete; the highest total of victory points wins.'],
  },
]
