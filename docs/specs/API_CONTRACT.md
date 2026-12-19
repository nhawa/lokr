# HTTP API contract

All owner routes require authorization. Cookie-authenticated mutations require CSRF protection. `/api/v1` is the versioned public API namespace. Schemas in `apps/web/src/lib/api-contract` define transport validation only; they do not implement authorization, persistence, extraction, rate limiting, or storage.

## Owner authentication

`GET /api/auth/status` returns setup and session state. `POST /api/auth/setup` and `POST /api/auth/login` accept `{ "password": "..." }`; successful requests set an HttpOnly session cookie. `POST /api/auth/logout` revokes the session. Mutations require an `Origin` matching `APP_BASE_URL`; a client-supplied owner header is never authentication.

## Problem details

Errors use `application/problem+json` and RFC 9457-style fields:

```json
{
  "type": "https://lokr.local/problems/validation_failed",
  "title": "Validation failed",
  "status": 400,
  "code": "validation_failed",
  "detail": "One or more fields are invalid.",
  "requestId": "request_12345678",
  "issues": [{ "path": "filename", "code": "custom", "message": "Filename extension must match the declared MIME type." }]
}
```

Supported codes: `malformed_request` (400), `validation_failed` (400), `export_request_invalid` (400), `upload_too_large` (413), `unsupported_media_type` (415), `invalid_file_signature` (422), `extraction_failed` (422), `not_found` (404), `conflict` (409), `extraction_unavailable` (503), `export_unavailable` (503), and `internal_error` (500). Problems never include request bodies, document bytes/text, storage keys, secrets, stack traces, or parser/browser details.

## AI connections v1

`GET /api/v1/ai-connections` returns legacy OpenAI provider metadata only: `id`, `kind`, `provider`, `model`, `isDefault`, and safe test-status timestamps. The endpoint is read-only and exists as a one-time migration source for the browser-local AI connections list; `PUT /api/v1/ai-connections` is not provided. Multiple BYOK/CLI connections, their active selection, OpenRouter/9Router/custom configuration, and all API keys remain in browser-local storage and are never sent to this endpoint or persisted by the server.

## CV enrichment jobs v1

`POST /api/v1/cv-enrichment-jobs` creates a pending, owner-scoped enrichment job only; it does not invoke an AI provider or CLI. The request is `{ resumeId, resumeVersionId, revision, consent: { provider: "openai", dataLeavesMachine: true } }`. The server resolves the owned, reviewed source version and stores its current revision and SHA-256 text hash with the explicit consent snapshot. The response includes the opaque job ID, source IDs, revision, text hash, status and timestamps; it excludes CV text and any credentials.
The running worker does not process these enrichment jobs; creating a job does not currently produce AI output and it can remain pending.

`POST /api/v1/cv-enrichment-jobs/{jobId}/cancel` cancels only a pending job owned by the authenticated owner. An unknown, foreign, or non-pending job returns `not_found`.

`POST /api/v1/cv-enrichment-jobs/local-import-manifest` issues a local-import manifest for an owned, reviewed source version. The request is `{ resumeId, resumeVersionId, revision }`; unknown fields, paths, credentials, text, and client-supplied expiry values are rejected. The server creates a pending `local_import` job bound to the source revision and SHA-256 text hash, generates a cryptographically random nonce, persists only its SHA-256 hash and a fixed 15-minute expiry, and returns `{ jobId, nonce, expiresAt, source: { resumeId, resumeVersionId, revision, textHash } }`. The response contains no CV text, filesystem paths, stored nonce hash, or credentials.


## AI match tasks v1

`POST /api/v1/ai-match-tasks` requires a trusted authenticated session and accepts `{ "jobId", "resumeId", "resumeVersionId", "model", "consent": true }`. It creates an owner-scoped `pending` history record only when the job and ready, reviewed CV version belong to the owner. The browser invokes the selected provider directly; this endpoint never receives the CV text, job description, or API key.

The browser completes a task with `PATCH /api/v1/ai-match-tasks/{id}` and `{ "result": { "criteria": [...] } }`, or marks it failed with `{ "failureCode": "provider_error" | "timeout" | "network_error" | "invalid_response" | "internal_error" | "interrupted" }`. The server verifies quoted job requirements and CV evidence against the currently stored owner data, recomputes the deterministic heuristic score, and only accepts a transition from `pending`. Provider bodies and exception details are not stored. `GET /api/v1/ai-match-tasks` returns the newest 50 owner-scoped records; it marks pending tasks older than two minutes as failed with `failureCode: "interrupted"` because browser-direct tasks have no server worker. `DELETE /api/v1/ai-match-tasks/{id}` deletes one owner's history record.

Each history record contains task/source identifiers, job and CV labels/version, model, `pending`/`completed`/`failed` status, validated criteria and exact quoted evidence on success, score, safe failure code, and timestamps. It never includes source CV text, job description, API keys, or raw provider responses. Quoted evidence is private data retained in PostgreSQL until the owner deletes the record.

