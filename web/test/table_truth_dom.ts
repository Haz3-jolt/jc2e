// Helper for table_truth.test.tsx: turns the renderToString output of a table layer into a flat list of POSITIONED PIECES (everything the layers place on the board
// is a `.t-at` (centre point) or a `.t-box` (rectangle) with left / top in board points), each with what is inside it: real art (img src + alt), drawn pieces
// (role="img" svg / span with an aria-label and a pc-* class) and printed text (Ink). No DOM library in this repo, so this is a small tolerant HTML reader
// for the well-formed output of preact-render-to-string.

export interface Node { tag: string; attrs: Record<string, string>; children: Node[]; text?: string }

const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr'])
const unesc = (v: string): string => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

export function parseHtml(html: string): Node[] {
  const root: Node = { tag: '#root', attrs: {}, children: [] }
  const stack: Node[] = [root]
  const tokRe = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g
  const attrRe = /([^\s=>/]+)(?:="([^"]*)")?/g
  let m: RegExpExecArray | null
  while ((m = tokRe.exec(html))) {
    if (m[5] !== undefined) { stack[stack.length - 1]!.children.push({ tag: '#text', attrs: {}, children: [], text: unesc(m[5]) }); continue }
    const close = m[1] === '/'
    const tag = m[2]!.toLowerCase()
    if (close) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i]!.tag === tag) { stack.length = i; break }
      continue
    }
    const attrs: Record<string, string> = {}
    let a: RegExpExecArray | null
    attrRe.lastIndex = 0
    const src = m[3] ?? ''
    while ((a = attrRe.exec(src))) attrs[a[1]!] = a[2] !== undefined ? unesc(a[2]) : ''
    const node: Node = { tag, attrs, children: [] }
    stack[stack.length - 1]!.children.push(node)
    if (!(m[4] === '/' || VOID.has(tag))) stack.push(node)
  }
  return root.children
}

export function walk(nodes: Node[], f: (n: Node) => void): void {
  for (const n of nodes) { f(n); walk(n.children, f) }
}
export const textOf = (n: Node): string => (n.tag === '#text' ? n.text ?? '' : n.children.map(textOf).join(''))

export interface Img { src: string; alt: string; cls: string; w: number }
export interface Role { label: string; cls: string; bg: string; /** --pc-s: the piece height in board points (family pieces) */ size: number }
export interface Piece {
  kind: 'at' | 'box'
  x: number
  y: number
  w: number
  h: number
  cls: string
  title: string
  z: number
  imgs: Img[]
  roles: Role[]
  text: string
  /** the dedicated piece class names found inside (pc-pawn, pc-fam, ...) */
  pcs: string[]
  /** the STL ink masks used inside (tower.webp x2 per tower level, dome.webp ...) */
  masks: string[]
  /** font-size in board points (Ink) and the raw style attribute */
  fontPx: number
  style: string
}

const styleOf = (s: string | undefined): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const part of (s ?? '').split(';')) { const i = part.indexOf(':'); if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim() }
  return out
}
const num = (v: string | undefined): number => (v === undefined ? 0 : parseFloat(v))

/** Every `.t-at` / `.t-box` of the rendered html as a Piece (positioned pieces do not nest in the layers). */
export function piecesOf(html: string): Piece[] {
  const out: Piece[] = []
  walk(parseHtml(html), (n) => {
    const cls = n.attrs.class ?? ''
    const isAt = /(^|\s)t-at(\s|$)/.test(cls)
    const isBox = /(^|\s)t-box(\s|$)/.test(cls)
    if (!isAt && !isBox) return
    const st = styleOf(n.attrs.style)
    const imgs: Img[] = []
    const roles: Role[] = []
    const pcs: string[] = []
    const masks: string[] = []
    walk(n.children, (c) => {
      if (c.tag === 'img') imgs.push({ src: c.attrs.src ?? '', alt: c.attrs.alt ?? '', cls: c.attrs.class ?? '', w: num(c.attrs.width) })
      if (c.attrs.role === 'img') roles.push({ label: c.attrs['aria-label'] ?? '', cls: c.attrs.class ?? '', bg: /--pc-bg:([^;]+)/.exec(c.attrs.style ?? '')?.[1]?.trim() ?? '', size: parseFloat(/--pc-s:([^;]+)/.exec(c.attrs.style ?? '')?.[1] ?? '0') })
      for (const mm of (c.attrs.style ?? '').matchAll(/--pc-mask:url\(([^)]*)\)/g)) masks.push(mm[1]!)
      for (const k of (c.attrs.class ?? '').split(/\s+/)) if (/^pc-(pawn|fam|vp|cube|flag|elephant|stack|die|dim)$/.test(k)) pcs.push(k)
    })
    out.push({
      kind: isAt ? 'at' : 'box', x: num(st.left), y: num(st.top), w: num(st.width), h: num(st.height), cls, title: n.attrs.title ?? '', z: num(st['z-index']),
      imgs, roles, text: n.children.map(textOf).join('').trim(), pcs, masks, fontPx: num(st['font-size']), style: n.attrs.style ?? '',
    })
  })
  return out
}
