"""Read-only projections. A series key includes basis and disclosure scope."""
from build.disclosures import research_companies
import csv,json,re,hashlib
from pathlib import Path
from collections import defaultdict
from build.catalog import finite,delta,period_date
ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(p.read_bytes())
def write(p,x):
 p.parent.mkdir(exist_ok=True,parents=True)
 p.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')
def csvrows(p):
 with p.open(encoding='utf-8-sig') as f:
  yield from list(csv.reader(f))[1:]
def key(s):return hashlib.sha256(s.encode()).hexdigest()[:10]
def extend(cat,v,dash):
 companies=research_companies(read(ROOT/'config/company_registry.json')['companies'])
 by={r['ticker'].split('.')[0]:r for r in companies}
 names={r['name']:r['ticker'].split('.')[0] for r in companies}
 def points(a):return dict(zip(['p','v','source','quality'],a))
 extra=defaultdict(dict);spec={}
 def add(c,id,zh,en,u,scope,basis,p,value,src,form='',geo='披露范围',kind='flow',status='Reported',product='',note='',topic=None):
  if c not in by or value in ('',None) or not src:return
  topic=topic or by[c]['topics'][0]
  k=(topic,c,id,basis,scope)
  meta=(zh,en,u,form,geo,kind,status,product)
  if id=='op' and basis=='Q':
   status='Calculated';form='同年累计 − 上期累计，第一季度取原表'
   meta=(zh,en,u,form,geo,kind,status,product)
  assert k not in spec or spec[k]==meta,k
  spec[k]=meta
  x=points((p,float(value),src,' · '.join(filter(None,[status,form,note]))))
  x['tier']=1 if any(z in src for z in ('cninfo.com.cn/finalpage','sse.com.cn/')) else 3
  assert p not in extra[k] or extra[k][p]['v']==x['v'],(k,p)
  extra[k][p]=x
 proof=read(ROOT/'config/driver-evidence.json')
 for c,id,zh,en,u,scope,b,geo,kind,doc,page,values in proof['metrics']:
  for y,x in values.items():
   add(c,id,zh,en,u,scope,b,str(y)+b,x,proof['sources'][doc]['url']+'#page='+str(page),geo=geo,kind=kind,product=zh,topic='medical-devices' if c in ('300760','688271') else None)
 raw={(c,id,b,p):r for (t,c,id,b,s),g in extra.items() for p,r in g.items()}
 fin=read(v/'pharmacy/public-data/financials.standard.json')['records']
 for (c,id,b,p),r in raw.items():
  if id=='pbt':
   z=raw[c,'interest',b,p]
   add(c,'ebit','EBIT（计算）','EBIT','元','公司合并报表 · 中国准则',b,p,round(z['v']+r['v'],2),r['source'],'利润总额 + 利息费用，未剔除非经常损益',status='Calculated',note=z['source'],topic='medical-devices')
  if id=='op':
   rev=next((x for x in fin if x['ticker']==by[c]['ticker'] and x['period']==period_date(p).isoformat() and x['currency']=='CNY'),None)
   if rev and (rev.get('revenue') or 0)>0:
    add(c,'op_margin','营业利润率','Operating margin','%','公司合并报表 · 中国准则',b,p,r['v']/rev['revenue']*100,r['source'],'营业利润 ÷ 同期合并收入 × 100',status='Calculated',note=rev['filing'].get('document_url') or rev['source'],topic='medical-devices')
  if id.endswith('_sale_units'):
   line=id.split('_')[0];sales=raw.get((c,line+'_sales',b,p))
   if sales and r['v']>0:add(c,line+'_asp',line.upper()+' 单台收入代理','Revenue per unit sold','万元／台','同年销售设备收入与销量，收入确认时点可能不同',b,p,sales['v']/r['v'],sales['source'],'同业务线设备销售收入（万元）÷ 销售量（台）',status='Proxy',note=r['source'],product=line)
 for c,sources in proof.get('operating_profit_ytd',{}).items():
  scope='公司合并报表 · 中国准则 · 合并利润表'
  reports={x['period']:x for x in fin if x['ticker']==by[c]['ticker']}
  for y in [2025,2026]:
   prior=0
   previous=''
   for i,(doc,page,current,last) in enumerate(sources,1):
    src=proof['sources'][doc]['url']+('#page='+str(page) if page else '')
    cumulative=last if y==2025 else current
    p=str(y)+'Q'+str(i)
    r=reports.get(period_date(p).isoformat())
    single=round(cumulative-prior,2)
    add(c,'op_ytd','营业利润','Operating profit','元',scope,'YTD',p,cumulative,src,note='合并利润表 · 营业利润')
    add(c,'op','营业利润','Operating profit','元',scope,'Q',p,single,src,'同年累计 − 上期累计' if i>1 else '一季度原表',status='Calculated' if i>1 else 'Reported',note=previous)
    if r and (r.get('quarter',{}).get('revenue') or 0)>0:
     rev=r['quarter']['revenue']
     add(c,'op_margin','营业利润率','Operating margin','%',scope,'Q',p,100*single/rev,src,'单季营业利润 ÷ 单季营业收入 × 100',status='Calculated',note=previous+' '+r['source'])
    prior=cumulative
    previous=src
 for topic in ['pharmacy','blood-products','ophthalmology','vaccines']:
  for a in csvrows(v/topic/'working-capital-inputs.csv'):
   c,p=a[1:3]
   if not re.fullmatch(r'20\d\dQ[1-4]',p) or c not in by or not a[19]:continue
   src=a[19]+('#page='+a[21] if a[21].isdigit() and '#' not in a[19] else '')
   for i,id,zh,en in [(14,'revenue','营业收入','Revenue'),(15,'cost','营业成本','Cost of sales')]:
    # A separate documentary series: no stitching with provider history.
    for b,q,j in [('YTD',p,i),('Q',p,i+2),('FY' if p[-1]=='4' else 'H1',p[:4]+('FY' if p[-1]=='4' else 'H1'),i)]:
     if b=='Q' and int(p[:4])>=2024:continue
     if b not in ('YTD','Q') and p[-1] not in '24':continue
     if b=='YTD' and int(p[:4])>=2024:continue
     add(c,'archive_'+id,zh,en,'元','公司合并报表 · 专题原件历史，独立于标准底表',b,q,a[j],src,'本年累计 − 前一季同年累计，Q1 取本期' if b=='Q' else '',status='Calculated' if b=='Q' else 'Reported',note='专题 working-capital-inputs.csv '+p+' '+str(a[23:]))
 for a in csvrows(v/'pharmacy/store-efficiency.csv'):
  for j,id,zh in [(12,'open','新开'),(13,'close','关闭'),(14,'acquire','并购')]:
   add(a[1],'stores_'+id,'直营'+zh+'门店','Direct stores '+id,'家','公司门店网络 · 滚动十二个月','TTM',a[2],a[j],a[15].split(' | ')[0],'过去四季披露数合计',status='Calculated',note=a[15])
 data=read(v/'pharmacy/retail-research.json')
 for c,p,s,n,avg,_,_,refs,nums in data['efficiency']:
  if not refs or not s or not n or not avg:continue
  urls=[data['sources'][i][1] for i in refs]
  for id,title,en,u,value,formula in [('sales','零售收入','Retail sales','元',s,'滚动四季零售收入'),('avg','平均直营店','Average direct stores','家',n,'五个连续季末门店数按 1:2:2:2:1 加权 ÷ 8'),('unit','单店年收入','Sales per store','万元／店',avg,'零售收入 ÷ 平均直营店 ÷ 10000')]:
   add(c,'retail_'+id,title,en,u,'零售业务 · 直营网络 · 滚动十二个月','TTM',p,value,urls[0],formula,status='Calculated' if id!='unit' else 'Proxy',kind='average' if id=='avg' else 'flow',note=' | '.join(urls)+' '+str(nums))
 for c,name,p,biz,category,rev,cost,gm,y,dy,url,dt in csvrows(v/'ophthalmology/company-segments.csv'):
  if p[4:] not in ('FY','H1'):continue
  for id,zh,en,u,x in [('sales','收入','Revenue','元',rev),('cost','成本','Cost','元',cost),('margin','毛利率','Gross margin','%',gm)]:
   add(c,'eye_'+key(biz)+'_'+id,biz+zh,'Ophthalmology segment '+en,u,'财报分业务 · '+biz,p[4:],p,x,url,product=biz)
 va=read(v/'vaccines/release-doses.json')
 for r in va['records']:
  name=r['disclosure_company'];prod=r['product'];role=r['commercial_role'];b=r['period'];src=va['sources'][r['source']]
  add(names.get(name),'release_'+key(prod+role+r['unit']+r['manufacturer']),prod+' · '+role+'批签发','Vaccine lot release doses',r['unit'],'企业披露批签发，非接种量 · '+role,b,str(r['year'])+b,r['release_doses'],src['url'],product=prod,note=src['title'])
 for x in read(v/'insulin/data.json')['companies'].values():
  if x.get('annual') and x.get('focus') and x['ticker'].endswith(('.SZ','.SH')):
   zh,val=x['focus'];add(x['ticker'].split('.')[0],'insulin_segment',zh.split('年')[-1],'Biologics segment revenue','元',zh,'FY','2025FY',val,x['annual'])
 info={}
 for (topic,c,id,b,scope),series in extra.items():
  title,en,u,form,geo,kind,status,prod=spec[topic,c,id,b,scope]
  for p,r in series.items():
   prev=series.get(str(int(p[:4])-1)+p[4:],{}).get('v')
   r['change'],r['change_state']=delta(r['v'],prev,'百分点' if u=='%' else '%')
   r['change_basis']='同系列上年同期'
  serial=f'driver/{c}/{id}/{b}/{key(scope)}'
  info[serial]=[id,en,b,geo,kind,status,prod,form]
  freq={'FY':'年度','Q':'季度','H1':'半年','TTM':'季度','YTD':'季度'}[b]
  cat.add(topic,serial,title+' · '+b,freq,u,list(series.values()),scope+' · '+b,company=by[c]['name'],ticker=by[c]['ticker'],change_unit='百分点' if u=='%' else '%')
 registry(cat,v,companies,info)

