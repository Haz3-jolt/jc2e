"""Extract the 'MiniEuro' small cards (fronts + backs): shipyards, luxuries, workshops, promise cards,
setup cards and firm-strategy cards.  Fronts: 4x4 grid per page; backs: same page/row, mirrored columns (3-c)."""
import sys, json
sys.path.insert(0, '/Users/haz3/code/experiments/jc2e/web/scripts/assets')
from cards_common import *

law = load_json('law_prestige_cards.json')
SHIPS = law['enterprises_small']['shipyard']['names']
setup = load_json('setup_cards.json')['cards']
SETUP_IDS = [c['id'] for c in setup]
KINDS = {  # printed text -> engine PROMISE_KINDS id
    'myconsentfornepotism': 'consent_nepotism',
    'votewithmyenterprises': 'vote_with_enterprises',
    'takemyofficeholdersbonus': 'officeholder_bonus',
    'take2orlessfromme': 'take_2_or_less',
    'takemycardfromthelondon': 'take_london_card',
}
FAMS = ['hastings', 'benyon', 'paxton', 'larkins', 'walsh', 'sykes']

fr, bk = open_pdf('mf'), open_pdf('mb')
fg = [{(r, c): rc for r, c, rc in grid(p)} for p in fr]
bg = [{(r, c): rc for r, c, rc in grid(p)} for p in bk]
OUTD = f'{OUT}/cards'
man, by = {}, {'ship': {}, 'setup': {}, 'promise': {}, 'firm': {}, 'back_of': {}, 'shared': {}}
cf, cb = [], []


def emit(key, img, kind, side, src, alt, rot=0, extra=None):
    out = finalize(img, 520, rot)
    save_webp(out, f'{OUTD}/{key}.webp')
    e = dict(file=f'cards/{key}.webp', w=out.width, h=out.height, kind=kind, side=side, source=src, alt=alt)
    if rot: e['rotated_from_print'] = rot
    if extra: e.update(extra)
    man[key] = e
    return out


setup_seq = {}   # scenario -> counter
cells = []
for pg in range(11):
    for r in range(4):
        for c in range(4):
            rect = fg[pg][(r, c)]
            t = ' '.join(cell_text(fr[pg], rect))
            if t.strip(): cells.append((pg, r, c, rect, t))

