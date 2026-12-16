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
type DraftRow = Omit<typeof tailoredDrafts.$inferSelect, 'ownerId' | 'coverLetter'>;
type DraftSummaryRow = Omit<DraftRow, 'sourceText'>;
type SerializedDraftSummary = Omit<DraftSummaryRow, 'createdAt' | 'reviewedAt'> & { createdAt: string; reviewedAt: string | null };
export type TailoredDraftSummary = SerializedDraftSummary & { hasCoverLetter: boolean };
export type TailoredDraft = SerializedDraftSummary & { sourceText: string };
type CreateDraft = Pick<TailoredDraft, 'jobId' | 'resumeId' | 'resumeVersionId' | 'sourceRevision' | 'model' | 'blocks'>;

function serialize<T extends DraftSummaryRow>(row: T) {
  return { ...row, createdAt: row.createdAt.toISOString(), reviewedAt: row.reviewedAt?.toISOString() ?? null };
}

function ownedDraft(ownerId: string, id: string) {
  return and(eq(tailoredDrafts.id, id), eq(tailoredDrafts.ownerId, ownerId));
}

export class TailoredDraftRepository {
  constructor(private readonly database: DatabaseClient) {}

  async listStudioJobs(ownerId: string) {
    return this.database.selectDistinct({
      id: jobs.id, title: jobs.title, company: jobs.company, description: jobs.description,
      archived: sql<boolean>`${jobs.archivedAt} IS NOT NULL`,
    }).from(jobs)
      .innerJoin(tailoredDrafts, and(eq(tailoredDrafts.jobId, jobs.id), eq(tailoredDrafts.ownerId, ownerId)))
      .where(eq(jobs.ownerId, ownerId))
      .orderBy(jobs.title, jobs.company, jobs.id);
  }

  async list(ownerId: string, jobId: string): Promise<TailoredDraftSummary[]> {
    const rows = await this.database.select({ ...summaryFields, hasCoverLetter: sql<boolean>`${tailoredDrafts.coverLetter} IS NOT NULL` }).from(tailoredDrafts)
      .where(and(eq(tailoredDrafts.ownerId, ownerId), eq(tailoredDrafts.jobId, jobId)))
      .orderBy(desc(tailoredDrafts.createdAt), desc(tailoredDrafts.id));
    return rows.map(serialize);
  }

  async get(ownerId: string, id: string): Promise<TailoredDraft | null> {
    const [row] = await this.database.select(detailFields).from(tailoredDrafts).where(ownedDraft(ownerId, id));
    return row ? serialize(row) : null;
  }

  async getCoverLetter(ownerId: string, id: string): Promise<{ text: string | null } | null> {
    const [row] = await this.database.select({ text: tailoredDrafts.coverLetter }).from(tailoredDrafts).where(ownedDraft(ownerId, id));
    return row ?? null;
  }

