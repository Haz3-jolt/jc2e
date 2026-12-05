// Draws a MatPlan (mat_layout.ts): the printed face of the family mat, the tableau, every piece on it, and the hotspot rings a decision puts on it.
// Everything is positioned in canvas px inside one scaled box; a piece keeps its `key` across renders so it glides (CSS transition on left / top) instead of re-mounting.
import type { ComponentChildren } from 'preact'
import { useStore } from '../../lib/store.js'
import { asset, assetPath } from '../../lib/assets.js'
import { isLandscape } from '../../lib/cardfaces.js'
import { createStore } from '../../lib/store.js'
import { ui } from '../../ui.js'
import { act, session } from '../../session.js'
import { Coin, Token, useManifestTick } from '../Art.js'
import { CardThumb, LANDSCAPE_K } from '../CardParts.js'
import type { ViewerCard } from '../CardViewer.js'
import { Bead, Cube, FamilyPiece, VpMarker } from '../TablePieces.js'
import { isMatAnchor, type MatItem, type MatPlan, ROUNDEL_R } from './mat_layout.js'
import { dragStore } from './drag/drag_core.js'
import '../../styles/table_mats.css'

/** The card under the pointer: MatDock shows it large next to the mat (hover details; a click opens the full viewer). */
export interface MatPeekState { id: string; showBack?: boolean; note?: string; title?: string; x: number; y: number }
export const matPeek = createStore<{ peek: MatPeekState | null }>({ peek: null })

const BASE_Z: Record<MatItem['t'], number> = { slot: 1, card: 10, coin: 12, token: 14, family: 16, cube: 18, vp: 16, ink: 30, plaque: 24, bead: 40 }

/** the cards of a plan a viewer pages through (face-down ones are skipped: their identity stays hidden) */
export function viewerSetOf(plan: MatPlan): { set: ViewerCard[]; index: Map<string, number> } {
  const set: ViewerCard[] = []
  const index = new Map<string, number>()
  for (const it of plan.items) {
    if (it.t !== 'card' || it.faceDown) continue
    index.set(it.key, set.length)
    set.push({ id: it.id, showBack: it.showBack, note: it.note })
  }
  return { set, index }
}

function Piece(p: { it: MatItem; vs: ReturnType<typeof viewerSetOf>; label: string; src?: string }): preact.JSX.Element | null {
  const { it, vs } = p
  let body: ComponentChildren = null
  switch (it.t) {
    case 'card': {
      const land = isLandscape(it.id) && !it.faceDown
      body = (
        <CardThumb
          id={it.id} size={land ? it.w / LANDSCAPE_K : it.w} faceDown={it.faceDown} showBack={it.showBack} stamp={it.stamp} note={it.note} title={it.title}
          set={vs.set} index={vs.index.get(it.key) ?? 0} setLabel={p.label} loading="eager"
        />
      )
      break
    }
    case 'coin': body = <Coin value={it.value} size={it.size} class="mat-coin" />; break
    case 'token': body = <Token name={it.name} width={it.size} alt={it.title ?? it.name} />; break
    case 'family': body = <FamilyPiece family={it.family} design={it.design} size={it.size} dim={it.dim} title={it.title} />; break
    case 'bead': body = <Bead family={it.family} size={it.size} title={it.title} />; break
    case 'cube': body = <Cube kind={it.kind} family={it.family} size={it.size} title={it.title} />; break
    case 'vp': body = <VpMarker family={it.family} label={it.label} size={it.size} title={it.title} />; break
    case 'ink': body = <span class="mat-ink-t" style={{ fontSize: `${it.size}px` }}>{it.text}</span>; break
    case 'slot': body = <span class={`mat-slot-box ${it.round ? 'round' : ''}`} style={{ width: `${it.w}px`, height: `${it.h}px` }}>{it.label ? <i class={it.right ? 'r' : ''} style={{ fontSize: '19px' }}>{it.label}</i> : null}</span>; break
    case 'plaque': body = <span class="mat-plaque-t" style={{ width: `${it.w}px`, height: `${it.h}px` }}>{it.text}</span>; break
  }
  const align = it.t === 'ink' ? it.align ?? 'left' : 'center'
  const peekable = it.t === 'card' && !it.faceDown
  return (
    <div
      class={`mat-it mat-${it.t} ${it.t === 'ink' ? `al-${align}` : ''} ${it.t === 'token' && it.dim ? 'dim' : ''}${p.src ? ' dg-src' : ''}`}
      data-drag-src={p.src}
      style={{ left: `${it.x}px`, top: `${it.y}px`, zIndex: BASE_Z[it.t] + (it.z ?? 0) }}
      title={it.t === 'card' ? undefined : it.title}
      onPointerEnter={peekable ? (e) => { if ((e as PointerEvent).pointerType === 'mouse') matPeek.set({ peek: { id: (it as Extract<MatItem, { t: 'card' }>).id, showBack: (it as Extract<MatItem, { t: 'card' }>).showBack, note: it.t === 'card' ? it.note : undefined, title: it.title, x: (e as PointerEvent).clientX, y: (e as PointerEvent).clientY } }) } : undefined}
      onPointerLeave={peekable ? () => matPeek.set({ peek: null }) : undefined}
    >
      {body}
    </div>
  )
}