for pg, r, c, rect, t in cells:
    n = norm(t)
    src = f'{PDFS["mf"]} p{pg+1} r{r}c{c} rect=({rect.x0:.1f},{rect.y0:.1f},{rect.x1:.1f},{rect.y1:.1f})'
    brect = bg[pg][(r, 3 - c)]
    bsrc = f'{PDFS["mb"]} p{pg+1} r{r}c{3-c} rect=({brect.x0:.1f},{brect.y0:.1f},{brect.x1:.1f},{brect.y1:.1f})'
    img = render_cell(fr[pg], rect)
    bimg = render_cell(bk[pg], brect)
    if 'shipyard' in n and 'guaranteed' not in n:
        name = next(s for s in SHIPS if norm(s) in n)
        k = 'ship_' + slug(name)
        o = emit(k, img, 'shipyard', 'front', src, f'Shipyard "{name}" (£2; ship £1)', rot=90)
        cf.append((k, o)); by['ship'][name] = k
        bkey = 'back_' + k
        ob = emit(bkey, bimg, 'back', 'back', bsrc, f'Shipyard "{name}" card back', rot=-90)
        cb.append((bkey, ob)); by['back_of'][k] = bkey
    elif 'luxury' in n and 'guaranteed' not in n:
        if 'luxury' not in man:
            o = emit('luxury', img, 'luxury', 'front', src, 'Luxury (£4, 2 VP) - 16 identical cards', rot=90); cf.append(('luxury', o))
            ob = emit('back_luxury', bimg, 'back', 'back', bsrc, 'Luxury card back', rot=-90); cb.append(('back_luxury', ob))
    elif 'workshop' in n and 'guaranteed' not in n:
        if 'workshop' not in man:
            o = emit('workshop', img, 'workshop', 'front', src, 'Workshop (£5) - 20 identical cards', rot=90); cf.append(('workshop', o))
            ob = emit('back_workshop_invested', bimg, 'back', 'back', bsrc, 'Invested workshop (card reverse)', rot=-90); cb.append(('back_workshop_invested', ob))
    elif 'guaranteedbythe' in n:
        fam = next(f for f in FAMS if f + 'family' in n)
        kind = next(v for kk, v in KINDS.items() if kk in n)
        k = f'promise_{fam}_{kind}'
        o = emit(k, img, 'promise', 'front', src, f'Promise card guaranteed by the {fam.title()} family: {kind.replace("_", " ")}', rot=90,
                 extra=dict(family=fam, promise_kind=kind))
        cf.append((k, o)); by['promise'][f'{fam}:{kind}'] = k
        bkey = 'back_' + k
        ob = emit(bkey, bimg, 'back', 'back', bsrc, f'Promise card clarifications ({fam.title()}, {kind.replace("_", " ")})', rot=-90)
        cb.append((bkey, ob)); by['back_of'][k] = bkey
    elif any(x in n for x in ('1710earlycompany', '1758companyundersiege', '1813postmonopoly')):
        sc = '1710' if '1710early' in n else '1758' if '1758company' in n else '1813'
        i = setup_seq.get(sc, 0); setup_seq[sc] = i + 1
        sid = f'{sc}_base_{i+1:02d}' if i < 12 else f'{sc}_extra_{i-11:02d}'
        assert sid in SETUP_IDS, sid
        assert (i >= 12) == ('extra' in n), (sid, t)
        k = 'setup_' + sid
        o = emit(k, img, 'setup', 'front', src, f'Setup card {sid}', extra=dict(scenario=sc, extra=i >= 12))
        cf.append((k, o)); by['setup'][sid] = k
        bkey = 'back_setup_' + sc
        if bkey not in man:
            ob = emit(bkey, bimg, 'back', 'back', bsrc, f'Setup card back ({sc})')
            cb.append((bkey, ob))
        by['back_of'][k] = bkey
    elif 'firmstrategy' in n:
        fam = next(f for f in FAMS if f + 'co' in n)
        strat = 'hobnob' if 'hobnob' in n else 'w' if 'westindian' in n else 's' if 'southindian' in n else 'e'
        k = f'firm_{fam}_{strat}'
        o = emit(k, img, 'firm', 'front', src, f'{fam.title()} & Co. firm strategy: ' + ('hobnob' if strat == 'hobnob' else {'w': 'sail West', 's': 'sail South', 'e': 'sail East'}[strat]),
                 extra=dict(family=fam, strategy=strat))
        cf.append((k, o)); by['firm'][f'{fam}:{strat}'] = k
        bkey = 'back_firm_' + fam
        if bkey not in man:
            ob = emit(bkey, bimg, 'back', 'back', bsrc, f'Firm strategy card back ({fam.title()})')
            cb.append((bkey, ob))
        by['back_of'][k] = bkey
    else:
        print('UNCLASSIFIED', pg, r, c, t[:80])

by['shared']['luxury'] = 'luxury'
by['shared']['workshop'] = 'workshop'
json.dump({'cards': man, 'by_engine_id': by}, open(f'{OUT}/manifest.cards_mini.part.json', 'w'), indent=1)
contact_sheet(cf[:56], f'{CONTACT}/mini_fronts_a.png', cols=8, tw=140)
contact_sheet(cf[56:], f'{CONTACT}/mini_fronts_b.png', cols=8, tw=140)
contact_sheet(cb, f'{CONTACT}/mini_backs.png', cols=8, tw=140)
print('counts', {k: len(v) for k, v in by.items()}, len(man), 'setup', setup_seq)
