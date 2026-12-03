import { describe, expect, it } from 'vitest';

import { PdfJsStructuralInspector } from './pdf-structural-inspector.js';

const encoder = new TextEncoder();

function createPdf(objects: string[]): Uint8Array {
  const header = '%PDF-1.4\n';
  const body = objects.map(function objectBody(value, index) {
    return `${index + 1} 0 obj\n${value}\nendobj\n`;
  });
  const offsets: number[] = [];
  let position = encoder.encode(header).byteLength;

  for (const object of body) {
    offsets.push(position);
    position += encoder.encode(object).byteLength;
  }

  const xrefPosition = position;
  const xref = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.map(function offset(value) { return `${value.toString().padStart(10, '0')} 00000 n \n`; }),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPosition}\n%%EOF`,
  ].join('');

  return encoder.encode(header + body.join('') + xref);
}

const safePdf = createPdf([
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',
  '<< /Length 0 >>\nstream\n\nendstream',
]);

const javascriptPdf = createPdf([
  '<< /Type /Catalog /Pages 2 0 R /OpenAction 5 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',
  '<< /Length 0 >>\nstream\n\nendstream',
  '<< /S /JavaScript /JS (app.alert\\(1\\)) >>',
]);

const launchPdf = createPdf([
  '<< /Type /Catalog /Pages 2 0 R /OpenAction 5 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',
  '<< /Length 0 >>\nstream\n\nendstream',
  '<< /S /Launch /F (unsafe) >>',
]);

const attachmentPdf = createPdf([
  '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(attachment) 5 0 R] >> >> >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',
  '<< /Length 0 >>\nstream\n\nendstream',
  '<< /Type /Filespec /F (attachment.txt) /EF << /F 6 0 R >> >>',
  '<< /Type /EmbeddedFile /Length 0 >>\nstream\n\nendstream',
]);

function pdfWithLink(uri: string): Uint8Array {
  return createPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Annots [5 0 R] >>',
    '<< /Length 0 >>\nstream\n\nendstream',
    `<< /Type /Annot /Subtype /Link /Rect [0 0 100 20] /A << /S /URI /URI (${uri}) >> >>`,
  ]);
}

describe('PdfJsStructuralInspector', () => {
  it('accepts a structurally safe PDF', async () => {
    await expect(new PdfJsStructuralInspector().inspect(safePdf)).resolves.toBeUndefined();
  });

  it.each(['https://example.invalid/profile', 'mailto:person@example.invalid'])('accepts a PDF with a normal %s link without following it', async (uri) => {
    await expect(new PdfJsStructuralInspector().inspect(pdfWithLink(uri))).resolves.toBeUndefined();
  });

  it('rejects a PDF with a disallowed link scheme', async () => {
    await expect(new PdfJsStructuralInspector().inspect(pdfWithLink('file:///etc/passwd'))).rejects.toThrow();
  });

  it.each([
    ['JavaScript action', javascriptPdf],
    ['launch action', launchPdf],
    ['embedded attachment', attachmentPdf],
  ])('rejects a PDF with a %s', async (_name, pdf) => {
    await expect(new PdfJsStructuralInspector().inspect(pdf)).rejects.toThrow();
  });

  it('rejects malformed PDFs', async () => {
    await expect(new PdfJsStructuralInspector().inspect(encoder.encode('%PDF-1.7\nbroken'))).rejects.toThrow();
  });
});
