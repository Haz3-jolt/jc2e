// Keyboard behaviour for every `role="radiogroup"` in the client (views just render role="radio" buttons):
//  * roving tab stop: one Tab stop per group (the checked radio, else the first enabled one), the others are tabindex=-1;
//  * Arrow keys / Home / End move to the next enabled radio and select it (click), like native radios.
// Installed once from main.tsx; works by observing the DOM so no view needs to opt in.

const RADIO = '[role="radio"]'
const radios = (g: Element): HTMLElement[] => [...g.querySelectorAll<HTMLElement>(RADIO)].filter((r) => r.closest('[role="radiogroup"]') === g && !(r as HTMLButtonElement).disabled && r.getAttribute('aria-disabled') !== 'true')

export function syncRadioGroups(root: ParentNode = document): void {
  for (const g of root.querySelectorAll('[role="radiogroup"]')) {
    const rs = radios(g)
    if (!rs.length) continue
    const stop = rs.find((r) => r.getAttribute('aria-checked') === 'true') ?? rs[0]!
    for (const r of rs) { const want = r === stop ? '0' : '-1'; if (r.getAttribute('tabindex') !== want) r.setAttribute('tabindex', want) }
  }
}

export function onRadioKey(e: KeyboardEvent): void {
  const t = e.target as HTMLElement | null
  if (!t || t.getAttribute?.('role') !== 'radio' || e.altKey || e.ctrlKey || e.metaKey) return
  const g = t.closest('[role="radiogroup"]')
  if (!g) return
  const rs = radios(g)
  const i = rs.indexOf(t)
  if (i < 0) return
  let j = -1
  switch (e.key) {
    case 'ArrowRight': case 'ArrowDown': j = (i + 1) % rs.length; break
    case 'ArrowLeft': case 'ArrowUp': j = (i - 1 + rs.length) % rs.length; break
    case 'Home': j = 0; break
    case 'End': j = rs.length - 1; break
    default: return
  }
  e.preventDefault()
  const n = rs[j]!
  n.focus()
  n.click()
  // the click may re-render; re-assert the roving stop on the next frame
  requestAnimationFrame(() => { syncRadioGroups(); (document.activeElement as HTMLElement | null) !== n && n.isConnected && n.focus() })
}

// role="tablist": the selected tab is the one Tab stop; Arrow keys / Home / End move to and activate a sibling tab.
const tabs = (l: Element): HTMLElement[] => [...l.querySelectorAll<HTMLElement>('[role="tab"]')]
export function syncTabLists(root: ParentNode = document): void {
  for (const l of root.querySelectorAll('[role="tablist"]')) {
    const ts = tabs(l)
    const stop = ts.find((t) => t.getAttribute('aria-selected') === 'true') ?? ts[0]
    for (const t of ts) { const want = t === stop ? '0' : '-1'; if (t.getAttribute('tabindex') !== want) t.setAttribute('tabindex', want) }
  }
}
export function onTabKey(e: KeyboardEvent): void {
  const t = e.target as HTMLElement | null
  if (!t || t.getAttribute?.('role') !== 'tab' || e.altKey || e.ctrlKey || e.metaKey) return
  const l = t.closest('[role="tablist"]')
  if (!l) return
  const ts = tabs(l)
  const i = ts.indexOf(t)
  const j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % ts.length : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + ts.length) % ts.length : e.key === 'Home' ? 0 : e.key === 'End' ? ts.length - 1 : -1
  if (j < 0) return
  e.preventDefault()
  ts[j]!.focus()
  ts[j]!.click()
  requestAnimationFrame(() => { syncTabLists(); ts[j]!.isConnected && document.activeElement !== ts[j] && ts[j]!.focus() })
}

let installed = false
export function installA11y(): void {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('keydown', onRadioKey)
  document.addEventListener('keydown', onTabKey)
  let queued = false
  const run = () => { queued = false; syncRadioGroups(); syncTabLists() }
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run) } }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'aria-selected', 'disabled'] })
  syncRadioGroups()
  syncTabLists()
}
