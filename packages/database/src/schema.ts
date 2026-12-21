import { desc, relations, sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const authOwner = pgTable('auth_owner', {
  singleton: integer('singleton').primaryKey().default(1),
  ownerId: text('owner_id').notNull().unique(),
  passwordSalt: text('password_salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check('auth_owner_singleton_check', sql`${table.singleton} = 1`),
  check('auth_owner_failed_attempts_check', sql`${table.failedAttempts} >= 0`),
]);

export const authSessions = pgTable('auth_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  ownerId: text('owner_id').notNull().references(() => authOwner.ownerId, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('auth_sessions_expires_at_idx').on(table.expiresAt),
]);

export const jobs = pgTable('jobs', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  title: text('title').notNull(),
  company: text('company_name').notNull(),
  description: text('description').notNull().default(''),
  sourceUrl: text('source_url').notNull().default(''),
  location: text('location'),
  normalizedSourceUrl: text('normalized_source_url'),
  sourcePlatform: text('source_platform'),
  employmentType: text('employment_type'),
  workplaceType: text('workplace_type'),
  salaryText: text('salary_text'),
  experienceLevel: text('experience_level'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  companyWebsite: text('company_website'),
  responsibilities: jsonb('responsibilities').$type<string[]>(),
  requirements: jsonb('requirements').$type<string[]>(),
  qualifications: jsonb('qualifications').$type<string[]>(),
  benefits: jsonb('benefits').$type<string[]>(),
  importedAt: timestamp('imported_at', { withTimezone: true }),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('jobs_owner_active_idx').on(table.ownerId, desc(table.updatedAt)).where(sql`${table.archivedAt} IS NULL`),
  uniqueIndex('jobs_owner_source_url_unique')
    .on(table.ownerId, table.normalizedSourceUrl)
    .where(sql`${table.normalizedSourceUrl} IS NOT NULL AND ${table.archivedAt} IS NULL`),
  check('jobs_source_platform_check', sql`${table.sourcePlatform} IS NULL OR ${table.sourcePlatform} IN ('linkedin', 'jobstreet', 'indeed', 'glints', 'company_website', 'other')`),
  check('jobs_employment_type_check', sql`${table.employmentType} IS NULL OR ${table.employmentType} IN ('full_time', 'part_time', 'contract', 'internship', 'temporary', 'other')`),
  check('jobs_workplace_type_check', sql`${table.workplaceType} IS NULL OR ${table.workplaceType} IN ('remote', 'hybrid', 'on_site', 'unspecified')`),
  check('jobs_experience_level_check', sql`${table.experienceLevel} IS NULL OR ${table.experienceLevel} IN ('entry', 'mid', 'senior', 'lead', 'unspecified')`),
]);

export const extensionAuthCodes = pgTable('extension_auth_codes', {
  id: text('id').primaryKey(),
  codeHash: text('code_hash').notNull().unique(),
  ownerId: text('owner_id').notNull().references(() => authOwner.ownerId, { onDelete: 'cascade' }),
  codeChallenge: text('code_challenge').notNull(),
  state: text('state').notNull(),
  redirectUri: text('redirect_uri').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('extension_auth_codes_expires_at_idx').on(table.expiresAt),
]);

export const extensionRefreshTokens = pgTable('extension_refresh_tokens', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  ownerId: text('owner_id').notNull().references(() => authOwner.ownerId, { onDelete: 'cascade' }),
  familyId: text('family_id').notNull(),
  replacedByHash: text('replaced_by_hash'),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
});

