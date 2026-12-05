// Promise-card and blackmail panels: what you hold, when each can be used, and the engine-offered ways to use it now.
import { useState } from 'preact/hooks'
import type { Action, GameState, PlayerId } from '../../../engine/src/types.js'
import { cap, cardName, fmtVal, officeName, playerColor, playerName, regionName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { PROMISE_TITLES, PROMISE_WHEN, blackmailInfo, emptyBundle, knowsBlackmail, promiseEffect } from '../lib/trade.js'
import { commitActions, freshDraft, tradeUi } from '../lib/tradeUi.js'
import { act, session } from '../session.js'
import { blackmailFaceKey, BLACKMAIL_BACK, promiseCardKey } from '../lib/tradeArt.js'
import { Zoomable } from './ArtZoom.js'
import { FamilyHeadFor } from './FamilyArt.js'
import { Note } from './TradeComposer.js'
import { Section } from './ui.js'
import '../styles/trade.css'

const firstOther = (s: GameState, me: PlayerId, prefer?: PlayerId): PlayerId | null => prefer ?? s.players.find((p) => p.id !== me && !p.isCrown)?.id ?? null

/** jump to the composer with something pre-selected */
function offerInTrade(me: PlayerId, patch: { give?: Partial<ReturnType<typeof emptyBundle>>; get?: Partial<ReturnType<typeof emptyBundle>>; other?: PlayerId }): void {
  const s = session.get().state!
  const cur = tradeUi.get().draft
  const base = cur.me === me ? cur : freshDraft(me)
  tradeUi.set({
    sub: 'trade',
    draft: { ...base, me, other: patch.other ?? base.other ?? firstOther(s, me), give: { ...base.give, ...patch.give }, get: patch.get ? { ...emptyBundle(), ...patch.get } : base.get },
  })
}

/** a button that needs a second click to confirm (for irreversible plays) */
function Confirm(p: { label: string; confirm: string; onGo: () => void; disabled?: boolean; primary?: boolean }) {
  const [armed, setArmed] = useState(false)
  return armed ? (
    <span class="tr-confirm">
      <button type="button" class="btn primary" onClick={() => { setArmed(false); p.onGo() }}>{p.confirm}</button>
      <button type="button" class="btn ghost" onClick={() => setArmed(false)}>Cancel</button>
    </span>
  ) : (
    <button type="button" class={`btn ${p.primary ? 'primary' : ''}`} disabled={p.disabled} onClick={() => setArmed(true)}>{p.label}</button>
  )
}

// ───────────────────────────── promise cards ─────────────────────────────
/** A promise card as printed (sideways card, guarantor's family on it), enlargeable. */
const PromiseFace = (p: { s: GameState; c: { guarantor: PlayerId; kind: string } }) => (
  <Zoomable k={promiseCardKey(p.s, p.c.guarantor, p.c.kind)} alt={`${PROMISE_TITLES[p.c.kind as keyof typeof PROMISE_TITLES]}, guaranteed by ${playerName(p.s, p.c.guarantor)}`} width={132} class="tr-face" fallback={<span class="tp-tag">{PROMISE_TITLES[p.c.kind as keyof typeof PROMISE_TITLES]}</span>} />
)

export function PromisePanel(p: { me: PlayerId }) {
  const sess = useStore(session, (x) => x)
  const [picked, setPicked] = useState<string[]>([])
  const s = sess.state
  if (!s) return null
  const { me } = p
  const held = s.promises.filter((c) => c.holder === me && c.guarantor !== me)
  const mineOut = s.promises.filter((c) => c.guarantor === me && c.holder !== me)
  const inHand = s.promises.filter((c) => c.guarantor === me && c.holder === me)
  const callOpts = (id: string): Action[] => sess.side.filter((a) => a.type === 'call_promise' && a.id === id && a.player === me)
  const group = picked.filter((id) => callOpts(id).length === 1)
  const callMany = () => {
    const calls = group.map((id) => {
      const { type: _t, ...rest } = callOpts(id)[0]!
      return rest
    })
    const r = commitActions([{ type: 'call_promises', player: me, calls } as Action], `Called in ${calls.length} promises together`)
    if (r.ok) setPicked([])
  }
  return (
    <div class="tr-cards">
      <p class="small muted tr-lead">Everyone has five promise cards. Hand one to another family as part of a deal; its holder can <b>call it in</b> and the guarantor must honour it if able. A called card goes back to its guarantor, ready to use again.</p>

      <Section title={`Promises you hold (${held.length})`}>
        {held.length === 0 ? <div class="muted small">None. Ask someone for a promise card as part of a trade.</div> : null}
        <ul class="tr-cardlist">
          {held.map((c) => {
            const opts = callOpts(c.id)
            const gname = playerName(s, c.guarantor)
            return (
              <li key={c.id} class="tr-promise" style={{ '--pc': playerColor(s, c.guarantor) }}>
                <PromiseFace s={s} c={c} />
                <div class="tr-card-tx">
                  <div class="tr-promise-head"><b>{PROMISE_TITLES[c.kind]}</b><span class="muted small">guaranteed by {gname}</span></div>
                  <div class="tr-sub">{promiseEffect(s, c)}</div>
                  {opts.length ? (
                    <div class="tr-promise-actions">
                      {c.kind === 'take_london_card'
                        ? opts.map((o, i) => <button key={i} type="button" class="btn primary" onClick={() => act(o)}>Take {cardName(String(s.londonDisplay[Number(o.index)] ?? ''))}</button>)
                        : <button type="button" class="btn primary" onClick={() => act(opts[0]!)}>{c.kind === 'take_2_or_less' ? `Call in: take £${Math.min(2, s.players[c.guarantor]!.cash)} from ${gname}` : 'Call in'}</button>}
                      {opts.length === 1 ? (
                        <label class="tr-check small"><input type="checkbox" checked={picked.includes(c.id)} onChange={() => setPicked(picked.includes(c.id) ? picked.filter((x) => x !== c.id) : [...picked, c.id])} /> call with others</label>
                      ) : null}
                    </div>
                  ) : <div class="tr-when small"><span class="tr-when-k">Not yet</span> {PROMISE_WHEN[c.kind]}</div>}
                  <div class="tr-promise-more"><button type="button" class="btn tiny ghost" onClick={() => offerInTrade(me, { give: { promises: [c.id] }, other: c.guarantor })}>Hand it on / return it…</button></div>
                </div>
              </li>
            )
          })}
        </ul>
        {group.length >= 2 ? (
          <div class="tr-groupcall">
            <Note tone="warn">Calling {group.length} promises at once: if a guarantor can’t honour all of theirs, they choose which to fulfil.</Note>
            <button type="button" class="btn primary" onClick={callMany}>Call {group.length} promises together</button>
          </div>
        ) : null}
      </Section>

      <Section title={`Your promises out in the world (${mineOut.length})`}>
        {mineOut.length === 0 ? <div class="muted small">Nobody holds a promise of yours.</div> : null}
        <ul class="tr-cardlist">
          {mineOut.map((c) => (
            <li key={c.id} class="tr-promise" style={{ '--pc': playerColor(s, c.holder) }}>
              <PromiseFace s={s} c={c} />
              <div class="tr-card-tx">
                <div class="tr-promise-head"><b>{PROMISE_TITLES[c.kind]}</b><span class="muted small">held by {playerName(s, c.holder)}</span></div>
                <div class="tr-sub">{promiseEffect(s, c)}</div>
                <div class="tr-promise-more"><button type="button" class="btn tiny ghost" onClick={() => offerInTrade(me, { other: c.holder, get: { promises: [c.id] } })}>Ask for it back…</button></div>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={`Yours to hand out (${inHand.length})`}>
        {inHand.length === 0 ? <div class="muted small">All your promises are out.</div> : null}
        <ul class="tr-cardlist">
          {inHand.map((c) => (
            <li key={c.id} class="tr-promise inhand">
              <PromiseFace s={s} c={c} />
              <div class="tr-card-tx">
                <div class="tr-promise-head"><b>{PROMISE_TITLES[c.kind]}</b></div>
                <div class="tr-sub">{promiseEffect(s, c)}</div>
                <div class="tr-sub">{PROMISE_WHEN[c.kind]}</div>
                <div class="tr-promise-more"><button type="button" class="btn tiny" onClick={() => offerInTrade(me, { give: { promises: [c.id] } })}>Offer in a trade…</button></div>
              </div>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  )
}

// ───────────────────────────── blackmail ─────────────────────────────
const BM_WHEN: Record<string, string> = {
  bm_prime_ministers_ear: 'Any time before the Family phase of a turn.',
  bm_company_fraud: 'At the start of the Revenue phase.',
  bm_letters_of_introduction: 'When you retire pieces (London Season or Final Scoring).',
  bm_scandal_leadenhall_street: 'When you take it from the Display, or any time after Revenue.',
  bm_scandal_in_india: 'When you take it from the Display, or any time after Revenue.',
  bm_hiring_preference: 'While an office is being hired and you are a candidate.',
  bm_envoy_to_the_mughals: 'Any time before the Events in India phase.',
  bm_mercantile_connection: 'Offered to you right after a Trade check.',
  bm_diplomatic_connection: 'Offered to you right after a Deploy check.',
  bm_man_on_the_inside: 'Offered to you when another player plays a blackmail card.',
}
const BM_EFFECT: Record<string, string> = {
  bm_prime_ministers_ear: 'Swap two adjacent markers on the Power track.',
  bm_company_fraud: 'Roll a die for each of your offices: the Company Balance drops by twice the highest roll and you pocket it.',
  bm_letters_of_introduction: 'Retire as if you also had the retirement discounts of every other player’s spouse.',
  bm_scandal_leadenhall_street: 'Force an office that is not President or Governor to vacate, with no retirement.',
  bm_scandal_in_india: 'Force a President or Governor to vacate their office, with no retirement.',
  bm_hiring_preference: 'The hiring player must choose you; you may ignore the Nepotism rule.',
  bm_envoy_to_the_mughals: 'Move the Elephant to any legal position, then take £ equal to the highest open order in the region at its tail.',
  bm_mercantile_connection: 'Force a President or firm to reroll a Trade roll with half as many dice.',
  bm_diplomatic_connection: 'Force a Commander to reroll a Deploy roll with half as many dice.',
  bm_man_on_the_inside: 'Cancel a blackmail card as it is played; it comes to you face up.',
}

/** plain-language label for one engine play option of a blackmail card */
export function playOptionText(s: GameState, a: Action): string {
  switch (a.id) {
    case 'bm_prime_ministers_ear':
      return `Swap ${cap(String(s.power.tokens[Number(a.a)] ?? a.a))} and ${cap(String(s.power.tokens[Number(a.b)] ?? a.b))} on the Power track`
    case 'bm_scandal_leadenhall_street':
    case 'bm_scandal_in_india': {
      const o = String(a.office)
      const h = s.offices[o as keyof typeof s.offices]?.holder
      return `Remove ${h === null || h === undefined ? 'the' : playerName(s, h)} ${officeName(o)}`
    }
    case 'bm_envoy_to_the_mughals':
      return `Elephant at ${regionName(String(a.region))}${a.facing ? `, facing ${regionName(String(a.facing))}` : ' (Company-controlled)'}`
    case 'bm_hiring_preference':
      return `Be the hiring pick${a.candidate ? ` (${fmtVal(s, 'candidate', a.candidate)})` : ''}`
    default: {
      const { type: _t, player: _p, id: _i, ...rest } = a
      const d = Object.entries(rest).map(([k, v]) => `${cap(k)}: ${fmtVal(s, k, v)}`).join(', ')
      return d || 'Play it now'
    }
  }
}

function PlayControl(p: { s: GameState; opts: Action[]; name: string }) {
  const [i, setI] = useState(0)
  const { s, opts } = p
  const a = opts[Math.min(i, opts.length - 1)]!
  return (
    <div class="tr-play">
      {opts.length > 1 ? (
        <label class="tr-select"><span class="small muted">How to play it</span>
          <select value={i} onChange={(e) => setI(Number((e.currentTarget as HTMLSelectElement).value))}>
            {opts.map((o, k) => <option key={k} value={k}>{playOptionText(s, o)}</option>)}
          </select>
        </label>
      ) : <div class="small">{playOptionText(s, a)}</div>}
      <Confirm label={`Play ${p.name}`} confirm={`Yes, play ${p.name}`} primary onGo={() => act(a)} />
    </div>
  )
}

/** A blackmail card: its real face when `known`, otherwise the real card back. */
const BlackmailFace = (p: { id: string; known: boolean; name: string; width?: number }) => (
  <Zoomable k={p.known ? blackmailFaceKey(p.id) : BLACKMAIL_BACK} alt={p.known ? p.name : 'A face-down blackmail card'} width={p.width ?? 92} class="tr-face" fallback={<span class="tp-tag">{p.known ? p.name : 'Blackmail'}</span>} />
)

export function BlackmailPanel(p: { me: PlayerId }) {
  const sess = useStore(session, (x) => x)
  const s = sess.state
  if (!s) return null
  const { me } = p
  const mine = s.players[me]!.blackmail
  const down = mine.filter((b) => !b.faceUp)
  const up = mine.filter((b) => b.faceUp)
  const others = s.players.filter((x) => x.id !== me && !x.isCrown)
  const peeked = (id: string): number[] => ((s.ext.cards as { peek?: Record<string, number[]> } | undefined)?.peek?.[id] ?? []).filter((x) => x !== me)
  return (
    <div class="tr-cards">
      <p class="small muted tr-lead">Blackmail cards are secret until played. Played (face-up) cards stay with you but can no longer be traded. You may let someone peek at a card to prove what you are offering.</p>
      <Section title={`Your face-down cards (${down.length})`}>
        {down.length === 0 ? <div class="muted small">You hold no blackmail. Buy one from another family or take one in the London Season.</div> : null}
        <ul class="tr-cardlist">
          {down.map((b, n) => {
            const info = blackmailInfo(s, me, me, b.id, sess.revealAll)
            const opts = sess.side.filter((a) => a.type === 'play_blackmail' && a.player === me && a.id === b.id)
            const peeks = sess.side.filter((a) => a.type === 'peek_blackmail' && a.player === me && a.id === b.id)
            const seenBy = peeked(b.id)
            return (
              <li key={b.id} class="tr-bm">
                <BlackmailFace id={b.id} known={info.known} name={info.name} />
                <div class="tr-card-tx">
                  <div class="tr-promise-head"><b>{info.known ? info.name : `Card ${String.fromCharCode(65 + n)}`}</b><span class="muted small">power {info.power}</span></div>
                  <div class="tr-sub">{BM_EFFECT[b.id] ?? info.text}</div>
                  {opts.length ? <PlayControl s={s} opts={opts} name={info.name} /> : <div class="tr-when small"><span class="tr-when-k">Not yet</span> {BM_WHEN[b.id] ?? ''}</div>}
                  <div class="tr-bm-row small">
                    {seenBy.length ? <span class="muted">Seen by {seenBy.map((x) => playerName(s, x)).join(', ')}.</span> : <span class="muted">Only you know this card.</span>}
                    {peeks.map((a, k) => <button key={k} type="button" class="btn tiny" onClick={() => act(a)}>Let {playerName(s, Number(a.to))} peek</button>)}
                  </div>
                  <div class="tr-promise-more"><button type="button" class="btn tiny ghost" onClick={() => offerInTrade(me, { give: { blackmail: [b.id] } })}>Offer in a trade…</button></div>
                </div>
              </li>
            )
          })}
        </ul>
      </Section>
      {up.length ? (
        <Section title="Played (face up)">
          <ul class="tr-cardlist compact">
            {up.map((b) => (
              <li key={b.id} class="tr-bm">
                <BlackmailFace id={b.id} known name={cardName(b.id)} width={56} />
                <div class="tr-card-tx"><b>{cardName(b.id)}</b> <span class="muted small">power {blackmailInfo(s, me, me, b.id).power}: kept, cannot be traded</span></div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section title="Other families">
        <ul class="tr-cardlist compact">
          {others.map((o) => {
            const down2 = o.blackmail.filter((b) => !b.faceUp)
            const known = down2.filter((b) => knowsBlackmail(s, me, o.id, b.id, sess.revealAll))
            const unknown = down2.length - known.length
            const upc = o.blackmail.filter((b) => b.faceUp)
            return (
              <li key={o.id} class="tr-bm tr-other" style={{ '--pc': playerColor(s, o.id) }}>
                <div class="tr-other-h"><FamilyHeadFor s={s} id={o.id} /><b>{o.name}</b></div>
                <div class="tr-other-cards">
                  {Array.from({ length: unknown }, (_, i) => <BlackmailFace key={`d${i}`} id="" known={false} name="" width={34} />)}
                  {known.map((b) => <BlackmailFace key={b.id} id={b.id} known name={cardName(b.id)} width={34} />)}
                  {upc.map((b) => <BlackmailFace key={b.id} id={b.id} known name={`${cardName(b.id)} (played)`} width={34} />)}
                  {!down2.length && !upc.length ? <span class="muted small">no blackmail</span> : null}
                </div>
                <span class="muted small">{down2.length} face-down{known.length ? `, you have seen: ${known.map((b) => cardName(b.id)).join(', ')}` : ''}{upc.length ? `. Played: ${upc.map((b) => cardName(b.id)).join(', ')}` : ''}</span>
              </li>
            )
          })}
        </ul>
      </Section>
    </div>
  )
}

/** Small extras the engine lists that are not trades (Stock Broker permission). */
export function PerkPanel(p: { me: PlayerId }) {
  const sess = useStore(session, (x) => x)
  const s = sess.state
  if (!s) return null
  const grants = sess.side.filter((a) => a.type === 'grant_stock_broker' && a.player === p.me)
  if (!grants.length) return null
  return (
    <Section title="Stock Broker">
      <div class="small muted">You own the Stock Broker: let another family treat every Stock Exchange space as £1 this turn.</div>
      <div class="tr-people compact">
        {grants.map((a, i) => <button key={i} type="button" class="btn" onClick={() => act(a)}>Let {playerName(s, Number(a.to))} use it</button>)}
      </div>
    </Section>
  )
}
