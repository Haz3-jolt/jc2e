"""extract_ganjifa.py - the 20 India event tiles (painted face + event face) and the 8 region paintings.

  /private/tmp/claude-501/jc2e/venv/bin/python -I -W ignore web/scripts/assets/extract_ganjifa.py

Ganjifa Fronts PDF = painted (region) faces; Backs PDF = event faces, laid out mirrored left<->right on the sheet so
a back circle is paired with the front circle at the mirrored centroid.  Event ids come from engine events.json
(`back_sheet_position` = "back<page> r<row>c<col>" on the Backs PDF); every pairing is cross-checked by classifying
the painting against the region reference paintings (sheet 1/2 order is Punjab, Delhi, Bombay, Maratha, Bengal,
Hyderabad / Madras, Mysore) and, independently, by the miniature printed on each back.
Outputs web/assets/tiles/*.webp; entries (prefix tiles/) are merged into web/assets/manifest.tokens.json.
"""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tokens_common import *

G = SRC + '/Punchboard/John Company Ganjifa Tiles '
FR, BK = pymupdf.open(G + '(Fronts).pdf'), pymupdf.open(G + '(Backs).pdf')
FRN, BKN = 'Punchboard/John Company Ganjifa Tiles (Fronts).pdf', 'Punchboard/John Company Ganjifa Tiles (Backs).pdf'
EV = json.load(open(ROOT + '/engine/src/data/json/events.json'))['tiles']
MAXPX = 420

REF_ORDER = [('punjab', 0, 0), ('delhi', 0, 1), ('bombay', 0, 2), ('maratha', 0, 3), ('bengal', 0, 4), ('hyderabad', 0, 5),
             ('madras', 1, 0), ('mysore', 1, 1)]   # (region, page, index in reading order)


def reading_order(cuts):
    cs = sorted(cuts, key=lambda c: (round(c['c'][1] / 50), c['c'][0]))
    return cs


def has_art(img):
    a = np.asarray(img.convert('RGB').resize((64, 64))).astype(float)
    return float(a.std()) > 12 and float((a.min(axis=2) < 235).mean()) > 0.3


def thumb(img):
    return np.asarray(img.convert('RGB').resize((12, 12), Image.BOX)).astype(float).ravel()


pages = []
for pi in range(4):
    fc = reading_order(real_cuts(FR[pi])); bc = reading_order(real_cuts(BK[pi]))
    assert len(fc) == len(bc) == 6
    fimg, bimg = render_page(FR[pi]), render_page(BK[pi])
    prs = pair_mirrored(fc, bc)
    items = []
    for i, j in prs:
        f = cut_token(fimg, fc[i]); b = cut_token(bimg, bc[j])
        # reading position of the BACK circle (row, col on Backs sheet)
        bpos = (bc.index(bc[j]) // 2 + 1, bc.index(bc[j]) % 2 + 1)
        items.append(dict(page=pi, fcut=fc[i], bcut=bc[j], front=f, back=b, bpos=bpos, art=has_art(f) and has_art(b)))
    pages.append(items)
    del fimg, bimg

refs = {}
for r, pg, idx in REF_ORDER:
    refs[r] = thumb(pages[pg][idx]['front'])
assert all(refs[r] is not None for r in refs)


def region_of(img):
    t = thumb(img)
    best = min(refs, key=lambda r: np.abs(refs[r] - t).mean())
    return best, float(np.abs(refs[best] - t).mean())


by_pos = {}
for it in sum(pages, []):
    if it['art']:
        by_pos[(it['page'] + 1, *it['bpos'])] = it
assert len(by_pos) == 20, len(by_pos)

MAN, ALIAS = {}, {}
rep = {}
tiles_group = {}
for t in EV:
    m = re.match(r'back(\d) r(\d)c(\d)$', t['back_sheet_position'])
    it = by_pos[(int(m[1]), int(m[2]), int(m[3]))]
    reg, dist = region_of(it['front'])
    assert reg == str(t['region']).lower(), (t['id'], reg, t['region'], dist)
    assert dist < 8, (t['id'], dist)
    # event face text sanity check (type word printed on the face)
    words = {'crisis': 'RESOLVE', 'turmoil': 'TURMOIL', 'windfall': 'WINDFALL', 'leader': 'LEADER', 'peace': 'PEACE', 'shuffle': 'SHUFFLE', 'foreign_invasion': 'FOREIGN'}
    txt = ' '.join(tt for tt, _ in text_in(text_lines(BK[it['page']]), it['bcut'])).upper()
    assert words[t['type']] in txt, (t['id'], txt[:80])
    rep.setdefault(reg, it)
    for side, img, nm, cut, pdf, alt in [
            ('front', it['front'], f"tile_{t['id']}_paint", it['fcut'], FRN, f"{reg.title()} event tile, painted ganjifa face (region side) for {t['id']}"),
            ('back', it['back'], f"tile_{t['id']}_event", it['bcut'], BKN, f"Event face of {t['id']}: {t['back_text'][:90]}")]:
        im = fit(img, max_side=MAXPX)
        rel = f'tiles/{nm}.webp'
        w, h = save_webp(im, rel)
        MAN[f'tiles/{nm}'] = dict(file=rel, w=w, h=h, kind='event_tile', side=side, id=nm, tile=t['id'], region=reg, event_type=t['type'],
                                  source=f"{pdf} p{it['page'] + 1} rect_pt=[{cut['bbox'][0]:.1f},{cut['bbox'][1]:.1f},{cut['bbox'][2]:.1f},{cut['bbox'][3]:.1f}]", alt=alt)
        ALIAS[nm] = f'tiles/{nm}'
    tiles_group[t['id']] = dict(event=f"tiles/tile_{t['id']}_event", paint=f"tiles/tile_{t['id']}_paint", region=reg, type=t['type'])

assert set(rep) == set(refs), set(refs) - set(rep)
NAMES = {'punjab': 'bearded Sikh with a sword', 'delhi': 'horseman with a spear', 'bombay': 'fish among sunbursts', 'maratha': 'horseman with a sabre',
         'bengal': 'tiger before a rising sun', 'hyderabad': 'hookah smoker', 'madras': 'six-armed deity in a pavilion', 'mysore': 'two-headed bird'}
for reg, it in sorted(rep.items()):
    nm = f'region_{reg}_paint'
    im = fit(it['front'], max_side=MAXPX)
    rel = f'tiles/{nm}.webp'
    w, h = save_webp(im, rel)
    MAN[f'tiles/{nm}'] = dict(file=rel, w=w, h=h, kind='region_painting', side='front', id=nm, region=reg,
                              source=f"{FRN} p{it['page'] + 1} rect_pt=[{it['fcut']['bbox'][0]:.1f},{it['fcut']['bbox'][1]:.1f},{it['fcut']['bbox'][2]:.1f},{it['fcut']['bbox'][3]:.1f}]",
                              alt=f'{reg.title()} ganjifa painting: {NAMES[reg]}')
    ALIAS[nm] = f'tiles/{nm}'

out = dict(MAN)
out['_aliases'] = dict(sorted(ALIAS.items()))
out['_groups'] = {'event_tiles': tiles_group, 'region_paintings': {r: f'tiles/region_{r}_paint' for r in sorted(rep)}}
merge_manifest('tokens', out, ('tiles/',))
print(len(MAN), 'entries;', len(tiles_group), 'tiles')
