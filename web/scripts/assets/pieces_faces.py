"""Extract the 18 family-member portrait designs of the Wood Manifest (page 1, vector) as black-ink alpha webp.
Run: /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore web/scripts/assets/pieces_faces.py
Output: web/assets/pieces/face_00..17.webp (ink = black, alpha = ink coverage; the UI tints with CSS mask), plus pieces_faces.json fragment."""
import json, os, pymupdf, numpy as np
from PIL import Image
ROOT = '/Users/haz3/code/experiments/jc2e'
OUT = f'{ROOT}/web/assets/pieces'
os.makedirs(OUT, exist_ok=True)
doc = pymupdf.open(f'{ROOT}/assests/Hard Components/John Company Wood Manifest.pdf')
pg = doc[0]
INK = (0.13669, 0.12195, 0.12529)
dr = [d for d in pg.get_drawings() if d.get('fill') and all(abs(a - b) < 1e-3 for a, b in zip(d['fill'], INK)) and len(d['items']) > 500]
assert len(dr) == 18, len(dr)
rows = sorted({round(d['rect'].y0 / 20) for d in dr})
def key(d):
    return (round(d['rect'].y0 / 25), d['rect'].x0)
dr.sort(key=key)
# group by row (y0 within 10pt) then x
dr.sort(key=lambda d: (round(d['rect'].y0 / 12), d['rect'].x0))
W, H = 200, 236
man = {}
for i, d in enumerate(dr):
    r = d['rect']
    cx, cy = (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2
    w, h = 50.4 * 1.02, 59.6 * 1.02
    clip = pymupdf.Rect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
    # no other ink drawings overlap the clip (6 pt gaps), so a plain render is clean
    pm = pg.get_pixmap(clip=clip, matrix=pymupdf.Matrix(4 * W / clip.width / 4 * 3, 4 * H / clip.height / 4 * 3), colorspace=pymupdf.csGRAY, alpha=False)
    a = np.frombuffer(pm.samples, np.uint8).reshape(pm.h, pm.w)
    im = Image.fromarray(255 - a, 'L').resize((W, H), Image.LANCZOS)
    rgba = Image.new('RGBA', (W, H), (35, 31, 32, 0))
    rgba.putalpha(im)
    f = f'face_{i:02d}.webp'
    rgba.save(f'{OUT}/{f}', 'WEBP', quality=70, method=6, alpha_quality=75)
    man[f'pieces/face_{i:02d}'] = {'file': f'pieces/{f}', 'w': W, 'h': H, 'kind': 'piece_face', 'source': 'Wood Manifest p1 design %d (row-major, 3 per row)' % i, 'alt': f'Family member portrait design {i + 1} of 18 (black ink, tint with CSS mask)', 'id': f'face_{i:02d}', 'bytes': os.path.getsize(f'{OUT}/{f}')}
json.dump(man, open('/private/tmp/claude-501/jc2e/pieces/faces.json', 'w'), indent=1)
print(sum(v['bytes'] for v in man.values()), 'bytes')