export const extensionAccessTokens = pgTable('extension_access_tokens', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  ownerId: text('owner_id').notNull().references(() => authOwner.ownerId, { onDelete: 'cascade' }),
  familyId: text('family_id').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('extension_access_tokens_expires_at_idx').on(table.expiresAt),
]);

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
    check('resume_versions_extraction_state_value_check', sql`${table.extractionStatus} IN ('queued', 'processing', 'ready', 'failed', 'cancelled')`),
    check('resume_versions_extraction_failure_category_check', sql`${table.extractionFailureCategory} IS NULL OR ${table.extractionFailureCategory} IN ('unsupported_document', 'unreadable_document', 'processing_unavailable', 'transient_parser_failure')`),
    check(
      'resume_versions_extraction_status_check',
      sql`(${table.extractionStatus} IN ('queued', 'processing', 'cancelled') AND ${table.parsedText} IS NULL AND ${table.editedText} IS NULL AND ${table.extractionFailureCategory} IS NULL) OR (${table.extractionStatus} = 'failed' AND ${table.parsedText} IS NULL AND ${table.editedText} IS NULL AND ${table.extractionFailureCategory} IS NOT NULL) OR (${table.extractionStatus} = 'ready' AND (${table.parsedText} IS NOT NULL OR ${table.editedText} IS NOT NULL) AND ${table.extractionFailureCategory} IS NULL)`,
    ),
    check(
      'resume_versions_review_status_check',
      sql`(${table.reviewStatus} = 'reviewed' AND ${table.reviewedAt} IS NOT NULL) OR (${table.reviewStatus} IN ('not_ready', 'needs_review') AND ${table.reviewedAt} IS NULL)`,
    ),
  ],
);

export const aiMatchTasks = pgTable('ai_match_tasks', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  jobId: text('job_id').notNull().references(() => jobs.id),
  resumeId: text('resume_id').notNull().references(() => resumes.id),
  resumeVersionId: text('resume_version_id').notNull().references(() => resumeVersions.id),
  model: text('model').notNull(),
  status: text('status').notNull().default('pending'),
  score: integer('score'),
  result: jsonb('result').$type<Record<string, unknown>>(),
  failureCode: text('failure_code'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  failedAt: timestamp('failed_at', { withTimezone: true }),
}, (table) => [
  index('ai_match_tasks_owner_created_idx').on(table.ownerId, desc(table.createdAt), desc(table.id)),
  check('ai_match_tasks_result_check', sql`${table.result} IS NULL OR (jsonb_typeof(${table.result}) = 'object' AND octet_length(${table.result}::text) <= 65536)`),
  check('ai_match_tasks_score_check', sql`${table.score} IS NULL OR ${table.score} BETWEEN 0 AND 100`),
  check('ai_match_tasks_state_check', sql`(${table.status} = 'pending' AND ${table.score} IS NULL AND ${table.result} IS NULL AND ${table.failureCode} IS NULL AND ${table.completedAt} IS NULL AND ${table.failedAt} IS NULL) OR (${table.status} = 'completed' AND ${table.result} IS NOT NULL AND ${table.failureCode} IS NULL AND ${table.completedAt} IS NOT NULL AND ${table.failedAt} IS NULL) OR (${table.status} = 'failed' AND ${table.score} IS NULL AND ${table.result} IS NULL AND ${table.failureCode} IS NOT NULL AND ${table.failureCode} IN ('provider_error', 'timeout', 'network_error', 'invalid_response', 'internal_error', 'interrupted') AND ${table.completedAt} IS NULL AND ${table.failedAt} IS NOT NULL)`),
]);

export const applications = pgTable('applications', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  jobId: text('job_id').notNull().references(() => jobs.id),
  resumeVersionId: text('resume_version_id').notNull().references(() => resumeVersions.id),
  tailoredCv: jsonb('tailored_cv').$type<{ draftId: string; revision: string; text: string; reviewedAt: string | null }>(),
  status: text('status').notNull().default('saved'),
  nextActionText: text('next_action_text'),
  nextActionDueAt: timestamp('next_action_due_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('applications_owner_updated_idx').on(table.ownerId, desc(table.updatedAt)),
  check('applications_status_check', sql`${table.status} IN ('saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn')`),
  check('applications_next_action_check', sql`(${table.nextActionText} IS NULL AND ${table.nextActionDueAt} IS NULL) OR (${table.nextActionText} IS NOT NULL AND length(btrim(${table.nextActionText})) BETWEEN 1 AND 1000)`),
]);

