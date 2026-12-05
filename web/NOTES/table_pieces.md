# Table pieces (task: table_pieces)

Goal: every quantity on the table is a PIECE (pawns on tracks, family members in boxes, cubes on cards, domes on regions...). This task delivers the art
for the pieces that have NO printed art in the PDFs, as small SVG/CSS components, plus the real shapes of the Elephant, dome and tower from the STL files.

## Files (all new)
| File | What |
|---|---|
| `src/components/TablePieces.tsx` | the components (see below). **Not `Pieces.tsx`**: that name already exists (map_tokens: army/alliance tokens) and existing files must not be edited, so import from `TablePieces.js`. |
| `src/styles/pieces.css` | styles + theme variables + gallery styles (imported by TablePieces.tsx and PiecesGallery.tsx) |
| `src/lib/familyColors.ts` | `FAMILY_COLORS`, `PAWN_COLORS`, `CUBE_COLORS`, `FLAG_METALS`, colour helpers (`mix`, `darken`, `lighten`, `familyColor(id)` with a safe fallback) |
| `src/components/PiecesGallery.tsx` | `PiecesGallery` (default export too) + `ColourTable`; every piece at 24/48/96 px (and 16 px) on light and dark parchment |
| `test/pieces.test.tsx` | renderToString of every piece/variant at 16/24/48/96 px, labels, geometry, colours, assets on disk (11 tests) |
| `assets/pieces/*.webp`, `assets/manifest.pieces.json` | 18 portrait designs, Elephant, Dome, Tower level (+ silhouettes), 254 KB total |
| `scripts/assets/pieces_faces.py`, `pieces_stl.py`, `pieces_manifest.py` | re-runnable extraction (venv python `-I -W ignore`) |
| `pieces-preview.html` (+ generated `pieces-preview.js/.css`), `scripts/pieces_preview_build.mjs` | throwaway harness: `node web/scripts/pieces_preview_build.mjs`, then open `http://localhost:5173/pieces-preview.html`. Imports nothing from the app. Safe to delete. |

**Maintainer: mount the gallery** with `import { PiecesGallery } from './components/PiecesGallery.js'` and render it for `/?pieces`. Merge `assets/manifest.pieces.json` into the manifest only if you want `asset('pieces/face_03')` lookups; the components use `/assets/pieces/<name>.webp` directly via `pieceUrl(name)`.

## Components (`TablePieces.tsx`)
`size` is the longest side in CSS px: pawn, family member and flag = height; VP marker, cube, die, bead = edge/diameter; Elephant, Dome, Tower = width (height follows). All take `title` (aria-label/tooltip; sensible default), `class`, `style`. All are `role="img"`.
`PIECE_MM` holds the real dimensions and `pxFor('pawn', pxPerMm)` scales a piece to a board scale, so a board can keep pieces in true proportion (family 23.4 mm tall, pawn 28, VP disc 15, die 16, bead 15, flag 20, cubes 10/12).

| Component | Props | Notes |
|---|---|---|
| `Pawn` | `color: 'red'\|'black'\|'silver'` | turned chess-like pawn (ball head, neck, flared body, base slab) with hard-banded woodcut shading; silver has the brushed-metal bands. 3 red = Standing, Balance, Debt; 2 black = turn, votes; silver = phase |
| `FamilyPiece` | `family`, `design?: 0..17`, `dim?` | oval wooden slab (20 x 23.4 mm, 6 mm thick shown as a darker edge + shadow), body = family bg colour, face = one of the 18 real portraits (black-ink alpha webp tinted with the family ink colour by CSS `mask`). `designIndex(n)` wraps any number to 0..17; use piece number for a stable design per piece. `family="crown"` gives a red Crown piece |
| `VpMarker` | `family`, `label?` | 15 mm disc, printed `+20` (as in the manifest); `label=""` for a blank disc |
| `Cube` | `kind: 'fatigue'\|'unrest'\|'promise'\|'firm'`, `family?` | isometric wooden cube. fatigue and unrest are the SAME physical piece (30 orange 471C cubes), promise = red 200C, firm = family bg colour (needs `family`) |
| `Bead` | `family?` | the glass opportunity marker: a 15 mm clear glass bead. The manifest says 6 CLEAR beads (not coloured); the UI tints each family's bead and swirl so the six can be told apart. No `family` = plain clear glass |
| `Die` | `value`, `kind?: 'd6'\|'storm'` | d6: red/black marbled with white pips (value 1..6). Storm die: blue marbled, white serif numerals; `value` = face index into the engine `STORM_DIE` (0 = 2 W, 1 = 3 S, 2 = 2 E, 3 = 1 with W+S+E, 4 and 5 = blank 4), or `'W'\|'S'\|'E'\|'WSE'\|'blank'` |
| `Flag` | `color: 0\|1\|2\|'gold'\|'silver'\|'bronze'`, `star?` | metal flag on a rounded pole; `star` = the capital's big starred flag (gold: wavy square, silver: swallow-tail, bronze: pennant), otherwise the short dominated-region flag. Engine flag `color` 0/1/2 maps in `FLAG_METALS` order |
| `Elephant` | `facing?: 'left'\|'right'`, `wash?` | side elevation of the resin Elephant (single ink), engraved/hatched from the STL |
| `Dome` | `levels?`, `flag?` | a region's tower: `levels` tower levels (the dome is not a tower level, per the rules text on region strength) with the dome on top and an optional empire flag standing on the dome (`flag` = colour 0..2 or metal name; the flag is the starred capital flag) |
| `Tower` | `levels?` | stack of tower levels without a dome. `stackGeometry(levels, dome, flag)` gives the proportions in model units (for layouts/tests) |

