/**
 * Zero-dependency client-side PDF 1.4 report generator.
 * Produces a crisp A4 summary report strictly in memory without external CDNs,
 * servers, or third-party packages. Supports Spanish characters and the € sign
 * via WinAnsiEncoding.
 */

export interface PdfKeyValue {
  label: string;
  value: string;
}

export interface PdfInsuranceRow {
  name: string;
  bankAnnual: string;
  externalAnnual: string;
  netSaving: string;
  isPositive: boolean;
}

export interface PdfReportData {
  dateLabel: string;
  verdictKicker: string;
  verdictTitle: string;
  verdictSubtitle: string;
  verdictWinsAmort: boolean;
  mortgageTypeBadge: string;
  inputs: PdfKeyValue[];
  termCard: { title: string; big: string; rows: PdfKeyValue[] };
  paymentCard: { title: string; big: string; rows: PdfKeyValue[] };
  altCard: { title: string; big: string; slices?: PdfKeyValue[]; rows: PdfKeyValue[] };
  deductionNote?: string;
  insurances?: {
    totalLabel: string;
    totalIsPositive: boolean;
    rows: PdfInsuranceRow[];
  };
  noticeTitle: string;
  noticeBody: string;
  chartJpeg?: {
    bytes: Uint8Array;
    width: number;
    height: number;
  };
}

// Subset of Unicode -> WinAnsi (CP1252) byte mapping for Spanish & European symbols.
const WINANSI_MAP: Record<number, number> = {
  0x20ac: 0x80, // €
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x2022: 0x95, // •
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2026: 0x85, // …
  0x2212: 0x2d, // − -> ASCII hyphen-minus
  0x00a0: 0x20, // NBSP -> space
  0x202f: 0x20, // narrow NBSP -> space
};

function toWinAnsiLiteral(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let byte = 0x3f; // '?'
    if (code >= 0x20 && code <= 0x7e) {
      byte = code;
    } else if (code in WINANSI_MAP) {
      byte = WINANSI_MAP[code]!;
    } else if (code >= 0xa0 && code <= 0xff) {
      byte = code;
    } else if (code === 0x09 || code === 0x0a || code === 0x0d) {
      byte = 0x20;
    }

    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      out += '\\' + String.fromCharCode(byte);
    } else if (byte >= 0x20 && byte <= 0x7e) {
      out += String.fromCharCode(byte);
    } else {
      out += '\\' + byte.toString(8).padStart(3, '0');
    }
  }
  return `(${out})`;
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function num(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

function asciiBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    out[i] = s.charCodeAt(i) & 0xff;
  }
  return out;
}

/**
 * Draw a filled rounded rectangle path in PDF content stream coordinates.
 */
function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const k = 0.5522847498 * r;
  return [
    `${num(x + r)} ${num(y)} m`,
    `${num(x + w - r)} ${num(y)} l`,
    `${num(x + w - r + k)} ${num(y)} ${num(x + w)} ${num(y + r - k)} ${num(x + w)} ${num(y + r)} c`,
    `${num(x + w)} ${num(y + h - r)} l`,
    `${num(x + w)} ${num(y + h - r + k)} ${num(x + w - r + k)} ${num(y + h)} ${num(x + w - r)} ${num(y + h)} c`,
    `${num(x + r)} ${num(y + h)} l`,
    `${num(x + r - k)} ${num(y + h)} ${num(x)} ${num(y + h - r + k)} ${num(x)} ${num(y + h - r)} c`,
    `${num(x)} ${num(y + r)} l`,
    `${num(x)} ${num(y + r - k)} ${num(x + r - k)} ${num(y)} ${num(x + r)} ${num(y)} c`,
  ].join('\n');
}

function drawText(
  cmds: string[],
  font: 'F1' | 'F2',
  size: number,
  x: number,
  y: number,
  colorRgb: string,
  text: string,
): void {
  cmds.push(`q ${colorRgb} rg BT /${font} ${num(size)} Tf 1 0 0 1 ${num(x)} ${num(y)} Tm ${toWinAnsiLiteral(text)} Tj ET Q`);
}

function approxTextWidth(text: string, size: number, bold: boolean): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if ('ilI.,:;!| '.includes(ch)) units += 0.30;
    else if ('mwMW€'.includes(ch)) units += 0.78;
    else if (ch >= 'A' && ch <= 'Z') units += 0.66;
    else units += 0.54;
  }
  return units * size * (bold ? 1.05 : 1.0);
}

function drawRightText(
  cmds: string[],
  font: 'F1' | 'F2',
  size: number,
  rightX: number,
  y: number,
  colorRgb: string,
  text: string,
): void {
  const w = approxTextWidth(text, size, font === 'F2');
  drawText(cmds, font, size, Math.max(36, rightX - w), y, colorRgb, text);
}