For a provider-supplied CV quotation that cannot be verified, the browser marks the criterion `unclear` with empty evidence and `evidenceIssue: "unverified_provider_quote"`. The server accepts that marker only for an unclear criterion with empty evidence; it is excluded from the score. The unverified provider text is not saved.

## Interview sessions v1

`GET /api/v1/interview-sessions` returns `{ "data": [InterviewSession] }` for the authenticated owner. Legacy `POST` accepts `{ applicationId, model, consent: true, result }`; run `POST` accepts `{ applicationId, model, consent: true, questionCount, language, cvSource, result }`, with 4–12 questions, language `job|id|en`, CV source `tailored|source`, and per-question tips. Both create a session (201). A run records draft/submitted/evaluated answer state and the latest evaluation per question; all questions must be evaluated before completion. Result size is at most 65,536 bytes.

The application must be owned and active and its source CV must be ready and reviewed. A run with `cvSource: tailored` requires a Tailored CV Snapshot. Evidence is checked against the exact CV text sent by the browser (Tailored CV Snapshot when selected, otherwise the reviewed Source CV) and the saved job description. Missing/archived/unowned/unreviewed sources return 404; invalid consent, schema, evidence or question count returns 400. The browser sends the CV, job, questions, tips and each answer directly to the selected provider after disclosure and consent; the server receives validated questions and evaluations, never source text or API keys.

`PATCH /api/v1/interview-sessions/{id}/answer` accepts `{ index, text }`, with a zero-based question index and answer text up to 10,000 characters. `PATCH /api/v1/interview-sessions/{id}/evaluation` accepts `{ index, evaluation }`; scores are integer heuristic estimates from 0 to 100, and each evaluation replaces the previous one for that question. Invalid indices return 400; inactive sessions or answers not submitted return 409. `PATCH /api/v1/interview-sessions/{id}` remains available for legacy sessions only. `DELETE` removes only the owner's session and returns 204. Mutations require an authenticated owner and trusted origin.

## Tailored CVs v1

`POST /api/v1/tailored-cvs` accepts `{ jobId, resumeId, resumeVersionId, sourceRevision, model, consent: true, blocks: [{ text, evidence }] }` and saves a separate draft (201). Creation requires an owned active job and a ready, reviewed CV with the given source revision. `evidence` is either null or an exact source excerpt; a mismatched excerpt returns 400. The server reads and stores the reviewed source snapshot for comparison; the request does not carry credentials or the full source as a separate field.

`GET /api/v1/tailored-cvs?jobId=…` lists an owner's drafts without source snapshots; `GET /api/v1/tailored-cvs/{draftId}` returns an owned draft with its source snapshot. `PATCH` accepts `{ revision, blocks: [{ text }] }`, clears outdated evidence and review, and returns a new revision. `POST /api/v1/tailored-cvs/{draftId}/review` requires `{ revision, confirm: true }` after the owner reviews every claim, including blocks without evidence. `GET /api/v1/tailored-cvs/{draftId}/export?revision=…` returns a PDF of the saved reviewed draft only. Stale revisions and export before review return 409; missing or foreign records return 404. `DELETE /api/v1/tailored-cvs/{draftId}` returns 204 and leaves the source intact.

## Jobs v1

Jobs are saved opportunities, distinct from applications. `GET /api/v1/jobs` returns `{ "data": [{ "id", "title", "company", "description", "sourceUrl" }] }` for the authenticated owner, excluding archived jobs. `POST /api/v1/jobs` accepts `{ "title", "company", "description", "sourceUrl" }` and returns the created job (201). `PATCH /api/v1/jobs/{id}` accepts those fields, wholly or partially, and returns the updated job. `DELETE /api/v1/jobs/{id}` archives the job and returns 204. Missing, archived, and other owners' jobs return 404.

Title and company are required nonempty strings; description and source URL default to empty strings when omitted. Source URLs, when present, must use HTTP or HTTPS without credentials. Unknown fields are rejected. Mutations require the authenticated owner and a trusted origin.

## Applications v1

Applications are distinct from saved jobs. `GET /api/v1/applications` returns `{ "data": [Application] }`. `POST /api/v1/applications` accepts `{ "jobId", "resumeVersionId" }` and creates an application with status `saved` (201). Both references must belong to the authenticated owner and the job and resume must not be archived; missing or unowned references return 404.

`GET /api/v1/applications/{id}` returns an Application with an `events` array. `PATCH /api/v1/applications/{id}` accepts `{ "status"?, "note"?, "nextAction"? }` and returns the updated Application. At least one field is required; notes must be nonempty, at most 10,000 characters, and contain no null characters. `nextAction` is either null (clear the action) or `{ "text": string, "dueAt": string | null }`: text is trimmed, nonempty, at most 1,000 characters, and contains no null characters; dueAt is an ISO 8601 timestamp with timezone or null. Unknown fields are rejected. Missing or unowned applications return 404. Mutations require a trusted origin.

