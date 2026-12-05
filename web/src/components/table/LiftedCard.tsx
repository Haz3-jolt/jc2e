// The lifted card (design pass 2, owner direction 2026-12-05): when a decision is about a printed card, the card is picked up off the table, turned to
// face you and held while you decide; the choices sit beside it (lift_specs.ts says which card and which choices). A card someone gains travels down
// to that family's chip in the bottom row, where the office cards a family holds are kept. Office actions played on the board keep their card in hand
// at the side ('aside'): click it to look at it closely and turn it over.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Action, GameState } from '../../../../engine/src/types.js'
import { asset, assetPath, assetUrl, cardKey, cardUrl } from '../../lib/assets.js'
import { assignFamilies } from '../../lib/families.js'
import { cardTitle, faceKey, isLandscape } from '../../lib/cardfaces.js'
import { officeName } from '../../lib/format.js'
import { useStore } from '../../lib/store.js'
import { act, session } from '../../session.js'
import { FamilyPiece } from '../TablePieces.js'
import { dock } from './dock_state.js'
import { liftSpec, type LiftCard, type LiftChoice, type LiftSpec, type Visual, type VoteTally } from './lift_specs.js'
import '../../styles/tokens.css'
import '../../styles/lifted_card.css'

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const boardEl = (c: LiftCard | undefined): HTMLElement | null => (c?.office ? (document.querySelector(`.of-o-${c.office}`) as HTMLElement | null) : null)
const url = (id: string) => cardUrl(id) ?? assetUrl(faceKey(id)) ?? assetPath(`cards/${id}.webp`)
/** The picture of a lifted card (FrontDecision shows an acting office's card beside its decision). */
export const liftCardUrl = url
export const liftCardDims = (id: string) => dims(id)
/** The card image's own size from the manifest: given to the <img> so the card has its true shape before the picture loads (otherwise the
 *  lift-in measures a card of width 0 and the fan reflows as each picture arrives, which the owner saw as stuck, jumpy animation). */
const dims = (id: string): { width?: number; height?: number } => {
  const e = asset(cardKey(id)) ?? asset(faceKey(id))
  return e?.w && e?.h ? { width: e.w, height: e.h } : {}
}
const nameOf = (c: LiftCard) => (c.office ? officeName(c.office) : cardTitle(c.id))

export function LiftedCard() {
  const s = useStore(session, (x) => x.state)
  const kinds = useStore(session, (x) => x.seatKinds)
  const options = useStore(session, (x) => x.options)
  const narrow = useStore(dock, (x) => x.narrow)
  const p = s?.pending
  const human = !!p && p.player !== null && p.player !== undefined && kinds[p.player] === 'human'
  if (!s || !p || !human) return null
  const spec = liftSpec(s, p, options)
  if (!spec || !spec.cards.length) return null
  const key = `${p.id}:${p.kind}`
  // wide screens: an office acting on the board is a front decision with its card beside it (FrontDecision.tsx; owner, round 12); phones keep the card in hand
  if (spec.mode === 'aside' && !narrow) return null
  return spec.mode === 'aside' ? <Aside key={key} spec={spec} /> : <Held key={key} s={s} spec={spec} />
}

