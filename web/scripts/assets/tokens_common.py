"""Shared helpers for extracting print-and-play art from the John Company PDFs.

Run with:  /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore <script>
(personal, non-commercial project; art CC BY-NC-SA 4.0)
"""
import json, math, os
import numpy as np
import pymupdf
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = '/Users/haz3/code/experiments/jc2e'
SRC = ROOT + '/assests'
OUT = ROOT + '/web/assets'
CONTACT = '/private/tmp/claude-501/jc2e/contact'
DPI = 300
SC = DPI / 72.0
SS = 4  # supersampling for polygon masks

CYAN = (0.0, 0.68, 0.94)


def is_cyan(c):
    return c is not None and len(c) == 3 and abs(c[0] - CYAN[0]) < .05 and abs(c[1] - CYAN[1]) < .05 and abs(c[2] - CYAN[2]) < .05


def _bez(p0, p1, p2, p3, n=24):
    out = []
    for i in range(1, n + 1):
        t = i / n
        mt = 1 - t
        out.append((mt**3 * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t**3 * p3[0],
                    mt**3 * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t**3 * p3[1]))
    return out


def drawing_subpaths(d):
    """Flatten a PyMuPDF drawing into closed polygons (list of [(x,y)...]) in PDF points."""
    subs, cur, last = [], [], None
    for it in d['items']:
        op = it[0]
        if op == 're':
            r = it[1]
            subs.append([(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)])
            cur, last = [], None
            continue
        if op == 'qu':
            q = it[1]
            subs.append([(q.ul.x, q.ul.y), (q.ur.x, q.ur.y), (q.lr.x, q.lr.y), (q.ll.x, q.ll.y)])
            cur, last = [], None
            continue
        if op == 'l':
            a, b = (it[1].x, it[1].y), (it[2].x, it[2].y)
            pts = [b]
        elif op == 'c':
            a = (it[1].x, it[1].y)
            pts = _bez(a, (it[2].x, it[2].y), (it[3].x, it[3].y), (it[4].x, it[4].y))
        else:
            continue
        if last is None or math.hypot(a[0] - last[0], a[1] - last[1]) > 0.05:
            if len(cur) > 2:
                subs.append(cur)
            cur = [a]
        cur += pts
        last = cur[-1]
    if len(cur) > 2:
        subs.append(cur)
    return subs


def cut_polygons(page, min_area=100):
    """All closed cyan die-cut / cut-line polygons on a page. Returns list of dict(poly, width)."""
    out = []
    for d in page.get_drawings():
        if d.get('type') not in ('s', 'fs') or not is_cyan(d.get('color')):
            continue
        for poly in drawing_subpaths(d):
            xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
            a = abs(sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly)))) / 2
            if a < min_area:
                continue
            out.append(dict(poly=poly, width=d.get('width') or 0.5, bbox=(min(xs), min(ys), max(xs), max(ys)),
                            area=a, c=(sum(xs) / len(xs), sum(ys) / len(ys))))
    # de-dupe identical polygons (some print files stroke the same path twice)
    ded = []
    for o in out:
        if not any(abs(o['bbox'][0] - q['bbox'][0]) < .3 and abs(o['bbox'][1] - q['bbox'][1]) < .3 and abs(o['bbox'][2] - q['bbox'][2]) < .3 and abs(o['bbox'][3] - q['bbox'][3]) < .3 for q in ded):
            ded.append(o)
    ded.sort(key=lambda o: (round(o['bbox'][1] / 30), o['bbox'][0]))
    return ded


def render_page(page, dpi=DPI):
    pm = page.get_pixmap(dpi=dpi, alpha=False)
    return Image.frombytes('RGB', (pm.width, pm.height), pm.samples)


