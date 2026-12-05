"""contact_sheet.py <name> <manifest> [prefix...] : grid of manifest thumbnails on a checkerboard, labelled with keys."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from board_common import *
from PIL import ImageDraw
name, man = sys.argv[1], sys.argv[2]
pref = sys.argv[3:]
M = json.load(open(man))
keys = [k for k in sorted(M) if isinstance(M[k], dict) and 'file' in M[k] and (not pref or any(k.startswith(p) for p in pref))]
cell = 300
cols = 5
rows = (len(keys) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cell, rows * (cell + 20)), (255, 255, 255))
d = ImageDraw.Draw(sheet)
chk = Image.new('RGB', (cell, cell))
cd = ImageDraw.Draw(chk)
for yy in range(0, cell, 15):
    for xx in range(0, cell, 15):
        cd.rectangle((xx, yy, xx + 15, yy + 15), fill=(200, 200, 255) if (xx // 15 + yy // 15) % 2 else (255, 230, 200))
for i, k in enumerate(keys):
    t = Image.open(OUT + '/' + M[k]['file']).convert('RGBA')
    t.thumbnail((cell - 6, cell - 6))
    x, y = (i % cols) * cell, (i // cols) * (cell + 20)
    c = chk.copy()
    c.paste(t, ((cell - t.width) // 2, (cell - t.height) // 2), t)
    sheet.paste(c, (x, y + 20))
    d.text((x + 3, y + 4), k.split('/')[-1][:40] + f" {M[k]['w']}x{M[k]['h']}", fill=(0, 0, 0))
sheet.save(CONTACT + f'/{name}.png'); print(sheet.size)
