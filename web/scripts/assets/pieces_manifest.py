"""Write web/assets/manifest.pieces.json from web/assets/pieces/*.webp (run after pieces_faces.py and pieces_stl.py).
Run: /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore web/scripts/assets/pieces_manifest.py"""
import json, os
from PIL import Image
ROOT = '/Users/haz3/code/experiments/jc2e/web/assets'
D = f'{ROOT}/pieces'
STL_UNITS = {'elephant': (618.1, 388.2), 'dome': (222.7, 102.7), 'tower': (182.6, 77.0)}
man = {}
def add(name, kind, alt, source, **extra):
    f = f'{D}/{name}.webp'
    im = Image.open(f)
    man[f'pieces/{name}'] = {'file': f'pieces/{name}.webp', 'w': im.width, 'h': im.height, 'kind': kind, 'side': 'front', 'source': source, 'alt': alt, 'id': name, 'bytes': os.path.getsize(f), 'ink': 'single-colour black ink in alpha; tint with CSS mask-image', **extra}
for i in range(18):
    add(f'face_{i:02d}', 'piece_face', f'Family member portrait design {i + 1} of 18', f'Wood Manifest p1, design {i} (row-major, 3 per row)', design=i)
add('elephant', 'piece_stl', 'The resin Elephant, side elevation, engraved ink', '1 Elephant.STL', units_mm=STL_UNITS['elephant'], facing='right')
add('elephant_fill', 'piece_stl_fill', 'Elephant silhouette (wash under the ink)', '1 Elephant.STL')
add('dome', 'piece_stl', 'A dome, front elevation, engraved ink', '8 Dome.STL', units_mm=STL_UNITS['dome'])
add('dome_fill', 'piece_stl_fill', 'Dome silhouette (wash under the ink)', '8 Dome.STL')
add('tower', 'piece_stl', 'One tower level, front elevation, engraved ink (octagonal tier, three of eight faces visible)', '20 Tower levels.STL', units_mm=STL_UNITS['tower'])
man['_groups'] = {
    'faces': [f'pieces/face_{i:02d}' for i in range(18)],
    'stl': ['pieces/elephant', 'pieces/dome', 'pieces/tower'],
    'stl_fill': ['pieces/elephant_fill', 'pieces/dome_fill'],
}
man['_notes'] = [
    'All images are single-colour ink (RGB 35,31,32) with the drawing in alpha; the UI colours them with CSS mask-image (components/TablePieces.tsx).',
    'tower has no fill file: a level is a plain rectangle (182.6 x 77.0 model units) so the UI washes it with a rectangle.',
    'All other pieces (pawns, VP markers, cubes, beads, dice, flags) are pure SVG/CSS in TablePieces.tsx; colours in lib/familyColors.ts.',
]
json.dump(man, open(f'{ROOT}/manifest.pieces.json', 'w'), indent=1)
print(len(man), 'entries', sum(v['bytes'] for k, v in man.items() if not k.startswith('_')), 'bytes')