  async saveCoverLetter(ownerId: string, id: string, text: string): Promise<{ text: string } | null> {
    const [row] = await this.database.update(tailoredDrafts).set({ coverLetter: text })
      .where(ownedDraft(ownerId, id)).returning({ id: tailoredDrafts.id });
    return row ? { text } : null;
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
      if (input.blocks.some(({ evidence, structure }) =>
        (evidence !== null && !sourceText.includes(evidence))
        || structure?.itemEvidence?.some(quote => quote !== null && !sourceText.includes(quote))
      )) return 'invalid_evidence';
      const [row] = await tx.insert(tailoredDrafts).values({ ...input, id, ownerId, sourceText, revision: randomUUID() }).returning(detailFields);
      return serialize(row!);
    });
  }

  async update(ownerId: string, id: string, revision: string, edits: { text: string; hidden?: boolean; clearEvidence?: boolean; structure?: Omit<NonNullable<TailoredBlock['structure']>, 'itemEvidence'> }[]): Promise<TailoredDraft | 'conflict' | null> {
    return this.database.transaction(async tx => {
      const where = ownedDraft(ownerId, id);
      const [current] = await tx.select({ revision: tailoredDrafts.revision, blocks: tailoredDrafts.blocks }).from(tailoredDrafts).where(where).for('update');
      if (!current) return null;
      if (current.revision !== revision) return 'conflict';
      const key = ({ text, structure }: { text: string; structure?: Omit<NonNullable<TailoredBlock['structure']>, 'itemEvidence'> }) =>
        JSON.stringify([text, structure === undefined ? null : [structure.sectionId, structure.heading, structure.sectionKind, structure.blockKind]]);
      const previousKeys = current.blocks.map(key);
      const editKeys = edits.map(key);
      const previousCounts = new Map<string, number>();
      const editCounts = new Map<string, number>();
      const previousIndices = new Map<string, number>();
      previousKeys.forEach((value, index) => {
        previousCounts.set(value, (previousCounts.get(value) ?? 0) + 1);
        previousIndices.set(value, index);
      });
      editKeys.forEach(value => editCounts.set(value, (editCounts.get(value) ?? 0) + 1));
      const sameOrder = previousKeys.length === editKeys.length && previousKeys.every((value, index) => value === editKeys[index]);
      const previousSections = new Map<string, number[]>();
      const editSections = new Map<string, number[]>();
      const sectionKey = (structure: TailoredBlock['structure']) => structure === undefined ? null
        : JSON.stringify([structure.sectionId, structure.heading, structure.sectionKind]);
      current.blocks.forEach((block, index) => {
        const section = sectionKey(block.structure);
        if (section !== null) {
          if (!previousSections.has(section)) previousSections.set(section, []);
          previousSections.get(section)!.push(index);
        }
      });
      edits.forEach((block, index) => {
        const section = sectionKey(block.structure);
        if (section !== null) {
          if (!editSections.has(section)) editSections.set(section, []);
          editSections.get(section)!.push(index);
        }
      });
      const unchangedSectionIndices = new Map<number, number>();
      editSections.forEach((indices, section) => {
        const previous = previousSections.get(section);
        if (previous && previous.length === indices.length && indices.every((index, position) => editKeys[index] === previousKeys[previous[position]!])) {
          indices.forEach((index, position) => unchangedSectionIndices.set(index, previous[position]!));
        }
      });
      const blocks = edits.map(({ text, hidden, clearEvidence, structure }, index): TailoredBlock => {
        const identity = editKeys[index]!;
        const previousIndex = sameOrder ? index
          : previousCounts.get(identity) === 1 && editCounts.get(identity) === 1 ? previousIndices.get(identity)
            : unchangedSectionIndices.get(index);
        const previous = previousIndex === undefined ? undefined : current.blocks[previousIndex];
        const priorStructure = previous?.structure;
        const unchanged = previous !== undefined && !clearEvidence;
        return {
          text,
          evidence: unchanged ? previous.evidence : null,
          ...(hidden === undefined ? {} : { hidden }),
          ...(structure === undefined ? {} : { structure: {
            sectionId: structure.sectionId, heading: structure.heading, sectionKind: structure.sectionKind, blockKind: structure.blockKind,
            ...(unchanged && priorStructure?.itemEvidence !== undefined ? { itemEvidence: priorStructure.itemEvidence } : {}),
          } }),
        };
      });
      const [row] = await tx.update(tailoredDrafts).set({ blocks, reviewedAt: null, revision: randomUUID() }).where(where).returning(detailFields);
      return serialize(row!);
    });
  }

  async review(ownerId: string, id: string, revision: string): Promise<TailoredDraft | 'conflict' | null> {
    const where = ownedDraft(ownerId, id);
    const [row] = await this.database.update(tailoredDrafts).set({ reviewedAt: sql`coalesce(${tailoredDrafts.reviewedAt}, now())` })
      .where(and(where, eq(tailoredDrafts.revision, revision), sql`exists (
        select 1 from jsonb_array_elements(${tailoredDrafts.blocks}) as entry(value)
        where entry.value -> 'hidden' is distinct from 'true'::jsonb
      )`)).returning(detailFields);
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
    if (row.revision !== revision || !row.reviewedAt || row.blocks.every(block => block.hidden)) return 'conflict';
    const sections = new Set<string>();
    const parts: string[] = [];
    for (const block of row.blocks) {
      if (block.hidden) continue;
      const structure = block.structure;
      if (structure && !sections.has(structure.sectionId)) {
        sections.add(structure.sectionId);
        if (structure.sectionKind !== 'header' && structure.heading) parts.push(`## ${structure.heading}`);
      }
      parts.push(block.text);
    }
    return { text: parts.join('\n\n') };
  }
}
