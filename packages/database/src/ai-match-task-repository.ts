import { and, desc, eq, isNull, lt, sql } from 'drizzle-orm';

import type { DatabaseClient } from './client';
import { aiMatchTasks, jobs, resumes, resumeVersions } from './schema';

export type AiMatchFailureCode = 'provider_error' | 'timeout' | 'network_error' | 'invalid_response' | 'internal_error' | 'interrupted';
export type AiMatchTaskSnapshot = {
  id: string; jobId: string; resumeId: string; resumeVersionId: string;
  jobTitle: string; jobCompany: string; resumeLabel: string; resumeVersion: number;
  model: string; status: 'pending' | 'completed' | 'failed'; score: number | null;
  result: Record<string, unknown> | null; failureCode: AiMatchFailureCode | null;
  createdAt: string; completedAt: string | null; failedAt: string | null;
};

const fields = {
  id: aiMatchTasks.id, jobId: aiMatchTasks.jobId, resumeId: aiMatchTasks.resumeId,
  resumeVersionId: aiMatchTasks.resumeVersionId, jobTitle: jobs.title, jobCompany: jobs.company,
  resumeLabel: resumes.label, resumeVersion: resumeVersions.version, model: aiMatchTasks.model,
  status: aiMatchTasks.status, score: aiMatchTasks.score, result: aiMatchTasks.result,
  failureCode: aiMatchTasks.failureCode, createdAt: aiMatchTasks.createdAt,
  completedAt: aiMatchTasks.completedAt, failedAt: aiMatchTasks.failedAt,
};

function serialize(row: {
  id: string; jobId: string; resumeId: string; resumeVersionId: string; jobTitle: string;
  jobCompany: string; resumeLabel: string; resumeVersion: number; model: string; status: string;
  score: number | null; result: Record<string, unknown> | null; failureCode: string | null;
  createdAt: Date; completedAt: Date | null; failedAt: Date | null;
}): AiMatchTaskSnapshot {
  return { ...row, status: row.status as AiMatchTaskSnapshot['status'], failureCode: row.failureCode as AiMatchFailureCode | null,
    createdAt: row.createdAt.toISOString(), completedAt: row.completedAt?.toISOString() ?? null, failedAt: row.failedAt?.toISOString() ?? null };
}

export class AiMatchTaskRepository {
  constructor(private readonly database: DatabaseClient) {}

  private async find(ownerId: string, id: string): Promise<AiMatchTaskSnapshot | null> {
    const [row] = await this.database.select(fields).from(aiMatchTasks)
      .innerJoin(jobs, eq(aiMatchTasks.jobId, jobs.id)).innerJoin(resumes, eq(aiMatchTasks.resumeId, resumes.id))
      .innerJoin(resumeVersions, eq(aiMatchTasks.resumeVersionId, resumeVersions.id))
      .where(and(eq(aiMatchTasks.ownerId, ownerId), eq(aiMatchTasks.id, id)));
    return row ? serialize(row) : null;
  }

  async list(ownerId: string): Promise<AiMatchTaskSnapshot[]> {
    const now = new Date();
    await this.database.update(aiMatchTasks).set({ status: 'failed', failureCode: 'interrupted', failedAt: now })
      .where(and(eq(aiMatchTasks.ownerId, ownerId), eq(aiMatchTasks.status, 'pending'),
        lt(aiMatchTasks.createdAt, new Date(now.getTime() - 120_000))));
    const rows = await this.database.select(fields).from(aiMatchTasks)
      .innerJoin(jobs, eq(aiMatchTasks.jobId, jobs.id)).innerJoin(resumes, eq(aiMatchTasks.resumeId, resumes.id))
      .innerJoin(resumeVersions, eq(aiMatchTasks.resumeVersionId, resumeVersions.id))
      .where(eq(aiMatchTasks.ownerId, ownerId)).orderBy(desc(aiMatchTasks.createdAt), desc(aiMatchTasks.id)).limit(50);
    return rows.map(serialize);
  }

