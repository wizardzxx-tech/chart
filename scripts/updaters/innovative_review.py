"""Queue new mechanisms and evidence versions without exposing unreviewed candidates."""
from datetime import date,timedelta
import json
from urllib.parse import urlencode
from bs4 import BeautifulSoup

from innovative.model import alias_index, digest, read
from innovative.registry import CT_API, normalize, pages, params
from innovative.sales import LILLY
from updaters.http import SourceUnavailable
from research.checks import unit


def collect(spec,http,start,end):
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
