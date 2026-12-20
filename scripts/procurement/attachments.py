"""Optional manual review aid, same-origin award files only. Never publish OCR output."""
from pathlib import Path
import json,re,sys,zipfile,io
from urllib.parse import urljoin,urlsplit
from xml.etree import ElementTree
from bs4 import BeautifulSoup
from procurement.backfill import Store

def extract(raw,name):
    if raw.startswith(b'%PDF-'):
        import pypdf
        pdf=pypdf.PdfReader(io.BytesIO(raw))
        if pdf.is_encrypted:raise ValueError('encrypted')
        for n,page in enumerate(pdf.pages[:100],1):yield [n,page.extract_text() or '扫描件需人工审核']
    elif raw[:2]==b'PK':
        with zipfile.ZipFile(io.BytesIO(raw))as f:
            if sum(x.file_size for x in f.infolist())>32000000:raise ValueError('size limit')
            if 'word/document.xml'in f.namelist():
                xml=ElementTree.fromstring(f.read('word/document.xml'))
                for i,p in enumerate(xml.iterfind('.//{*}p')):yield [i+1,''.join(p.itertext())]
            elif 'xl/workbook.xml'in f.namelist():
                import openpyxl
                book=openpyxl.load_workbook(io.BytesIO(raw),read_only=True,data_only=True,keep_links=False)
                for sheet in book:
                    for n,row in enumerate(sheet.iter_rows(values_only=True,max_row=5000,max_col=50),1):
                        yield [sheet.title,n,list(row)]
                book.close()
            else:raise ValueError('unsupported archive')
    else:raise ValueError('not an eligible attachment')

def run(cache,limit):
    site=Store(cache/'hf','hf')
    out=Store(cache.parent/'hf-documents','hf')
    done=set()
    for e in list(site.cache.values()):
        if not e['ok'] or e['kind']!='notice' or e['sha'] in done:continue
        done.add(e['sha'])
        doc=BeautifulSoup((site.folder/e['sha']).read_bytes(),'html.parser')
        for a in doc.select('[data-id="tab-002002004"] a[href]'):
            u=urljoin(e['url'],a['href']);name=a.get_text(strip=True)
            if not re.search('中标公示附件|报价表|主要标的',name) or not re.search(r'\.(docx|xlsx|pdf)$',name,re.I):continue
            if urlsplit(u).hostname!='ggzy.hefei.gov.cn' or 'attachGuid=' not in u:continue
            if out.failed:return
            if u not in out.cache:
                if limit<=0:return
                limit-=1
            body=out.get(u,'attachment',notice=e['url'],title=name)
            if not body:continue
            target=out.folder/(out.cache[u]['sha']+'.json')
            try:rows=list(extract(body,name))
            except Exception as error:print('manual',type(error).__name__);continue
            if rows:target.write_text(json.dumps(rows,ensure_ascii=False,default=str))

if __name__=='__main__':run(Path(sys.argv[1]),int(sys.argv[2]))