  async create(ownerId: string, id: string, input: { jobId: string; resumeId: string; resumeVersionId: string; model: string }): Promise<AiMatchTaskSnapshot | null> {
    const created = await this.database.transaction(async (tx) => {
      const [job] = await tx.select({ id: jobs.id }).from(jobs)
        .where(and(eq(jobs.id, input.jobId), eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt))).for('update');
      if (!job) return false;
      const [version] = await tx.select({ id: resumeVersions.id }).from(resumeVersions)
        .innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
        .where(and(eq(resumeVersions.id, input.resumeVersionId), eq(resumes.id, input.resumeId),
          eq(resumes.ownerId, ownerId), isNull(resumes.archivedAt), eq(resumeVersions.extractionStatus, 'ready'),
          eq(resumeVersions.reviewStatus, 'reviewed'))).for('update');
      if (!version) return false;
      await tx.insert(aiMatchTasks).values({ id, ownerId, ...input });
      return true;
    });
    return created ? this.find(ownerId, id) : null;
  }

  async getInput(ownerId: string, id: string): Promise<{ jobDescription: string; resumeText: string } | null> {
    const [row] = await this.database.select({ jobDescription: jobs.description, resumeText: sql<string>`CASE WHEN ${resumeVersions.source} = 'owner_edit' THEN ${resumeVersions.editedText} ELSE ${resumeVersions.parsedText} END` })
      .from(aiMatchTasks).innerJoin(jobs, eq(aiMatchTasks.jobId, jobs.id))
      .innerJoin(resumes, eq(aiMatchTasks.resumeId, resumes.id)).innerJoin(resumeVersions, eq(aiMatchTasks.resumeVersionId, resumeVersions.id))
      .where(and(eq(aiMatchTasks.ownerId, ownerId), eq(aiMatchTasks.id, id), eq(aiMatchTasks.status, 'pending'),
        eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt), eq(resumes.ownerId, ownerId), isNull(resumes.archivedAt),
        eq(resumeVersions.resumeId, resumes.id), eq(resumeVersions.extractionStatus, 'ready'), eq(resumeVersions.reviewStatus, 'reviewed')));
    return row ?? null;
  }

  async complete(ownerId: string, id: string, input: { result: Record<string, unknown>; score: number | null }): Promise<AiMatchTaskSnapshot | null> {
    if (!input.result || typeof input.result !== 'object' || Array.isArray(input.result) ||
        Buffer.byteLength(JSON.stringify(input.result), 'utf8') > 65536 ||
        (input.score !== null && (!Number.isInteger(input.score) || input.score < 0 || input.score > 100))) {
      throw new Error('Invalid match result');
    }
    const [updated] = await this.database.update(aiMatchTasks).set({ status: 'completed', result: input.result, score: input.score, completedAt: new Date() })
      .where(and(eq(aiMatchTasks.ownerId, ownerId), eq(aiMatchTasks.id, id), eq(aiMatchTasks.status, 'pending'))).returning({ id: aiMatchTasks.id });
    return updated ? this.find(ownerId, id) : null;
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const deleted = await this.database.delete(aiMatchTasks)
      .where(and(eq(aiMatchTasks.ownerId, ownerId), eq(aiMatchTasks.id, id))).returning({ id: aiMatchTasks.id });
    return deleted.length > 0;
  }

  async fail(ownerId: string, id: string, errorCode: AiMatchFailureCode): Promise<AiMatchTaskSnapshot | null> {
    const [updated] = await this.database.update(aiMatchTasks).set({ status: 'failed', failureCode: errorCode, failedAt: new Date() })
      .where(and(eq(aiMatchTasks.ownerId, ownerId), eq(aiMatchTasks.id, id), eq(aiMatchTasks.status, 'pending'))).returning({ id: aiMatchTasks.id });
    return updated ? this.find(ownerId, id) : null;
  }
}
