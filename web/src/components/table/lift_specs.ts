// Which printed card a decision is about, and how it is held (LiftedCard.tsx). Owner direction 2026-12-05: whenever something comes into play,
// pick its card up off the table and decide with it in hand. 'hold' decisions are a short choice made with the card held over the dimmed table;
// 'aside' decisions are played on the board (trade, deploy, govern...), so the acting office's card is held at the side while you play.
import { OFFICE_DEFS } from '../../../../engine/src/data/index.js'
import { sharesOf } from '../../../../engine/src/mech/basic.js'
import type { Action, GameState, OfficeId, Pending, PlayerId } from '../../../../engine/src/types.js'
import { assignFamilies } from '../../lib/families.js'
import { cardName, officeName, regionName } from '../../lib/format.js'
import { cardKind, cardTitle } from '../../lib/cardfaces.js'
import { cardUrl } from '../../lib/assets.js'

export interface LiftCard { id: string; back?: string; office?: OfficeId; faceDown?: boolean }
export type Visual = { piece: PlayerId } | { strip: PlayerId } | { card: string }
/** group: consecutive choices sharing it are one line, the group's name followed by each choice's short word (vote counts, say). quiet: the lesser word of a pair (Discard). */
export interface LiftChoice { label: string; sub?: string; idx: number; to?: PlayerId | null; visual?: Visual; card?: number; group?: string; short?: string; quiet?: boolean }
/** A Parliament vote set as a tally (owner round T3: choose the side, set the number of votes, add your cards). template: an option per side to copy the action from. */
export interface VoteTally { support: number; cost: number; cash: number; sides: ('for' | 'against')[]; cards: { id: string; votes: number }[]; template: Partial<Record<'for' | 'against', number>>; abstain: number }
export interface LiftSpec { mode: 'hold' | 'aside'; cards: LiftCard[]; title: string; sub?: string; choices: LiftChoice[]; vote?: VoteTally }

type O = Action & Record<string, unknown>
const office = (o: OfficeId): LiftCard => ({ id: `office_${o}`, back: `back_office_${o}`, office: o })
const card = (id: string): LiftCard => ({ id })
/** A blackmail card in the London display lies face down: it comes up on its back and you turn it over to look (only you see it). */
const displayCard = (id: string): LiftCard => (cardKind(id) === 'blackmail' ? { id, back: 'back_blackmail', faceDown: true } : { id })
const who = (s: GameState, id: PlayerId) => assignFamilies(s)[id]?.name ?? s.players[id]?.name ?? 'Player'
const exists = (id: string) => cardUrl(id) !== null
const idx = (opts: O[], f: (o: O) => boolean) => opts.findIndex(f)
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
const lawOf = (s: GameState): string | null => (s.parliament as unknown as { current?: { lawId?: string } | null }).current?.lawId ?? null

type Cand =
  | { kind: 'office'; office: OfficeId; owner: PlayerId }
  | { kind: 'writer'; presidency: string; owner: PlayerId }
  | { kind: 'officer'; presidency: string; owner: PlayerId; exhausted?: boolean }
  | { kind: 'oit'; owner: PlayerId }
  | { kind: 'commander'; presidency: string; owner: PlayerId }

