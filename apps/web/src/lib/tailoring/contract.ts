import { z } from 'zod';
import { MAX_RESUME_CONTENT_CHARACTERS, opaqueIdSchema } from '../api-contract/common';
import { revisionTokenSchema } from '../api-contract/resumes';

export type { TailoredBlock, TailoredDraft, TailoredDraftSummary } from '@lokr/database';

const boundedText = (max: number) => z.string().min(1).max(max).refine(
  value => /\S/.test(value) && !/[\u0000\uD800-\uDFFF]/u.test(value),
  'Expected nonblank, valid text.',
);
const blockTextSchema = boundedText(4000);
const withinDocumentLimit = (blocks: { text: string }[]) => (
  blocks.reduce((length, block) => length + block.text.length, (blocks.length - 1) * 2) <= MAX_RESUME_CONTENT_CHARACTERS
);
const documentLimitMessage = 'The combined draft is too long.';

export const tailoredBlocksSchema = z.array(z.object({ text: blockTextSchema, evidence: boundedText(2000).nullable() }).strict())
  .min(1).max(50).refine(withinDocumentLimit, documentLimitMessage);
export const tailoredDraftEditBlocksSchema = z.array(z.object({ text: blockTextSchema }).strict())
  .min(1).max(50).refine(withinDocumentLimit, documentLimitMessage);

export const createTailoredDraftSchema = z.object({
  jobId: opaqueIdSchema,
  resumeId: opaqueIdSchema,
  resumeVersionId: opaqueIdSchema,
  sourceRevision: revisionTokenSchema,
  model: z.string().trim().regex(/^[A-Za-z0-9~][A-Za-z0-9_.:/@+~-]{0,199}$/, 'Expected a model identifier.'),
  consent: z.literal(true),
  blocks: tailoredBlocksSchema,
}).strict();

export const patchTailoredDraftSchema = z.object({ revision: revisionTokenSchema, blocks: tailoredDraftEditBlocksSchema }).strict();
export const reviewTailoredDraftSchema = z.object({ revision: revisionTokenSchema, confirm: z.literal(true) }).strict();
