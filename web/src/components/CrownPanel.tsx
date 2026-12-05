// The Crown automaton: climate, the current AI card, promise cubes and the Player Button, and a plain-language "how the Crown decides".
import { AI_CARDS } from '../../../engine/src/data/crown_ai.js'
import { crownDirection, presidencyPriority } from '../../../engine/src/crown/cards.js'
import { useStore } from '../lib/store.js'
import { cap, regionName } from '../lib/format.js'
import { act, session } from '../session.js'
import { CubeBoard, ClimateBadge } from '../views/crown_parts.js'
import { FavorCard, groupFavors } from '../views/crown_favor.js'
import { CLIMATE_NAME, chartReading, climateTraits, favorOffers } from '../views/crown_util.js'
import { CROWN_FAMILY } from '../lib/families.js'
import { CardFace } from './ArtKit.js'
import { CardThumb } from './CardParts.js'
import { ClimateHex, CrownClimate, FamilyHead } from './FamilyArt.js'
import '../styles/views_fcc.css'

const DIFFICULTY: Record<string, string> = {
  easy: 'Easy: each player may trade promise cards for promise cubes.',
  normal: 'Normal: the standard game.',
  hard: 'Hard: the Crown starts with 4 extra promise cubes (taken from the players), and keeps spending in the final retirement.',
  expert: 'Expert: as Hard, and the Crown also gets 3 extra setup cards.',
}

