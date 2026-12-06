/**
 * CSV 导出（PRD §4.12：员工与任务列表导出）。UTF-8 BOM 保证 Excel 直接打开不乱码。
 * columns：[{ key, title, value?: (row) => any }]
 */
function esc(v) {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows, columns) {
  const head = columns.map((c) => esc(c.title)).join(',');
  const body = rows.map((r) => columns.map((c) => esc(c.value ? c.value(r) : r[c.key])).join(','));
  return [head, ...body].join('\r\n');
}

/** 在浏览器端生成并下载 CSV（mock 阶段即真实下载；接 API 后可改为服务端生成） */
export function downloadCsv(filename, rows, columns) {
  const blob = new Blob([`\uFEFF${toCsv(rows, columns)}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
