import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';

import type { DatabaseClient } from './client';
import { applicationEvents, applications, jobs, resumes, resumeVersions } from './schema';

export type ApplicationStatus = 'saved' | 'applied' | 'screening' | 'interview' | 'offer' | 'rejected' | 'withdrawn';
export type Application = { id: string; jobId: string; resumeVersionId: string; status: ApplicationStatus; createdAt: string; updatedAt: string; job: { title: string; company: string }; resume: { label: string; version: number } };
export type ApplicationEvent = { id: string; type: string; oldStatus: string | null; newStatus: string | null; note: string | null; createdAt: string };

const fields = { id: applications.id, jobId: applications.jobId, resumeVersionId: applications.resumeVersionId, status: applications.status, createdAt: applications.createdAt, updatedAt: applications.updatedAt, job: { title: jobs.title, company: jobs.company }, resume: { label: resumes.label, version: resumeVersions.version } };
function serialize(row: { id: string; jobId: string; resumeVersionId: string; status: string; createdAt: Date; updatedAt: Date; job: { title: string; company: string }; resume: { label: string; version: number } }): Application {
  return { ...row, status: row.status as ApplicationStatus, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export class ApplicationRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(ownerId: string): Promise<Application[]> {
    const rows = await this.database.select(fields).from(applications).innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(resumeVersions, eq(applications.resumeVersionId, resumeVersions.id)).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
      .where(eq(applications.ownerId, ownerId)).orderBy(desc(applications.updatedAt), desc(applications.id));
    return rows.map(serialize);
  }

  private async find(ownerId: string, id: string): Promise<Application | null> {
    const [row] = await this.database.select(fields).from(applications).innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(resumeVersions, eq(applications.resumeVersionId, resumeVersions.id)).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
      .where(and(eq(applications.ownerId, ownerId), eq(applications.id, id)));
    return row ? serialize(row) : null;
  }

  async get(ownerId: string, id: string): Promise<(Application & { events: ApplicationEvent[] }) | null> {
    const application = await this.find(ownerId, id);
    if (!application) return null;
    const events = await this.database.select({ id: applicationEvents.id, type: applicationEvents.type, oldStatus: applicationEvents.oldStatus, newStatus: applicationEvents.newStatus, note: applicationEvents.note, createdAt: applicationEvents.createdAt })
      .from(applicationEvents).where(eq(applicationEvents.applicationId, id)).orderBy(asc(applicationEvents.createdAt), asc(applicationEvents.id));
    return { ...application, events: events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })) };
  }

  async create(ownerId: string, id: string, input: { jobId: string; resumeVersionId: string }): Promise<Application | null> {
    const created = await this.database.transaction(async (tx) => {
      const [job] = await tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt))).for('update');
      if (!job) return false;
      const [version] = await tx.select({ id: resumeVersions.id }).from(resumeVersions).innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
        .where(and(eq(resumeVersions.id, input.resumeVersionId), eq(resumes.ownerId, ownerId), isNull(resumes.archivedAt))).for('update');
      if (!version) return false;
      await tx.insert(applications).values({ id, ownerId, ...input });
      await tx.insert(applicationEvents).values({ id: randomUUID(), applicationId: id, type: 'created', newStatus: 'saved' });
      return true;
    });
    return created ? this.find(ownerId, id) : null;
  }

  async update(ownerId: string, id: string, input: { status?: ApplicationStatus; note?: string }): Promise<Application | null> {
    const updated = await this.database.transaction(async (tx) => {
      const [current] = await tx.select({ status: applications.status }).from(applications)
        .where(and(eq(applications.ownerId, ownerId), eq(applications.id, id))).for('update');
      if (!current) return false;
      const changed = input.status !== undefined && input.status !== current.status;
      if (changed || input.note !== undefined) {
        await tx.update(applications).set({ status: input.status ?? current.status, updatedAt: new Date() }).where(eq(applications.id, id));
        if (changed) await tx.insert(applicationEvents).values({ id: randomUUID(), applicationId: id, type: 'status_changed', oldStatus: current.status, newStatus: input.status });
        if (input.note !== undefined) await tx.insert(applicationEvents).values({ id: randomUUID(), applicationId: id, type: 'note', note: input.note });
      }
      return true;
    });
    return updated ? this.find(ownerId, id) : null;
  }
}
