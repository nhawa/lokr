import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { DatabaseClient } from './client';
import { jobs, resumes, resumeVersions, tailoredDrafts, type TailoredBlock } from './schema';

const summaryFields = {
  id: tailoredDrafts.id,
  jobId: tailoredDrafts.jobId,
  resumeId: tailoredDrafts.resumeId,
  resumeVersionId: tailoredDrafts.resumeVersionId,
  sourceRevision: tailoredDrafts.sourceRevision,
  model: tailoredDrafts.model,
  revision: tailoredDrafts.revision,
  reviewedAt: tailoredDrafts.reviewedAt,
  createdAt: tailoredDrafts.createdAt,
  blocks: tailoredDrafts.blocks,
};
const detailFields = { ...summaryFields, sourceText: tailoredDrafts.sourceText };
type DraftRow = Omit<typeof tailoredDrafts.$inferSelect, 'ownerId'>;
type DraftSummaryRow = Omit<DraftRow, 'sourceText'>;
export type TailoredDraftSummary = Omit<DraftSummaryRow, 'createdAt' | 'reviewedAt'> & { createdAt: string; reviewedAt: string | null };
export type TailoredDraft = TailoredDraftSummary & { sourceText: string };
type CreateDraft = Pick<TailoredDraft, 'jobId' | 'resumeId' | 'resumeVersionId' | 'sourceRevision' | 'model' | 'blocks'>;

function serialize<T extends DraftSummaryRow>(row: T) {
  return { ...row, createdAt: row.createdAt.toISOString(), reviewedAt: row.reviewedAt?.toISOString() ?? null };
}

function ownedDraft(ownerId: string, id: string) {
  return and(eq(tailoredDrafts.id, id), eq(tailoredDrafts.ownerId, ownerId));
}

export class TailoredDraftRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(ownerId: string, jobId: string): Promise<TailoredDraftSummary[]> {
    const rows = await this.database.select(summaryFields).from(tailoredDrafts)
      .where(and(eq(tailoredDrafts.ownerId, ownerId), eq(tailoredDrafts.jobId, jobId)))
      .orderBy(desc(tailoredDrafts.createdAt), desc(tailoredDrafts.id));
    return rows.map(serialize);
  }

  async get(ownerId: string, id: string): Promise<TailoredDraft | null> {
    const [row] = await this.database.select(detailFields).from(tailoredDrafts).where(ownedDraft(ownerId, id));
    return row ? serialize(row) : null;
  }

  async create(ownerId: string, id: string, input: CreateDraft): Promise<TailoredDraft | 'conflict' | 'invalid_evidence' | null> {
    return this.database.transaction(async tx => {
      // Follow the source writers' parent-before-version order and hold all locks through insertion.
      const [job] = await tx.select({ id: jobs.id }).from(jobs)
        .where(and(eq(jobs.id, input.jobId), eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt))).for('share');
      if (!job) return null;
      const [resume] = await tx.select({ id: resumes.id }).from(resumes)
        .where(and(eq(resumes.id, input.resumeId), eq(resumes.ownerId, ownerId), isNull(resumes.archivedAt))).for('share');
      if (!resume) return null;
      const [version] = await tx.select({ revision: resumeVersions.revision, extractionStatus: resumeVersions.extractionStatus,
        reviewStatus: resumeVersions.reviewStatus, source: resumeVersions.source, parsedText: resumeVersions.parsedText, editedText: resumeVersions.editedText })
        .from(resumeVersions).where(and(eq(resumeVersions.id, input.resumeVersionId), eq(resumeVersions.resumeId, resume.id))).for('share');
      if (!version) return null;
      const sourceText = version.source === 'owner_edit' ? version.editedText : version.parsedText;
      if (version.revision !== input.sourceRevision || version.extractionStatus !== 'ready' || version.reviewStatus !== 'reviewed' || !sourceText) return 'conflict';
      if (input.blocks.some(({ evidence }) => evidence !== null && !sourceText.includes(evidence))) return 'invalid_evidence';
      const [row] = await tx.insert(tailoredDrafts).values({ ...input, id, ownerId, sourceText, revision: randomUUID() }).returning(detailFields);
      return serialize(row!);
    });
  }

  async update(ownerId: string, id: string, revision: string, edits: { text: string }[]): Promise<TailoredDraft | 'conflict' | null> {
    return this.database.transaction(async tx => {
      const where = ownedDraft(ownerId, id);
      const [current] = await tx.select({ revision: tailoredDrafts.revision, blocks: tailoredDrafts.blocks }).from(tailoredDrafts).where(where).for('update');
      if (!current) return null;
      if (current.revision !== revision) return 'conflict';
      const blocks = edits.map(({ text }, index): TailoredBlock => {
        const previous = current.blocks[index];
        return { text, evidence: previous?.text === text ? previous.evidence : null };
      });
      const [row] = await tx.update(tailoredDrafts).set({ blocks, reviewedAt: null, revision: randomUUID() }).where(where).returning(detailFields);
      return serialize(row!);
    });
  }

  async review(ownerId: string, id: string, revision: string): Promise<TailoredDraft | 'conflict' | null> {
    const where = ownedDraft(ownerId, id);
    const [row] = await this.database.update(tailoredDrafts).set({ reviewedAt: sql`coalesce(${tailoredDrafts.reviewedAt}, now())` })
      .where(and(where, eq(tailoredDrafts.revision, revision))).returning(detailFields);
    if (row) return serialize(row);
    const [current] = await this.database.select({ id: tailoredDrafts.id }).from(tailoredDrafts).where(where);
    return current ? 'conflict' : null;
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const rows = await this.database.delete(tailoredDrafts).where(ownedDraft(ownerId, id)).returning({ id: tailoredDrafts.id });
    return rows.length > 0;
  }

  async exportContent(ownerId: string, id: string, revision: string): Promise<{ text: string } | 'conflict' | null> {
    const [row] = await this.database.select({ revision: tailoredDrafts.revision, reviewedAt: tailoredDrafts.reviewedAt, blocks: tailoredDrafts.blocks })
      .from(tailoredDrafts).where(ownedDraft(ownerId, id));
    if (!row) return null;
    if (row.revision !== revision || !row.reviewedAt) return 'conflict';
    return { text: row.blocks.map(block => block.text).join('\n\n') };
  }
}
