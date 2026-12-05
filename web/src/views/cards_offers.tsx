// Blackmail card offers at timing windows (rules p12 + the card texts): cancel, reroll, fraud, take-scandal.
import { useMemo } from 'preact/hooks'
import { officesHeldBy } from '../../../engine/src/mech/basic.js'
import { CardThumb } from '../components/CardParts.js'
import { LogText } from '../components/LogPanel.js'
import { Callout, ChoiceCard, OddsBar, Section } from '../components/ui.js'
import { checkOdds, pct } from '../lib/odds.js'
import { cardName, gbp, officeName, playerName } from '../lib/format.js'
import { canSeePrivate, session } from '../session.js'
import { BlackmailFace, describePlay } from './cards_parts.js'
import { Q } from './firms_parts.js'
import { registerView, where, type DecisionProps } from './registry.js'
import { PeopleTargets } from './people_targets_ui.js'

const ORIGIN_NOTE: Record<string, string> = {
  reroll: 'Played in answer to a Trade or Deploy check.',
  take: 'Played the moment it was taken from the display.',
  side: 'Played during the turn.',
  fraud: 'Played at the start of the Revenue phase.',
}

// ───────────────────────────── cards_cancel_offer ─────────────────────────────
function CancelOffer(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const d = pending.data as { player: number; id: string; args: Record<string, unknown>; origin?: { kind?: string } }
  const yes = options.findIndex((o) => o.type === 'cancel_blackmail' && o.cancel === true)
  const no = options.findIndex((o) => o.type === 'cancel_blackmail' && o.cancel === false)
  const { lines, hitsYou } = describePlay(state, d.id, d.args ?? {}, me)
  return (
    <div class="fcc">
      <Q>Cancel {cardName(d.id)}?</Q>
      <BlackmailFace id={d.id} kind={`Played by ${playerName(state, d.player)}`} note={ORIGIN_NOTE[d.origin?.kind ?? 'side']} />
      {lines.length ? (
        <Callout tone={hitsYou ? 'bad' : 'info'}>
          <ul class="fcc-effects">{lines.map((l, i) => <li key={i} data-mark="•">{l}</li>)}</ul>
        </Callout>
      ) : null}
      <Section title="Your Man on the Inside">
        <p class="small muted">
          You may spend your face-down <b>Man on the Inside</b> to cancel the card. Its effect does not happen, and you take the cancelled card into your play area <b>face up</b> (and your Man card is revealed too).
          Once you decline, the next player who holds one is asked, and if nobody cancels it takes effect.
        </p>
        <div class="fcc-choices">
          <ChoiceCard tone="primary" disabled={yes < 0} title="Cancel it" sub={`Stop ${cardName(d.id)} and take it face up`} onClick={() => act(options[yes]!)} />
          <ChoiceCard disabled={no < 0} title="Let it happen" sub="Keep your card hidden" onClick={() => act(options[no]!)} />
        </div>
      </Section>
    </div>
  )
}

// ───────────────────────────── cards_reroll_offer ─────────────────────────────
function RerollOffer(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const d = pending.data as { kind: 'trade' | 'deploy'; actor: number; dice: number; card: string }
  const half = Math.floor(d.dice / 2)
  const play = options.findIndex((o) => o.type === 'play_reroll')
  const pass = options.findIndex((o) => o.type === 'pass_reroll')
  const oddsNow = checkOdds(d.dice)
  const oddsAfter = checkOdds(half)
  const self = d.actor === me
  const what = d.kind === 'trade' ? 'Trade roll' : 'Deploy roll'
  const recent = state.log.slice(-3).map((l) => l.text)
  const delta = oddsAfter.success - oddsNow.success
  return (
    <div class="fcc">
      <Q>Force a reroll with {cardName(d.card)}?</Q>
      <BlackmailFace id={d.card} faceDown={!canSeePrivate(session.get(), me)} kind="Your face-down card" />
      <Callout tone="info" icon="die_3">
        <div>
          <b>{self ? 'You' : playerName(state, d.actor)}</b> just made a {what} with <b>{d.dice} {d.dice === 1 ? 'die' : 'dice'}</b>.
          {recent.length ? <div class="small muted">{recent.map((t, i) => <div key={i}><LogText state={state} text={t} /></div>)}</div> : null}
        </div>
      </Callout>
      <Section title="If you play it">
        <p class="small">
          {self ? 'You' : playerName(state, d.actor)} must <b>throw that roll away and roll again with {half} {half === 1 ? 'die' : 'dice'}</b> (half, rounded down).
          {half === 0 ? ' With no dice left the roll counts as a failure.' : ''}
        </p>
        <div class="fcc-versus">
          <div><b class="small">The roll as made</b><OddsBar dice={d.dice} /></div>
          <div><b class="small">If you force a reroll</b><OddsBar dice={half} label={`${half} ${half === 1 ? 'die' : 'dice'}`} /></div>
        </div>
        <p class="small muted">
          A reroll succeeds {pct(oddsAfter.success)} of the time against {pct(oddsNow.success)} for the original dice ({delta < 0 ? `${Math.round(-delta * 100)} points lower` : 'no lower'}).
          {self ? ' This is your own roll: only play it if you are unhappy with the result, since it replaces it.' : ' Play it if their roll worked; if it failed, a reroll can only help them.'}
        </p>
      </Section>
      <div class="fcc-choices">
        <ChoiceCard disabled={play < 0} title="Play it" sub={`Force a reroll with ${half} ${half === 1 ? 'die' : 'dice'}. The card is spent.`} onClick={() => act(options[play]!)} />
        <ChoiceCard tone="primary" disabled={pass < 0} title="Keep it" sub="Let the roll stand and keep the card for later" onClick={() => act(options[pass]!)} />
      </div>
    </div>
  )
}