export function CrownPanel() {
  const s = useStore(session, (x) => x.state)
  const side = useStore(session, (x) => x.side)
  const viewer = useStore(session, (x) => x.viewer)
  const revealAll = useStore(session, (x) => x.revealAll)
  const cr = s?.crown
  if (!s || !cr) return null
  const card = AI_CARDS[cr.aiCurrent]
  const reading = chartReading(s)
  const humansSide = viewer !== null && cr.humans.includes(viewer) ? side.filter((a) => a.player === viewer) : side
  const passBtn = humansSide.find((a) => a.type === 'crown_pass_button')
  const gives = humansSide.filter((a) => a.type === 'crown_cubes_xfer')
  const famOptions = humansSide.filter((a) => a.type === 'crown_family_favor')
  const famOffers = famOptions.length ? favorOffers(s, 'family_board', {}, cr.humans) : []
  const fam = groupFavors(famOptions, famOffers, 'crown_family_favor').groups
  const nameOf = (id: number) => s.players[id]?.name ?? `Player ${id}`
  return (
    <section class="panel crown cp" aria-label="The Crown">
      <h2 class="cp-title"><FamilyHead fam={CROWN_FAMILY} class="cp-head" /></h2>
      <div class="cp-row">
        <span class="chip">{cr.mode === 'solo' ? 'Solo game' : 'Two players'}</span>
        <span class="chip" title={DIFFICULTY[cr.difficulty]}>{cap(cr.difficulty)}</span>
        <ClimateBadge climate={cr.climate} />
      </div>

      <div>
        <h3>Climate</h3>
        <CrownClimate climate={cr.climate} />
        <div class="cp-climate" role="img" aria-label={`Climate: ${CLIMATE_NAME[cr.climate]}`}>
          {CLIMATE_NAME.map((n, i) => <div key={n} class={i === cr.climate ? 'on' : ''}>{n}</div>)}
        </div>
        <ul class="fcc-list small">{climateTraits(cr.climate).map((t, i) => <li key={i}>{t}</li>)}</ul>
        <p class="small muted">Everything the Crown does is looked up in its Handbook by phase and climate. The climate changes whenever the Chairman has finished and a new card is turned over.</p>
      </div>

      {card && reading ? (
        <div class="cp-card">
          <h3>Current AI card (no. {card.id}): {reading.title}</h3>
          <div class="cp-aicard">
            <CardThumb id={`ai_${String(card.id).padStart(2, '0')}`} size="lg" title={`Crown AI card ${card.id}: ${reading.title}`} />
            <p class="small muted">Right now this reads <b>{reading.value}</b>, which gives the climate marked below. Tap the card to read it full size.</p>
          </div>
          <table class="cp-chart">
            <tbody>
              {reading.rows.map((r, i) => (
                <tr key={i} class={r.on ? 'on' : ''}>
                  <td>{r.range}{r.dereg === true ? ' (with Deregulation)' : r.dereg === false ? ' (without)' : ''}</td>
                  <td><ClimateHex climate={r.climate} size={18} dim={!r.on} /> {CLIMATE_NAME[r.climate]}{r.on ? ' (now)' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div class="cp-row small" style={{ marginTop: '6px' }}>
            <span>Takes the London Season card in this slot:</span>
            <span class="cp-slots" role="img" aria-label={['left', 'middle', 'right'][card.shaded] + ' slot'}>{[0, 1, 2].map((i) => <i key={i} class={i === card.shaded ? 'on' : ''} />)}</span>
          </div>
          <div class="small" style={{ marginTop: '6px' }}>
            <b>Region order</b> for ties:
            <div class="cp-regions">{card.regions.map((r) => <span key={r}>{regionName(r)}</span>)}</div>
          </div>
        </div>
      ) : null}

      <div class="cp-card next">
        <h3>Next AI card</h3>
        <p class="small muted">
          {cr.aiDeck.length} card{cr.aiDeck.length === 1 ? '' : 's'} face down; the top one is flipped after the Chairman acts. {cr.aiDiscard.length} used card{cr.aiDiscard.length === 1 ? '' : 's'} in the discard.
          Which Presidency and direction win ties is read from the back of the top card, so it is kept hidden.
        </p>
        {revealAll ? (
          <div class="cp-aicard">
            {cr.aiDeck[0] !== undefined ? <CardFace id={`cards/back_ai_${String(cr.aiDeck[0]).padStart(2, '0')}`} width={118} label="Back of the next AI card (spectator view)" /> : null}
            <p class="small">Spectator view: Presidency order <b>{presidencyPriority(s).map(cap).join(' › ')}</b>, direction <b>{crownDirection(s) === 'cw' ? 'clockwise' : 'counter-clockwise'}</b>.</p>
          </div>
        ) : null}
      </div>

      <div>
        <h3>Promise cubes</h3>
        <CubeBoard state={s} />
        <p class="small muted">
          There are always 12 in total. You pay cubes to make the Crown do something for you, and earn them by doing things the Crown likes.
          {cr.mode === 'two' ? <> The Player Button holder makes the Crown's free choices; the Button then passes to the other player.</> : null}
        </p>
        {cr.mode === 'two' && cr.button !== null ? (
          <div class="cp-row small">
            <span>Player Button: <b>{nameOf(cr.button)}</b></span>
            {passBtn ? <button class="btn" onClick={() => act(passBtn)}>Pass the Button</button> : null}
            {gives.map((a, i) => <button key={i} class="btn" onClick={() => act(a)}>Give a cube to {nameOf(Number(a.to))}</button>)}
          </div>
        ) : null}
      </div>

      {fam.length ? (
        <details class="fcc-group">
          <summary>Trade with the Crown now ({fam.length})</summary>
          <p class="small muted">From the Firms phase to the end of Revenue you may swap enterprises and cash with the Crown for cubes.</p>
          <div class="fcc-favors">
            {fam.map((g) => <FavorCard key={g.key} state={s} g={g} options={famOptions} act={act} />)}
          </div>
        </details>
      ) : null}

      <details class="cp-explain">
        <summary>How the Crown decides</summary>
        <ol class="small">
          <li><b>It follows a script.</b> For each phase the Handbook has a table keyed by the climate. Nothing is random and it never bluffs.</li>
          <li><b>The climate</b> comes from the face-up AI card: each card measures one thing (such as Company Expectations or Debt) and maps it to a climate. After the Chairman acts, a new card is flipped and the climate is re-read.</li>
          <li><b>Ties</b> are broken with the AI cards: the arrows and the face-down card's back pick the Presidency order, the finger picks clockwise or counter-clockwise, the strip at the bottom of the card ranks regions, and the shaded slot picks which card of three to take.</li>
          <li><b>Free choices</b> that the rules leave open go to you (or, with two players, to the Player Button holder).</li>
          <li><b>Favors</b> let you steer it. Pay cubes (red) to make it act differently, or earn cubes (blue) by doing something it wants. You can never pay what you do not have.</li>
          <li><b>It never trades, bargains or plays blackmail,</b> ignores what spouse cards say (keeping their retirement discounts and points), and withholds any consent a card asks of it unless a favor pays for it.</li>
        </ol>
        <p class="small muted">{DIFFICULTY[cr.difficulty]}</p>
      </details>
    </section>
  )
}
