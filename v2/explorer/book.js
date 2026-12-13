// Minimal uncompressed OOXML archive. Inline strings never become cell formulas.
const bytes=s=>new TextEncoder().encode(s);
function crc32(buf){
 let c=-1;
 for(const b of buf){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}
 return (c^-1)>>>0
}
export function zip(files){
 const blocks=[],directory=[];
 let offset=0,size=0;
 const words=(...a)=>new Uint8Array(a.flatMap(n=>[n&255,(n>>>8)&255]));
 for(const [path,content] of Object.entries(files)){
  const name=bytes(path),d=typeof content==='string'?bytes(content):content,crc=crc32(d),n=d.length;
  const h=words(20,2048,0,0,33,crc,crc>>>16,n,n>>>16,n,n>>>16,name.length,0);
  blocks.push(words(0x4b50,0x0403),h,name,d);
  directory.push(words(0x4b50,0x0201,20),h,words(0,0,0,0,0,offset,offset>>>16),name);
  size+=46+name.length;offset+=30+name.length+n;
 }
 const count=Object.keys(files).length;
 return new Blob([...blocks,...directory,words(0x4b50,0x0605,0,0,count,count,size,size>>>16,offset,offset>>>16,0)])
}
const xml=x=>String(x??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const col=i=>(i>26?col(Math.floor((i-1)/26)):'')+String.fromCharCode(65+(i-1)%26);
function sheetXML(rows,ns){
 const keys=[...new Set(rows.flatMap(Object.keys))];
 const body=[keys,...rows.map(r=>keys.map(k=>r[k]))].map((row,i)=>'<row r="'+(i+1)+'">'+row.map((x,j)=>{
  const ref=' r="'+col(j+1)+(i+1)+'"';
  return Number.isFinite(x)?'<c'+ref+'><v>'+x+'</v></c>':'<c'+ref+' t="inlineStr"><is><t xml:space="preserve">'+xml(x)+'</t></is></c>'
 }).join('')+'</row>').join('');
 return '<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="'+keys.length+'" width="24" customWidth="1"/></cols><sheetData>'+body+'</sheetData><autoFilter ref="A1:'+col(keys.length)+(rows.length+1)+'"/></worksheet>'
}
export const workbook=rows=>sheets([{name:'研究数据',rows}]);
export function sheets(tabs){
 const ns='http://schemas.openxmlformats.org/',sheet=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships',type='application/vnd.openxmlformats-officedocument.spreadsheetml.';
 const wrap=s=>'<Relationships xmlns="'+ns+'package/2006/relationships">'+s+'</Relationships>';
 const relationship=(i,kind,file)=>'<Relationship Id="rId'+i+'" Type="'+rel+'/'+kind+'" Target="'+file+'"/>';
 const override=(path,kind)=>'<Override PartName="/xl/'+path+'" ContentType="'+type+kind+'+xml"/>';
 const files={'_rels/.rels':wrap(relationship(1,'officeDocument','xl/workbook.xml'))};
 let types='',names='',links='';
 tabs.forEach(({name,rows},i)=>{
  const id=i+1,path='worksheets/sheet'+id+'.xml';
  files['xl/'+path]=sheetXML(rows,sheet);
  types+=override(path,'worksheet');links+=relationship(id,'worksheet',path);
  names+='<sheet name="'+xml(name).replaceAll('"','&quot;')+'" sheetId="'+id+'" r:id="rId'+id+'"/>'
 });
 files['[Content_Types].xml']='<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+override('workbook.xml','sheet.main')+types+'</Types>';
 files['xl/workbook.xml']='<workbook xmlns="'+sheet+'" xmlns:r="'+rel+'"><sheets>'+names+'</sheets></workbook>';
 files['xl/_rels/workbook.xml.rels']=wrap(links);
 return zip(files)
}
