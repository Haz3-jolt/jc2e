// Gallery of every table piece at 24 / 48 / 96 px on light and dark parchment, plus the family colour table.
// Mounted by the maintainer at /?pieces (see NOTES/table_pieces.md). Owner: table_pieces.
import type { ComponentChildren } from 'preact'
import { FAMILY_COLORS, FAMILY_IDS_ORDER, PAWN_COLORS, type PieceFamilyKey } from '../lib/familyColors.js'
import { Bead, Cube, Die, Dome, Elephant, FamilyPiece, Flag, PIECE_MM, Pawn, Tower, VpMarker } from './TablePieces.js'
import '../styles/pieces.css'

const SIZES = [24, 48, 96] as const

/** One specimen block: the same variants at three sizes, once on light and once on dark parchment. */
function Specimen(p: { title: string; note?: string; render: (size: number) => ComponentChildren; sizes?: readonly number[] }) {
  const sizes = p.sizes ?? SIZES
  return (
    <section class="pcg-spec">
      <h3>{p.title}</h3>
      {p.note ? <p class="pcg-note">{p.note}</p> : null}
      <div class="pcg-panels">
        {(['light', 'dark'] as const).map((theme) => (
          <div key={theme} class={`pcg-panel pc-scope-${theme}`} data-theme-panel={theme}>
            {sizes.map((s) => (
              <div key={s} class="pcg-row">
                <span class="pcg-size">{s}px</span>
                <span class="pcg-items">{p.render(s)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}

const FAMS = FAMILY_IDS_ORDER
export function ColourTable() {
  return (
    <table class="pcg-table">
      <thead>
        <tr><th>Family</th><th>Body (background)</th><th>Design (ink)</th><th>Pantone</th><th>Piece, VP marker, firm cube</th></tr>
      </thead>
      <tbody>
        {([...FAMS, 'crown'] as PieceFamilyKey[]).map((f, i) => {
          const c = FAMILY_COLORS[f]
          return (
            <tr key={f}>
              <td>{c.name}</td>
              <td><span class="pcg-sw" style={{ background: c.bg }} /> <code>{c.bg}</code></td>
              <td><span class="pcg-sw" style={{ background: c.ink }} /> <code>{c.ink}</code></td>
              <td>{c.pantoneBg} / {c.pantoneInk}</td>
              <td class="pcg-inline">
                <FamilyPiece family={f} design={i * 3} size={36} />
                <VpMarker family={f} size={28} />
                <Cube kind="firm" family={f} size={26} />
                <Bead family={f} size={26} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function PiecesGallery() {
  return (
    <main class="pcg">
      <h1>Table pieces</h1>
      <p class="pcg-note">
        Every physical piece without printed art, redrawn in the printed / wooden style of the game (sources: Wood Manifest, Flags PDF, STL models).
        Each block shows the piece at 24, 48 and 96 px on light and dark parchment.
      </p>
      <section class="pcg-spec"><h3>Family colours</h3><ColourTable /></section>

      <Specimen title="Pawns" note={`3 red (${PAWN_COLORS.red.use}), 2 black (${PAWN_COLORS.black.use}), 1 silver (${PAWN_COLORS.silver.use}). 28 mm tall.`} render={(s) => (
        <>
          <Pawn color="red" size={s} /><Pawn color="black" size={s} /><Pawn color="silver" size={s} />
        </>
      )} />
      <Specimen title="Family members" note="Each family has the same 18 portraits; the body colour and ink come from the Pantone pair." render={(s) => (
        <>{FAMS.map((f, i) => <FamilyPiece key={f} family={f} design={i * 3 + 1} size={s} />)}<FamilyPiece family="crown" design={5} size={s} /></>
      )} />
      <Specimen title="The 18 portrait designs" note="Hastings blue, designs 0-17." sizes={[48, 96]} render={(s) => (
        <>{Array.from({ length: 18 }, (_, d) => <FamilyPiece key={d} family="hastings" design={d} size={s} />)}</>
      )} />
      <Specimen title="Victory point markers" note={`${PIECE_MM.vp.w} mm disc, one per family, printed +20.`} render={(s) => (
        <>{FAMS.map((f) => <VpMarker key={f} family={f} size={s} />)}</>
      )} />
      <Specimen title="Cubes" note="Orange 471C (fatigue on office cards, unrest on regions), red 200C Crown promise, family-coloured firm cubes." render={(s) => (
        <>
          <Cube kind="fatigue" size={s} /><Cube kind="unrest" size={s} /><Cube kind="promise" size={s} />
          {FAMS.map((f) => <Cube key={f} kind="firm" family={f} size={s} />)}
        </>
      )} />
      <Specimen title="Opportunity beads" note="Clear 15 mm glass; tinted per family on the table so the six can be told apart." render={(s) => (
        <><Bead size={s} />{FAMS.map((f) => <Bead key={f} family={f} size={s} />)}</>
      )} />
      <Specimen title="Dice" note="10 red / black marbled six-sided dice with white pips." render={(s) => (
        <>{[1, 2, 3, 4, 5, 6].map((v) => <Die key={v} value={v} size={s} />)}</>
      )} />
      <Specimen title="Storm die" note="Faces: 2 W, 3 S, 2 E, 1 with all three storms, and two blank 4s (engine STORM_DIE order)." render={(s) => (
        <>{[0, 1, 2, 3, 4, 5].map((v) => <Die key={v} kind="storm" value={v} size={s} />)}</>
      )} />
      <Specimen title="Metal flags" note="Gold, silver, bronze; starred capital flag and plain dominated-region flag." render={(s) => (
        <>
          {(['gold', 'silver', 'bronze'] as const).map((m) => <Flag key={m} color={m} star size={s} />)}
          {(['gold', 'silver', 'bronze'] as const).map((m) => <Flag key={m + 'p'} color={m} size={s} />)}
        </>
      )} />
      <Specimen title="Elephant (STL)" note="Side elevation of the resin Elephant, engraved from the STL model." sizes={[48, 96, 192]} render={(s) => (
        <><Elephant size={s} /><Elephant size={s} facing="left" /></>
      )} />
      <Specimen title="Towers and domes (STL)" note="One tower level, stacks of levels, and domes on towers (the dome is not a level); empire flag on top." sizes={[48, 96]} render={(s) => (
        <>
          <Tower levels={1} size={s} /><Tower levels={3} size={s} />
          <Dome levels={0} size={s} /><Dome levels={1} size={s} /><Dome levels={3} size={s} /><Dome levels={2} flag="gold" size={s} /><Dome levels={2} flag="bronze" size={s} />
        </>
      )} />
      <Specimen title="Everything at 16 px" note="The smallest size the UI uses (track strips, log lines)." sizes={[16]} render={(s) => (
        <>
          <Pawn color="red" size={s} /><Pawn color="black" size={s} /><Pawn color="silver" size={s} />
          {FAMS.map((f, i) => <FamilyPiece key={f} family={f} design={i * 3 + 1} size={s} />)}
          {FAMS.map((f) => <VpMarker key={f} family={f} size={s} />)}
          <Cube kind="unrest" size={s} /><Cube kind="promise" size={s} /><Bead family="hastings" size={s} /><Die value={5} size={s} /><Die kind="storm" value={3} size={s} />
          <Flag color="gold" star size={s} /><Flag color="silver" size={s} /><Elephant size={s} /><Tower levels={1} size={s} /><Dome levels={1} size={s} />
        </>
      )} />
    </main>
  )
}

export default PiecesGallery
