// New game in three full-screen steps (DESIGN.md): I. The Scenario (hovering one moves the whole map to where it begins), II. The Mode, III. The Families.
// Everything is selection among the setup options the old Setup screen offered; agent settings live in the Advanced fold.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { SCENARIOS } from '../../../../engine/src/data/index.js'
import { newGame } from '../../../../engine/src/engine.js'
import type { CrownDifficulty, GameState, ScenarioId } from '../../../../engine/src/types.js'
import { BOARD_H, BOARD_W } from '../../boardLayout.js'
import { RegionPieces } from '../table/layers/map_regions.js'
import { OrderPieces } from '../table/layers/map_orders.js'
import '../../styles/pieces.css'
import '../../styles/table.css'
import '../../styles/table_map.css'
import { assetPath } from '../../lib/assets.js'
import { familyColor } from '../../lib/familyColors.js'
import { FAMILIES, familyById, nextFreeFamily, type FamilyId } from '../../lib/families.js'
import { PLAYER_ONLY } from '../../lib/flags.js'
import { defaultSetup, startGame, type Mode, type NewGameSetup, type SeatConfig } from '../../session.js'
import { AgentSetupOptions, DEFAULT_AGENT } from '../AgentSetup.js'
import { MapBackdrop } from './TitleMenu.js'
import { InkChoice } from './ink.js'
import { Cameo, Diamond, NavWord, ROMAN } from './menu_bits.js'

type Step = 0 | 1 | 2
const STEP_NAMES = ['The Scenario', 'How you play', 'The Families']

// ── scenario facts (the scenario cards' text, rules p4; engine data/index.ts SCENARIOS) ──
interface ScenView { id: ScenarioId; title: string; year: string; lede: string; facts: [string, string][]; laws: string[]; fx: number; fy: number; z: number }
const SCEN: ScenView[] = [
  { id: '1710', title: '1710 Early Company', year: '1710', fx: 0.66, fy: 0.36, z: 2.6, laws: ['law_royal_protection'],
    lede: 'The Company clings to a handful of coastal factories. India is a patchwork of sovereign powers, and London expects returns. Play this one first.',
    facts: [['coins/coin_5_front', '£3 in every Company treasury'], ['icons/icon_company_share', 'Standing above £10, no Debt'], ['icons/icon_military_affairs', 'One regiment in each Army'], ['icons/icon_shipping', 'No Company ships at sea'], ['icons/icon_eic_seal', 'Five turns, 3 to 6 families']] },
  { id: '1758', title: '1758 Company Under Siege', year: '1758', fx: 0.88, fy: 0.2, z: 3.1, laws: ['law_calico_acts'],
    lede: 'Bengal is in Company hands after Plassey, the treasury is in debt, and rivals at home want the monopoly broken. For players who know the 1710 game.',
    facts: [['coins/coin_5_front', '£4 in every Company treasury'], ['icons/icon_company_share', 'Standing above £12, 3 Debt'], ['icons/icon_dome_tower', 'Bengal under Company control'], ['icons/icon_shipping', 'One Company ship in the East Indian sea'], ['icons/icon_eic_seal', 'Five turns, from turn 3']] },
  { id: '1813', title: '1813 Post Monopoly', year: '1813', fx: 0.77, fy: 0.4, z: 2.0, laws: ['law_deregulation', 'law_calico_acts'],
    lede: 'The monopoly is gone. Private firms trade beside the Company, China is open, and every Presidency is held. The most advanced scenario, best with five or six.',
    facts: [['coins/coin_5_front', '£3 in every Company treasury'], ['icons/icon_dome_tower', 'All three home regions held'], ['icons/icon_military_affairs', 'Two regiments in each Army'], ['icons/icon_shipping', 'A Company ship in every sea'], ['icons/icon_export', 'Private firms, and China open']] },
  { id: 'long_1710', title: 'Long 1710', year: '1710', fx: 0.78, fy: 0.62, z: 2.4, laws: ['law_royal_protection'],
    lede: 'The whole history from the early factories onward, with the vote on Deregulation along the way. About twice as long as 1710.',
    facts: [['coins/coin_5_front', '£3 in every Company treasury'], ['icons/icon_company_share', 'Standing above £10, no Debt'], ['icons/icon_military_affairs', 'One regiment in each Army'], ['icons/icon_vote', 'A vote on Deregulation later on'], ['icons/icon_eic_seal', 'Up to eight turns']] },
]
const MODES: { id: Mode; label: string; blurb: string; icons: string[] }[] = [
  { id: 'std', label: 'The Company', blurb: PLAYER_ONLY ? 'Three to six families passing one device round the table.' : 'You and two to five AI families run the Company together, and against each other.', icons: ['eic_seal'] },
  { id: 'solo', label: 'Alone against the Crown', blurb: 'One family against the Crown, by the solo rules.', icons: ['crown'] },
  { id: 'two', label: 'Two against the Crown', blurb: 'Two people share the table with the Crown.', icons: ['eic_seal', 'crown'] },
]
/** Icons printed as dark glyphs: shown as a light engraving on the dark desk. */
const DARK_ICON = /icon_(crown|company_share|military_affairs|shipping|vote|export)$/
const LAW_NAME: Record<string, string> = { law_royal_protection: 'Royal Protection', law_calico_acts: 'the Calico Acts', law_deregulation: 'Deregulation' }
const famName = (id: string | undefined): string => familyById(id)?.name ?? ''
const seatsFor = (mode: Mode): SeatConfig[] => {
  const d = defaultSetup().seats
  return mode === 'solo' ? [{ ...d[0]!, kind: 'human' }] : mode === 'two' ? [{ ...d[0]!, kind: 'human' }, { ...d[1]!, kind: 'human' }] : d
}

