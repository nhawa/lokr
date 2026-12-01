import { describe, expect, it } from 'vitest';

import { resumeExtractResultSchema, resumeExtractTaskSchema, validateResumeExtractResult } from './resume-extract.js';

const task = {
  id: 'task-1',
  type: 'resume_extract',
  schemaVersion: 1,
  input: {
    resumeVersionId: 'version-1',
    document: {
      filename: 'resume.pdf',
      mimeType: 'application/pdf',
      text: 'Candidate resume text',
    },
  },
  options: {
    timeoutMs: 30_000,
    maxOutputBytes: 100_000,
  },
};

describe('resume extract contracts', () => {
  it('accepts a provider-neutral extraction task and result', () => {
    expect(resumeExtractTaskSchema.parse(task)).toEqual(task);
    expect(resumeExtractResultSchema.parse({
      taskId: task.id,
      schemaVersion: 1,
      status: 'completed',
      output: { text: 'Normalized resume text' },
    })).toMatchObject({ status: 'completed' });
  });

  it('rejects unsupported documents and unexpected provider fields', () => {
    expect(() => resumeExtractTaskSchema.parse({
      ...task,
      provider: 'openai',
    })).toThrow();
    expect(() => resumeExtractTaskSchema.parse({
      ...task,
      input: {
        ...task.input,
        document: {
          ...task.input.document,
          mimeType: 'text/plain',
        },
      },
    })).toThrow();
  });

  it('rejects malformed output', () => {
    expect(() => resumeExtractResultSchema.parse({
      taskId: task.id,
      schemaVersion: 1,
      status: 'completed',
      output: { text: '' },
    })).toThrow();
  });

  it('requires a validated result to belong to its task', () => {
    expect(() => validateResumeExtractResult(resumeExtractTaskSchema.parse(task), {
      taskId: 'different-task',
      schemaVersion: 1,
      status: 'completed',
      output: { text: 'Normalized resume text' },
    })).toThrow('task ID');
  });
});