export const interviewSessions = pgTable('interview_sessions', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  applicationId: text('application_id').notNull().references(() => applications.id),
  model: text('model').notNull(),
  result: jsonb('result').$type<InterviewResult>().notNull(),
  answers: jsonb('answers').$type<string[]>().notNull(),
  status: text('status').$type<'legacy' | 'in_progress' | 'completed'>().notNull().default('legacy'),
  questionCount: integer('question_count'),
  language: text('language').$type<'job' | 'id' | 'en'>(),
  cvSource: text('cv_source').$type<'tailored' | 'source'>(),
  answerState: jsonb('answer_state').$type<AnswerState[]>(),
  evaluations: jsonb('evaluations').$type<(AnswerEvaluation | null)[]>(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index('interview_sessions_owner_created_idx').on(table.ownerId, desc(table.createdAt), desc(table.id)),
  index('interview_sessions_application_idx').on(table.ownerId, table.applicationId, desc(table.createdAt), desc(table.id)),
  check('interview_sessions_result_check', sql`jsonb_typeof(${table.result}) = 'object' AND octet_length(${table.result}::text) <= 131072`),
  check('interview_sessions_answers_check', sql`jsonb_typeof(${table.answers}) = 'array' AND octet_length(${table.answers}::text) <= 1048576`),
  check('interview_sessions_status_check', sql`${table.status} IN ('legacy', 'in_progress', 'completed')`),
  check('interview_sessions_question_count_check', sql`${table.questionCount} IS NULL OR ${table.questionCount} BETWEEN 4 AND 12`),
  check('interview_sessions_language_check', sql`${table.language} IS NULL OR ${table.language} IN ('job', 'id', 'en')`),
  check('interview_sessions_cv_source_check', sql`${table.cvSource} IS NULL OR ${table.cvSource} IN ('tailored', 'source')`),
  check('interview_sessions_answer_state_check', sql`${table.answerState} IS NULL OR jsonb_typeof(${table.answerState}) = 'array'`),
  check('interview_sessions_evaluations_check', sql`${table.evaluations} IS NULL OR jsonb_typeof(${table.evaluations}) = 'array'`),
  check('interview_sessions_shape_check', sql`(${table.status} = 'legacy' AND ${table.answerState} IS NULL AND ${table.evaluations} IS NULL AND ${table.completedAt} IS NULL) OR (${table.status} IN ('in_progress', 'completed') AND ${table.questionCount} IS NOT NULL AND ${table.language} IS NOT NULL AND ${table.cvSource} IS NOT NULL AND ${table.answerState} IS NOT NULL AND ${table.evaluations} IS NOT NULL)`),
]);

export type InterviewTips = {
  lookingFor: string; pointsToCover: string[]; framework: string;
  industry: { metrics: string[]; tools: string[]; terminology: string[] };
  mistakes: string[]; proTip: string;
};
export type AnswerEvaluation = {
  score: number; strengths: string[]; improvements: string[]; missingPoints: string[];
  relevance: string; relevanceScore: number; suggestedAnswer: string;
};
export type AnswerState = 'draft' | 'submitted' | 'evaluated';
export type InterviewResult = { questions: { question: string; rationale: string; talkingPoints: string[]; answerType?: 'experience' | 'technical' | 'gap'; answerStructure: string; jobEvidence: string; cvEvidence: string; tips?: InterviewTips }[] };

export type TailoredBlock = {
  text: string;
  evidence: string | null;
  hidden?: boolean;
  structure?: {
    sectionId: string;
    heading: string | null;
    sectionKind: 'header' | 'section' | 'experience';
    blockKind: 'paragraph' | 'bullet_list' | 'experience';
    itemEvidence?: (string | null)[];
  };
};

