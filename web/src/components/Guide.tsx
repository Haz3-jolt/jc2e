// The Guide card: at the top of the decision column it says, in plain words, who acts now, what they decide, why it matters, a tip and what comes next,
// above a roadmap of the turn drawn with the board's printed phase badges. Works for human, bot and Crown seats. Texts: lib/guide (index.ts).
// Brief (the default for returning players) is one line with the acting family's piece and a "More" button; Full (a first game) shows the headline and
// the first step, with Why / Tip / Next, the phase and a turn preview folded behind small buttons so the card stays under about a third of the screen.
// Jargon in the texts is glossed on hover, focus or tap (GuideTerm.tsx, lib/guide/glossary.ts).
import { useEffect, useMemo, useState } from 'preact/hooks'
import { isOver } from '../../../engine/src/engine.js'
import type { GameState } from '../../../engine/src/types.js'
import { familyOfPlayer } from '../lib/families.js'
import { humanize } from '../lib/format.js'
import { effectiveLevel, guideFor, guidePrefs, noteGuideGame, operationRoad, roadmap, setGuidePrefs, type GuideLevel, type GuideView } from '../lib/guide/index.js'
import { turnPreview } from '../lib/guide/preview.js'
import { useStore } from '../lib/store.js'
import { needsHandover, session } from '../session.js'
import { ui } from '../ui.js'
import { Art } from './Art.js'
import { glossify } from '../lib/guide/glossary.js'
import { GlossText, Segs } from './GuideTerm.js'
import { FamilyPiece } from './TablePieces.js'
import { anchorsBBox, focusRect } from './table/view.js'
import { Segmented } from './ui.js'
import '../styles/guide.css'

/** First sentence of a text (for the Brief level). */
export function firstSentence(t: string): string {
  const m = /^(.+?[.!?])(\s|$)/.exec(t.trim())
  return m ? m[1]! : t
}

const STATE_WORD = { now: ' (now)', done: ' (done)', next: ' (later)', skipped: ' (skipped this turn)' } as const

function Road(p: { s: GameState }) {
  const items = roadmap(p.s)
  return (
    <ol class="gd-road" aria-label="The turn, phase by phase">
      {items.map((r) => (
        <li key={r.id} class={`gd-ph ${r.state}`} aria-current={r.state === 'now' ? 'step' : undefined} title={`${r.label}: ${r.summary}`}>
          {r.badge ? <Art k={r.badge} height={34} alt="" fallback={<span class="gd-ph-dot" aria-hidden="true" />} /> : <span class="gd-ph-dot" aria-hidden="true" />}
          <span class="gd-ph-name">{r.label}</span>
          <span class="gd-sr">{STATE_WORD[r.state]}</span>
        </li>
      ))}
    </ol>
  )
}

function OpRoad(p: { s: GameState }) {
  const items = operationRoad(p.s)
  if (!items.length) return null
  return (
    <ol class="gd-road gd-ops" aria-label="Company Operation, office by office">
      {items.map((r) => (
        <li key={r.id} class={`gd-ph ${r.state}`} aria-current={r.state === 'now' ? 'step' : undefined}>
          <Art k={r.badge} height={26} alt="" fallback={<span class="gd-ph-dot" aria-hidden="true" />} />
          <span class="gd-ph-name">{r.label}</span>
          <span class="gd-sr">{STATE_WORD[r.state]}</span>
        </li>
      ))}
    </ol>
  )
}

const CROWN_NOTE =
  'The Crown is the automaton that takes the empty seat in a solo or two-player game. It decides by itself from its Handbook and the top AI card, so it never waits for you. ' +
  'What you can do is trade promise cubes with it for favors when a favor window opens.'

type Panel = 'why' | 'phase' | 'turn' | 'explain'

