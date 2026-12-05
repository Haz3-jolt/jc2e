"""extract_tokens.py - every punch-out piece, coin, mat and overlay from the two Punchboard PDFs.

Re-runnable / deterministic:
  /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore web/scripts/assets/extract_tokens.py

Outputs web/assets/{tokens,coins,mats}/*.webp and web/assets/manifest.tokens.json
(manifest keys are the file path without extension, e.g. "tokens/ship_atlas_fresh"; `id` is the bare engine-style
key and `_aliases` maps bare ids -> manifest keys).

How it works: the cyan (0,174,239) closed vector paths are the die-cut outlines.  Each outline is flattened to a
polygon, rasterised as the alpha mask (eroded by half the line width so the cyan line itself is dropped) and the
page (rendered at 300 dpi) is cropped to it.  The Backs PDF is laid out mirrored left<->right, so back pieces are
paired to front pieces by mirrored centroid (exact to <0.001pt).
"""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tokens_common import *

PB = SRC + '/Punchboard/John Company Punchboard '
FR = pymupdf.open(PB + '(Fronts).pdf')
BK = pymupdf.open(PB + '(Backs).pdf')
FRN, BKN = 'Punchboard/John Company Punchboard (Fronts).pdf', 'Punchboard/John Company Punchboard (Backs).pdf'

MAPJ = json.load(open(ROOT + '/engine/src/data/json/map.json'))
LAWJ = json.load(open(ROOT + '/engine/src/data/json/law_prestige_cards.json'))
SHIP_NAMES = LAWJ['enterprises_small']['shipyard']['names']
LOOT = {r['id']: r['loot_value'] for r in MAPJ['regions']}
REGIONS = [r['id'] for r in MAPJ['regions']]
ALLIANCE_TEXT = {'Rajput Prince': 'rajput_prince', 'Sikhs': 'sikhs', 'The Nizam': 'nizam', 'Arcot': 'arcot',
                 'Awadh': 'awadh', 'Jagat Seths': 'jagat_seths', 'Orissa': 'orissa'}
ALLIANCE_NAME = {'rajput_prince': 'Rajput Prince', 'sikhs': 'Sikhs', 'nizam': 'The Nizam', 'arcot': 'Arcot',
                 'awadh': 'Awadh', 'jagat_seths': 'Jagat Seths', 'orissa': 'Orissa'}
FAMILIES = ['hastings', 'benyon', 'paxton', 'larkins', 'walsh', 'sykes']  # = punchboard sheets 1..6
# Region emblem (as drawn on the oval control tokens and the back of the rectangular loot tokens).
EMBLEM = {'punjab': 'turbaned Sikh head', 'delhi': 'shield and spears', 'bengal': 'tiger', 'maratha': 'crossed sabres',
          'bombay': 'fish', 'hyderabad': 'hookah', 'mysore': 'two-headed bird', 'madras': 'turtle'}
# Oval control tokens on sheet 7/8 (p8 index 7) identified by centre of the die-cut (pt) -> region (checked visually)
OVAL_P7 = {(280, 574): 'delhi', (370, 584): 'hyderabad', (558, 551): 'madras', (241, 668): 'maratha',
           (348, 684): 'mysore', (120, 711): 'punjab'}
OVAL_P4, OVAL_P5 = 'bengal', 'bombay'     # lone ovals on sheets 5 (Walsh: tiger) and 6 (Sykes: fish)
LOOT_REGION_BY_PAGE = {0: 'punjab', 1: 'delhi', 2: 'bengal', 3: 'bombay'}   # the single loot token on each family sheet

MAN, ALIAS = {}, {}
STATS = {}


def clean(s):
    return re.sub(r'[^A-Za-z]', '', s).lower()


def slug(s):
    return re.sub(r'[^a-z0-9]+', '_', s.lower()).strip('_')


def put(subdir, name, img, kind, side, source, alt, max_side=None, max_w=None, alias=None, **extra):
    img = fit(img, max_side=max_side, max_w=max_w)
    rel = f'{subdir}/{name}.webp'
    w, h = save_webp(img, rel)
    key = f'{subdir}/{name}'
    e = dict(file=rel, w=w, h=h, kind=kind, side=side, source=source, alt=alt, id=name)
    e.update(extra)
    MAN[key] = e
    ALIAS[name] = key
    if alias:
        ALIAS[alias] = key
    return key


