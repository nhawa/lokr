import { and, desc, eq, isNull } from 'drizzle-orm';

import type { DatabaseClient } from './client';
import { jobs } from './schema';

export type JobInput = { title: string; company: string; description: string; sourceUrl: string };
export type Job = JobInput & { id: string };

const fields = { id: jobs.id, title: jobs.title, company: jobs.company, description: jobs.description, sourceUrl: jobs.sourceUrl };

export class JobRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(ownerId: string): Promise<Job[]> {
    return this.database.select(fields).from(jobs)
      .where(and(eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt)))
      .orderBy(desc(jobs.updatedAt), desc(jobs.id));
  }

  async create(ownerId: string, id: string, input: JobInput): Promise<Job> {
    const [job] = await this.database.insert(jobs).values({ id, ownerId, ...input }).returning(fields);
    return job!;
  }

  async update(ownerId: string, id: string, input: Partial<JobInput>): Promise<Job | null> {
    const [job] = await this.database.update(jobs).set({ ...input, updatedAt: new Date() })
      .where(and(eq(jobs.ownerId, ownerId), eq(jobs.id, id), isNull(jobs.archivedAt))).returning(fields);
    return job ?? null;
  }

  async archive(ownerId: string, id: string): Promise<boolean> {
    const [job] = await this.database.update(jobs).set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(jobs.ownerId, ownerId), eq(jobs.id, id), isNull(jobs.archivedAt))).returning({ id: jobs.id });
    return Boolean(job);
  }
}
