"""Queue new mechanisms and evidence versions without exposing unreviewed candidates."""
from datetime import date,timedelta
import json
from urllib.parse import urlencode
from xml.etree import ElementTree
from bs4 import BeautifulSoup

from innovative.model import alias_index, digest, read
from innovative.registry import (CT_API, ALZHEIMER_CONDITIONS, IMMUNOLOGY_CONDITIONS,
                                 ONCOLOGY_CONDITIONS, alzheimer_watch, indication, normalize, pages, params, terms, watch_conditions)
from innovative.sales import LILLY
from updaters.http import SourceUnavailable


def clinical_notices(http,start,end,topic="oncology"):
    since=max(start,(date.fromisoformat(end)-timedelta(days=28)).isoformat())
    if topic=="alzheimers":
        conditions=ALZHEIMER_CONDITIONS
        scope=[m for m in read("molecules") if alzheimer_watch(m)]
    elif topic=="immunology":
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
            if topic=="alzheimers":
                watched=alzheimer_watch(m)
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
                    if topic=="alzheimers":
                        indicators="阿尔茨海默病原始结果；核对终点、分期、访视、ARIA 和分析人群" if has_results else "阿尔茨海默病新登记，核对分期及试验角色"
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


_DISEASES = ("myasthenia gravis", "IgA nephropathy", "lupus nephritis",
             "systemic sclerosis", "inflammatory myopathy", "systemic lupus erythematosus")
_MECHANISMS = ("FcRn", "atacicept", "sibeprenlimab", "telitacicept", "iptacopan",
               "CAR-T", "teclistamab", "mosunetuzumab")
_NCBI = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
_REVIEWS = {"review", "systematic review", "meta-analysis"}


def literature_query(term_format):
    def section(terms):
        return "(" + " OR ".join(term_format.format(term) for term in terms) + ")"
    return section(_DISEASES) + " AND " + section(_MECHANISMS)


def literature_notice(pmid, title, publication_day, types, abstract):
    title = " ".join(BeautifulSoup(title, "html.parser").stripped_strings)
    abstract = " ".join(" ".join(BeautifulSoup(abstract, "html.parser").stripped_strings).split())
    fingerprint = [title, abstract, sorted(x.casefold() for x in types)]
    return {
        "title": title, "published": publication_day, "period": publication_day,
        "url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
        "indicators": "自免论文或更正候选。核实研究版本、分析人群、终点定义及队列重叠；审批前不写入研究表。",
        "dataset_checksum": digest(json.dumps(fingerprint, ensure_ascii=False).encode()),
    }


def europe_pmc_publications(http, url, start, end):
    notices = {}
    cursor, seen, received = "*", set(), 0
    query = literature_query('TITLE_ABS:"{}"') + f" AND FIRST_PDATE:[{start} TO {end}] AND SRC:MED"
    while cursor:
        if cursor in seen or len(seen) >= 25:
            raise ValueError("Immunology literature paging incomplete")
        seen.add(cursor)
        response = json.loads(http.get(url, params={
            "query": query, "resultType": "core", "format": "json", "pageSize": 20, "cursorMark": cursor
        }))
        papers = response["resultList"]["result"]
        received += len(papers)
        for paper in papers:
            pmid = paper.get("pmid")
            day = paper.get("firstPublicationDate")
            types = paper.get("pubTypeList", {}).get("pubType", [])
            if pmid and day and start <= day <= end and not _REVIEWS.intersection(t.casefold() for t in types):
                notices[pmid] = literature_notice(pmid, paper["title"], day, types, paper.get("abstractText", ""))
        if received >= response["hitCount"]:
            break
        new_cursor = response.get("nextCursorMark")
        if not new_cursor or new_cursor == cursor or not papers:
            raise ValueError("Immunology literature cursor did not advance")
        cursor = new_cursor
    return list(notices.values())