def src(pdf, pi, cut):
    b = cut['bbox']
    return f'{pdf} p{pi + 1} rect_pt=[{b[0]:.1f},{b[1]:.1f},{b[2]:.1f},{b[3]:.1f}]'


def shape_of(c):
    b = c['bbox']
    return len(c['poly']), round(b[2] - b[0]), round(b[3] - b[1])


def classify(fc, bc, ft, bt):
    n, w, h = shape_of(fc)
    ftxt = ' | '.join(t for t, _ in ft)
    if n == 97:
        if abs(w - 90) < 3 and abs(h - 90) < 3: return 'coin_small'
        if abs(w - 102) < 3 and abs(h - 102) < 3: return 'coin5'
        if abs(w - 113) < 3 and abs(h - 113) < 3: return 'coin10'
        if abs(w - 357) < 3: return 'pm_wheel'
        if abs(w - 73) < 3 and abs(h - 83) < 3: return 'order'
    if n == 101:
        if abs(w - 48) < 2 and abs(h - 79) < 2: return 'loot' if '£' in ftxt else 'divider'
        if abs(w - 68) < 2 and abs(h - 82) < 2: return 'marker'
        if abs(w - 79) < 2 and abs(h - 79) < 2: return 'regiment'
        if abs(w - 317) < 3 and abs(h - 768) < 3: return 'family_board'
        if abs(w - 327) < 3 and abs(h - 532) < 3: return 'crown_board'
        if abs(w - 215) < 3 and abs(h - 243) < 3: return 'office_china'
        if abs(w - 215) < 3 and abs(h - 130) < 3: return 'office_chairman' if 'CHAIRMAN' in ftxt else 'office_opposition'
        if abs(w - 130) < 3 and abs(h - 68) < 3: return 'office_gg'
    if n == 148: return 'ship'
    if n == 151: return 'hex'
    if n == 145: return 'oval_control'
    if n > 1000: return 'pm_arm'
    return 'unknown'


# ───────────────────────────── 1. gather & pair ─────────────────────────────
pieces = []
for pi in range(8):
    fp, bp = FR[pi], BK[pi]
    fcuts, bcuts = real_cuts(fp), real_cuts(bp)
    assert len(fcuts) == len(bcuts), (pi, len(fcuts), len(bcuts))
    fl, bl = text_lines(fp), text_lines(bp)
    fimg, bimg = render_page(fp), render_page(bp)
    for i, j in pair_mirrored(fcuts, bcuts):
        fc, bc = fcuts[i], bcuts[j]
        ft, bt = text_in(fl, fc), text_in(bl, bc)
        kind = classify(fc, bc, ft, bt)
        f_rot = rot_for_dir([d for t, d in ft if len(t) > 3]) if kind in ('ship', 'family_board') else 0
        b_rot = rot_for_dir([d for t, d in bt if len(t) > 3]) if kind in ('ship', 'family_board') else 0
        pieces.append(dict(page=pi, kind=kind, fc=fc, bc=bc, ft=ft, bt=bt,
                           front=cut_token(fimg, fc, rotate=f_rot), back=cut_token(bimg, bc, rotate=b_rot)))
    del fimg, bimg
STATS['pieces'] = len(pieces)
unknown = [p for p in pieces if p['kind'] == 'unknown']
assert not unknown, [(p['page'], shape_of(p['fc'])) for p in unknown]


def of(kind, page=None):
    return [p for p in pieces if p['kind'] == kind and (page is None or p['page'] == page)]


# ───────────────────────────── 2. coins ─────────────────────────────
def avg_sat(img):
    a = np.asarray(img.convert('RGB').resize((32, 32))).astype(float)
    return float((a.max(axis=2) - a.min(axis=2)).mean())


COIN_ALT = {1: ('copper', 'East India Company copper penny: heart-and-quarter EIC monogram',
                'copper face with the Company arms and a large 1'),
            2: ('silver', 'silver coin with an elephant in a laurel wreath', 'silver face with the Company arms and a large 2'),
            5: ('gold', 'gold coin: William IIII effigy', 'gold face with the East India Company lion-and-palm and a large 5'),
            10: ('gold', 'large gold coin: George II effigy', 'large gold face with the royal arms and a large 10')}
