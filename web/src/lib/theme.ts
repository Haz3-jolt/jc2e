// Light/dark/auto theme switch (data-theme on <html>), persisted in localStorage (guarded).
import { createStore } from './store.js'

export type Theme = 'auto' | 'light' | 'dark'
const KEY = 'jc2e.theme'

function load(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto'
  }
}
export const theme = createStore<{ theme: Theme }>({ theme: load() })

export function applyTheme(t: Theme): void {
  try {
    const el = document.documentElement
    if (t === 'auto') el.removeAttribute('data-theme')
    else el.setAttribute('data-theme', t)
  } catch {
    /* no DOM (tests) */
  }
}
export function setTheme(t: Theme): void {
  theme.set({ theme: t })
  applyTheme(t)
  try {
    if (t === 'auto') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, t)
  } catch {
    /* storage unavailable */
  }
}
applyTheme(theme.get().theme)