def pubmed_publications(http, start, end):
    search = json.loads(http.get(_NCBI+"esearch.fcgi", params={
        "db": "pubmed", "term": literature_query('"{}"[Title/Abstract]'),
        "retmode": "json", "retmax": 200, "datetype": "pdat",
        "mindate": start.replace("-", "/"), "maxdate": end.replace("-", "/")
    }))["esearchresult"]
    ids = search["idlist"]
    if len(set(ids)) != int(search["count"]):
        raise ValueError("PubMed literature search response incomplete")
    notices = []
    retrieved = set()
    for i in range(0, len(ids), 40):
        batch = set(ids[i:i+40])
        document = ElementTree.fromstring(http.get(_NCBI+"efetch.fcgi", params={
            "db": "pubmed", "id": ",".join(sorted(batch)), "retmode": "xml"
        }))
        for record in document:
            cite = record.find("MedlineCitation")
            if cite is None:
                continue
            pmid = cite.findtext("PMID")
            if pmid not in batch or pmid in retrieved:
                raise ValueError("Unexpected PubMed citation")
            retrieved.add(pmid)
            article = cite.find("Article")
            if article is None:
                continue
            types = [n.text for n in article.findall("PublicationTypeList/PublicationType") if n.text]
            if _REVIEWS.intersection(t.casefold() for t in types):
                continue
            history = record.findall("PubmedData/History/PubMedPubDate")
            dates = [*article.findall("ArticleDate"), *article.findall("Journal/JournalIssue/PubDate"),
                     *(n for n in history if n.get("PubStatus") in {"epublish", "ppublish", "aheadofprint"})]
            candidates = []
            for date_node in dates:
                values = [date_node.findtext(field) for field in ("Year", "Month", "Day")]
                if all(v and v.isdecimal() for v in values):
                    candidates.append(date(*map(int,values)).isoformat())
            if not candidates or not start <= (day := min(candidates)) <= end:
                continue
            title = "".join(article.find("ArticleTitle").itertext())
            abstract = " ".join(" ".join(n.itertext()) for n in article.findall("Abstract/AbstractText"))
            notices.append(literature_notice(pmid, title, day, types, abstract))
    if retrieved != set(ids):
        raise ValueError("PubMed literature citation download incomplete")
    return notices


def immunology_publications(spec, http, start, end):
    """Discover primary papers and corrections without ingesting clinical values."""
    try:
        return {"notices": europe_pmc_publications(http, spec["source_url"], start, end)}
    except (SourceUnavailable, ValueError, KeyError) as error:
        try:
            return {"notices": pubmed_publications(http, start, end),
                    "warnings": [f"Europe PMC 有限，已用 PubMed E-utilities 完成查询 · {error}"]}
        except (SourceUnavailable, ValueError, KeyError, ElementTree.ParseError) as fallback:
            raise SourceUnavailable(f"Europe PMC · {error}; PubMed E-utilities · {fallback}") from fallback


def collect(spec,http,start,end):
    if spec["feed"] == "immunology-publications":
        since = max(start, (date.fromisoformat(end)-timedelta(days=45)).isoformat())
        return immunology_publications(spec, http, since, end)
    if spec["feed"] in {"oncology-notices","immunology-notices","alzheimers-notices"}:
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
    try:
        return lilly_workbooks(http,end)
    except SourceUnavailable as primary:
        return lilly_notices(http,start,end,str(primary))


def lilly_notices(http,start,end,primary):
    """Lilly-authored wire release. Discovery only, no automatic sales writes."""
    import re
    from calendar import monthrange
    from urllib.parse import urljoin
    base='https://www.prnewswire.com/news/eli-lilly-and-company/'
    doc=BeautifulSoup(http.get(base),'html.parser')
    pattern=r'lilly-reports-(first|second|third|fourth)-quarter-(20[0-9]{2})-financial-results'
    found={}
    for a in doc.select('a[href^="/news-releases/lilly-reports-"]'):
        m=re.search(pattern,a['href'])
        if not m:
            continue
        url=urljoin(base,a['href'])
        raw=http.get(url)
        article=BeautifulSoup(raw,'html.parser')
        title=article.select_one('h1')
        stamp=article.select_one('meta[name=date]')
        if not title or not stamp or not article.select_one('article'):
            continue
        text=' '.join(article.article.stripped_strings)
        if 'Eli Lilly and Company' not in text or 'NYSE' not in text or 'LLY' not in text:
            continue
        year=int(m[2])
        month=3*('first','second','third','fourth').index(m[1])+3
        period=date(year,month,monthrange(year,month)[1]).isoformat()
        published=date.fromisoformat(stamp['content'][:10]).isoformat()
        if not re.search(m[1]+r'.quarter '+m[2],title.get_text(),re.I) or not period<=published<=end:
            continue
        if published>=start:
            found[url]=dict(title=title.get_text(strip=True),url=url,period=period,published=published,
                indicators='礼来发布稿，仅供核实季度收入。核对 SEC 原件后人工审核。',source_document=base,
                dataset_checksum=digest(text.encode()),source_sha256=digest(raw))
    if not found:
        raise SourceUnavailable(primary+' · 备用目录未检出窗口内可核验的礼来季报')
    return {'notices':list(found.values()),'warnings':[primary+' · 采用公司发布稿，仅供审核']}


def lilly_workbooks(http,end):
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
