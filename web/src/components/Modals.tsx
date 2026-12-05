// Modal host: renders ui.modal with focus trapping, Escape to close and focus restoration. (Owner: log_header_help.)
// Other code can add modal kinds with `registerModal(kind, Component)`; the 'player' kind has a default content below.
import type { ComponentType } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import type { OfficeId } from '../../../engine/src/types.js'
import { cardName, gbp, officeName, playerColor, playerName } from '../lib/format.js'
import { useStore } from '../lib/store.js'
import { canSeePrivate, session } from '../session.js'
import { closeModal, ui, type Modal } from '../ui.js'
import { CardModal } from './Cards.js'
import { HelpModal } from './Help.js'
import { MenuContent } from './Header.js'
import { RegionModal } from './RegionDetail.js'
import { FamilyHeadFor } from './FamilyArt.js'
import { Icon } from './Art.js'
import { AboutModal } from './About.js'
import { MoneyStack } from './ui.js'

type ModalContent = ComponentType<{ id?: string | number }>
const EXTRA: Record<string, ModalContent> = {}
/** Register (or replace) the content component for a modal kind, e.g. registerModal('player', MyPlayerSheet). */
export function registerModal(kind: string, c: ModalContent): void {
  EXTRA[kind] = c
}

export function PlayerModal(props: { id?: string | number }) {
  const s = useStore(session, (x) => x.state)
  const rev = useStore(session, (x) => x.rev)
  void rev
  const id = Number(props.id)
  const p = s?.players[id]
  if (!s || !p) return <div><h2>Family</h2></div>
  const offices = (Object.keys(s.offices) as OfficeId[]).filter((o) => s.offices[o]?.holder === id)
  const priv = canSeePrivate(session.get(), id)
  return (
    <div style={{ '--pc': playerColor(s, id) }}>
      <h2 class="pm-head"><FamilyHeadFor s={s} id={id} /><span class="pm-name">{p.isCrown ? <Icon name="crown" size={16} fallback={null} /> : <i class="dot" />} {playerName(s, id)}</span></h2>
      <div class="pm-purse"><MoneyStack n={p.cash} size={26} /></div>
      <dl class="stats">
        <div><dt>Cash</dt><dd>{gbp(p.cash)}</dd></div><div><dt>VP</dt><dd>{p.vp}</dd></div>
        <div><dt>Trophies</dt><dd>{p.trophies}</dd></div><div><dt>Law tokens</dt><dd>{p.lawTokens}</dd></div>
      </dl>
      <p><b>Offices:</b> {offices.length ? offices.map(officeName).join(', ') : <span class="muted">none</span>}</p>
      {p.spouses.length ? <p><b>Spouses:</b> {p.spouses.map(cardName).join(', ')}</p> : null}
      <p><b>Blackmail cards:</b> {p.blackmail.length}{p.blackmail.length ? ` (${p.blackmail.map((b) => (priv || b.faceUp ? cardName(b.id) : 'face-down')).join(', ')})` : ''}</p>
    </div>
  )
}
EXTRA['player'] = PlayerModal
EXTRA['about'] = AboutModal // 'About & credits' (player-only build: Setup footer and Menu)

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const LABEL: Record<string, string> = { card: 'Card', region: 'Region', help: 'How to play', menu: 'Game menu', settings: 'Settings', rules: 'How to play', player: 'Family', about: 'About and credits' }

function Content(p: { m: Modal }) {
  const { m } = p
  if (m.kind === 'card') return <CardModal id={String(m.id)} />
  if (m.kind === 'region') return <RegionModal id={String(m.id)} />
  if (m.kind === 'help' || m.kind === 'rules') return <HelpModal />
  if (m.kind === 'menu' || m.kind === 'settings') return <div><h2>Game menu</h2><MenuContent onDone={closeModal} /></div>
  const X = EXTRA[m.kind]
  return X ? <X id={m.id} /> : null
}

export function Modals() {
  const m = useStore(ui, (x) => x.modal)
  const box = useRef<HTMLDivElement>(null)
  const kindKey = m ? `${m.kind}:${m.id ?? ''}` : ''
  useEffect(() => {
    if (!m) return
    const prev = document.activeElement as HTMLElement | null
    const el = box.current
    el?.querySelector<HTMLElement>('.modal-close')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ak-lb')) return // the full-size viewer on top handles its own keys
      if (e.key === 'Escape') { e.stopPropagation(); closeModal(); return }
      if (e.key !== 'Tab' || !el) return
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement)
      if (!items.length) { e.preventDefault(); return }
      const first = items[0]!, last = items[items.length - 1]!
      if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('keydown', onKey, true); prev?.focus?.() }
  }, [kindKey])
  return (
    <>
      {m ? (
        <div class="modal-backdrop" onClick={closeModal} role="presentation">
          <div class="modal" role="dialog" aria-modal="true" aria-label={LABEL[m.kind] ?? 'Details'} ref={box} onClick={(e) => e.stopPropagation()}>
            <button type="button" class="btn ghost modal-close" onClick={closeModal} aria-label="Close">×</button>
            <Content m={m} />
          </div>
        </div>
      ) : null}
    </>
  )
}