export const tailoredDrafts = pgTable('tailored_drafts', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  jobId: text('job_id').notNull().references(() => jobs.id),
  resumeId: text('resume_id').notNull().references(() => resumes.id),
  resumeVersionId: text('resume_version_id').notNull().references(() => resumeVersions.id),
  sourceRevision: text('source_revision').notNull(),
  sourceText: text('source_text').notNull(),
  model: text('model').notNull(),
  revision: text('revision').notNull(),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  blocks: jsonb('blocks').$type<TailoredBlock[]>().notNull(),
  coverLetter: text('cover_letter'),
}, (table) => [
  index('tailored_drafts_owner_job_created_idx').on(table.ownerId, table.jobId, desc(table.createdAt), desc(table.id)),
  check('tailored_drafts_blocks_check', sql`CASE WHEN jsonb_typeof(${table.blocks}) = 'array' THEN jsonb_array_length(${table.blocks}) BETWEEN 1 AND 50 ELSE false END`),
]);

export const applicationEvents = pgTable('application_events', {
  id: text('id').primaryKey(),
  applicationId: text('application_id').notNull().references(() => applications.id),
  type: text('type').notNull(),
  oldStatus: text('old_status'),
  newStatus: text('new_status'),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
}, (table) => [
  index('application_events_application_created_idx').on(table.applicationId, table.createdAt, table.id),
  check('application_events_shape_check', sql`(${table.type} = 'created' AND ${table.oldStatus} IS NULL AND ${table.newStatus} IS NOT NULL AND ${table.newStatus} = 'saved' AND ${table.note} IS NULL) OR (${table.type} = 'status_changed' AND ${table.oldStatus} IS NOT NULL AND ${table.newStatus} IS NOT NULL AND ${table.oldStatus} IN ('saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn') AND ${table.newStatus} IN ('saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn') AND ${table.note} IS NULL) OR (${table.type} = 'note' AND ${table.oldStatus} IS NULL AND ${table.newStatus} IS NULL AND ${table.note} IS NOT NULL)`),
]);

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
    manualRetries: integer('manual_retries').notNull().default(0),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    lockedBy: text('locked_by'),
    leaseToken: text('lease_token'),
    parserRequestId: text('parser_request_id'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    failureCategory: text('failure_category'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('resume_jobs_queue_idx')
      .on(table.status, table.createdAt)
      .where(sql`${table.status} = 'queued'`),
    check('resume_extraction_jobs_status_check', sql`${table.status} IN ('queued', 'processing', 'ready', 'failed', 'cancelled')`),
    check('resume_extraction_jobs_attempts_check', sql`${table.attempts} >= 0`),
    check('resume_extraction_jobs_manual_retries_check', sql`${table.manualRetries} >= 0`),
  ],
);

export const aiConnections = pgTable(
  'ai_connections',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    kind: text('kind').notNull(),
    provider: text('provider').notNull(),
    model: text('model'),
    isDefault: integer('is_default').notNull().default(0),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastTestStatus: text('last_test_status'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ai_connections_owner_updated_idx').on(table.ownerId, desc(table.updatedAt)),
    index('ai_connections_owner_default_unique')
      .on(table.ownerId)
      .where(sql`${table.isDefault} = 1`),
    check('ai_connections_kind_check', sql`${table.kind} = 'api'`),
    check('ai_connections_default_check', sql`${table.isDefault} IN (0, 1)`),
    check(
      'ai_connections_test_status_check',
      sql`${table.lastTestStatus} IS NULL OR ${table.lastTestStatus} IN ('succeeded', 'failed')`,
    ),
  ],
);

