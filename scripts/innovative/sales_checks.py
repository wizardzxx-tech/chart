"""Sales are in millions of issuer currency. Never combine partners or income types."""
from collections import defaultdict, Counter
from math import isfinite
import re


def audit_sales(rows):
    panels = defaultdict(dict)
    errors, alerts, counts = [], [], Counter()
    for r in rows:
        v = r['million']
        if not isfinite(v):
            raise ValueError(f"Non-finite sales: {r['id']}")
        counts['magnitude'] += 1
        # Circuit breaker, never use thresholds to determine a conversion factor.
        if abs(v) >= (1_000_000 if r['currency'] in ('DKK','EUR','USD','GBP','CHF') else 100_000_000):
            errors.append(('scale', r['id'], v))
        if r['basis'] not in ('reported', 'adjusted'):
            continue
        scope = (r['company_id'], r['product_id'], r['currency'], r['basis'],
                 r.get('income_type') or 'product', r.get('value_basis'))
        panel = panels[scope]
        key = (r['region'].lower(), r['window'], r['period'])
        # Ambiguous overlapping series cannot be combined.
        panel[key] = r if key not in panel else None

    def tie(test, total, parts):
        if not parts or not all(parts):
            return
        counts[test] += 1
        delta = total['million'] - sum(p['million'] for p in parts)
        tolerance = sum((p.get('precision_million') or 1)/2 for p in [total, *parts])
        if abs(delta) > tolerance + 1e-7:
            errors.append((test, total['id'], delta))

    for (company, _, _, basis, _, _), panel in panels.items():
        for (region, window, period), r in panel.items():
            if r is None:
                continue
            def area(k):
                return panel.get((k, window, period))
            if region == 'world':
                if company == 'novo':
                    first = 'north-america' if area('north-america') else 'us'
                    tie('global', r, [area(first),area('intl')])
                    if area('intl'):
                        tie('international', area('intl'), [area(k) for k in ('eucan','emerging','apac','china-region')])
                    if basis == 'reported' and r.get('provision_reversal_million') is not None:
                        adjusted = panels.get((company,r['product_id'],r['currency'],'adjusted',r.get('income_type') or 'product',r.get('value_basis')), {})
                        tie('ifrs',r,[adjusted.get((region,window,period)),{'million':r['provision_reversal_million']}])
                elif area('ex_us'):
                    tie('global',r,[area('us'),area('ex_us')])
                elif area('intl') and company in ('lilly','bms','regeneron'):
                    tie('global',r,[area('us'),area('intl')])
                elif area('row'):
                    parts = ['us','row']
                    if company in ('gsk','sanofi','ucb'):
                        parts.append('eu')
                    if area('us_exports'):
                        parts.append('us_exports')
                    tie('global',r,[area(k) for k in parts])
            if not re.fullmatch(r'20\d\d(?:Q[1-4])?',period):
                continue
            year = period[:4]
            def quarter(q):
                return panel.get((region,'quarter',year+'Q'+str(q)))
            if (window=='ytd' and len(period)==6) or (window=='annual' and len(period)==4):
                n = int(period[-1]) if window=='ytd' else 4
                tie('cumulative',r,[quarter(q) for q in range(1,n+1)])
                if n>2:
                    tie('rollforward',r,[panel.get((region,'ytd',year+'Q'+str(n-1))),quarter(n)])
            old = panel.get((region,window,str(int(year)-1)+period[4:]))
            if old and old['million'] and (region=='world' or r.get('geo_scope')==old.get('geo_scope')):
                counts['yoy'] += 1
                ratio = abs(r['million']/old['million'])
                if ratio >= 10000 or 0 < ratio <= .0001:
                    errors.append(('yoy-scale',r['id'],ratio))
                elif ratio >= 10 or 0 < ratio <= .1:
                    alerts.append(('yoy-review',r['id'],old['million'],r['million']))
    return dict(counts=dict(counts),errors=errors,alerts=alerts)


def validate_sales(rows):
    result = audit_sales(rows)
    if result['errors']:
        raise ValueError(f"Sales units or totals require review: {result['errors'][:3]}")
    return result