export function officeBlurb(o: OfficeId): string {
  switch (OFFICE_DEFS[o]?.kind) {
    case 'chairman': return 'Runs the Company’s purse: borrows, and hands the Balance to the other offices.'
    case 'director': return 'Opens trade abroad and moves writers and ships between the Presidencies.'
    case 'manager_shipping': return 'Fits the Company’s ships and leases more so the Presidents can trade.'
    case 'military_affairs': return 'Moves officers and regiments between the armies and names the commanders.'
    case 'president': return 'Trades for the Company in this Presidency and pays the writers on its orders.'
    case 'governor': return 'Governs a Company region for its income and keeps order there.'
    case 'superintendent': return 'Runs the China trade for the Company.'
    case 'governor_general': return 'The one supreme Governor, in place of the Director and the regional Governors.'
    default: return ''
  }
}
function candLine(s: GameState, c: Cand): { title: string; sub: string } {
  const f = who(s, c.owner)
  switch (c.kind) {
    case 'office': return { title: `${f}’s ${officeName(c.office)}`, sub: `Promoted. ${officeName(c.office)} falls vacant and is hired later this phase.` }
    case 'writer': return { title: `${f}’s writer in ${regionName(c.presidency)}`, sub: 'Promoted from the writers’ desk.' }
    case 'officer': return { title: `${f}’s officer, ${regionName(c.presidency)} army`, sub: c.exhausted ? 'Exhausted from the field.' : 'Promoted from the army.' }
    case 'commander': return { title: `${f}’s Commander, ${regionName(c.presidency)} army`, sub: 'Leaves the army without a commander.' }
    case 'oit': return { title: `${f}’s officer in training`, sub: 'Promoted straight from training.' }
  }
}
const yesNo = (opts: O[], key: string, yes: [string, string?, (PlayerId | null)?], no: [string, string?, (PlayerId | null)?]): LiftChoice[] => {
  const y = idx(opts, (o) => o[key] === true), n = idx(opts, (o) => o[key] === false)
  return [
    ...(y >= 0 ? [{ label: yes[0], sub: yes[1], idx: y, to: yes[2] }] : []),
    ...(n >= 0 ? [{ label: no[0], sub: no[1], idx: n, to: no[2] }] : []),
  ]
}

/** The office whose card is in hand while it acts on the board. */
function actingOffice(s: GameState, p: Pending): OfficeId | null {
  const d = (p.data ?? {}) as Record<string, unknown>
  const k = p.kind
  if (k.startsWith('ops_chairman')) return 'chairman'
  if (k.startsWith('ops_director')) return 'director_of_trade'
  if (k.startsWith('ops_gg')) return 'governor_general'
  if (k.startsWith('ops_military')) return 'military_affairs'
  if (k.startsWith('ops_shipping')) return 'manager_of_shipping'
  if (k.startsWith('ops_china')) return 'superintendent_china'
  if (k.startsWith('pres_admin') && typeof d.region === 'string' && OFFICE_DEFS[`governor_${d.region}` as OfficeId] && s.offices[`governor_${d.region}` as OfficeId]?.inPlay) return `governor_${d.region}` as OfficeId
  if (k.startsWith('pres_') && typeof d.pres === 'string') return `president_${d.pres}` as OfficeId
  return null
}

