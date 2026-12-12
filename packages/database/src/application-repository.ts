import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';

import type { DatabaseClient } from './client';
import { aiMatchTasks, applicationEvents, applications, jobs, resumes, resumeVersions, tailoredDrafts } from './schema';

export type ApplicationStatus = 'saved' | 'applied' | 'screening' | 'interview' | 'offer' | 'rejected' | 'withdrawn';
export type Application = { id: string; jobId: string; resumeVersionId: string; tailoredCv: { draftId: string; revision: string; text: string; reviewedAt: string | null } | null; status: ApplicationStatus; nextAction: { text: string; dueAt: string | null } | null; createdAt: string; updatedAt: string; job: { title: string; company: string }; resume: { label: string; version: number } };
export type ApplicationSummary = Omit<Application, 'tailoredCv'> & { tailoredCv: Omit<NonNullable<Application['tailoredCv']>, 'text'> | null };
export type ApplicationEvent = { id: string; type: string; oldStatus: string | null; newStatus: string | null; note: string | null; createdAt: string };

const fields = { id: applications.id, jobId: applications.jobId, resumeVersionId: applications.resumeVersionId, tailoredCv: applications.tailoredCv, status: applications.status, nextActionText: applications.nextActionText, nextActionDueAt: applications.nextActionDueAt, createdAt: applications.createdAt, updatedAt: applications.updatedAt, job: { title: jobs.title, company: jobs.company }, resume: { label: resumes.label, version: resumeVersions.version } };
function serialize(row: { id: string; jobId: string; resumeVersionId: string; tailoredCv: Application['tailoredCv']; status: string; nextActionText: string | null; nextActionDueAt: Date | null; createdAt: Date; updatedAt: Date; job: { title: string; company: string }; resume: { label: string; version: number } }): Application {
  const { nextActionText, nextActionDueAt, ...application } = row;
  return { ...application, status: row.status as ApplicationStatus, nextAction: nextActionText === null ? null : { text: nextActionText, dueAt: nextActionDueAt?.toISOString() ?? null }, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export class ApplicationRepository {
  constructor(private readonly database: DatabaseClient) {}

  async getTailoredSnapshot(ownerId: string, id: string): Promise<Application['tailoredCv']> {
    const [row] = await this.database.select({ tailoredCv: applications.tailoredCv }).from(applications)
      .where(and(eq(applications.ownerId, ownerId), eq(applications.id, id)));
    return row?.tailoredCv ?? null;
  }

  async list(ownerId: string): Promise<ApplicationSummary[]> {
    const rows = await this.database.select({ ...fields, tailoredCv: sql<ApplicationSummary['tailoredCv']>`${applications.tailoredCv} - 'text'` }).from(applications).innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(resumeVersions, eq(applications.resumeVersionId, resumeVersions.id)).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
      .where(eq(applications.ownerId, ownerId)).orderBy(desc(applications.updatedAt), desc(applications.id));
    return rows.map((row) => ({ ...serialize({ ...row, tailoredCv: null }), tailoredCv: row.tailoredCv }));
  }

  private async find(ownerId: string, id: string): Promise<Application | null> {
    const [row] = await this.database.select(fields).from(applications).innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(resumeVersions, eq(applications.resumeVersionId, resumeVersions.id)).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
      .where(and(eq(applications.ownerId, ownerId), eq(applications.id, id)));
    return row ? serialize(row) : null;
  }

  async get(ownerId: string, id: string) {
    const [row] = await this.database.select({ ...fields, jobDescription: jobs.description, jobSourceUrl: jobs.sourceUrl }).from(applications)
      .innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(resumeVersions, eq(applications.resumeVersionId, resumeVersions.id)).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
      .where(and(eq(applications.ownerId, ownerId), eq(applications.id, id)));
    if (!row) return null;
    const { jobDescription, jobSourceUrl, ...record } = row;
    const [events, [match]] = await Promise.all([
      this.database.select({ id: applicationEvents.id, type: applicationEvents.type, oldStatus: applicationEvents.oldStatus, newStatus: applicationEvents.newStatus, note: applicationEvents.note, createdAt: applicationEvents.createdAt })
        .from(applicationEvents).where(eq(applicationEvents.applicationId, id)).orderBy(asc(applicationEvents.createdAt), asc(applicationEvents.id)),
      this.database.select({ score: aiMatchTasks.score, result: aiMatchTasks.result, completedAt: aiMatchTasks.completedAt }).from(aiMatchTasks)
        .where(and(eq(aiMatchTasks.ownerId, ownerId), eq(aiMatchTasks.jobId, row.jobId), eq(aiMatchTasks.resumeVersionId, row.resumeVersionId), eq(aiMatchTasks.status, 'completed'), isNotNull(aiMatchTasks.result)))
        .orderBy(desc(aiMatchTasks.createdAt), desc(aiMatchTasks.id)).limit(1),
    ]);
    return { ...serialize(record), job: { ...record.job, description: jobDescription, sourceUrl: jobSourceUrl },
      match: match ? { ...match, completedAt: match.completedAt?.toISOString() ?? null } : null,
      events: events.map(event => ({ ...event, createdAt: event.createdAt.toISOString() })),
    };
  }

  async dashboard(ownerId: string) {
    const activity = await this.database.select({ id: applicationEvents.id, applicationId: applications.id, type: applicationEvents.type, oldStatus: applicationEvents.oldStatus, newStatus: applicationEvents.newStatus, note: applicationEvents.note, createdAt: applicationEvents.createdAt, job: { title: jobs.title, company: jobs.company } })
      .from(applicationEvents).innerJoin(applications, eq(applicationEvents.applicationId, applications.id)).innerJoin(jobs, eq(applications.jobId, jobs.id))
      .where(eq(applications.ownerId, ownerId)).orderBy(desc(applicationEvents.createdAt), desc(applicationEvents.id)).limit(10);
    const tasks = await this.database.select({ applicationId: applications.id, text: applications.nextActionText, dueAt: applications.nextActionDueAt, job: { title: jobs.title, company: jobs.company } })
      .from(applications).innerJoin(jobs, eq(applications.jobId, jobs.id))
      .where(and(eq(applications.ownerId, ownerId), isNotNull(applications.nextActionText)))
      .orderBy(sql`${applications.nextActionDueAt} ASC NULLS LAST`, asc(applications.id));
    return {
      activity: activity.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
      tasks: tasks.map((task) => ({ ...task, text: task.text!, dueAt: task.dueAt?.toISOString() ?? null })),
    };
  }

  async create(ownerId: string, id: string, input: { jobId: string; resumeVersionId: string; tailoredDraftId?: string; tailoredDraftRevision?: string }): Promise<Application | null> {
    const created = await this.database.transaction(async (tx) => {
      const [job] = await tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt))).for('update');
      if (!job) return false;
      const [version] = await tx.select({ id: resumeVersions.id }).from(resumeVersions).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
        .where(and(eq(resumeVersions.id, input.resumeVersionId), eq(resumes.ownerId, ownerId), isNull(resumes.archivedAt))).for('update');
      if (!version) return false;
      let tailoredCv: Application['tailoredCv'] = null;
      if (input.tailoredDraftId !== undefined || input.tailoredDraftRevision !== undefined) {
        if (!input.tailoredDraftId || !input.tailoredDraftRevision) return false;
        const [draft] = await tx.select({ id: tailoredDrafts.id, revision: tailoredDrafts.revision, blocks: tailoredDrafts.blocks, reviewedAt: tailoredDrafts.reviewedAt })
          .from(tailoredDrafts).where(and(eq(tailoredDrafts.id, input.tailoredDraftId), eq(tailoredDrafts.ownerId, ownerId),
            eq(tailoredDrafts.jobId, input.jobId), eq(tailoredDrafts.resumeVersionId, input.resumeVersionId),
            eq(tailoredDrafts.revision, input.tailoredDraftRevision))).for('update');
        if (!draft) return false;
        const sections = new Set<string>();
        const parts: string[] = [];
        for (const block of draft.blocks) {
          if (block.hidden) continue;
          const structure = block.structure;
          if (structure && !sections.has(structure.sectionId)) {
            sections.add(structure.sectionId);
            if (structure.sectionKind !== 'header' && structure.heading) parts.push(`## ${structure.heading}`);
          }
          parts.push(block.text);
        }
        if (parts.length === 0) return false;
        tailoredCv = { draftId: draft.id, revision: draft.revision, text: parts.join('\n\n'), reviewedAt: draft.reviewedAt?.toISOString() ?? null };
      }
      await tx.insert(applications).values({ id, ownerId, jobId: input.jobId, resumeVersionId: input.resumeVersionId, tailoredCv });
      await tx.insert(applicationEvents).values({ id: randomUUID(), applicationId: id, type: 'created', newStatus: 'saved' });
      return true;
    });
    return created ? this.find(ownerId, id) : null;
  }

  async update(ownerId: string, id: string, input: { status?: ApplicationStatus; note?: string; nextAction?: { text: string; dueAt: string | null } | null }): Promise<Application | null> {
    const updated = await this.database.transaction(async (tx) => {
      const [current] = await tx.select({ status: applications.status }).from(applications)
        .where(and(eq(applications.ownerId, ownerId), eq(applications.id, id))).for('update');
      if (!current) return false;
      const changed = input.status !== undefined && input.status !== current.status;
      if (changed || input.note !== undefined || input.nextAction !== undefined) {
        await tx.update(applications).set({ status: input.status ?? current.status, ...(input.nextAction !== undefined ? { nextActionText: input.nextAction?.text ?? null, nextActionDueAt: input.nextAction?.dueAt ? new Date(input.nextAction.dueAt) : null } : {}), updatedAt: new Date() }).where(and(eq(applications.ownerId, ownerId), eq(applications.id, id)));
        if (changed) await tx.insert(applicationEvents).values({ id: randomUUID(), applicationId: id, type: 'status_changed', oldStatus: current.status, newStatus: input.status });
        if (input.note !== undefined) await tx.insert(applicationEvents).values({ id: randomUUID(), applicationId: id, type: 'note', note: input.note });
      }
      return true;
    });
    return updated ? this.find(ownerId, id) : null;
  }
}
