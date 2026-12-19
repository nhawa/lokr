import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { DatabaseClient } from './client';
import { applications, interviewSessions, jobs, resumes, resumeVersions, type AnswerEvaluation, type AnswerState, type InterviewResult } from './schema';

export type InterviewSession = {
  id: string; applicationId: string; model: string; result: InterviewResult; answers: string[]; createdAt: string;
  status: 'legacy' | 'in_progress' | 'completed'; questionCount: number | null;
  language: 'job' | 'id' | 'en' | null; cvSource: 'tailored' | 'source' | null;
  answerState: AnswerState[]; evaluations: (AnswerEvaluation | null)[];
  completedAt: string | null; updatedAt: string;
};
type Row = Omit<InterviewSession, 'createdAt' | 'answerState' | 'evaluations' | 'completedAt' | 'updatedAt'> & {
  createdAt: Date; answerState: AnswerState[] | null; evaluations: (AnswerEvaluation | null)[] | null; completedAt: Date | null; updatedAt: Date;
};
const fields = {
  id: interviewSessions.id, applicationId: interviewSessions.applicationId, model: interviewSessions.model, result: interviewSessions.result,
  answers: interviewSessions.answers, createdAt: interviewSessions.createdAt, status: interviewSessions.status, questionCount: interviewSessions.questionCount,
  language: interviewSessions.language, cvSource: interviewSessions.cvSource, answerState: interviewSessions.answerState, evaluations: interviewSessions.evaluations,
  completedAt: interviewSessions.completedAt, updatedAt: interviewSessions.updatedAt,
};
function serialize(row: Row): InterviewSession {
  return { ...row, createdAt: row.createdAt.toISOString(), answerState: row.answerState ?? [], evaluations: row.evaluations ?? [], completedAt: row.completedAt?.toISOString() ?? null, updatedAt: row.updatedAt.toISOString() };
}

export class InterviewSessionRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(ownerId: string): Promise<InterviewSession[]> {
    const rows = await this.database.select(fields).from(interviewSessions).where(eq(interviewSessions.ownerId, ownerId))
      .orderBy(desc(interviewSessions.createdAt), desc(interviewSessions.id));
    return rows.map(serialize);
  }

  async get(ownerId: string, id: string): Promise<InterviewSession | null> {
    const [row] = await this.database.select(fields).from(interviewSessions)
      .where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id)));
    return row ? serialize(row) : null;
  }

  async createRun(ownerId: string, id: string, input: { applicationId: string; model: string; questionCount: number; language: 'job' | 'id' | 'en'; cvSource: 'tailored' | 'source'; result: InterviewResult }): Promise<InterviewSession | 'invalid_evidence' | null> {
    return this.database.transaction(async tx => {
      const [source] = await tx.select({ jobDescription: jobs.description, resumeText: sql<string>`CASE WHEN ${resumeVersions.source} = 'owner_edit' THEN ${resumeVersions.editedText} ELSE ${resumeVersions.parsedText} END`, tailoredCvText: sql<string | null>`${applications.tailoredCv} ->> 'text'` })
        .from(applications).innerJoin(jobs, eq(applications.jobId, jobs.id))
        .innerJoin(resumeVersions, eq(applications.resumeVersionId, resumeVersions.id)).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
        .where(and(eq(applications.id, input.applicationId), eq(applications.ownerId, ownerId), eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt),
          eq(resumes.ownerId, ownerId), isNull(resumes.archivedAt), eq(resumeVersions.extractionStatus, 'ready'), eq(resumeVersions.reviewStatus, 'reviewed'))).for('update');
      if (!source) return null;
      // Evidence is checked against the same text the browser sent to the provider.
      const cvText = input.cvSource === 'tailored' ? source.tailoredCvText : source.resumeText;
      if (!cvText) return null;
      if (input.result.questions.length !== input.questionCount) return 'invalid_evidence';
      if (input.result.questions.some(question => !source.jobDescription.includes(question.jobEvidence) || !cvText.includes(question.cvEvidence))) return 'invalid_evidence';
      const [row] = await tx.insert(interviewSessions).values({
        id, ownerId, applicationId: input.applicationId, model: input.model, result: input.result, answers: input.result.questions.map(() => ''),
        status: 'in_progress', questionCount: input.questionCount, language: input.language, cvSource: input.cvSource,
        answerState: input.result.questions.map(() => 'draft'), evaluations: input.result.questions.map(() => null), updatedAt: new Date(),
      }).returning(fields);
      return serialize(row!);
    });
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

  async saveAnswer(ownerId: string, id: string, index: number, text: string): Promise<InterviewSession | 'session_not_active' | 'invalid_index' | null> {
    return this.database.transaction(async tx => {
      const [current] = await tx.select(fields).from(interviewSessions)
        .where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).for('update');
      if (!current) return null;
      if (current.status !== 'in_progress') return 'session_not_active';
      if (!Number.isInteger(index) || index < 0 || index >= current.result.questions.length) return 'invalid_index';
      const answers = current.answers.slice();
      const answerState = (current.answerState ?? []).slice();
      const evaluations = (current.evaluations ?? []).slice();
      answers[index] = text;
      answerState[index] = text.trim() ? 'submitted' : 'draft';
      evaluations[index] = null;
      const [row] = await tx.update(interviewSessions).set({ answers, answerState, evaluations, updatedAt: new Date() })
        .where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).returning(fields);
      return serialize(row!);
    });
  }

  async saveEvaluation(ownerId: string, id: string, index: number, evaluation: AnswerEvaluation): Promise<InterviewSession | 'session_not_active' | 'answer_not_submitted' | 'invalid_index' | null> {
    return this.database.transaction(async tx => {
      const [current] = await tx.select(fields).from(interviewSessions)
        .where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).for('update');
      if (!current) return null;
      if (current.status !== 'in_progress') return 'session_not_active';
      if (!Number.isInteger(index) || index < 0 || index >= current.result.questions.length) return 'invalid_index';
      const answerState = (current.answerState ?? []).slice();
      const evaluations = (current.evaluations ?? []).slice();
      if (answerState[index] !== 'submitted') return 'answer_not_submitted';
      evaluations[index] = evaluation;
      answerState[index] = 'evaluated';
      const complete = answerState.every(state => state === 'evaluated');
      const [row] = await tx.update(interviewSessions).set({
        evaluations, answerState, updatedAt: new Date(), ...(complete ? { status: 'completed', completedAt: new Date() } : {}),
      }).where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).returning(fields);
      return serialize(row!);
    });
  }

  async updateAnswers(ownerId: string, id: string, answers: string[]): Promise<InterviewSession | 'invalid_answers' | 'session_not_active' | null> {
    return this.database.transaction(async tx => {
      const [current] = await tx.select(fields).from(interviewSessions)
        .where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).for('update');
      if (!current) return null;
      if (current.status !== 'legacy') return 'session_not_active';
      if (current.result.questions.length !== answers.length) return 'invalid_answers';
      const [row] = await tx.update(interviewSessions).set({ answers, updatedAt: new Date() })
        .where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).returning(fields);
      return serialize(row!);
    });
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const rows = await this.database.delete(interviewSessions).where(and(eq(interviewSessions.ownerId, ownerId), eq(interviewSessions.id, id))).returning({ id: interviewSessions.id });
    return rows.length > 0;
  }
}