// ───────────────────────────── cards_fraud_offer ─────────────────────────────
/** P(highest of n dice = k) for k = 1..6. */
export function maxDieDistribution(n: number): number[] {
  return [1, 2, 3, 4, 5, 6].map((k) => Math.pow(k / 6, n) - Math.pow((k - 1) / 6, n))
}
function FraudOffer(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const n = officesHeldBy(state, me).length
  const bal = state.company.balance
  const dist = useMemo(() => maxDieDistribution(n), [n])
  const gains = dist.map((p, i) => ({ p, gain: Math.min(bal, 2 * (i + 1)) }))
  const expected = gains.reduce((t, g) => t + g.p * g.gain, 0)
  const play = options.findIndex((o) => o.type === 'play_fraud')
  const pass = options.findIndex((o) => o.type === 'pass_fraud')
  return (
    <div class="fcc">
      <Q>Play Company Fraud now?</Q>
      <BlackmailFace id="bm_company_fraud" faceDown={!canSeePrivate(session.get(), me)} kind="Your face-down card" />
      <Section title={`You hold ${n} office${n === 1 ? '' : 's'}: roll ${n} ${n === 1 ? 'die' : 'dice'}`}>
        <p class="small muted">
          The Company Balance is <b>{gbp(bal)}</b>. You take twice your highest roll from it (never more than the Balance). That lowers what the Company has for its
          expenses and dividends, which every shareholder feels, you included.
        </p>
        <table class="fcc-table" aria-label="Possible gains">
          <thead><tr class="small muted"><th class="num">Highest die</th><th class="num">You take</th><th>Chance</th></tr></thead>
          <tbody>
            {gains.map((g, i) => (
              <tr key={i}>
                <td class="num">{i + 1}</td>
                <td class="num"><b>{gbp(g.gain)}</b></td>
                <td><div class="meter" aria-hidden="true"><i style={{ width: `${g.p * 100}%` }} /></div><span class="small">{pct(g.p)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p class="small">On average you would take about <b>£{expected.toFixed(1)}</b>.</p>
      </Section>
      <Callout tone="warn">Any other player holding a face-down <b>Man on the Inside</b> can cancel it and take the card face up, so the gain is not certain.</Callout>
      <div class="fcc-choices">
        <ChoiceCard disabled={play < 0} title="Play Company Fraud" sub={`Take about £${expected.toFixed(1)} from the Company`} onClick={() => act(options[play]!)} />
        <ChoiceCard tone="primary" disabled={pass < 0} title="Keep it" sub="You may be offered it again at the start of a later Revenue phase" onClick={() => act(options[pass]!)} />
      </div>
    </div>
  )
}

// ───────────────────────────── cards_scandal_take ─────────────────────────────
function ScandalTake(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const id = (pending.data as { card: string }).card
  const keep = options.findIndex((o) => o.type === 'keep_card')
  const targets = where(options, (o) => o.type === 'play_scandal')
  return (
    <div class="fcc">
      <Q>Play {cardName(id)} now, or keep it?</Q>
      <BlackmailFace id={id} kind="You just took this card" />
      <Section title="Strike now, or keep it hidden?">
        <p class="small muted">
          You may play it right now. Otherwise it stays face down in your hand and you can play it any time after the Revenue phase on a later turn. Whoever is hit loses the office immediately,
          with no retirement, and their piece goes back to their supply. Another player's <b>Man on the Inside</b> can still cancel it.
        </p>
        <div class="fcc-choices">
          {targets.map((i) => {
            const office = String(options[i]!.office)
            const holder = state.offices[office as keyof typeof state.offices]?.holder ?? null
            const p = holder === null ? null : state.players[holder]
            return (
              <div key={i} class="fcc-itemcard">
                <CardThumb id={office} size="sm" />
                <ChoiceCard
                  title={`Remove the ${officeName(office)}`}
                  cost={holder === null ? '' : playerName(state, holder)}
                  sub={p ? `${holder === me ? 'That is you! ' : ''}${gbp(p.cash)} cash, ${p.vp} VP${p.firm ? ', manages a firm' : ''}` : undefined}
                  tone="danger"
                  onClick={() => act(options[i]!)}
                />
              </div>
            )
          })}
        </div>
      </Section>
      <ChoiceCard tone="primary" disabled={keep < 0} title="Keep it for later" sub="The card stays face down in your hand" onClick={() => act(options[keep]!)} />
    </div>
  )
}

const handledAll = (p: DecisionProps) => p.options.map((_, i) => i)
registerView('cards_cancel_offer', (p) => ({ node: <CancelOffer {...p} />, handled: handledAll(p) }))
registerView('cards_reroll_offer', (p) => ({ node: <RerollOffer {...p} />, handled: handledAll(p) }))
registerView('cards_fraud_offer', (p) => ({ node: <FraudOffer {...p} />, handled: handledAll(p) }))
registerView('cards_scandal_take', (p) => ({ node: <><PeopleTargets {...p} /><ScandalTake {...p} /></>, handled: handledAll(p) }))
