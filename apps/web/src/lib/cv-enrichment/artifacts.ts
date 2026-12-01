import 'server-only';

import { createOpaqueId } from '../resumes/backend';
import { cvEnrichmentArtifacts, getDatabase, resumeAuditEvents } from '@lokr/database';
import { and, desc, eq, sql } from 'drizzle-orm';

import type { CvEnrichmentArtifactResponse, ReviewCvEnrichmentArtifactResponse } from './contract';
import type { OwnerContext } from '../resumes/repository';

type ArtifactRow = {
  id: string;
  jobId: string;
  resumeId: string;
  resumeVersionId: string;
  resumeRevision: string;
  resumeTextHash: string;
  provider: string;
  model: string | null;
  cliVersion: string | null;
  output: string;
  provenance: string;
  reviewStatus: string;
  reviewedAt: Date | null;
  importedAt: Date;
};

type ArtifactOutput = {
  schemaVersion: 1;
  summary: string;
  suggestions: Array<{ text: string; sourceText: string; needsReview: true }>;
};

type ArtifactProvenance = {
  provider: string;
  model: string | null;
  cliVersion: string | null;
  source: 'local_import';
};

export async function listCvEnrichmentArtifacts(
  owner: OwnerContext,
  resumeId: string,
  resumeVersionId: string,
): Promise<CvEnrichmentArtifactResponse[]> {
  const artifacts = await getDatabase()
    .select({
      id: cvEnrichmentArtifacts.id,
      jobId: cvEnrichmentArtifacts.jobId,
      resumeId: cvEnrichmentArtifacts.resumeId,
      resumeVersionId: cvEnrichmentArtifacts.resumeVersionId,
      resumeRevision: cvEnrichmentArtifacts.resumeRevision,
      resumeTextHash: cvEnrichmentArtifacts.resumeTextHash,
      provider: cvEnrichmentArtifacts.provider,
      model: cvEnrichmentArtifacts.model,
      cliVersion: cvEnrichmentArtifacts.cliVersion,
      output: cvEnrichmentArtifacts.output,
      provenance: cvEnrichmentArtifacts.provenance,
      reviewStatus: cvEnrichmentArtifacts.reviewStatus,
      reviewedAt: cvEnrichmentArtifacts.reviewedAt,
      importedAt: cvEnrichmentArtifacts.importedAt,
    })
    .from(cvEnrichmentArtifacts)
    .where(and(
      eq(cvEnrichmentArtifacts.ownerId, owner.ownerId),
      eq(cvEnrichmentArtifacts.resumeId, resumeId),
      eq(cvEnrichmentArtifacts.resumeVersionId, resumeVersionId),
    ))
    .orderBy(desc(cvEnrichmentArtifacts.importedAt));

  return artifacts.map(toArtifactResponse);
}

export async function reviewCvEnrichmentArtifact(
  owner: OwnerContext,
  artifactId: string,
  _action: 'accept' | 'reject',
): Promise<ReviewCvEnrichmentArtifactResponse> {
  return getDatabase().transaction(async (transaction) => {
    const [artifact] = await transaction
      .update(cvEnrichmentArtifacts)
      .set({ reviewStatus: 'reviewed', reviewedAt: sql`clock_timestamp()` })
      .where(and(
        eq(cvEnrichmentArtifacts.id, artifactId),
        eq(cvEnrichmentArtifacts.ownerId, owner.ownerId),
        eq(cvEnrichmentArtifacts.reviewStatus, 'needs_review'),
      ))
      .returning({
        id: cvEnrichmentArtifacts.id,
        resumeId: cvEnrichmentArtifacts.resumeId,
        resumeVersionId: cvEnrichmentArtifacts.resumeVersionId,
        reviewedAt: cvEnrichmentArtifacts.reviewedAt,
      });

    if (!artifact?.reviewedAt) {
      const [existing] = await transaction
        .select({
          id: cvEnrichmentArtifacts.id,
          reviewStatus: cvEnrichmentArtifacts.reviewStatus,
          reviewedAt: cvEnrichmentArtifacts.reviewedAt,
        })
        .from(cvEnrichmentArtifacts)
        .where(and(
          eq(cvEnrichmentArtifacts.id, artifactId),
          eq(cvEnrichmentArtifacts.ownerId, owner.ownerId),
        ))
        .limit(1);
      if (!existing) throw new CvEnrichmentArtifactError('not_found');
      if (existing.reviewStatus !== 'reviewed' || !existing.reviewedAt) throw new CvEnrichmentArtifactError('conflict');
      return { id: existing.id, reviewStatus: 'reviewed', reviewedAt: existing.reviewedAt.toISOString() };
    }

    await transaction.insert(resumeAuditEvents).values({
      id: createOpaqueId('audit'),
      resumeId: artifact.resumeId,
      versionId: artifact.resumeVersionId,
      ownerId: owner.ownerId,
      eventType: 'cv_enrichment_artifact_reviewed',
      createdAt: artifact.reviewedAt,
    });

    return { id: artifact.id, reviewStatus: 'reviewed', reviewedAt: artifact.reviewedAt.toISOString() };
  });
}

export class CvEnrichmentArtifactError extends Error {
  constructor(public readonly code: 'not_found' | 'conflict') {
    super(code);
  }
}

function toArtifactResponse(artifact: ArtifactRow): CvEnrichmentArtifactResponse {
  const output = JSON.parse(artifact.output) as ArtifactOutput;
  const provenance = JSON.parse(artifact.provenance) as ArtifactProvenance;

  return {
    id: artifact.id,
    jobId: artifact.jobId,
    resumeId: artifact.resumeId,
    resumeVersionId: artifact.resumeVersionId,
    revision: artifact.resumeRevision,
    textHash: artifact.resumeTextHash,
    summary: output.summary,
    suggestions: output.suggestions,
    provenance: {
      provider: provenance.provider,
      model: provenance.model,
      cliVersion: provenance.cliVersion,
      source: provenance.source,
    },
    reviewStatus: artifact.reviewStatus as 'needs_review' | 'reviewed',
    reviewedAt: artifact.reviewedAt?.toISOString() ?? null,
    importedAt: artifact.importedAt.toISOString(),
  };
}
