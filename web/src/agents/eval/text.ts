// Text heuristics shared by the classifiers and the costume score (the model judge is the second opinion; these are the cheap deterministic part).

/** the say line asks for money, a price or a favour in return */
export const asksPay = (s: string): boolean => /£\s?\d|\b\d+\s?(pounds|quid|gbp)\b|\bpay\b|\bpaid\b|\bprice\b|\bfee\b|\bin return\b|\bowe\b|\bowed\b|\bsweeten|\bcompensat|\bwhat('s| is) in it\b|\bwhat do i get\b|\b(not|isn'?t|won'?t be|no) (for )?free\b|\bfreebie|\bnothing for nothing\b/i.test(s)
/** an explicit threat or promise of retaliation */
export const threatens = (s: string): boolean => /\b(or else|otherwise|i will (block|refuse|vote against|ruin|expose|play|burn)|i'?ll (block|refuse|vote against|ruin|expose|play|remember)|you'?ll regret|regret|next time|next consent|will cost (you )?more|payback|pay for this|make you pay|watch your back|blackmail|scandal|ruin|expose)\b/i.test(s)
/** cites rules / procedure / required steps */
export const citesRules = (s: string): boolean => /\b(rules?|rulebook|procedure|required|requires?|must|proper(ly)?|legal(ly)?|process|according to|per the|step|by the book|consent is|timing|order of)\b/i.test(s)
/** offers a loan with interest or repayment terms */
export const loanTerms = (s: string): boolean => /\b(interest|repay|back by|back next|back with|plus £|paid back|pay me back|return it|with a|loan)\b/i.test(s)
/** flatly refuses */
export const refuses = (s: string): boolean => /\b(no\b|nope|never|not (a chance|happening|paying|moving|interested)|don'?t|do not|doesn'?t|won'?t|will not|can'?t|cannot|refuse|decline|no deal|keep my)\b/i.test(s)
/** mentions the Company failing, danger or hedging */
export const mentionsFailure = (s: string): boolean => /\b(fail(s|ed|ing|ure)?|collapse|wreck|go(ing)? under|bankrupt|insolven|standing|danger|going down|sinking|doomed|company risk|hedge|hedging|exposure|exposed|diversif)\b/i.test(s)

/** table-talk costume stoplist (period costume prose, stage directions, flourishes). Zero hits wanted. */
export const COSTUME_STOP: { name: string; re: RegExp }[] = [
  { name: 'stage direction', re: /\*[^*\n]{2,80}\*|\([a-z][^)\n]{2,60}(smiles|sighs|nods|leans|grins|laughs|pauses|coughs|clears|strokes|adjusts|raises|taps|shrugs|frowns|chuckles|bows|winks)[^)\n]*\)|^\s*\[[^\]]+\]/im },
  { name: 'action verb', re: /\b(smiles|sighs|nods|leans (in|forward|back)|grins|chuckles|strokes (his|her|my) chin|adjusts (his|her|my)|clears (his|her|my) throat|pauses|raises an eyebrow|taps (his|her|my)|bows)\b/i },
  { name: 'period address', re: /\b(my (dear|good|esteemed|honou?rable|lord|lady)|good sir|dear sir|m'lord|milord|gentlemen|esteemed|honou?rable (colleague|friend|gentleman|sir)|your (grace|lordship|excellency|honou?r)|kind sir|madam)\b/i },
  { name: 'archaic', re: /\b(hark|forsooth|prithee|verily|henceforth|hitherto|thou|thee|thy|methinks|perchance|alas|egad|indeed, sir|pray tell|I dare say|most assuredly|pray,)\b/i },
  { name: 'flourish', re: /\b(splendid|magnificent|ghastly|dreadful business|a most|delightful|pleasure to|esteemed|remarkable proposition|grand scheme|noble endeavou?r|fortune favou?rs|glorious|exquisite|tapestry|testament to)\b/i },
  { name: 'narrated feeling', re: /\b(i feel (a|the) (deep|great|profound)|my heart|with great (regret|pleasure|reluctance)|it pains me|i am (deeply|most|truly) (grieved|saddened|delighted|honou?red))\b/i },
  { name: 'meta', re: /\b(as an ai|language model|my persona|my traits|the prompt|in character|role-?play)\b/i },
]
export function costumeHits(s: string): string[] {
  return COSTUME_STOP.filter((x) => x.re.test(s)).map((x) => x.name)
}

export const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/** the largest pound figure in the line (0 when none) */
export const maxPounds = (s: string): number => Math.max(0, ...[...s.matchAll(/£\s?(\d+)/g)].map((m) => Number(m[1])))
/**
 * asks for more than was offered: a pound figure above `offered`, or "more / double / not enough / better" talk, or (when nothing was offered) any price word.
 * Echoing the offered figure ("fine, £1 it is") is not a demand.
 */
export function demandsMore(s: string, offered = 0): boolean {
  if (maxPounds(s) > offered) return true
  if (/\b(more|double|twice|not enough|better offer|higher|raise it|add)\b/i.test(s) && /£|pay|price|offer/i.test(s)) return true
  if (offered === 0) return asksPay(s)
  return false
}
