// Generates the PWA / favicon icons (web/pwa/icons/*.png, favicon.ico) from the real East India Company seal in web/assets/icons/icon_eic_seal.webp (200x198, transparent corners).
// Needs `dwebp` (libwebp) once to decode the webp; the outputs are committed, so a normal build does not run this. Usage: node web/scripts/make_pwa_icons.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const web = join(here, '..')
const out = join(web, 'pwa', 'icons')
mkdirSync(out, { recursive: true })
const BG = [0x2b, 0x21, 0x18] // dark parchment ink behind the cream seal

const tmp = mkdtempSync(join(tmpdir(), 'jc-seal-'))
execFileSync('dwebp', [join(web, 'assets/icons/icon_eic_seal.webp'), '-pam', '-o', join(tmp, 's.pam')], { stdio: 'ignore' })
const pam = readFileSync(join(tmp, 's.pam'))
rmSync(tmp, { recursive: true, force: true })
const hdrEnd = pam.indexOf('ENDHDR\n') + 7
const hdr = pam.subarray(0, hdrEnd).toString()
const W = Number(/WIDTH (\d+)/.exec(hdr)[1]), H = Number(/HEIGHT (\d+)/.exec(hdr)[1])
const src = pam.subarray(hdrEnd) // RGBA

/** premultiplied bilinear sample of the seal at (u, v) in source pixels */
function sample(u, v) {
  const x0 = Math.max(0, Math.min(W - 1, Math.floor(u))), y0 = Math.max(0, Math.min(H - 1, Math.floor(v)))
  const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1)
  const fx = u - x0, fy = v - y0
  const px = (x, y) => { const i = (y * W + x) * 4; const a = src[i + 3] / 255; return [src[i] * a, src[i + 1] * a, src[i + 2] * a, a] }
  const p00 = px(x0, y0), p10 = px(x1, y0), p01 = px(x0, y1), p11 = px(x1, y1)
  return p00.map((_, k) => (p00[k] * (1 - fx) + p10[k] * fx) * (1 - fy) + (p01[k] * (1 - fx) + p11[k] * fx) * fy)
}
/** the seal drawn `frac` of the canvas wide on the BG colour, with 3x3 supersampling (smooth downscale) */
function render(size, frac) {
  const sealW = size * frac, sealH = sealW * (H / W)
  const ox = (size - sealW) / 2, oy = (size - sealH) / 2
  const buf = Buffer.alloc(size * size * 3)
  const SS = 3
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const u = ((x + (i + 0.5) / SS - ox) / sealW) * W - 0.5, v = ((y + (j + 0.5) / SS - oy) / sealH) * H - 0.5
      if (u < -1 || v < -1 || u > W || v > H) { r += BG[0]; g += BG[1]; b += BG[2]; continue }
      const [pr, pg, pb, a] = sample(u, v)
      r += pr + BG[0] * (1 - a); g += pg + BG[1] * (1 - a); b += pb + BG[2] * (1 - a)
    }
    const o = (y * size + x) * 3
    buf[o] = Math.round(r / (SS * SS)); buf[o + 1] = Math.round(g / (SS * SS)); buf[o + 2] = Math.round(b / (SS * SS))
  }
  return buf
}
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0 }
function chunk(type, data) {
  const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4)
  len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data])))
  return Buffer.concat([len, t, data, c])
}
function png(size, rgb) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}
const files = {
  'icon-192.png': png(192, render(192, 0.9)),
  'icon-512.png': png(512, render(512, 0.9)),
  'icon-maskable-512.png': png(512, render(512, 0.62)), // inside the 80 % safe circle
  'apple-touch-icon.png': png(180, render(180, 0.9)),
  'favicon-32.png': png(32, render(32, 0.96)),
}
for (const [n, b] of Object.entries(files)) writeFileSync(join(out, n), b)
// favicon.ico with one embedded 32x32 PNG
const p32 = files['favicon-32.png']
const ico = Buffer.alloc(22); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico[6] = 32; ico[7] = 32; ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12); ico.writeUInt32LE(p32.length, 14); ico.writeUInt32LE(22, 18)
writeFileSync(join(out, 'favicon.ico'), Buffer.concat([ico, p32]))
console.log('wrote', Object.keys(files).join(', '), 'favicon.ico')