/** The rings of the open decision that sit on this mat: `ui.boardTargets.anchors` entries named mat.*; a click acts like a board hotspot. */
function MatHot(p: { plan: MatPlan; k: number }) {
  const targets = useStore(ui, (x) => x.boardTargets)
  const options = useStore(session, (x) => x.options)
  const decider = useStore(session, (x) => x.state?.pending?.player ?? null)
  // the rings belong to the mat of the player who decides
  const names = decider === p.plan.owner ? Object.keys(targets.anchors ?? {}).filter((n) => isMatAnchor(n) && n in p.plan.anchors) : []
  if (!names.length) return null
  const bw = Math.max(2.5, 2.4 / p.k)
  return (
    <>
      {names.map((name) => {
        const r = p.plan.anchors[name]!
        const label = targets.anchorLabels?.[name]
        const round = name.startsWith('mat.action.')
        const side = round ? 'right' : r.y < 90 ? 'below' : 'above'
        return (
          <div key={name} class="mat-hot-at" style={{ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }}>
            <button
              type="button" class={`mat-hot ${round ? 'round' : ''}`} data-drop={name} aria-label={label ?? 'Choose here'} title={label}
              style={{ borderWidth: `${bw}px`, ...(round ? { borderRadius: '50%', left: `${r.w / 2 - ROUND_D / 2}px`, top: `${r.h / 2 - ROUND_D / 2}px`, width: `${ROUND_D}px`, height: `${ROUND_D}px`, right: 'auto', bottom: 'auto' } : null) }}
              onClick={() => {
                if (targets.anchorActions?.[name]?.() === true) return
                const idx = targets.anchors![name]
                if (idx !== undefined && options[idx]) act(options[idx]!)
              }}
            >
              {label ? <span class={`mat-hot-label at-${side}`} style={{ fontSize: `${Math.max(15, 13 / p.k)}px`, '--lw': `${Math.max(r.w, 150)}px` } as never}>{round ? shortAction(label) : label}</span> : null}
            </button>
          </div>
        )
      })}
    </>
  )
}
const ROUND_D = 2 * ROUNDEL_R + 6
/** The printed words ("Enlist Writer", "Buy Shipyard") already stand beside each roundel: the ring only adds what is new ("Shipyard, £2"). */
export const shortAction = (label: string): string => { const t = label.replace(/^(Enlist|Buy|Seek)\s+(a |an )?(Company )?/i, ''); return t.charAt(0).toUpperCase() + t.slice(1) }

/** The whole mat at scale `k` (canvas px -> screen px). */
export function MatCanvas(p: { plan: MatPlan; k: number }) {
  useManifestTick()
  const { plan, k } = p
  const fr = plan.frame
  const key = plan.crown ? 'mats/crown_board' : plan.face === 'charter' ? plan.family.charterKey : plan.family.boardKey
  const a = asset(key)
  const vs = viewerSetOf(plan)
  const label = `${plan.family.name} family`
  // the supply pieces and the opportunity bead of the family that decides can be picked up (components/table/drag): a lift cue and the marker the pointer hit test looks for
  const carry = useStore(dragStore, (x) => `${x.plan.family?.owner === plan.owner ? 'f' : ''}${x.plan.bead?.owner === plan.owner ? 'b' : ''}`)
  const srcOf = (key: string): string | undefined => (key.startsWith('sup:') && key !== 'sup:n' && key !== 'sup:none' && carry.includes('f') ? 'family' : key === 'bead' && carry.includes('b') ? 'bead' : undefined)
  return (
    <div class="mat-scale" style={{ width: `${fr.w * k}px`, height: `${fr.h * k}px` }}>
      <div class="mat-canvas" style={{ width: `${fr.w}px`, height: `${fr.h}px`, transform: `scale(${k})`, '--pc': plan.family.colour, '--k': k } as never}>
        <div class="mat-tableau" style={{ left: `${fr.tableau.x}px`, top: `${fr.tableau.y}px`, width: '640px', height: '577px' }}>
          <div class="mat-rail" />
        </div>
        <div class={`mat-face ${plan.crown ? 'crown' : ''}`} style={{ left: `${fr.face.x}px`, top: `${fr.face.y}px`, width: `${fr.face.w}px`, height: `${fr.face.h}px` }}>
          <div class="mat-face-in" style={{ width: `${fr.face.crop.w}px` }}>
            {a ? (
              <img src={assetPath(a.file)} width={plan.crown ? fr.face.crop.w : a.w} height={plan.crown ? fr.face.h : a.h} alt={`${plan.family.name} ${plan.crown ? 'board' : plan.face === 'charter' ? 'firm charter' : 'family board'}`} draggable={false} decoding="async" style={plan.crown ? { width: '100%', height: '100%' } : undefined} />
            ) : null}
          </div>
        </div>
        {plan.items.map((it) => <Piece key={it.key} it={it} vs={vs} label={label} src={srcOf(it.key)} />)}
        <MatHot plan={plan} k={k} />
      </div>
    </div>
  )
}