def poly_mask(poly, bbox_pt, pad_pt=0.0, erode_pt=0.0):
    """Anti-aliased L mask (at DPI) covering bbox_pt (x0,y0,x1,y1 in points), polygon eroded by erode_pt."""
    x0, y0, x1, y1 = bbox_pt
    W = int(math.ceil((x1 - x0) * SC)); H = int(math.ceil((y1 - y0) * SC))
    ss = SS if W * H < 600000 else (2 if W * H < 3000000 else 1)   # keep big boards fast
    big = Image.new('L', (W * ss, H * ss), 0)
    ImageDraw.Draw(big).polygon([((x - x0) * SC * ss, (y - y0) * SC * ss) for x, y in poly], fill=255)
    a = np.asarray(big) > 127
    if erode_pt > 0:
        a = ndimage.distance_transform_edt(np.pad(a, 1))[1:-1, 1:-1] > erode_pt * SC * ss
    m = Image.fromarray((a * 255).astype('uint8'))
    return m.resize((W, H), Image.LANCZOS) if ss > 1 else m


def _scrub_cyan_edge(img, band=9):
    """Neighbouring tokens' cyan cut lines can graze the edge of this one; repaint cyan pixels in the edge band
    with the nearest non-cyan colour."""
    a = np.asarray(img).copy()
    al = a[..., 3] > 128
    inner = ndimage.distance_transform_edt(al)
    r, g, b = [a[..., i].astype(int) for i in range(3)]
    cy = (r < 110) & (g > 120) & (b > 180) & (b - r > 90) & (g - r > 50) & al & (inner < band)
    if cy.sum() == 0:
        return img
    cy = ndimage.binary_dilation(cy, iterations=2) & al
    # take colour only from the nearest pixel that is inside the token and not cyan; keep the token's own alpha
    # (copying the alpha too used to pull translucent outside pixels into the rim).
    idx = ndimage.distance_transform_edt(cy | ~al, return_distances=False, return_indices=True)
    alpha = a[..., 3].copy()
    a[cy] = a[idx[0][cy], idx[1][cy]]
    a[..., 3] = alpha
    return Image.fromarray(a)


def cut_token(page_img, cut, erode_extra=0.6, rotate=0):
    """RGBA crop of page_img (rendered at DPI) to the cut polygon (transparent outside).
    erode_extra (pt) is added to half the stroke width to drop the cyan cut line itself.
    rotate: degrees counter-clockwise to apply (multiple of 90) so text reads upright."""
    x0, y0, x1, y1 = cut['bbox']
    ox, oy = int(math.floor(x0 * SC)), int(math.floor(y0 * SC))
    bb = (ox / SC, oy / SC, x1 + 1, y1 + 1)
    m = poly_mask(cut['poly'], bb, erode_pt=cut['width'] / 2 + erode_extra)
    w, h = m.size
    crop = page_img.crop((ox, oy, ox + w, oy + h)).convert('RGBA')
    crop.putalpha(m)
    bbx = crop.getchannel('A').getbbox()
    crop = crop.crop(bbx)
    crop = _scrub_cyan_edge(crop)
    if rotate:
        crop = crop.rotate(rotate, expand=True)
    return crop


def fit(img, max_side=None, max_w=None, max_h=None):
    w, h = img.size
    s = 1.0
    if max_side: s = min(s, max_side / max(w, h))
    if max_w: s = min(s, max_w / w)
    if max_h: s = min(s, max_h / h)
    if s < 1:
        img = img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
    return img


def save_webp(img, rel, quality=88):
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, 'WEBP', quality=quality, method=6, alpha_quality=100)
    return img.size


def text_lines(page):
    """(bbox, dir, text) for every text line on the page."""
    res = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            t = ''.join(s['text'] for s in l['spans']).strip()
            if t:
                res.append((l['bbox'], l['dir'], t))
    return res


def inside(pt, bbox, m=0):
    return bbox[0] - m <= pt[0] <= bbox[2] + m and bbox[1] - m <= pt[1] <= bbox[3] + m