Theming: pieces keep their physical colours in both themes; outline (`--pc-edge`), cast shadow (`--pc-shadow`) and the single-ink STL art (`--pc-ink`, `--pc-wash`) follow `prefers-color-scheme` / `data-theme` exactly like `base.css`. Wrap in `.pc-scope-light` / `.pc-scope-dark` to force a theme (the gallery does).
Technique: flat inks, hard-banded shading, 0.9 px non-scaling outlines, a slab of thickness; no glossy gradients except the real metals of the flags/silver pawn. Gradient/clip ids are unique per instance (`useUid`), so pieces are safe inside `display:none` panels and repeated in lists.

## The 18 portraits (`scripts/assets/pieces_faces.py`)
Wood Manifest page 1 is vector: the 18 designs are 18 near-black fills (1000-2000 segments each). Each is rendered at 3x from the PDF page clip, converted to alpha (ink coverage) and stored at 200 x 236 px (about 12 KB each, `face_00..17.webp`, reading order of the manifest: 3 per row, 6 rows). The oval outline and the engraved horizontal lines are part of the art, so the UI only needs to draw the pale oval body behind them (design box = 88.9% x 89.7% of the 20 x 23.4 mm body, as in the PDF's coloured sample).

## Family colour mapping (`lib/familyColors.ts`)
The Wood Manifest lists six Pantone pairs (background, design); hex values are the sRGB fills the PDF's own swatches use (read from the vector drawings).
The family is identified by comparing hue with the family board art (median of saturated pixels of `assets/mats/family_<name>_board.webp`, sampled in HSV) and with the `pieces` colour names already used by `lib/families.ts` (blue / pink / white / yellow / green / purple):

| Family | Board accent sampled | Pair (bg / design) | bg hex | ink hex | Why |
|---|---|---|---|---|---|
| Hastings | teal `#2b7486` (hue .53) | 304C / 315C | `#97daea` | `#006680` | light blue / deep teal: only blue pair; board teal matches 315C |
| Benyon | rose `#d15d7d` (hue .95) | 176C / 7635C | `#ffb2b9` | `#cd3363` | pink / raspberry; board raspberry matches 7635C |
| Paxton | near-black neutral `#060810` (saturation ~0) | Cool Gray 1C / Black 6 C | `#dad9d7` | `#101820` | the only neutral pair; the Paxton board has no colour accent either |
| Larkins | ochre `#a67644` (hue .08) | 1205C / 1395C | `#f9e08e` | `#9c6018` | pale yellow / brown; board ochre matches 1395C |
| Walsh | dark green `#204228` (hue .37) | 358C / 350C | `#abdb92` | `#2a5135` | only green pair; board green matches 350C |
| Sykes | plum `#8c336d` (hue .89) | 2635C / 2425C | `#c6b4e3` | `#870064` | lavender / magenta-plum; board plum matches 2425C |

This agrees with `FAMILIES[].pieces` in `lib/families.ts` (blue, pink, white, yellow, green, purple). Pawns: red 200C `#c20430`, black Black 6 C `#101820`, silver metallic. Cubes: uprising/fatigue 471C `#bc6225`, Crown promise 200C `#c20430`; firm cubes use each family's bg colour (the manifest lists six, 2 per colour).

## STL art (`scripts/assets/pieces_stl.py`)
Binary STL read with numpy; an orthographic z-buffer rasteriser (3x supersampled) gives depth and normals; ink = silhouette + depth discontinuities + normal creases, and diagonal hatching whose density follows a Lambert shade (one direction in mid tones, cross-hatch in shadow, horizontal in deep shadow). Output is single-colour ink with alpha, tinted in the UI. Per-model parameters in `__main__` (light, crease thresholds, depth sensitivity).
* Elephant (`elephant.webp` 420 x 264, 14 KB): side elevation, head right. The chunky resin model has a saddle cloth with a lozenge pattern, a big ear, trunk hanging in front and four stubby legs. Model bbox 618 x 388 x 327 units.
* Dome (`dome.webp` 300 x 138, 4 KB): octagonal plinth, wide brim, onion dome, 222.7 x 102.7 units.
* Tower level (`tower.webp` 300 x 126, 7 KB): one octagonal tier seen from a face; arched Mughal panels, 182.6 x 77.0 units. The STL contains 20 identical levels laid out as one solid; the render shows a single level.
Size ratio used when stacking: dome 222.7 wide on tower levels 182.6 wide (the dome overhangs), as the models are (same file units; real millimetres are not stated in the PDFs).

## Decisions and known gaps
* Storm die: the manifest net shows the "1" face with only two bolts visible (the net is cut off); the engine (`STORM_DIE`) and the task say all three storms, so the face shows W, S and E clouds.
* Beads are clear in the real game; the tint is a UI aid, documented above.
* Marbling on dice is a few fixed swirl shapes per face (not random), so renders are deterministic and diff-friendly.
* `VpMarker` prints `+20` on every marker (that is the single printed design); where the board needs the current score, the marker sits on the VP track space that carries the number.
* Flags: the real flag has a "slight indentation" that is not drawn; cloth shapes are interpreted from the Flags PDF side view.
* The STL "elevation" art is the real shape, not a painted icon; at 24 px the hatching reads as grey tone (intended).
* Not done here (other agents own the board): placing these pieces on the printed tracks and boxes. Use `pxFor(kind, pxPerMm)` to keep pieces in proportion to each other; the board's track spaces are about 49 pt (17 mm) pitch, so pawns/markers will normally be drawn somewhat smaller than true scale to fit.
* Browser verification: the shared Browser pane had no free tab slot, so the gallery was checked in the pane through `pieces-preview.html` (light and dark panels, 16..192 px); tsc and vitest pass.
