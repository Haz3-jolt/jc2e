// Crown Handbook p2 "Prestige Cards": "Any Crown blackmail cards are kept facedown. If any card says the Crown 'may' do something, they will not. If any card
// requires permission or consent from the Crown, they will not give it." The Crown never plays blackmail cards or uses optional card powers.
import { registerCrownPolicy } from './registry.js'

registerCrownPolicy('cards_cancel_offer', (c) => c.options.find((o) => o.cancel === false))
registerCrownPolicy('cards_reroll_offer', (c) => c.options.find((o) => o.type === 'pass_reroll'))
registerCrownPolicy('cards_fraud_offer', (c) => c.options.find((o) => o.type === 'pass_fraud'))
registerCrownPolicy('cards_scandal_take', (c) => c.options.find((o) => o.type === 'keep_card'))
