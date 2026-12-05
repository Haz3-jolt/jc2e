"""Shared helpers for the board extraction scripts (run with the jc2e venv python)."""
import json, os
import numpy as np
import pymupdf
from PIL import Image

ROOT = '/Users/haz3/code/experiments/jc2e'
WEB = ROOT + '/web'
OUT = WEB + '/assets'
WORK = '/private/tmp/claude-501/jc2e/work'
CONTACT = '/private/tmp/claude-501/jc2e/contact'
BOARD_PDF = ROOT + '/assests/Board/John Company Game Board.pdf'
S = 300 / 72.0  # 300 dpi render scale (points -> px)
for d in (WORK, CONTACT, OUT + '/board', OUT + '/icons'):
    os.makedirs(d, exist_ok=True)

_cache = {}

def board_image():
    """Full 300dpi RGB render of the board page (cached on disk)."""
    if 'b' in _cache:
        return _cache['b']
    path = WORK + '/board_full.png'
    if not os.path.exists(path):
        doc = pymupdf.open(BOARD_PDF)
        pix = doc[0].get_pixmap(matrix=pymupdf.Matrix(S, S), alpha=False)
        pix.save(path)
    Image.MAX_IMAGE_PIXELS = None
    im = Image.open(path).convert('RGB')
    _cache['b'] = im
    return im

def crop_pt(im, x0, y0, x1, y1, scale=S):
    return im.crop((round(x0 * scale), round(y0 * scale), round(x1 * scale), round(y1 * scale)))

def save_webp(img, relpath, maxw=None, maxh=None, q=88):
    """Downscale (LANCZOS) so w<=maxw and h<=maxh, save as webp. Returns (w,h,scale)."""
    w, h = img.size
    k = 1.0
    if maxw: k = min(k, maxw / w)
    if maxh: k = min(k, maxh / h)
    if k < 1:
        img = img.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    p = OUT + '/' + relpath
    os.makedirs(os.path.dirname(p), exist_ok=True)
    img.save(p, 'WEBP', quality=q, method=6)
    return img.size[0], img.size[1], k

def merge_manifest(path, entries):
    """Write entries into manifest (merging with existing keys so scripts compose)."""
    data = {}
    if os.path.exists(path):
        data = json.load(open(path))
    data.update(entries)
    json.dump(data, open(path, 'w'), indent=1, sort_keys=True)


# ---------------------------------------------------------------- image helpers
def gray(a):
    return a[..., :3] @ np.array([0.299, 0.587, 0.114])

def snap_rect(im, rect, tol=4.0, frac=(0.25, 0.75), sides='ltrb'):
    """Snap a rough rect (points) to the printed thin border line: for each side take the
    darkest line within +-tol pt (profile averaged over the middle of the side)."""
    x0, y0, x1, y1 = rect
    out = list(rect)
    def prof_v(x, ya, yb):  # column profile around x, averaged over y range
        xa, xb = int((x - tol) * S), int((x + tol) * S)
        reg = np.asarray(im.crop((xa, int(ya * S), xb, int(yb * S))).convert('L'), float)
        p = reg.mean(axis=0)
        p = np.convolve(p, np.ones(5) / 5, 'same')
        return xa + int(np.argmin(p[3:-3])) + 3
    def prof_h(y, xa_, xb_):
        ya, yb = int((y - tol) * S), int((y + tol) * S)
        reg = np.asarray(im.crop((int(xa_ * S), ya, int(xb_ * S), yb)).convert('L'), float)
        p = reg.mean(axis=1)
        p = np.convolve(p, np.ones(5) / 5, 'same')
        return ya + int(np.argmin(p[3:-3])) + 3
    w, h = x1 - x0, y1 - y0
    ya, yb = y0 + h * frac[0], y0 + h * frac[1]
    xa, xb = x0 + w * frac[0], x0 + w * frac[1]
    if 'l' in sides: out[0] = prof_v(x0, ya, yb) / S
    if 'r' in sides: out[2] = prof_v(x1, ya, yb) / S
    if 't' in sides: out[1] = prof_h(y0, xa, xb) / S
    if 'b' in sides: out[3] = prof_h(y1, xa, xb) / S
    return tuple(out)