export function NewGame(p: { onBack: () => void }) {
  const [step, setStep] = useState<Step>(0)
  const [setup, setSetup] = useState<NewGameSetup>(() => defaultSetup())
  const patch = (x: Partial<NewGameSetup>) => setSetup((s) => ({ ...s, ...x }))
  const back = () => (step === 0 ? p.onBack() : setStep((step - 1) as Step))
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as Element)?.closest?.('input,select,textarea')) back() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [step])
  const scenName = SCEN.find((s) => s.id === setup.scenario)?.title ?? SCENARIOS[setup.scenario].name
  if (step === 0) return <ScenarioStep value={setup.scenario} onPick={(scenario) => patch({ scenario })} onBack={back} onNext={() => setStep(1)} />
  const tooFew = setup.mode === 'std' && setup.seats.length < 3
  return (
    <main class="mn-screen" key={step}>
      <MapBackdrop dim />
      <div class="mn-panel wide">
        <StepNav step={step} />
        <div class="mn-step-body">
          {step === 1 ? <ModeStep setup={setup} patch={patch} /> : <FamiliesStep setup={setup} patch={patch} />}
        </div>
        <footer class="mn-foot-bar rule">
          <NavWord dir="back" onClick={back}>Back</NavWord>
          <div class="mn-foot-right">
            <span class="mn-hint">{scenName}</span>
            {step === 1 ? <NavWord dir="next" onClick={() => setStep(2)}>Next: the families</NavWord> : <NavWord dir="next" disabled={tooFew} onClick={() => startGame(setup)}>Start the game</NavWord>}
          </div>
        </footer>
      </div>
    </main>
  )
}

function StepNav(p: { step: Step }) {
  return (
    <nav class="mn-steps" aria-label="New game">
      <ol>
        {STEP_NAMES.map((n, i) => (
          <>
            {i > 0 ? <Diamond class="mn-step-sep" solid /> : null}
            <li key={n} class={i < p.step ? 'done' : ''} aria-current={i === p.step ? 'step' : undefined}><span class="mn-step-r">{ROMAN[i]}.</span>{n}</li>
          </>
        ))}
      </ol>
    </nav>
  )
}

