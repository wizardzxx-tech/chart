export function download(name, raw, mime) {
  const url = URL.createObjectURL(new Blob([raw], {type: mime}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value) {
  if (value == null) return '';
  // Spreadsheet apps interpret leading formula characters in untrusted text.
  const raw = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? "'" + value : String(value);
  return `"${raw.replaceAll('"', '""')}"`;
}

function button(title, onClick) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'control-button';
  el.textContent = title;
  el.addEventListener('click', onClick);
  return el;
}

export function csvText(rows) {
  if (!rows.length) return;
  const fields = [...new Set(rows.flatMap(Object.keys))];
  const csv = [fields, ...rows.map((row) => fields.map((field) => row[field]))].map((row) => row.map(csvCell).join(',')).join('\r\n');
  return '\ufeff' + csv + '\r\n';
}
export function exportCsv(filename,rows){
  if(rows.length)download(filename,csvText(rows),'text/csv;charset=utf-8');
}

export function downloadControl(host, filename, currentRows) {
  const control = button('下载筛选 CSV', () => exportCsv(filename,currentRows()));
  control.disabled = !currentRows().length;
  host.replaceChildren(control);
  return control;
}

export function plotControl(host, element, filename, enabled) {
  const control = button('导出图表 PNG', () => {
    if (element instanceof HTMLCanvasElement) {
      element.toBlob((blob) => {if (blob) download(filename+'.png',blob,'image/png');});
      return;
    }
    (globalThis.Plotly || globalThis.exports?.Plotly).downloadImage(element, {
      format:'png', filename, width:Math.max(800,element.clientWidth), height:Math.max(400,element.clientHeight), scale:2,
    });
  });
  control.disabled = !enabled;
  host.append(control);
  return control;
}