def text_in(lines, cut):
    out = []
    for bb, d, t in lines:
        c = ((bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2)
        if inside(c, cut['bbox']) and point_in_poly(c, cut['poly']):
            out.append((t, d))
    return out


def point_in_poly(pt, poly):
    x, y = pt; ins = False; n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1:
            ins = not ins
    return ins


def write_manifest(name, data):
    p = f'{OUT}/manifest.{name}.json'
    with open(p, 'w') as f:
        json.dump(data, f, indent=1, sort_keys=False)
    return p


def mean_rgb(img):
    a = np.asarray(img.convert('RGBA')).astype(float)
    m = a[..., 3] > 200
    return tuple(int(v) for v in a[..., :3][m].mean(axis=0))


# ───────────────────────── token-specific helpers ─────────────────────────
def rot_for_dir(dirs):
    """CCW rotation (deg) that makes text with the given line directions read left->right upright."""
    from collections import Counter
    if not dirs:
        return 0
    c = Counter()
    for d in dirs:
        if abs(d[0]) >= abs(d[1]):
            c[0 if d[0] > 0 else 180] += 1
        else:
            c[90 if d[1] > 0 else -90] += 1
    return c.most_common(1)[0][0]


def real_cuts(page):
    """cut polygons excluding the whole-sheet outline"""
    return [c for c in cut_polygons(page) if c['bbox'][0] > -1 and (c['bbox'][2] - c['bbox'][0]) < 600]


def pair_mirrored(fcuts, bcuts, page_w=612.0):
    """Pair front-sheet cut polygons with back-sheet ones (back sheet is mirrored left<->right)."""
    used, pairs = set(), []
    for i, c in enumerate(fcuts):
        mx, my = page_w - c['c'][0], c['c'][1]
        j = min((j for j in range(len(bcuts)) if j not in used),
                key=lambda j: math.hypot(bcuts[j]['c'][0] - mx, bcuts[j]['c'][1] - my))
        d = math.hypot(bcuts[j]['c'][0] - mx, bcuts[j]['c'][1] - my)
        assert d < 1.0, ('pairing failed', i, j, d)
        used.add(j)
        pairs.append((i, j))
    return pairs


def same_art(a, b, tol=6.0):
    """True when two RGBA tokens are visually the same (mean abs diff on 48px thumbs)."""
    A = np.asarray(a.convert('RGB').resize((48, 48))).astype(float)
    B = np.asarray(b.convert('RGB').resize((48, 48))).astype(float)
    return float(np.abs(A - B).mean()) < tol


def remove_magenta_dot(img, grow=3):
    """The print files carry a magenta (rivet / pin hole) marker; paint it out with nearby art.
    Returns (img, (cx, cy) centre of the dot in px or None)."""
    a = np.asarray(img.convert('RGBA')).copy()
    r, g, b, al = [a[..., i].astype(int) for i in range(4)]
    m = (r > 190) & (g < 70) & (b > 90) & (b < 190) & (al > 200)
    if m.sum() < 30:
        return img, None
    lab, n = ndimage.label(m)
    sizes = ndimage.sum(m, lab, range(1, n + 1))
    keep = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s > 30])
    ys, xs = np.nonzero(keep)
    centre = (float(xs.mean()), float(ys.mean()))
    big = ndimage.binary_dilation(keep, iterations=grow)
    idx = ndimage.distance_transform_edt(big, return_distances=False, return_indices=True)
    filled = a.copy()
    filled[big] = a[idx[0][big], idx[1][big]]
    # soften the patched area slightly
    for ch in range(3):
        blur = ndimage.gaussian_filter(filled[..., ch].astype(float), 2.0)
        sm = ndimage.binary_dilation(big, iterations=2)
        filled[..., ch] = np.where(sm, blur, filled[..., ch]).astype('uint8')
    return Image.fromarray(filled), centre


def merge_manifest(name, new, owned_prefixes):
    """Write manifest.<name>.json = existing entries not owned by this script + `new`
    (several extraction scripts share manifest.tokens.json)."""
    p = f'{OUT}/manifest.{name}.json'
    old = {}
    if os.path.exists(p):
        try:
            old = json.load(open(p))
        except Exception:
            old = {}
    out = {k: v for k, v in old.items() if not k.startswith('_') and not k.startswith(tuple(owned_prefixes))}
    for sec in ('_aliases', '_groups', '_stats'):
        o = {k: v for k, v in (old.get(sec) or {}).items()
             if not (isinstance(v, str) and v.startswith(tuple(owned_prefixes)))} if sec == '_aliases' else dict(old.get(sec) or {})
        o.update(new.get(sec) or {})
        out[sec] = o
    out.update({k: v for k, v in new.items() if not k.startswith('_')})
    out = {k: out[k] for k in sorted(out, key=lambda k: (k.startswith('_'), k))}
    with open(p, 'w') as f:
        json.dump(out, f, indent=1)
    return p
