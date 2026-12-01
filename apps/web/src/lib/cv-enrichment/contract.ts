import { z } from 'zod';

import { opaqueIdSchema } from '../api-contract/common';

export const createCvEnrichmentJobSchema = z.object({
  resumeId: opaqueIdSchema,
  resumeVersionId: opaqueIdSchema,
  revision: opaqueIdSchema,
  consent: z.object({
    provider: z.literal('openai'),
    dataLeavesMachine: z.literal(true),
  }).strict(),
}).strict();

export const createLocalImportManifestSchema = z.object({
  resumeId: opaqueIdSchema,
  resumeVersionId: opaqueIdSchema,
  revision: opaqueIdSchema,
}).strict();

const sha256Schema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const boundedTextSchema = z.string().min(1).max(100_000);
const optionalBoundedTextSchema = z.string().min(1).max(200).nullable();

export const localImportOutputSchema = z.object({
  jobId: opaqueIdSchema,
  nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  source: z.object({
    revision: opaqueIdSchema,
    textHash: sha256Schema,
  }).strict(),
  output: z.object({
    schemaVersion: z.literal(1),
    summary: boundedTextSchema,
    suggestions: z.array(z.object({
      text: boundedTextSchema,
      sourceText: boundedTextSchema,
      needsReview: z.literal(true),
    }).strict()).max(100),
  }).strict(),
  provenance: z.object({
    provider: z.string().min(1).max(100),
    model: optionalBoundedTextSchema,
    cliVersion: optionalBoundedTextSchema,
  }).strict(),
}).strict();

const localArtifactSuggestionSchema = z.object({
  text: boundedTextSchema,
  sourceText: boundedTextSchema,
  needsReview: z.literal(true),
}).strict();

export const localImportArtifactResponseSchema = z.object({
  id: opaqueIdSchema,
  jobId: opaqueIdSchema,
  reviewStatus: z.literal('needs_review'),
  importedAt: z.string().datetime({ offset: true }),
}).strict();

export const cvEnrichmentArtifactResponseSchema = z.object({
  id: opaqueIdSchema,
  jobId: opaqueIdSchema,
  resumeId: opaqueIdSchema,
  resumeVersionId: opaqueIdSchema,
  revision: opaqueIdSchema,
  textHash: sha256Schema,
  summary: boundedTextSchema,
  suggestions: z.array(localArtifactSuggestionSchema).max(100),
  provenance: z.object({
    provider: z.string().min(1).max(100),
    model: optionalBoundedTextSchema,
    cliVersion: optionalBoundedTextSchema,
    source: z.literal('local_import'),
  }).strict(),
  reviewStatus: z.enum(['needs_review', 'reviewed']),
  reviewedAt: z.string().datetime({ offset: true }).nullable(),
  importedAt: z.string().datetime({ offset: true }),
}).strict();

export const reviewCvEnrichmentArtifactSchema = z.object({
  action: z.enum(['accept', 'reject']),
}).strict();

export const reviewCvEnrichmentArtifactResponseSchema = z.object({
  id: opaqueIdSchema,
  reviewStatus: z.literal('reviewed'),
  reviewedAt: z.string().datetime({ offset: true }),
}).strict();

export const localImportManifestResponseSchema = z.object({
  jobId: opaqueIdSchema,
  nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  expiresAt: z.string().datetime({ offset: true }),
  source: z.object({
    resumeId: opaqueIdSchema,
    resumeVersionId: opaqueIdSchema,
    revision: opaqueIdSchema,
    textHash: sha256Schema,
  }).strict(),
}).strict();

export const cvEnrichmentJobResponseSchema = z.object({
  id: opaqueIdSchema,
  resumeId: opaqueIdSchema,
  resumeVersionId: opaqueIdSchema,
  revision: opaqueIdSchema,
  textHash: sha256Schema,
  schemaVersion: z.literal(1),
  status: z.enum(['pending', 'running', 'completed', 'failed', 'cancelled', 'imported']),
  createdAt: z.string().datetime({ offset: true }),
  cancelledAt: z.string().datetime({ offset: true }).nullable(),
}).strict();

export type CreateCvEnrichmentJob = z.infer<typeof createCvEnrichmentJobSchema>;
export type CreateLocalImportManifest = z.infer<typeof createLocalImportManifestSchema>;
export type CvEnrichmentJobResponse = z.infer<typeof cvEnrichmentJobResponseSchema>;
export type LocalImportArtifactResponse = z.infer<typeof localImportArtifactResponseSchema>;
export type CvEnrichmentArtifactResponse = z.infer<typeof cvEnrichmentArtifactResponseSchema>;
export type ReviewCvEnrichmentArtifact = z.infer<typeof reviewCvEnrichmentArtifactSchema>;
export type ReviewCvEnrichmentArtifactResponse = z.infer<typeof reviewCvEnrichmentArtifactResponseSchema>;
export type LocalImportManifestResponse = z.infer<typeof localImportManifestResponseSchema>;
export type LocalImportOutput = z.infer<typeof localImportOutputSchema>;
