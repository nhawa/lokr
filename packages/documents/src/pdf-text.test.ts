import { describe, expect, it } from 'vitest';

import { SafeLocalDocumentParser } from './local-parser.js';

const encoder = new TextEncoder();

function syntheticPdf(pages: string[][]): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${6 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>',
  ];
  for (const [index, lines] of pages.entries()) {
    const stream = lines.join('\n');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${7 + index * 2} 0 R >>`,
      `<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}\nendstream`,
    );
  }
  const header = '%PDF-1.4\n';
  let offset = encoder.encode(header).length;
  const offsets: number[] = [];
  const body = objects.map((object, index) => {
    const value = `${index + 1} 0 obj\n${object}\nendobj\n`;
    offsets.push(offset);
    offset += encoder.encode(value).length;
    return value;
  }).join('');
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((value) => `${String(value).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF`;
  return encoder.encode(header + body + xref);
}

function text(x: number, y: number, size: number, value: string, font = 'F1'): string {
  return `BT /${font} ${size} Tf ${x} ${y} Td (${value}) Tj ET`;
}

async function parse(pages: string[][]): Promise<string> {
  const result = await new SafeLocalDocumentParser().parse({ mimeType: 'application/pdf', bytes: syntheticPdf(pages) });
  if (!result.ok) throw new Error(`Synthetic PDF failed: ${result.failure}`);
  return result.result.text;
}

describe('structured PDF extraction', () => {
  it('recognizes a larger heading and joins wrapped paragraphs without losing text', async () => {
    const result = await parse([[
      text(40, 750, 18, 'Experience'),
      text(40, 710, 10, 'Built a reliable service for synthetic examples'),
      text(40, 698, 10, 'and maintained its documentation.'),
      text(40, 670, 10, 'A separate paragraph remains separate.'),
    ]]);
    expect(result).toBe('## Experience\n\nBuilt a reliable service for synthetic examples and maintained its documentation.\n\nA separate paragraph remains separate.');
  });

  it('detects same-size bold section labels and preserves inline font emphasis', async () => {
    const result = await parse([[
      text(40, 750, 10, 'Introduction ends.'),
      text(40, 720, 10, 'Projects', 'F2'),
      text(40, 705, 10, 'Synthetic work continues.'),
      text(40, 675, 10, 'Important detail.', 'F2'),
      text(40, 645, 10, 'A careful note.', 'F3'),
    ]]);
    expect(result).toBe('Introduction ends.\n\n## **Projects**\n\nSynthetic work continues.\n\n**Important detail.**\n\n*A careful note.*');
  });

  it('joins indented bullet continuations while keeping consecutive items', async () => {
    const result = await parse([[
      text(40, 750, 10, '- Built an accessible interface'),
      text(52, 738, 10, 'for synthetic users.'),
      text(40, 720, 10, '- Wrote documentation.'),
    ]]);
    expect(result).toBe('- Built an accessible interface for synthetic users.\n- Wrote documentation.');
  });

  it('keeps page boundaries and source order', async () => {
    const result = await parse([
      [text(40, 700, 10, 'First page ends here')],
      [text(40, 750, 10, 'Second page starts here')],
    ]);
    expect(result).toBe('First page ends here\n\nSecond page starts here');
  });

  it('falls back to separate text blocks when positions do not support joining', async () => {
    const result = await parse([[
      text(40, 700, 10, 'First source line'),
      text(300, 688, 10, 'Unrelated column'),
      text(40, 740, 10, 'Later source line'),
    ]]);
    expect(result).toBe('First source line\n\nUnrelated column\n\nLater source line');
  });

  it('escapes literal Markdown syntax rather than inventing formatting', async () => {
    const result = await parse([[text(40, 700, 10, 'C++ [tools] and *literal* markers')]]);
    expect(result).toBe('C++ \\[tools\\] and \\*literal\\* markers');
  });
});