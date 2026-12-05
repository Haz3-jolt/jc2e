// Crown Company-Operation policies and favors (crown_ops, Crown Handbook p4-9): Chairman, Director of Trade / Governor General, Manager of Shipping,
// Military Affairs. (Trade in China, the Presidencies' Governors / Commanders / Presidents live in pres*.ts.) Entry point imported by policies/index.ts.
import './ops_chairman.js'
import './ops_director.js'
import './ops_shipping.js'
import './ops_military.js'
import './ops_rewards.js'
export { allocPlan, debtAdvancements } from './ops_chairman.js'
export { TRANSFER_LISTS, envoyTarget, selectPresidencies, solveTransferItem, taxTarget } from './ops_director.js'
export { buyTarget, peekNext, placementZone } from './ops_shipping.js'
export { ASSIGN_LISTS, assignTarget, solveArmyTransfer, transferSets } from './ops_military.js'
export { presidenciesBalanced } from './ops_rewards.js'
export * from './ops_common.js'
