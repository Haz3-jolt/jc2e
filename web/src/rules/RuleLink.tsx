// A small "Rulebook" link for any text (the Guide's glossary cards): opens the popover on a topic.
import type { ComponentChildren } from 'preact'
import { MOD_NAME, openRules } from './rules_hook.js'
import { hasTopic } from './topics.js'

export function RuleLink(p: { topic: string; children?: ComponentChildren; class?: string }) {
  if (!hasTopic(p.topic)) return null
  return (
    <button type="button" class={`rp-link ${p.class ?? ''}`} onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); openRules([p.topic], { x: r.left, y: r.bottom }) }}>
      {p.children ?? 'Rulebook'}
    </button>
  )
}

/** One quiet line for the Menu and the Help: how to look a rule up. */
export function RulesHint() {
  return <p class="rp-menu-hint small muted">Tip: {MOD_NAME}-click any piece, place or card for its rule from the rulebook (on a touch screen, press and hold).</p>
}
