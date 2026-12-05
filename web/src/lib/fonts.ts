// The game's two typefaces (DESIGN.md "Type"), bundled in web/assets/fonts (OFL). Declared from script so the URL goes through assetPath(),
// which is right both on the dev server and in the static player build (any sub-path, offline).
import { assetPath } from './assets.js'

const FACES: { family: string; file: string; weight: string; style: string }[] = [
  { family: 'Libre Caslon Display', file: 'libre-caslon-display-latin-400-normal.woff2', weight: '400', style: 'normal' },
  { family: 'Source Serif 4', file: 'source-serif-4-latin-opsz-normal.woff2', weight: '200 900', style: 'normal' },
  { family: 'Source Serif 4', file: 'source-serif-4-latin-opsz-italic.woff2', weight: '200 900', style: 'italic' },
]
export function installFonts(): void {
  if (typeof document === 'undefined' || document.getElementById('jc-fonts')) return
  const css = FACES.map((f) => `@font-face{font-family:"${f.family}";src:url("${assetPath(`fonts/${f.file}`)}") format("woff2");font-weight:${f.weight};font-style:${f.style};font-display:swap}`).join('\n')
  const el = document.createElement('style')
  el.id = 'jc-fonts'
  el.textContent = css
  document.head.appendChild(el)
}
