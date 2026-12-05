// Dumps src/boardLayout.ts (anchors + region polygons) as JSON on stdout. Used by board_overlay.py.
import { allAnchors, REGION_POLY } from '../../src/boardLayout.ts'
console.log(JSON.stringify({ anchors: allAnchors(), polys: REGION_POLY }))
