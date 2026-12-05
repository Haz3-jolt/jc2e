// Tiny helper for other components: put `{...ruleAttr('track.debt')}` on an element (or pass `data-rule`) and Cmd/Ctrl-click opens that rulebook topic.
// ids are the topic ids of rules_text.ts (rules_extract.mjs); an unknown id falls back to the resolver's other signals.
import { cardKind } from '../lib/cardfaces.js'

export const ruleAttr = (id: string): { 'data-rule': string } => ({ 'data-rule': id })

const OFFICE_TOPIC: Record<string, string> = {
  chairman: 'office.chairman', director_of_trade: 'office.director_of_trade', manager_of_shipping: 'office.manager_of_shipping', military_affairs: 'office.military_affairs',
  president_bombay: 'office.president', president_madras: 'office.president', president_bengal: 'office.president', governor_general: 'office.governor_general',
  superintendent_china: 'office.superintendent',
}
/** The topic of a card by its engine / enterprise id (spouse, blackmail, law, office, shipyard...). */
export function ruleOfCard(id: string): string {
  switch (cardKind(id)) {
    case 'spouse': return 'cards.spouse'
    case 'enterprise': return 'cards.prestige_enterprise'
    case 'blackmail': return 'cards.blackmail'
    case 'law': return 'cards.laws'
    case 'office': return OFFICE_TOPIC[id] ?? (id.startsWith('governor') ? 'office.governor' : 'office.cards')
    case 'shipyard': return 'action.purchase_shipyard'
    case 'workshop': return 'action.purchase_workshop'
    case 'luxury': return 'action.purchase_luxury'
    case 'promise': return 'promise.cards'
    case 'setup': return 'setup.player_cards'
    case 'firm': return 'firm.strategy'
    default: return 'pieces.enterprises'
  }
}
