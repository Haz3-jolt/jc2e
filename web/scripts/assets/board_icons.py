"""Icons, ribbon badges, storm symbols, seals, covers and reference pages -> assets/icons, assets/board.
Appends to manifest.board.json. Run with the jc2e venv python."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from board_common import *
from scipy import ndimage as ndi

RULES = ROOT + '/assests/Rulebooks/John Company Rules.pdf'
SOLO = ROOT + '/assests/Rulebooks/John Company Solo Handbook.pdf'
AID = ROOT + '/assests/Rulebooks/John Company Player Aid (Front and Back).pdf'
LETTER = ROOT + '/assests/Rulebooks/John Company Letter to Player (Front and Back).pdf'
INK = (32, 28, 29)
M = {}
im = board_image()
_docs = {}

def doc(p):
    if p not in _docs: _docs[p] = pymupdf.open(p)
    return _docs[p]

def render(pdf, page, rect, scale=9.0):
    pm = doc(pdf)[page - 1].get_pixmap(matrix=pymupdf.Matrix(scale, scale), clip=pymupdf.Rect(*rect), alpha=False)
    return Image.frombytes('RGB', (pm.width, pm.height), pm.samples)

def trim_alpha(img, thr=40, pad=3):
    a = np.asarray(img)[..., 3]
    ys, xs = np.where(a > thr)
    if len(xs) == 0: return img
    return img.crop((max(0, xs.min() - pad), max(0, ys.min() - pad), min(img.width, xs.max() + pad + 1), min(img.height, ys.max() + pad + 1)))

def keep_main(img, thr=40, dil=6, sel=None):
    """keep only the alpha components that are connected (after dilation) to the largest one"""
    a = np.asarray(img)[..., 3] > (sel or thr)
    d = ndi.binary_dilation(a, iterations=dil)
    lab, n = ndi.label(d)
    if n <= 1: return img
    sizes = ndi.sum(a, lab, range(1, n + 1))
    keep = lab == (1 + int(np.argmax(sizes)))
    arr = np.asarray(img).copy()
    arr[..., 3] = np.where(keep, arr[..., 3], 0)
    return Image.fromarray(arr, 'RGBA')

def silhouette(crop, tol=45, grow=0):
    """alpha = everything not connected to the crop border with a colour close to the border colour"""
    a = np.asarray(crop.convert('RGB'), float)
    edge = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    bg = np.median(edge, axis=0)
    near = np.sqrt(((a - bg) ** 2).sum(-1)) < tol
    lab, n = ndi.label(near)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    outside = np.isin(lab, list(border))
    shape = ndi.binary_fill_holes(~outside)
    shape = ndi.binary_opening(shape, iterations=2)
    if grow: shape = ndi.binary_dilation(shape, iterations=grow)
    return mask_alpha(crop, shape)

def clean_small(img, minarea=80):
    a = np.asarray(img).copy()
    m = a[..., 3] > 40
    lab, n = ndi.label(ndi.binary_dilation(m, iterations=2))
    sizes = ndi.sum(m, lab, range(1, n + 1))
    keep = np.isin(lab, [i + 1 for i, sz in enumerate(sizes) if sz >= minarea])
    a[..., 3] = np.where(keep, a[..., 3], 0)
    return Image.fromarray(a, 'RGBA')

def put(key, img, src, alt, kind='icon', maxside=128, extra=None):
    img = trim_alpha(img)
    w, h = img.size
    k = min(1.0, maxside / max(w, h))
    if k < 1: img = img.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
    p = OUT + '/' + key + '.webp'
    os.makedirs(os.path.dirname(p), exist_ok=True)
    img.save(p, 'WEBP', quality=88, method=6, exact=True)
    e = {'file': key + '.webp', 'w': img.width, 'h': img.height, 'kind': kind, 'source': src, 'alt': alt}
    if extra: e.update(extra)
    M[key] = e

def pdf_icon(key, pdf, page, rect, alt, ink=INK, lo=0.12, maxside=128, keep=True, bg=None):
    crop = render(pdf, page, rect)
    rgba = unmix(crop, bg=bg, lo=lo, ink=ink)
    if keep: rgba = keep_main(rgba)
    put(key, rgba, f'{os.path.basename(pdf)} p{page} rect_pt={list(rect)}', alt, maxside=maxside)

def banner(key, pdf, page, rect, alt):
    crop = render(pdf, page, rect, 8.0)
    put(key, silhouette(crop, tol=30), f'{os.path.basename(pdf)} p{page} rect_pt={list(rect)}', alt, maxside=220)

# ---------------------------------------------------------------- icons from the rulebook (clean vector art)
R = RULES
pdf_icon('icons/icon_writer', R, 13, (28, 374, 86, 438), 'Writer (quill hand) icon')
pdf_icon('icons/icon_officer', R, 5, (348, 360, 392, 398), 'Officer (flintlock musket) icon')
pdf_icon('icons/icon_social', R, 13, (18, 503, 78, 566), 'Social enterprise / luxury icon (top hat)')
pdf_icon('icons/icon_shipping', R, 13, (20, 576, 74, 645), 'Shipping enterprise / shipyard icon (anchor)')
pdf_icon('icons/icon_manufacturing', R, 13, (20, 646, 76, 712), 'Manufacturing enterprise / workshop icon (cog)')
pdf_icon('icons/icon_window_tax', R, 34, (428, 333, 482, 396), 'Window tax icon (sash window)')
pdf_icon('icons/icon_export', R, 25, (443, 192, 496, 242), 'Export icon (tea chest), China and region export')
pdf_icon('icons/icon_vote', R, 35, (440, 104, 494, 160), 'Vote icon (ballot box)')
pdf_icon('icons/icon_officer_in_training', R, 13, (20, 452, 80, 500), 'Officer-in-Training icon (fort with musket)')
pdf_icon('icons/icon_commander', R, 5, (446, 362, 498, 400), 'Commander icon (tricorn hat)')
pdf_icon('icons/icon_company_share', R, 5, (309, 652, 343, 699), 'Company share icon (heart shield with E V I C monogram)')
pdf_icon('icons/icon_unrest_cube', R, 11, (452, 164, 490, 210), 'Fatigue / unrest cube', ink=None, lo=0.1)
banner('icons/icon_policy_tax', R, 34, (15, 272, 92, 304), 'Policy consequence banner: TAX')
banner('icons/icon_policy_bonus', R, 34, (15, 418, 92, 448), 'Policy consequence banner: BONUS')
banner('icons/icon_policy_power', R, 34, (15, 451, 92, 481), 'Policy consequence banner: POWER (power icon)')
for pips, rr in {1: (117, 335, 163, 382), 3: (168, 339, 212, 384), 5: (215, 331, 263, 376)}.items():
    put(f'icons/icon_die_{pips}', keep_main(silhouette(render(R, 25, rr, 8.0), tol=38), thr=40, dil=4), f'John Company Rules.pdf p25 rect_pt={list(rr)}', f'Red six-sided die showing {pips}', maxside=128)

# ---------------------------------------------------------------- ribbon icons / badges from the board
def interior(cropimg, cream=None, center=None, ell=None, avoid_border=False):
    a = np.asarray(cropimg.convert('RGB'), float)
    h, w = a.shape[:2]
    if cream is None:
        lum = a.mean(-1)
        if avoid_border:   # sample the face colour near the window centre only
            yy0, xx0 = np.mgrid[0:h, 0:w]
            lum = np.where(((xx0 - w / 2) ** 2 + (yy0 - h / 2) ** 2) < (0.22 * w) ** 2, lum, 0)
        sel = a[lum > np.percentile(lum, 70)]
        cream = np.median(sel, axis=0)
    near = np.sqrt(((a - cream) ** 2).sum(-1)) < 40
    near = ndi.binary_closing(near, iterations=2)
    if ell:
        yy, xx = np.mgrid[0:h, 0:w]
        near &= ((xx - w / 2) / (ell[0] * w)) ** 2 + ((yy - h / 2) / (ell[1] * h)) ** 2 <= 1
    lab, n = ndi.label(near)
    cx, cy = center or (w // 2, h // 2)
    sizes = ndi.sum(near, lab, range(1, n + 1))
    if avoid_border:   # the cream face is the cream blob nearest to the window centre (window is bigger than the badge)
        _, (iy, ix) = ndi.distance_transform_edt(lab == 0, return_indices=True)
        comp = lab == lab[iy[h // 2, w // 2], ix[h // 2, w // 2]]
    else:
        comp = lab == (1 + int(np.argmax(sizes)))   # the cream face is the largest cream blob in the crop
    return ndi.binary_fill_holes(comp), cream

phase = {  # key: (x,y) centres in board points
    'chairman': (416.0, 1074.4), 'director_of_trade': (689.6, 1074.4), 'manager_of_shipping': (904.0, 1074.4),
    'military_affairs': (1118.4, 1074.4), 'crown_bombay': (1334.4, 1074.4), 'crown_madras': (1632.0, 1074.4), 'crown_bengal': (1928.0, 1074.4)}
names = {'chairman': 'Chairman (gavel)', 'director_of_trade': 'Director of Trade (merchant bust)', 'manager_of_shipping': 'Manager of Shipping (ship)',
         'military_affairs': 'Military Affairs (cannon)', 'crown_bombay': 'Presidency of Bombay (crown)', 'crown_madras': 'Presidency of Madras (crown)', 'crown_bengal': 'Presidency of Bengal (crown)'}
for k, (cx, cy) in phase.items():
    c = crop_pt(im, cx - 36, cy - 40, cx + 36, cy + 40)
    comp, cream = interior(c, ell=(0.34, 0.345))
    face = ndi.binary_erosion(comp, iterations=16)
    ic = unmix(c, bg=cream, lo=0.1, ink=INK if 'crown' in k or True else None)
    arr = np.asarray(ic).copy(); arr[..., 3] = np.where(face, arr[..., 3], 0)
    if 'crown' in k:   # drop the thin inner ring arcs: components whose centroid is far from the oval centre
        ys, xs = np.where(comp)
        ey, ex = (ys.min() + ys.max()) / 2, (xs.min() + xs.max()) / 2
        rad = (xs.max() - xs.min()) / 2
        lab, nn = ndi.label(ndi.binary_dilation(arr[..., 3] > 40, iterations=2))
        for i in range(1, nn + 1):
            yy_, xx_ = np.where(lab == i)
            if (xx_.max() - xx_.min()) > 1.75 * rad * 0.95 or (yy_.max() - yy_.min()) > 1.75 * rad * 1.2:   # spans the oval = ring line
                arr[..., 3][lab == i] = 0
    icon = keep_main(Image.fromarray(arr, 'RGBA'), thr=40, dil=8, sel=170)
    key = 'icons/icon_' + k if not k.startswith('crown') else 'icons/icon_' + k
    put(key, icon, f'{os.path.basename(BOARD_PDF)} p1 around ({cx},{cy})', 'Phase ribbon icon: ' + names[k], maxside=128)
    # whole cartouche (ring included) with alpha
    ys, xs = np.where(comp)
    ex, ey = (xs.min() + xs.max()) / 2 - 0.012 * c.width, (ys.min() + ys.max()) / 2
    yy, xx = np.mgrid[0:comp.shape[0], 0:comp.shape[1]]
    ring = ((xx - ex) / (0.385 * c.width)) ** 2 + ((yy - ey) / (0.4 * c.height)) ** 2 <= 1
    badge = mask_alpha(c, ring)
    put('board/phase_' + k, badge, f'{os.path.basename(BOARD_PDF)} p1 around ({cx},{cy})', 'Phase ribbon cartouche: ' + names[k], kind='badge', maxside=260)
# generic crown icon = Bombay's (identical art)
import shutil
shutil.copyfile(OUT + '/icons/icon_crown_madras.webp', OUT + '/icons/icon_crown.webp')
M['icons/icon_crown'] = dict(M['icons/icon_crown_madras'], file='icons/icon_crown.webp', alt='Crown icon (Presidency ribbon)')

# scalloped phase badges on the left (London Season .. Hiring) and right (Upkeep .. China)
sc = {'london_season': (329, 688), 'family': (329, 790), 'firms': (329, 884), 'hiring': (329, 990),
      'upkeep_refresh': (2226.6, 483), 'parliament_meets': (2226.6, 579), 'events_in_india': (2226.6, 684),
      'revenue': (2226.6, 798), 'bonuses': (2226.6, 898), 'china': (2226.6, 990)}
for k, (cx, cy) in sc.items():
    c = crop_pt(im, cx - 62, cy - 62, cx + 62, cy + 62)   # window larger than the badge (scalloped, ~100 pt tall)
    comp, cream = interior(c, avoid_border=True)
    badge = mask_alpha(c, ndi.binary_dilation(comp, iterations=10))
    put('board/phase_' + k, badge, f'{os.path.basename(BOARD_PDF)} p1 around ({cx},{cy})', 'Phase badge: ' + k.replace('_', ' '), kind='badge', maxside=260)

# ---------------------------------------------------------------- storm zones, seal, watermark
storms = {'w': (1372, 590, 1490, 676), 's': (1914, 676, 2000, 760), 'e': (2060, 470, 2152, 562)}
for k, r in storms.items():
    c = crop_pt(im, *r)
    put('icons/storm_' + k, clean_small(unmix(c, lo=0.28, ink=None), 150), f'{os.path.basename(BOARD_PDF)} p1 rect_pt={list(r)}', f'Storm zone {k.upper()}: letter with cloud and lightning', kind='storm', maxside=256)
cx, cy = 1381.0, 82.5
c = crop_pt(im, cx - 36, cy - 36, cx + 36, cy + 36)
put('icons/icon_eic_seal', silhouette(c, tol=60), f'{os.path.basename(BOARD_PDF)} p1 around ({cx},{cy})', 'East India Company seal (octagon with heart shield monogram, Company-controlled region marker)', maxside=200)
c = crop_pt(im, 465, 905, 543, 986)
put('board/eic_watermark', unmix(c, lo=0.08, ink=None), f'{os.path.basename(BOARD_PDF)} p1 rect', 'Faint EIC heart-shield watermark in the Court of Directors box', kind='ornament', maxside=300)

# VP diamonds (negative marks, black)
for n, (x, y) in {1: (52.8, 103), 2: (52.8, 149.5), 3: (52.8, 199)}.items():
    c = crop_pt(im, x - 27, y - 27, x + 27, y + 27)
    put(f'icons/icon_vp_neg{n}', keep_main(silhouette(c, tol=40), dil=3), f'{os.path.basename(BOARD_PDF)} p1', f'Black victory point diamond -{n}', maxside=128)


# ---------------------------------------------------------------- trophy token (vector outline from the Letter p2, rotated page)
def flatten(item_list, steps=10):
    pts = []
    for it in item_list:
        if it[0] == 'l':
            pts += [(it[1].x, it[1].y)]
        elif it[0] == 'c':
            p0, p1, p2, p3 = it[1], it[2], it[3], it[4]
            for t in np.linspace(0, 1, steps, endpoint=False):
                u = 1 - t
                pts.append((u**3 * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t**3 * p3.x,
                            u**3 * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t**3 * p3.y))
    return pts
try:
    from PIL import ImageDraw
    pg = doc(LETTER)[1]
    cand = [x for x in pg.get_drawings() if x['type'] == 's' and 20 < x['rect'].width < 26 and 20 < x['rect'].height < 26 and len(x['items']) == 12 and 85 < x['rect'].y0 < 120 and 420 < x['rect'].x0 < 440]
    hexd = min(cand, key=lambda x: x['rect'].y0)   # the token on top (drawn last = lowest y0 here)
    pts = flatten(hexd['items'])
    rr = hexd['rect']; pad = 3
    cr = pymupdf.Rect(rr.x0 - pad, rr.y0 - pad, rr.x1 + pad, rr.y1 + pad)
    sc = 16.0
    pm = pg.get_pixmap(matrix=pymupdf.Matrix(sc, sc), clip=cr, alpha=False)
    crop = Image.frombytes('RGB', (pm.width, pm.height), pm.samples)
    mk = Image.new('L', crop.size, 0)
    ImageDraw.Draw(mk).polygon([((x - cr.x0) * sc, (y - cr.y0) * sc) for x, y in pts], fill=255)
    mask = ndi.binary_dilation(np.asarray(mk) > 0, iterations=int(0.25 * sc))
    # longest straight edge decides the levelling angle (page is rotated 90deg: text runs bottom-to-top)
    import math
    P = [((x - cr.x0) * sc, (y - cr.y0) * sc) for x, y in pts]
    best = max(((math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]), i) for i in range(len(P) - 1)))
    i = best[1]
    ang = math.degrees(math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]))
    img = mask_alpha(crop, mask)
    img = img.rotate(-90, expand=True)   # reading orientation
    alpha_ = (ang + 90) % 60            # edge angle after the 90deg turn (clockwise positive); hex edges repeat every 60
    if alpha_ >= 30: alpha_ -= 60
    img = img.rotate(alpha_, expand=True, resample=Image.BICUBIC)
    put('icons/icon_trophy', img, f'{os.path.basename(LETTER)} p2 vector hex outline rect_pt={[round(v,1) for v in rr]}', 'Trophy token (orange hexagon, 1 trophy = +1 power)', maxside=160, extra={'note': 'levelled so TROPHY text is horizontal'})
except Exception as ex:
    print('trophy failed', ex)


# ---------------------------------------------------------------- Situation-in-India legend glyphs (scenario card backs, Bridge sheet p9)
CARDS = ROOT + '/assests/Cards/John Company Cards (Bridge, Bridge).pdf'
leg = {'dome_tower': (71, 204, 93, 225), 'closed_order': (76, 226, 92, 240), 'elephant_arrow': (72, 240, 94, 254),
       'empire_flags': (149, 203, 173, 223), 'governor_overlay': (153, 228, 175, 250)}
altl = {'dome_tower': 'Dome with tower level X (orange octagon)', 'closed_order': 'Closed order marker (grey oval)',
        'elephant_arrow': 'Elephant direction arrow', 'empire_flags': 'Empire flags (starred capital flag and plain flag)', 'governor_overlay': 'Governor overlay (red disc)'}
for k, rr in leg.items():
    crop = render(CARDS, 9, rr, 10.0)
    put('icons/icon_' + k, keep_main(silhouette(crop, tol=42), dil=3), f'Cards (Bridge, Bridge).pdf p9 rect_pt={list(rr)}', altl[k] + ' from the Situation in India legend', maxside=96)
c = crop_pt(im, 53.5 - 25, 53.5 - 25, 53.5 + 25, 53.5 + 25)
put('icons/icon_vp_space', silhouette(c, tol=40), f'{os.path.basename(BOARD_PDF)} p1 VP track space 0', 'Victory point track space ornament (quatrefoil) carrying the VP number 0', maxside=128)

# ---------------------------------------------------------------- covers + reference pages
def page_img(pdf, page, dpi, rot=0):
    pm = doc(pdf)[page - 1].get_pixmap(matrix=pymupdf.Matrix(dpi / 72, dpi / 72), alpha=False)
    img = Image.frombytes('RGB', (pm.width, pm.height), pm.samples)
    return img.rotate(rot, expand=True) if rot else img

def ref(key, img, src, alt, kind, maxw, extra=None):
    w, h, k = save_webp(img, key + '.webp', maxw=maxw, q=86)
    e = {'file': key + '.webp', 'w': w, 'h': h, 'kind': kind, 'source': src, 'alt': alt}
    if extra: e.update(extra)
    M[key] = e

ref('board/situation_legend', render(CARDS, 9, (70, 186, 220, 256), 6.0), 'Cards (Bridge, Bridge).pdf p9 legend of a Situation in India scenario card', 'Situation in India legend: dome with tower level, closed order, elephant, empire flags, governor overlay', 'legend', 900)
ref('board/cover', page_img(RULES, 1, 200), 'John Company Rules.pdf p1', 'Rulebook cover page: red flourish, title John Company Second Edition, introduction', 'cover', 1000)
c = page_img(RULES, 1, 300).crop((int(30 * 300 / 72), int(15 * 300 / 72), int(190 * 300 / 72), int(725 * 300 / 72)))
put('board/cover_ornament', unmix(c, lo=0.1, ink=None), 'John Company Rules.pdf p1 left flourish', 'Maroon baroque flourish from the rulebook cover (transparent)', kind='ornament', maxside=1100)
ref('board/solo_cover', page_img(SOLO, 1, 150), 'John Company Solo Handbook.pdf p1', 'Crown Handbook (solo) cover: Gillray caricature', 'cover', 900)
ref('board/player_aid_front', page_img(AID, 1, 160), 'Player Aid p1', 'Player aid front: The Operation of the Company (office actions)', 'reference', 1300, {'side': 'front'})
ref('board/player_aid_back', page_img(AID, 2, 160), 'Player Aid p2', 'Player aid back: Events in India (crisis table, Elephant march)', 'reference', 1300, {'side': 'back'})
ref('board/letter_player_front', page_img(LETTER, 1, 170), 'Letter to Player p1', 'Letter to the player: tray organisation and teaching notes', 'reference', 1300, {'side': 'front'})
ref('board/letter_board_guide', page_img(LETTER, 2, 200, rot=-90), 'Letter to Player p2 (rotated 90 deg clockwise to read upright)', 'A Visual Guide to the World of John Company: game board areas and Your Player Area', 'reference', 1800, {'side': 'back'})

merge_manifest(OUT + '/manifest.board.json', M)
print(len(M), 'entries')