const iconImg = (icon: string) => <img src={assetPath(`${icon}.webp`)} alt="" class={DARK_ICON.test(icon) ? 'dk' : undefined} />

/** A fresh game of each scenario, made once: what its board looks like at the start (four seats; the map does not depend on the seats). */
const SCEN_STATE: Partial<Record<ScenarioId, GameState>> = {}
const scenState = (id: ScenarioId): GameState => (SCEN_STATE[id] ??= newGame({ scenario: id, players: 4, seed: 1 }))

// ── I. The Scenario: the whole screen is the map; hovering a scenario moves it to where that Company begins ──
function ScenarioStep(p: { value: ScenarioId; onPick: (id: ScenarioId) => void; onBack: () => void; onNext: () => void }) {
  const [shown, setShown] = useState<ScenarioId>(p.value)
  const [fade, setFade] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const map = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const btns = useRef<Record<string, HTMLButtonElement | null>>({})
  const [markY, setMarkY] = useState<number | null>(null)
  const [view, setView] = useState<ScenView>(SCEN.find((s) => s.id === p.value)!)
  // Each scenario has one fixed view. The map keeps one layout width (the closest zoom) and reaches each view by a single
  // translate+scale transform, so zoom and pan glide together (owner, round 13: the map "flickers ... back and forth between 2 points":
  // the width used to snap while the position eased).
  const pan = (s: ScenView) => {
    const st = stage.current, m = map.current
    if (!st || !m) return
    const W = st.clientWidth, H = st.clientHeight
    const widthOf = (v: ScenView) => Math.max(W * v.z, (H * 1.15 * 3400) / 1721)
    const full = Math.max(...SCEN.map(widthOf)), mw = widthOf(s), mh = (mw * 1721) / 3400
    const tx = Math.min(0, Math.max(W - mw, W * 0.68 - s.fx * mw)), ty = Math.min(0, Math.max(H - mh, H * 0.5 - s.fy * mh))
    m.style.width = `${full}px`
    m.style.transform = `translate(${tx}px, ${ty}px) scale(${mw / full})`
    m.style.setProperty('--k', String(full / BOARD_W))
  }
  // hover previews a scenario only once the pointer rests on it, and leaving the list goes back to the chosen one after a pause,
  // so sweeping across the list never swings the map between views
  const hoverT = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showSoon = (id: ScenarioId, ms: number) => {
    if (hoverT.current) clearTimeout(hoverT.current)
    hoverT.current = setTimeout(() => { hoverT.current = null; setShown(id) }, ms)
  }
  useEffect(() => () => { if (hoverT.current) clearTimeout(hoverT.current) }, [])
  useLayoutEffect(() => {
    const s = SCEN.find((x) => x.id === shown)!
    pan(s)
    setFade(true)
    const t = setTimeout(() => { setView(s); setFade(false) }, 240)
    const b = btns.current[shown], ul = listRef.current
    if (b && ul) { const r = b.getBoundingClientRect(), u = ul.getBoundingClientRect(); setMarkY(r.top - u.top + r.height / 2) }
    return () => clearTimeout(t)
  }, [shown])
  useEffect(() => {
    const m = map.current
    if (m) { m.style.transition = 'none'; pan(view); requestAnimationFrame(() => { m.style.transition = '' }) }
    const ro = new ResizeObserver(() => pan(SCEN.find((x) => x.id === shown)!))
    if (stage.current) ro.observe(stage.current)
    btns.current[p.value]?.focus({ preventScroll: true })
    return () => ro.disconnect()
  }, [])
  const ids = SCEN.map((s) => s.id)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.target as Element).closest('.mn-scen-left')) { e.preventDefault(); p.onPick(shown); p.onNext(); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const i = (ids.indexOf(shown) + (e.key === 'ArrowDown' ? 1 : ids.length - 1)) % ids.length
    btns.current[ids[i]!]?.focus()
  }
  return (
    <main class="mn-scen" ref={stage} onKeyDown={onKey}>
      <div class="mn-scen-map" ref={map} style={{ backgroundImage: `url(${assetPath('board/table.webp')})` }} aria-hidden="true">
        {/* the scenario's own setup on the map (owner, round 13: "some pieces like closed order and tower levels as appropriate"): its towers, domes,
            flags and closed orders, drawn by the table's own layers from a fresh game of that scenario */}
        <div class="mn-scen-pieces table-stage" key={shown} style={{ width: `${BOARD_W}px`, height: `${BOARD_H}px` }}>
          <RegionPieces s={scenState(shown)} />
          <OrderPieces s={scenState(shown)} />
        </div>
      </div>
      <div class="mn-scen-shade" aria-hidden="true" />
      <div class="mn-vig" aria-hidden="true" />
      <div class={`mn-scen-year${fade ? ' out' : ''}`} aria-hidden="true">{view.year}</div>
      <div class="mn-scen-left">
        <div class="mn-step-r big">I. The Scenario</div>
        <h2 class="mn-screen-title">Where does the Company begin?</h2>
        <ul class="mn-list sm" ref={listRef} onMouseLeave={() => showSoon(p.value, 450)}>
          {markY !== null ? <Diamond class="mn-mark" style={{ transform: `translate(0, ${markY}px) translateY(-50%)` }} /> : null}
          {SCEN.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                ref={(el) => { btns.current[s.id] = el }}
                class={`mn-item${s.id === shown ? ' on' : ''}`}
                aria-pressed={s.id === p.value}
                onMouseEnter={() => showSoon(s.id, 140)}
                onFocus={() => { if (hoverT.current) clearTimeout(hoverT.current); setShown(s.id) }}
                onClick={() => { if (hoverT.current) clearTimeout(hoverT.current); setShown(s.id); p.onPick(s.id) }}
                onDblClick={() => { p.onPick(s.id); p.onNext() }}
              >
                {s.title}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div class={`mn-scen-right${fade ? ' out' : ''}`} aria-live="polite">
        <p class="mn-scen-lede">{view.lede}</p>
        <ul class="mn-scen-facts">
          {view.facts.map(([icon, text]) => <li key={text}>{iconImg(icon)}<span>{text}</span></li>)}
        </ul>
        <div class="mn-scen-laws">{view.laws.map((l) => <img key={l} src={assetPath(`cards/${l}.webp`)} alt={`In force at the start: ${LAW_NAME[l] ?? l}`} />)}</div>
      </div>
      <div class="mn-scen-foot">
        <NavWord dir="back" onClick={p.onBack}>Back</NavWord>
        <NavWord dir="next" onClick={p.onNext}>Next: how you play</NavWord>
      </div>
    </main>
  )
}

