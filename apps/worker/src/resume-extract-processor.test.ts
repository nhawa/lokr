import { describe, expect, it, vi } from 'vitest';

import { ResumeExtractProcessor } from './resume-extract-processor.js';

describe('ResumeExtractProcessor', () => {
  const connection = { id: 'connection-1', provider: 'openai', model: 'gpt-4.1-mini' };
  const document = {
    filename: 'resume.pdf',
    mimeType: 'application/pdf' as const,
    text: 'Candidate resume text',
  };

  it('validates successful direct-AI output before completing work', async () => {
    const adapter = {
      extract: vi.fn().mockResolvedValue({
        taskId: 'job-1',
        schemaVersion: 1,
        status: 'completed',
        output: { text: 'Normalized resume text' },
      }),
    };
    const processor = new ResumeExtractProcessor({ open: async function open() { return document; } }, adapter, connection);

    await expect(processor.process({ id: 'job-1', versionId: 'version-1' })).resolves.toEqual({
      status: 'completed',
      text: 'Normalized resume text',
    });
    expect(adapter.extract).toHaveBeenCalledWith(expect.objectContaining({
      id: 'job-1',
      input: expect.objectContaining({ resumeVersionId: 'version-1', document }),
    }), connection);
  });

  it('does not return malformed or mismatched provider output as successful work', async () => {
    const processor = new ResumeExtractProcessor(
      { open: async function open() { return document; } },
      { extract: async function extract() { return { taskId: 'other-job', schemaVersion: 1, status: 'completed', output: { text: 'text' } }; } },
      connection,
    );

    await expect(processor.process({ id: 'job-1', versionId: 'version-1' })).resolves.toEqual({
      status: 'failed',
      failure: 'unreadable_document',
    });
  });

  it('maps direct API availability failures without exposing provider details', async () => {
    const processor = new ResumeExtractProcessor(
      { open: async function open() { return document; } },
      { extract: async function extract() { throw new Error('invalid key: secret-value'); } },
      connection,
    );

    await expect(processor.process({ id: 'job-1', versionId: 'version-1' })).resolves.toEqual({
      status: 'failed',
      failure: 'processing_unavailable',
    });
  });

  it('does not invoke the adapter when the server-side document is unavailable', async () => {
    const adapter = { extract: vi.fn() };
    const processor = new ResumeExtractProcessor({ open: async function open() { return null; } }, adapter, connection);

    await expect(processor.process({ id: 'job-1', versionId: 'version-1' })).resolves.toEqual({ status: 'unavailable' });
    expect(adapter.extract).not.toHaveBeenCalled();
  });
});
