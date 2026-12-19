# Logical data model

All identifiers UUID/ULID. Timestamp fields UTC; display local time in UI. Sensitive contents remain private; avoid unbounded duplication of CV text.

| Entity | Essential fields | Relationships |
|---|---|---|
| `users` | `id`, `email/username`, `password_hash`, `created_at` | first install single owner |
| `resumes` | `id`, `user_id`, `label`, `created_at`, `archived_at` | versions |
| `resume_versions` | `id`, `resume_id`, `version`, `storage_key`, `mime_type`, `checksum`, `parsed_text`, `edited_text`, `created_at` | source for AI tasks |
| `jobs` | `id`, `user_id`, `company_name`, `title`, `source_url`, `description`, `location`, `archived_at` | applications |
| `applications` | `id`, `user_id`, `job_id`, `resume_version_id`, `status`, `applied_at`, `next_action_at` | events |
| `application_events` | `id`, `application_id`, `type`, `old_status`, `new_status`, `note`, `created_at` | immutable history |
| `ai_connections` | `id`, `user_id`, `kind`, `provider`, `model`, `is_default`, `created_at` | tasks |
| `ai_tasks` | `id`, `user_id`, `connection_id`, `type`, `status`, `input_refs`, `error_code`, `created_at`, `completed_at` | analyses/drafts |
| `cv_enrichment_jobs` | `id`, `owner_id`, `resume_id`, `resume_version_id`, `resume_revision`, `resume_text_hash`, consent provider/disclosure snapshot, `status`, lease fields, terminal timestamps, safe failure category | user-triggered enrichment source snapshots |
| `match_analyses` | `id`, `task_id`, `resume_version_id`, `job_id`, `rubric_json`, `score`, `schema_version` | explainable evidence |
| `tailored_drafts` | `id`, `owner_id`, job and CV version references, source revision and baseline text, generated/edited blocks and evidence, draft revision, review timestamp | separate, reviewable drafts; source CV stays unchanged |
| `interview_sessions` | `id`, `owner_id`, `application_id`, `model`, `result`, `answers`, `status`, `question_count`, `language`, `cv_source`, `answer_state`, `evaluations`, `completed_at`, `created_at`, `updated_at` | owner-scoped questions, evidence, answers, latest evaluations and completion state; see ADR-005 |

## CV API mapping

`/api/v1/resumes` represents logical `resumes`; list items contain label and latest-version lifecycle metadata only. `/versions` represents `resume_versions`. Version detail may expose safe original-document metadata and parsed/owner-edited content, but never `storage_key` or other filesystem details.

A version keeps extraction state separate from owner review state. Parsed text records extractor provenance; owner edits record owner-edit provenance. Updates and review confirmation use a revision token for optimistic concurrency and can record `reviewed_at`. ADR-004 accepts file-first: tailored drafts retain the reviewed source baseline for comparison, even if the original CV is edited later.

## Constraints

- Every user-owned record checked against owner in server-side queries, not just UI.
- Unique (`resume_id`, `version`); legacy `ai_connections` metadata keeps at most one default row per user as a read-only migration source; FK validity; indexed `user_id`, `status` and creation dates.
- Application and job are distinct: a saved job does not equal an application.
- AI tasks store source IDs and version rather than copies of secrets; safe structured output, retention and deletion policy.
- `ai_connections` stores legacy OpenAI provider metadata only for migration to the browser-local AI connections list. Multiple BYOK/CLI connections, the active selection, and all API keys remain only in browser-local storage and are never sent to the server.
- CV enrichment jobs bind a reviewed owned version's revision and SHA-256 text hash at creation, record explicit provider/disclosure consent, and never contain CV text or credentials. They transition `pending -> running -> completed|failed`, or `pending -> cancelled`; a worker must present an unexpired lease plus the original revision/hash snapshot to finish safely.
- Interview sessions store schema-bounded questions, evidence, owner-authored answers and the latest provider-authored evaluations; source CV/job text and provider credentials are not copied into the session. Every quoted excerpt is checked against the exact owned, reviewed source snapshot sent to the provider before insert. See ADR-005.
- Define cascade/restrict delete behavior carefully to avoid accidental CV loss.

## Migrations

Add versioned migrations from day 1. Backups must include both database and uploaded file volume. Schema names may change during implementation, but keep the domain distinctions.
