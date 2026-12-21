import { describe, expect, it } from 'vitest';
import { buildPdfReport, type PdfReportData } from '../src/ui/pdf';

const SAMPLE_DATA: PdfReportData = {
  dateLabel: '21 dic 2026',
  verdictKicker: 'Te conviene mantener tu dinero',
  verdictTitle: '"Mixto 60/40" proyecta 8.266,97 € más',
  verdictSubtitle: 'Estimación histórica neta, no garantizada (con volatilidad y riesgo).',
  verdictWinsAmort: false,
  mortgageTypeBadge: 'Variable (2,40 % + 0,85 %)',
  inputs: [
    { label: 'Capital pendiente', value: '155.000,00 €' },
    { label: 'Tipo efectivo (TIN)', value: '3,25 %' },
    { label: 'Plazo restante', value: '20 años' },
    { label: 'Cuota mensual actual', value: '879,15 €/mes' },
    { label: 'Dinero a simular', value: '20.000,00 €' },
    { label: 'Comisión amort.', value: '0,00 %' },
  ],
  termCard: {
    title: 'Reducir plazo',
    big: '16.232,25 €',
    rows: [
      { label: 'Intereses ahorrados', value: '16.232,25 €' },
      { label: 'Comisión', value: '0,00 €' },
      { label: 'Nuevo plazo', value: '16a 7m' },
      { label: 'Fin estimado', value: 'jul 2043' },
    ],
  },
  paymentCard: {
    title: 'Reducir cuota',
    big: '7.225,40 €',
    rows: [
      { label: 'Nueva cuota', value: '765,71 €/mes' },
      { label: 'Alivio mensual', value: '-113,44 €/mes' },
      { label: 'Intereses ahorrados', value: '7.225,40 €' },
      { label: 'Fin estimado', value: 'dic 2046' },
    ],
  },
  altCard: {
    title: 'Mixto 60/40',
    big: '24.499,21 €',
    slices: [
      { label: 'Remunerada', value: '+5.903,66 €' },
      { label: 'Renta variable', value: '+18.595,56 €' },
    ],
    rows: [
      { label: 'Capital', value: '20.000,00 €' },
      { label: 'Ganancia bruta', value: '30.245,94 €' },
      { label: 'Impuestos est.', value: '5.746,73 €' },
      { label: 'Saldo final neto', value: '44.499,21 €' },
      { label: 'Rent. neta', value: '4,08 %' },
    ],
  },
  insurances: {
    totalLabel: '-127,88 €/año',
    totalIsPositive: false,
    rows: [
      {
        name: 'Seguro de Vida',
        bankAnnual: '300,00 €',
        externalAnnual: '120,00 €',
        netSaving: '-57,41 €/año',
        isPositive: false,
      },
      {
        name: 'Seguro de Hogar',
        bankAnnual: '350,00 €',
        externalAnnual: '180,00 €',
        netSaving: '-67,41 €/año',
        isPositive: false,
      },
    ],
  },
  noticeTitle: 'Aviso fiscal y de riesgo',
  noticeBody: 'La renta variable conlleva riesgo de pérdida y las cuentas remuneradas tributan en Hacienda.',
};

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]!);
  return out;
}

describe('Client-side PDF report generator', () => {
  it('produces a structurally valid PDF 1.4 with exact xref offsets and Spanish WinAnsi encoding', () => {
    const bytes = buildPdfReport(SAMPLE_DATA);
    const text = bytesToLatin1(bytes);

    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Encoding /WinAnsiEncoding');
    // Euro sign in WinAnsi is octal \200
    expect(text).toContain('\\200');
    // Verify Spanish accents encoded cleanly as WinAnsi octal escapes (á = \341, ó = \363)
    expect(text).toContain('\\341');
    expect(text).toContain('\\363');
    // Verify startxref points directly to "xref\n"
    const match = text.match(/startxref\n(\d+)\n%%EOF/);
    expect(match).not.toBeNull();
    const xrefPos = Number(match![1]);
    expect(text.slice(xrefPos, xrefPos + 5)).toBe('xref\n');
  });

  it('embeds optional JPEG chart XObject cleanly with valid xref offset', () => {
    // Minimal synthetic JPEG marker payload for structural PDF verification
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const bytes = buildPdfReport({
      ...SAMPLE_DATA,
      chartJpeg: { bytes: fakeJpeg, width: 640, height: 320 },
    });
    const text = bytesToLatin1(bytes);

    expect(text).toContain('/XObject << /Im1 7 0 R >>');
    expect(text).toContain('/Subtype /Image');
    expect(text).toContain('/Filter /DCTDecode');
    expect(text).toContain('/Im1 Do');
    const match = text.match(/startxref\n(\d+)\n%%EOF/);
    expect(match).not.toBeNull();
    const xrefPos = Number(match![1]);
    expect(text.slice(xrefPos, xrefPos + 5)).toBe('xref\n');
  });
});
