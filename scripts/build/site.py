"""Stage the existing static site for the GitHub Pages deployment artifact."""
from argparse import ArgumentParser
from pathlib import Path
from shutil import copy2, copytree
import json
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from build.financial_coverage import build as financial_coverage
from build.operating_coverage import build as operating_coverage
from build.dashboard import build as dashboard
from build.diagnostics import build as diagnostics
from build.ivd_views import build as ivd_views
from build.catalog import build as catalog
from research.review_status import reconcile
from innovative.publish import build as innovative_drugs
from research.trade_review import revision_batches

ROOT = Path(__file__).resolve().parents[2]


def read_standard_finance(site):
    path = site / "v2/pharmacy/public-data/financials.standard.json"
    return json.loads(path.read_text()).get("updated_at") if path.exists() else None


def build(destination):
    state = json.loads((ROOT / "v2/update-center/status.json").read_text())
    for row in state["datasets"]:
        if row.get("last_success") and row.get("data_url"):
            path = ROOT / "v2" / row["data_url"].removeprefix("../")
            if not path.is_file():
                raise ValueError(f"Published update is missing: {path}")
    destination.mkdir(exist_ok=True, parents=True)
    copy2(ROOT / "index.html", destination)
    copy2(ROOT / ".nojekyll", destination)
    copytree(ROOT / "v2", destination / "v2", dirs_exist_ok=True)
    # Keep the published resource and historical record IDs stable across imports.
    purchases = destination / "v2/medical-devices/purchases.json"
    awards = json.loads(purchases.read_text())
    for batch in sorted((ROOT / "config/procurement").glob("awards-*.json")):
        awards.extend(json.loads(batch.read_text()))
    receipts = json.loads((ROOT / "config/procurement/line-checks.json").read_text())
    scopes = json.loads((ROOT / "config/procurement/scope-checks.json").read_text())
    if receipts.keys() & scopes.keys():
        raise ValueError("Conflicting review overlays")
    receipts.update(scopes)
    def trace(name):
        return {k:v for file in sorted((ROOT/"config/procurement").glob("trace-"+name+"-*.json"))
                for k,v in json.loads(file.read_text()).items()}
    pages, links = trace('pages'), trace('links')
    for row in awards:
        receipt = links.get(row.get('sha256'))
        if receipt and not row.get('collection_method'):
            index_sha, captured = receipt
            url, section, page = pages[index_sha]
            row.update(collection_method='按设备品类检索', catalog_url=url, catalog_sha256=index_sha,
                       catalog_section=section, catalog_page=page, catalog_captured=captured,
                       catalog_notice_hash=row['sha256'])
        # Early awards predate explicit record IDs. Pin by project, lot and original hash.
        pointer = row.get('recordId') or f"legacy:{row.get('project')}|{row.get('lot')}"
        evidence = receipts.pop(pointer, None)
        if evidence:
            if row.get("sha256") != evidence["sha256"]:
                raise ValueError("Re-review revised award before applying price evidence")
            row.update(evidence)
    if receipts:
        raise ValueError("Unmatched procurement evidence")
    ids = [x["recordId"] for x in awards if x.get("recordId")]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate procurement record")
    purchases.write_text(json.dumps(awards, ensure_ascii=False, separators=(",", ":")) + "\n")
    tasks = json.loads((ROOT / "logs/review.json").read_text())["tasks"]
    finance = read_standard_finance(destination)
    for item in state['datasets']:
        if item['dataset_id'] == 'financials.standard' and finance and finance > (item.get('last_success') or ''):
            item.update(last_success=finance, chart_applied_at=finance)
    from research.disclosure_checks import reconcile_documents
    from research.evidence import policy_review
    policy_review(ROOT,tasks,state['generated_at'])
    from research.governance import review
    review(ROOT,tasks,state['generated_at'])
    reconcile_documents(ROOT,state['datasets'],tasks,state['generated_at'])
    reconcile(state["datasets"], tasks)
    from build.reliability import apply
    apply(destination, ROOT, state)
    from research.evidence import publish
    publish(ROOT,destination,state)
    from build.pipeline import build as pipeline
    (destination / "v2/update-center/status.json").write_text(json.dumps(state, ensure_ascii=False, separators=(",", ":")) + "\n")
    from research.trade_check import summarize
    batches = revision_batches(ROOT, tasks)
    summarize(ROOT,batches)
    from research.trade_integrity import inspect,protect
    integrity=inspect(ROOT)
    (destination/'v2/update-center/trade-integrity.json').write_text(json.dumps(integrity,ensure_ascii=False,sort_keys=True)+'\n')
    summary = [{**{k: v for k, v in batch.items() if k != "tasks"}, "open_tasks": len(batch["tasks"]),
                "first_period": min(t["period"] for t in batch["tasks"]),
                "last_period": max(t["period"] for t in batch["tasks"])} for batch in batches]
    (destination / "v2/update-center/trade-review.json").write_text(json.dumps(summary, ensure_ascii=False) + "\n")
    financial_coverage(ROOT,destination)
    operating_coverage(ROOT,destination)
    innovative_drugs(destination,review_tasks=tasks)
    dashboard(ROOT, destination)
    diagnostics(ROOT, destination)
    ivd_views(destination)
    catalog(destination)
    from build.feed import build as feed
    feed(ROOT,destination,tasks)
    from build.entities import build as search
    search(ROOT,destination,tasks)
    from build.companies import build as companies
    companies(destination)
    from build.events import build as events
    events(destination/'v2')
    from build.drugs import build as drug_registry
    drug_registry(destination / "v2")
    # Pages is hosted below /chart/. Avoid origin-root /favicon.ico requests.
    for page in destination.rglob('*.html'):
        markup=page.read_text()
        if page.is_relative_to(destination/'v2') and page.name=='index.html':
            depth=len(page.relative_to(destination/'v2').parts)-1
            tag=f'<script type="module" src="{"../"*depth}assets/personal.js"></script>'
            if tag not in markup and '</body>' in markup:
                markup=markup.replace('</body>',tag+'</body>')
                page.write_text(markup)
        if '<head>' in markup and 'rel="icon"' not in markup:
            icon="""<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23086e67'/%3E%3Cpath stroke='white' stroke-width='4' d='M8 24V14m8 10V6m8 18V10'/%3E%3C/svg%3E">"""
            page.write_text(markup.replace('<head>','<head>'+icon,1))


    # Fingerprint the actual artifact, including final HTML decoration.
    protect(destination,integrity)
    pipeline(ROOT,destination,state,tasks)
    (destination / "v2/update-center/status.json").write_text(json.dumps(state, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    build(parser.parse_args().destination)
