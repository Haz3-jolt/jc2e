// The Court and London: Stock Exchange ovals, the Court of Directors, Pensioners, Debtors' Prison and the London Season Display with the
// prestige / law piles. Every quantity is a piece on the printed board (see NOTES/table_court.md). The Chairman's piece and the Vacant Offices
// card backs belong to OfficesLayer (same physical pieces), so they are not drawn twice.
import * as L from '../../../boardLayout.js'
import { assignFamilies } from '../../../lib/families.js'
import { playerName } from '../../../lib/format.js'
import { cardTitle } from '../../../lib/cardfaces.js'
import { Art, CardArt } from '../../Art.js'
import { openCardViewer, type ViewerCard } from '../../CardViewer.js'
import { FamilyPiece } from '../../TablePieces.js'
import { useRef } from 'preact/hooks'
import { At, Box, Ink, useTable } from '../kit.js'
import { Fade, Presence, useStableKeys } from '../MotionKit.js'
import { DISPLAY_CARD, PILES, PILE_H, PILE_W, PRISON, SHARE_VP, isBlackmail, planFamily, shareVp } from './court_plan.js'
import '../../../styles/table_court.css'

const ZONE_TITLE = { stock: 'on the Stock Exchange', court: 'in the Court of Directors', pensioners: 'a Pensioner', prison: "in Debtors' Prison" } as const

/** A pile of cards seen from the side: `count` decides how many layers show (a thicker stack = more cards). Optional `top` replaces the top card (a discard shows its top face). */
function Pile(p: { id: string; at: L.Pt; ink: L.Pt; count: number; back: string; top?: string; title: string; onClick?: () => void }) {
  const layers = p.count <= 0 ? 0 : Math.min(5, 1 + Math.floor(p.count / 7))
  return (
    <>
      {layers === 0 ? (
        <At key={p.id} p={p.at} z={5} title={p.title} class="cc-pile-at"><span class="cc-pile-empty" style={{ width: `${PILE_W}px`, height: `${PILE_H}px` }} /></At>
      ) : (
        <At key={p.id} p={p.at} z={6} title={p.title} class="cc-pile-at">
          <button type="button" class="cc-pile" style={{ width: `${PILE_W}px`, height: `${PILE_H}px` }} aria-label={p.title} onClick={p.onClick} disabled={!p.onClick}>
            {Array.from({ length: layers - 1 }, (_, i) => (
              <span key={i} class="cc-pile-layer" style={{ left: `${(layers - 1 - i) * -1.6}px`, top: `${(layers - 1 - i) * -1.6}px` }}><CardArt id={p.back} width={PILE_W} /></span>
            ))}
            <span class="cc-pile-top"><Fade key={p.top ?? p.back} drop>{p.top ? <CardArt id={p.top} width={PILE_W} /> : <CardArt id={p.back} width={PILE_W} />}</Fade></span>
          </button>
        </At>
      )}
      {p.count > 0 ? <Ink key={`${p.id}-n`} p={p.ink} size={19} class="cc-count">{p.count}</Ink> : null}
    </>
  )
}

