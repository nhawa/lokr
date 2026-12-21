import { and, desc, eq, isNull } from 'drizzle-orm';

import type { DatabaseClient } from './client';
import { jobs } from './schema';

export type JobInput = { title: string; company: string; description: string; sourceUrl: string };
export type Job = JobInput & { id: string };
export type ExtensionJobInput = JobInput & {
  sourcePlatform: string;
  location?: string | null;
  employmentType?: string | null;
  workplaceType?: string | null;
  salaryText?: string | null;
  experienceLevel?: string | null;
  postedAt?: Date | null;
  companyWebsite?: string | null;
  responsibilities?: string[] | null;
  requirements?: string[] | null;
  qualifications?: string[] | null;
  benefits?: string[] | null;
};
export type ExtensionJob = Job & Omit<ExtensionJobInput, keyof JobInput> & { importedAt: Date };

export function normalizeJobSourceUrl(value: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key) || ['refid', 'trk', 'position'].includes(key.toLowerCase())) url.searchParams.delete(key);
    }
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url.toString();
  } catch {
    return null;
  }
}

const fields = {
  id: jobs.id, title: jobs.title, company: jobs.company, description: jobs.description, sourceUrl: jobs.sourceUrl,
  location: jobs.location, sourcePlatform: jobs.sourcePlatform, employmentType: jobs.employmentType,
  workplaceType: jobs.workplaceType, salaryText: jobs.salaryText, experienceLevel: jobs.experienceLevel,
  postedAt: jobs.postedAt, companyWebsite: jobs.companyWebsite,
  responsibilities: jobs.responsibilities, requirements: jobs.requirements,
  qualifications: jobs.qualifications, benefits: jobs.benefits, importedAt: jobs.importedAt,
};
const extensionFields = {
  ...fields,
  location: jobs.location,
  sourcePlatform: jobs.sourcePlatform,
  employmentType: jobs.employmentType,
  workplaceType: jobs.workplaceType,
  salaryText: jobs.salaryText,
  experienceLevel: jobs.experienceLevel,
  postedAt: jobs.postedAt,
  companyWebsite: jobs.companyWebsite,
  responsibilities: jobs.responsibilities,
  requirements: jobs.requirements,
  qualifications: jobs.qualifications,
  benefits: jobs.benefits,
  importedAt: jobs.importedAt,
};

export class JobRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(ownerId: string): Promise<Job[]> {
    return this.database.select(fields).from(jobs)
      .where(and(eq(jobs.ownerId, ownerId), isNull(jobs.archivedAt)))
      .orderBy(desc(jobs.updatedAt), desc(jobs.id));
  }

  async create(ownerId: string, id: string, input: JobInput): Promise<Job> {
    const [job] = await this.database.insert(jobs).values({
      id, ownerId, ...input, normalizedSourceUrl: normalizeJobSourceUrl(input.sourceUrl),
    }).returning(fields);
    return job!;
  }

  async createFromExtension(ownerId: string, id: string, input: ExtensionJobInput): Promise<ExtensionJob> {
    const [job] = await this.database.insert(jobs).values({
      id,
      ownerId,
      title: input.title,
      company: input.company,
      description: input.description,
      sourceUrl: input.sourceUrl,
      normalizedSourceUrl: normalizeJobSourceUrl(input.sourceUrl),
      location: input.location ?? null,
      sourcePlatform: input.sourcePlatform,
      employmentType: input.employmentType ?? null,
      workplaceType: input.workplaceType ?? null,
      salaryText: input.salaryText ?? null,
      experienceLevel: input.experienceLevel ?? null,
      postedAt: input.postedAt ?? null,
      companyWebsite: input.companyWebsite ?? null,
      responsibilities: input.responsibilities ?? [],
      requirements: input.requirements ?? [],
      qualifications: input.qualifications ?? [],
      benefits: input.benefits ?? [],
      importedAt: new Date(),
    }).returning(extensionFields);
    return job as ExtensionJob;
  }

  async findBySourceUrl(ownerId: string, sourceUrl: string): Promise<ExtensionJob | null> {
    const normalized = normalizeJobSourceUrl(sourceUrl);
    if (!normalized) return null;
    const [job] = await this.database.select(extensionFields).from(jobs)
      .where(and(eq(jobs.ownerId, ownerId), eq(jobs.normalizedSourceUrl, normalized), isNull(jobs.archivedAt))).limit(1);
    return (job as ExtensionJob | undefined) ?? null;
  }

  async update(ownerId: string, id: string, input: Partial<JobInput>): Promise<Job | null> {
    const update = {
      ...input,
      ...(input.sourceUrl !== undefined ? { normalizedSourceUrl: normalizeJobSourceUrl(input.sourceUrl) } : {}),
      updatedAt: new Date(),
    };
    const [job] = await this.database.update(jobs).set(update)
      .where(and(eq(jobs.ownerId, ownerId), eq(jobs.id, id), isNull(jobs.archivedAt))).returning(fields);
    return job ?? null;
  }

  async archive(ownerId: string, id: string): Promise<boolean> {
    const [job] = await this.database.update(jobs).set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(jobs.ownerId, ownerId), eq(jobs.id, id), isNull(jobs.archivedAt))).returning({ id: jobs.id });
    return Boolean(job);
  }
}
