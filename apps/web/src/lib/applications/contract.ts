import { z } from 'zod';
import { opaqueIdSchema } from '../api-contract/common';
import { revisionTokenSchema } from '../api-contract/resumes';

function validTimestamp(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})T/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return month >= 1 && month <= 12 && day >= 1 && day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}

export const createApplicationSchema = z.object({
  jobId: opaqueIdSchema,
  resumeVersionId: opaqueIdSchema,
  tailoredDraftId: opaqueIdSchema.optional(),
  tailoredDraftRevision: revisionTokenSchema.optional(),
}).strict().refine(
  (value) => (value.tailoredDraftId === undefined) === (value.tailoredDraftRevision === undefined),
  'Tailored draft ID and revision must be provided together.',
);
export const updateApplicationSchema = z.object({
  status: z.enum(['saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn']).optional(),
  note: z.string().trim().min(1).max(10_000).refine((value) => !value.includes('\0'), 'Must not contain null characters.').optional(),
  nextAction: z.object({
    text: z.string().trim().min(1).max(1_000).refine((value) => !value.includes('\0'), 'Must not contain null characters.'),
    dueAt: z.string().datetime({ offset: true }).refine(validTimestamp, 'Must be a valid timestamp.').nullable(),
  }).strict().nullable().optional(),
}).strict().refine((value) => value.status !== undefined || value.note !== undefined || value.nextAction !== undefined, 'At least one field is required.');
