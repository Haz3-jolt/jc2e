// Fuzz for the cards module: random play mixing pending decisions with random side actions (transfers, promise calls, card plays).
// usage: tsx scripts/fuzz_cards.ts [games=30] [seedStart=1] [sideProb=0.25]
import { apply, isOver, legalActions, legalSideActions, newGame } from '../src/engine.js'
import { checkInvariants } from '../src/invariants.js'
import { BLACKMAIL, PRESTIGE } from '../src/data/index.js'
import type { GameState, ScenarioId } from '../src/types.js'

const games = Number(process.argv[2] ?? 30)
const seed0 = Number(process.argv[3] ?? 1)
const sideProb = Number(process.argv[4] ?? 0.25)
let rngState = 987
const rnd = () => ((rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0) / 4294967296)
const scenarios: ScenarioId[] = ['1710', '1758', '1813', 'long_1710']
const fails: string[] = []
const kinds: Record<string, number> = {}
let steps = 0
for (let gi = 0; gi < games; gi++) {
  const scenario = scenarios[gi % 4]!
  const players = 3 + (gi % 4)
  const seed = seed0 + gi
  let s: GameState = newGame({ scenario, players, seed })
  // hand out blackmail + a few prestige items to stress the windows
  const taken = new Set<string>([...s.londonDisplay, ...s.prestigeDeck, ...s.prestigeDiscard, ...s.players.flatMap((p) => p.blackmail.map((b) => b.id))])
  const bm = Object.keys(BLACKMAIL).filter((id) => !taken.has(id))
  for (const p of s.players) for (let i = 0; i < 2 && bm.length; i++) p.blackmail.push({ id: bm.splice(Math.floor(rnd() * bm.length), 1)[0]!, faceUp: false })
  const ents = Object.values(PRESTIGE).filter((x) => x.kind === 'enterprise')
  for (let i = 0; i < 3; i++) {
    const id = ents[Math.floor(rnd() * ents.length)]!.id
    if (s.enterprises[id]!.owner !== null) continue
    s.prestigeDeck = s.prestigeDeck.filter((x) => x !== id)
    s.londonDisplay = s.londonDisplay.filter((x) => x !== id)
    s.enterprises[id]!.owner = Math.floor(rnd() * players)
  }
  let step = 0
  for (; step < 8000 && !isOver(s); step++) {
    const tag = `${scenario}/${players}p seed=${seed} step=${step} phase=${s.phase}/${s.step} pend=${s.pending?.kind}`
    let a
    let side = false
    if (rnd() < sideProb) {
      const opts = legalSideActions(s)
      if (opts.length) {
        a = opts[Math.floor(rnd() * opts.length)]!
        side = true
      }
    }
    if (!a) {
      const opts = legalActions(s)
      if (opts.length === 0) {
        fails.push(`DEADEND ${tag}`)
        break
      }
      a = opts[Math.floor(rnd() * opts.length)]!
    }
    try {
      s = apply(s, a).state
      kinds[(side ? 'side:' : 'pend:') + a.type] = (kinds[(side ? 'side:' : 'pend:') + a.type] ?? 0) + 1
    } catch (e) {
      fails.push(`THROW ${tag} ${JSON.stringify(a)} :: ${process.env.STACK ? (e as Error).stack : (e as Error).message}`)
      break
    }
    const inv = checkInvariants(s, true)
    if (inv.length) {
      fails.push(`INV ${tag} ${JSON.stringify(a)} :: ${inv.join('; ')}`)
      break
    }
  }
  steps += step
}
console.log(JSON.stringify({ games, steps }), kinds)
const by = new Map<string, string[]>()
for (const f of fails) by.set(f.replace(/seed=\d+ step=\d+/, '').slice(0, 220), [...(by.get(f.replace(/seed=\d+ step=\d+/, '').slice(0, 220)) ?? []), f])
for (const [k, v] of by) console.log(`${v.length}x ${v[0]!.slice(0, 400)}`)
process.exit(fails.length ? 1 : 0)
