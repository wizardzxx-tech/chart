"""Queue new mechanisms and evidence versions without exposing unreviewed candidates."""
from datetime import date,timedelta
import json
from urllib.parse import urlencode
from bs4 import BeautifulSoup

from innovative.model import alias_index, digest, read
from innovative.registry import CT_API, IMMUNOLOGY_CONDITIONS, ONCOLOGY_CONDITIONS, indication, normalize, pages, params, terms, watch_conditions
from innovative.sales import LILLY
from updaters.http import SourceUnavailable


def clinical_notices(http,start,end,topic="oncology"):
    since=max(start,(date.fromisoformat(end)-timedelta(days=28)).isoformat())
    if topic=="immunology":
        conditions=IMMUNOLOGY_CONDITIONS
        scope=[m for m in read("molecules") if m.get("watch_immunology")]
    else:
        conditions=ONCOLOGY_CONDITIONS
        scope=[m for m in read("molecules") if watch_conditions(m) and
               (m.get("watch_indications") or m["mechanism"] not in {"pd1","pdl1","ctla4"})]
    notices={}
    failures=[]
    successful=0
    for m in scope:
        try:
            watched=set(m["watch_immunology"]) if topic=="immunology" else watch_conditions(m)
            query=params(terms(m))
            query["query.cond"]=" OR ".join(conditions[k] for k in sorted(watched))
            query["query.term"]+=f" AND AREA[LastUpdatePostDate]RANGE[{since},{end}]"
            query["fields"]+=",ResultsFirstPostDate,ResultsFirstSubmitDate"
            for page in pages(http,query):
                for item in page["studies"]:
                    p=item["protocolSection"]
                    indications=indication(p.get("conditionsModule",{}).get("conditions",[]))
                    if not watched.intersection(indications):
                        continue
                    nct=p["identificationModule"]["nctId"]
                    posted=p["statusModule"].get("studyFirstPostDateStruct",{}).get("date")
                    has_results=p["statusModule"].get("resultsFirstPostDateStruct",{}).get("date")
                    if not has_results and not (posted and since<=posted<=end):
                        continue
                    endpoint=f"{CT_API}/studies/{nct}"
                    raw=http.get(endpoint)
                    record=json.loads(raw)
                    if has_results and not record.get("resultsSection"):
                        raise ValueError(f"{nct}: registry reported posted results with no results payload")
                    protocol=record["protocolSection"]
                    design=protocol.get("designModule",{})
                    phase_iii=has_results and "PHASE3" in design.get("phases",[]) and design.get("designInfo",{}).get("allocation")=="RANDOMIZED"
                    publish_day=protocol["statusModule"]["lastUpdatePostDateStruct"]["date"]
                    # Hash content relevant to independent evidence review, excluding availability timestamps.
                    partial=record.get("resultsSection") if has_results else record["protocolSection"]
                    indicators=("自免随机组应答、安全性与分析人群" if has_results else "自免新登记、药物及适应症") if topic=="immunology" else ("肿瘤组间结果、数据截止日及统计层级" if has_results else "肿瘤新登记、方案及治疗场景")
                    notices[nct]={"title":p["identificationModule"]["briefTitle"],"published":publish_day,"period":publish_day,
                        "url":endpoint,"indicators":indicators,
                        "featured_review_candidate":bool(phase_iii),f"{topic}_indications":sorted(indications),
                        "dataset_checksum":digest(json.dumps(partial,sort_keys=True).encode())}
            successful+=1
        except (SourceUnavailable,KeyError,ValueError,TypeError) as error:
            failures.append(f'{m["id"]}: {error}')
    if failures and not successful:
        raise SourceUnavailable(f"{topic} registry checks unavailable: "+"; ".join(failures))
    return {"notices":list(notices.values()),"warnings":failures}


def oncology_notices(http,start,end):
    return clinical_notices(http,start,end)


