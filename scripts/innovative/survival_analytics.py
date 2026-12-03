"""Independent KM audit and event-constrained aggregate pseudo-IPD."""

from bisect import bisect_right
from math import exp, log


def step_at(points, month):
    if not points or not points[0][0] <= month <= points[-1][0]:
        return None
    return points[bisect_right(points, (month, float("inf")), key=tuple) - 1][1]


def median(points):
    return next((month for month, survival in points if survival <= 50), None)


def rmst(points, end):
    if end <= 0 or not points or points[0][0] != 0 or end > points[-1][0]:
        return None
    return sum((min(end, stop) - start) * survival / 100
               for (start, survival), (stop, _) in zip(points, points[1:]) if start < end)


def audit_curve(curve, analysis, role):
    points = curve["points"]
    expected = analysis[f"median_{role}"]
    cutoff_status = analysis[f"median_{role}_status"]
    observed = median(points)
    tolerance = curve.get("validation", {}).get("median_tolerance_month", 1.0)
    difference = round(observed - expected, 3) if observed is not None and expected is not None else None
    if expected is not None:
        status = "within_tolerance" if difference is not None and abs(difference) <= tolerance else "review"
    elif cutoff_status == "not_reached":
        status = "within_tolerance" if observed is None else "review"
    else:
        status = "no_reported_median"
    landmarks = []
    for item in curve.get("landmarks", []):
        measured = step_at(points, item["month"])
        delta = round(measured - item["survival"], 3) if measured is not None else None
        quality = "outside_curve" if delta is None else ("within_tolerance" if abs(delta) <= curve["error_pp"] else "review")
        landmarks.append({"month": item["month"], "curve": measured, "reported": item["survival"],
                          "delta_pp": delta, "status": quality})
    return {"curve_id": curve["id"], "analysis_id": curve["analysis_id"], "arm_id": curve["arm_id"],
            "source_id": curve["source_id"], "reported_median": expected, "curve_median": observed,
            "delta_months": difference, "median_status": status, "median_tolerance": tolerance,
            "reported_median_status": cutoff_status, "landmarks": landmarks,
            "previous_digitization": curve.get("previous_digitization"),
            "landmark_source_id": curve.get("landmark_source_id") or curve["source_id"]}


def allocate(total, weights):
    """Integer allocation with exact event totals and deterministic ties."""
    if not total:
        return [0] * len(weights)
    scale = sum(weights)
    if scale <= 0:
        raise ValueError("原图在有事件的区间缺少可识别阶梯")
    shares = [total * w / scale for w in weights]
    assigned = [int(x) for x in shares]
    extra = total - sum(assigned)
    for i in sorted(range(len(shares)), key=lambda i: shares[i] - assigned[i], reverse=True)[:extra]:
        assigned[i] += 1
    return assigned


def fit_interval(points, jumps, left, right, survival):
    lo, hi = left["month"], right["month"]
    events = right["events"] - left["events"]
    censored = left["at_risk"] - right["at_risk"] - events
    if censored < 0:
        raise ValueError("风险集、事件与删失无法勾稽")
    observed = [(t, weight) for t, weight in jumps if lo <= t < hi]
    checks = sorted({hi, *(t for t, _ in observed), *(lo+(hi-lo)*k/10 for k in range(10))})
    best = None
    for power in (.25, .5, .75, 1., 1.5, 2., 3., 4.):
        censors = [lo + (hi-lo)*((k+.5)/censored)**power for k in range(censored)]
        weights = [weight * max(0, left["at_risk"] - bisect_right(censors,t) - events*(t-lo)/(hi-lo))
                   for t, weight in observed]
        interval = [(t,n,0) for (t,_),n in zip(observed,allocate(events,weights)) if n]
        interval += [(t,0,1) for t in censors]
        interval.sort()
        n, product, error, j = left["at_risk"], survival, 0, 0
        for month in checks:
            while j<len(interval) and interval[j][0]<=month:
                _,d,c=interval[j]
                if d:
                    product *= 1-d/n
                n-=d+c
                j+=1
            target=step_at(points,min(month,points[-1][0]))
            error+=(product-target)**2
        candidate=(error+(product-step_at(points,min(hi,points[-1][0])))**2,abs(power-1),interval,product)
        if best is None or candidate[:2]<best[:2]:
            best=candidate
    return best[2],best[3]


def reconstruct(curve, risks, expected_events):
    """Fit integer events to visible jumps, using published cumulative events by risk interval."""
    if not risks or risks[0]["month"] != 0 or risks[-1]["at_risk"] != 0 or any(r.get("events") is None for r in risks):
        raise ValueError("缺少起始、末端风险集或逐区间累计事件数")
    if risks[0]["events"] != 0 or risks[-1]["events"] != expected_events:
        raise ValueError("区间累计事件数与公布总事件数不一致")
    points = curve["points"]
    if points[0] != [0, 100] or points[-1][0] + .05 < risks[-1]["month"]:
        raise ValueError("原图时间范围不足以覆盖风险集")
    nodes = []
    estimated=100
    jumps = [(t, log(previous / max(value, .01))) for (_, previous), (t, value) in zip(points, points[1:])
             if previous > value]
    for left, right in zip(risks, risks[1:]):
        interval, estimated = fit_interval(points,jumps,left,right,estimated)
        nodes.extend(interval)
    n = risks[0]["at_risk"]
    survival = 100
    fitted = [[0, 100]]
    for t, d, c in nodes:
        if d + c > n:
            raise ValueError("近似事件时间与风险集不一致")
        if d:
            survival *= 1 - d/n
            if t == fitted[-1][0]:
                fitted[-1][1] = survival
            else:
                fitted.append([t, survival])
        n -= d + c
    fitted.append([risks[-1]["month"], survival])
    observed_median = median(points)
    fit_median = median(fitted)
    grid = sorted({t for t, _ in points} | {t for t, _ in fitted if t <= points[-1][0]})
    error = max(abs(step_at(points, month) - step_at(fitted, month)) for month in grid
                if month <= fitted[-1][0])
    return {"km": fitted, "nodes": nodes, "initial_n": risks[0]["at_risk"], "events": expected_events,
            "max_error_pp": round(error, 3), "curve_median": observed_median, "model_median": fit_median,
            "terminal_risk_month": risks[-1]["month"]}


