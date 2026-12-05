// Player-only build: registers the service worker (sw.js, written by scripts/build_static.mjs: it precaches the app and the art so the game works offline) and shows two small toasts:
//   "Ready to play offline" once, the first time everything is cached, and "Update ready: Reload" when a new version waited in the background (it activates on the next launch anyway).
// Plain DOM, outside the Preact tree and the table's HUD zones (NOTES/ux_layout.md): a transient pill under the top bar, centred, never over the board's middle or the dock.
import '../styles/pwa.css'

export interface PwaState { supported: boolean; registered: boolean; controlled: boolean; offlineReady: boolean; updateReady: boolean; error: string }
const state: PwaState = { supported: false, registered: false, controlled: false, offlineReady: false, updateReady: false, error: '' }
;(globalThis as { __pwa?: PwaState }).__pwa = state

function toast(text: string, opts: { action?: { label: string; run: () => void }; ms?: number; id: string }): void {
  document.getElementById(opts.id)?.remove()
  const el = document.createElement('div')
  el.id = opts.id
  el.className = 'pwa-toast'
  el.setAttribute('role', 'status')
  const span = document.createElement('span')
  span.textContent = text
  el.append(span)
  const close = () => el.remove()
  if (opts.action) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'pwa-act'
    b.textContent = opts.action.label
    b.onclick = () => { opts.action!.run(); close() }
    el.append(b)
  }
  const x = document.createElement('button')
  x.type = 'button'
  x.className = 'pwa-x'
  x.setAttribute('aria-label', 'Dismiss')
  x.textContent = '×'
  x.onclick = close
  el.append(x)
  document.body.append(el)
  if (opts.ms) setTimeout(close, opts.ms)
}

function offerUpdate(reg: ServiceWorkerRegistration): void {
  if (!reg.waiting) return
  state.updateReady = true
  toast('Update ready.', {
    id: 'pwa-update',
    action: {
      label: 'Reload',
      run: () => {
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
        reg.waiting?.postMessage('SKIP_WAITING')
      },
    },
  })
}

export function registerPwa(): void {
  state.supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
  if (!state.supported) return
  const wasControlled = !!navigator.serviceWorker.controller
  state.controlled = wasControlled
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { scope: './' }).then((reg) => {
      state.registered = true
      if (reg.waiting && wasControlled) offerUpdate(reg)
      reg.addEventListener('updatefound', () => {
        const w = reg.installing
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed') {
            if (navigator.serviceWorker.controller) offerUpdate(reg)
            else { state.offlineReady = true; toast('Ready to play offline.', { id: 'pwa-offline', ms: 5000 }) }
          }
        })
      })
      if (wasControlled) state.offlineReady = true
      // look for a new version now and whenever the app is brought back after a while
      let last = Date.now()
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - last > 30 * 60 * 1000) { last = Date.now(); reg.update().catch(() => {}) }
      })
      reg.update().catch(() => {})
    }).catch((e) => { state.error = String(e?.message ?? e) })
  })
}
