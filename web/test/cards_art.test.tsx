// cards: the real card art. Every engine card id resolves to a real face (and back where one exists); face-down cards never leak
// their identity; the shared building blocks (CardThumb, CardRow, CardStack, DeckPile) render for every kind; promise faces per family.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToString } from 'preact-render-to-string'
import { beforeAll, describe, expect, it } from 'vitest'
import { BLACKMAIL, LAWS, OFFICE_DEFS, PRESTIGE, SHIP_NAMES } from '../../engine/src/data/index.js'
import type { GameState } from '../../engine/src/types.js'
import { CardRow, CardStack, CardThumb, DeckPile } from '../src/components/CardParts.js'
import { CardModal, CardView } from '../src/components/Cards.js'
import { asset, setManifest } from '../src/lib/assets.js'
import {
  backKey, cardAspect, cardFacts, cardKind, cardLabel, cardText, cardTitle, faceKey, familyOf, FAMILY_NAMES, hasBack, isLandscape,
  promiseCardId, PROMISE_INFO,
} from '../src/lib/cardfaces.js'
import { loadState } from '../src/session.js'

const mp = join(import.meta.dirname, '../assets/manifest.json')
const have = existsSync(mp)
beforeAll(() => {
  if (have) setManifest(JSON.parse(readFileSync(mp, 'utf8')))
})
const assetsDir = join(import.meta.dirname, '../assets')

const ALL_IDS = (): string[] => [
  ...Object.keys(PRESTIGE), ...Object.keys(BLACKMAIL), ...Object.keys(LAWS), ...Object.keys(OFFICE_DEFS),
  ...SHIP_NAMES.map((n) => `ship:${n}`), 'ws:1', 'ws:20', 'lx:1', 'lx:16',
  ...FAMILY_NAMES.flatMap((f) => Object.keys(PROMISE_INFO).map((k) => `promise_${f}_${k}`)),
]

