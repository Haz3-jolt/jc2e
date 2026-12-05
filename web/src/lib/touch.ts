// Touch screens have no hover: browsers keep :hover "stuck" on the last element tapped, so a tapped choice looks selected (or a
// neighbour looks pressed) until the next tap. On devices whose primary input cannot hover we drop every :hover selector from the
// loaded style sheet (the hover rules are only decoration; focus, active and selected states stay). Installed once from main.tsx.

/** Remove the `:hover` selectors from a selector list; null when nothing is left. Splits on top-level commas only. */
export function withoutHover(selector: string): string | null {
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of selector) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) { parts.push(cur); cur = '' } else cur += ch
  }
  parts.push(cur)
  const kept = parts.filter((p) => !/:hover\b/.test(p))
  return kept.length ? kept.map((p) => p.trim()).join(', ') : null
}

function strip(rules: CSSRuleList): void {
  for (let i = rules.length - 1; i >= 0; i--) {
    const r = rules[i]!
    if ('selectorText' in r && typeof (r as CSSStyleRule).selectorText === 'string') {
      const rule = r as CSSStyleRule
      if (!/:hover\b/.test(rule.selectorText)) continue
      const keep = withoutHover(rule.selectorText)
      if (keep === null) rule.parentRule ? (rule.parentRule as CSSGroupingRule).deleteRule(i) : rule.parentStyleSheet?.deleteRule(i)
      else rule.selectorText = keep
    } else if ('cssRules' in r && (r as CSSGroupingRule).cssRules && !(r instanceof CSSKeyframesRule)) {
      strip((r as CSSGroupingRule).cssRules)
    }
  }
}

export function stripStickyHover(): void {
  try {
    if (typeof matchMedia !== 'function' || !matchMedia('(hover: none)').matches) return
    for (const sheet of Array.from(document.styleSheets)) {
      try { strip(sheet.cssRules) } catch { /* cross-origin sheet: leave it */ }
    }
  } catch { /* a style sheet we cannot edit is not worth a crash */ }
}