/** The turn's phases in order with who acts in each (the "What happens this turn" list). */
function TurnPreview(p: { s: GameState }) {
  const items = turnPreview(p.s)
  return (
    <ol class="gd-turn-list" aria-label="What happens this turn">
      {items.map((r) => (
        <li key={r.id} class={`gd-tl ${r.state}`} aria-current={r.state === 'now' ? 'step' : undefined}>
          {r.badge ? <Art k={r.badge} height={26} alt="" fallback={<span class="gd-ph-dot" aria-hidden="true" />} /> : <span class="gd-ph-dot" aria-hidden="true" />}
          <span class="gd-tl-text">
            <b class="gd-tl-name">{r.label}</b>
            <span class="gd-sr">{STATE_WORD[r.state]}</span>
            <span class="gd-tl-who">{r.who}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

function Piece(p: { s: GameState; g: GuideView; size: number }) {
  const fam = p.g.player !== null ? familyOfPlayer(p.s, p.g.player) : null
  return fam ? <span class="gd-piece" aria-hidden="true"><FamilyPiece family={fam.id} size={p.size} design={p.g.player ?? 0} /></span> : null
}

function Body(p: { s: GameState; g: GuideView; botSeat: boolean; panel: Panel | null; onPanel: (x: Panel | null) => void; lastMove?: string; onLess?: () => void; onBrief?: () => void; onFull?: () => void }) {
  const { s, g, botSeat, panel, onPanel } = p
  const t = g.text
  if (!t) return <p class="gd-wait">Waiting for the next decision.</p>
  const name = g.player !== null ? (s.players[g.player]?.name ?? '') : ''
  const seen = new Set<string>() // each glossary term is marked once per card; the step itself (What) claims its terms first
  const whatSegs = glossify(t.what, seen)
  const tab = (id: Panel, label: string) => (
    <button type="button" class={`gd-tab ${panel === id ? 'on' : ''}`} aria-expanded={panel === id} aria-controls="gd-panel" onClick={() => onPanel(panel === id ? null : id)}>{label}</button>
  )
  return (
    <div class="gd-main">
      <div class="gd-now">
        <Piece s={s} g={g} size={34} />
        <div class="gd-now-text">
          <div class="gd-kicker">Now{botSeat ? ', the bot' : g.crown ? ', the Crown' : ''}</div>
          <h3 class="gd-who">{t.who}</h3>
        </div>
        {p.onLess ? <button type="button" class="btn ghost small gd-less" onClick={p.onLess}>Less</button> : null}
        {p.onFull ? <button type="button" class="btn ghost small gd-lvl" title="Keep the Guide open in full for every decision" onClick={p.onFull}>Always full</button> : null}
        {p.onBrief ? <button type="button" class="btn ghost small gd-less gd-lvl" title="Show the Guide as a single line" onClick={p.onBrief}>Brief</button> : null}
      </div>
      <div class="gd-tabs" role="group" aria-label="More about this step">
        {tab('why', t.tip || t.next ? 'Why, tip, next' : 'Why')}
        {g.phase.steps.length ? tab('phase', 'This phase') : null}
        {tab('turn', 'This turn')}
        {p.lastMove ? tab('explain', 'Explain this') : null}
      </div>
      <div class="gd-scroll">
      {botSeat ? (
        <p class="gd-botline"><b>{name} (bot)</b> is deciding<span class="gd-dots" aria-hidden="true">…</span> It plays itself, so watch the Log to see what it chooses. Below is what this step means, worded as it would be put to a player.</p>
      ) : null}
      {panel ? (
        <div class="gd-panel" id="gd-panel">
          {panel === 'why' ? (
            <>
              <p class="gd-why"><span class="gd-k">Why</span>{" "}<GlossText text={t.why} seen={seen} /></p>
              {t.tip ? <p class="gd-tip"><span class="gd-k">Tip</span>{" "}<GlossText text={t.tip} seen={seen} /></p> : null}
              {t.next ? <p class="gd-next"><span class="gd-k">Next</span>{" "}<GlossText text={t.next} seen={seen} /></p> : null}
              {g.crown ? <p class="gd-crown"><span class="gd-k">The Crown</span>{" "}{CROWN_NOTE}</p> : null}
            </>
          ) : null}
          {panel === 'phase' ? (
            <div class="gd-phase">
              <p class="gd-phase-h"><b>{g.phase.title}.</b> <GlossText text={g.phase.summary} seen={seen} /></p>
              <ol>{g.phase.steps.map((x, i) => <li key={i}><GlossText text={x} seen={seen} /></li>)}</ol>
            </div>
          ) : null}
          {panel === 'turn' ? (
            <div class="gd-preview">
              <p class="gd-phase-h"><b>What happens this turn</b>, in order, and who acts.</p>
              <TurnPreview s={s} />
            </div>
          ) : null}
          {panel === 'explain' && p.lastMove ? (
            <p class="gd-explain"><span class="gd-k">Last move</span>{" "}<GlossText text={p.lastMove} seen={seen} /></p>
          ) : null}
        </div>
      ) : null}
      <p class="gd-what"><span class="gd-k">What</span>{" "}<Segs segs={whatSegs} /></p>
      </div>
    </div>
  )
}

const words = (x: string): string[] => x.toLowerCase().replace(/£/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 3)
/** The Guide never says again what the decision card above/below it already says: true when (almost) every long word of `what` is in the card's prompt or the headline. */
export function restates(what: string, ...shown: string[]): boolean {
  const w = words(what)
  if (w.length < 3) return false
  const have = new Set(shown.flatMap(words))
  return w.filter((x) => have.has(x)).length / w.length >= 0.6
}

/** Brief: one line with the family piece, the headline and (unless the decision card already says it) the first sentence of the step, and a More button. */
function BriefLine(p: { s: GameState; g: GuideView; botSeat: boolean; onMore: () => void }) {
  const { s, g } = p
  const t = g.text
  if (!t) return <p class="gd-wait">Waiting for the next decision.</p>
  const first = firstSentence(t.what)
  const prompt = humanize(s.pending?.prompt ?? '')
  const what = restates(first, prompt, t.who) ? '' : first
  return (
    <div class="gd-brief" title={`${t.who}. ${first}`}>
      <Piece s={s} g={g} size={26} />
      <span class="gd-brief-text">
        <span class="gd-kicker">Now{p.botSeat ? ', the bot' : g.crown ? ', the Crown' : ''}</span>{" "}
        <b class="gd-brief-who">{t.who}</b>
        {what ? <span class="gd-brief-what"> {what}</span> : null}
      </span>
      <button type="button" class="btn ghost small gd-morebtn" aria-expanded={false} onClick={p.onMore}>More</button>
    </div>
  )
}

export function Guide(props: { /** the spectate feed's description of the last bot / Crown move; shows an "Explain this" button when given */ lastMove?: string | null; /** the table screen's floating dock: a style hook (`is-compact`); the dock hides the card bar's level switch, so a Brief / Full button sits in the card body instead */ compact?: boolean }) {
  const sess = useStore(session, (x) => x)
  const prefs = useStore(guidePrefs, (x) => x)
  const st = sess.state
  const pid = st?.pending?.id ?? -1
  const g = useMemo(() => (st ? guideFor(st, sess.seatKinds) : null), [st, pid, sess.seatKinds])
  const human = !!g && g.player !== null && sess.seatKinds[g.player] === 'human'
  const focusKey = g ? `${pid}|${g.focus.join(',')}` : ''
  const gameKey = String(sess.setup?.seed ?? sess.config?.seed ?? 'game')
  // A returning player has had the Guide in an earlier game: the card then defaults to Brief.
  const returning = useMemo(() => noteGuideGame(gameKey), [gameKey])
  const level = effectiveLevel(prefs, returning) // `compact` (the dock) only changes the chrome, not the level: a first game still gets Full
  const [panel, setPanel] = useState<Panel | null>(null)
  const [moreFor, setMoreFor] = useState<number | null>(null)

  // Camera: when the guide names board areas and the decision's own view frames nothing, bring them into view (the table follows ui boardTargets.focus, so
  // a decision that sets it, or hotspots, always wins).
  useEffect(() => {
    if (!prefs.on || !g || !human || !g.focus.length) return
    const names = g.focus
    const timer = setTimeout(() => {
      const bt = ui.get().boardTargets
      if (bt.focus?.length || (bt.anchors && Object.keys(bt.anchors).length)) return
      const box = anchorsBBox(names)
      if (box) focusRect(box, 140, true)
    }, 80)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, prefs.on, human])

  if (!st || isOver(st) || needsHandover(sess) || !g) return null
  const botSeat = g.bot
  if (!prefs.on) {
    return (
      <section class="guide off" aria-label="Guide">
        <div class="gd-bar">
          <h2 class="gd-title">Guide</h2><span class="gd-state muted small">off</span>
          <span class="grow" />
          <button type="button" class="btn small" onClick={() => setGuidePrefs({ on: true })}>Turn on</button>
        </div>
      </section>
    )
  }
  const collapsed = prefs.collapsed
  const brief = level === 'brief'
  const expanded = brief && moreFor === pid // "More" on a Brief card: this decision only, in Full form
  const lastMove = props.lastMove || undefined
  return (
    <section class={`guide ${props.compact ? 'is-compact' : ''} ${brief && !expanded ? 'is-brief' : 'is-full'} ${botSeat ? 'is-bot' : ''} ${g.crown ? 'is-crown' : ''} ${collapsed ? 'collapsed' : ''}`} aria-label="Guide" data-guide-kind={g.kind ?? ''} data-guide-level={level}>
      <div class="gd-bar">
        <h2 class="gd-title">Guide</h2>
        <span class="gd-turn muted small">Turn {st.turn}, {g.phase.title}</span>
        <span class="grow" />
        {!collapsed ? <Segmented<GuideLevel> label="Level of detail" value={level} onChange={(v) => { setMoreFor(null); setGuidePrefs({ level: v }) }} options={[{ value: 'brief', label: 'Brief' }, { value: 'full', label: 'Full' }]} /> : null}
        <button type="button" class="btn ghost small gd-collapse" aria-expanded={!collapsed} aria-controls="guide-body" onClick={() => setGuidePrefs({ collapsed: !collapsed })}>{collapsed ? 'Show' : 'Hide'}</button>
        <button type="button" class="btn ghost small" title="Turn the Guide off (you can turn it back on)" onClick={() => setGuidePrefs({ on: false })}>Off</button>
      </div>
      {collapsed ? (
        <p class="gd-line" aria-live="polite">{g.text ? <><b>Now:</b> {g.text.who}</> : 'Waiting for the next decision.'}</p>
      ) : (
        <div id="guide-body">
          {props.compact && brief && !expanded ? null : <><Road s={st} /><OpRoad s={st} /></>}
          <div class="gd-live" aria-live="polite" aria-atomic="false">
            {brief && !expanded ? (
              <BriefLine s={st} g={g} botSeat={botSeat} onMore={() => setMoreFor(pid)} />
            ) : (
              <Body s={st} g={g} botSeat={botSeat} panel={panel} onPanel={setPanel} lastMove={lastMove} onLess={expanded ? () => setMoreFor(null) : undefined} onBrief={!brief ? () => setGuidePrefs({ level: 'brief' }) : undefined} onFull={expanded ? () => { setMoreFor(null); setGuidePrefs({ level: 'full' }) } : undefined} />
            )}
          </div>
        </div>
      )}
    </section>
  )
}