small = of('coin_small', 0)
copper = [p for p in small if avg_sat(p['front']) > 22][0]
silver = [p for p in small if avg_sat(p['front']) <= 22][0]
coins = {1: copper, 2: silver, 5: of('coin5', 0)[0], 10: of('coin10', 4)[0]}
for v, p in coins.items():
    metal, fa, ba = COIN_ALT[v]
    put('coins', f'coin_{v}_front', p['front'], 'coin', 'front', src(FRN, p['page'], p['fc']), f'£{v} {fa}', max_side=256, value=v, metal=metal)
    put('coins', f'coin_{v}_back', p['back'], 'coin', 'back', src(BKN, p['page'], p['bc']), f'£{v} {ba} (value face)', max_side=256, value=v, metal=metal,
        alias=f'coin_{v}')
    ALIAS[f'coin_{v}'] = f'coins/coin_{v}_back'
MAN['_groups'] = {'coins': {'denominations': [1, 2, 5, 10], 'note': 'coin_<v>: value face (back of the punch coin); coin_<v>_front: effigy side'}}

# ───────────────────────────── 3. orders (Filled / Closed) ─────────────────────────────
filled = [p for p in of('order') if any('Filled' in t for t, _ in p['ft'])]
p = filled[0]
put('tokens', 'order_filled', p['front'], 'order', 'front', src(FRN, p['page'], p['fc']), 'Filled order token: woman in oval portrait with a Filled ribbon', max_side=256)
put('tokens', 'order_closed', p['back'], 'order', 'back', src(BKN, p['page'], p['bc']), 'Closed order token: charcoal oval with Closed script and flourishes', max_side=256)

# ───────────────────────────── 4. ships ─────────────────────────────
seen_ship = {}
company_done = extra_done = False
for p in of('ship'):
    ftx = [t for t, _ in p['ft'] if t != 'F']
    btx = [t for t, _ in p['bt'] if t != 'F']
    fj, bj = clean(''.join(ftx)), clean(''.join(btx))
    name = next((n for n in SHIP_NAMES if clean(n) == fj or (len(fj) > 6 and clean(n).endswith(fj))), None)
    if name:
        assert name not in seen_ship
        seen_ship[name] = p
        s = slug(name)
        put('tokens', f'ship_{s}_fresh', p['front'], 'ship', 'front', src(FRN, p['page'], p['fc']), f'Player ship {name}, fresh side (blue)', max_side=256, ship=name)
        put('tokens', f'ship_{s}_fatigued', p['back'], 'ship', 'back', src(BKN, p['page'], p['bc']), f'Player ship {name}, fatigued side (amber, marked F)', max_side=256, ship=name)
    elif fj == 'company':
        if not company_done:
            company_done = True
            put('tokens', 'ship_company', p['front'], 'ship_company', 'front', src(FRN, p['page'], p['fc']), 'Company-owned ship (red, "Company")', max_side=256)
            put('tokens', 'ship_extra', p['back'], 'ship_extra', 'back', src(BKN, p['page'], p['bc']), 'Extra (short-term leased) ship, charcoal, "Extra" - reverse of a Company ship', max_side=256)
        STATS['company_ship_tokens'] = STATS.get('company_ship_tokens', 0) + 1
    else:
        raise SystemExit(('unmatched ship', p['page'], ftx, btx))
assert sorted(seen_ship) == sorted(SHIP_NAMES), set(SHIP_NAMES) - set(seen_ship)
MAN['_groups']['ships_player'] = {'names': SHIP_NAMES,
                                  'fresh': {n: f'tokens/ship_{slug(n)}_fresh' for n in SHIP_NAMES},
                                  'fatigued': {n: f'tokens/ship_{slug(n)}_fatigued' for n in SHIP_NAMES}}

