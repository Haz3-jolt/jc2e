"""Debug overlays for web/src/boardLayout.ts: draws every anchor (points as crosshairs, rects as outlines) with its name
onto the table image, as zoomed tiles, so each anchor can be eyeballed.

Run (idempotent):  /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore web/scripts/assets/board_overlay.py [tile ...]
Output: /private/tmp/claude-501/jc2e/contact/layout/<tile>.png (+ all.png, a whole-board overview).
It shells out to `npx tsx scripts/assets/dump_board_layout.mts` (in web/) to get the exact geometry the UI will use.
"""
import json, os, subprocess, sys, zlib
from PIL import Image, ImageDraw, ImageFont

WEB = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = '/private/tmp/claude-501/jc2e/contact/layout'
TABLE = WEB + '/assets/board/table.webp'
BW, BH = 2353, 1191
os.makedirs(OUT, exist_ok=True)

# name -> (x0, y0, x1, y1, zoom)   zoom = output px per board point
TILES = {
    'top_left':   (0, 0, 640, 330, 2.2),
    'top_mid':    (540, 60, 1100, 330, 2.6),
    'prizes':     (0, 220, 400, 700, 2.2),
    'prizes2':    (0, 700, 400, 1191, 2.2),
    'court':      (370, 630, 800, 1060, 2.6),
    'london':     (370, 300, 1070, 620, 1.9),
    'pens_vac':   (640, 630, 1070, 920, 2.6),
    'bottom_l':   (640, 920, 1300, 1191, 2.2),
    'bottom_r':   (1280, 920, 1930, 1191, 2.2),
    'bottom_rr':  (1880, 920, 2353, 1191, 2.4),
    'balance_l':  (0, 1100, 1200, 1191, 1.5),
    'balance_r':  (1150, 1100, 2353, 1191, 1.5),
    'army_bombay': (1070, 20, 1350, 320, 3.2),
    'army_madras': (1070, 322, 1350, 620, 3.2),
    'army_bengal': (1070, 625, 1350, 925, 3.2),
    'map_n':      (1330, 0, 2000, 460, 2.2),
    'map_ne':     (1900, 0, 2353, 460, 2.6),
    'map_s':      (1330, 420, 2000, 940, 2.0),
    'map_se':     (1900, 420, 2353, 940, 2.2),
    'votes':      (2200, 0, 2353, 600, 2.6),
    'votes2':     (2200, 580, 2353, 1191, 2.6),
    'turn':       (290, 220, 380, 660, 3.0),
}

def load():
    r = subprocess.run(['npx', 'tsx', 'scripts/assets/dump_board_layout.mts'], cwd=WEB, capture_output=True, text=True, check=True)
    return json.loads(r.stdout)

def font(sz):
    for p in ('/System/Library/Fonts/Helvetica.ttc', '/System/Library/Fonts/Supplemental/Arial.ttf'):
        if os.path.exists(p):
            try: return ImageFont.truetype(p, sz)
            except Exception: pass
    return ImageFont.load_default()

def colour(name):
    h = zlib.crc32('.'.join(name.split('.')[:2]).encode()) % 6
    return [(255, 0, 255), (0, 120, 255), (0, 170, 60), (255, 120, 0), (200, 0, 0), (0, 160, 160)][h]

def draw(im, anchors, polys, box, zoom, out, labels=True):
    x0, y0, x1, y1 = box
    k = im.width / BW
    c = im.crop((int(x0 * k), int(y0 * k), int(x1 * k), int(y1 * k)))
    z = zoom / k
    c = c.resize((int(c.width * z), int(c.height * z)), Image.LANCZOS).convert('RGB')
    d = ImageDraw.Draw(c, 'RGBA')
    f = font(max(9, int(zoom * 4.2)))
    P = lambda x, y: ((x - x0) * zoom, (y - y0) * zoom)
    for r, poly in polys.items():
        d.line([P(*q) for q in poly] + [P(*poly[0])], fill=(255, 0, 255, 150), width=2)
    for a in anchors:
        if 'map.bbox' in a['name']: continue
        if a['kind'] == 'pt':
            X, Y = P(a['x'], a['y'])
            if not (-20 < X < c.width + 20 and -20 < Y < c.height + 20): continue
            col = colour(a['name'])
            d.line((X - 6, Y, X + 6, Y), fill=col + (255,), width=2); d.line((X, Y - 6, X, Y + 6), fill=col + (255,), width=2)
            if labels:
                t = '.'.join(a['name'].split('.')[-2:]) if a['name'].split('.')[-1].isdigit() or a['name'].split('.')[-1].lstrip('-').isdigit() else a['name'].split('.', 1)[-1]
                d.text((X + 4, Y + 3), t, fill=(0, 0, 0, 255), font=f, stroke_width=2, stroke_fill=(255, 255, 255, 230))
        else:
            X, Y = P(a['x'], a['y']); X2, Y2 = P(a['x'] + a['w'], a['y'] + a['h'])
            if X2 < -20 or Y2 < -20 or X > c.width + 20 or Y > c.height + 20: continue
            col = colour(a['name'])
            d.rectangle((X, Y, X2, Y2), outline=col + (255,), width=2)
            if labels:
                d.text((X + 3, Y + 2), a['name'], fill=(0, 0, 0, 255), font=f, stroke_width=2, stroke_fill=(255, 255, 255, 230))
    c.save(out)

if __name__ == '__main__':
    data = load()
    anchors, polys = data['anchors'], data['polys']
    print(len(anchors), 'anchors')
    im = Image.open(TABLE).convert('RGB')
    want = sys.argv[1:] or list(TILES)
    for n in want:
        draw(im, anchors, polys, TILES[n][:4], TILES[n][4], f'{OUT}/{n}.png')
    if not sys.argv[1:]:
        draw(im, anchors, polys, (0, 0, BW, BH), 0.7, f'{OUT}/all.png', labels=False)
    print('written to', OUT)