export function CourtLayer() {
  const t = useTable()
  const planned = t ? planFamily(t.s) : { pieces: [], ink: [] }
  // a family piece is the same piece wherever it stands: a share that moves from the Court to a Stock Exchange oval, or a member who retires, glides there
  const famKeys = useStableKeys(planned.pieces, (f) => `fam:${f.owner}`, (f) => `${f.zone}:${f.anchor ?? f.key}`, 'fam')
  const prevDisplay = useRef<string[] | null>(null)
  const display0 = t?.s.londonDisplay ?? []
  const fresh = prevDisplay.current ? display0.filter((id) => !prevDisplay.current!.includes(id)) : []
  prevDisplay.current = display0
  if (!t) return null
  const { s } = t
  const fams = assignFamilies(s)
  const { pieces, ink } = planned
  const hot = t.targets.anchors ?? {}

  // London Season Display: slot i holds londonDisplay[i]; blackmail stays face-down (its identity is never rendered)
  const display = s.londonDisplay
  const viewerSet: ViewerCard[] = display.map((id) => (isBlackmail(id) ? { id, faceDown: true } : { id }))
  const discard = (ids: string[]): ViewerCard[] => [...ids].reverse().map((id) => (isBlackmail(id) ? { id, faceDown: true } : { id }))
  const pDisc = s.prestigeDiscard
  const lDisc = s.parliament.lawDiscard
  const topP = pDisc[pDisc.length - 1]
  const topL = lDisc[lDisc.length - 1]
  const sv = shareVp(s)

  return (
    <>
      <Presence>
      {pieces.map((f, fi) => {
        const fam = fams[f.owner]
        const name = playerName(s, f.owner)
        const lined = f.dim ? ' (new this turn: cannot be traded or invested yet)' : ''
        return (
          <At key={famKeys[fi]!} p={f.p} z={f.zone === 'stock' ? 12 : 10} pclass={f.zone === 'pensioners' ? `member:${f.owner}` : `share:${f.owner}`} title={`${name}: ${f.zone === 'stock' ? `Company share ${ZONE_TITLE.stock}, price £${f.price}` : f.zone === 'court' ? `Company share ${ZONE_TITLE.court}` : ZONE_TITLE[f.zone]}${lined}`} class={hot[f.anchor ?? ''] !== undefined ? 'cc-target' : ''}>
            <FamilyPiece family={fam?.id ?? 'crown'} design={f.design} size={f.size} dim={f.dim} class={f.dim ? 'cc-immature' : ''} />
          </At>
        )
      })}
      </Presence>
      {/* what a Company share is worth at the end: the punchboard token lies over the printed -1 / 1 ovals (value 2 = +2/-2 side, 3 = flipped to +3/-3), and the same number is printed beside it */}
      {sv.art ? (
        <At key="share-vp" p={SHARE_VP.at} z={9} class="cc-share-vp" title={sv.title}>
          <span class="cc-share-vp-turn" style={{ width: `${SHARE_VP.w}px` }}><Art k={sv.art} width={SHARE_VP.w} alt={sv.title} /></span>
        </At>
      ) : <At key="share-vp-hit" p={SHARE_VP.at} z={3} class="cc-share-vp-hit" title={sv.title}><span class="cc-share-vp-area" /></At>}
      <Ink key="share-vp-txt" p={SHARE_VP.ink} size={SHARE_VP.size} class={`cc-share-txt ${sv.failed ? 'cc-share-failed' : ''}`} title={sv.title}>{sv.text}</Ink>
      {ink.map((i) => <Ink key={i.key} p={i.p} size={i.size} title={i.title}>{i.text}</Ink>)}

      {/* Debtors' Prison: the printed board has none; a small ruled box in the free right-hand strip of the Vacant Offices box, titled like the printed tabs */}
      <Box key="prison-box" r={PRISON.rect} class="cc-prison" z={1} title="Debtors' Prison" />
      <Ink key="prison-t0" p={PRISON.title[0]!} size={13} class="cc-title">Debtors'</Ink>
      <Ink key="prison-t1" p={PRISON.title[1]!} size={13} class="cc-title">Prison</Ink>

      {/* London Season Display: a card is a card (keyed by its id): new ones come from the prestige deck, leaving ones go to the discard (or are taken) */}
      <Presence exitTo={(k) => (pDisc.includes(k.slice(5)) ? PILES.prestigeDiscard.p : undefined)}>
      {display.slice(0, 3).map((id, i) => {
        const r = L.londonSeason.cards[i]!
        const down = isBlackmail(id)
        const label = down ? 'Face-down blackmail card in the London Season Display' : cardTitle(id)
        const target = hot[`londonSeason.cards.${i}`] !== undefined
        return (
          <At key={`disp:${id}`} p={[r.x + r.w / 2, r.y + r.h / 2]} z={8} title={label} from={fresh.includes(id) ? PILES.prestigeDeck.p : undefined}>
            <button type="button" class={`cc-card ${target ? 'cc-target' : ''}`} aria-label={label} onClick={() => openCardViewer(viewerSet, i, 'London Season Display')}>
              <CardArt id={down ? 'back_blackmail' : id} width={DISPLAY_CARD.w} alt={down ? '' : label} />
            </button>
          </At>
        )
      })}
      </Presence>

      <Pile id="prestige-deck" at={PILES.prestigeDeck.p} ink={PILES.prestigeDeck.ink} count={s.prestigeDeck.length} back="back_prestige" title={`Prestige deck: ${s.prestigeDeck.length} cards`} />
      <Pile id="prestige-discard" at={PILES.prestigeDiscard.p} ink={PILES.prestigeDiscard.ink} count={pDisc.length} back="back_prestige" top={topP ? (isBlackmail(topP) ? 'back_blackmail' : topP) : undefined}
        title={`Prestige discard: ${pDisc.length} cards`} onClick={pDisc.length ? () => openCardViewer(discard(pDisc), 0, 'Prestige discard') : undefined} />
      <Pile id="law-deck" at={PILES.lawDeck.p} ink={PILES.lawDeck.ink} count={s.parliament.lawDeck.length} back="back_law" title={`Law deck: ${s.parliament.lawDeck.length} cards`} />
      <Pile id="law-discard" at={PILES.lawDiscard.p} ink={PILES.lawDiscard.ink} count={lDisc.length} back="back_law" top={topL}
        title={`Law discard: ${lDisc.length} cards`} onClick={lDisc.length ? () => openCardViewer(discard(lDisc), 0, 'Law discard') : undefined} />
    </>
  )
}
