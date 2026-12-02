

---

## Phase 1A: Mandatory review amendments before any feature exposure

**Why:** The final architecture requires precise transport, ownership, state, and key-lifecycle contracts before implementing any new service. Existing in-process Codex execution must be removed first.

**Modify** → `apps/web/src/app/api/v1/codex/route.ts` and `apps/web/src/lib/codex/runner.ts`
- Disable/remove the executable in-process Codex endpoint and all direct CLI spawning in the first implementation commit; preserve only a non-executing unavailable status until the optional runner PoC passes.

**Modify** → `apps/web/src/app/api/v1/resumes/[resumeId]/versions/route.ts`
- Replace `request.formData()` with a concrete streaming multipart parser (for example, a maintained Node-compatible multipart decoder) over `request.body`.
- Enforce a total-body limit and one-file limit while consuming chunks, including requests with no `Content-Length`; reject on first over-limit chunk, abort the stream, and remove private temporary data. Validate metadata and magic bytes before atomic promote.

**Modify** → `apps/web/src/lib/resumes/storage.ts`
- Add an internal-only streaming `openForWorker({ storageKey, expectedByteSize, expectedChecksum })` contract. It validates opaque key format/canonical root, opens with no-follow/symlink-safe semantics, streams bounded bytes, and verifies size/checksum before parser transfer.
- The worker obtains key/expected values only from its server-side `job → version → resume → file` query; no API/job payload accepts them.

**New files** → `apps/web/src/app/api/v1/resumes/[resumeId]/versions/[versionId]/retry/route.ts` and `.../[versionId]/cancel/route.ts`
- Owner-authenticated, CSRF-protected, rate-limited retry/cancel routes with Zod contracts. Retry atomically requeues only eligible terminal/stale versions; cancel uses lease-aware guard and audit event. Add route, authorization, CSRF, conflict, and idempotency tests.

**Modify** → parser deployment config and `packages/documents/src/parser-client.ts`
- Generate a random parser IPC credential during deployment/bootstrap, mount it only to worker and parser as `0400` service-owned secret, exclude it from image/logs/backups, and rotate by coordinated worker/parser restart.
- Parser/worker fail closed and report unhealthy if credential/socket is absent or mismatched. The parser credential is distinct from runner credentials.

**Modify** → `packages/database/migrations/004_ai_tasks.sql`, `packages/ai/src/contracts.ts`, and `apps/ai-worker/`
- Persist immutable input bindings for every AI task: source CV/job version IDs and revisions, content hashes, and either encrypted immutable snapshot or immutable record reference. Executor rejects stale/mismatched input before call; evidence/output records link to those bindings.
- Immediately before every provider call, executor rechecks task owner, connection owner/active status, invocation-consent provider/model/data scope/disclosure version, and unlock capability; cancellation/revocation/failure prevents the call.

**New files** → `apps/web/src/app/api/v1/settings/ai/unlock/route.ts`, `apps/web/src/app/api/v1/settings/ai/lock/route.ts`, and `packages/ai/src/unlock-capability.ts`
- Owner creates encryption secret at setup and submits it only over authenticated CSRF-protected unlock endpoint. Apply rate limit/backoff and session binding; derive KEK in short-lived process memory, then issue a signed/encrypted short-lived unlock capability scoped to owner/connection(s) for the AI worker.
- The AI worker validates expiry/scope/signature and never receives/persists/logs the owner secret or KEK. Capabilities expire on session expiry, explicit lock/revocation, restart, or short TTL; memory buffers are zeroized where runtime permits. Document single-owner and multi-process unlock propagation explicitly.

**Test first** → additional Phase 6 integration suites
- Streaming chunked/malformed multipart and cleanup; symlink/race/checksum storage reads; retry/cancel route authorization/CSRF/idempotency.
- Parser credential absence/rotation; AI immutable snapshot mismatch; revocation/unlock expiry between queue and execution; direct Codex route unavailable from the initial deployment state.
