"""Board sections -> web/assets/board/*.webp + manifest.board.json (sections, tracks with space centres).
Run: /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore board_sections.py
Geometry is in PDF points of 'John Company Game Board.pdf' (2353 x 1191 pt); the board art is one raster."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from board_common import *

SRC = 'Board/John Company Game Board.pdf p1'
im = board_image()
M = {}          # manifest entries
OV = []         # overlay marks for verification: (x_pt, y_pt, label)

def emit(key, rect, kind, alt, centers=None, maxw=None, maxh=None, alpha=None, extra=None, side=None):
    """crop rect (pt) -> webp; centers: {name: (x_pt,y_pt)} stored as pixel coords inside the output."""
    x0, y0, x1, y1 = rect
    c = crop_pt(im, x0, y0, x1, y1)
    if alpha == 'round':
        c = rounded_alpha(c, 7.5 * S)
    elif callable(alpha):
        c = alpha(c)
    w, h, k = save_webp(c, key + '.webp', maxw, maxh)
    e = {'file': key + '.webp', 'w': w, 'h': h, 'kind': kind, 'source': f'{SRC} rect_pt=[{x0:.1f},{y0:.1f},{x1:.1f},{y1:.1f}]', 'alt': alt}
    if side: e['side'] = side
    if centers is not None:
        e['centers'] = {str(n): [round((x - x0) * S * k, 1), round((y - y0) * S * k, 1)] for n, (x, y) in centers.items()}
        for n, (x, y) in centers.items(): OV.append((x, y, f'{key.split("/")[-1][:6]}{n}'))
    e['px_per_pt'] = round(S * k, 4)
    e['rect_pt'] = [round(v, 1) for v in rect]
    if extra: e.update(extra)
    M[key] = e
    return e

# ------------------------------------------------------------------ prizes
for n in range(1, 6):
    y0 = 237 + 174.4 * (n - 1)
    r = snap_rect(im, (31.5, y0, 275.7, y0 + 162.5), tol=4)
    r = (r[0] + 0.7, r[1] + 0.7, r[2] - 0.7, r[3] - 0.7)
    emit(f'board/prize_{n}', r, 'prize', f'Prize box {n}: country-house painting with cost, VP, upkeep and window-tax badges', alpha='round', maxw=520)

# ------------------------------------------------------------------ Company Standing / Debt
sx = [596.0 + 61.1 * i for i in range(8)]
r_st = (568, 84, 1056, 216)
cs = {i: refine_center(im, sx[i], 133.5, 27, 27, thr=100) for i in range(8)}
emit('board/track_standing', r_st, 'track', 'Company Standing track: spaces 0 (F, failure) to 7, with expectation labels (4..16 pounds) and consequence arrows', centers=cs, maxw=1400,
     extra={'spaces': 8, 'note': 'space 0 = F (failure); 1 starred+lined; 2,3 lined; 4 = S (deregulation); expectations 4..16 for spaces 1..7'})
dx = [596.0 + 53.75 * i for i in range(9)]
cd = {i: refine_center(im, dx[i], 269.0, 23, 23, thr=100) for i in range(9)}
emit('board/track_debt', (568, 222, 1056, 314), 'track', 'Company Debt track: spaces 0..8 (5-8 lined, 8 starred)', centers=cd, maxw=1400, extra={'spaces': 9})

# ------------------------------------------------------------------ Balance (bottom), VP (top), votes (right)
bc = {i: refine_center(im, 53.6 + 54.28 * i, 1137.6, 20, 20, thr=110) for i in range(41)}
emit('board/track_balance', (28, 1110, 2252, 1166), 'track', 'Company Balance track strip, spaces 0..40', centers=bc, maxw=2400, extra={'spaces': 41})
vc = {i: refine_center(im, 53.5 + 48.7 * i, 53.5, 22, 22, thr=110) for i in range(21)}
emit('board/track_vp', (26, 26, 1064, 78.5), 'track', 'Victory Point track strip, spaces 0..20', centers=vc, maxw=1500, extra={'spaces': 21})
nc = {-1: (52.8, 102.9), -2: (52.8, 149.5), -3: (52.8, 199.0)}
nc = {k: refine_center(im, x, y, 22, 22, thr=100) for k, (x, y) in nc.items()}
emit('board/track_vp_neg', (28, 78, 78, 226), 'track', 'Negative victory point diamonds -1, -2, -3', centers=nc, maxw=300, extra={'spaces': 3})
vy = {}
pitch = 49.2
for k in range(-10, 11):           # k = vote lead; printed 10 (pass side) .. 0 .. 10 (fail side)
    vy[k] = (2303.4, 102.6 + pitch * (10 - k))
vo = dict(vy)   # not refined: the coastline next to the upper spaces biases the centroid
emit('board/track_votes', (2270, 24, 2338, 1166), 'track', 'Votes track: Pass box on top, 10..0..10, Fail box at bottom. keys +10 (pass end) .. -10 (fail end)', centers=vo, maxh=2000,
     extra={'spaces': 21, 'note': 'center key = signed vote count: +10 nearest the Pass box, -10 nearest the Fail box',
            'pass_box': [2303.4, 52.0], 'fail_box': [2303.4, 1136.7]})

# ------------------------------------------------------------------ power tree
nodes = {'social': (462.65, 136.3), 'company_share': (462.65, 204.6), 'shipping': (423.9, 272.4), 'manufacturing': (501.4, 272.4)}
emit('board/power_tree', (380, 77, 545, 308), 'track', 'Power tree: Social (2 power), Company Share (1), Shipping and Manufacturing (0) policy positions', centers={
    'social': nodes['social'], 'company_share': nodes['company_share'], 'shipping': nodes['shipping'], 'manufacturing': nodes['manufacturing'],
    'badge_2': (402.6, 137.0), 'badge_1': (403.3, 204.4)}, maxw=700,
    extra={'engine_order': ['social', 'company_share', 'shipping', 'manufacturing'], 'node_size_pt': [64, 50.4]})
emit('board/end_game_scoring', (85, 80, 352, 226), 'panel', 'End Game Scoring panel: power award table and score shares and workshops', maxw=1000)

# ------------------------------------------------------------------ turn track
tc = {i: (329.0, 257.0 + 47.7 * (i - 1)) for i in range(1, 9)}
emit('board/track_turn', (296, 228, 384, 628), 'track', 'Turn track: red ribbon with turns 1..8 and the scenario date marks 1710 / 1758 / 1813', centers=tc, maxh=1300,
     extra={'spaces': 8, 'start_marks': {'1710': {'turn': 1}, '1758': {'turn': 3}, '1813': {'turn': 5}},
            'end_marks': {'1710': {'after_turn': 5}, '1758': {'after_turn': 7}, '1813': {'after_turn': 8}},
            'end_marks_y_pt': {'1710': 473.6, '1758': 571.0, '1813': 620.0}})

# ------------------------------------------------------------------ armies
for nm, (y0, y1) in {'bombay': (33, 302), 'madras': (336.5, 605.7), 'bengal': (638.5, 908)}.items():
    # x edges measured on the printed border line (the name banner overlaps it, so snapping x is unreliable);
    # y edges snapped; rounded alpha corners so no neighbouring map art (sea / coast) shows outside the box
    r = snap_rect(im, (1084.3, y0 - 1, 1338.8, y1 + 1), tol=4, sides='tb')
    emit(f'board/army_{nm}', (1084.0, r[1] - 0.5, 1339.0, r[3] + 0.5), 'army', f'Army of {nm.title()} box with engraving and name banner', maxw=700, alpha=lambda c: rounded_alpha(c, 9.5 * S))

# ------------------------------------------------------------------ london season / court / pensioners / vacant / office boxes
r = snap_rect(im, (382.6, 336.5, 1053.9, 605.7), tol=4)
emit('board/london_season', (r[0] - 1, 316, r[2] + 1, r[3] + 1), 'area', 'London Season Display area (engraving of the Season crowd, title tab)', maxw=1400)
court = (382.6, 638.0, 624.0, 1040.5)
emit('board/court_of_directors', court, 'area', 'Court of Directors box (Stock Exchange ovals above, Company Share area below, Chairman office)', maxw=700,
     centers={'stock_0': (421.3, 755.2), 'stock_1': (461.2, 686.1), 'stock_2': (494.0, 755.2), 'stock_3': (542.3, 686.1), 'stock_4': (584.0, 755.2)},
     extra={'stock_prices': [2, 3, 3, 4, 5], 'note': 'stock_i = engine STOCK_PRICES[i]; keys are board slots left-to-right by price order, see ovals'})
emit('board/pensioners', (655.5, 637.5, 777, 907.5), 'area', 'Pensioners box', maxw=500)
emit('board/vacant_offices', (777, 637.5, 1055, 907.5), 'area', 'Vacant Offices box', maxw=900)
boxes = {'director_of_trade': (656, 838), 'manager_of_shipping': (870, 1053), 'military_affairs': (1085, 1268),
         'president_bombay': (1299, 1565), 'president_madras': (1597, 1862), 'president_bengal': (1897, 2162)}
def patch_badge(c):
    """hide the ribbon cartouche poking into the Director of Trade / Governor General box (copy a clean row over it)"""
    c = c.copy()
    row = c.crop((0, int(98.5 * S), int(80 * S), int(98.5 * S) + 1))
    for yy in range(int(100.5 * S), c.height):
        c.paste(row, (0, yy))
    return c
for nm, (a, b) in boxes.items():
    emit(f'board/office_{nm}', (a, 940, b, 1050.5 if nm == 'director_of_trade' else 1040.5), 'office_box', f'Office treasury/holdings box above the {nm.replace("_", " ")} ribbon (Governor General replaces Director of Trade)', maxw=520, alpha=patch_badge if nm == 'director_of_trade' else None)

emit('board/board_overview', (0, 0, 2353, 1191), 'overview', 'Whole John Company board at reduced size (reference only; use the section images in the UI)', maxw=1400)
M['_groups'] = {
    'prizes': [f'board/prize_{n}' for n in range(1, 6)],
    'tracks': ['board/track_standing', 'board/track_debt', 'board/track_balance', 'board/track_vp', 'board/track_vp_neg', 'board/track_votes', 'board/track_turn', 'board/power_tree'],
    'armies': ['board/army_bombay', 'board/army_madras', 'board/army_bengal'],
    'office_boxes': {k: f'board/office_{k}' for k in ['director_of_trade', 'manager_of_shipping', 'military_affairs', 'president_bombay', 'president_madras', 'president_bengal']},
    'areas': ['board/london_season', 'board/court_of_directors', 'board/pensioners', 'board/vacant_offices', 'board/end_game_scoring'],
    'phase_ribbon_offices': ['board/phase_chairman', 'board/phase_director_of_trade', 'board/phase_manager_of_shipping', 'board/phase_military_affairs', 'board/phase_crown_bombay', 'board/phase_crown_madras', 'board/phase_crown_bengal'],
    'phase_badges': [f'board/phase_{k}' for k in ['london_season', 'family', 'firms', 'hiring', 'upkeep_refresh', 'parliament_meets', 'events_in_india', 'revenue', 'bonuses', 'china']],
    'reference_pages': ['board/player_aid_front', 'board/player_aid_back', 'board/letter_player_front', 'board/letter_board_guide'],
    'covers': ['board/cover', 'board/cover_ornament', 'board/solo_cover'],
    'storms': ['icons/storm_w', 'icons/storm_s', 'icons/storm_e'],
}
M['_notes'] = {
    'board_pdf_pt': [2353, 1191], 'dpi': 300,
    'centers': 'centers are in output-image pixels of that entry (x right, y down), same scale as w/h',
    'engine_mapping': {'track_standing': 'engine STANDING index 0..7 (0 = F)', 'track_debt': 'engine DEBT 0..8', 'track_balance': 'Company Balance 0..40',
                       'track_vp': 'VP 0..20 (negatives in track_vp_neg)', 'track_votes': 'signed vote lead +10 (Pass end) .. -10 (Fail end)',
                       'power_tree': 'POWER_VALUES index 0 social,1 company_share,2 shipping,3 manufacturing', 'court_of_directors': 'STOCK_PRICES [2,3,3,4,5] = stock_0..stock_4',
                       'track_turn': 'turns 1..8; scenario start marks 1710@1, 1758@3, 1813@5; final-turn marks after 5, 7, 8'},
}
merge_manifest(OUT + '/manifest.board.json', M)

# overlay check image
from PIL import ImageDraw
sm = im.resize((im.width // 3, im.height // 3))
d = ImageDraw.Draw(sm)
for x, y, t in OV:
    px, py = x * S / 3, y * S / 3
    d.ellipse((px - 3, py - 3, px + 3, py + 3), outline=(255, 0, 255), width=2)
sm.save(CONTACT + '/board_overlay.png')
print(len(M), 'entries')
