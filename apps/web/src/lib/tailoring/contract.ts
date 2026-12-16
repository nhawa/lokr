import { z } from 'zod';
import { MAX_RESUME_CONTENT_CHARACTERS, opaqueIdSchema } from '../api-contract/common';
import { revisionTokenSchema } from '../api-contract/resumes';

export const tailoringDiagnosticSchema = z.enum(['response_json', 'response_envelope', 'response_incomplete', 'response_refusal', 'draft_json', 'draft_schema', 'section_heading', 'experience_date', 'block_limits', 'document_limit', 'source_structure']);
export type TailoringDiagnostic = z.infer<typeof tailoringDiagnosticSchema>;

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

const structureSchema = z.object({
  sectionId: boundedText(200).refine(value => !/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(value), 'Expected a single-line section ID.'),
  heading: boundedText(500).refine(value => !/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(value), 'Expected a single-line heading.').nullable(),
  sectionKind: z.enum(['header', 'section', 'experience']),
  blockKind: z.enum(['paragraph', 'bullet_list', 'experience']),
}).strict();

export const tailoredBlocksSchema = z.array(z.object({
  text: blockTextSchema,
  evidence: boundedText(2000).nullable(),
  hidden: z.boolean().optional(),
  structure: structureSchema.extend({ itemEvidence: z.array(boundedText(2000).nullable()).max(50).optional() }).optional(),
}).strict())
  .min(1).max(50).refine(withinDocumentLimit, documentLimitMessage);
export const tailoredDraftEditBlocksSchema = z.array(z.object({ text: blockTextSchema, hidden: z.boolean().optional(), clearEvidence: z.boolean().optional(), structure: structureSchema.optional() }).strict())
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
export const coverLetterSchema = z.object({ text: boundedText(4000) }).strict();
export const reviewTailoredDraftSchema = z.object({ revision: revisionTokenSchema, confirm: z.literal(true) }).strict();