describe('card ids map to real art', () => {
  it('every card id has a kind, title, aspect and a real front image on disk', () => {
    for (const id of ALL_IDS()) {
      expect(cardKind(id), id).not.toBe('unknown')
      expect(cardTitle(id), id).toBeTruthy()
      expect(cardAspect(id)).toBeGreaterThan(0)
      if (!have) continue
      const a = asset(faceKey(id))
      expect(a, `${id} -> ${faceKey(id)}`).toBeTruthy()
      expect(existsSync(join(assetsDir, a!.file)), a!.file).toBe(true)
      // the manifest orientation agrees with what we assume for layout (no layout shift)
      expect(a!.w > a!.h, id).toBe(isLandscape(id))
    }
  })
  it('backs exist where the print has them, and thumbnails exist for every card file', () => {
    if (!have) return
    for (const id of ALL_IDS()) {
      const b = backKey(id)
      if (b === null) {
        expect(cardKind(id), id).toBe('shipyard')
        continue
      }
      expect(asset(b), `${id} back ${b}`).toBeTruthy()
      expect(hasBack(id)).toBe(true)
    }
    for (const id of ['bm_company_fraud', 'law_calico_acts', 'ship:Atlas', 'ws:3', 'chairman']) {
      expect(existsSync(join(assetsDir, asset(faceKey(id))!.file.replace(/^cards\//, 'cards/t/'))), id).toBe(true)
    }
  })
  it('workshops and luxuries share one face; invested workshop uses its own back', () => {
    expect(faceKey('ws:3')).toBe(faceKey('ws:9'))
    expect(backKey('ws:3')).toBe('cards/back_workshop_invested')
    expect(faceKey('lx:3')).toBe('cards/luxury')
    expect(faceKey('superintendent_china')).toBe('cards/office_superintendent_china')
  })
  it('text and facts come from the engine data', () => {
    expect(cardText('law_calico_acts')).toBe(LAWS.law_calico_acts!.text)
    expect(cardFacts('bm_company_fraud').some((f) => /Power/.test(f.text))).toBe(true)
    expect(cardLabel('ship:Atlas')).toContain('Atlas')
    expect(cardFacts('lx:1').map((f) => f.text).join(' ')).toMatch(/2 VP/)
  })
})

describe('promise cards per family', () => {
  const players = (names: string[]) => ({ players: names.map((name, id) => ({ id, name })) }) as unknown as GameState
  it('every seat gets a distinct printed family, named seats keep theirs', () => {
    const s = players(['You', 'Hastings', 'Benyon', 'Walsh'])
    const fams = [0, 1, 2, 3].map((i) => familyOf(s, i))
    expect(new Set(fams).size).toBe(4)
    expect(fams[1]).toBe('hastings')
    expect(fams[2]).toBe('benyon')
    expect(fams[3]).toBe('walsh')
    expect(promiseCardId(s, { guarantor: 2, kind: 'take_2_or_less' })).toBe('promise_benyon_take_2_or_less')
  })
})

describe('shared card components', () => {
  it('CardThumb renders every kind with the real image, alt text and an aspect ratio (no layout shift)', () => {
    for (const id of ALL_IDS()) {
      const html = renderToString(<CardThumb id={id} size="md" />)
      expect(html, id).not.toMatch(/undefined|NaN|\[object/)
      expect(html).toContain('aspect-ratio')
      if (have) expect(html, id).toContain('/assets/cards/')
    }
    const small = renderToString(<CardThumb id="law_calico_acts" size="sm" />)
    if (have) expect(small).toContain('/assets/cards/t/law_calico_acts.webp')
    const big = renderToString(<CardThumb id="law_calico_acts" size="xl" />)
    if (have) expect(big).toContain('/assets/cards/law_calico_acts.webp')
  })
  it('face-down cards never leak the identity (name, text, file)', () => {
    const id = 'bm_man_on_the_inside'
    const html = renderToString(<CardThumb id={id} faceDown size="md" />) + renderToString(<CardView id={id} faceDown />) +
      renderToString(<CardStack cards={[{ id, faceDown: true }, { id: 'bm_company_fraud', faceDown: true }]} />)
    expect(html).not.toContain(BLACKMAIL[id]!.name)
    expect(html).not.toContain('Company Fraud')
    expect(html).not.toContain(id)
    expect(html).not.toContain('man_on_the_inside')
    if (have) expect(html).toContain('back_blackmail')
  })
  it('CardRow / CardStack / DeckPile render, with the rules text in labels', () => {
    const cards = [{ id: 'law_calico_acts' }, { id: 'spouse_becky_sharp' }, { id: 'ship:Atlas' }, { id: 'ws:2', showBack: true }]
    const row = renderToString(<CardRow cards={cards} label="Test row" />)
    const stack = renderToString(<CardStack cards={cards} label="Test stack" overlap={0.5} />)
    for (const html of [row, stack]) {
      expect(html).toContain('Calico Acts')
      expect(html).toContain(LAWS.law_calico_acts!.text.slice(0, 20))
      expect(html).not.toMatch(/undefined|NaN|\[object/)
    }
    expect(stack).toContain('cstack-item')
    if (have) expect(stack).toContain('back_workshop_invested')
    const deck = renderToString(<DeckPile kind="law" count={21} label="Law deck" discard={3} />)
    expect(deck).toContain('21')
    expect(deck).toContain('3 discarded')
    expect(renderToString(<CardRow cards={[]} empty={<i>none</i>} />)).toContain('none')
  })
  it('CardModal and CardView show the real face for every card', () => {
    for (const id of [...Object.keys(LAWS), ...Object.keys(OFFICE_DEFS), 'bm_company_fraud', 'spouse_becky_sharp']) {
      const html = renderToString(<CardModal id={id} />) + renderToString(<CardView id={id} full />) + renderToString(<CardView id={id} compact played />)
      expect(html, id).not.toMatch(/undefined|NaN|\[object/)
      if (have) expect(html).toContain('/assets/cards/')
    }
  })
  it('does not use emoji for card chrome', () => {
    const html = renderToString(<CardModal id="law_ship_subsidy" />) + renderToString(<CardView id="spouse_becky_sharp" full />)
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u)
  })
  it('renders with game state loaded', async () => {
    const fx = join(import.meta.dirname, '../fixtures/cards_fraud_offer-2.json')
    if (!existsSync(fx)) return
    const d = JSON.parse(readFileSync(fx, 'utf8')) as { state: GameState; config: never }
    loadState(d.state, d.config)
    const html = renderToString(<CardModal id="law_calico_acts" />)
    expect(html).toContain('In force')
  })
})
