// The rulebook excerpts are VERBATIM and their pages are right: every excerpt of src/rules/rules_text.ts is found in the source text dump (checked with a normaliser of
// its own, written separately from scripts/rules_lib.mjs), is at most 120 words, sits on the page the topic says, and the PDFs the links point at exist.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SOURCES, TOPICS } from '../src/rules/topics.js'
import { ATTRIBUTION, excerptParts, pdfHref, searchTopics, topicById } from '../src/rules/topics.js'

const root = resolve(__dirname, '../..')
const TEXT: Record<string, string> = { rules: 'docs/text/John_Company_Rules.txt', handbook: 'docs/text/John_Company_Solo_Handbook.txt' }

/** page number -> page text, normalised the way a reader would: bullet glyph lines -> "•", a line broken after a compound's hyphen is rejoined, whitespace collapsed. */
function pagesOf(file: string): Map<number, string> {
  const out = new Map<number, string>()
  const parts = readFileSync(resolve(root, file), 'utf8').split(/\r?\n/)
  let cur = 0
  let lines: string[] = []
  const flush = (): void => { if (cur) out.set(cur, squash(lines)) }
  for (const l of parts) {
    const m = /^=== PAGE (\d+) ===$/.exec(l)
    if (m) { flush(); cur = Number(m[1]); lines = []; continue }
    lines.push(l)
  }
  flush()
  return out
}
function squash(lines: string[]): string {
  let s = ''
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i]!.trim()
    if (/^[ƘM]\s/.test(l)) l = `• ${l.slice(2).trim()}`
    if (!l) continue
    const prev = s.slice(-1)
    const glue = (prev === '-' && /^[a-z]/.test(l)) || prev === '/'
    s += (s && !glue ? ' ' : '') + l
  }
  return s.replace(/\s+/g, ' ').trim()
}

const PAGES = { rules: pagesOf(TEXT.rules!), handbook: pagesOf(TEXT.handbook!) }