export const cvEnrichmentJobs = pgTable(
  'cv_enrichment_jobs',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'restrict' }),
    resumeVersionId: text('resume_version_id')
      .notNull()
      .references(() => resumeVersions.id, { onDelete: 'restrict' }),
    resumeRevision: text('resume_revision').notNull(),
    resumeTextHash: text('resume_text_hash').notNull(),
    consentProvider: text('consent_provider').notNull(),
    consentDataLeavesMachine: integer('consent_data_leaves_machine').notNull(),
    executionMode: text('execution_mode').notNull().default('runner'),
    localImportNonceHash: text('local_import_nonce_hash'),
    localImportExpiresAt: timestamp('local_import_expires_at', { withTimezone: true }),
    schemaVersion: integer('schema_version').notNull().default(1),
    status: text('status').notNull().default('pending'),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    lockedBy: text('locked_by'),
    leaseToken: text('lease_token'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    failedAt: timestamp('failed_at', { withTimezone: true }),
    failureCategory: text('failure_category'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('cv_enrichment_jobs_owner_status_created_idx').on(table.ownerId, table.status, desc(table.createdAt)),
    index('cv_enrichment_jobs_version_idx').on(table.resumeVersionId),
    index('cv_enrichment_jobs_pending_queue_idx')
      .on(table.createdAt)
      .where(sql`${table.status} = 'pending'`),
    check('cv_enrichment_jobs_schema_version_check', sql`${table.schemaVersion} = 1`),
    check('cv_enrichment_jobs_consent_provider_check', sql`${table.consentProvider} = 'openai'`),
    check('cv_enrichment_jobs_consent_data_leaves_machine_check', sql`${table.consentDataLeavesMachine} = 1`),
    check('cv_enrichment_jobs_execution_mode_check', sql`${table.executionMode} IN ('runner', 'local_import')`),
    check('cv_enrichment_jobs_local_import_check', sql`(${table.executionMode} = 'runner' AND ${table.localImportNonceHash} IS NULL AND ${table.localImportExpiresAt} IS NULL) OR (${table.executionMode} = 'local_import' AND ${table.localImportNonceHash} IS NOT NULL AND ${table.localImportExpiresAt} IS NOT NULL) OR (${table.executionMode} = 'local_import' AND ${table.status} = 'imported' AND ${table.localImportNonceHash} IS NULL AND ${table.localImportExpiresAt} IS NULL)`),
    check('cv_enrichment_jobs_status_check', sql`${table.status} IN ('pending', 'running', 'completed', 'failed', 'cancelled', 'imported')`),
    check(
      'cv_enrichment_jobs_lifecycle_check',
      sql`(${table.status} = 'pending' AND ${table.cancelledAt} IS NULL AND ${table.completedAt} IS NULL AND ${table.failedAt} IS NULL AND ${table.failureCategory} IS NULL AND ${table.lockedAt} IS NULL AND ${table.lockedBy} IS NULL AND ${table.leaseToken} IS NULL AND ${table.leaseExpiresAt} IS NULL) OR (${table.status} = 'running' AND ${table.cancelledAt} IS NULL AND ${table.completedAt} IS NULL AND ${table.failedAt} IS NULL AND ${table.failureCategory} IS NULL AND ${table.lockedAt} IS NOT NULL AND ${table.lockedBy} IS NOT NULL AND ${table.leaseToken} IS NOT NULL AND ${table.leaseExpiresAt} IS NOT NULL) OR (${table.status} = 'completed' AND ${table.cancelledAt} IS NULL AND ${table.completedAt} IS NOT NULL AND ${table.failedAt} IS NULL AND ${table.failureCategory} IS NULL AND ${table.lockedAt} IS NULL AND ${table.lockedBy} IS NULL AND ${table.leaseToken} IS NULL AND ${table.leaseExpiresAt} IS NULL) OR (${table.status} = 'failed' AND ${table.cancelledAt} IS NULL AND ${table.completedAt} IS NULL AND ${table.failedAt} IS NOT NULL AND ${table.failureCategory} IS NOT NULL AND ${table.lockedAt} IS NULL AND ${table.lockedBy} IS NULL AND ${table.leaseToken} IS NULL AND ${table.leaseExpiresAt} IS NULL) OR (${table.status} = 'cancelled' AND ${table.cancelledAt} IS NOT NULL AND ${table.completedAt} IS NULL AND ${table.failedAt} IS NULL AND ${table.failureCategory} IS NULL AND ${table.lockedAt} IS NULL AND ${table.lockedBy} IS NULL AND ${table.leaseToken} IS NULL AND ${table.leaseExpiresAt} IS NULL) OR (${table.status} = 'imported' AND ${table.cancelledAt} IS NULL AND ${table.completedAt} IS NOT NULL AND ${table.failedAt} IS NULL AND ${table.failureCategory} IS NULL AND ${table.lockedAt} IS NULL AND ${table.lockedBy} IS NULL AND ${table.leaseToken} IS NULL AND ${table.leaseExpiresAt} IS NULL)`,
    ),
  ],
);

