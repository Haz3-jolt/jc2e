// A recorded solo game (playtest pt_solo_crown): in turn 2 the President of Madras (the soloist) had £3 but its home-port order was closed
// by Turmoil, so the Presidency could not Trade and its turn was skipped without a word. The log must now say why.
import { describe, expect, it } from 'vitest'
import { apply, newGame } from '../src/engine.js'
import type { Action } from '../src/types.js'

const CONFIG = {"scenario": "1710", "players": 2, "seed": 136923, "names": ["Hastings"], "crown": true, "difficulty": "normal"}
const ACTIONS: Action[] = [{"type": "crown_setup_keep", "player": 0, "keep": ["1710_base_02"]}, {"type": "crown_setup_keep", "player": 0, "keep": ["1710_base_06"]}, {"type": "crown_setup_keep", "player": 0, "keep": ["1710_base_07"]}, {"type": "crown_setup_keep", "player": 0, "keep": ["1710_base_01"]}, {"type": "family_action", "player": 0, "action": "enlist_writer", "presidencies": ["bengal"]}, {"type": "crown_favor", "player": 0, "favor": "crown_give_1"}, {"type": "crown_favor_pass", "player": 0}, {"type": "allocate", "player": 0, "office": "manager_of_shipping", "amount": 2}, {"type": "allocate", "player": 0, "office": "president_bombay", "amount": 3}, {"type": "done", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor", "player": 0, "favor": "dot_target_order", "params": {"order": "madras_2"}}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "fit", "player": 0, "ship": "Fortitude", "zone": "W"}, {"type": "done", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "parl_draw", "player": 0}, {"type": "parl_policy", "player": 0, "dir": "ccw"}, {"type": "parl_vote", "player": 0, "side": "none", "cash": 0, "cards": []}, {"type": "parl_continue", "player": 0, "again": false}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor", "player": 0, "favor": "refresh_writer_unreturned", "params": {"presidency": "bengal"}}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "family_action", "player": 0, "action": "enlist_writer", "presidencies": ["madras"]}, {"type": "family_action", "player": 0, "action": "enlist_writer", "presidencies": ["madras"]}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor", "player": 0, "favor": "crown_hiring_decision", "params": {"candidate": {"kind": "writer", "presidency": "madras", "owner": 0}}}, {"type": "crown_favor_pass", "player": 0}, {"type": "seek_debt", "player": 0}, {"type": "allocate", "player": 0, "office": "president_bombay", "amount": 4}, {"type": "allocate", "player": 0, "office": "president_madras", "amount": 3}, {"type": "done", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "lease", "player": 0, "zone": "S"}, {"type": "crown_favor", "player": 0, "favor": "mil_prevent_transfer"}, {"type": "crown_favor", "player": 0, "favor": "mil_prevent_transfer"}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}, {"type": "crown_favor_pass", "player": 0}]

describe('Presidency that cannot Trade says why', () => {
  it('logs the closed home port instead of silently skipping the President', () => {
    let s = newGame(CONFIG as never)
    const lines: string[] = []
    for (const a of ACTIONS) {
      const r = apply(s, a)
      s = r.state
      lines.push(...r.log.map((l) => l.text))
    }
    expect(lines).toContain('The President of madras cannot Trade: its home port order (madras_1) is closed; a Special Envoy can reopen it')
  })
})
