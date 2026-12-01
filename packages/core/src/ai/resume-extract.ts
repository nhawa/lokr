import { z } from 'zod';

export const RESUME_EXTRACT_SCHEMA_VERSION = 1;

export const resumeExtractTaskSchema = z.object({
  id: z.string().min(1),
  type: z.literal('resume_extract'),
  schemaVersion: z.literal(RESUME_EXTRACT_SCHEMA_VERSION),
  input: z.object({
    resumeVersionId: z.string().min(1),
    document: z.object({
      filename: z.string().min(1),
      mimeType: z.enum([
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ]),
      text: z.string().min(1),
    }),
  }),
  options: z.object({
    timeoutMs: z.number().int().positive().max(120_000),
    maxOutputBytes: z.number().int().positive().max(1_000_000),
  }),
}).strict();

export const resumeExtractResultSchema = z.object({
  taskId: z.string().min(1),
  schemaVersion: z.literal(RESUME_EXTRACT_SCHEMA_VERSION),
  status: z.literal('completed'),
  output: z.object({
    text: z.string().min(1),
  }).strict(),
}).strict();

export type ResumeExtractTask = z.infer<typeof resumeExtractTaskSchema>;
export type ResumeExtractResult = z.infer<typeof resumeExtractResultSchema>;

export type ResumeExtractConnection = Readonly<{
  id: string;
  provider: string;
  model: string | null;
}>;

/**
 * Server-side adapter boundary for direct API extraction. Connection secrets
 * are resolved by the server implementation and never form part of this API.
 */
export interface ResumeExtractAdapter {
  extract(task: ResumeExtractTask, connection: ResumeExtractConnection): Promise<unknown>;
}

export function validateResumeExtractResult(task: ResumeExtractTask, result: unknown): ResumeExtractResult {
  const parsed = resumeExtractResultSchema.parse(result);
  if (parsed.taskId !== task.id) throw new Error('Resume extraction result task ID does not match the request.');
  return parsed;
}
