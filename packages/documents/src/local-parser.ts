import { PDFParse } from 'pdf-parse';
import { SaxesParser } from 'saxes';
import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl';

import {
  MAX_DOCUMENT_BYTES,
  documentMimeTypeSchema,
  type DocumentParseOutcome,
  type LocalDocumentParser,
} from './contracts.js';
import { normalizeExtractedText } from './normalize.js';
import { PdfJsStructuralInspector, type PdfStructuralInspector } from './pdf-structural-inspector.js';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();
const pdfHeader = utf8Encoder.encode('%PDF-');
const docxHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
const docxMainDocumentPath = 'word/document.xml';
const docxRelationshipsPath = 'word/_rels/document.xml.rels';
const maxDocxEntries = 64;
const maxDocxUncompressedBytes = 32 * 1024 * 1024;
const maxDocxCompressionRatio = 20;
const maxDocxXmlBytes = 5 * 1024 * 1024;

type PdfTextExtractor = (bytes: Uint8Array) => Promise<string>;
type DocxTextExtractor = (bytes: Uint8Array) => Promise<string>;

export type LocalDocumentExtractors = Readonly<{
  pdf?: PdfTextExtractor | null;
  docx?: DocxTextExtractor | null;
}>;

export type LocalDocumentParserOptions = Readonly<{
  pdfInspector?: PdfStructuralInspector | null;
}>;

function hasPrefix(bytes: Uint8Array, prefix: Uint8Array): boolean {
  return bytes.byteLength >= prefix.byteLength && prefix.every(function matches(byte, index) {
    return bytes[index] === byte;
  });
}

function isSafeDocxPath(fileName: string): boolean {
  return !fileName.startsWith('/')
    && !fileName.includes('\\')
    && !fileName.split('/').includes('..');
}

function isArchiveEntry(entry: Entry): boolean {
  return entry.fileName.endsWith('/');
}

function hasUnsafeDocxEntry(entry: Entry): boolean {
  return !isSafeDocxPath(entry.fileName)
    || (entry.externalFileAttributes & 0o170000) === 0o120000;
}

function exceedsDocxLimits(entry: Entry): boolean {
  if (entry.uncompressedSize > maxDocxUncompressedBytes) return true;
  if (entry.compressedSize === 0) return entry.uncompressedSize > 0;
  return entry.uncompressedSize / entry.compressedSize > maxDocxCompressionRatio;
}