def cox_hr(treated, control):
    """Unadjusted two-arm Breslow Cox point estimate from approximate event times."""
    times = {}
    for group, data in enumerate((control, treated)):
        for month, events, censored in data["nodes"]:
            counts = times.setdefault(month, [[0, 0], [0, 0]])
            counts[group][0] += events
            counts[group][1] += censored
    risk = [control["initial_n"], treated["initial_n"]]
    risk_sets = []
    for stats in (times[t] for t in sorted(times)):
        if stats[0][0] or stats[1][0]:
            risk_sets.append((risk[:], stats[0][0], stats[1][0]))
        risk = [n-sum(row) for n, row in zip(risk, stats)]
    beta = 0
    for _ in range(50):
        score = information = 0
        for (r0,r1),d0,d1 in risk_sets:
            p = r1 * exp(beta) / (r0 + r1 * exp(beta))
            score += d1 - (d0+d1)*p
            information += (d0+d1)*p*(1-p)
        if information <= 0:
            raise ValueError("重构风险集缺少可比较事件")
        increment = score / information
        beta += increment
        if abs(increment)<1e-9:
            return exp(beta)
    raise ValueError("重构 Cox 拟合未收敛")


def piecewise(arm, start, stop):
    events = sum(d for t,d,c in arm["nodes"] if start <= t < stop)
    exposure = sum(max(0, min(stop,t)-start)*(d+c) for t,d,c in arm["nodes"])
    return {"hazard": events / exposure if exposure else None, "events": events, "exposure": exposure}


def build_survival_checks(analyses, curves, risk_tables):
    rows = {r["id"]: r for r in analyses}
    risk = {r["curve_id"]: r["points"] for r in risk_tables}
    audits, labs = [], []
    pairs = {}
    for c in curves:
        if c["origin"] != "digitized":
            continue
        a = rows[c["analysis_id"]]
        role = "exp" if c["arm_id"].endswith("/experimental") else "ctl"
        audits.append(audit_curve(c, a, role))
        pairs.setdefault(a["id"], {})[role] = c
    for identity, pair in pairs.items():
        a = rows[identity]
        event_counts = a.get("event_count")
        if (set(pair) != {"exp","ctl"} or not isinstance(event_counts, list) or len(event_counts)!=2
                or not a.get("hr") or a.get("subgroup_id")):
            continue
        try:
            arms = [reconstruct(pair[key], risk.get(pair[key]["id"]), events)
                    for key, events in zip(("exp","ctl"),event_counts)]
        except ValueError:
            continue
        if any(r["max_error_pp"] > 4 for r in arms):
            continue
        medians = [a["median_exp"], a["median_ctl"]]
        if any(want is not None and (r["model_median"] is None or abs(r["model_median"]-want)>1)
               for r,want in zip(arms,medians)):
            continue
        try:
            model_hr = cox_hr(*arms)
        except ValueError:
            continue
        if abs(log(model_hr/a["hr"])) > .25:
            continue
        horizon = min(max((p["month"] for p in risk[c["id"]] if p["at_risk"] >= 20),default=0)
                      for c in pair.values())
        if horizon < 3:
            continue
        windows=[]
        for begin in range(0, int(horizon), 3):
            end=min(horizon,begin+3)
            exp_interval,ctl_interval=[piecewise(arm,begin,end) for arm in arms]
            rates=[exp_interval["hazard"],ctl_interval["hazard"]]
            windows.append({"start":begin,"end":end,"experimental":exp_interval,"control":ctl_interval,
                            "model_hr":rates[0]/rates[1] if all(rates) else None})
        ph=[]
        for month in range(1,int(horizon)+1):
            vals=[step_at(pair[key]["points"],month) for key in ("exp","ctl")]
            if all(x is not None and 0 < x < 100 for x in vals):
                y=[log(-log(x/100)) for x in vals]
                ph.append({"month":month,"exp":y[0],"ctl":y[1],"gap":y[0]-y[1]})
        labs.append({"analysis_id":identity,"origin":"reconstructed_pseudo_ipd","model_hr":model_hr,
                     "reported_hr":a["hr"],"reported_medians":medians, "common_horizon":horizon,
                     "intervals":windows,"ph":ph,"arms":arms,
                     "observed_rmst":[rmst(pair[k]["points"],horizon) for k in ("exp","ctl")]})
    return audits, labs
