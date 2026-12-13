// Minimal uncompressed OOXML archive. Inline strings never become cell formulas.
const bytes=s=>new TextEncoder().encode(s);
function crc32(buf){
 let c=-1;
 for(const b of buf){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}
 return (c^-1)>>>0
}
function zip(files){
 const blocks=[],directory=[];
 let offset=0,size=0;
 const words=(...a)=>new Uint8Array(a.flatMap(n=>[n&255,(n>>>8)&255]));
 for(const [path,content] of Object.entries(files)){
  const name=bytes(path),d=bytes(content),crc=crc32(d),n=d.length;
  const h=words(20,0,0,0,33,crc,crc>>>16,n,n>>>16,n,n>>>16,name.length,0);
  blocks.push(words(0x4b50,0x0403),h,name,d);
  directory.push(words(0x4b50,0x0201,20),h,words(0,0,0,0,0,offset,offset>>>16),name);
  size+=46+name.length;offset+=30+name.length+n;
 }
 const count=Object.keys(files).length;
 return new Blob([...blocks,...directory,words(0x4b50,0x0605,0,0,count,count,size,size>>>16,offset,offset>>>16,0)])
}
const xml=x=>String(x??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function workbook(rows){
 const ns='http://schemas.openxmlformats.org/',sheet=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships';
 const type='application/vnd.openxmlformats-officedocument.spreadsheetml.';
 const link=(kind,file)=>`<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${kind}" Target="${file}"/></Relationships>`;
 const keys=Object.keys(rows[0]);
 const body=[keys,...rows.map(r=>keys.map(k=>r[k]))].map((row,i)=>'<row r="'+(i+1)+'">'+row.map(x=>Number.isFinite(x)?'<c><v>'+x+'</v></c>':'<c t="inlineStr"><is><t xml:space="preserve">'+xml(x)+'</t></is></c>').join('')+'</row>').join('');
 return zip({
  '[Content_Types].xml':`<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}worksheet+xml"/></Types>`,
  '_rels/.rels':link('officeDocument','xl/workbook.xml'),
  'xl/workbook.xml':`<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="研究数据" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':link('worksheet','worksheets/sheet1.xml'),
  'xl/worksheets/sheet1.xml':`<worksheet xmlns="${sheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${keys.length}" width="22" customWidth="1"/></cols><sheetData>${body}</sheetData><autoFilter ref="A1:${String.fromCharCode(64+keys.length)}${rows.length+1}"/></worksheet>`
 })
}
