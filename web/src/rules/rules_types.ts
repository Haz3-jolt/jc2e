// Types of the rules lookup (see NOTES/rules_lookup.md).
export type SourceId = 'rules' | 'handbook'

/** One rulebook topic: the verbatim paragraph(s), where they are in the real book, and a plain-language summary. */
export interface Topic {
  id: string
  title: string
  /** the rulebook section it sits in, e.g. "I. The London Season" */
  section: string
  src: SourceId
  /** the page in the printed book, which is also the page of the PDF */
  page: number
  /** verbatim from the rulebook (whitespace-normalised), at most 120 words */
  excerpt: string
  /** one or two plain sentences for a first-time player */
  summary: string
  related: readonly string[]
}
