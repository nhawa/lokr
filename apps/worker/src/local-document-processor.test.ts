import { describe, expect, it } from 'vitest';

import { LocalDocumentProcessor } from './local-document-processor.js';

describe('LocalDocumentProcessor', () => {
  it('returns a terminal safe failure for an unsupported local document', async () => {
    const processor = new LocalDocumentProcessor(
      { open: async function open() { return { mimeType: 'application/pdf', bytes: new Uint8Array([1]) }; } },
      { parse: async function parse() { return { ok: false as const, failure: 'unsupported_document' as const }; } },
    );

    await expect(processor.process('version-1')).resolves.toEqual({ status: 'failed', failure: 'unsupported_document' });
  });

  it('does not treat missing local storage as a parse result', async () => {
    const processor = new LocalDocumentProcessor(
      { open: async function open() { return null; } },
      { parse: async function parse() { throw new Error('should not parse'); } },
    );

    await expect(processor.process('version-1')).resolves.toEqual({ status: 'unavailable' });
  });

  it('rejects empty extracted text as unreadable', async () => {
    const processor = new LocalDocumentProcessor(
      { open: async function open() { return { mimeType: 'application/pdf', bytes: new Uint8Array([1]) }; } },
      { parse: async function parse() { return { ok: true as const, result: { text: '', truncated: false, byteLength: 0 } }; } },
    );

    await expect(processor.process('version-1')).resolves.toEqual({ status: 'failed', failure: 'unreadable_document' });
  });

  it('contains unexpected local parser errors', async () => {
    const processor = new LocalDocumentProcessor(
      { open: async function open() { return { mimeType: 'application/pdf', bytes: new Uint8Array([1]) }; } },
      { parse: async function parse() { throw new Error('parser crash'); } },
    );

    await expect(processor.process('version-1')).resolves.toEqual({ status: 'failed', failure: 'transient_parser_failure' });
  });
});