// ── II. How you play: engraved plates, the chosen one with a red ribbon (round 3) ──
const Corner = (p: { at: string }) => <span class={`mn-mode-c ${p.at}`} aria-hidden="true"><svg viewBox="0 0 10 10"><path d="M5 0L10 5L5 10L0 5Z" fill="currentColor" /></svg></span>
function ModeStep(p: { setup: NewGameSetup; patch: (x: Partial<NewGameSetup>) => void }) {
  const { setup } = p
  const setMode = (mode: Mode) => p.patch({ mode, seats: seatsFor(mode), ...(mode === 'std' ? {} : { draftSetup: false }) })
  return (
    <>
      <h2 class="mn-screen-title">How will you play?</h2>
      <p class="mn-sub">With the Company’s other families, or against the Crown.</p>
      <div class="mn-modes">
        {MODES.map((m) => (
          <button key={m.id} type="button" class="mn-mode" aria-pressed={setup.mode === m.id} onClick={() => setMode(m.id)}>
            <span class="mn-mode-rib" aria-hidden="true" />
            <Corner at="tl" /><Corner at="tr" /><Corner at="bl" /><Corner at="br" />
            <span class="mn-mode-ic">{m.icons.map((n, i) => <span key={i}>{iconImg(`icons/icon_${n}`)}</span>)}</span>
            <span class="mn-mode-txt"><span class="mn-mode-t">{m.label}</span><span class="mn-mode-d">{m.blurb}</span></span>
          </button>
        ))}
      </div>
      {setup.mode !== 'std' ? (
        <div class="mn-opts">
          <div class="mn-opt"><span>The Crown plays at</span><InkChoice<CrownDifficulty> label="Crown difficulty" value={setup.difficulty} options={[{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }, { value: 'expert', label: 'Expert' }]} onChange={(difficulty) => p.patch({ difficulty })} /></div>
          <div class="mn-opt"><span>Deal the setup cards at random</span><InkChoice label="Deal the setup cards at random" value={setup.crownRandomDeal} options={[{ value: true, label: 'Yes' }, { value: false, label: 'No' }]} onChange={(crownRandomDeal) => p.patch({ crownRandomDeal })} /></div>
        </div>
      ) : null}
    </>
  )
}