export function liftSpec(s: GameState, p: Pending, options: Action[]): LiftSpec | null {
  const opts = options as O[]
  const d = (p.data ?? {}) as Record<string, any>
  const me = p.player as PlayerId
  switch (p.kind) {
    // ── hiring (round T2) ──
    case 'hiring_pick': {
      const o = d.office as OfficeId
      const cands = (d.candidates as Cand[]) ?? []
      const others = cands.some((c) => c.owner !== me)
      return {
        mode: 'hold', cards: [office(o)], title: `Hire the ${officeName(o)}`, sub: officeBlurb(o),
        choices: cands.map((c) => {
          const line = candLine(s, c)
          return { label: line.title, sub: c.owner === me && others ? 'Your own family: the others must consent.' : line.sub, idx: idx(opts, (x) => x.type === 'hiring_pick' && JSON.stringify(x.candidate) === JSON.stringify(c)), to: c.owner, visual: c.kind === 'office' ? { card: `office_${c.office}` } : { piece: c.owner } }
        }),
      }
    }
    case 'hiring_consent': {
      const o = d.office as OfficeId, hirer = d.hirer as PlayerId
      return {
        mode: 'hold', cards: [office(o)], title: `${who(s, hirer)} would hire their own`, sub: `${candLine(s, d.candidate as Cand).title} as ${officeName(o)}. Do you consent?`,
        choices: yesNo(opts, 'consent', ['Consent', `The card goes to the ${who(s, hirer)} family.`, hirer], ['Refuse', `${who(s, hirer)} must choose someone else.`, null]),
      }
    }
    case 'hiring_vote':
    case 'hiring_fallback': {
      const vote = p.kind === 'hiring_vote'
      const req = (d.required as number) ?? 0, shares = (d.shares as number) ?? 0, tally = (d.tally as Record<string, number>) ?? {}
      const nobody = idx(opts, (o) => o.type === 'hiring_vote' && (o.candidate === null || o.candidate === undefined))
      return {
        mode: 'hold', cards: [office('chairman')], title: vote ? 'Elect the Chairman' : 'Name the new Chairman',
        sub: vote ? `A candidate needs ${req} shares of support. You give ${shares} to one of them.` : 'Nobody won a majority, so as the former Chairman you choose.',
        choices: [
          ...((d.candidates as PlayerId[]) ?? []).map((c) => {
            const t = tally[String(c)] ?? 0, wins = vote && t + shares >= req
            return { label: c === me ? 'Yourself' : who(s, c), sub: vote ? `${t} of ${req} so far${wins ? ', your support elects them' : ''}` : `${sharesOf(s, c)} shares, £${s.players[c]!.cash}`, idx: idx(opts, (o) => o.candidate === c), to: vote && !wins ? null : c, visual: { strip: c } as Visual }
          }),
          ...(nobody >= 0 ? [{ label: 'Support nobody', idx: nobody, to: null }] : []),
        ],
      }
    }
    // ── Parliament ──
    case 'parl_law': {
      const rev = (d.revealed as string[]) ?? []
      const draw = idx(opts, (o) => o.type === 'parl_draw')
      return {
        mode: 'hold', cards: rev.map(card), title: 'Choose the law for Parliament', sub: 'As Prime Minister you put one law to the vote, or draw another.',
        choices: [
          ...opts.flatMap((o, i): LiftChoice[] => (o.type === 'parl_select' ? [{ label: 'Put to a vote', sub: cardName(String(o.law)), idx: i, card: rev.indexOf(String(o.law)) }] : [])),
          ...(draw >= 0 ? [{ label: 'Draw another law', sub: 'Turn the next law up from the deck.', idx: draw }] : []),
        ],
      }
    }
    case 'parl_old_ideas': {
      const c = (d.candidates as string[]) ?? []
      return { mode: 'hold', cards: c.map(card), title: 'Old Ideas Made New', sub: 'Bring one law back from the discard pile.', choices: opts.map((o, i) => ({ label: 'Bring it back', idx: i, card: c.indexOf(String(o.law)) })) }
    }
    case 'parl_vote': {
      const law = (d.law as string) ?? lawOf(s) ?? ''
      const sides = ((d.sides as string[]) ?? ['for', 'against']).filter((x): x is 'for' | 'against' => x === 'for' || x === 'against')
      const template: VoteTally['template'] = {}
      for (const sd of sides) { const i = idx(opts, (o) => o.side === sd && (o.onBehalf === null || o.onBehalf === undefined) && !o.bonus); if (i >= 0) template[sd] = i }
      // the unusual votes (on another player's behalf, the Crown's bonus votes) stay as plain lines under the tally
      const extra = opts.flatMap((o, i): LiftChoice[] => {
        if (o.side === 'none' || !((o.onBehalf !== null && o.onBehalf !== undefined) || o.bonus)) return []
        const cv = new Map(((d.cards as { id: string; votes: number }[]) ?? []).map((c) => [c.id, c.votes]))
        const n = (o.cash as number) / ((d.cost as number) || 1) + ((o.cards as string[]) ?? []).reduce((a, c) => a + (cv.get(c) ?? 1), 0)
        return [{ label: o.onBehalf !== null && o.onBehalf !== undefined ? `Against, on ${who(s, o.onBehalf as PlayerId)}’s behalf` : `${o.side === 'for' ? 'For' : 'Against'} with the Crown's votes`, sub: `${n} vote${n === 1 ? '' : 's'}${o.cash ? `, £${o.cash as number}` : ''}`, idx: i }]
      })
      return {
        mode: 'hold', cards: [card(law)], title: `Vote on ${cardName(law)}`, sub: `Support stands at ${signed(d.support as number)}. The law passes at 0 or more.`,
        choices: extra,
        vote: { support: (d.support as number) ?? 0, cost: (d.cost as number) || 1, cash: (d.cash as number) ?? s.players[me]!.cash, sides, cards: ((d.cards as { id: string; votes: number }[]) ?? []).map((c) => ({ id: c.id, votes: c.votes })), template, abstain: idx(opts, (o) => o.side === 'none') },
      }
    }
    case 'parl_special_call':
      return { mode: 'hold', cards: [card('law_deregulation')], title: 'A special session on Deregulation?', sub: 'As Prime Minister you may call Parliament to vote on Deregulation now.', choices: yesNo(opts, 'call', ['Call the session'], ['Not now']) }
    case 'parl_boc': {
      const o = d.office as OfficeId
      return { mode: 'hold', cards: [card('law_board_of_control'), office(o)], title: 'The Board of Control', sub: `Remove ${who(s, d.holder as PlayerId)} as ${officeName(o)}?`, choices: yesNo(opts, 'remove', ['Remove them', 'The office falls vacant.', null], ['Leave them in office']) }
    }
    case 'parl_impeach_pick':
      return {
        mode: 'hold', cards: [card('law_public_demands_impeachment')], title: 'Public Demands Impeachment', sub: 'Pick the officeholder Parliament will impeach.',
        choices: opts.map((o, i) => { const of = o.office as OfficeId; const h = s.offices[of]?.holder; return { label: officeName(of), sub: h !== null && h !== undefined ? `Held by ${who(s, h)}` : undefined, idx: i, visual: { card: `office_${of}` } } }),
      }
    case 'parl_coalition': {
      const law = lawOf(s) ?? ''
      return { mode: 'hold', cards: law ? [card(law)] : [], title: `${who(s, d.voter as PlayerId)} asks to vote for you`, sub: `They would cast votes against ${cardName(law)} on your behalf.`, choices: yesNo(opts, 'consent', ['Consent'], ['Refuse']) }
    }
    case 'parl_continue': {
      const law = lawOf(s) ?? ''
      return { mode: 'hold', cards: law ? [card(law)] : [], title: 'Another round of voting?', sub: `Support for ${cardName(law)} stands at ${d.support as number}.`, choices: yesNo(opts, 'again', ['Another round'], ['Resolve the vote']) }
    }
    case 'parl_mo_appoint':
    case 'ops_military_commander': {
      const mo = p.kind === 'parl_mo_appoint'
      return {
        mode: 'hold', cards: [mo ? card('law_military_oversight') : office('military_affairs')], title: `Commander of the Army of ${regionName(String(d.army))}`, sub: 'Choose who takes command from its officers.',
        choices: opts.map((o, i) => ({ label: who(s, o.who as PlayerId), idx: i, to: o.who as PlayerId, visual: { strip: o.who as PlayerId } })),
      }
    }
    case 'parl_mo_consent':
      return { mode: 'hold', cards: [card('law_military_oversight')], title: 'The Prime Minister would appoint their own', sub: 'They want their own officer as Commander. Do you consent?', choices: yesNo(opts, 'consent', ['Consent'], ['Refuse']) }
    case 'parl_mo_demote':
      return { mode: 'hold', cards: [card('law_military_oversight')], title: 'Military Oversight', sub: 'You may demote one Commander.', choices: opts.map((o, i) => ({ label: o.army ? `Demote the Commander of ${regionName(String(o.army))}` : 'Demote nobody', idx: i })) }
    case 'econ_royal_protection':
      return {
        mode: 'hold', cards: [card('law_royal_protection')], title: 'Royal Protection', sub: `The Company is £${d.shortfall as number} short and would take ${d.loans as number} emergency loan${d.loans === 1 ? '' : 's'}.`,
        choices: opts.map((o, i) => (o.type === 'discard_royal_protection' ? { label: 'Discard Royal Protection', sub: 'No loans are taken; the law leaves play.', idx: i } : { label: 'Take the loans', sub: 'Royal Protection stays in force.', idx: i })),
      }
    // ── London, blackmail, setup ──
    case 'london_prestige': {
      const disp = (d.display as string[]) ?? []
      return { mode: 'hold', cards: disp.map(displayCard), title: 'The London Season', sub: 'Take one card from the display, or discard one.', choices: opts.map((o, i) => ({ label: o.type === 'take_prestige' ? 'Take' : 'Discard', quiet: o.type !== 'take_prestige', idx: i, card: o.index as number, to: o.type === 'take_prestige' ? me : undefined })) }
    }
    case 'cards_fraud_offer':
      return { mode: 'hold', cards: [card('bm_company_fraud')], title: 'Play Company Fraud?', sub: 'At the start of the Revenue phase.', choices: opts.map((o, i) => ({ label: o.type === 'play_fraud' ? 'Play it' : 'Keep it', idx: i, to: o.type === 'play_fraud' ? undefined : me })) }
    case 'cards_reroll_offer':
      return { mode: 'hold', cards: [card(String(d.card))], title: `Play ${cardName(String(d.card))}?`, sub: `${who(s, d.actor as PlayerId)} would have to reroll.`, choices: opts.map((o, i) => ({ label: o.type === 'play_reroll' ? 'Play it' : 'Keep it', idx: i, to: o.type === 'play_reroll' ? undefined : me })) }
    case 'cards_scandal_take':
      return {
        mode: 'hold', cards: [card(String(d.card))], title: cardName(String(d.card)), sub: 'Play it now on an officeholder, or keep it.',
        choices: opts.map((o, i) => (o.type === 'keep_card' ? { label: 'Keep it', sub: 'It stays face down in your hand.', idx: i, to: me } : { label: `Play it on the ${officeName(String(o.office))}`, idx: i, visual: { card: `office_${String(o.office)}` } })),
      }
    case 'cards_cancel_offer':
      return { mode: 'hold', cards: [card(String(d.id)), card('bm_man_on_the_inside')], title: `Cancel ${cardName(String(d.id))}?`, sub: `${who(s, d.player as PlayerId)} played it. Man on the Inside can cancel it.`, choices: yesNo(opts, 'cancel', ['Cancel it'], ['Let it stand']) }
    case 'crown_setup_keep':
    case 'setup_draft': {
      const keep = p.kind === 'crown_setup_keep'
      const ids = ((keep ? d.drawn : d.hand) as string[]) ?? []
      return {
        mode: 'hold', cards: ids.map(card), title: keep ? 'Keep one starting position' : 'Draft a starting position', sub: keep ? 'The others go to the Crown.' : 'Then pass the rest to your left.',
        choices: opts.map((o, i) => { const c = keep ? (o.keep as string[])[0]! : String(o.card); return { label: keep ? 'Keep' : 'Draft', idx: i, card: ids.indexOf(c), to: me } }),
      }
    }
    // ── short office choices, card held ──
    case 'ops_chairman_consent':
      return { mode: 'hold', cards: [office('chairman')], title: 'The Chairman would borrow again', sub: `Company Debt would rise past ${d.debt as number}. As a shareholder you may refuse.`, choices: opts.map((o, i) => ({ label: o.type === 'consent' ? 'Consent' : 'Refuse', idx: i })) }
    case 'ops_china_action':
      return { mode: 'hold', cards: [office('superintendent_china')], title: 'Trade in China?', sub: `With ${d.ships as number} ship${d.ships === 1 ? '' : 's'} in the China sea. Once a turn.`, choices: opts.map((o, i) => ({ label: o.type === 'trade' ? 'Trade in China' : 'Pass', idx: i })) }
  }
  const o = actingOffice(s, p)
  if (o && s.offices[o]) return { mode: 'aside', cards: [office(o)], title: officeName(o), choices: [] }
  return null
}
