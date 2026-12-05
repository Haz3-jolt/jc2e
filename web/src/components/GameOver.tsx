// Final standings: the families on a printed podium (their own board nameplates) and a ledger of where the Victory Points came from.
import { useEffect, useRef } from 'preact/hooks'
import { isOver } from '../../../engine/src/engine.js'
import { useStore } from '../lib/store.js'
import { playerName } from '../lib/format.js'
import { familyOfPlayer } from '../lib/families.js'
import { VP_SOURCE_LABEL, VP_SOURCE_ORDER, breakdownVp } from '../lib/finalScore.js'
import { leaveGame, session } from '../session.js'
import { AgentDebrief } from './AgentBits.js'
import { Art, Icon } from './Art.js'
import { FamilyHead } from './FamilyArt.js'
import '../styles/gameover.css'

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']

export function GameOver() {
  const s = useStore(session, (x) => x.state)
  const box = useRef<HTMLElement>(null)
  const over = !!s && isOver(s)
  // the result replaces the decision panel: park keyboard / screen-reader focus on it when the game ends
  useEffect(() => {
    const a = document.activeElement
    if (over && box.current && (!a || a === document.body || !a.isConnected || a.closest('.decision'))) box.current.focus({ preventScroll: true })
  }, [over])
  if (!s || !isOver(s)) return null
  const winners = s.winner ?? []
  const bd = breakdownVp(s)
  const ranked = [...bd].sort((a, b) => (winners.includes(b.id) ? 1 : 0) - (winners.includes(a.id) ? 1 : 0) || b.total - a.total || a.id - b.id)
  const fams = Object.fromEntries(s.players.map((p) => [p.id, familyOfPlayer(s, p.id)]))
  const wname = winners.map((w) => playerName(s, w)).join(' & ') || '–'
  const rows = VP_SOURCE_ORDER.filter((k) => bd.some((b) => b.parts[k] !== 0))
  return (
    <section class="panel gameover" id="decision" ref={box} tabIndex={-1} aria-label="Final standings">
      <span class="orn-plate go-plate"><Art k="board/cover_ornament" class="go-orn" alt="" loading="lazy" /></span>
      <div class="go-main">
        <div class="go-kicker">Game over, the final reckoning</div>
        <h2 class="go-title">{s.companyFailed ? 'The Company has failed' : 'The Company endures'}</h2>
        <p class="go-lede">
          {winners.length ? <>The honours go to <b>{wname}</b>{winners.length === 1 && fams[winners[0]!] && !fams[winners[0]!]!.isCrown ? <>, of the {fams[winners[0]!]!.name} family</> : null}.</> : 'No winner was recorded.'}
        </p>

        <ol class="go-podium">
          {ranked.map((b, i) => {
            const fam = fams[b.id]!
            const won = winners.includes(b.id)
            return (
              <li key={b.id} class={`go-row ${won ? 'won' : ''}`} style={{ '--pc': fam.colour }}>
                <span class="go-rank" aria-label={`Place ${i + 1}`}>{ROMAN[i] ?? i + 1}</span>
                <FamilyHead fam={fam} class="go-head" />
                <span class="go-who">
                  <b>{playerName(s, b.id)}</b>
                  <i>{won ? <><Icon name="trophy" size={13} /> Winner</> : `£${s.players[b.id]!.cash}, power ${b.power}`}</i>
                </span>
                <span class="go-vp"><b>{b.total}</b><i>VP</i></span>
              </li>
            )
          })}
        </ol>

        <h3 class="go-sub">Where the points came from</h3>
        <div class="go-ledger-wrap">
          <table class="go-ledger">
            <thead>
              <tr>
                <th scope="col"><span class="sr">Source</span></th>
                {ranked.map((b) => <th key={b.id} scope="col" style={{ '--pc': fams[b.id]!.colour }} title={playerName(s, b.id)}><span>{fams[b.id]!.isCrown ? 'Crown' : fams[b.id]!.name}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => (
                <tr key={k}>
                  <th scope="row">{VP_SOURCE_LABEL[k]}</th>
                  {ranked.map((b) => <td key={b.id} class={b.parts[k] < 0 ? 'neg' : b.parts[k] === 0 ? 'nil' : ''}>{b.parts[k] === 0 ? '0' : b.parts[k] > 0 ? b.parts[k] : `−${-b.parts[k]}`}</td>)}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                {ranked.map((b) => <td key={b.id}>{b.total}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="small muted go-note">Ties are broken by windows, then by seat order from the Prime Minister. “Earned during play” holds retirements, spouses and prizes taken before the final scoring.</p>
        <AgentDebrief />
        <button class="btn primary" onClick={leaveGame}>New game</button>
      </div>
    </section>
  )
}
