// CSV parser/formatter that handles quoted fields, CRLF and BOM.
// Keeps every original column so exports preserve the source file.
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function parseCsv(text) {
  let t = String(text || '');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1); // BOM

  const rows = [];
  let row = [];
  let val = '';
  let inQuotes = false;

  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQuotes) {
      if (c === '"') {
        if (t[i + 1] === '"') { val += '"'; i++; }
        else inQuotes = false;
      } else val += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(val); val = '';
    } else if (c === '\n') {
      row.push(val); val = '';
      rows.push(row); row = [];
    } else if (c !== '\r') {
      val += c;
    }
  }
  if (val.length || row.length) { row.push(val); rows.push(row); }

  const clean = rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
  if (!clean.length) return { headers: ['email'], rows: [], emailIdx: 0, hasHeader: false };

  const first = clean[0];
  const firstHasEmail = first.some((c) => EMAIL_RE.test(String(c).trim()));
  const looksLikeHeader =
    !firstHasEmail &&
    first.some((c) => /e-?mail|address|user|domain|name|status|country|source|date/i.test(String(c)));

  let headers;
  let dataRows;
  if (looksLikeHeader) {
    headers = first.map((h, i) => (String(h).trim() || `col${i + 1}`));
    dataRows = clean.slice(1);
  } else {
    headers = first.map((_, i) => `col${i + 1}`);
    dataRows = clean;
  }

  // Normalise ragged rows to header width
  const width = headers.length;
  dataRows = dataRows.map((r) => {
    if (r.length === width) return r;
    const out = r.slice(0, width);
    while (out.length < width) out.push('');
    return out;
  });

  // Detect email column: header name first, otherwise scan sample rows
  let emailIdx = headers.findIndex((h) => /e-?mail/i.test(h));
  if (emailIdx === -1) {
    const counts = new Array(width).fill(0);
    const sample = dataRows.slice(0, 200);
    for (const r of sample) {
      r.forEach((cell, i) => { if (EMAIL_RE.test(String(cell).trim())) counts[i]++; });
    }
    const best = counts.indexOf(Math.max(...counts));
    emailIdx = counts[best] > 0 ? best : 0;
  }

  return { headers, rows: dataRows, emailIdx, hasHeader: looksLikeHeader };
}

function esc(cell) {
  const s = String(cell ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers, rows) {
  const lines = [headers.map(esc).join(',')];
  for (const r of rows) lines.push(r.map(esc).join(','));
  return lines.join('\r\n');
}

export function downloadText(filename, content, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob(['\ufeff' + content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export { EMAIL_RE };
