"""Extract the large 'Bridge' cards (fronts + backs) from the John Company print-and-play PDFs.
Fronts: <PDF Bridge,Fronts> 11 pages x 3x3 grid; backs: <PDF Bridge,Bridge> with the same page/row and mirrored columns
(double-sided printing).  Output: web/assets/cards/*.webp + manifest.cards_bridge.json (merged by cards_manifest.py)."""
import sys, json
sys.path.insert(0, '/Users/haz3/code/experiments/jc2e/web/scripts/assets')
from cards_common import *

law = load_json('law_prestige_cards.json')
off = load_json('offices_failure.json')
BLACKMAIL = [b['id'] for b in law['blackmail']]
SPOUSES = [p['id'] for p in law['prestige'] if p['kind'] == 'spouse']
ENTS = [p['id'] for p in law['prestige'] if p['kind'] == 'enterprise']
LAWS = [l['id'] for l in law['laws']]
OFFICES = ['chairman', 'director_of_trade', 'manager_of_shipping', 'military_affairs', 'president_bombay',
           'president_madras', 'president_bengal', 'governor_general', 'superintendent_china',
           'governor_bombay', 'governor_madras', 'governor_bengal', 'governor_punjab', 'governor_delhi',
           'governor_maratha', 'governor_hyderabad', 'governor_mysore']
SCEN = ['1710', '1758', '1813']
FAIL = [f['id'] for f in off['failure_cards']]  # 5 + british despots
assert len(FAIL) == 6, FAIL
# failure_cards in the JSON include british_despots_of_india last
FAIL_ORDER = ['court_of_directors_blameless', 'careless_shipbuilders_indicted', 'industrys_greed_condemned',
              'parliament_exposed', 'military_rebuked', 'british_despots_of_india']
assert sorted(FAIL_ORDER) == sorted(FAIL)

# ordered front sequence: (key, kind, engine_group, engine_id, alt, text_check)
seq = []
for i in BLACKMAIL: seq.append((i, 'blackmail', 'blackmail', i))
for i in SPOUSES: seq.append((i, 'spouse', 'prestige', i))
for i in ENTS: seq.append((i, 'enterprise', 'prestige', i))
for i in LAWS: seq.append((i, 'law', 'law', i))
for i in OFFICES: seq.append(('office_' + i, 'office', 'office', i))
for s in SCEN: seq.append(('scenario_' + s, 'scenario', 'scenario', s))
for f in FAIL_ORDER: seq.append(('failure_' + f, 'failure', 'failure', f))
seq.append(('ref_pocket_guide', 'reference', 'ref', 'pocket_guide'))
for n in range(1, 11): seq.append(('ai_%02d' % n, 'ai', 'ai', '%02d' % n))
seq.append(('ref_commander_actions', 'reference', 'ref', 'commander_actions'))
# NB: British Despots sits on sheet page 10 cell 0 (card 82) after the 5 failure cards
assert len(seq) == 94, len(seq)

# sheet position: 9 cards per page, row-major
def pos(idx): return idx // 9, (idx % 9) // 3, idx % 3

names = {}
for l in law['laws']: names[l['id']] = l['name']
for p in law['prestige']: names[p['id']] = p['name']
for b in law['blackmail']: names[b['id']] = b['name']
def _on(i):
    if i == 'superintendent_china': return 'Superintendent of Trade in China'
    if i == 'governor_general': return 'Governor General'
    if i.startswith('president_'): return 'President of ' + i.split('_')[1].title()
    if i.startswith('governor_'): return 'Governor of ' + i.split('_')[1].title()
    return i.replace('_', ' ').title()
OFFN = {i: _on(i) for i in OFFICES}
FAILN = {f['id']: f['name'] for f in off['failure_cards']}

fr, bk = open_pdf('bf'), open_pdf('bb')
fgrids = [{(r, c): rc for r, c, rc in grid(p)} for p in fr]
bgrids = [{(r, c): rc for r, c, rc in grid(p)} for p in bk]

man, by, contact_f, contact_b = {}, {}, [], []
check_fail = []
OUTD = f'{OUT}/cards'

def alt_for(kind, eid, key):
    if kind == 'office': return OFFN.get(eid, eid)
    if kind == 'failure': return 'Company failure: ' + FAILN[eid]
    if kind == 'scenario': return f'Scenario card {eid}'
    if kind == 'ai': return f'Crown AI card {int(eid)}'
    if kind == 'reference': return eid.replace('_', ' ').title()
    return names.get(eid, eid)