def immunology_publications(spec, http, start, end):
    """Discover relevant primary papers. Keep analysis, mechanism and prices in review."""
    notices = {}
    cursor, seen, received = "*", set(), 0
    query = (
        '(TITLE_ABS:"myasthenia gravis" OR TITLE_ABS:"IgA nephropathy" OR '
        'TITLE_ABS:"lupus nephritis" OR TITLE_ABS:"systemic sclerosis" OR '
        'TITLE_ABS:"inflammatory myopathy" OR TITLE_ABS:"systemic lupus erythematosus") '
        'AND (TITLE_ABS:FcRn OR TITLE_ABS:atacicept OR TITLE_ABS:sibeprenlimab OR '
        'TITLE_ABS:telitacicept OR TITLE_ABS:iptacopan OR TITLE_ABS:CAR-T OR '
        'TITLE_ABS:teclistamab OR TITLE_ABS:mosunetuzumab) '
        f'AND FIRST_PDATE:[{start} TO {end}] AND SRC:MED'
    )
    while cursor:
        if cursor in seen or len(seen) >= 25:
            raise ValueError("Immunology literature paging incomplete")
        seen.add(cursor)
        response = json.loads(http.get(spec["source_url"], params={
            "query": query, "resultType": "core", "format": "json", "pageSize": 20, "cursorMark": cursor
        }))
        papers = response["resultList"]["result"]
        received += len(papers)
        for paper in papers:
            pmid = paper.get("pmid")
            date_published = paper.get("firstPublicationDate")
            types = paper.get("pubTypeList", {}).get("pubType", [])
            if (not pmid or not date_published or not start <= date_published <= end
                    or any(t.casefold() in {"review", "systematic review", "meta-analysis"} for t in types)):
                continue
            material = {k: paper.get(k) for k in (
                "title", "abstractText", "doi", "firstPublicationDate", "pubTypeList", "commentCorrectionList"
            )}
            notices[pmid] = {
                "title": paper["title"], "published": date_published, "period": date_published,
                "url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
                "indicators": "自免论文或更正候选。核实研究版本、分析人群、终点定义及队列重叠；审批前不写入研究表。",
                "dataset_checksum": digest(json.dumps(material, sort_keys=True).encode()),
            }
        if received >= response["hitCount"]:
            break
        new_cursor = response.get("nextCursorMark")
        if not new_cursor or new_cursor == cursor or not papers:
            raise ValueError("Immunology literature cursor did not advance")
        cursor = new_cursor
    return {"notices": list(notices.values())}


def collect(spec,http,start,end):
    if spec["feed"] == "immunology-publications":
        since = max(start, (date.fromisoformat(end)-timedelta(days=45)).isoformat())
        return immunology_publications(spec, http, since, end)
    if spec["feed"] in {"oncology-notices","immunology-notices"}:
        return clinical_notices(http,start,end,spec["feed"].removesuffix("-notices"))
    if spec["feed"]=="new-trials":
        since=max(start,(date.fromisoformat(end)-timedelta(days=28)).isoformat())
        query=params('"GLP-1 receptor agonist" OR "amylin receptor agonist" OR "glucagon receptor agonist"')
        query["query.term"]+=f" AND AREA[StudyFirstPostDate]RANGE[{since},{end}]"
        aliases=alias_index(read("molecules"))
        notices=[]
        for pg in pages(http,query):
            for trial in pg["studies"]:
                p=trial["protocolSection"]
                nct=p["identificationModule"]["nctId"]
                if normalize(trial,aliases)[0]:
                    continue
                published=p["statusModule"].get("studyFirstPostDateStruct",{}).get("date")
                if published and since<=published<=end:
                    notices.append({"title":p["identificationModule"]["briefTitle"],"published":published,"period":published,
                        "url":f"{CT_API}/studies/{nct}","indicators":"新增分子候选、申办方及受体映射",
                        "dataset_checksum":digest(json.dumps(trial,sort_keys=True).encode())})
        return {"notices":notices}
    raw=http.get(LILLY)
    doc=BeautifulSoup(raw,"html.parser")
    entries=doc.find_all("a",string=lambda t:t and "Financial Workbook" in t.title())
    if not entries:
        raise SourceUnavailable("Lilly investor page did not expose the financial workbook catalogue")
    from urllib.parse import urljoin
    notices=[]
    for a in entries[:5]:
        url=urljoin(LILLY,a["href"])
        body=http.get(url)
        notices.append({"title":a.get_text(" ",strip=True),"url":url,"period":end,"published":end,
                        "indicators":"礼来产品季度销量、收入、地区及返点；待核对正式财报日期",
                        "dataset_checksum":digest(body)})
    return {"notices":notices}
