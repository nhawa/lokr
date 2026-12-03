import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { DatabaseClient } from './client';
import { applications, interviewSessions, jobs, resumes, resumeVersions, type InterviewResult } from './schema';

export type InterviewSession = { id: string; applicationId: string; model: string; result: InterviewResult; answers: string[]; createdAt: string };
const fields = { id: interviewSessions.id, applicationId: interviewSessions.applicationId, model: interviewSessions.model, result: interviewSessions.result, answers: interviewSessions.answers, createdAt: interviewSessions.createdAt };
function serialize(row: Omit<InterviewSession, 'createdAt'> & { createdAt: Date }): InterviewSession {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export class InterviewSessionRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(ownerId: string): Promise<InterviewSession[]> {
    const rows = await this.database.select(fields).from(interviewSessions).where(eq(interviewSessions.ownerId, ownerId))
      .orderBy(desc(interviewSessions.createdAt), desc(interviewSessions.id));
    return rows.map(serialize);
  }

  async create(ownerId: string, id: string, input: { applicationId: string; model: string; result: InterviewResult }): Promise<InterviewSession | 'invalid_evidence' | null> {
    return this.database.transaction(async tx => {
      const [source] = await tx.select({ jobDescription: jobs.description, resumeText: sql<string>`CASE WHEN ${resumeVersions.source} = 'owner_edit' THEN ${resumeVersions.editedText} ELSE ${resumeVersions.parsedText} END` })
        .from(applications).innerJoin(jobs, eq(applications.jobId, jobs.id))
        .innerJoin(resumeVersions, eq(applications.resumeVersionId, resumeVersions.id)).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
        .where(and(eq(applications.id, input.applicationId), eq(applications.ownerId, ownerId), eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt),
          eq(resumes.ownerId, ownerId), isNull(resumes.archivedAt), eq(resumeVersions.extractionStatus, 'ready'), eq(resumeVersions.reviewStatus, 'reviewed'))).for('update');
      if (!source) return null;
      if (input.result.questions.some(question => !source.jobDescription.includes(question.jobEvidence) || !source.resumeText?.includes(question.cvEvidence))) return 'invalid_evidence';
      const [row] = await tx.insert(interviewSessions).values({ id, ownerId, ...input, answers: input.result.questions.map(() => '') }).returning(fields);
      return serialize(row!);
    });
  }

  async updateAnswers(ownerId: string, id: string, answers: string[]): Promise<InterviewSession | 'invalid_answers' | null> {
    return this.database.transaction(async tx => {
      const [current] = await tx.select({ result: interviewSessions.result }).from(interviewSessions)
        .where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).for('update');
      if (!current) return null;
      if (current.result.questions.length !== answers.length) return 'invalid_answers';
      const [row] = await tx.update(interviewSessions).set({ answers }).where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).returning(fields);
      return serialize(row!);
    });
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const rows = await this.database.delete(interviewSessions).where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).returning({ id: interviewSessions.id });
    return rows.length > 0;
  }
}