# ───────────────────────────── 5. hexes: alliances, trophy / passed law ─────────────────────────────
seen_all = {}
trophy_done = False
for p in of('hex'):
    txt = [t for t, _ in p['ft']]
    aid = next((ALLIANCE_TEXT[t] for t in txt if t in ALLIANCE_TEXT), None)
    if aid:
        assert aid not in seen_all
        seen_all[aid] = p
        nm = ALLIANCE_NAME[aid]
        put('tokens', f'alliance_{aid}', p['front'], 'alliance', 'front', src(FRN, p['page'], p['fc']),
            f'Local alliance {nm}: hexagonal token with strength and £ cost', max_side=256, alliance=aid)
        if not same_art(p['front'], p['back'], 2.0):
            put('tokens', f'alliance_{aid}_back', p['back'], 'alliance', 'back', src(BKN, p['page'], p['bc']),
                f'Local alliance {nm}, reverse side', max_side=256, alliance=aid)
        else:
            STATS.setdefault('alliance_back_identical', []).append(aid)
    elif any('TROPHY' in t for t in txt) and not trophy_done:
        trophy_done = True
        put('tokens', 'trophy', p['front'], 'trophy', 'front', src(FRN, p['page'], p['fc']), 'Trophy token (+1 power): copper hexagon', max_side=256)
        put('tokens', 'passed_law', p['back'], 'passed_law', 'back', src(BKN, p['page'], p['bc']), 'Passed-law token (+1 power): green hexagon - reverse of the trophy token', max_side=256)
assert sorted(seen_all) == sorted(ALLIANCE_NAME), seen_all.keys()

# ───────────────────────────── 6. regiment, dividers, power markers ─────────────────────────────
p = of('regiment', 4)[0]
put('tokens', 'regiment', p['front'], 'regiment', 'front', src(FRN, p['page'], p['fc']), 'Regiment: Company sepoys and an officer with a drum, on a rose square', max_side=256)
if not same_art(p['front'], p['back'], 2.0):
    put('tokens', 'regiment_back', p['back'], 'regiment', 'back', src(BKN, p['page'], p['bc']), 'Regiment, reverse side', max_side=256)
STATS['regiments'] = len(of('regiment'))

p = of('divider')[0]
put('tokens', 'divider', p['front'], 'divider', 'front', src(FRN, p['page'], p['fc']),
    'Writer divider: crimson rounded tile with a white pattee-cross staff (used to show writer affiliation)', max_side=256)
if not same_art(p['front'], p['back'], 2.0):
    put('tokens', 'divider_back', p['back'], 'divider', 'back', src(BKN, p['page'], p['bc']), 'Writer divider, reverse', max_side=256)
STATS['dividers'] = len(of('divider'))

marks = sorted(of('marker'), key=lambda p: p['fc']['c'][0])
assert len(marks) == 5
POWER = [('shipping', 'blue with an anchor'), ('manufacturing', 'yellow with a cog-ring'), ('social', 'pink with a top hat'),
         ('company_share', 'red with the heart-and-shield Company share emblem')]
for (pw, desc), p in zip(POWER, marks[:4]):
    put('tokens', f'power_{pw}', p['front'], 'power_marker', 'front', src(FRN, p['page'], p['fc']), f'Power marker for {pw.replace("_", " ")}: {desc}', max_side=256, power=pw)
    if not same_art(p['front'], p['back'], 3.0):
        put('tokens', f'power_{pw}_back', p['back'], 'power_marker', 'back', src(BKN, p['page'], p['bc']), f'Power marker for {pw}, reverse', max_side=256, power=pw)
p = marks[4]
assert any(t == '-2' for t, _ in p['ft'])
put('tokens', 'company_share_vp_front', p['front'], 'share_vp', 'front', src(FRN, p['page'], p['fc']), 'Company share victory-point token, +2 / -2 side', max_side=256)
put('tokens', 'company_share_vp_back', p['back'], 'share_vp', 'back', src(BKN, p['page'], p['bc']), 'Company share victory-point token, +3 / -3 side', max_side=256)

