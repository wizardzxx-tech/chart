import {download} from '../../assets/research-export.js';

export function hrBackground(hr){
  if(!Number.isFinite(hr)||hr<=0||hr===1)return '#ffffff';
  const strength=Math.min(1,Math.abs(Math.log(hr))/Math.log(3));
  const base=hr<1?[189,218,241]:[247,212,169];
  return `rgb(${base.map(x=>Math.round(255-(255-x)*strength)).join(',')})`;
}

const xml=value=>String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[<>&"']/g,c=>
  ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'})[c]);
const header='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const sheetNS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNS='http://schemas.openxmlformats.org/package/2006/relationships';

function crc32(data){
  let crc=-1;
  for(const byte of data){
    crc^=byte;
    for(let i=0;i<8;i++)crc=(crc>>>1)^(0xedb88320&-(crc&1));
  }
  return (crc^-1)>>>0;
}
function record(length,signature,fields16,fields32){
  const bytes=new Uint8Array(length),view=new DataView(bytes.buffer);
  view.setUint32(0,signature,true);
  for(const [offset,value] of fields16)view.setUint16(offset,value,true);
  for(const [offset,value] of fields32)view.setUint32(offset,value,true);
  return bytes;
}

function zipStore(files){
  const encode=new TextEncoder();
  const blocks=[],directory=[];
  let offset=0,centralSize=0;
  for(const [path,content] of Object.entries(files)){
    const name=encode.encode(path),data=encode.encode(header+content),checksum=crc32(data);
    const local=record(30,0x04034b50,[[4,20],[12,33],[26,name.length]],[[14,checksum],[18,data.length],[22,data.length]]);
    const entry=record(46,0x02014b50,[[4,20],[6,20],[14,33],[28,name.length]],[[16,checksum],[20,data.length],[24,data.length],[42,offset]]);
    blocks.push(local,name,data);directory.push(entry,name);
    offset+=local.length+name.length+data.length;
    centralSize+=entry.length+name.length;
  }
  const count=Object.keys(files).length;
  const end=record(22,0x06054b50,[[8,count],[10,count]],[[12,centralSize],[16,offset]]);
  return new Blob([...blocks,...directory,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

function excelColumn(index){
  let label='';
  for(let number=index+1;number;number=Math.floor((number-1)/26))label=String.fromCharCode(65+(number-1)%26)+label;
  return label;
}
function worksheet(rows,widths){
  return `<worksheet xmlns="${sheetNS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((width,i)=>`<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((row,i)=>
    `<row r="${i+1}" ht="${Math.min(100,Math.max(20,...row.map(v=>String(v??'').split('\n').length*16)))}" customHeight="1">${row.map((value,j)=>{
      if(value==null)return '';
      const ref=excelColumn(j)+(i+1), style=i<2?2:1;
      return typeof value==='number'&&Number.isFinite(value)?`<c r="${ref}" s="${style}"><v>${value}</v></c>`:
        `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join('')}</row>`).join('')}</sheetData></worksheet>`;
}

export function exportReadoutWorkbook(filename,title,labels,numericHeaders,groups){
  const types='http://schemas.openxmlformats.org/package/2006/content-types';
  const prefix='application/vnd.openxmlformats-officedocument.spreadsheetml';
  const workbook=zipStore({
    '[Content_Types].xml':`<Types xmlns="${types}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${prefix}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${prefix}.styles+xml"/>${[1,2].map(i=>`<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${prefix}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels':`<Relationships xmlns="${packageNS}"><Relationship Id="rId1" Type="${relNS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':`<workbook xmlns="${sheetNS}" xmlns:r="${relNS}"><sheets><sheet name="报告表" sheetId="1" r:id="rId1"/><sheet name="数值与来源" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${packageNS}">${[1,2].map(i=>`<Relationship Id="rId${i}" Type="${relNS}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId3" Type="${relNS}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml':`<styleSheet xmlns="${sheetNS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8F2EF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml':worksheet([[title],['归组',...labels],...groups.flatMap(g=>g.rows.map(r=>[g.label,...r.values]))],[38,34,16,23,29,45,13,18,30,18,30,19]),
    'xl/worksheets/sheet2.xml':worksheet([[title],numericHeaders,...groups.flatMap(g=>g.rows.map(r=>r.details))],numericHeaders.map(label=>label.includes('来源')?48:20))
  });
  download(filename+'.xlsx',workbook,workbook.type);
}

function wrapped(context,text,width){
  return String(text??'').split('\n').flatMap(paragraph=>{
    const tokens=paragraph.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\s]+|\s+/gu)||[];
    const lines=[];let line='';
    for(const token of tokens){
      if(line&&context.measureText(line+token).width>width){lines.push(line.trimEnd());line=token.trimStart();}
      else line+=token;
    }
    return [...lines,line.trimEnd()];
  });
}

export function exportReadoutImage(filename,title,labels,groups){
  const widths=[180,133,145,175,257,84,112,141,112,141,143];
  const width=widths.reduce((a,b)=>a+b,0)+44,scale=2,lineHeight=19,pad=9,left=22;
  const font='14px system-ui, "PingFang SC", sans-serif';
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  ctx.font=font;
  const measure=values=>values.map((v,i)=>wrapped(ctx,v,widths[i]-pad*2));
  const entries=groups.map(g=>({label:g.label,rows:g.rows.map(r=>({...r,lines:measure(r.values)}))}));
  const rowHeight=lines=>Math.max(36,...lines.map(x=>x.length*lineHeight+pad*2));
  const h=116+entries.reduce((sum,g)=>sum+32+g.rows.reduce((total,r)=>total+rowHeight(r.lines),0),0);
  canvas.width=width*scale;canvas.height=h*scale;
  ctx.scale(scale,scale);ctx.fillStyle='#ffffff';ctx.fillRect(0,0,width,h);
  ctx.font='600 24px system-ui, "PingFang SC", sans-serif';ctx.fillStyle='#142f3b';ctx.fillText(title,left,39);
  ctx.font=font;ctx.fillStyle='#536b75';ctx.fillText('HR 颜色按距 1 的距离编码。中位数为实验组／对照组，NR 为未达到，— 为未披露。',left,64);
  ctx.textBaseline='top';
  let y=82;
  function row(lines,height,bg,hrs=[]){
    let x=left;
    for(const [i,w] of widths.entries()){
      ctx.fillStyle=i===7&&hrs[0]!=null?hrBackground(hrs[0]):i===9&&hrs[1]!=null?hrBackground(hrs[1]):bg;
      ctx.fillRect(x,y,w,height);ctx.fillStyle='#142f3b';
      for(const [j,text] of lines[i].entries())ctx.fillText(text,x+pad,y+pad+j*lineHeight,w-pad*2);
      x+=w;
    }
    ctx.fillStyle='#e2eae8';ctx.fillRect(left,y+height-1,width-left*2,1);y+=height;
  }
  row(measure(labels),34,'#edf4f2');
  for(const entry of entries){
    ctx.fillStyle='#f0f5f4';ctx.fillRect(left,y,width-left*2,32);
    ctx.fillStyle='#305752';ctx.fillText(entry.label,left+pad,y+8);y+=32;
    for(const r of entry.rows)row(r.lines,rowHeight(r.lines),'#ffffff',r.hrs);
  }
  canvas.toBlob(blob=>{if(blob)download(filename+'.png',blob,'image/png');},'image/png');
}
