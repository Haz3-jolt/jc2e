// Shared helpers of the rulebook extractor (scripts/rules_extract.mjs). Reads the plain-text dumps of the rulebooks in docs/text/ (one "=== PAGE n ===" marker per
// physical page) and cuts verbatim excerpts out of them. The test (test/rules_text.test.ts) re-checks every excerpt with its own, independent normaliser.
import { readFileSync } from 'node:fs'

/** The text files and the PDFs that go with them (web/assets/rules/). Physical PDF page index == the page marker of the text dump (verified by pageCheck). */
export const SOURCES = {
  rules: { text: 'docs/text/John_Company_Rules.txt', file: 'John_Company_Rules.pdf', title: 'John Company, Second Edition: Rules of Play', pages: 48 },
  handbook: { text: 'docs/text/John_Company_Solo_Handbook.txt', file: 'John_Company_Crown_Handbook.pdf', title: 'John Company: Crown Handbook (solo and two-player)', pages: 16 },
}

/** Whitespace-normalise: bullet glyphs of the font (a line that starts with the symbol "Ƙ" or "M") become a bullet, runs of whitespace one space. */
export function normalise(s) {
  return s
    .replace(/^[ \t]*[ƘM][ \t]+/gm, '• ')
    .replace(/-\n(?=[a-z])/g, '-') // a line broken after a hyphen of a compound (Officers-\nin-Training)
    .replace(/\/\n/g, '/') // control/\nloot
    .replace(/\s+/g, ' ')
    .trim()
}

/** page number -> raw text of that page */
export function loadPages(path) {
  const raw = readFileSync(path, 'utf8')
  const parts = raw.split(/^=== PAGE (\d+) ===$/m)
  const pages = {}
  for (let i = 1; i < parts.length; i += 2) pages[Number(parts[i])] = parts[i + 1]
  return pages
}

/** The printed page number: the last line of a page that is only digits (null on the cover). */
export function printedNumber(raw) {
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean)
  const last = lines[lines.length - 1]
  return last && /^\d{1,2}$/.test(last) ? Number(last) : null
}

/** Cut `from` .. `to` (both inclusive, whitespace-normalised) out of one normalised page. Throws a descriptive error when a phrase is missing. */
export function cut(norm, from, to, id) {
  const a = norm.indexOf(from)
  if (a < 0) throw new Error(`${id}: start phrase not found: "${from}"`)
  const b = norm.indexOf(to, a) // the first occurrence of `from` wins when it is ambiguous
  if (b < 0) throw new Error(`${id}: end phrase not found after the start: "${to}"`)
  return norm.slice(a, b + to.length)
}

export const words = (s) => s.split(/\s+/).filter(Boolean).length
