// Last-mile wording fixes shared by the four guide content files. The texts are assembled from many small pieces (family names, the Crown
// automaton, engine prompts), so a few grammar slips are easier to remove in one place than in every template.
import type { GuideEntry, GuideText } from './types.js'

/** "The Crown" in the middle of a sentence reads "the Crown"; "1 dice" reads "1 die"; stray doubled full stops and "?." are tidied. */
export function polishText(t: string): string {
  return t
    .replace(/([a-z,)] )The Crown\b/g, '$1the Crown')
    .replace(/\b1 dice\b/g, '1 die')
    .replace(/\b1 dies\b/g, '1 die')
    .replace(/([?!])\./g, '$1')
    .replace(/\.{4,}/g, '...')
    .replace(/([^.])\.\.(?!\.)/g, '$1.')
    .replace(/ {2,}/g, ' ')
}

export function polish(x: GuideText): GuideText {
  const out: GuideText = { who: polishText(x.who), what: polishText(x.what), why: polishText(x.why) }
  if (x.tip !== undefined) out.tip = polishText(x.tip)
  if (x.next !== undefined) out.next = polishText(x.next)
  return out
}

/** Wrap every entry's text function so its result goes through `polish`. */
export const polished = (entries: GuideEntry[]): GuideEntry[] => entries.map((e) => ({ ...e, text: (s, p) => polish(e.text(s, p)) }))
