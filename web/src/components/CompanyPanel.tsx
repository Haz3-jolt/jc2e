// The Company's public board: tracks, Power tree, policy dial, Parliament, offices, Court & Stock Exchange, prizes, London Season, events.
// Pure display (owner: company_mats). Everything here is public information.
import type { ComponentChildren } from 'preact'
import { BLACKMAIL, DIAL, OFFICE_DEFS, OPERATION_ORDER, SCENARIOS, STANDING, STOCK_PRICES } from '../../../engine/src/data/index.js'
import { companyIsWeak, totalShares } from '../../../engine/src/mech/basic.js'
import type { GameState, OfficeId } from '../../../engine/src/types.js'
import { useStore } from '../lib/store.js'
import { officeName, playerName } from '../lib/format.js'
import { session } from '../session.js'
import { openModal } from '../ui.js'
import { CardRow, CardStack, CardThumb, DeckPile } from './Cards.js'
import { PlayerChip } from './Decision.js'
import { Art, Token } from './Art.js'
import { DialKeys, DialWheel, spaceLabel } from './DialWheel.js'
import { PrizeBoxes } from './PrizeBoxes.js'
import { PowerTreeArt, POWER_NAME } from './TrackStrip.js'
import { BalanceStrip, CONSEQUENCE_LABEL, consequenceText, DebtTrack, FamilyDot, StandingTrack, TargetIcon, TurnStrip, VpStrip } from './Tracks.js'
import { Money, MoneyStack } from './ui.js'
import '../styles/company.css'

const OP_UNITS = ['chairman', 'director', 'shipping', 'military', 'presidency:bombay', 'presidency:madras', 'presidency:bengal', 'china']

/** The office whose Company Operation is running right now (null outside the Operation phase). */
export function actingOffice(s: GameState): OfficeId | null {
  if (s.phase !== 'operation') return null
  const idx = s.ctx?.idx
  if (typeof idx !== 'number' || idx < 0 || idx >= OP_UNITS.length) return null
  const u = OP_UNITS[idx]!
  if (u === 'director') return s.offices.governor_general?.inPlay ? 'governor_general' : 'director_of_trade'
  if (u === 'shipping') return 'manager_of_shipping'
  if (u === 'military') return 'military_affairs'
  if (u === 'china') return 'superintendent_china'
  if (u.startsWith('presidency:')) return `president_${u.slice(11)}` as OfficeId
  return 'chairman'
}

/** Offices in play, in Operation order (the red ribbon), then Governors. */
export function ribbonOffices(s: GameState): OfficeId[] {
  const inPlay = (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o].inPlay)
  const rank = (o: OfficeId): number => {
    const k = OPERATION_ORDER.indexOf(o === 'governor_general' ? 'director_of_trade' : o)
    return k >= 0 ? k : 100 + OFFICE_DEFS[o].order
  }
  return inPlay.sort((a, b) => rank(a) - rank(b))
}

function Sec(p: { title: ComponentChildren; children: ComponentChildren; open?: boolean; class?: string; right?: ComponentChildren }) {
  return (
    <details class={`co-sec ${p.class ?? ''}`} open={p.open !== false}>
      <summary><span class="co-sec-t">{p.title}</span>{p.right ? <span class="co-sec-r">{p.right}</span> : null}</summary>
      <div class="co-sec-b">{p.children}</div>
    </details>
  )
}

/** The printed office cartouche for an office, when the board has one. */
const OFFICE_BADGE: Partial<Record<OfficeId, string>> = {
  chairman: 'chairman', director_of_trade: 'director_of_trade', governor_general: 'director_of_trade', manager_of_shipping: 'manager_of_shipping',
  military_affairs: 'military_affairs', president_bombay: 'crown_bombay', president_madras: 'crown_madras', president_bengal: 'crown_bengal', superintendent_china: 'china',
}

