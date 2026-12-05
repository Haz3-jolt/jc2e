"""Shared helpers for the card-extraction scripts (run with the project venv python -I -W ignore)."""
import json, os, re
import pymupdf
from PIL import Image, ImageDraw

ROOT = '/Users/haz3/code/experiments/jc2e'
PDFDIR = f'{ROOT}/assests/Cards'
OUT = f'{ROOT}/web/assets'
CONTACT = '/private/tmp/claude-501/jc2e/contact/cards'
ENGINE_JSON = f'{ROOT}/engine/src/data/json'
os.makedirs(CONTACT, exist_ok=True)

PDFS = {
    'bf': 'John Company Cards (Bridge, Fronts).pdf',
    'bb': 'John Company Cards (Bridge, Bridge).pdf',
    'mf': 'John Company Cards (MiniEuro, Fronts).pdf',
    'mb': 'John Company Cards (MiniEuro, Backs).pdf',
}
GUIDE = (0.58, 0.59, 0.6)
CORNER_PT = 8.0  # physical card corner radius (~0.11in)


def open_pdf(k):
    return pymupdf.open(f'{PDFDIR}/{PDFS[k]}')


def guide_rects(page):
    """Card rectangles = thin grey print-guide rectangles (0.5pt, rgb .58/.59/.60)."""
    r = []
    for dr in page.get_drawings():
        c = dr.get('color')
        if c and tuple(round(x, 2) for x in c) == GUIDE and abs((dr.get('width') or 0) - 0.5) < 0.01:
            r.append(dr['rect'])
    return r


def grid(page):
    """[(row, col, Rect)] of the regular card grid of a page, row-major."""
    rs = guide_rects(page)
    x0s = sorted({round(r.x0, 0) for r in rs})
    y0s = sorted({round(r.y0, 0) for r in rs})
    out = []
    for ri, y in enumerate(y0s):
        for ci, x in enumerate(x0s):
            m = [r for r in rs if round(r.x0, 0) == x and round(r.y0, 0) == y]
            out.append((ri, ci, m[0]))
    return out


_PG = {}


def render_cell(page, rect, dpi=300, inset=0.35):
    """Render the whole page once at 300dpi (cached) and crop the cell (inside the cut guide line)."""
    key = (page.parent.name, page.number)
    if key not in _PG:
        if len(_PG) > 3:
            _PG.clear()
        pix = page.get_pixmap(dpi=dpi, alpha=False)
        _PG[key] = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    k = dpi / 72.0
    box = (round((rect.x0 + inset) * k), round((rect.y0 + inset) * k), round((rect.x1 - inset) * k), round((rect.y1 - inset) * k))
    return _PG[key].crop(box)


def rounded_alpha(img, pt_w):
    """Transparent rounded corners; radius CORNER_PT given card width in points pt_w."""
    w, h = img.size
    r = int(CORNER_PT * w / pt_w)
    S = 4
    m = Image.new('L', (w * S, h * S), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w * S - 1, h * S - 1], radius=r * S, fill=255)
    m = m.resize((w, h), Image.LANCZOS)
    out = img.convert('RGBA')
    out.putalpha(m)
    return out


def save_webp(img, path, q=88):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, 'WEBP', quality=q, method=6)
    return os.path.getsize(path)


_BLK = {}


def cell_text(page, rect):
    out = []
    key = (page.parent.name, page.number)
    if key not in _BLK:
        _BLK[key] = page.get_text('blocks')
    for b in _BLK[key]:
        x0, y0, x1, y1, t = b[:5]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        if rect.x0 <= cx <= rect.x1 and rect.y0 <= cy <= rect.y1:
            out.append(' '.join(t.split()))
    return out


def slug(s):
    return re.sub(r'[^a-z0-9]+', '_', s.lower()).strip('_')


def finalize(img, maxw=520, rot=0):
    """rot: degrees CCW to rotate the 300dpi crop so text reads upright. Returns RGBA image of width <= maxw
    with rounded alpha corners (physical card corner radius)."""
    if rot:
        img = img.rotate(rot, expand=True)
    pt_w = img.width / (300 / 72)
    if img.width > maxw:
        h = round(img.height * maxw / img.width)
        img = img.resize((maxw, h), Image.LANCZOS)
    return rounded_alpha(img, pt_w)


def norm(s):
    s = s.replace('ﬁ', 'fi').replace('ﬂ', 'fl').replace('ﬀ', 'ff').replace('’', "'")
    return re.sub(r'[^a-z0-9]+', '', s.lower())


def load_json(name):
    return json.load(open(f'{ENGINE_JSON}/{name}'))


def contact_sheet(items, path, cols=8, tw=150, bg=(200, 200, 205)):
    """items: [(label, PIL image)] -> PNG grid with the key printed under each thumbnail."""
    from PIL import ImageFont
    try:
        font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 11)
    except Exception:
        font = ImageFont.load_default()
    th = max(int(im.height * tw / im.width) for _, im in items)
    cw, ch = tw + 8, th + 30
    rows = (len(items) + cols - 1) // cols
    S = Image.new('RGB', (cols * cw, rows * ch), bg)
    d = ImageDraw.Draw(S)
    for i, (lab, im) in enumerate(items):
        x, y = (i % cols) * cw + 4, (i // cols) * ch + 4
        t = im.resize((tw, round(im.height * tw / im.width)), Image.LANCZOS)
        S.paste(t, (x, y), t if t.mode == 'RGBA' else None)
        d.text((x, y + th + 3), lab[:30], fill=(0, 0, 0), font=font)
        if len(lab) > 30:
            d.text((x, y + th + 15), lab[30:60], fill=(0, 0, 0), font=font)
    S.save(path)
