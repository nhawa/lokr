import { desc, relations, sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

export const resumes = pgTable(
  'resumes',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    label: text('label').notNull(),
    kind: text('kind').notNull().default('uploaded'),
    tailoredFromResumeId: text('tailored_from_resume_id'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('resumes_owner_active_idx')
      .on(table.ownerId, desc(table.updatedAt))
      .where(sql`${table.archivedAt} IS NULL`),
  ],
);

export const resumeVersions = pgTable(
  'resume_versions',
  {
    id: text('id').primaryKey(),
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    parsedText: text('parsed_text'),
    editedText: text('edited_text'),
    source: text('source').notNull().default('parsed'),
    extractionStatus: text('extraction_status').notNull(),
    extractionFailureCategory: text('extraction_failure_category'),
    reviewStatus: text('review_status').notNull(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    revision: text('revision').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('resume_versions_resume_id_version_unique').on(table.resumeId, table.version),
    index('resume_versions_resume_version_idx').on(table.resumeId, desc(table.version)),
    check('resume_versions_source_check', sql`${table.source} IN ('parsed', 'owner_edit')`),
    check('resume_versions_extraction_state_value_check', sql`${table.extractionStatus} IN ('queued', 'processing', 'ready', 'failed')`),
    check('resume_versions_extraction_failure_category_check', sql`${table.extractionFailureCategory} IS NULL OR ${table.extractionFailureCategory} IN ('unsupported_document', 'unreadable_document', 'processing_unavailable')`),
    check(
      'resume_versions_extraction_status_check',
      sql`(${table.extractionStatus} IN ('queued', 'processing') AND ${table.parsedText} IS NULL AND ${table.editedText} IS NULL AND ${table.extractionFailureCategory} IS NULL) OR (${table.extractionStatus} = 'failed' AND ${table.parsedText} IS NULL AND ${table.editedText} IS NULL AND ${table.extractionFailureCategory} IS NOT NULL) OR (${table.extractionStatus} = 'ready' AND (${table.parsedText} IS NOT NULL OR ${table.editedText} IS NOT NULL) AND ${table.extractionFailureCategory} IS NULL)`,
    ),
    check(
      'resume_versions_review_status_check',
      sql`(${table.reviewStatus} = 'reviewed' AND ${table.reviewedAt} IS NOT NULL) OR (${table.reviewStatus} IN ('not_ready', 'needs_review') AND ${table.reviewedAt} IS NULL)`,
    ),
  ],
);

export const resumeFiles = pgTable(
  'resume_files',
  {
    id: text('id').primaryKey(),
    versionId: text('version_id')
      .notNull()
      .unique()
      .references(() => resumeVersions.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    checksum: text('checksum').notNull(),
    byteSize: bigint('byte_size', { mode: 'bigint' }).notNull(),
    storageKey: text('storage_key').notNull().unique(),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('resume_files_byte_size_check', sql`${table.byteSize} > 0`)],
);

export const resumeExtractionJobs = pgTable(
  'resume_extraction_jobs',
  {
    id: text('id').primaryKey(),
    versionId: text('version_id')
      .notNull()
      .unique()
      .references(() => resumeVersions.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    attempts: integer('attempts').notNull().default(0),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    lockedBy: text('locked_by'),
    failureCategory: text('failure_category'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('resume_jobs_queue_idx')
      .on(table.status, table.createdAt)
      .where(sql`${table.status} = 'queued'`),
    check('resume_extraction_jobs_status_check', sql`${table.status} IN ('queued', 'processing', 'ready', 'failed')`),
    check('resume_extraction_jobs_attempts_check', sql`${table.attempts} >= 0`),
  ],
);

export const resumeAuditEvents = pgTable('resume_audit_events', {
  id: text('id').primaryKey(),
  resumeId: text('resume_id')
    .notNull()
    .references(() => resumes.id, { onDelete: 'cascade' }),
  versionId: text('version_id').references(() => resumeVersions.id, { onDelete: 'set null' }),
  ownerId: text('owner_id').notNull(),
  eventType: text('event_type').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const resumesRelations = relations(resumes, ({ many }) => ({
  versions: many(resumeVersions),
  auditEvents: many(resumeAuditEvents),
}));

export const resumeVersionsRelations = relations(resumeVersions, ({ one, many }) => ({
  resume: one(resumes, {
    fields: [resumeVersions.resumeId],
    references: [resumes.id],
  }),
  file: one(resumeFiles),
  extractionJob: one(resumeExtractionJobs),
  auditEvents: many(resumeAuditEvents),
}));

export const resumeFilesRelations = relations(resumeFiles, ({ one }) => ({
  version: one(resumeVersions, {
    fields: [resumeFiles.versionId],
    references: [resumeVersions.id],
  }),
}));

export const resumeExtractionJobsRelations = relations(resumeExtractionJobs, ({ one }) => ({
  version: one(resumeVersions, {
    fields: [resumeExtractionJobs.versionId],
    references: [resumeVersions.id],
  }),
}));

export const resumeAuditEventsRelations = relations(resumeAuditEvents, ({ one }) => ({
  resume: one(resumes, {
    fields: [resumeAuditEvents.resumeId],
    references: [resumes.id],
  }),
  version: one(resumeVersions, {
    fields: [resumeAuditEvents.versionId],
    references: [resumeVersions.id],
  }),
}));