export const cvEnrichmentArtifacts = pgTable(
  'cv_enrichment_artifacts',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .unique()
      .references(() => cvEnrichmentJobs.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id').notNull(),
    resumeId: text('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'restrict' }),
    resumeVersionId: text('resume_version_id')
      .notNull()
      .references(() => resumeVersions.id, { onDelete: 'restrict' }),
    resumeRevision: text('resume_revision').notNull(),
    resumeTextHash: text('resume_text_hash').notNull(),
    provider: text('provider').notNull(),
    model: text('model'),
    cliVersion: text('cli_version'),
    schemaVersion: integer('schema_version').notNull().default(1),
    output: text('output').notNull(),
    provenance: text('provenance').notNull(),
    reviewStatus: text('review_status').notNull().default('needs_review'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('cv_enrichment_artifacts_owner_imported_idx').on(table.ownerId, desc(table.importedAt)),
    check('cv_enrichment_artifacts_schema_version_check', sql`${table.schemaVersion} = 1`),
    check('cv_enrichment_artifacts_review_status_check', sql`${table.reviewStatus} IN ('needs_review', 'reviewed')`),
    check(
      'cv_enrichment_artifacts_review_lifecycle_check',
      sql`(${table.reviewStatus} = 'needs_review' AND ${table.reviewedAt} IS NULL) OR (${table.reviewStatus} = 'reviewed' AND ${table.reviewedAt} IS NOT NULL)`,
    ),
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
  cvEnrichmentJobs: many(cvEnrichmentJobs),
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

export const cvEnrichmentJobsRelations = relations(cvEnrichmentJobs, ({ one }) => ({
  resume: one(resumes, {
    fields: [cvEnrichmentJobs.resumeId],
    references: [resumes.id],
  }),
  resumeVersion: one(resumeVersions, {
    fields: [cvEnrichmentJobs.resumeVersionId],
    references: [resumeVersions.id],
  }),
  artifact: one(cvEnrichmentArtifacts),
}));

export const cvEnrichmentArtifactsRelations = relations(cvEnrichmentArtifacts, ({ one }) => ({
  job: one(cvEnrichmentJobs, {
    fields: [cvEnrichmentArtifacts.jobId],
    references: [cvEnrichmentJobs.id],
  }),
  resume: one(resumes, {
    fields: [cvEnrichmentArtifacts.resumeId],
    references: [resumes.id],
  }),
  resumeVersion: one(resumeVersions, {
    fields: [cvEnrichmentArtifacts.resumeVersionId],
    references: [resumeVersions.id],
  }),
}));

export const aiConnectionSnapshotColumns = {
  id: aiConnections.id,
  ownerId: aiConnections.ownerId,
  kind: aiConnections.kind,
  provider: aiConnections.provider,
  model: aiConnections.model,
  isDefault: aiConnections.isDefault,
  lastTestedAt: aiConnections.lastTestedAt,
  lastTestStatus: aiConnections.lastTestStatus,
  createdAt: aiConnections.createdAt,
  updatedAt: aiConnections.updatedAt,
};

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
