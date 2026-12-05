// The Guide's first-use glossary: short rulebook definitions of the game's jargon, and the lightweight markup that ties them to the guide texts.
// Texts may carry `{{term:Standing}}` or `{{term:Standing|the Company's reputation}}` (id, optional display text); on top of that `glossify` finds the
// plain spellings of unambiguous terms ("Standing", "Company share", "Presidency" ...) so the long content files need no edits. Only the FIRST
// occurrence of a term in a card is marked (the caller passes one `seen` set per render). Definitions: docs/text/John_Company_Rules.txt.

/** What small picture a definition shows: real printed art from the manifest, or one of the wooden pieces drawn by TablePieces. */
export type TermIcon =
  | { art: string; h?: number; wide?: boolean }
  | { piece: 'pawn' | 'fatigue' | 'unrest' | 'tower' | 'flag' }

export interface TermDef {
  id: string
  /** the heading of the gloss */
  title: string
  /** one or two sentences, in plain words */
  def: string
  icon?: TermIcon
}

const T = (id: string, title: string, def: string, icon?: TermIcon): TermDef => ({ id, title, def, icon })

export const GLOSSARY: TermDef[] = [
  T('presidency', 'Presidency', 'One of the three zones the Company runs in India: Bombay, Madras and Bengal. Each has its own President, Army, writers and ships.', { art: 'board/office_president_bombay', h: 40 }),
  T('standing', 'Standing', 'The Company\'s reputation, a red pawn on the Standing track. It rises or falls at Revenue and when regions are lost; if it reaches the leftmost space the Company fails and the game ends.', { art: 'board/track_standing', h: 24, wide: true }),
  T('balance', 'Balance', 'The Company\'s common pot of cash, a red pawn on the Balance track. Trade adds to it, expenses come out of it, and the Chairman shares it among the offices\' treasuries.', { art: 'board/track_balance', h: 24, wide: true }),
  T('debt', 'Debt', 'What the Company has borrowed, a red pawn on the Debt track. Every point of Debt costs £1 of expenses each turn, and the Chairman may borrow £5 at a time.', { art: 'board/track_debt', h: 24, wide: true }),
  T('writer', 'Writer', 'A family member waiting in a Presidency\'s Writers box. Writers are the pool offices are hired from, and a writer earns its family £1 when a President uses it to fill an order.', { art: 'icons/icon_writer', h: 34 }),
  T('power', 'Power', 'Strength counted at the end of the game. Each enterprise type and Company share is worth the Power shown on the Power track, and the players with the most and second most Power win victory points.', { art: 'icons/icon_policy_power', h: 34 }),
  T('opposition', 'Opposition Leader', 'The player who has cast the most votes against the law now before Parliament; a tie keeps the old holder. If the law fails, the Opposition Leader gains the Prime Minister dial.', { art: 'mats/office_opposition_leader', h: 34 }),
  T('chairman', 'Chairman', 'The head of the Company, elected by the shareholders. The Chairman borrows money, shares out the Balance, acts first in Company Operation and decides on dividends; the Chairman also counts as a Company share.', { art: 'icons/icon_chairman', h: 34 }),
  T('pm', 'Prime Minister', 'Keeps the Prime Minister dial, chooses the law Parliament debates and sets its policy. The office is worth +2 Power.', { art: 'mats/pm_dial_arm', h: 38 }),
  T('share', 'Company share', 'A family member in the Court of Directors. A share earns £1 whenever a dividend is paid, counts as Power at the end, and has a say in who becomes Chairman.', { art: 'icons/icon_company_share', h: 34 }),
  T('dividend', 'Dividend', 'A payout the Chairman may make at Revenue: each dividend costs the Balance £1 per Company share and pays every shareholder £1 per share held. Paying out more than Expectations raises Standing.', { art: 'coins/coin_1_front', h: 30 }),
  T('fatigue', 'Fatigue', 'An orange cube on an office card. Each one adds +1 to that office\'s roll in the London Season, where a high roll means the officeholder retires.', { piece: 'fatigue' }),
  T('unrest', 'Unrest', 'An orange cube on a Company-controlled region. It strengthens attacks against the Company there, and the Impose Order action clears it.', { piece: 'unrest' }),
  T('order', 'Order', 'A numbered circle in a region of India: a trading chance. When a President fills an open order with a writer, its number is added to the Company Balance.', { art: 'icons/icon_closed_order', h: 30 }),
  T('closed', 'Closed / Filled', 'A closed order is covered by a token and cannot be traded on until it is reopened. A filled order carries a marker showing that the Company or a firm already used it this turn.', { art: 'tokens/order_closed', h: 30 }),
  T('tower', 'Tower', 'The strength of a region is its number of tower levels (the dome on top does not count). That number is the region\'s attack and defence value.', { piece: 'tower' }),
  T('flag', 'Flag', 'Metal flags show empires. A large starred flag marks the capital of a sovereign region that will invade its neighbours; a small flag marks a dominated region that may rebel.', { piece: 'flag' }),
]