describe('rulebook topics', () => {
  it('has enough topics, with unique ids, titles, summaries and existing related ids', () => {
    expect(TOPICS.length).toBeGreaterThanOrEqual(100)
    const ids = new Set(TOPICS.map((t) => t.id))
    expect(ids.size).toBe(TOPICS.length)
    for (const t of TOPICS) {
      expect(t.title.length, t.id).toBeGreaterThan(2)
      expect(t.summary.length, t.id).toBeGreaterThan(20)
      expect(t.section.length, t.id).toBeGreaterThan(2)
      for (const r of t.related) expect(ids.has(r), `${t.id} -> ${r}`).toBe(true)
      expect(t.related.includes(t.id), t.id).toBe(false)
    }
  })

  it('every excerpt is verbatim from the rulebook text, on the page the topic names', () => {
    for (const t of TOPICS) {
      const page = PAGES[t.src].get(t.page)
      expect(page, `${t.id}: page ${t.page} exists`).toBeTruthy()
      expect(page!.includes(t.excerpt), `${t.id}: excerpt not found verbatim on page ${t.page}: "${t.excerpt.slice(0, 80)}"`).toBe(true)
    }
  })

  it('excerpts are short (at most 120 words) and never empty, and carry no font glyph junk', () => {
    for (const t of TOPICS) {
      const w = t.excerpt.split(/\s+/).filter(Boolean).length
      expect(w, t.id).toBeGreaterThanOrEqual(5)
      expect(w, t.id).toBeLessThanOrEqual(120)
      expect(/[Ƙﬁﬂﬀﬃ]/.test(t.excerpt), `${t.id} has a ligature / bullet glyph`).toBe(false)
      expect(/\s{2,}|\n/.test(t.excerpt), t.id).toBe(false)
    }
  })

  it('the page numbers are the PDF pages: the text dump has as many pages as the PDF, and the printed folio matches the marker', () => {
    for (const [k, s] of Object.entries(SOURCES) as [keyof typeof SOURCES, (typeof SOURCES)[keyof typeof SOURCES]][]) {
      expect(PAGES[k].size, k).toBe(s.pages)
      const pdf = readFileSync(resolve(root, 'web/assets/rules', s.file))
      expect(pdf.subarray(0, 5).toString(), s.file).toBe('%PDF-')
      const n = pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)?.length ?? 0
      expect(n, `${s.file} page count`).toBe(s.pages)
      // the last all-digit line of a page is its printed folio
      const raw = readFileSync(resolve(root, TEXT[k]!), 'utf8').split(/^=== PAGE (\d+) ===$/m)
      for (let i = 1; i < raw.length; i += 2) {
        const last = raw[i + 1]!.split('\n').map((x) => x.trim()).filter(Boolean).pop() ?? ''
        if (/^\d{1,2}$/.test(last)) expect(Number(last), `${k} marker ${raw[i]}`).toBe(Number(raw[i]))
      }
    }
  })

  it('every topic can open the real PDF at its page; the files are a sensible size and credited', () => {
    for (const t of TOPICS) {
      const href = pdfHref(t)
      expect(href).toBe(`/assets/rules/${SOURCES[t.src].file}#page=${t.page}`)
      expect(t.page).toBeGreaterThanOrEqual(1)
      expect(t.page).toBeLessThanOrEqual(SOURCES[t.src].pages)
    }
    for (const s of Object.values(SOURCES)) {
      const f = resolve(root, 'web/assets/rules', s.file)
      expect(existsSync(f)).toBe(true)
      expect(statSync(f).size).toBeLessThan(16 * 1024 * 1024)
    }
    expect(readFileSync(resolve(root, 'web/assets/rules/NOTICE.txt'), 'utf8')).toMatch(/Wehrlegig Games/)
    expect(readFileSync(resolve(root, 'web/assets/rules/NOTICE.txt'), 'utf8')).toMatch(/CC BY-NC-SA 4\.0/)
    expect(ATTRIBUTION).toMatch(/Cole Wehrle/)
    expect(ATTRIBUTION).toMatch(/CC BY-NC-SA 4\.0/)
  })

  it('covers everything on the board: each office, the tracks, the armies, regions, ships, phases and the Crown', () => {
    const need = [
      'office.chairman', 'office.director_of_trade', 'office.manager_of_shipping', 'office.military_affairs', 'office.president', 'office.governor', 'office.superintendent', 'office.governor_general',
      'track.standing', 'track.debt', 'track.balance', 'track.vp', 'track.votes', 'track.turn', 'track.phase', 'track.power', 'policy.select', 'cards.laws', 'court.shares', 'action.seek_share',
      'pensioners.return', 'firm.debtors_prison', 'prizes.box', 'cards.spouse', 'cards.blackmail', 'promise.cards', 'family.opportunity', 'london.display', 'trophy.pieces', 'association.writers',
      'army.box', 'army.commander', 'army.alliance', 'army.regiments_alliances', 'army.officers_training', 'region.strength', 'order.closed', 'order.home_port', 'elephant.basics', 'storms', 'ships.player',
      'ships.company', 'action.purchase_shipyard', 'action.purchase_workshop', 'action.purchase_luxury', 'events.cascade', 'event.crisis', 'phase.london', 'phase.family', 'phase.hiring', 'phase.operation',
      'phase.bonuses', 'phase.revenue', 'phase.events', 'phase.parliament', 'upkeep.pay', 'crown.intro', 'crown.favors', 'deregulation', 'phase.firms',
    ]
    for (const id of need) expect(topicById(id), id).toBeTruthy()
  })

  it('helpers: excerpt parts split at bullets, search finds topics by title', () => {
    const p = excerptParts(topicById('check.results')!.excerpt)
    expect(p.lead.length).toBeGreaterThan(10)
    expect(p.items.length).toBeGreaterThanOrEqual(3)
    expect(searchTopics('cascade')[0]?.id).toBe('events.cascade')
    expect(searchTopics('')).toEqual([])
  })
})