// ── III. The Families: each family's real board laid on the desk (round 3, A) ──
const TILT = ['-1.2deg', '.9deg', '.7deg', '-.8deg', '1deg', '-.6deg', '.5deg']
function FamiliesStep(p: { setup: NewGameSetup; patch: (x: Partial<NewGameSetup>) => void }) {
  const { setup, patch } = p
  const std = setup.mode === 'std'
  const [picking, setPicking] = useState<number | null>(null)
  useEffect(() => {
    if (picking === null) return
    // Esc and a click outside close the picker before anything else (the step's own Esc goes back a step)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); setPicking(null) } }
    const down = (e: PointerEvent) => { const t = e.target as Element; if (!t.closest('.mn-pick') && !t.closest('.mn-board[aria-expanded="true"]')) setPicking(null) }
    addEventListener('keydown', key, true)
    addEventListener('pointerdown', down, true)
    requestAnimationFrame(() => (document.querySelector('.mn-pick button[aria-pressed="true"]') as HTMLElement | null)?.focus())
    return () => { removeEventListener('keydown', key, true); removeEventListener('pointerdown', down, true) }
  }, [picking])
  const setSeat = (i: number, x: Partial<SeatConfig>) => patch({ seats: setup.seats.map((s, k) => (k === i ? { ...s, ...x } : s)) })
  const pickFamily = (i: number, fam: FamilyId) => {
    const mine = setup.seats[i]!
    if (mine.family === fam) return setPicking(null)
    const rename = (seat: SeatConfig, to: string | undefined): SeatConfig => ({ ...seat, family: to, name: !seat.name || seat.name === famName(seat.family) ? famName(to) : seat.name })
    patch({ seats: setup.seats.map((seat, k) => (k === i ? rename(seat, fam) : seat.family === fam ? rename(seat, mine.family) : seat)) })
    setPicking(null)
  }
  const addSeat = () => {
    if (setup.seats.length >= 6) return
    const family = nextFreeFamily(setup.seats.map((s) => s.family))
    patch({ seats: [...setup.seats, PLAYER_ONLY ? { name: famName(family), kind: 'human', family } : { name: famName(family), kind: 'agent', agent: DEFAULT_AGENT, family }] })
  }
  const removeSeat = (i: number) => { if (setup.seats.length > 3) patch({ seats: setup.seats.filter((_, k) => k !== i) }) }
  const canChooseKind = (std || setup.mode === 'two') && !PLAYER_ONLY
  const hasAgents = setup.seats.some((s, i) => s.kind === 'agent' && (std || (setup.mode === 'two' && i < 2)))
  const count = setup.seats.length + (std ? 0 : 1)
  return (
    <>
      <h2 class="mn-screen-title">Who sits at the table?</h2>
      <p class="mn-sub">{std ? 'Between three and six families, each with its board. Choose which one is yours.' : setup.mode === 'solo' ? 'Your family, with the Crown across the table.' : 'Your two families, with the Crown across the table.'}</p>
      <ol class={`mn-boards${count > 4 ? ' three' : ''}`}>
        {setup.seats.map((seat, i) => {
          const fam = familyById(seat.family) ?? FAMILIES[i]!
          const you = seat.kind === 'human'
          return (
            <li key={i} class={`mn-seat${you ? ' you' : ' ai'}`}>
              <button type="button" class="mn-board" style={{ '--rot': TILT[i], backgroundImage: `url(${assetPath(`mats/family_${fam.id}_board.webp`)})` }} aria-expanded={picking === i} aria-label={`The ${fam.name} family board. Choose another family`} onClick={() => setPicking(picking === i ? null : i)} />
              <div class="mn-plate">
                <div class="mn-who">The {fam.name} family<small>{you ? 'Played by you' : 'Played by an AI'}</small></div>
                <div class="mn-plate-act">
                  {canChooseKind ? <InkChoice label={`Who plays the ${fam.name} family`} value={you ? 'you' : 'ai'} options={[{ value: 'you', label: 'You' }, { value: 'ai', label: 'AI' }]} onChange={(v) => setSeat(i, v === 'you' ? { kind: 'human' } : { kind: 'agent', agent: seat.agent ?? DEFAULT_AGENT })} /> : null}
                  {std && setup.seats.length > 3 ? <button type="button" class="mn-x" onClick={() => removeSeat(i)} aria-label={`Remove the ${fam.name} family`}>Remove</button> : null}
                </div>
              </div>
              {picking === i ? (
                <div class="mn-pick" role="group" aria-label={`Choose the family for seat ${ROMAN[i]}`}>
                  {FAMILIES.map((f) => {
                    const by = setup.seats.findIndex((s, k) => k !== i && s.family === f.id)
                    return (
                      <button key={f.id} type="button" aria-pressed={f.id === fam.id} onClick={() => pickFamily(i, f.id as FamilyId)} title={by >= 0 ? `Swaps with the ${famName(setup.seats[by]!.family)} seat` : undefined}>
                        <Cameo family={f.id} size={26} face={FAMILIES.indexOf(f) * 3} /><span>{f.name}{by >= 0 ? <small>Seated, will swap</small> : null}</span>
                      </button>
                    )
                  })}
                </div>
              ) : null}
            </li>
          )
        })}
        {!std ? (
          <li class="mn-seat crown">
            <div class="mn-board static" style={{ '--rot': TILT[setup.seats.length], backgroundImage: `url(${assetPath('mats/crown_board.webp')})` }} role="img" aria-label="The Crown board" />
            <div class="mn-plate"><div class="mn-who">The Crown<small>Plays by its own Handbook</small></div></div>
          </li>
        ) : null}
      </ol>
      {std && setup.seats.length < 6 ? <button type="button" class="mn-more" onClick={addSeat}>Seat another family</button> : null}
      <details class="mn-adv">
        <summary>Advanced</summary>
        <div class="mn-opt"><span>Seed</span><input class="mn-seed" value={setup.seed} inputMode="numeric" onInput={(e) => patch({ seed: Number((e.currentTarget as HTMLInputElement).value) || 0 })} aria-label="Seed" /><button type="button" class="mn-btn text sm" onClick={() => patch({ seed: Math.floor(Math.random() * 1e6) })}>New seed</button></div>
        {std ? <div class="mn-opt"><span>Draft the starting positions</span><InkChoice label="Draft the starting positions" value={setup.draftSetup} options={[{ value: true, label: 'Yes' }, { value: false, label: 'No' }]} onChange={(draftSetup) => patch({ draftSetup })} /></div> : null}
        {hasAgents ? <div class="mn-adv-agents"><AgentSetupOptions setup={setup} patch={patch} /></div> : null}
      </details>
    </>
  )
}

export const _familyColorForTests = familyColor