const BY_ID = new Map(GLOSSARY.map((t) => [t.id, t]))
const ALIAS = new Map<string, string>()
for (const t of GLOSSARY) {
  ALIAS.set(t.id, t.id)
  ALIAS.set(t.title.toLowerCase(), t.id)
}
for (const [a, id] of Object.entries({
  presidencies: 'presidency', writers: 'writer', 'prime minister': 'pm', 'company share': 'share', 'company shares': 'share', shares: 'share', dividends: 'dividend',
  'opposition leader': 'opposition', orders: 'order', 'closed/filled': 'closed', 'closed order': 'closed', 'filled order': 'closed', towers: 'tower', flags: 'flag',
})) ALIAS.set(a, id)

export const termById = (id: string): TermDef | undefined => BY_ID.get(ALIAS.get(id.trim().toLowerCase()) ?? '')

/** Plain-spelling patterns for the unambiguous terms (capitalised where the lower-case word is ordinary English: "balance", "power", "debt", "standing"). */
const AUTO: { id: string; re: RegExp }[] = [
  { id: 'presidency', re: /\bPresidenc(?:y|ies)\b/g },
  { id: 'standing', re: /\bStanding\b/g },
  { id: 'balance', re: /\bBalance\b/g },
  { id: 'debt', re: /\bDebt\b/g },
  { id: 'writer', re: /\b[Ww]riters?\b/g },
  { id: 'power', re: /\bPower\b/g },
  { id: 'opposition', re: /\bOpposition Leader\b/g },
  { id: 'chairman', re: /\bChairman\b/g },
  { id: 'pm', re: /\bPrime Minister\b/g },
  { id: 'share', re: /\bCompany shares?\b/g },
  { id: 'dividend', re: /\b[Dd]ividends?\b/g },
  { id: 'fatigue', re: /\b[Ff]atigued?\b/g },
  { id: 'unrest', re: /\b[Uu]nrest\b/g },
  { id: 'closed', re: /\b(?:closed|filled) orders?\b/gi },
  { id: 'order', re: /\b(?:open|reopen(?:ed)?) orders?\b/gi },
  { id: 'tower', re: /\btowers?\b/g },
  { id: 'flag', re: /\bflags?\b/g },
]

export type Seg = { t: 'text'; text: string } | { t: 'term'; id: string; label: string }

const MARK = /\{\{term:([^|}]+?)(?:\|([^}]+))?\}\}/g

/** The text with every `{{term:...}}` replaced by its display text: for places that cannot show a gloss (plain strings, tests, screen-reader labels). */
export function stripMarkup(text: string): string {
  return text.replace(MARK, (_m, id: string, label?: string) => label ?? termById(id)?.title ?? id)
}

/**
 * Split a guide text into plain pieces and glossary terms. `seen` is shared by all the texts of one card: a term already in it is left plain, and
 * every term marked here is added to it, so each term is glossed once per card. Explicit `{{term:...}}` markup always wins over the automatic pass.
 */
export function glossify(text: string, seen: Set<string> = new Set()): Seg[] {
  const out: Seg[] = []
  const push = (s: string) => {
    if (!s) return
    const last = out[out.length - 1]
    if (last && last.t === 'text') last.text += s
    else out.push({ t: 'text', text: s })
  }
  let at = 0
  MARK.lastIndex = 0
  for (let m = MARK.exec(text); m; m = MARK.exec(text)) {
    autoPass(text.slice(at, m.index), seen, out, push)
    const def = termById(m[1]!)
    const label = m[2] ?? def?.title ?? m[1]!
    if (def && !seen.has(def.id)) {
      seen.add(def.id)
      out.push({ t: 'term', id: def.id, label })
    } else push(label)
    at = m.index + m[0].length
  }
  autoPass(text.slice(at), seen, out, push)
  return out
}

function autoPass(text: string, seen: Set<string>, out: Seg[], push: (s: string) => void): void {
  if (!text) return
  const hits: { start: number; end: number; id: string }[] = []
  for (const a of AUTO) {
    if (seen.has(a.id)) continue
    a.re.lastIndex = 0
    const m = a.re.exec(text)
    if (m) hits.push({ start: m.index, end: m.index + m[0].length, id: a.id })
  }
  hits.sort((x, y) => x.start - y.start || y.end - y.start - (x.end - x.start))
  let at = 0
  for (const h of hits) {
    if (h.start < at || seen.has(h.id)) continue // overlaps an earlier hit, or the term was just marked
    push(text.slice(at, h.start))
    seen.add(h.id)
    out.push({ t: 'term', id: h.id, label: text.slice(h.start, h.end) })
    at = h.end
  }
  push(text.slice(at))
}