def registry(cat,v,companies,info):
 matrices={r['ticker']:{} for r in companies};dictionary={}
 for topic,ids in cat.metrics.items():
  for serial,i in ids.items():
   r=cat.rows[i];t=r['ticker']
   if not t:continue
   pts=cat.series[topic][i];parts=serial.split('/');family=parts[0]
   form='';geo='披露范围';kind='flow';status='Reported';prod=''
   if serial in info:
    id,en,b,geo,kind,status,prod,form=info[serial]
   else:
    id=parts[-1];b=r['frequency']
    if family=='fin':
     id=parts[3];b={'reported':'YTD','quarter':'Q','ttm':'TTM','native':r['frequency']}[parts[2]]
     if id in ('ar','ap','inventory'):kind='stock';b='期末'
     if b in ('Q','TTM') or id in ['gross_margin','ccc','dso','dpo','dio']:
      status='Calculated'
      form={'gross_margin':'(收入 − 成本) ÷ 收入 × 100','ccc':'DSO + DIO − DPO','dso':'平均贸易应收 × 期间天数 ÷ 收入','dpo':'平均贸易应付 × 期间天数 ÷ 成本','dio':'平均存货 × 期间天数 ÷ 成本'}.get(id,'连续四季合计' if b=='TTM' else '同年累计差分，Q1 取本期')
    if family=='operating':
     id=parts[3];b={'annual':'FY','half':'H1','9m':'9M','quarter':'Q','point':'期末'}[parts[4]]
     if b=='期末' or id.startswith('icl_ar_') or 'total_' in id or 'menu' in id:kind='stock'
     if id in ('mac_lab_signed_net','mac_lab_delivered_net'):
      status='Calculated';form='相邻季末累计差额（同一公司）'
     if id in ('ivd_new_domestic','ivd_new_overseas','ivd_sales_overseas') and b=='Q' or id=='ivd_auto_new' and t=='688575.SH' and b=='Q':
      status='Calculated';form='同年相邻两期累计差，装机与销量分列'
     if id=='yhl_global_new':
      status='Calculated';form='同季境内新增装机 + 境外新增装机'
     if id.endswith(('_stock_change','_unexplained')):
      status='Calculated';form='本期新增 − 期末累计净变动（原因待核）' if id.endswith('_unexplained') else '期末累计 − 期初累计'
     if all(p.get('evidence',{}).get('origin')=='Calculated' for p in pts):
      status='Calculated';form='公式与输入见逐期明细'
     if id=='icl_filing_fcf':status='Calculated';form='经营现金流 − 资本支出'
    if family=='stores':id='stores_'+('all' if len(parts)==2 else id);kind='stock';b='期末'
    if family=='plasma':
     b='FY'
     if id in ('stations','active'):kind='stock'
     if id in ('revenue','profit'):
      status='Proxy';form='(血制品收入 − 可识别进口收入'+(' − 相应成本' if id=='profit' else '')+') ÷ 上年采浆量 ÷ 10000，非实际投浆口径'
     id='plasma_'+id
    if family=='network':id='eye_'+parts[2];kind='stock'
    if family=='eyes' and id=='hospitals':kind='stock'
    if 'domestic' in id or 'mainland' in id:geo='境内'
    if 'overseas' in id or 'foreign' in id or 'international' in id:geo='境外'
    if 'global' in id:geo='全球'
    en=id.replace('_',' ').replace('icl','ICL').replace('ivd','IVD').replace(' clia',' CLIA').replace(' ar ',' receivables ').replace('lt1','under 1 year').replace('gt1','over 1 year').replace('gt3','over 3 years')
    en={'ar':'Trade receivables','ap':'Trade payables','rd':'R&D expenses','admin':'Administrative expenses','sga':'Selling and administrative expenses','finance':'Finance or interest expense','selling':'Selling expenses','cost':'Cost of sales','net_profit':'Net profit attributable to owners','plasma_volume':'Plasma collected','plasma_revenue':'Revenue per prior year tonne collected','plasma_profit':'Gross profit per prior year tonne collected'}.get(id,en)
   if b=='YTD':kind='cumulative'
   if r['unit'] in ['天','%','万元／店','万元／吨','万元／台']:kind='ratio'
   lower=[p['p']for p in pts if re.search('≥|超|以上|下限|^>',str(p.get('qualifier') or ''))]
   approx=[p['p'] for p in pts if re.search('近|约|可达',str(p.get('qualifier') or ''))]
   estimated=[p['p'] for p in pts if '估算' in str(p.get('qualifier') or '')]
   if len(estimated)==len(pts):status='Estimated'
   grade='代理指标' if status=='Proxy' else '不可比' if status=='Estimated' or len(set(lower+approx+estimated))==len(pts) else '直接可比' if family=='fin' and id not in ('finance','sga') else '条件可比'
   metric=dict(metric=id,basis=b,measure=kind,origin=status,compare=grade)
   r.update(metric)
   dictionary[i]=dict(**metric,en=en,geo=geo,product=prod or (r['title'].replace(r['company'],'').strip(' ·') if family!='fin' else '合并'),formula=form or '按原披露口径，限定及来源见逐期明细',lower=lower,approx=approx,estimated=estimated)
   matrices[t][i]=[p['p'] for p in pts]
 # Keep scalar values in their original shards.
 write(v/'metrics/map.json',dictionary)
 write(v/'metrics/periods.json',matrices)
 # One compact read-only view for the scatterplot. Never refetch each
 # sector's entire history to resolve 7 issuers' operating margin fields.
 ticks=defaultdict(dict)
 for ident,m in dictionary.items():
  if m['basis']!='Q':continue
  entry=cat.rows[ident];ticker=entry['ticker'];name=m['metric']
  if name in ('revenue','operating_cash_flow'):ticks[ticker].setdefault(name,ident)
  if name=='op_margin':
   ticks[ticker]['op']=[[p['p'],p['v'],p['source']]for p in cat.series[entry['topic']][ident]]
 matrix=[]
 for row in read(v/'pharmacy/public-data/financials.standard.json')['records']:
  if not row.get('quarter') or row['currency']!='CNY' or row['filing']['accounting']!='中国企业会计准则':continue
  q=row['quarter'];ticker=row['ticker']
  if 'src' not in ticks[ticker]:ticks[ticker]['src']=row['source']
  matrix.append([ticker,row['period'],row.get('inventory'),row.get('ar'),q.get('revenue'),q.get('gross_margin'),q.get('operating_cash_flow'),q.get('capex'),q.get('net_profit'),q.get('dso'),row['filing'].get('document_url') or (row['source'] if row['source']!=ticks[ticker]['src'] else None)])
 write(v/'recovery/input.json',dict(tickers=ticks,values=matrix))
