"""Family crests/headers cut from the printed family boards (mats/family_<name>_board.webp) and the Crown board.
Outputs web/assets/families/<id>_head.webp (name + flourish strip), <id>_thumb.webp (whole board, small),
crown_head.webp.
Run: /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore scripts/assets/families.py   (from web/)"""
from PIL import Image
import json, os
out = 'assets/families'
os.makedirs(out, exist_ok=True)
man = {}
def save(im, name, q=82):
    p = f'{out}/{name}.webp'
    im.save(p, 'WEBP', quality=q, method=6)
    man[name] = {'file': f'families/{name}.webp', 'w': im.width, 'h': im.height, 'bytes': os.path.getsize(p)}
for n in ['hastings', 'benyon', 'paxton', 'larkins', 'walsh', 'sykes']:
    b = Image.open(f'assets/mats/family_{n}_board.webp').convert('RGB')
    head = b.crop((24, 28, 524, 164)); head = head.resize((600, round(600 * 136 / 500)), Image.LANCZOS)
    save(head, f'{n}_head')
    thumb = b.resize((640, round(640 * b.height / b.width)), Image.LANCZOS)
    save(thumb, f'{n}_thumb', 78)
c = Image.open('assets/mats/crown_board.webp').convert('RGB')
save(c.crop((120, 30, 880, 207)), 'crown_head')
# the six printed family-action roundels (identical on every family board; cut from Hastings)
from PIL import ImageDraw
h = Image.open('assets/mats/family_hastings_board.webp').convert('RGB')
ACT = [('enlist_writer', 91, 332), ('enlist_officer', 91, 412), ('seek_share', 91, 493),
       ('purchase_shipyard', 338, 332), ('purchase_workshop', 338, 412), ('purchase_luxury', 338, 493)]
for name, cx, cy in ACT:
    r = 38
    cr = h.crop((cx - r, cy - r, cx + r, cy + r)).resize((96, 96), Image.LANCZOS).convert('RGBA')
    m = Image.new('L', (384, 384), 0); ImageDraw.Draw(m).ellipse((4, 4, 379, 379), fill=255)
    cr.putalpha(m.resize((96, 96), Image.LANCZOS))
    save(cr, f'act_{name}', 85)
print({k: v['bytes'] for k, v in man.items()})

# mini coins (64 px) for inline money, a mini PM dial, and a Crown promise cube keyed out of the Crown board
for v in (1, 2, 5, 10):
    im = Image.open(f'assets/coins/coin_{v}_back.webp').convert('RGBA')
    save(im.resize((64, 64), Image.LANCZOS), f'coin_{v}', 85)
w = Image.open('assets/mats/pm_dial_wheel.webp').convert('RGBA')
save(w.resize((128, 128), Image.LANCZOS), 'pm_dial', 85)
import numpy as np
cb = Image.open('assets/mats/crown_board.webp').convert('RGB').crop((132, 806, 192, 872))
arr = np.array(cb).astype(float)
lum = arr.mean(2)
alpha = np.clip((205 - lum) / 70, 0, 1)
rgba = np.dstack([arr, alpha * 255]).astype('uint8')
save(Image.fromarray(rgba, 'RGBA').resize((90, 99), Image.LANCZOS), 'crown_cube', 85)
json.dump(man, open('assets/manifest.families.json', 'w'), indent=1)

# the Crown board's climate strip (five hexes + five circles; the cube is placed on the current climate's circle)
save(Image.open('assets/mats/crown_board.webp').convert('RGB').crop((60, 325, 940, 590)).resize((700, 211), Image.LANCZOS), 'crown_climate', 82)
man['crown_climate']['centers'] = {str(i): [round((cx - 60) / 880, 4), round((517 - 325) / 265, 4)] for i, cx in enumerate((172, 337, 500, 665, 829))}
# the five climate hexagons (bull, stag, lion, bear, peacock), keyed out of the parchment
cbig = Image.open('assets/mats/crown_board.webp').convert('RGB')
for i, cx in enumerate((172, 337, 500, 665, 829)):
    c5 = cbig.crop((cx - 62, 392 - 62, cx + 62, 392 + 62))
    arr = np.array(c5).astype(float)
    # alpha = distance from the paper colour (the hex is saturated, the paper is near-white cream)
    bgc = arr[2:6, 2:6].reshape(-1, 3).mean(0)
    d = np.sqrt(((arr - bgc) ** 2).sum(2))
    al = np.clip((d - 12) / 40, 0, 1)
    # fill the hex interior (inside the outline, which is not 'paper-like' either) by keeping a filled mask from a flood of the outline's convex extent
    ys, xs = np.where(al > .5)
    m = np.zeros_like(al); m[ys.min():ys.max() + 1, xs.min():xs.max() + 1] = 1
    rgba = np.dstack([arr, np.maximum(al, 0) * 255]).astype('uint8')
    save(Image.fromarray(rgba, 'RGBA').crop((xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3)).resize((64, 64), Image.LANCZOS), f'climate_{i}', 85)
json.dump(man, open('assets/manifest.families.json', 'w'), indent=1)