async function readZipEntry(zip: ZipFile, entry: Entry): Promise<Uint8Array> {
  const stream = await zip.openReadStreamPromise(entry);
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  for await (const chunk of stream) {
    const bytes = typeof chunk === 'string' ? utf8Encoder.encode(chunk) : new Uint8Array(chunk);
    totalBytes += bytes.byteLength;
    if (totalBytes > maxDocxXmlBytes) throw new Error('DOCX XML exceeds limit');
    chunks.push(bytes);
  }

  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function containsExternalRelationship(xml: string): boolean {
  return /<Relationship\b[^>]*\bTargetMode\s*=\s*["']External["']/i.test(xml);
}

function extractDocxText(xml: string): string {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DOCX XML declarations are not allowed');

  const paragraphs: string[] = [];
  let paragraphText = '';
  let textDepth = 0;
  let inParagraph = false;
  const parser = new SaxesParser({ xmlns: false, position: false });

  parser.on('error', function onError(error): void {
    throw error;
  });
  parser.on('opentag', function onOpenTag(tag): void {
    switch (tag.name) {
      case 'w:p':
        if (inParagraph) throw new Error('Nested DOCX paragraph');
        inParagraph = true;
        paragraphText = '';
        break;
      case 'w:t':
        if (inParagraph) textDepth += 1;
        break;
      case 'w:tab':
        if (inParagraph) paragraphText += '\t';
        break;
      case 'w:br':
      case 'w:cr':
        if (inParagraph) paragraphText += '\n';
        break;
    }
  });
  parser.on('text', function onText(text): void {
    if (textDepth > 0) paragraphText += text;
  });
  parser.on('closetag', function onCloseTag(tag): void {
    switch (tag.name) {
      case 'w:t':
        textDepth = Math.max(0, textDepth - 1);
        break;
      case 'w:p':
        if (!inParagraph) throw new Error('Unmatched DOCX paragraph');
        paragraphs.push(paragraphText);
        inParagraph = false;
        paragraphText = '';
        break;
    }
  });
  parser.write(xml).close();

  if (inParagraph || textDepth !== 0) throw new Error('Incomplete DOCX XML');
  return paragraphs.join('\n\n');
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const parser = new PDFParse({
    data: bytes,
    disableAutoFetch: true,
    disableRange: true,
    disableStream: true,
    isEvalSupported: false,
    isImageDecoderSupported: false,
    isOffscreenCanvasSupported: false,
    stopAtErrors: true,
    useWasm: false,
    useWorkerFetch: false,
  });

  try {
    const info = await parser.getInfo();
    if (info.info?.EncryptFilter) throw new Error('Encrypted PDFs are not supported');
    const text = await parser.getText();
    return text.pages.map(function pageText(page) { return page.text; }).join('\n\n');
  } finally {
    await parser.destroy();
  }
}

async function extractDocxTextFromArchive(bytes: Uint8Array): Promise<string> {
  const zip = await fromBufferPromise(Buffer.from(bytes), {
    decodeStrings: true,
    validateEntrySizes: true,
    strictFileNames: true,
  });
  const entries = new Map<string, Entry>();
  let totalUncompressedBytes = 0;

  try {
    for await (const entry of zip.eachEntry()) {
      if (hasUnsafeDocxEntry(entry) || exceedsDocxLimits(entry)) throw new Error('Unsafe DOCX archive');
      if (isArchiveEntry(entry)) continue;
      if (entries.size >= maxDocxEntries || entries.has(entry.fileName)) throw new Error('Unsafe DOCX archive');

      totalUncompressedBytes += entry.uncompressedSize;
      if (totalUncompressedBytes > maxDocxUncompressedBytes) throw new Error('DOCX archive exceeds limit');
      entries.set(entry.fileName, entry);
    }

    const mainDocument = entries.get(docxMainDocumentPath);
    if (!mainDocument || !entries.has('[Content_Types].xml')) throw new Error('Incomplete DOCX archive');

    const relationshipEntry = entries.get(docxRelationshipsPath);
    if (relationshipEntry) {
      const relationships = utf8Decoder.decode(await readZipEntry(zip, relationshipEntry));
      if (containsExternalRelationship(relationships)) throw new Error('External DOCX relationship');
    }

    return extractDocxText(utf8Decoder.decode(await readZipEntry(zip, mainDocument)));
  } finally {
    zip.close();
  }
}

/**
 * Extracts PDF and DOCX text entirely in-process after validating MIME type,
 * signature, archive limits, and document structure. Parser failures are not
 * exposed to callers.
 */
export class SafeLocalDocumentParser implements LocalDocumentParser {
  private readonly pdfInspector: PdfStructuralInspector | null;

  constructor(
    private readonly extractors: LocalDocumentExtractors = {},
    options: LocalDocumentParserOptions = {},
  ) {
    this.pdfInspector = options.pdfInspector === undefined ? new PdfJsStructuralInspector() : options.pdfInspector;
  }

  async parse(input: Readonly<{ mimeType: string; bytes: Uint8Array }>): Promise<DocumentParseOutcome> {
    const mimeType = documentMimeTypeSchema.safeParse(input.mimeType);
    if (!mimeType.success || input.bytes.byteLength > MAX_DOCUMENT_BYTES) {
      return { ok: false, failure: 'unsupported_document' };
    }

    const extractor = this.extractorFor(mimeType.data, input.bytes);
    if (!extractor) return { ok: false, failure: 'unsupported_document' };

    try {
      if (mimeType.data === 'application/pdf') {
        if (!this.pdfInspector) return { ok: false, failure: 'unsupported_document' };
        await this.pdfInspector.inspect(input.bytes);
      }
      return { ok: true, result: normalizeExtractedText(await extractor(input.bytes)) };
    } catch {
      return { ok: false, failure: 'unreadable_document' };
    }
  }

  private extractorFor(mimeType: string, bytes: Uint8Array): PdfTextExtractor | DocxTextExtractor | undefined {
    if (mimeType === 'application/pdf' && hasPrefix(bytes, pdfHeader)) {
      return this.extractors.pdf === undefined ? extractPdfText : this.extractors.pdf ?? undefined;
    }
    if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && hasPrefix(bytes, docxHeader)) {
      return this.extractors.docx === undefined ? extractDocxTextFromArchive : this.extractors.docx ?? undefined;
    }
    return undefined;
  }
}

export class PlainTextDocumentParser implements LocalDocumentParser {
  async parse(input: Readonly<{ mimeType: string; bytes: Uint8Array }>): Promise<DocumentParseOutcome> {
    if (input.mimeType !== 'text/plain' || input.bytes.byteLength > MAX_DOCUMENT_BYTES) {
      return { ok: false, failure: 'unsupported_document' };
    }

    try {
      return { ok: true, result: normalizeExtractedText(utf8Decoder.decode(input.bytes)) };
    } catch {
      return { ok: false, failure: 'unreadable_document' };
    }
  }
}
