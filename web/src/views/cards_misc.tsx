// cards_force_trade (a new spouse forbids what you own) and cards_promise_choose (several promises called at once).
import { cap, cardName, gbp, playerName } from '../lib/format.js'
import { CardThumb } from '../components/CardParts.js'
import { Callout, ChoiceCard, Section } from '../components/ui.js'
import { promiseCardId } from '../lib/cardfaces.js'
import { canSeePrivate, session } from '../session.js'
import { ui } from '../ui.js'
import { SpouseFace, PROMISE_TEXT } from './cards_parts.js'
import { Q } from './firms_parts.js'
import { registerView, type DecisionProps } from './registry.js'
import { cardOptionPicks, matSpec } from './mat_targets.js'
import { useTableTargets } from './table_targets.js'

function ForceTrade(props: DecisionProps) {
  const { state, options, act, pending } = props
  const me = pending.player!
  const spouse = String((pending.data as { spouse?: string }).spouse ?? '')
  const done = options.findIndex((o) => o.type === 'force_trade_done')
  const see = canSeePrivate(session.get(), me)
  const label = (a: (typeof options)[number]): { title: string; sub: string } => {
    switch (a.item) {
      case 'share': return { title: a.immature ? 'A Company share created this turn' : 'A Company share', sub: 'Returned to your supply; the Company has one fewer share.' }
      case 'shipyard': return { title: `Shipyard ${String(a.id).replace(/^ship:/, '')}`, sub: 'The shipyard is discarded; a ship already fitted from it stays in play.' }
      case 'workshop': return { title: 'A workshop', sub: 'The workshop is discarded.' }
      case 'blackmail': return { title: see ? cardName(String(a.id)) : 'A blackmail card', sub: 'The blackmail card is discarded face up.' }
      default: return { title: cap(String(a.item)), sub: 'Discarded.' }
    }
  }
  /** the real card for an item that is a card (shipyard, workshop, blackmail); shares have none */
  const cardOf = (a: (typeof options)[number]): { id: string; faceDown?: boolean } | null => {
    if (a.item === 'shipyard' || a.item === 'workshop') return { id: String(a.id) }
    if (a.item === 'blackmail') return see ? { id: String(a.id) } : { id: 'bm_man_on_the_inside', faceDown: true }
    return null
  }
  const items = options.flatMap((a, i) => (a.type === 'force_discard' ? [{ i, card: cardOf(a), ...label(a) }] : []))
  // the forbidden enterprises / blackmail cards lie on your mat: a ring on each (discarding is the click)
  useTableTargets(matSpec(cardOptionPicks(state, me, options.map((a) => (a.type === 'force_discard' ? a : { ...a, id: undefined })), (a) => `Discard ${label(a).title}`), 'Click a forbidden card on your mat to discard it'))
  return (
    <div class="fcc">
      <Q>Your new spouse forbids some of what you own</Q>
      <SpouseFace id={spouse} />
      <Callout tone="warn">
        <div>
          Your new spouse does not allow you to keep everything you own. You must <b>get rid of the items below</b>: trade them to another player (open the Trade tab and negotiate; the offer goes away on its own once you hold nothing forbidden) or discard them for nothing.
        </div>
      </Callout>
      <button class="btn" onClick={() => { ui.set({ tab: 'trade' }); setTimeout(() => document.querySelector('.side-slot')?.scrollIntoView({ block: 'start' }), 0) }}>Open the Trade tab</button>
      {items.length ? (
        <Section title="Discard one of these">
          <div class="fcc-choices">
            {items.map((it) => (
              <div key={it.i} class="fcc-itemcard">
                {it.card ? <CardThumb id={it.card.id} faceDown={it.card.faceDown} size="md" /> : null}
                <ChoiceCard tone="danger" title={it.title} sub={it.sub} onClick={() => act(options[it.i]!)} />
              </div>
            ))}
          </div>
        </Section>
      ) : null}
      {done >= 0 ? <ChoiceCard tone="primary" title="Done: nothing forbidden remains" onClick={() => act(options[done]!)} /> : null}
    </div>
  )
}

function PromiseChoose(props: DecisionProps) {
  const { state, options, act, pending } = props
  const calls = (pending.data as { calls: { id: string; player: number; amount?: number; office?: string }[] }).calls
  const me = pending.player!
  return (
    <div class="fcc">
      <Q>Which promise do you honour first?</Q>
      <Callout tone="warn">
        <div>
          Several players called in your promises at once and you cannot honour them all (you have {gbp(state.players[me]!.cash)}). The rules let <b>you</b> decide which to honour first; the rest are honoured only if you can still afford them.
        </div>
      </Callout>
      <div class="fcc-choices">
        {calls.map((c) => {
          const card = state.promises.find((p) => p.id === c.id)
          const t = PROMISE_TEXT[card?.kind ?? '']
          const i = options.findIndex((o) => o.type === 'choose_promise' && o.id === c.id)
          return (
            <div key={c.id} class="fcc-promise">
              {card ? <CardThumb id={promiseCardId(state, card)} size="md" /> : null}
              <ChoiceCard
                disabled={i < 0}
                title={`${playerName(state, c.player)}: ${t?.name ?? 'promise'}`}
                sub={`Honouring it ${t?.what ?? 'fulfils the promise'}${c.amount ? ` (£${c.amount})` : ''}.`}
                onClick={() => act(options[i]!)}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

registerView('cards_force_trade', (p) => ({ node: <ForceTrade {...p} />, handled: p.options.map((_, i) => i) }))
registerView('cards_promise_choose', (p) => ({ node: <PromiseChoose {...p} />, handled: p.options.map((_, i) => i) }))
