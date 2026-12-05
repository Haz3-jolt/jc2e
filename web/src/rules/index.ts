// Rules lookup: Cmd/Ctrl-click (long-press on touch) any piece, place or card for the rulebook text, with a link to the real PDF page. See NOTES/rules_lookup.md.
import { render, h } from 'preact'
import { RulesPopover } from './RulesPopover.js'
import { installRulesHook, lookUp, openRules, rulesPop } from './rules_hook.js'
import { resolveTopics } from './resolve.js'
import { probeOf } from './dom_probe.js'
import { session } from '../session.js'

export { ruleAttr, ruleOfCard } from './rule_attr.js'
export { TOPICS, topicById, searchTopics, pdfHref, GLOSSARY_TOPIC, ATTRIBUTION } from './topics.js'
export { openRules, closeRules, gotoTopic, rulesPop, MOD_NAME } from './rules_hook.js'
export { RulesPopover } from './RulesPopover.js'
export { RuleLink, RulesHint } from './RuleLink.js'

let mounted = false
/** Mount the popover in its own root and install the listeners (main.tsx calls this once). */
export function mountRules(): void {
  if (mounted || typeof document === 'undefined') return
  mounted = true
  const root = document.createElement('div')
  root.id = 'rules-root'
  document.body.appendChild(root)
  render(h(RulesPopover, {}), root)
  installRulesHook()
  ;(window as unknown as Record<string, unknown>).__rules = {
    pop: rulesPop,
    open: (ids: string[], x = 200, y = 200) => openRules(ids, { x, y }),
    lookUp,
    resolve: (el: Element, x = 0, y = 0) => resolveTopics(probeOf(el, x, y), session.get().state),
  }
}
