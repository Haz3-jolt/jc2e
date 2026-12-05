// Regression guards for two bugs found in the browser review (see NOTES/table_review_visual.md): both are pure CSS, so assert the rules exist.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../src/styles/table.css', import.meta.url), 'utf8')

describe('table.css review:visual guards', () => {
  it('real tokens keep their printed size inside the zero-size layer roots (global .art max-width:100% collapsed them to 0px)', () => {
    expect(css).toMatch(/\.table-stage \.art \{ max-width: none; \}/)
  })
  it('pieces on the (always light) printed board use the light-scope piece colours in dark mode too', () => {
    expect(css).toMatch(/\.table-stage \{[^}]*--pc-ink: #241b12/)
  })
})
