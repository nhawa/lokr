import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { TextItem, TextStyle } from 'pdfjs-dist/types/src/display/api.js';

type Run = { text: string; bold: boolean; italic: boolean };
type Line = { runs: Run[]; x: number; y: number; size: number; end: number; positioned: boolean };

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}\[\]<>#|~]/g, '\\$&');
}

function renderRun(run: Run): string {
  const match = /^(\s*)(.*?)(\s*)$/s.exec(run.text)!;
  const text = escapeMarkdown(match[2]);
  if (!text) return run.text;
  const marker = run.bold && run.italic ? '***' : run.bold ? '**' : run.italic ? '*' : '';
  return `${match[1]}${marker}${text}${marker}${match[3]}`;
}

function lineText(line: Line): string {
  return line.runs.map((run) => run.text).join('').trim();
}

function renderLine(line: Line, skip = 0): string {
  return line.runs.map((run) => {
    const removed = Math.min(skip, run.text.length);
    skip -= removed;
    return renderRun({ ...run, text: run.text.slice(removed) });
  }).join('').trim();
}

function pageLines(items: TextItem[], styles: Record<string, TextStyle>, fontNames: Map<string, string>): Line[] {
  const lines: Line[] = [];
  let current: Line | undefined;
  let breakBefore = false;
  for (const item of items) {
    const [a, b, c, d, x, y] = item.transform;
    const size = Math.hypot(c, d) || Math.hypot(a, b);
    const positioned = [a, b, c, d, x, y, size, item.width].every(Number.isFinite) && size > 0
      && item.dir === 'ltr' && Math.abs(b) <= size * 0.15 && Math.abs(c) <= size * 0.15;
    if (!item.str && !item.hasEOL) continue;
    const sameLine = current && !breakBefore && positioned && current.positioned
      && Math.abs(y - current.y) <= Math.max(size, current.size) * 0.25
      && x >= current.x - size && x <= current.end + size * 3;
    if (!sameLine && item.str) {
      current = { runs: [], x, y, size, end: x, positioned };
      lines.push(current);
    }
    if (item.str && current) {
      const style = styles[item.fontName] as (TextStyle & { fontSubstitution?: string }) | undefined;
      const font = `${fontNames.get(item.fontName) ?? ''} ${style?.fontFamily ?? ''} ${style?.fontSubstitution ?? ''}`;
      const bold = /bold|black|heavy|demi|font-weight\s*:\s*[6-9]00\b/i.test(font);
      const italic = /italic|oblique/i.test(font);
      const previous = current.runs.at(-1);
      const space = sameLine && x - current.end > size * 0.2 && previous && !/\s$/.test(previous.text) && !/^\s/.test(item.str) ? ' ' : '';
      if (previous && previous.bold === bold && previous.italic === italic) previous.text += space + item.str;
      else current.runs.push({ text: space + item.str, bold, italic });
      current.end = x + item.width;
      current.size = Math.max(current.size, size);
    }
    breakBefore = item.hasEOL;
  }
  return lines.filter((line) => lineText(line));
}

function formatPage(lines: Line[]): string {
  // Character-weighted body size avoids treating a single large title as body text.
  const sizes = new Map<number, number>();
  for (const line of lines) {
    if (line.positioned) {
      const size = Math.round(line.size * 10) / 10;
      sizes.set(size, (sizes.get(size) ?? 0) + lineText(line).length);
    }
  }
  const bodySize = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0];
  let output = '';
  let previous: Line | undefined;
  let previousWasHeading = false;
  let inList = false;
  for (const [index, line] of lines.entries()) {
    const text = lineText(line);
    const bullet = /^(?:[•‣◦▪●]|[-*+]|\d+[.)])\s+/.exec(text);
    const next = lines[index + 1];
    const boldLength = line.runs.reduce((total, run) => total + (run.bold ? run.text.trim().length : 0), 0);
    const separated = !previous || (previous.positioned && previous.y - line.y >= line.size * 1.25);
    const followedByAlignedText = next?.positioned && next.y < line.y && Math.abs(next.x - line.x) <= line.size * 2;
    const boldHeading = boldLength >= text.length * 0.8 && text.length >= 3 && text.length <= 80
      && !/[.!?:;]$/.test(text) && separated && followedByAlignedText;
    const heading = !!bodySize && line.positioned && !bullet
      && ((line.size >= bodySize * 1.25 && text.length <= 100) || boldHeading);
    const raw = bullet ? line.runs.map((run) => run.text).join('') : '';
    let rendered = renderLine(line, bullet ? raw.length - raw.trimStart().length + bullet[0].length : 0);
    if (bullet) {
      rendered = `${/^\d/.test(bullet[0]) ? bullet[0].trim() : '-'} ${rendered}`;
    }
    if (heading) rendered = `## ${rendered}`;
    const gap = previous && line.positioned && previous.positioned ? previous.y - line.y : NaN;
    const aligned = previous && Math.abs(line.x - previous.x) <= Math.max(line.size, previous.size) * 0.8;
    const listContinuation = previous && inList && line.x >= previous.x && line.x - previous.x <= line.size * 4;
    const continuation = previous && !heading && !previousWasHeading && !bullet
      && gap > 0 && gap <= Math.max(line.size, previous.size) * 1.6
      && (aligned || listContinuation) && !/[.!?:;]$/.test(lineText(previous));
    if (!output) output = rendered;
    else if (continuation) output += ` ${rendered}`;
    else if (bullet && inList) output += `\n${rendered}`;
    else output += `\n\n${rendered}`;
    if (!continuation) inList = !!bullet;
    previous = line;
    previousWasHeading = heading;
  }
  return output;
}

export async function extractStructuredPdfText(bytes: Uint8Array): Promise<string> {
  const loadingTask = getDocument({
    data: bytes.slice(), disableAutoFetch: true, disableRange: true, disableStream: true,
    isEvalSupported: false, isImageDecoderSupported: false, isOffscreenCanvasSupported: false,
    stopAtErrors: true, useWasm: false, useWorkerFetch: false, fontExtraProperties: true, disableFontFace: true,
  });
  try {
    const document = await loadingTask.promise;
    const metadata = await document.getMetadata();
    if ('EncryptFilter' in metadata.info && metadata.info.EncryptFilter) throw new Error('Encrypted PDFs are not supported');
    const pages: string[] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      // TextContent exposes generated IDs; loading the operator list resolves the
      // original font names without rendering the page or accessing a network.
      await page.getOperatorList();
      const fontNames = new Map<string, string>();
      for (const fontId of Object.keys(content.styles)) {
        if (!page.commonObjs.has(fontId)) continue;
        const font: unknown = page.commonObjs.get(fontId);
        if (font && typeof font === 'object' && 'name' in font && typeof font.name === 'string') {
          fontNames.set(fontId, font.name);
        }
      }
      pages.push(formatPage(pageLines(content.items.filter((item): item is TextItem => 'str' in item), content.styles, fontNames)));
      page.cleanup();
    }
    return pages.filter(Boolean).join('\n\n');
  } finally {
    await loadingTask.destroy();
  }
}