/** Pick the cards up: from where each lies on the board (or from below the table), lift, turn to face you, settle in the hand. */
function useLiftIn(cards: LiftCard[], els: { current: (HTMLElement | null)[] }, root: { current: HTMLElement | null }) {
  // the card is in your hand, so its place on the board is empty while you hold it
  useEffect(() => {
    const hidden = cards.map(boardEl).filter((e): e is HTMLElement => !!e)
    hidden.forEach((e) => { e.style.visibility = 'hidden' })
    return () => hidden.forEach((e) => { e.style.visibility = '' })
  }, [])
  useLayoutEffect(() => {
    const r = root.current?.getBoundingClientRect()
    if (!r) return
    cards.forEach((c, i) => {
      const el = els.current[i]
      if (!el) return
      if (reduced()) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); return }
      const rest = getComputedStyle(el).transform
      const end = el.getBoundingClientRect()
      if (end.width < 4 || end.height < 4) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: i * 90, fill: 'backwards' }); return }
      const b = boardEl(c)?.getBoundingClientRect()
      const from = b && b.width > 4 ? b : new DOMRect(end.left + end.width / 2 - 30, r.bottom + 10, 60, 94)
      const k = from.width / end.width
      const dx = from.left - end.left, dy = from.top - end.top
      el.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${k})`, boxShadow: '0 1px 2px rgb(0 0 0 / .5)', transformOrigin: '0 0' },
        { transform: `translate(${dx}px, ${dy - 18}px) scale(${k * 1.12}) rotate(-5deg)`, boxShadow: '0 14px 24px rgb(0 0 0 / .55)', offset: 0.22, transformOrigin: '0 0' },
        { transform: rest === 'none' ? 'none' : rest, boxShadow: '0 30px 60px rgb(0 0 0 / .65)', transformOrigin: '0 0' },
      ], { duration: 900, delay: i * 90, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' })
    })
    root.current?.querySelector('.lc-scrim')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' })
  }, [])
}

/** One held card; it turns over when it has a printed back (an office's back is its hiring side). */
function CardInHand(p: { c: LiftCard; startBack: boolean; elRef: (e: HTMLButtonElement | null) => void; onClick?: () => void; label?: string; class?: string }) {
  const [back, setBack] = useState(p.startBack && !!p.c.back)
  const me = useRef<HTMLButtonElement | null>(null)
  const turning = useRef(false)
  const rest = useRef('none')
  const click = () => {
    if (p.onClick) return p.onClick()
    const el = me.current
    if (!p.c.back || !el || turning.current) return
    if (reduced()) { setBack((x) => !x); return }
    turning.current = true
    const t = getComputedStyle(el).transform
    rest.current = t === 'none' ? '' : t
    el.animate([{ transform: `perspective(1400px) ${rest.current} rotateY(0deg)`, transformOrigin: '50% 50%' }, { transform: `perspective(1400px) ${rest.current} rotateY(90deg)`, transformOrigin: '50% 50%' }], { duration: 170, easing: 'cubic-bezier(.5,0,.9,.6)' })
      .finished.then(() => setBack((x) => !x))
  }
  useLayoutEffect(() => {
    const el = me.current
    if (!el || !turning.current) return
    el.animate([{ transform: `perspective(1400px) ${rest.current} rotateY(-90deg)`, transformOrigin: '50% 50%' }, { transform: `perspective(1400px) ${rest.current} rotateY(0deg)`, transformOrigin: '50% 50%' }], { duration: 260, easing: 'cubic-bezier(.1,.5,.2,1)' })
      .finished.then(() => { turning.current = false })
  }, [back])
  const id = back ? p.c.back! : p.c.id
  const land = back ? !!p.c.office : isLandscape(id)
  const name = nameOf(p.c)
  return (
    <button type="button" ref={(e) => { me.current = e; p.elRef(e) }} class={`lc-card ${land ? 'land' : ''} ${p.class ?? ''}`} onClick={click}
      aria-label={p.label ?? (p.c.back ? p.c.faceDown && back ? 'A face-down blackmail card. Turn it over to look' : `The ${name} card, ${back ? (p.c.office ? 'hiring side' : 'back') : 'face'} up. Turn it over` : `The ${name} card`)}>
      <img src={url(id)} alt="" {...dims(id)} decoding="async" />
    </button>
  )
}

function VisualOf(p: { s: GameState; v: Visual }) {
  const { s, v } = p
  if ('piece' in v) return <span class="lc-piece"><FamilyPiece family={assignFamilies(s)[v.piece]?.id ?? 'crown'} design={v.piece} size={44} /></span>
  if ('strip' in v) return <img class="lc-strip" src={assetPath(`families/${assignFamilies(s)[v.strip]?.id ?? 'crown'}_head.webp`)} alt="" />
  return <span class="lc-piece"><img src={url(v.card)} alt="" class="lc-mini" /></span>
}

function Held(p: { s: GameState; spec: LiftSpec }) {
  const { s, spec } = p
  const options = useStore(session, (x) => x.options)
  const root = useRef<HTMLDivElement>(null)
  const els = useRef<(HTMLElement | null)[]>([])
  const [leaving, setLeaving] = useState(false)
  // put the decision down to look at the board (owner request 2026-12-05); the card stays in hand at the side until you pick it back up
  const [peek, setPeek] = useState(false)
  const [more, setMore] = useState(false) // the rarer ways to vote, one click away
  useLiftIn(spec.cards, els, root)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || leaving) return
      e.stopImmediatePropagation(); e.preventDefault()
      setPeek((x) => !x)
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [leaving])
  useEffect(() => {
    const st = root.current?.closest('.tshell-stage')
    st?.classList.toggle('lc-on', !peek)
    return () => st?.classList.remove('lc-on')
  }, [peek])
  const peekWord = <button type="button" class="lc-word lc-peekword" onClick={() => setPeek(true)} title="Put the decision down to look at the board (Esc)">Look at the board</button>
  const parked = (
    <button type="button" class="lc-parked" onClick={() => setPeek(false)} tabIndex={peek ? 0 : -1} aria-hidden={!peek} aria-label={`Back to the decision: ${spec.title}`}>
      <span class="lc-parked-stack" style={{ '--n': Math.min(spec.cards.length, 3) }}>
        {spec.cards.slice(0, 3).map((c, i) => <img key={i} src={url(c.faceDown ? c.back! : c.id)} alt="" class={isLandscape(c.id) ? 'land' : ''} style={{ '--k': i, zIndex: 3 - i }} />)}
      </span>
      <span class="lc-parked-t"><span class="lc-parked-n">{spec.title}</span><span class="lc-parked-s">Back to the decision</span></span>
    </button>
  )
  const many = spec.cards.length > 1
  /** Choose: the card goes to whoever now holds it (their chip in the bottom row), back onto the board, or is laid down; then the move is made. */
  const choose = (ch: LiftChoice, made?: Action) => {
    const a = made ?? options[ch.idx]
    if (leaving || !a) return
    setLeaving(true)
    const ci = ch.card !== undefined && ch.card >= 0 ? ch.card : 0
    const el = els.current[ci]
    const dest = ch.to === null ? boardEl(spec.cards[ci]) : ch.to !== undefined ? (document.querySelector(`.matchip[data-seat="${ch.to}"]`) as HTMLElement | null) : null
    root.current?.classList.add('out')
    if (!el || reduced()) { act(a); return }
    const a0 = el.getBoundingClientRect()
    const t0 = getComputedStyle(el).transform
    const r0 = t0 === 'none' ? '' : t0
    els.current.forEach((e, i) => { if (e && i !== ci) e.animate([{ opacity: 1 }, { opacity: 0, transform: `${getComputedStyle(e).transform === 'none' ? '' : getComputedStyle(e).transform} translateY(40px)` }], { duration: 380, easing: 'ease-in', fill: 'forwards' }) })
    let anim: Animation
    if (dest) {
      const b = dest.getBoundingClientRect()
      const k = ch.to === null ? b.width / a0.width : Math.min(b.height * 1.6, 70) / a0.height
      const tx = b.left + b.width / 2 - (a0.left + a0.width / 2), ty = b.top + (ch.to === null ? b.height / 2 : 0) - (a0.top + a0.height / 2)
      anim = el.animate([
        { transform: r0 || 'none', transformOrigin: '50% 50%' },
        { transform: `translate(${tx * 0.15}px, ${ty * 0.15 - 24}px) rotate(3deg) scale(1.03)`, offset: 0.25, transformOrigin: '50% 50%' },
        { transform: `translate(${tx}px, ${ty}px) scale(${k})`, opacity: ch.to === null ? 1 : 0.2, transformOrigin: '50% 50%' },
      ], { duration: 760, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' })
      anim.finished.then(() => { if (ch.to !== null) dest.animate([{ transform: 'translateY(-6px)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' }) })
    } else {
      // played or put away: the card is laid down on the table
      anim = el.animate([
        { transform: r0 || 'none', transformOrigin: '50% 50%' },
        { transform: `${r0} translateY(-12px) scale(1.04)`, offset: 0.3, transformOrigin: '50% 50%' },
        { transform: `${r0} translateY(60px) scale(.85)`, opacity: 0, transformOrigin: '50% 50%' },
      ], { duration: 560, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' })
    }
    anim.finished.then(() => act(a))
  }
  // one line per choice; consecutive choices of one group share a line: its name, then each choice's short word (a vote count), so the
  // reader scans three lines, not seven (progressive disclosure, owner 2026-12-05)
  const List = (q: { list: LiftChoice[] }) => {
    const rows: LiftChoice[][] = []
    for (const ch of q.list) {
      const last = rows[rows.length - 1]
      if (ch.group && last && last[0]!.group === ch.group) last.push(ch)
      else rows.push([ch])
    }
    return (
      <ul class="lc-cands">
        {rows.map((row, n) => {
          const ch = row[0]!
          if (!ch.group) return (
            <li key={n}>
              <button type="button" class={`lc-cand ${ch.visual && 'strip' in ch.visual ? 'strip' : ''}`} disabled={ch.idx < 0 || leaving} onClick={() => choose(ch)}>
                {ch.visual ? <VisualOf s={s} v={ch.visual} /> : null}
                <span class="lc-cand-t"><span class="lc-cand-n">{ch.label}</span>{ch.sub ? <span class="lc-cand-s">{ch.sub}</span> : null}</span>
              </button>
            </li>
          )
          return (
            <li key={n} class="lc-group">
              <span class="lc-cand-t">
                <span class="lc-cand-n">{ch.group}{ch.visual && 'card' in ch.visual ? <img class="lc-inline" src={url(ch.visual.card)} alt="" /> : null}</span>
                <span class="lc-nums" role="group" aria-label={ch.group}>
                  {row.map((c, k) => (
                    <button key={k} type="button" class="lc-num" disabled={c.idx < 0 || leaving} onClick={() => choose(c)} aria-label={`${c.label}${c.sub ? `, ${c.sub}` : ''}`} title={c.sub}>
                      <span class="lc-num-n">{c.short ?? c.label}</span>{c.sub ? <span class="lc-num-s">{c.sub}</span> : null}
                    </button>
                  ))}
                </span>
              </span>
            </li>
          )
        })}
      </ul>
    )
  }
  if (many) {
    const loose = spec.choices.filter((c) => c.card === undefined || c.card < 0)
    const n = spec.cards.length
    return (
      <div class={`lc many jc-dark ${peek ? 'peek' : ''}`} ref={root} role="dialog" aria-label={spec.title}>
        <div class="lc-scrim" aria-hidden="true" />
        {parked}
        <div class="lc-spread" style={{ '--n': n }} inert={peek}>
          <div class="lc-head"><h2 class="lc-t">{spec.title}</h2>{spec.sub ? <p class="lc-s">{spec.sub}</p> : null}{peekWord}</div>
          <div class="lc-fan">
            {spec.cards.map((c, i) => {
              const mine = spec.choices.filter((ch) => ch.card === i)
              const one = mine.length === 1 ? mine[0]! : null
              return (
                <figure key={c.id + i} class="lc-slot" style={{ '--i': i - (n - 1) / 2 }}>
                  <CardInHand c={c} startBack={!!c.faceDown} elRef={(e) => { els.current[i] = e }} onClick={one ? () => choose(one) : undefined}
                    label={one ? `${nameOf(c)}. ${one.label}` : undefined} />
                  {mine.length ? (
                    <figcaption class="lc-words">
                      {mine.map((ch, k) => <button key={k} type="button" class={`lc-word ${ch.quiet ? 'quiet' : ''}`} disabled={ch.idx < 0 || leaving} onClick={() => choose(ch)}>{ch.label}</button>)}
                    </figcaption>
                  ) : null}
                </figure>
              )
            })}
          </div>
          {loose.length ? <div class="lc-loose"><List list={loose} /></div> : null}
        </div>
      </div>
    )
  }
  const c = spec.cards[0]!
  return (
    <div class={`lc jc-dark ${peek ? 'peek' : ''}`} ref={root} role="dialog" aria-label={spec.title}>
      <div class="lc-scrim" aria-hidden="true" />
      {parked}
      <div class="lc-hand" inert={peek}>
        <div class="lc-held">
          <CardInHand c={c} startBack={!!c.office || !!c.faceDown} elRef={(e) => { els.current[0] = e }} />
          {c.back ? <span class="lc-turn" aria-hidden="true">Click the card to turn it over</span> : null}
        </div>
        <div class={`lc-say ${spec.choices.length > 6 ? 'dense' : ''}`}>
          <h2 class="lc-t">{spec.title}</h2>
          {spec.sub ? <p class="lc-s">{spec.sub}</p> : null}
          {spec.vote ? <Tally v={spec.vote} leaving={leaving} cast={(a) => choose({ label: '', idx: -1 }, a)} /> : null}
          {spec.vote && spec.choices.length ? (
            more ? <div class="lc-more"><List list={spec.choices} /></div>
              : <button type="button" class="lc-word quiet lc-morew" onClick={() => setMore(true)}>Vote on another player’s behalf</button>
          ) : spec.choices.length ? <List list={spec.choices} /> : null}
          {peekWord}
        </div>
      </div>
    </div>
  )
}

/** The acting office's card, held at the side of the table while you play on the board; click to look closely (and turn it over), then put it back. */
function Aside(p: { spec: LiftSpec }) {
  const c = p.spec.cards[0]!
  const root = useRef<HTMLDivElement>(null)
  const els = useRef<(HTMLElement | null)[]>([])
  const [look, setLook] = useState(false)
  useLiftIn([c], els, root)
  useEffect(() => {
    if (!look) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); setLook(false) } }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [look])
  return (
    <div class={`lc-aside jc-dark ${look ? 'look' : ''}`} ref={root}>
      {look ? <div class="lc-scrim" aria-hidden="true" onClick={() => setLook(false)} /> : null}
      {look ? (
        <div class="lc-aside-look">
          <CardInHand key="big" c={c} startBack={false} elRef={(e) => { els.current[0] = e }} />
          <span class="lc-turn">{c.back ? 'Click the card to turn it over.' : ''} <button type="button" class="lc-word" onClick={() => setLook(false)}>Put it down</button></span>
        </div>
      ) : (
        <div class="lc-aside-hold">
          <CardInHand key="small" c={c} startBack={false} elRef={(e) => { els.current[0] = e }} onClick={() => setLook(true)} label={`The ${p.spec.title} card, in your hand. Look at it closely`} class="small" />
          <span class="lc-cap"><span class="lc-cap-n">{p.spec.title}</span><span class="lc-cap-s">In hand. Click to read it</span></span>
        </div>
      )}
    </div>
  )
}

const sgn = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
/** A Parliament vote as a tally: the side, the number of votes bought (− and +, or the arrow keys), the cards you add, and where Support would land. */
function Tally(p: { v: VoteTally; leaving: boolean; cast: (a: Action) => void }) {
  const { v } = p
  const options = useStore(session, (x) => x.options)
  const [side, setSide] = useState<'for' | 'against'>(v.sides[0] ?? 'for')
  const maxK = Math.floor(v.cash / v.cost)
  const [picked, setPicked] = useState<string[]>([])
  const cardVotes = v.cards.filter((c) => picked.includes(c.id)).reduce((n, c) => n + c.votes, 0)
  const minK = cardVotes > 0 ? 0 : 1
  // start at what it takes to carry the vote your way, within what you can pay
  // until you set the count yourself, it is what carries the vote your way after the cards you add, within what you can pay
  const want = (sd: 'for' | 'against') => (sd === 'for' ? -v.support : v.support + 1)
  const [k, setK] = useState(0)
  const [touched, setTouched] = useState(false)
  const kk = Math.max(minK, Math.min(maxK, touched ? k : want(side) - cardVotes))
  const total = kk + cardVotes
  const after = v.support + (side === 'for' ? total : -total)
  const tpl = v.template[side]
  const can = tpl !== undefined && total >= 1 && kk * v.cost <= v.cash && !p.leaving
  const go = () => {
    if (!can) return
    const base = options[tpl!] as Action & Record<string, unknown>
    p.cast({ ...base, side, cash: kk * v.cost, cards: v.cards.filter((c) => picked.includes(c.id)).map((c) => c.id) } as Action)
  }
  const set = (n: number) => { setTouched(true); setK(Math.max(minK, Math.min(maxK, n))) }
  const step = (d: number) => set(kk + d)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); step(1) }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); step(-1) }
    if (e.key === 'PageUp') { e.preventDefault(); step(5) }
    if (e.key === 'PageDown') { e.preventDefault(); step(-5) }
    if (e.key === 'Home') { e.preventDefault(); set(minK) }
    if (e.key === 'End') { e.preventDefault(); set(maxK) }
  }
  const verdict = after >= 0 ? 'the law would pass' : 'the law would fail'
  return (
    <div class="lc-tally">
      {v.sides.length > 1 ? (
        <div class="lc-sides" role="radiogroup" aria-label="How you vote">
          {v.sides.map((sd) => <button key={sd} type="button" role="radio" aria-checked={side === sd} class={`lc-side ${side === sd ? 'on' : ''}`} onClick={() => { setSide(sd); setTouched(false) }}>{sd === 'for' ? 'For the law' : 'Against the law'}</button>)}
        </div>
      ) : <p class="lc-side-one">{side === 'for' ? 'For the law' : 'Against the law'}</p>}
      <div class="lc-count" title="Arrow keys change the count; Home and End for the least and the most" role="spinbutton" tabIndex={0} aria-label="Votes bought" aria-valuenow={kk} aria-valuemin={minK} aria-valuemax={maxK} aria-valuetext={`${kk} votes, £${kk * v.cost}`} onKeyDown={onKey}>
        <button type="button" class="lc-step minus" tabIndex={-1} disabled={kk <= minK} onClick={() => step(-1)} aria-label="One vote fewer" />
        <span class="lc-count-n">{kk}</span>
        <button type="button" class="lc-step plus" tabIndex={-1} disabled={kk >= maxK} onClick={() => step(1)} aria-label="One vote more" />
        <span class="lc-count-s">vote{kk === 1 ? '' : 's'} bought, £{kk * v.cost} of your £{v.cash}</span>
      </div>
      {v.cards.length ? (
        <div class="lc-addcards" role="group" aria-label="Cards that add votes">
          {v.cards.map((c) => {
            const on = picked.includes(c.id)
            return (
              <button key={c.id} type="button" class={`lc-addcard ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])}>
                <img src={url(c.id)} alt="" class={isLandscape(c.id) ? 'land' : ''} />
                <span>{cardTitle(c.id)}<em>{on ? 'Added, ' : 'Add, '}+{c.votes} vote{c.votes === 1 ? '' : 's'}</em></span>
              </button>
            )
          })}
        </div>
      ) : null}
      <p class="lc-after">Support would go from {sgn(v.support)} to <b>{sgn(after)}</b>: {verdict}.</p>
      <div class="lc-castrow">
        <button type="button" class="lc-cast" disabled={!can} onClick={go}><img src={assetUrl('icons/icon_vote') ?? assetPath('icons/icon_vote.webp')} alt="" /><span>Cast {total} vote{total === 1 ? '' : 's'} {side === 'for' ? 'for the law' : 'against the law'}</span></button>
        {v.abstain >= 0 ? <button type="button" class="lc-word quiet" disabled={p.leaving} onClick={() => p.cast(options[v.abstain]!)}>Abstain this round</button> : null}
      </div>
    </div>
  )
}
