// Load game (DESIGN.md "Save slot", locked in round 1): every save, most recent first, with its scenario card, turn, who you play and when.
import { useEffect, useRef, useState } from 'preact/hooks'
import { SCENARIOS } from '../../../../engine/src/data/index.js'
import type { ScenarioId } from '../../../../engine/src/types.js'
import { assetPath } from '../../lib/assets.js'
import { familyColor } from '../../lib/familyColors.js'
import { useStore } from '../../lib/store.js'
import { deleteSlot, importSaveFile, listSaves, loadSlot, session, type SaveSlot } from '../../session.js'
import { MapBackdrop } from './TitleMenu.js'
import { NavWord, ago, phaseName, turnLine } from './menu_bits.js'

const SCEN_ART: Record<string, string> = { '1710': 'scenario_1710', '1758': 'scenario_1758', '1813': 'scenario_1813', long_1710: 'scenario_1710' }
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function whoLine(s: SaveSlot): string {
  const you = s.you.map((f) => familyColor(f).name)
  if (s.mode === 'solo') return `${you[0] ?? 'You'} alone against the Crown`
  if (s.mode === 'two') return `${you.join(' and ')} against the Crown`
  const others = s.families.length - s.you.length
  const ai = s.agents > 0 ? 'AI ' : ''
  if (you.length === 0) return `${others} ${ai}families`
  return `You play ${you.join(' and ')} against ${others} ${ai}famil${others === 1 ? 'y' : 'ies'}`
}

export function LoadGame(p: { onBack: () => void; onNew: () => void }) {
  useStore(session, (s) => s.rev)
  const error = useStore(session, (s) => s.error)
  const [, bump] = useState(0)
  const [confirm, setConfirm] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const saves = listSaves()
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') p.onBack() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  return (
    <main class="mn-screen">
      <MapBackdrop dim />
      <div class="mn-panel">
        <header class="mn-head">
          <h2 class="mn-screen-title">Load game</h2>
          <button type="button" class="mn-btn ghost" onClick={() => fileRef.current?.click()}>Open a save file</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden aria-label="Save file to open" onChange={async (e) => { const input = e.currentTarget as HTMLInputElement; const f = input.files?.[0]; if (f) importSaveFile(await f.text()); input.value = '' }} />
        </header>
        {error ? <p class="mn-error" role="alert">{error}</p> : null}
        {saves.length === 0 ? (
          <div class="mn-empty">
            <img src={assetPath('board/eic_watermark.webp')} alt="" />
            <div>
              <p>No saved games yet. Every game you start is saved here automatically, so you can stop at any point and pick it up later.</p>
              <button type="button" class="mn-btn primary" onClick={p.onNew}>New game</button>
            </div>
          </div>
        ) : (
          <ol class="mn-saves">
            {saves.map((s) => (
              <li key={s.id} class="mn-save" tabIndex={-1} onClick={(e) => { if (!(e.target as Element).closest('button')) loadSlot(s.id) }}>
                <img class="mn-save-art" src={assetPath(`cards/${SCEN_ART[s.scenario] ?? 'scenario_1710'}.webp`)} alt="" />
                <div>
                  <div class="mn-save-title">{s.name ?? SCENARIOS[s.scenario as ScenarioId]?.name ?? s.scenario}</div>
                  <div class="mn-save-turn">{cap(turnLine(s))}{s.over ? '' : `, ${phaseName(s.phase)}`}</div>
                  <div class="mn-save-meta">{s.named ? 'Saved' : 'Autosave'}, {whoLine(s)}, {ago(s.savedAt)}</div>
                  <div class="mn-save-fams" aria-label={`Families: ${s.families.map((f) => familyColor(f).name).join(', ')}`}>
                    {s.families.map((f, i) => <span key={i} style={{ background: familyColor(f).bg }} />)}
                  </div>
                </div>
                <div class="mn-save-act">
                  {confirm === s.id ? (
                    <>
                      <span class="mn-confirm">Delete this save? It cannot be undone.</span>
                      <button type="button" class="mn-btn danger sm" onClick={() => { deleteSlot(s.id); setConfirm(null); bump((n) => n + 1) }}>Delete</button>
                      <button type="button" class="mn-btn sm" onClick={() => setConfirm(null)}>Keep</button>
                    </>
                  ) : (
                    <>
                      <button type="button" class="mn-btn sm go" onClick={() => loadSlot(s.id)}>Continue</button>
                      <button type="button" class="mn-btn text sm" onClick={() => setConfirm(s.id)}>Delete</button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        <footer class="mn-foot-bar rule"><NavWord dir="back" onClick={p.onBack}>Back</NavWord></footer>
      </div>
    </main>
  )
}