/**
 * Build a valid single-page A4 PDF binary with embedded fonts & optional JPEG chart.
 */
export function buildPdfReport(data: PdfReportData): Uint8Array {
  const W = 595.28;
  const H = 841.89;
  const M = 36;
  const CW = W - M * 2;
  const cmds: string[] = [];

  // Subtle tinted A4 page background
  cmds.push(`0.965 0.976 0.992 rg 0 0 ${num(W)} ${num(H)} re f`);

  // Header
  let curY = H - 36;
  drawText(cmds, 'F2', 20, M, curY - 16, '0.067 0.094 0.153', 'ProfitPath');
  drawText(cmds, 'F1', 9.5, M, curY - 30, '0.322 0.365 0.439', 'Resumen personalizado de simulacion hipotecaria');
  drawRightText(cmds, 'F1', 9, W - M, curY - 16, '0.447 0.494 0.569', data.dateLabel);
  if (data.mortgageTypeBadge) {
    drawRightText(cmds, 'F2', 8.5, W - M, curY - 30, '0.345 0.337 0.839', data.mortgageTypeBadge);
  }
  curY -= 44;

  // Thin divider
  cmds.push(`0.85 0.88 0.92 RG 0.7 w ${M} ${num(curY)} m ${W - M} ${num(curY)} l S`);
  curY -= 14;

  // Verdict Hero Card
  const verdictLines = wrapText(data.verdictTitle, 52).slice(0, 2);
  const vSubLines = wrapText(data.verdictSubtitle, 78).slice(0, 2);
  const vH = 30 + verdictLines.length * 17 + vSubLines.length * 12 + 12;
  const vBg = data.verdictWinsAmort ? '0.89 0.97 0.91' : '0.91 0.91 0.99';
  const vStroke = data.verdictWinsAmort ? '0.20 0.78 0.35' : '0.345 0.337 0.839';
  const vAccent = data.verdictWinsAmort ? '0.118 0.659 0.275' : '0.345 0.337 0.839';

  cmds.push(`q ${vBg} rg ${vStroke} RG 1 w ${roundedRectPath(M, curY - vH, CW, vH, 12)} B Q`);
  drawText(cmds, 'F2', 8, M + 16, curY - 18, vAccent, data.verdictKicker.toUpperCase());
  let vy = curY - 35;
  for (const line of verdictLines) {
    drawText(cmds, 'F2', 14.5, M + 16, vy, '0.067 0.094 0.153', line);
    vy -= 17;
  }
  vy += 2;
  for (const line of vSubLines) {
    drawText(cmds, 'F1', 9.2, M + 16, vy, '0.322 0.365 0.439', line);
    vy -= 12;
  }
  curY -= vH + 14;

  // Inputs Summary Card (2 columns)
  const half = Math.ceil(data.inputs.length / 2);
  const inRows = Math.max(1, half);
  const inH = 28 + inRows * 16 + 10;
  cmds.push(`q 1 1 1 rg 0.87 0.90 0.94 RG 0.7 w ${roundedRectPath(M, curY - inH, CW, inH, 10)} B Q`);
  drawText(cmds, 'F2', 10, M + 14, curY - 18, '0.067 0.094 0.153', 'Datos de tu simulacion');
  const colW = (CW - 44) / 2;
  data.inputs.forEach((item, idx) => {
    const col = idx < half ? 0 : 1;
    const row = idx < half ? idx : idx - half;
    const x0 = M + 14 + col * (colW + 16);
    const y0 = curY - 36 - row * 16;
    drawText(cmds, 'F1', 8.8, x0, y0, '0.39 0.44 0.52', item.label);
    drawRightText(cmds, 'F2', 8.8, x0 + colW, y0, '0.067 0.094 0.153', item.value);
  });
  curY -= inH + 14;

  // 3-Way Strategy Comparison Cards
  const cards = [
    { data: data.termCard, accent: '0.118 0.659 0.275', bg: '0.90 0.98 0.92', win: data.verdictWinsAmort },
    { data: data.paymentCard, accent: '0.00 0.478 1.00', bg: '0.90 0.95 1.00', win: false },
    { data: data.altCard, accent: '0.345 0.337 0.839', bg: '0.92 0.92 1.00', win: !data.verdictWinsAmort },
  ];
  const gap = 10;
  const cardW = (CW - gap * 2) / 3;
  const maxCardRows = Math.max(
    ...cards.map((c) => c.data.rows.length + ((c.data as { slices?: PdfKeyValue[] }).slices?.length ?? 0)),
  );
  const cH = 62 + maxCardRows * 14.5 + 10;

  cards.forEach((c, i) => {
    const cx = M + i * (cardW + gap);
    const borderRgb = c.win ? c.accent : '0.86 0.89 0.93';
    const lw = c.win ? '1.3' : '0.7';
    cmds.push(`q 1 1 1 rg ${borderRgb} RG ${lw} w ${roundedRectPath(cx, curY - cH, cardW, cH, 10)} B Q`);
    // Pill badge
    cmds.push(`q ${c.bg} rg ${roundedRectPath(cx + 10, curY - 24, Math.min(cardW - 20, 118), 15, 7)} f Q`);
    drawText(cmds, 'F2', 8, cx + 16, curY - 19.5, c.accent, c.data.title);
    drawText(cmds, 'F2', 14, cx + 10, curY - 43, '0.067 0.094 0.153', c.data.big);
    cmds.push(`0.90 0.92 0.95 RG 0.5 w ${num(cx + 10)} ${num(curY - 51)} m ${num(cx + cardW - 10)} ${num(curY - 51)} l S`);

    let ry = curY - 65;
    const slices = (c.data as { slices?: PdfKeyValue[] }).slices;
    if (slices && slices.length > 0) {
      for (const s of slices) {
        drawText(cmds, 'F1', 7.8, cx + 10, ry, '0.345 0.337 0.839', s.label);
        drawRightText(cmds, 'F2', 7.8, cx + cardW - 10, ry, '0.067 0.094 0.153', s.value);
        ry -= 13.5;
      }
      ry -= 2;
    }
    for (const r of c.data.rows) {
      drawText(cmds, 'F1', 7.8, cx + 10, ry, '0.40 0.45 0.53', r.label);
      drawRightText(cmds, 'F2', 7.8, cx + cardW - 10, ry, '0.067 0.094 0.153', r.value);
      ry -= 14.5;
    }
  });
  curY -= cH + 10;

  if (data.deductionNote) {
    drawText(cmds, 'F1', 8, M + 4, curY - 4, '0.32 0.37 0.45', data.deductionNote);
    curY -= 14;
  } else {
    curY -= 4;
  }

  // Optional embedded cumulative chart (JPEG XObject /Im1)
  const hasChart = Boolean(data.chartJpeg && data.chartJpeg.bytes.byteLength > 0);
  if (hasChart && data.chartJpeg) {
    const reserveBelow = (data.insurances && data.insurances.rows.length > 0 ? 78 + data.insurances.rows.length * 16 : 0) + 102;
    const maxChartH = Math.max(120, Math.min(205, curY - reserveBelow));
    const aspect = data.chartJpeg.width / Math.max(1, data.chartJpeg.height);
    let imgW = CW - 28;
    let imgH = imgW / aspect;
    if (imgH > maxChartH - 30) {
      imgH = maxChartH - 30;
      imgW = imgH * aspect;
    }
    const boxH = imgH + 34;
    cmds.push(`q 1 1 1 rg 0.87 0.90 0.94 RG 0.7 w ${roundedRectPath(M, curY - boxH, CW, boxH, 10)} B Q`);
    drawText(cmds, 'F2', 10, M + 14, curY - 18, '0.067 0.094 0.153', 'Amortizar frente a tu alternativa (acumulado)');
    const ix = M + (CW - imgW) / 2;
    const iy = curY - boxH + 10;
    cmds.push(`q ${num(imgW)} 0 0 ${num(imgH)} ${num(ix)} ${num(iy)} cm /Im1 Do Q`);
    curY -= boxH + 12;
  }

  // Optional Linked Insurances Block
  if (data.insurances && data.insurances.rows.length > 0) {
    const maxRows = Math.min(data.insurances.rows.length, 6);
    const insH = 34 + maxRows * 16 + 10;
    cmds.push(`q 1 1 1 rg 0.87 0.90 0.94 RG 0.7 w ${roundedRectPath(M, curY - insH, CW, insH, 10)} B Q`);
    drawText(cmds, 'F2', 10, M + 14, curY - 18, '0.067 0.094 0.153', 'Seguros vinculados activos');
    drawRightText(
      cmds,
      'F2',
      9.5,
      W - M - 14,
      curY - 18,
      data.insurances.totalIsPositive ? '0.118 0.659 0.275' : '0.84 0.23 0.19',
      data.insurances.totalLabel,
    );
    let iy = curY - 36;
    for (let i = 0; i < maxRows; i++) {
      const row = data.insurances.rows[i]!;
      drawText(cmds, 'F1', 8.5, M + 14, iy, '0.15 0.19 0.27', row.name);
      drawText(cmds, 'F1', 8, M + 215, iy, '0.42 0.47 0.55', `Banco: ${row.bankAnnual}`);
      drawText(cmds, 'F1', 8, M + 325, iy, '0.42 0.47 0.55', `Ext.: ${row.externalAnnual}`);
      drawRightText(
        cmds,
        'F2',
        8.5,
        W - M - 14,
        iy,
        row.isPositive ? '0.118 0.659 0.275' : '0.84 0.23 0.19',
        row.netSaving,
      );
      iy -= 16;
    }
    curY -= insH + 12;
  }

  // Contextual Tax / Risk Notice near bottom
  const nLines = wrapText(`${data.noticeTitle}: ${data.noticeBody}`, 95).slice(0, 3);
  const noticeH = 14 + nLines.length * 11.5 + 4;
  const noticeY = Math.max(58 + noticeH, curY);
  cmds.push(`q 0.99 0.96 0.89 rg 0.94 0.80 0.53 RG 0.7 w ${roundedRectPath(M, noticeY - noticeH, CW, noticeH, 8)} B Q`);
  let ny = noticeY - 14;
  for (const line of nLines) {
    drawText(cmds, 'F1', 8, M + 12, ny, '0.42 0.30 0.10', line);
    ny -= 11.5;
  }

  // Concise MIT & Legal Footer
  drawText(
    cmds,
    'F1',
    7.8,
    M,
    34,
    '0.44 0.49 0.57',
    'ProfitPath · Licencia MIT · Simulacion orientativa (no constituye asesoramiento financiero ni fiscal).',
  );
  drawText(
    cmds,
    'F1',
    7.4,
    M,
    22,
    '0.50 0.55 0.62',
    'La renta variable conlleva riesgo de perdida. Los intereses de cuentas remuneradas deben declararse anualmente a Hacienda.',
  );

  const streamContent = asciiBytes(cmds.join('\n'));

  // Build PDF objects with exact byte offsets
  const objects: Uint8Array[] = [];
  const addObj = (body: Uint8Array): number => {
    objects.push(body);
    return objects.length; // 1-based object number
  };

  // Obj 1: Catalog
  const catalogId = addObj(asciiBytes('<< /Type /Catalog /Pages 2 0 R >>'));
  // Obj 2: Pages
  addObj(asciiBytes('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  // Obj 3: Page (Resources populated below)
  const resourcesXObj = hasChart ? ' /XObject << /Im1 7 0 R >>' : '';
  addObj(
    asciiBytes(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >>${resourcesXObj} >> /Contents 6 0 R >>`,
    ),
  );
  // Obj 4: Helvetica Regular (WinAnsiEncoding)
  addObj(
    asciiBytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
  );
  // Obj 5: Helvetica Bold (WinAnsiEncoding)
  addObj(
    asciiBytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),
  );
  // Obj 6: Page Content Stream
  addObj(
    concatBytes([
      asciiBytes(`<< /Length ${streamContent.byteLength} >>\nstream\n`),
      streamContent,
      asciiBytes('\nendstream'),
    ]),
  );
  // Obj 7: Optional JPEG Image XObject
  if (hasChart && data.chartJpeg) {
    const img = data.chartJpeg;
    addObj(
      concatBytes([
        asciiBytes(
          `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.byteLength} >>\nstream\n`,
        ),
        img.bytes,
        asciiBytes('\nendstream'),
      ]),
    );
  }

  // Assemble binary with exact xref byte offsets
  const parts: Uint8Array[] = [];
  let cursor = 0;
  const push = (bytes: Uint8Array) => {
    parts.push(bytes);
    cursor += bytes.byteLength;
  };

  push(asciiBytes('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n'));
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(cursor);
    push(asciiBytes(`${i + 1} 0 obj\n`));
    push(objects[i]!);
    push(asciiBytes('\nendobj\n'));
  }

  const xrefOffset = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  push(asciiBytes(xref));

  return concatBytes(parts);
}

/**
 * Snapshot a chart canvas onto a solid white background as JPEG bytes for PDF embedding.
 */
export function captureCanvasAsJpeg(
  canvas: HTMLCanvasElement | null,
): { bytes: Uint8Array; width: number; height: number } | undefined {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return undefined;
  try {
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const ctx = tmp.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tmp.width, tmp.height);
    ctx.drawImage(canvas, 0, 0);
    const dataUrl = tmp.toDataURL('image/jpeg', 0.9);
    const b64 = dataUrl.split(',')[1];
    if (!b64) return undefined;
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, width: tmp.width, height: tmp.height };
  } catch {
    return undefined;
  }
}

export function downloadPdfReport(data: PdfReportData, filename: string): void {
  const bytes = buildPdfReport(data);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