def refine_center(im, cx, cy, rx, ry=None, thr=105, iters=3, shift_max=8):
    """Centroid of dark pixels in an elliptical window (rx, ry in pt) -> better centre (pt)."""
    ry = ry or rx
    for _ in range(iters):
        x0, y0, x1, y1 = cx - rx, cy - ry, cx + rx, cy + ry
        reg = np.asarray(crop_pt(im, x0, y0, x1, y1).convert('L'), float)
        hh, ww = reg.shape
        yy, xx = np.mgrid[0:hh, 0:ww]
        win = ((xx - ww / 2) / (ww / 2)) ** 2 + ((yy - hh / 2) / (hh / 2)) ** 2 <= 1
        m = (reg < thr) & win
        if m.sum() < 20:
            break
        ncx = x0 + (xx[m].mean() + 0.5) / S
        ncy = y0 + (yy[m].mean() + 0.5) / S
        if abs(ncx - cx) > shift_max or abs(ncy - cy) > shift_max:
            break
        cx, cy = ncx, ncy
    return cx, cy

def unmix(img, bg=None, lo=0.06, hi_pct=99.0, ink=None):
    """Knock a single-ink artwork out of a uniform background -> RGBA.
    alpha ~ colour distance from bg (normalised); colour is un-premultiplied."""
    a = np.asarray(img.convert('RGB'), float)
    if bg is None:
        bg = np.median(a.reshape(-1, 3), axis=0)
    d = np.sqrt(((a - bg) ** 2).sum(-1))
    dm = np.percentile(d, hi_pct)
    al = np.clip((d / max(dm, 1) - lo) / (1 - lo), 0, 1)
    if ink is not None:
        col = np.broadcast_to(np.array(ink, float), a.shape)
    else:
        with np.errstate(divide='ignore', invalid='ignore'):
            col = bg + (a - bg) / np.maximum(al[..., None], 1e-3)
        col = np.clip(col, 0, 255)
    out = np.dstack([col, al * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')

def rounded_alpha(img, radius_px):
    from PIL import ImageDraw
    img = img.convert('RGBA')
    m = Image.new('L', (img.width * 4, img.height * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, m.width - 1, m.height - 1), radius=radius_px * 4, fill=255)
    m = m.resize(img.size, Image.LANCZOS)
    img.putalpha(m)
    return img

def mask_alpha(img, mask):
    """mask: bool/uint8 array same size -> RGBA with smooth edge."""
    from scipy import ndimage as ndi
    m = ndi.gaussian_filter(mask.astype(float), 0.8)
    img = img.convert('RGBA')
    img.putalpha(Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8)))
    return img

def cream_badge(crop, seed_xy=None, tol=38, grow=2, cream=None, outline=True):
    """Alpha-cut a cream-filled badge (scalloped oval / octagon seal) with a coloured outline sitting
    on a different background: mask = hole-filled cream region around the seed, grown by `grow` px."""
    from scipy import ndimage as ndi
    a = np.asarray(crop.convert('RGB'), float)
    h, w = a.shape[:2]
    sx, sy = seed_xy or (w // 2, h // 2)
    if cream is None:
        cream = a[sy - 3:sy + 4, sx - 3:sx + 4].reshape(-1, 3)
        cream = np.median(cream, axis=0)
    near = np.sqrt(((a - cream) ** 2).sum(-1)) < tol
    near = ndi.binary_closing(near, iterations=2)
    lab, n = ndi.label(near)
    comp = None
    # choose largest component overall (text splits cream little; the badge face is the big blob)
    sizes = ndi.sum(near, lab, range(1, n + 1))
    comp = lab == (1 + int(np.argmax(sizes)))
    comp = ndi.binary_fill_holes(comp)
    if outline:
        comp = ndi.binary_dilation(comp, iterations=grow)
    return comp
