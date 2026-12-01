import { z } from 'zod';

export const aiConnectionSnapshotSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('api'),
  provider: z.literal('openai'),
  model: z.string().nullable(),
  isDefault: z.boolean(),
  lastTestedAt: z.string().datetime({ offset: true }).nullable(),
  lastTestStatus: z.enum(['succeeded', 'failed']).nullable(),
}).strict();

export const aiConnectionListSchema = z.object({
  data: z.array(aiConnectionSnapshotSchema),
}).strict();

export const saveAIConnectionSchema = z.object({
  id: z.string().min(8).max(128).optional(),
  provider: z.literal('openai'),
  model: z.string().trim().min(1).max(200).nullable().optional(),
  isDefault: z.boolean().default(true),
}).strict();

export type AIConnectionSnapshot = z.infer<typeof aiConnectionSnapshotSchema>;
export type SaveAIConnection = z.infer<typeof saveAIConnectionSchema>;
