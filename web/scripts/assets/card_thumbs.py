"""Small card thumbnails for the web client: assets/cards/t/<name>.webp (240 px wide, alpha kept), one per card file.
Not in the manifest: components/CardParts.tsx maps cards/x.webp -> cards/t/x.webp for thumbnails <= 130 px wide and falls back to the full image on error.
Run (idempotent): /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore web/scripts/assets/card_thumbs.py
"""
import os, sys
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'cards')
out = os.path.join(root, 't')
os.makedirs(out, exist_ok=True)
n = 0; total = 0
for f in sorted(os.listdir(root)):
    if not f.endswith('.webp'):
        continue
    dst = os.path.join(out, f)
    src = os.path.join(root, f)
    if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
        continue
    im = Image.open(src).convert('RGBA')
    w = 240
    h = round(im.height * w / im.width)
    im = im.resize((w, h), Image.LANCZOS)
    im.save(dst, 'WEBP', quality=82, method=6)
    n += 1; total += os.path.getsize(dst)
print('thumbs written', n, 'bytes', total)
