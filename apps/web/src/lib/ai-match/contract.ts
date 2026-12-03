import { z } from 'zod';
import { opaqueIdSchema } from '../api-contract/common';

export const failureCodeSchema = z.enum(['provider_error', 'timeout', 'network_error', 'invalid_response', 'internal_error', 'interrupted']);
export type MatchFailureCode = z.infer<typeof failureCodeSchema>;

export const createMatchTaskSchema = z.object({
  jobId: opaqueIdSchema, resumeId: opaqueIdSchema, resumeVersionId: opaqueIdSchema,
  model: z.string().trim().min(1).max(200), consent: z.literal(true),
}).strict();

export const matchResultSchema = z.object({ criteria: z.array(z.object({
  requirement: z.string().min(1).max(1000),
  status: z.enum(['supported', 'partial', 'not_found', 'unclear']),
  evidence: z.string().max(1000),
}).strict()).min(1).max(12) }).strict();

export const updateMatchTaskSchema = z.union([
  z.object({ result: matchResultSchema }).strict(),
  z.object({ failureCode: failureCodeSchema }).strict(),
]);

export type MatchTask = {
  id: string; jobId: string; resumeId: string; resumeVersionId: string;
  jobTitle: string; jobCompany: string; resumeLabel: string; resumeVersion: number;
  model: string; status: 'pending' | 'completed' | 'failed'; score: number | null;
  result: z.infer<typeof matchResultSchema> | null; failureCode: MatchFailureCode | null;
  createdAt: string; completedAt: string | null; failedAt: string | null;
};
