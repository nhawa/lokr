# Implementation plan and gates

## Stage 0 — Decisions and bootstrap
- Stack/DB/ORM are **accepted in ADR-000**: Next.js App Router/TS/Tailwind, PostgreSQL/Drizzle, pnpm and Docker Compose. File-first CV workflow is accepted in ADR-004. License (ADR-003) remains open.
- Do not re-run technology-stack comparison. Follow accepted ADR-000 and implement the scaffold using the locked tools.
- Scaffold app, lockfiles, migrations, authentication, app/data volumes, healthcheck, test runner, CI. Database workspace configuration, migration runner, Compose baseline and single-owner authentication are implemented; remaining M0 release requirements are pending.

## Stage 1 — Local core vertical slice
- CV extraction/review, jobs, persistent applications and dashboard. The job/application/dashboard path is implemented; remaining release and AI gates are tracked below.

## Current implementation status

- Applications persist status changes, notes, event history, and explicit next actions through owner-scoped APIs.
- The dashboard reads application counts, recent activity, and outstanding next actions from the owner-scoped API.
- Latest UI verification: `workspace.spec.ts` and `applications.spec.ts`, 25/25 passed; web typecheck passed. These Playwright UI tests use mocked API responses; real API and Compose evidence are tracked separately.
- Compose upgrade completed: PostgreSQL and private resume-volume backups created; migrations 011–013 applied; app, parser, and worker rebuilt and restarted. PostgreSQL and parser are healthy. In-container GET `/` and `/api/auth/status` both returned HTTP 200; auth status reports initialized but unauthenticated.
- AI-backed matching and owner-scoped match-task history are implemented with quote validation and deterministic heuristic scoring. Remaining release gates are not complete.
- Interview preparation is implemented against real owner-scoped applications, uses browser-direct BYOK with explicit consent, validates quoted evidence, and persists questions and practice answers. Synthetic browser, API, and isolated PostgreSQL checks passed with mocked provider output; live OpenAI calls are unverified.
- Isolated Compose verification covered fresh authentication and synthetic PDF/DOCX extraction through the app, PostgreSQL, worker and parser. An upgrade from database migration 008 migrated a synthetic legacy PDF from UID 1001 to 20002, preserved its SHA-256 and mode, adopted it during owner setup, and reprocessed it without changing the original version. Real-browser login and CV listing used the unmocked API.
- Paired PostgreSQL and CV-volume backup/restore was verified into a separate isolated Compose stack using synthetic PDF/DOCX, reviewed edits, a job and application history. Restored originals were reprocessed through the worker and parser, and the restored application was visible in a real browser.
- Browser-direct BYOK supports OpenAI, OpenRouter, 9Router, and custom OpenAI-compatible endpoints. AI settings hold multiple named browser-local API/CLI connections with one globally active connection; CRUD, masked-key preservation/replacement, activation, deletion, legacy migration, and no-key-to-server behavior passed synthetic Playwright checks; downstream browser specs seed the v1 connection list directly, with legacy keys confined to the migration test. 9Router uses JSON-object mode with local result validation. Synthetic tailored-CV browser flows reached real OpenRouter and 9Router providers, while Lokr APIs were mocked; live-provider matching and interview flows remain unverified.
- Verification for the AI connection settings change: all package typechecks passed; 6/6 `custom-ai.spec.ts` tests, the workspace AI-settings test, and 5 targeted request-lifecycle/interview/prerequisite tests passed. The browser run used synthetic data and mocked provider/API responses; screenshots are in `apps/web/test-results/ai-connections-list.png` and `apps/web/test-results/ai-connections-migrated.png`. The route unit test observed `GET /api/v1/ai-connections` return HTTP 200 with safe metadata `{ data: [...] }`, and confirmed no write handler. Full web Vitest reported 344 passed/29 skipped, with two PostgreSQL integration suites blocked because `DATABASE_URL` was unset. The full web lint invocation reported 16 errors/11 warnings across UI components; after fixing the new card's effect, scoped lint for the connection UI/store/tests passed while other component diagnostics remain. A broader browser run still has two unrelated stale assertions: the workspace add-job test expects a missing `Job description` field, and an application test expects interview-copy text absent from the current UI source.
- CV enrichment requests can be queued but the active worker does not process them. The UI's OpenAI disclosure does not reflect an active provider invocation and must be corrected before presenting this workflow as functional. Local CLI import is manual and never runs the CLI from the application.

## Stage 2 — AI Gateway and API BYOK
- The legacy API-key snapshot stores OpenAI metadata only as a read-only migration source; all named BYOK/CLI connections, the globally active selection, and API keys remain browser-local. Match, tailoring, and interview flows require per-task consent and validate their returned results and evidence.
- Match-task history is persisted owner-scoped without source CV/job text, keys, or provider error bodies. Durable history is available; broader AI task lifecycle/retry processing remains future work.

## Stage 3 — Subscription CLI support
The separate AI Runner returns `UNSUPPORTED` and has no live task transport. Build restricted runner and IPC; verify safe no-tools mode before enabling Codex or Claude tasks. The web application separately offers a localhost-only Codex checklist with a fixed prompt, executed from the web process; it is not the isolated task runner and is not connected to CV workflows. Unsupported subscriptions/tools must show explicit limitation.

## Stage 4 — Tailoring and interview prep
- File-first tailoring is available from a saved job: consented provider generation, source comparison, editable drafts, explicit review, and PDF export for the saved reviewed revision. Synthetic 9Router and OpenRouter generation passed in the browser with mocked Lokr APIs; complete live-provider deployment verification remains open.
- Tailoring verification: Chrome used real Lokr APIs and isolated PostgreSQL locally and in Compose, with only the OpenAI response mocked. It reopened a saved draft, blocked export before review, downloaded a PDF, invalidated review on edit, and confirmed deletion left the source unchanged.
- Interview questions, rationales, evidence, and answer practice are implemented; live-provider verification remains open.

## Stage 5 — Release hardening
Threat review; migrations; backup/restore walkthrough; usability/accessibility; clean self-hosted install; installer docs, sample env, CI, release notes.

## Milestones / exit criteria
- M0: accepted stack ADR + Docker starts, setup/login functional, CI green.
- M1: CV/job/application data survive restart, CRUD tests pass.
- M2: matching via BYOK API with privacy disclosure and output validation.
- M3: at least one permitted CLI adapter works safely **or** is explicitly deferred with documented reason; runner failure does not affect baseline app.
- M4: tailored CV reviewed/exported + interview prep end-to-end.
- M5: fresh-host install, backup/restore and E2E validated.

## Definition of done per feature
Acceptance test, authz, error handling, empty/loading UI, migrations, docs and no secrets in repo.
