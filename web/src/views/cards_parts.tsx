// Shared pieces for the blackmail-card views: a card face, plain-language effect lines, promise-card wording.
import { BLACKMAIL, PRESTIGE } from '../../../engine/src/data/index.js'
import type { GameState, PlayerId } from '../../../engine/src/types.js'
import { cap, cardName, officeName, playerName, regionName } from '../lib/format.js'
import { CardThumb } from '../components/CardParts.js'
import { PROMISE_INFO } from '../lib/cardfaces.js'
import '../styles/views_fcc.css'
import '../styles/cardart.css'

/** A blackmail card: the REAL printed face beside its plain-language rules (the print stays the source of truth; the text is for accessibility and speed).
 *  `faceDown` shows the real blackmail back only and never reveals the identity. */
export function BlackmailFace(p: { id: string; faceDown?: boolean; note?: string; kind?: string }) {
  const def = BLACKMAIL[p.id]
  if (p.faceDown || !def) {
    return (
      <div class="fcc-face back" aria-label="A face-down blackmail card">
        <CardThumb id="bm_man_on_the_inside" size="lg" faceDown />
        <div class="fcc-face-txt">
          <div class="fcc-card-kind">{p.kind ?? 'Blackmail card'}</div>
          <div class="fcc-card-name">Face-down card</div>
          <p class="fcc-card-text muted">Only its owner knows what it is.</p>
        </div>
      </div>
    )
  }
  return (
    <div class="fcc-face">
      <CardThumb id={p.id} size="xl" note={p.note} />
      <div class="fcc-face-txt">
        <div class="fcc-card-kind">{p.kind ?? 'Blackmail card'}, power {def.power}</div>
        <div class="fcc-card-name">{def.name}</div>
        <p class="fcc-card-text">{def.text}</p>
        {p.note ? <p class="fcc-card-text small muted">{p.note}</p> : null}
        <span class="fcc-zoom small muted">Click the card to enlarge it.</span>
      </div>
    </div>
  )
}

export function SpouseFace(p: { id: string }) {
  const def = PRESTIGE[p.id]
  return (
    <div class="fcc-face">
      <CardThumb id={p.id} size="xl" />
      <div class="fcc-face-txt">
        <div class="fcc-card-kind">Spouse</div>
        <div class="fcc-card-name">{def?.name ?? cardName(p.id)}</div>
        <p class="fcc-card-text">{def?.text ?? ''}</p>
        <span class="fcc-zoom small muted">Click the card to enlarge it.</span>
      </div>
    </div>
  )
}

/** What a played card is about to do, in words, with the arguments it was played with. `me` marks effects that hit the viewer. */
export function describePlay(s: GameState, id: string, args: Record<string, unknown>, me: PlayerId): { lines: string[]; hitsYou: boolean } {
  const lines: string[] = []
  let hitsYou = false
  switch (id) {
    case 'bm_scandal_leadenhall_street':
    case 'bm_scandal_in_india': {
      const office = String(args.office ?? '')
      const holder = s.offices[office as keyof GameState['offices']]?.holder ?? null
      lines.push(`Target: the ${officeName(office)}${holder === null ? '' : `, held by ${playerName(s, holder)}`}.`)
      lines.push('They are forced out of the office at once, with no retirement.')
      if (holder === me) {
        hitsYou = true
        lines.push('That is you.')
      }
      break
    }
    case 'bm_company_fraud':
      lines.push('Takes money out of the Company Balance for the player who played it.')
      break
    case 'bm_prime_ministers_ear': {
      const a = args.a ?? args.index
      lines.push(`Swaps two neighbouring markers on the Power track${a !== undefined && args.b !== undefined ? ` (places ${Number(args.a) + 1} and ${Number(args.b) + 1})` : ''}.`)
      break
    }
    case 'bm_envoy_to_the_mughals':
      lines.push(`The Elephant moves to ${regionName(String(args.region ?? ''))}${args.facing ? `, facing ${regionName(String(args.facing))}` : ''}, and its player takes the biggest open order there in cash.`)
      break
    case 'bm_hiring_preference':
      lines.push('The hiring player must pick the player who played it.')
      break
    case 'bm_letters_of_introduction':
      lines.push('Their retirements are cheaper this turn.')
      break
    default:
      break
  }
  return { lines, hitsYou }
}

/** kept for existing callers; the canonical table is PROMISE_INFO in lib/cardfaces.ts */
export const PROMISE_TEXT: Record<string, { name: string; what: string }> = PROMISE_INFO
export const promiseKind = (s: GameState, id: string): string => cap(PROMISE_TEXT[s.promises.find((c) => c.id === id)?.kind ?? '']?.name ?? 'promise')
