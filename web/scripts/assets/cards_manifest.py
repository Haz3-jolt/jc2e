"""Merge manifest.cards_bridge.part.json + manifest.cards_mini.part.json -> web/assets/manifest.cards.json"""
import sys, json, os
sys.path.insert(0, '/Users/haz3/code/experiments/jc2e/web/scripts/assets')
from cards_common import *
b = json.load(open(f'{OUT}/manifest.cards_bridge.part.json'))
m = json.load(open(f'{OUT}/manifest.cards_mini.part.json'))
man = {**b['cards'], **m['cards']}
by = {}
for src in (b['by_engine_id'], m['by_engine_id']):
    for g, d in src.items(): by.setdefault(g, {}).update(d)
# shared files: every Rotten Borough / workshop / luxury shares or has own file
by['shared'] = {'luxury': 'luxury', 'workshop': 'workshop'}
# data-JSON id alias for the Superintendent of Trade in China office (engine OFFICE_DEFS id is superintendent_china)
by['office']['superintendent_trade_china'] = by['office']['superintendent_china']
# luxury / workshop fronts have a (shared) back too
by['back_of']['luxury'] = 'back_luxury'
by['back_of']['workshop'] = 'back_workshop_invested'
SHARED_NOTE = ('Workshops (x20) and luxuries (x16) are identical in print and share one file each; '
               'Rotten Boroughs have individual files (printed numbers differ). Shipyard card backs are the same shipyard face (double-sided print).')
groups = {
 'firm_families': ['hastings', 'benyon', 'paxton', 'larkins', 'walsh', 'sykes'],
 'firm_strategies': ['w', 's', 'e', 'hobnob'],
 'promise_kinds': ['consent_nepotism', 'vote_with_enterprises', 'officeholder_bonus', 'take_2_or_less', 'take_london_card'],
 'by_kind': {},
 'note': SHARED_NOTE,
}
for k, e in man.items(): groups['by_kind'].setdefault(e['kind'] + ':' + e['side'], []).append(k)
for k, e in man.items():
    assert os.path.exists(f'{OUT}/{e["file"]}'), k
tot = sum(os.path.getsize(f'{OUT}/{e["file"]}') for e in man.values())
for g, d in by.items():
    for k, v in d.items():
        assert v in man, (g, k, v)
json.dump({'cards': man, 'by_engine_id': by, 'groups': groups, 'total_bytes': tot}, open(f'{OUT}/manifest.cards.json', 'w'), indent=1)
print(len(man), 'entries', tot / 1e6, 'MB')
