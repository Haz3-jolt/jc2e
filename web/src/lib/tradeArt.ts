// Which real artwork stands for a tradeable thing, and what a bot says about an offer. Pure helpers (no rendering).
// Card faces come from lib/cardfaces.ts (faceKey / promiseCardId); family identity from lib/families.ts. Missing art is never an error.
import type { EnterpriseState, GameState, PlayerId } from '../../../engine/src/types.js'
import { faceKey, promiseCardId } from './cardfaces.js'

/** Manifest key of the card face that shows an enterprise (shipyard by its ship, workshop/luxury shared, prestige by id). */
export const enterpriseCardKey = (e: EnterpriseState): string => faceKey(e.id)
/** Manifest key of a promise card as printed (the guarantor's family on it). */
export const promiseCardKey = (s: GameState, guarantor: PlayerId, kind: string): string => faceKey(promiseCardId(s, { guarantor, kind: kind as never }))
export const blackmailFaceKey = (id: string): string => faceKey(id)
export const BLACKMAIL_BACK = 'cards/back_blackmail'

/** What a bot says about an offer, in its own voice (the verdict's numbers decide; this only phrases them). */
export function botSpeech(v: { accept: boolean; gain: number; shortfall: number }, gift: boolean): string {
  if (gift) return 'A gift? You are most kind. I accept.'
  if (v.accept) return v.gain >= 4 ? 'Capital. That suits me very well. Shall we shake on it?' : v.gain >= 2 ? 'That will do nicely. I accept.' : 'It is thin, but I will take it.'
  if (v.shortfall <= 1) return 'So close. A pound more and we have an understanding.'
  return `Not as it stands. Add £${v.shortfall} and we may talk.`
}
