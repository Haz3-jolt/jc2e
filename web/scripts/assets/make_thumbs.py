"""Small (128 px) copies of the round event-tile faces and region paintings for the map widgets (map_tokens task): assets/tiles/t/<name>.webp.
Not in the manifest: components/Pieces.tsx (Pic) and MapGlyphs.tsx (SvgArt) map tiles/x -> tiles/t/x for widgets <= 70 px and fall back to the full image on error.
The full 420 px art stays in tiles/ for the lightbox.
Run (idempotent): /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore web/scripts/assets/make_thumbs.py"""
import os
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[2]
src = root / 'assets' / 'tiles'
out = src / 't'
out.mkdir(exist_ok=True)
n = 0
for f in sorted(src.glob('*.webp')):
    dst = out / f.name
    if dst.exists() and dst.stat().st_mtime >= f.stat().st_mtime:
        continue
    im = Image.open(f).convert('RGBA')
    im.thumbnail((128, 128), Image.LANCZOS)
    im.save(dst, 'WEBP', quality=82, method=6)
    n += 1
print(n, 'written;', sum(os.path.getsize(p) for p in out.glob('*.webp')) // 1024, 'KB total')
