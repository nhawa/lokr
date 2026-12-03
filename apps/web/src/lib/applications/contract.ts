import { z } from 'zod';
import { opaqueIdSchema } from '../api-contract/common';

export const createApplicationSchema = z.object({ jobId: opaqueIdSchema, resumeVersionId: opaqueIdSchema }).strict();
export const updateApplicationSchema = z.object({
  status: z.enum(['saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn']).optional(),
  note: z.string().trim().min(1).max(10_000).refine((value) => !value.includes('\0'), 'Must not contain null characters.').optional(),
}).strict().refine((value) => value.status !== undefined || value.note !== undefined, 'At least one field is required.');
