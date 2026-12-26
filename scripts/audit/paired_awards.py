"""Independent sensitivity diagnostics on CSV award lines, in CNY per priced unit."""
from decimal import Decimal
from collections import defaultdict


def specific(r):
    model = r['modelKey']
    return (bool(model and r['brandKey'] and r['category']) and r.get('mixedModels') != 'true'
            and not any(s in model for s in ('系列','未披露','详见','混合','多种'))
            and not model.endswith('等'))


def basket(rows, year, last_month=11):
    grouped = defaultdict(lambda: [0, Decimal(0)])
    for r in rows:
        y, month = map(int, r['date'][:7].split('-'))
        if y not in (year-1, year) or month > last_month or r['aspEligible'] != 'true':
            continue
        key = (r['category'], r['brandKey'], r['modelKey'])
        if not specific(r):
            continue
        line = grouped[key,y]
        n = int(r['qty'])
        line[0] += n
        line[1] += (Decimal(str(r['unitPrice'])) * n).quantize(Decimal('.01'))
    return {k: (q, amount/q, grouped[k,year][1]/grouped[k,year][0])
            for (k,y),(q,amount) in grouped.items() if y==year-1 and (k,year) in grouped}


def frozen(original, remaining):
    """Dropout prevents pricing the full basket. Also publish survivor-only attribution."""
    if not remaining:
        return None, None
    if not remaining.keys() <= original.keys():
        raise ValueError('Unexpected entrants')
    cost = sum(original[k][0]*v[1] for k,v in remaining.items())
    effect = sum(original[k][0]*(v[2]-v[1]) for k,v in remaining.items())
    change = effect*100/cost
    return (change if original.keys()==remaining.keys() else None), change


def continuous(rows, year, month, same_month=False, exact=False):
    groups = [set(),set()]
    for r in rows:
        y,m = map(int, r['date'][:7].split('-'))
        if y not in (year-1,year) or m>month or r['aspEligible']!='true':
            continue
        key = (r['region'],r['category'],m if same_month else None)
        if exact:
            if not specific(r):
                continue
            key += (r['brandKey'],r['modelKey'])
        groups[y-year+1].add(key)
    return {k[0] for k in groups[0] & groups[1]}