function Ribbon(p: { s: GameState }) {
  const s = p.s
  const acting = actingOffice(s)
  const deciding = s.pending?.player ?? null
  return (
    <ol class="ribbon-list">
      {ribbonOffices(s).map((o) => {
        const st = s.offices[o]
        const def = OFFICE_DEFS[o]
        const isActing = acting === o
        const badge = OFFICE_BADGE[o]
        return (
          <li key={o} class={`rb ${isActing ? 'acting' : ''} ${st.holder === null ? 'vacant' : ''}`} aria-current={isActing ? 'step' : undefined}>
            <span class="rb-cart" aria-hidden="true">{badge ? <Art k={`board/phase_${badge}`} alt="" width={26} height={26} loading="lazy" /> : null}</span>
            <button type="button" class="rb-name" onClick={() => openModal({ kind: 'card', id: o })} title="What does this office do?">
              {officeName(o)}
            </button>
            <span class="rb-holder">
              {st.holder === null ? <span class="vacant">vacant</span> : <PlayerChip id={st.holder} small />}
              {isActing ? <span class="rb-now" title={deciding !== null ? `${playerName(s, deciding)} is deciding` : 'Acting now'}>acting now</span> : null}
            </span>
            <span class="rb-meta">
              {st.fatigue ? <span class="fatigue" title={`Fatigue ${st.fatigue}: fewer dice this turn`}>{'◆'.repeat(Math.min(st.fatigue, 6))}<span class="sr"> fatigue {st.fatigue}</span></span> : null}
              {def.hasTreasury ? <span title="Treasury"><MoneyStack n={st.treasury} size={18} maxPerStack={3} /></span> : o === 'superintendent_china' && st.ships ? <b title="Ships in the China treasury" class="rb-ships"><Token name="ship_company" width={22} alt="" />×{st.ships}</b> : null}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function CourtBoard(p: { s: GameState }) {
  const s = p.s
  const immature = (id: number): boolean => s.immatureShares.includes(id)
  const seen: Record<number, number> = {}
  return (
    <div class="court">
      <div class="court-row">
        <span class="court-lbl">Chairman’s slot</span>
        <span class="slot">{s.chairmanShare && s.chairman !== null ? <FamilyDot s={s} id={s.chairman} title="Chairman" /> : <FamilyDot s={s} id={null} />}</span>
      </div>
      <div class="court-row">
        <span class="court-lbl">Court of Directors<span class="muted">, {s.court.length} share{s.court.length === 1 ? '' : 's'}</span></span>
        <span class="slot">
          {s.court.length === 0 ? <span class="muted small">no shares</span> : s.court.map((id, i) => {
            seen[id] = (seen[id] ?? 0) + 1
            const fresh = immature(id) && seen[id]! > s.court.filter((x) => x === id).length - s.immatureShares.filter((x) => x === id).length
            return <FamilyDot key={i} s={s} id={id} hollow={fresh} title={fresh ? 'new this turn: cannot be traded yet' : 'Company share'} />
          })}
        </span>
      </div>
      <div class="court-row col">
        <span class="court-lbl">Stock Exchange<span class="muted">. The rightmost becomes a share first</span></span>
        <span class="stock">
          {STOCK_PRICES.map((price, i) => (
            <span key={i} class="stock-sp"><Money n={price} /><FamilyDot s={s} id={s.stock[i] ?? null} title={`for sale at £${price}`} /></span>
          ))}
        </span>
      </div>
    </div>
  )
}

function Parliament(p: { s: GameState }) {
  const s = p.s
  const cur = s.parliament.current
  const passed = s.company.passedLaws
  const dial = DIAL[s.parliament.dial]
  return (
    <>
      <div class="pm-row">
        <span class="pmi"><span class="muted small">Prime Minister</span> <PlayerChip id={s.parliament.pm} small /></span>
        <span class="pmi"><span class="muted small">Opposition</span> {s.parliament.oppositionLeader === null ? <span class="muted">none</span> : <PlayerChip id={s.parliament.oppositionLeader} small />}</span>
      </div>
      <div class="sub-t">Laws in force {s.company.deregulated ? <span class="chip small">Deregulated</span> : null}</div>
      <div class="lawtable">
        <CardStack class="lawtable-laws" cards={passed.map((l) => ({ id: l }))} size="md" overlap={0.45} label="Laws in force" empty={<span class="muted small">none yet</span>} />
        {cur ? (
          <div class="floor" title={`On the floor of Parliament: support ${cur.support}`}>
            <CardThumb id={cur.lawId} size="md" set={[{ id: cur.lawId }]} setLabel="On the floor of Parliament" />
            <span class="floor-n"><span class="muted small">On the floor</span><b>support {cur.support}</b></span>
          </div>
        ) : null}
        <DeckPile kind="law" count={s.parliament.lawDeck.length} size="sm" label="Law deck" discard={s.parliament.lawDiscard.length} />
      </div>
      {dial ? <div class="small dialnote"><b>{CONSEQUENCE_LABEL[dial.consequence]}</b> <TargetIcon target={dial.target} size={16} />: {consequenceText(s.parliament.dial)}</div> : null}
    </>
  )
}

function LondonSeason(p: { s: GameState }) {
  const s = p.s
  return (
    <>
      {/* public prestige cards are face-up; blackmail stays face-down on the real blackmail back (identity not rendered) */}
      <div class="lawtable">
        <CardRow
          cards={s.londonDisplay.map((id) => (BLACKMAIL[id] ? { id, faceDown: true } : { id }))}
          size="md"
          label="London Season Display"
          empty={<span class="muted small">the Display is empty</span>}
        />
        <DeckPile kind="prestige" count={s.prestigeDeck.length} size="sm" label="Prestige deck" discard={s.prestigeDiscard.length} />
      </div>
    </>
  )
}

export function CompanyPanel() {
  const s = useStore(session, (x) => x.state)
  if (!s) return null
  const co = s.company
  const weak = companyIsWeak(s)
  const scen = SCENARIOS[s.config.scenario]
  const expect = STANDING.expectations[co.standing] ?? 0
  return (
    <section class="panel company" aria-label="The Company">
      <h2>The Company{scen ? <span class="co-scen">, {scen.name}</span> : null}</h2>

      <Sec title="Turn" right={<span class="small muted">{s.turn} of {s.finalTurn}</span>}>
        <TurnStrip turn={s.turn} finalTurn={s.finalTurn} />
      </Sec>

      <Sec title="Balance" right={<span class="co-bal-r"><MoneyStack n={co.balance} size={20} maxPerStack={4} /></span>}>
        <BalanceStrip balance={co.balance} />
        <div class="co-sub small muted">
          Share value <b>±{co.shareValue}</b>,{' '}
          <span title="Emergency loans taken so far this turn; 1–2 loans cost a Standing, 3+ cost two">loans this turn <b class={co.emergencyLoansThisTurn ? 'bad' : ''}>{co.emergencyLoansThisTurn}</b></span>
        </div>
      </Sec>

      <Sec title="Debt" right={<span class="small muted">expense <Money n={co.debt} bare /> / turn</span>}>
        <DebtTrack debt={co.debt} />
      </Sec>
      <Sec title="Standing" right={co.standing === 0 ? <b class="bad">Failed</b> : <span class="small muted">expects <Money n={expect} bare /></span>}>
        <StandingTrack standing={co.standing} />
        <div class="small muted track-note">
          Revenue checks the Balance against the expectation under the marker. <span class="lined-key">Lined</span> spaces on Standing or Debt make Company shares <b>weak</b>{weak ? <>, and <b class="bad">right now they are</b></> : null}. The starred space forces the Deregulation vote; S marks the Standing where it can be called.
        </div>
      </Sec>

      <Sec title="Victory points" open={false}>
        <VpStrip s={s} />
      </Sec>

      <Sec title="Power track" class="pp" right={<span class="small muted">{POWER_NAME[s.power.tokens[0]]} leads</span>}>
        <PowerTreeArt tokens={s.power.tokens} />
        <div class="pt-legend">
          {s.power.tokens.flatMap((t, i) => [<TargetIcon key={`i${t}`} target={t} size={16} />, <span key={`n${t}`}>{POWER_NAME[t]}</span>, <b key={`v${t}`}>{[2, 1, 0, 0][i]}</b>])}
        </div>
        <div class="small muted track-note">Higher on the tree = more Power per enterprise of that type.</div>
      </Sec>

      <Sec title="Policy dial" class="pp" right={<span class="small muted">{spaceLabel(s.parliament.dial)}</span>}>
        <DialWheel current={s.parliament.dial} />
        <DialKeys />
      </Sec>

      <Sec title="Parliament"><Parliament s={s} /></Sec>

      <Sec title="Offices" right={<span class="small muted">in Operation order</span>}><Ribbon s={s} /></Sec>

      <Sec title="Court & Stock Exchange" right={<span class="small muted">{totalShares(s)} share{totalShares(s) === 1 ? '' : 's'}</span>}>
        <CourtBoard s={s} />
      </Sec>

      <Sec title="Prizes" open={s.prizes.some((x) => x.length > 0)}>
        <PrizeBoxes s={s} />
      </Sec>

      <Sec title="Waiting & London" class="misc">
        <div class="sub-t">Pensioners</div>
        <div class="cochips">{s.pensioners.length ? s.pensioners.map((id, i) => <FamilyDot key={i} s={s} id={id} title="Pensioner" />) : <span class="muted small">none</span>}</div>
        {s.debtorsPrison.length ? (
          <>
            <div class="sub-t">Debtor’s Prison</div>
            <div class="cochips">{s.debtorsPrison.map((id, i) => <FamilyDot key={i} s={s} id={id} title="Debtor’s Prison" />)}</div>
          </>
        ) : null}
        <div class="sub-t">London Season Display</div>
        <LondonSeason s={s} />
        <div class="sub-t">India events</div>
        <div class="small">Event stack: <b>{s.events.stack.length}</b> tile{s.events.stack.length === 1 ? '' : 's'} left{s.events.discard.length ? <span class="muted">, {s.events.discard.length} resolved</span> : null}</div>
      </Sec>
    </section>
  )
}
