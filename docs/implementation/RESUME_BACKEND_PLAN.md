 # Resume Backend Implementation Plan

 ## Status
 Partially implemented. PostgreSQL-backed owner-scoped resume metadata, versions, queue/audit records, optimistic edit/review authorization, and the asynchronous route boundary are implemented. Durable private file storage, asynchronous extraction, authentication/CSRF, and complete database integration coverage remain incomplete.

 ## Scope
 The implementation covers private CV upload, persistent resume/version data, asynchronous PDF/DOCX text extraction, editing/review
 lifecycle, and export authorization. It does not include AI tailoring or a full authentication implementation beyond the owner-scoping
 boundary required by every API operation.

 ## Contract baseline
 The backend must preserve the contracts in:

 - `apps/web/src/lib/api-contract/resumes.ts`
 - `apps/web/src/lib/api-contract/problem.ts`
 - `docs/specs/API_CONTRACT.md`
 - `docs/specs/DATA_MODEL.md`

 All validation happens on the server. API failures use the standardized problem response shape and safe error codes.

 ## Phase 0 — Foundation

 ### Deliverables
 - Create the backend/domain module for resumes.
 - Add database and storage package boundaries.
 - Add authenticated owner context abstraction used by every repository method.
 - Add shared transaction and problem-response helpers.

 ### Acceptance criteria
 - No resume resource can be loaded or mutated without owner filtering.
 - Route handlers have no direct database queries or private-storage operations.

 ## Phase 1 — Persistence and migrations

 ### Tables
 - `resumes`: logical document, owner, display name, kind, optional tailored-CV source/version links, archival timestamps.
 - `resume_versions`: version number, extracted/edited Markdown, extraction lifecycle, review lifecycle, revision for optimistic
 concurrency.
 - `resume_files`: original file metadata, MIME/signature-derived format, checksum, byte size, private storage key.
 - `resume_extraction_jobs`: queue state, attempt count, processor metadata, locks and safe failure category.
 - `resume_audit_events`: auditable lifecycle events without document content or secrets.

 ### Constraints
 - Enforce the extraction state invariant in database/application validation:
   - `queued` and `processing`: no content or failure category.
   - `failed`: no content and a failure category is mandatory.
   - `ready`: content is mandatory and failure category is null.
 - Enforce review invariant:
   - `reviewed` requires `reviewed_at`.
   - `needs_review` requires `reviewed_at` to be null.
 - Add owner, active-listing, job-link, queue and version lookup indexes.

 ### Acceptance criteria
 - Migrations apply and rollback in a clean PostgreSQL instance.
 - Repository tests prove owner isolation and lifecycle constraint failures.

 ### Current milestone
 - The existing migration supplies the persistence tables; no migration was changed.
 - Resume creation persists metadata and audit events. Upload lifecycle persistence is available after a durable private storage adapter is configured; the default adapter rejects uploads safely.
 - Extraction is deliberately not started by uploads, so accepted upload versions remain queued.

 ## Phase 2 — Read APIs

 ### Deliverables
 - List resumes with pagination/filter/sort contract.
 - Get resume summary and version detail.
 - Get ready version content for editor/preview.
 - Map persistence entities to contract DTOs only at the service boundary.

 ### Acceptance criteria
 - Empty, missing, unauthorized, and invalid-query cases return standard problems.
 - No raw file-system path, internal exception, or document content is emitted in error details.

 ## Phase 3 — Private upload

 ### Flow
 1. Authenticate owner and parse bounded multipart request.
 2. Enforce size limit, extension allowlist, MIME check, and PDF/DOCX signature check server-side.
 3. Stream file to a private storage key; calculate checksum while streaming.
 4. In one transaction create file metadata, resume, initial resume version, audit event, and queued extraction job.
 5. Return upload/version DTO; never make the storage key public.

 ### Acceptance criteria
 - Invalid or disguised files do not enter private storage.
 - Upload failures clean up orphaned stored files or leave a recoverable cleanup record.

 ## Phase 4 — Asynchronous extraction

 ### Deliverables
 - Worker polls or receives queued jobs with safe locking.
 - PDF/DOCX processors normalize plain text to Markdown-safe source content.
 - Worker updates version and job atomically through `queued → processing → ready|failed`.
 - Failures are mapped to contract failure categories and safe user-facing problem details.

 ### Acceptance criteria
 - Retries are bounded and idempotent.
 - A job cannot be processed by two workers concurrently.
 - Failed extractions never expose processor stack traces to clients.

 ## Phase 5 — Editor and review APIs

 ### Deliverables
 - Update version content with revision/If-Match optimistic concurrency.
 - Content update increments revision, resets review state to `needs_review`, clears review timestamp, and writes audit event.
 - Review action marks a ready version as reviewed with owner/timestamp.

 ### Acceptance criteria
 - Stale edits return a conflict problem.
 - A failed, queued, or processing version cannot be reviewed.
 - Review status is authoritative server-side.

 ## Phase 6 — PDF export

 ### Deliverables
 - Replace client-authoritative Markdown export with a request keyed by persisted `resumeVersionId` and revision.
 - Verify ownership, ready extraction state, reviewed state, and requested revision before rendering.
 - Render only server-loaded content.
 - Return `export_unavailable` for controlled renderer failures.

 ### Acceptance criteria
 - A client cannot export arbitrary submitted Markdown by setting a boolean flag.
 - Renderer failures do not leak browser/process details.

 ## Phase 7 — Testing and operations

 ### Tests
 - Unit: schema parsing, state transitions, filename/content limits, problem mapping.
 - Repository: owner scoping, constraints, transactions, optimistic concurrency.
 - Integration: upload, extraction success/failure, editor, review, export authorization.
 - E2E: frontend loading/error/retry flow against API-backed data.

 ### Operations
 - Metrics for upload volume, extraction duration/failure category, queue depth and export failures.
 - Structured logs with identifiers only; never log CV content, tokens, or storage URLs.
 - Retention/cleanup worker for archived records and failed/orphaned uploads.
 - Backup/restore guidance for database plus private storage.

 ## Delivery order
 1. Phase 0 and 1
 2. Phase 2
 3. Phase 3
 4. Phase 4
 5. Phase 5
 6. Phase 6
 7. Phase 7

 A phase may be released only after its listed acceptance criteria and relevant automated tests pass.