// Registry of Company Operation units (ribbon order is decided by phases/operation.ts).
import type { OpUnit } from '../protocol.js'
import chairman from './chairman.js'
import china from './china.js'
import director from './director.js'
import military from './military.js'
import { presidencyUnit } from './presidency.js'
import shipping from './shipping.js'

export const OP_UNITS: Record<string, OpUnit> = {
  chairman,
  director,
  shipping,
  military,
  'presidency:bombay': presidencyUnit('bombay'),
  'presidency:madras': presidencyUnit('madras'),
  'presidency:bengal': presidencyUnit('bengal'),
  china,
}
