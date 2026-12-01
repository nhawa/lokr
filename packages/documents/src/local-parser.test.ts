import { describe, expect, it } from 'vitest';

import { SafeLocalDocumentParser } from './local-parser.js';

describe('SafeLocalDocumentParser', () => {
  it('extracts normalized PDF text through an explicitly supplied local adapter', async () => {
    const parser = new SafeLocalDocumentParser({
      pdf: async function extractPdf(): Promise<string> { return 'Cafe\u0301\r\n\r\n\r\nExperience'; },
    }, {
      pdfInspector: { inspect: async function inspect(): Promise<void> {} },
    });

    await expect(parser.parse({ mimeType: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) })).resolves.toEqual({
      ok: true,
      result: { text: 'Café\n\nExperience', truncated: false, byteLength: 17 },
    });
  });

  it('allows production adapters to disable an unsafe format', async () => {
    const parser = new SafeLocalDocumentParser({ pdf: null });

    await expect(parser.parse({ mimeType: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) })).resolves.toEqual({
      ok: false,
      failure: 'unsupported_document',
    });
  });

  it('extracts DOCX text through an explicitly supplied local adapter', async () => {
    const parser = new SafeLocalDocumentParser({
      docx: async function extractDocx(): Promise<string> { return 'CV text'; },
    });

    await expect(parser.parse({
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    })).resolves.toMatchObject({ ok: true, result: { text: 'CV text' } });
  });

  it('fails closed when the signature is invalid', async () => {
    const parser = new SafeLocalDocumentParser({ pdf: async function extractPdf(): Promise<string> { return 'text'; } }, {
      pdfInspector: { inspect: async function inspect(): Promise<void> {} },
    });

    await expect(parser.parse({ mimeType: 'application/pdf', bytes: new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c]) })).resolves.toEqual({
      ok: false,
      failure: 'unsupported_document',
    });
  });

  it('rejects malformed PDFs without exposing parser errors', async () => {
    const parser = new SafeLocalDocumentParser();

    await expect(parser.parse({ mimeType: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) })).resolves.toEqual({
      ok: false,
      failure: 'unreadable_document',
    });
  });

  it('does not expose parser errors', async () => {
    const parser = new SafeLocalDocumentParser({
      pdf: async function extractPdf(): Promise<string> { throw new Error('untrusted parser detail'); },
    }, {
      pdfInspector: { inspect: async function inspect(): Promise<void> {} },
    });

    await expect(parser.parse({ mimeType: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) })).resolves.toEqual({
      ok: false,
      failure: 'unreadable_document',
    });
  });

  it('fails closed when PDF structural inspection rejects the document', async () => {
    const parser = new SafeLocalDocumentParser({
      pdf: async function extractPdf(): Promise<string> { return 'text'; },
    }, {
      pdfInspector: { inspect: async function inspect(): Promise<void> { throw new Error('unsafe PDF'); } },
    });

    await expect(parser.parse({ mimeType: 'application/pdf', bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) })).resolves.toEqual({
      ok: false,
      failure: 'unreadable_document',
    });
  });

  it('rejects unrecognized media types', async () => {
    const parser = new SafeLocalDocumentParser();

    await expect(parser.parse({ mimeType: 'text/plain', bytes: new Uint8Array() })).resolves.toEqual({
      ok: false,
      failure: 'unsupported_document',
    });
  });
});
