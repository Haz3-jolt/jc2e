// Phone / touch pass (pt_mobile_390): pure helpers added for small screens.
import { describe, expect, it } from 'vitest'
import { fixPlurals } from '../src/lib/logfmt.js'
import { withoutHover } from '../src/lib/touch.js'

describe('fixPlurals', () => {
  it('turns engine placeholders into real plurals', () => {
    expect(fixPlurals('Player 0 enlists 1 writer(s): bengal')).toBe('Player 0 enlists 1 writer: bengal')
    expect(fixPlurals('Player 0 enlists 2 writer(s): bengal, madras')).toBe('Player 0 enlists 2 writers: bengal, madras')
    expect(fixPlurals('The Company takes 2 emergency loan(s) (+£10)')).toBe('The Company takes 2 emergency loans (+£10)')
    expect(fixPlurals('Trade fills 1 order(s)')).toBe('Trade fills 1 order')
    expect(fixPlurals('3 success(es)')).toBe('3 successes')
  })
  it('leaves other text alone', () => {
    expect(fixPlurals('Company expenses £7 (debt 0, armies 3)')).toBe('Company expenses £7 (debt 0, armies 3)')
  })
})

describe('withoutHover (touch screens have no hover)', () => {
  it('drops :hover selectors and keeps the rest of a list', () => {
    expect(withoutHover('.btn:hover:not(:disabled)')).toBeNull()
    expect(withoutHover('.pr .pr-card:hover:not(:disabled), .pr .pr-card:focus-visible')).toBe('.pr .pr-card:focus-visible')
    expect(withoutHover('.a, .b:not(:hover)')).toBe('.a')
  })
  it('does not split on commas inside :is() / :not()', () => {
    expect(withoutHover('.x:is(.a, .b)')).toBe('.x:is(.a, .b)')
  })
})