# ───────────────────────────── 7. region control ovals & loot tokens ─────────────────────────────
def oval_region(p):
    pg, c = p['page'], p['fc']['c']
    if pg == 4: return OVAL_P4
    if pg == 5: return OVAL_P5
    bb = p['fc']['bbox']
    cx, cy = (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2
    k = min(OVAL_P7, key=lambda k: math.hypot(k[0] - cx, k[1] - cy))
    assert math.hypot(k[0] - cx, k[1] - cy) < 6, (cx, cy)
    return OVAL_P7[k]


seen = set()
for p in of('oval_control'):
    r = oval_region(p)
    assert r not in seen
    seen.add(r)
    put('tokens', f'control_{r}', p['front'], 'control', 'front', src(FRN, p['page'], p['fc']),
        f'{r.title()} region control token: red-rimmed oval with the {EMBLEM[r]} emblem', max_side=256, region=r)
    if not same_art(p['front'], p['back'], 3.0):
        put('tokens', f'control_{r}_back', p['back'], 'control', 'back', src(BKN, p['page'], p['bc']), f'{r.title()} control token, reverse', max_side=256, region=r)
assert seen == set(REGIONS), seen

# loot tokens: the £ face is the PDF front, the emblem face is the PDF back
by_val = {}
for p in of('loot'):
    txt = [t for t, _ in p['ft'] if t.startswith('£')]
    val = int(txt[0][1:])
    by_val.setdefault(val, []).append(p)
loot_pick = {}
for r in REGIONS:
    v = LOOT[r]
    cands = by_val[v]
    loot_pick[r] = cands
# resolve the 5s (madras turtle / mysore double-bird) and 6s (punjab turban / bengal tiger) by emblem side position
EMB_BY_PAGE = {(0, 6): 'punjab', (2, 6): 'bengal', (1, 8): 'delhi', (3, 4): 'bombay'}
for p in of('loot'):
    val = int([t for t, _ in p['ft'] if t.startswith('£')][0][1:])
    r = None
    if p['page'] in LOOT_REGION_BY_PAGE and p['page'] < 4:
        r = LOOT_REGION_BY_PAGE[p['page']]
    elif p['page'] == 4:
        r = {3: 'maratha', 7: 'hyderabad'}.get(val)
        if val == 5:       # two £5 tokens on sheet 5: grey (Mysore) and yellow (Madras)
            m = mean_rgb(p['front'])
            r = 'madras' if m[0] > m[2] + 40 else 'mysore'
    assert r and LOOT[r] == val, (p['page'], val, r)
    put('tokens', f'loot_{r}', p['front'], 'loot', 'front', src(FRN, p['page'], p['fc']), f'{r.title()} loot token, worth £{val} (rounded tile with the £ value)', max_side=256, region=r, value=val)
    put('tokens', f'loot_{r}_emblem', p['back'], 'loot', 'back', src(BKN, p['page'], p['bc']), f'{r.title()} loot token reverse: {EMBLEM[r]} emblem', max_side=256, region=r, value=val)
MAN['_groups']['regions'] = {r: {'control': f'tokens/control_{r}', 'loot': f'tokens/loot_{r}', 'loot_emblem': f'tokens/loot_{r}_emblem', 'loot_value': LOOT[r], 'emblem': EMBLEM[r]} for r in REGIONS}
for r in REGIONS:
    assert f'loot_{r}' in ALIAS, r

# ───────────────────────────── 8. Prime Minister dial ─────────────────────────────
p = of('pm_wheel')[0]
wf, cf = remove_magenta_dot(p['front'])
wb, cb = remove_magenta_dot(p['back'])
k = put('mats', 'pm_dial_wheel', wf, 'pm_dial', 'front', src(FRN, p['page'], p['fc']),
        'Prime Minister policy dial: 14 spaces (tax / power / bonus with anchor, cog, top-hat and heart-shield icons) around Pitt the Younger',
        max_w=900, hub=[0.5, 0.5], spaces=14)
put('mats', 'pm_dial_wheel_back', wb, 'pm_dial', 'back', src(BKN, p['page'], p['bc']), 'Prime Minister dial reverse: Gillray caricature of Pitt astride the Crown chair', max_w=900)
p = of('pm_arm')[0]
af, ca = remove_magenta_dot(p['front'])
ab, cab = remove_magenta_dot(p['back'])
sc_ = min(1.0, 900 / wf.width)   # same scale as the wheel so the arm/wheel size ratio is preserved
pivot = [round(ca[0] / af.width, 4), round(ca[1] / af.height, 4)] if ca else None
put('mats', 'pm_dial_arm', af, 'pm_dial_arm', 'front', src(FRN, p['page'], p['fc']),
    'Prime Minister dial arm: a hand holding a plumb-bob pointer; rotate about `pivot` (fractions of w,h) over the wheel hub', max_w=int(af.width * sc_), pivot=pivot,
    wheel_diameter_ratio=round(af.height / wf.width, 4))
put('mats', 'pm_dial_arm_back', ab, 'pm_dial_arm', 'back', src(BKN, p['page'], p['bc']), 'Prime Minister dial arm, reverse (black silhouette)', max_w=int(ab.width * sc_),
    pivot=[round(cab[0] / ab.width, 4), round(cab[1] / ab.height, 4)] if cab else None)

# ───────────────────────────── 9. office overlays / markers ─────────────────────────────
OFF = {'office_chairman': ('Chairman marker/overlay: salmon tile with a gavel', 'office_chairman'),
       'office_opposition': ('Leader of the Opposition marker/overlay: lavender tile in script', 'office_opposition_leader'),
       'office_gg': ('Governor General overlay: crimson banner placed on the ribbon when the office is in play', 'office_governor_general'),
       'office_china': ('Superintendent of Trade in China overlay (family member and ships assigned to China sit on it)', 'office_superintendent_china')}
for kind, (alt, name) in OFF.items():
    p = of(kind)[0]
    put('mats', name, p['front'], 'office_overlay', 'front', src(FRN, p['page'], p['fc']), alt, max_w=520)
    if not same_art(p['front'], p['back'], 4.0):
        put('mats', name + '_back', p['back'], 'office_overlay', 'back', src(BKN, p['page'], p['bc']), alt + ' (reverse)', max_w=520)

# ───────────────────────────── 10. family boards (front = family side, back = firm charter) ─────────────────────────────
def accent_colour(page_obj, cut):
    """Dominant saturated stroke/fill colour inside the board rect = the family's colour."""
    from collections import Counter
    cnt = Counter()
    bb = cut['bbox']
    for d in page_obj.get_drawings():
        r = d['rect']
        if r.x0 < bb[0] - 1 or r.x1 > bb[2] + 1 or r.y0 < bb[1] - 1 or r.y1 > bb[3] + 1:
            continue
        for c in (d.get('color'), d.get('fill')):
            if c and len(c) == 3 and not is_cyan(c):
                mx, mn = max(c), min(c)
                if mx - mn > 0.15 and mx > 0.3:
                    cnt[tuple(round(v, 2) for v in c)] += len(d['items'])
    return cnt.most_common(1)[0][0] if cnt else None


FAM_COLOURS = {}
for p in of('family_board'):
    fam = None
    for t, _ in p['ft']:
        m = re.match(r'(\w+) Family$', t)
        if m: fam = m.group(1).lower()
    assert fam in FAMILIES and FAMILIES.index(fam) == p['page'], (fam, p['page'])
    col = accent_colour(FR[p['page']], p['fc'])
    hexc = '#%02x%02x%02x' % tuple(int(round(v * 255)) for v in col) if col else '#3c3c3c'
    FAM_COLOURS[fam] = hexc
    put('mats', f'family_{fam}_board', p['front'], 'family_board', 'front', src(FRN, p['page'], p['fc']),
        f'{fam.title()} family board: family phase actions, London Season rules, chances of success', max_w=1400, family=fam, colour=hexc)
    put('mats', f'family_{fam}_charter', p['back'], 'family_charter', 'back', src(BKN, p['page'], p['bc']),
        f'{fam.title()} & Co. firm charter: value track, shares, ships, treasuries and family action icons', max_w=1400, family=fam, colour=hexc)
assert len(FAM_COLOURS) == 6
MAN['_groups']['families'] = {f: {'board': f'mats/family_{f}_board', 'charter': f'mats/family_{f}_charter', 'colour': FAM_COLOURS[f]} for f in FAMILIES}

p = of('crown_board')[0]
put('mats', 'crown_board', p['front'], 'crown_board', 'front', src(FRN, p['page'], p['fc']), 'The Crown family board: climate track and the seven Crown favors with their price in promise cubes', max_w=1000)
put('mats', 'crown_board_back', p['back'], 'crown_board', 'back', src(BKN, p['page'], p['bc']), 'Crown board reverse: caricature of crowded Georgian faces', max_w=1000)

man = {k: v for k, v in MAN.items()}
man['_aliases'] = dict(sorted(ALIAS.items()))
man['_stats'] = STATS
merge_manifest('tokens', man, ('tokens/', 'coins/', 'mats/'))
print(json.dumps(STATS, indent=1))
print(len([k for k in MAN if not k.startswith('_')]), 'entries')