def emit(key, img, kind, side, src, alt, group, eid, rot=0, extra=None):
    out = finalize(img, 520, rot)
    path = f'{OUTD}/{key}.webp'
    save_webp(out, path)
    e = dict(file=f'cards/{key}.webp', w=out.width, h=out.height, kind=kind, side=side, source=src, alt=alt)
    if rot: e['rotated_from_print'] = rot
    if extra: e.update(extra)
    man[key] = e
    return out

BACK_FIRST = {}  # back key -> front key that first produced it
for idx, (key, kind, grp, eid) in enumerate(seq):
    pg, r, c = pos(idx)
    rect = fgrids[pg][(r, c)]
    page = fr[pg]
    txt = ' '.join(cell_text(page, rect))
    # sanity: name appears in the printed text
    nm = names.get(eid) or OFFN.get(eid) or FAILN.get(eid)
    if nm and norm(nm)[:10] not in norm(txt):
        check_fail.append((key, nm, txt[:80]))
    img = render_cell(page, rect)
    src = f'{PDFS["bf"]} p{pg+1} r{r}c{c} rect=({rect.x0:.1f},{rect.y0:.1f},{rect.x1:.1f},{rect.y1:.1f})'
    o = emit(key, img, kind, 'front', src, alt_for(kind, eid, key), grp, eid)
    contact_f.append((key, o))
    by.setdefault(grp, {})[eid] = key
    # --- back (mirrored column, same page) ---
    brect = bgrids[pg][(r, 2 - c)]
    bpage = bk[pg]
    if kind == 'blackmail': bkey, brot, balt = 'back_blackmail', 0, 'Blackmail card back (black marble)'
    elif kind in ('spouse', 'enterprise'): bkey, brot, balt = 'back_prestige', 0, 'Prestige card back (red)'
    elif kind == 'law' and eid != 'law_deregulation': bkey, brot, balt = 'back_law', 0, 'Law card back (green, Parliament wheel)'
    elif eid == 'law_deregulation': bkey, brot, balt = 'back_deregulation', 0, "Deregulation card reverse: Debtor's Prison"
    elif kind == 'office': bkey, brot, balt = 'back_' + key, 90, OFFN[eid] + ' card back (hiring: candidates and chosen-by)'
    elif kind == 'scenario': bkey, brot, balt = 'back_' + key, 0, f"Scenario {eid} card back: Situation in India map"
    elif kind == 'failure': bkey, brot, balt = 'back_failure', 0, 'Company Failure card back'
    elif kind == 'ai': bkey, brot, balt = 'back_' + key, 0, f'Crown AI card {int(eid)} back (presidency order)'
    else: bkey, brot, balt = 'back_' + key.replace('ref_', 'ref_'), 0, 'Reference card back'
    if bkey == 'back_ref_pocket_guide': balt, brot = 'Pocket Guide reverse: Steps of Region Loss', 0
    if bkey == 'back_ref_commander_actions': balt, brot = 'Commander Actions reverse: Dividing Loot', 0
    by.setdefault('back_of', {})[key] = bkey
    if bkey not in man:
        bimg = render_cell(bpage, brect)
        bsrc = f'{PDFS["bb"]} p{pg+1} r{r}c{2-c} rect=({brect.x0:.1f},{brect.y0:.1f},{brect.x1:.1f},{brect.y1:.1f})'
        ob = emit(bkey, bimg, 'back', 'back', bsrc, balt, 'back', key, rot=-brot if brot else 0)
        contact_b.append((bkey, ob))

# a few fronts are sheet-only references -> same dictionaries
json.dump({'cards': man, 'by_engine_id': by}, open(f'{OUT}/manifest.cards_bridge.part.json', 'w'), indent=1)
contact_sheet(contact_f[:48], f'{CONTACT}/bridge_fronts_a.png', cols=8)
contact_sheet(contact_f[48:], f'{CONTACT}/bridge_fronts_b.png', cols=8)
contact_sheet(contact_b, f'{CONTACT}/bridge_backs.png', cols=8)
print('fronts', len(contact_f), 'backs', len(contact_b), 'text check failures:')
for f in check_fail: print('  ', f)
