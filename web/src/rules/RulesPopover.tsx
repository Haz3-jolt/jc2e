// The rulebook popover: the rule's plain-language summary, the verbatim paragraph(s) with their page, a button that opens the real PDF at that page,
// and chips for related rules. Anchored at the pointer (a bottom sheet on a phone), one popover at a time (data-hud="rules-pop", Escape closes).
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useStore } from '../lib/store.js'
import '../styles/rules.css'
import { backTopic, closeRules, gotoTopic, MOD_NAME, rulesPop } from './rules_hook.js'
import { ATTRIBUTION, excerptParts, pdfHref, sourceTitle, topicById, type Topic } from './topics.js'

const coarse = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
const GAP = 14
const PAD = 8

/** The chips under the excerpt: what the thing under the pointer also pointed at, then the topic's own related rules (no duplicates, at most 8). */
export function chipIds(ids: readonly string[], topic: Topic): string[] {
  const seen = new Set<string>([topic.id])
  const out: string[] = []
  for (const id of [...ids, ...topic.related]) if (!seen.has(id) && topicById(id)) { seen.add(id); out.push(id) }
  return out.slice(0, 8)
}

/** Pure placement of the popover beside the pointer, flipped when there is no room and kept inside the window. */
export function placePopover(at: { x: number; y: number }, size: { w: number; h: number }, win: { w: number; h: number }): { left: number; top: number } {
  let left = at.x + GAP
  if (left + size.w > win.w - PAD) left = at.x - GAP - size.w
  left = Math.max(PAD, Math.min(left, win.w - size.w - PAD))
  let top = at.y + GAP
  if (top + size.h > win.h - PAD) top = at.y - GAP - size.h
  top = Math.max(PAD, Math.min(top, win.h - size.h - PAD))
  return { left, top }
}

export function RulesBody(p: { topic: Topic; chips: string[]; canBack: boolean; onBack?: () => void; onGoto?: (id: string) => void }) {
  const { topic: t } = p
  const parts = excerptParts(t.excerpt)
  return (
    <>
      <header class="rp-head">
        <div class="rp-kicker">Rulebook, {t.section}</div>
        <h2 class="rp-title" id="rp-title">{t.title}</h2>
      </header>
      <p class="rp-summary"><b>In plain words. </b>{t.summary}</p>
      <figure class="rp-quote">
        <blockquote>
          <p>{parts.lead}</p>
          {parts.items.length ? <ul>{parts.items.map((it, i) => <li key={i}>{it}</li>)}</ul> : null}
        </blockquote>
        <figcaption>Page {t.page} of the {t.src === 'handbook' ? 'Crown Handbook' : 'Rules of Play'}</figcaption>
      </figure>
      <div class="rp-actions">
        <a class="btn primary rp-open" href={pdfHref(t)} target="_blank" rel="noopener noreferrer" title={`${sourceTitle(t)}, opened at page ${t.page}`}>Open rulebook at page {t.page}</a>
        {p.canBack ? <button type="button" class="btn ghost rp-back" onClick={p.onBack}>Back</button> : null}
      </div>
      {p.chips.length ? (
        <nav class="rp-rel" aria-label="Related rules">
          <span class="rp-rel-k">Related</span>
          {p.chips.map((id) => <button key={id} type="button" class="rp-chip" data-topic={id} onClick={() => p.onGoto?.(id)}>{topicById(id)!.title}</button>)}
        </nav>
      ) : null}
      <p class="rp-attr">{ATTRIBUTION}. The PDF is a reduced-size copy of the official file.</p>
    </>
  )
}

export function RulesPopover() {
  const st = useStore(rulesPop, (s) => s)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: PAD, top: PAD })
  const topic = st.open ? topicById(st.ids[0] ?? '') : undefined

  // measure after render, place beside the pointer
  useLayoutEffect(() => {
    const el = ref.current
    if (!st.open || !el) return
    const r = el.getBoundingClientRect()
    setPos(placePopover({ x: st.x, y: st.y }, { w: r.width, h: r.height }, { w: window.innerWidth, h: window.innerHeight }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.open, st.seq, st.x, st.y])
  // keyboard users land on the popover; Escape (rules_hook) gives focus back
  useEffect(() => { if (st.open) ref.current?.focus({ preventScroll: true }) }, [st.open, st.seq])
  useEffect(() => {
    if (!st.open) return
    const w0 = window.innerWidth
    const onResize = (): void => { if (window.innerWidth !== w0) closeRules() } // a phone's address bar resizes the height only
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [st.open])
  if (!st.open || !topic) return null
  return (
    <div ref={ref} class="rules-pop" data-hud="rules-pop" data-rules-pop="" role="dialog" aria-modal="false" aria-labelledby="rp-title" tabIndex={-1} style={{ left: `${pos.left}px`, top: `${pos.top}px` }}>
      <button type="button" class="rp-x" aria-label="Close the rulebook note" onClick={closeRules}>×</button>
      <RulesBody topic={topic} chips={chipIds(st.ids, topic)} canBack={st.trail.length > 0} onBack={backTopic} onGoto={gotoTopic} />
      <p class="rp-hint">{coarse() ? 'Press and hold anything on the table for its rule' : `${MOD_NAME}-click anything on the table for its rule. Esc closes`}</p>
    </div>
  )
}
