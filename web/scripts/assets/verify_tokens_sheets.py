"""Build verification contact sheets FROM THE OUTPUT FILES (not from the extraction scripts).
Each thumbnail is annotated with its manifest key. Background is saturated teal so white halos show."""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = '/private/tmp/claude-501/jc2e/contact'
os.makedirs(OUT, exist_ok=True)
m = json.load(open(f'{ROOT}/assets/manifest.tokens.json'))
keys = [k for k in m if not k.startswith('_')]
try: font = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 13)
except Exception: font = ImageFont.load_default()

def sheet(name, ks, cell=(230, 230), cols=6, bg=(30, 110, 110)):
    cw, ch = cell
    rows = (len(ks) + cols - 1) // cols
    S = Image.new('RGB', (cols * cw, rows * (ch + 18)), bg)
    d = ImageDraw.Draw(S)
    for i, k in enumerate(ks):
        im = Image.open(f"{ROOT}/assets/{m[k]['file']}").convert('RGBA')
        im.thumbnail((cw - 8, ch - 8))
        x, y = (i % cols) * cw, (i // cols) * (ch + 18)
        S.paste(im, (x + 4, y + 18 + 4), im)
        d.text((x + 3, y + 2), k.split('/')[-1][:30], fill=(255, 255, 255), font=font)
    p = f'{OUT}/verify_tokens_{name}.png'
    S.save(p); print(p, S.size)

def pick(prefix): return [k for k in keys if k.startswith(prefix)]
sheet('ships_fresh', [k for k in keys if '/ship_' in k and k.endswith('_fresh')] + ['tokens/ship_company', 'tokens/ship_extra'], (200, 170), 6)
sheet('ships_fat', [k for k in keys if '/ship_' in k and k.endswith('_fatigued')], (200, 170), 6)
sheet('alliances', pick('tokens/alliance_'), (200, 200), 7)
sheet('control', pick('tokens/control_'), (200, 200), 8)
sheet('loot', pick('tokens/loot_'), (200, 200), 8)
used = set()
rest = [k for k in keys if k.startswith('tokens/') and not any(s in k for s in ('/ship_', '/alliance_', '/control_', '/loot_'))]
sheet('misc', rest, (200, 200), 6)
sheet('coins', pick('coins/'), (240, 240), 4)
sheet('mats_small', [k for k in keys if k.startswith('mats/') and ('office' in k or 'pm_dial' in k)], (300, 260), 4)
sheet('mats_fam', [k for k in keys if k.startswith('mats/family')], (420, 330), 3)
sheet('mats_crown', ['mats/crown_board', 'mats/crown_board_back'], (700, 700), 2)
ev = [k for k in keys if k.startswith('tiles/') and k.endswith('_event')]
pt = [k for k in keys if k.startswith('tiles/') and k.endswith('_paint') and 'region_' not in k]
sheet('tiles_event', ev, (230, 230), 5)
sheet('tiles_paint', pt, (230, 230), 5)
sheet('tiles_region', pick('tiles/region_'), (230, 230), 4)