Application detail also includes `job.description`, `job.sourceUrl` (empty when no posting URL is saved), and `match`, the latest completed CV Match for the same owner, job, and source CV version. `match` is null when no result exists; otherwise it contains `score` (0–100 or null), `completedAt`, and `result.criteria` with requirements, statuses, and CV evidence. Viewing the result does not run an analysis or assess the tailored CV snapshot.

An Application contains `id`, `jobId`, `resumeVersionId`, `status`, `nextAction`, `createdAt`, `updatedAt`, `job: { title, company }`, and `resume: { label, version }`. `nextAction` is null until explicitly entered. Status is one of `saved`, `applied`, `screening`, `interview`, `offer`, `rejected`, or `withdrawn`. Timestamps are ISO 8601 UTC. An event contains `id`, `type`, `oldStatus`, `newStatus`, `note`, and `createdAt`; the status and note fields are nullable. Creation adds a `created` event, actual status changes add a `status_changed` event, and each note adds a `note` event. Status updates and their events are atomic. Archiving a linked job does not remove its applications or history.

## Dashboard v1

`GET /api/v1/dashboard` returns `{ "activity": [...], "tasks": [...] }` scoped to the authenticated owner. Activity contains at most the ten most recent application events, newest first, each with `id`, `applicationId`, `type`, `oldStatus`, `newStatus`, `note`, `createdAt`, and `job: { title, company }`. Tasks contain every explicitly entered, uncleared next action as `{ applicationId, text, dueAt, job: { title, company } }`, sorted by due time ascending with undated actions last. Archived jobs retain their applications, activity, and actions.

## CV/Resume v1

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/v1/resumes` | query: `cursor`, `limit` (1–100), `direction` | paginated resume summaries |
| POST | `/api/v1/resumes` | JSON `{ label, idempotencyKey? }` | resume summary |
| GET | `/api/v1/resumes/{resumeId}/versions` | — | version details, newest first |
| POST | `/api/v1/resumes/{resumeId}/versions` | `multipart/form-data`: file plus validated metadata | version summary |
| GET | `/api/v1/resumes/{resumeId}/versions/{versionId}` | — | version detail |
| PATCH | `/api/v1/resumes/{resumeId}/versions/{versionId}/content` | JSON `{ text, source, revision }` | version detail |
| POST | `/api/v1/resumes/{resumeId}/versions/{versionId}/review` | JSON `{ revision, confirm: true }` | version detail |
| POST | `/api/v1/resumes/{resumeId}/versions/{versionId}/reprocess` | JSON `{ revision }` | queued candidate version detail (202) |

Resume collection responses are `{ "data": [...], "page": { "nextCursor": null, "limit": 25 } }`. Version history responses are `{ "data": [...] }`. IDs, cursors, revision tokens, and request IDs are opaque. Timestamps are ISO 8601 UTC. Create/upload calls accept an optional idempotency key; implementations must bind it to the authenticated owner and request semantics.

Resume summaries intentionally exclude parsed and edited text. Version detail includes original document metadata (`filename`, MIME type, byte size, checksum, upload timestamp), extraction and review state, and content only when available. Storage paths and keys are never public.

Lifecycle enums are extraction: `queued`, `processing`, `ready`, `failed`; review: `not_ready`, `needs_review`, `reviewed`. Review can be confirmed only after extraction is ready and with the current revision. For ready content, `needs_review` returns `reviewedAt: null`; `reviewed` returns a UTC review completion timestamp. Content sources are `parsed` and `owner_edit`; PATCH requires an optimistic revision token. Content is untrusted text and must be rendered safely. Schema validation does not sanitize HTML.

Reprocessing copies the owned, ready source version's private original file into a distinct version and queues it for isolated extraction. A stale source revision returns `409`; missing or unowned versions return `404`. Poll the candidate's version detail until extraction is `ready` or `failed`. Its extracted text is available as `content.parsedText` when ready; it is a proposal for the owner to preview, not an update to the source version. The original file, edits, and review state remain unchanged. Applying the proposal requires a separate explicit content update.

Uploads support PDF and DOCX and have an initial 10 MiB declared-byte limit. The original file is write-only. The server must enforce authenticated ownership, CSRF protection for cookie sessions, normalized filenames, MIME and file-signature verification, byte and decompression limits, opaque storage keys outside public assets, parser isolation, and no macro execution. Browser-provided MIME and filenames are insufficient.

`POST /api/resume-pdf` is a temporary, non-versioned browser-demo rendering endpoint. It requires a session but accepts unpersisted Markdown and does not verify persisted review state; it must not be used as a production export authorization boundary. A secure export must resolve review state, source content, and eligibility server-side, and never treat client-provided content or approval flags as proof.
