# Plan: Implementasikan ekstraksi CV lokal saat upload — Tahap 1

## Context

Tahap 1 membatasi pekerjaan pada kebutuhan yang dapat berdiri sendiri: setiap PDF/DOCX yang diunggah disimpan secara privat, diproses oleh worker dokumen lokal, dan menghasilkan teks yang dapat direview tanpa mengirim CV ke provider AI. Hal ini menyelesaikan gap aktual pada `apps/web/src/lib/resumes/postgres-repository.ts`: upload sudah membuat `resumeVersions` dan `resumeExtractionJobs` berstatus `queued`, tetapi tidak ada consumer untuk menjalankannya. Tahap ini sengaja tidak menambahkan Settings Codex/BYOK, gateway AI, ataupun external AI consent; semuanya akan menjadi Tahap 2 terpisah setelah alur dokumen lokal stabil.

| Komponen | Kondisi sekarang | Tahap 1 |
|---|---|---|
| Upload | Membuffer `File`, menyimpan version/job queued | Streaming bounded ke storage privat dan enqueue durable |
| Job extraction | Ada tabel/status, tanpa worker | Worker mandiri dengan lease, retry, cancel, recovery |
| Parsing PDF/DOCX | Belum ada | Parser lokal terisolasi, no network/no active content |
| AI Settings/Provider | Demo | Tidak disentuh; tetap unavailable |

---

## Phase 1: Streaming upload dan storage privat

**Why:** Batas ukuran harus diterapkan sebelum file penuh berada di memori, dengan file sementara privat yang dipromosikan hanya setelah validasi selesai.

**Test first** → `apps/web/src/app/api/v1/resumes/[resumeId]/versions/route.test.ts`
- Tolak request `Content-Length` berlebih dan request chunked yang melewati total/per-file limit.
- Tolak signature PDF/DOCX yang tidak sesuai dan bersihkan temporary file pada error/cancellation.
- Metadata valid menghasilkan file opaque privat, version/job `queued`, dan respons `201` tanpa storage path/key.

**Modify** → `apps/web/src/app/api/v1/resumes/[resumeId]/versions/route.ts`
- Ganti `request.formData()`/`file.arrayBuffer()` dengan multipart decoder streaming yang maintained.
- Terapkan byte counter total/per-file, magic-byte validation, abort pada limit, lalu serahkan stream yang sudah dibatasi ke storage.

**Modify** → `apps/web/src/lib/resumes/storage.ts`
- Ubah kontrak `put` menjadi streaming: tulis ke temporary mode private, hash sambil menulis, dan atomic promote setelah metadata/signature valid.
- Tambah `openForWorker` internal: validasi opaque key/root, descriptor-based open `O_NOFOLLOW` bila tersedia, `fstat` regular file, bounded stream, dan size/checksum verification; fail closed jika jaminan ekuivalen tidak tersedia.

**Modify** → `apps/web/src/lib/resumes/postgres-repository.ts`
- Buat metadata file/version/job/audit event sesudah storage promote; bila transaksi gagal, bersihkan file sesuai storage contract.

---

## Phase 2: Parser dokumen lokal terisolasi

**Why:** Parsing dokumen tak tepercaya harus terpisah dari web/worker runtime dan tidak boleh menjalankan active content atau mengakses host filesystem.

**Test first** → `packages/documents/src/parser.test.ts`
- PDF/DOCX valid menghasilkan normalized plain text dengan limit karakter/byte.
- Tolak PDF encrypted/malformed; DOCX macro, XML entity, external relationships, path traversal, nested archive, ZIP bomb, excessive entry/decompression ratio.
- Timeout/crash parser menghasilkan kategori aman tanpa detail mentah dan temporary data dibersihkan.

**New files** → `packages/documents/src/contracts.ts`, `packages/documents/src/parser-client.ts`
- Definisikan schema request/result/error; Unix socket framing length-prefixed + Zod dengan request ID, byte stream limit, deadline, cancellation, dan output limit.

**New directory** → `apps/document-parser/`
- Service parser no-network/non-root/read-only rootfs/tmpfs bounded yang menerima bytes melalui private Unix socket—tidak ada path/storage key atau volume resume.
- Gunakan parser library/versi pinned; batasi CPU, memory, pids, input/output, dan waktu; sediakan healthcheck.

**New files** → `deploy/self-hosted/document-parser.Dockerfile`, `deploy/self-hosted/compose.documents.yml`
- Private socket directory; credential parser generated saat bootstrap, mounted hanya ke worker/parser mode `0400`, constant-time verification, tidak ada di image/log/backup; coordinated rotation/restart.

---

## Phase 3: Worker durable dan state machine extraction

**Why:** Upload harus cepat, sementara worker menangani processing/retry/restart/concurrency tanpa stale worker menimpa hasil baru.

**Test first** → `packages/core/src/resumes/extraction-job.test.ts`
- Legal transition `queued → processing → ready|failed|cancelled`; parser/document hostile failure terminal; IPC/process failure transient dan retry bounded.
- Backoff, maximum attempt, idempotent requeue, cancellation, stale lease, dan revision policy tervalidasi.

**New file** → `packages/core/src/resumes/extraction-job.ts`
- Aturan transition, retry/backoff, failure category, safe UI message, dan audit event policy.

**Test first** → `apps/worker/src/resume-extraction-worker.integration.test.ts`
- Claim `FOR UPDATE SKIP LOCKED`; owner/file didapat melalui join `job → version → resume → file`, bukan payload.
- Completion menggunakan status + lease token + expiry predicate; job/version/audit diupdate dalam satu transaksi.
- Crash/restart recovers expired lease; SIGTERM menghentikan claim baru dan bounded concurrency mencegah overload.

**New directory** → `apps/worker/`
- Node worker supervised dengan polling `next_attempt_at`/Postgres notification, startup recovery, healthcheck, parser IPC, redacted log, dan shutdown drain.

**Modify** → `packages/database/src/schema.ts`
- Tambah `leaseToken`, `leaseExpiresAt`, `nextAttemptAt`, `cancelledAt`, attempts, safe failure category, status `cancelled`, serta index/constraint queue.

**New file** → `packages/database/migrations/002_resume_extraction_worker.sql`
- Additive expand/migrate/contract; backfill queued jobs; documented backup/restore. Down migration menolak perubahan destruktif bila state baru sudah ada.

**Modify** → `apps/web/src/lib/resumes/postgres-repository.ts`
- Upload hanya melakukan durable enqueue; tidak ada parser/AI di transaksi/request.

---

## Phase 4: Retry/cancel API, UI status, dan integration test + polish

**Why:** Pengguna membutuhkan status yang jujur dan cara memulihkan parse failure tanpa upload ulang, dengan ownership/CSRF guarantees.

**Test first** → `apps/web/src/app/api/v1/resumes/[resumeId]/versions/[versionId]/retry/route.test.ts` dan `cancel/route.test.ts`
- Owner-only, CSRF, rate limit, eligible state transition, conflict, dan idempotency.

**New files** → `apps/web/src/app/api/v1/resumes/[resumeId]/versions/[versionId]/retry/route.ts`, `.../cancel/route.ts`
- Retry requeue terminal/stale job yang eligible; cancel adalah lease-aware dan menulis audit event. Tidak menerima provider/model/secret.

**Modify** → `apps/web/src/lib/resumes/client.ts`, `apps/web/src/lib/api-contract/resumes.ts`, `apps/web/src/components/workspace.tsx`
- Poll terbatas untuk state aktif dan tampilkan `queued/processing/ready/failed/cancelled`, safe failure copy, retry/cancel; editor hanya aktif saat `ready`.
- Pertahankan Settings AI sebagai unavailable pada Tahap 1; hapus copy yang menyatakan ekstraksi menunggu konfigurasi AI.

**New file** → `apps/web/tests/cv-local-extraction.spec.ts`
- E2E upload/review PDF & DOCX, chunked oversize, malformed/bomb corpus, parser/worker unavailable, restart/stale lease, retry/cancel, concurrent claims, cross-owner/CSRF, dan tidak ada network egress parser.

---

## Critical Files

| File | Action |
|---|---|
| `apps/web/src/app/api/v1/resumes/[resumeId]/versions/route.ts` | Modify |
| `apps/web/src/lib/resumes/storage.ts` | Modify |
| `apps/web/src/lib/resumes/postgres-repository.ts` | Modify |
| `packages/documents/src/parser-client.ts` | New |
| `apps/document-parser/` | New |
| `packages/core/src/resumes/extraction-job.ts` | New |
| `apps/worker/` | New |
| `packages/database/src/schema.ts` | Modify |
| `packages/database/migrations/002_resume_extraction_worker.sql` | New |
| `apps/web/src/components/workspace.tsx` | Modify |

## Reusable Components (no changes needed)

- **`LocalResumeFileStorage`** — opaque private file design is retained and extended with streaming/worker reads.
- **`resumeVersions` / `resumeExtractionJobs`** — existing tables provide the base workflow and are extended additively.
- **Zod API contracts and resume HTTP errors** — reused at all public boundaries.

## Verification

1. Run database migration expand/backfill and backup/restore compatibility checks.
2. Run unit/integration/typecheck suites for `packages/documents`, `packages/core`, `apps/document-parser`, `apps/worker`, database, and web.
3. Run Compose health/startup test confirming parser is isolated and worker resume volume access is read-only.
4. Run E2E hostile-document, restart, concurrency, retry/cancel, ownership/CSRF, and no-network-egress checks.

---

## Review Amendments: Deployment and State Invariants

**Why:** These specifications make the Stage 1 topology deployable and prevent file/job state divergence under crashes, cancellation, and concurrent processing.

**Parser transport/bootstrap** → `deploy/self-hosted/compose.yaml`
- Use a Unix-domain socket shared only by parser and worker. Socket directory is initialized by the parser container, owned by a dedicated shared group, and permissioned `0770`; worker runs in that group and parser verifies Linux peer credentials (`SO_PEERCRED`). No static shared application credential is required.
- Compose healthcheck waits for the socket/peer-ready parser; worker uses `depends_on: condition: service_healthy`, reconnect/backoff after restarts, and fails closed if socket permissions or peer identity are wrong.

**Deployment topology** → `deploy/self-hosted/compose.yaml`, Dockerfiles, package manifests, root scripts
- Add concrete `document-parser` and `resume-worker` services to the primary Compose file. Parser: `network_mode: none`, no resume volume, non-root, read-only rootfs, dropped caps, bounded read-only tmpfs/resources/restart/healthcheck. Worker: private network, resume-files mounted read-only, socket mounted read-write, non-root, bounded resources/restart/healthcheck.
- Move reusable storage interfaces and `LocalResumeFileStorage` implementation to `packages/storage`; web has write/private staging access, worker constructs the same adapter from `RESUME_STORAGE_PATH` read-only.

**Atomic upload/idempotency** → `packages/storage`, `postgres-repository`, and route tests
- Stream into opaque durable staging objects keyed by upload idempotency key; derive authoritative filename/MIME/byteSize from exactly one streamed file part and measured bytes. Ignore client byteSize/MIME overrides.
- Multipart decoder enforces total body, single-file, field/part/header count and size limits, duplicate-field rejection, and supported content type only.
- In one transaction reserve idempotency/version metadata then promote staging to final object; reconciliation on startup removes unreferenced expired staging files and marks/reconciles DB rows whose final object is missing. Repeated same idempotency key returns the original result; conflicting payload/key fails deterministically.

**State/lease/cancel protocol** → `packages/core`, `schema`, migration, worker, retry/cancel routes
- `cancelled` is added to public Zod/API and DB constraints. It is terminal but retryable only through explicit retry, which creates a new `queued` attempt and revision/audit record.
- Cancel during parsing sends parser cancellation, marks only a matching processing lease `cancelled`, and fences late parser results. Worker completion requires matching token and unexpired lease; it cannot overwrite cancelled/retried work.
- DB constraints enforce lease token/expiry only in `processing`, clear lease in all terminal states, bound attempts, permit `nextAttemptAt` only for queued retry work, and use transactional status predicates to keep job/version synchronized. Claim uses `FOR UPDATE SKIP LOCKED`; worker heartbeats lease and recovery requeues expired lease safely.

**Migration/deployment compatibility** → `packages/database/migrations/002_resume_extraction_worker.sql`
- Single migration is expand-only: add nullable columns/indexes and compatible constraints first, deploy binaries that tolerate old/new rows, backfill, then enable enforcement in a later explicitly named migration after all services are upgraded. No destructive contract/down migration is included.

**Test and operations split**
- Service/Compose integration suites cover ZIP bomb corpus, parser crash/timeouts/isolation, socket peer access, worker restart, stale lease, concurrent claim, staging reconciliation, and backup/restore of DB plus resume-files volume.
- Playwright covers owner-visible upload/status/retry/cancel/review, idempotency feedback, authorization, and CSRF.
- Add parser/worker troubleshooting, retention/cleanup, backup/restore, dependency/container SBOM and vulnerability scanning documentation to `.env.example`, `deploy/self-hosted/README.md`, root CI, package manifests, and workspace scripts.

---

## Review Amendments II: Crash Safety and Parser Runtime Contract

**Socket volume and bidirectional identity** → `deploy/self-hosted/compose.yaml`
- Create named volume `parser-ipc` mounted at `/run/lokr-parser` read-write for parser and worker (not rootfs). A one-shot `parser-ipc-init` service creates the directory/socket parent as root, then chowns it to parser UID + shared IPC GID and exits; parser/worker run non-root thereafter.
- Parser binds `/run/lokr-parser/parser.sock` with `0660`, verifies every client `SO_PEERCRED` UID/GID equals the worker identity; worker `lstat`s socket parent/socket before connect, requires expected UID/GID/mode, and verifies connected peer UID/GID. Socket parent is not writable by worker, preventing replacement; parser restart removes/rebinds it under parser-only directory ownership. Healthcheck runs inside parser and checks bound socket/process; worker uses socket connect plus peer verification rather than Docker network probing.

**Durable filesystem/database protocol** → storage schema and repository
- Add persisted owner-scoped `resume_uploads` record: `idempotency_key`, request fingerprint (owner + filename + measured MIME + size + SHA-256), state `staging|promoting|ready|failed`, staging/final opaque key, version ID, timestamps, expiry. Unique `(owner_id,idempotency_key)` and transaction locking serialize concurrent request reuse; same fingerprint replays stored response, different fingerprint is conflict. Retain records for documented bounded period.
- Staging write completes and fsyncs before DB state `staging`; transaction reserves version/job as `promoting` but job is not claimable. Promote final object, fsync directory, then transaction marks upload `ready`, version/job `queued`. Startup reconciliation locks upload row and: completes a verified promotion, removes expired unreferenced staging, or marks safe failure. It never deletes objects with a nonexpired active upload/version reference.

**Job retry/cancellation/lease precision** → state policy and schema
- Keep the existing one job per version: retry resets the same job from eligible terminal state to `queued`, increments `attempts`, creates an audit event and new version revision; it never inserts a second job.
- Parser protocol supports multiplexed frames: `parse(requestId)` returns accepted immediately, parser runs work under a request controller, and `cancel(requestId)` is handled concurrently. Cancel waits bounded time, then worker fences DB state and closes/kills/recycles parser worker if result does not stop; late results are discarded by lease token/status guard.
- Use PostgreSQL `clock_timestamp()` exclusively for lease decisions. Worker heartbeats before half of a 60-second lease; completion performs an atomic token-matched update that may renew-and-complete if no other claimant has acquired an expired lease. Reclaim only occurs after database lease expiry with `FOR UPDATE SKIP LOCKED`.

**Safe parsing and deterministic normalized output** → `apps/document-parser`
- DOCX is inspected in a short-lived subprocess before XML parse: archive central-directory limits are checked before extraction, external relationships/macros rejected, XML parser disables DTD/entities, and parser process is killed/recycled for timeout/memory breach. PDF is processed in a separate short-lived sandboxed subprocess with no scripting/network; parser library versions are pinned and tested.
- Result contract requires UTF-8 decode with replacement accounting, NFC Unicode normalization, deterministic `\n\n` page/paragraph boundaries, max character count with `truncated` flag, and explicit `empty_document` result for image-only/no-text files. Include corpus tests for encoding, Unicode, boundaries, empty docs, and truncation.

**Operational limitations and retention** → migrations/docs/tests
- Supported Compose runtime requires Linux containers with Unix sockets and cgroup resource enforcement; CI verifies effective cgroup/network mode from inside services, socket peer checks, and parser cannot egress. These are Compose/service integration tests, not Playwright.
- Split migration: `002_resume_upload_staging.sql` adds uploads/staging columns and is compatible with existing binaries; `003_resume_extraction_worker.sql` adds worker lease/state indexes after all writers tolerate nullable fields; later constraint enforcement is `004_resume_extraction_invariants.sql`. Existing queued jobs are backfilled before enforcement.
- Define retention: staging objects expire after bounded TTL only after no active upload lock; originals/extracted text/jobs follow owner deletion policy; audit entries retain minimum security history and are scrubbed of paths/secrets. Reconciliation has tests proving it never removes live/in-flight objects.

---

## Review Amendments III: Upload Linearization and Deployment Order

**Crash-safe upload linearization**
- First transaction creates owner-scoped `resume_uploads` row in `receiving` state with an opaque server-generated upload ID and a lease/expiry before any bytes are accepted. The row uniquely locks `(owner,idempotencyKey)`.
- A concurrent same-key request locks the row: same request fingerprint known from non-file metadata waits a bounded interval for `ready`, then replays it; a different metadata fingerprint conflicts; an in-progress/unresolved request returns deterministic `409 upload_in_progress` with retry guidance. Only the winning row's server upload ID determines its staging filename.
- The worker streams/hashes file, records the final fingerprint on that row, fsyncs staging, then transitions to `staged`. If the process dies before row creation no file exists; after write but before state update, a filesystem sweeper enumerates only opaque staging objects older than TTL, checks no matching live upload ID/lock, and safely deletes the orphan.
- Reserve version/job in `promoting` transactionally; rename staging to final and fsync its parent; final transaction marks upload `ready`, version/job `queued`. Reconciliation covers each boundary: `receiving`, `staged`, `promoting`, missing staging/final, and final-but-not-ready; a job is never claimable before `ready`.

**Retry, cancellation, and lease invariants**
- A retry never creates another CV version. It resets the same job/version, increments attempts, updates the existing version `revision` token, and appends a separate immutable audit/attempt event.
- Each parse request runs in its own disposable child subprocess; the parser service multiplexes only controllers, not parser address space. Cancellation/timeout kills that request's process group, leaving unrelated parses alive; any late result remains fenced by database state.
- Lease completion is one SQL update under transaction: `WHERE status='processing' AND lease_token=:token AND (lease_expires_at > clock_timestamp() OR NOT EXISTS (SELECT 1 FROM jobs WHERE id=:id AND lease_token<>:token AND status='processing'))`; claim/reclaim and completion lock the same row. In practice completion heartbeats before expiry; once reclaimed, old token can never complete. All timestamps use DB time.
- Peer credentials are documented as local transport access control, not proof of binary integrity. Parser verifies worker exact primary UID and primary GID; worker verifies parser exact primary UID/GID and socket inode/owner/mode after connect. Container image signature/SBOM scanning and immutable read-only images provide binary provenance.

**Migration/deploy order and fault injection**
- `002_resume_upload_staging.sql`: add nullable upload/staging fields/table while old web still writes only old states. Deploy web that understands both old/new but writes no new state, then backfill.
- `003_resume_extraction_worker.sql`: add nullable lease/retry/cancel fields/indexes and expand existing check constraints to allow new values without requiring them. Deploy parser and worker; only then enable web writing `promoting/cancelled`.
- `004_resume_extraction_invariants.sql`: after all old binaries are drained, enforce non-null/lease/state constraints and make new states authoritative. Existing API readers are updated before any state is written.
- Introduce deterministic fault-injection hooks at after row reserve, staging fsync, each DB transition, rename, and directory fsync. Service integration tests restart/reconcile at every hook and verify exact replay/cleanup/state outcomes.

---

## Review Amendments IV: Final Protocol Details

**Lease and worker activation**
- Completion requires an unexpired matching lease token only. Heartbeat performs a locked `clock_timestamp()` renewal before half-lease; completion locks the same row and updates only if `status='processing' AND lease_token=:token AND lease_expires_at>clock_timestamp()`. Reclaim and completion serialize through `SELECT … FOR UPDATE`; expired work must be reclaimed, never completed by the old worker.
- Upload reservation lease is separate from extraction lease. Authenticated web route/storage layer—not extraction worker—receives and streams request bytes. Worker only opens finalized/ready objects.
- Worker deployment starts in `claims_disabled` mode and ignores legacy rows without a finalized upload invariant. Reconciliation/backfill verifies existing storage/version rows; activation is an explicit migration flag only after compatible web/parser/worker binaries and verified backfill.

**Multipart/idempotency protocol**
- Require a valid idempotency key request header before body consumption; reserve by `(owner, header key)` plus authenticated server context, not client MIME/size fields. Enforce reservation TTL and cleanup if client stalls/disconnects before completing the single allowed file part.
- Early metadata is advisory only. The authoritative fingerprint is measured magic-derived MIME, byte count, and SHA-256 after streaming. A completed same-key request replays only if its authoritative fingerprint matches; a different final fingerprint atomically becomes permanent `409 idempotency_conflict`, never a replay.

**Parser implementation gate**
- Before coding, select pinned maintained libraries after a short compatibility spike: `pdfjs-dist` text extraction with JavaScript/attachments disabled in a disposable child, and `yauzl` plus `saxes` for DOCX central-directory/XML inspection with DTD/entities disabled. Record licenses/platform support in `docs/implementation/PARSER_SPIKE.md`; fail the plan/reselect library if unavailable.
- Every parser child uses fixed executable/argv, cleared environment allowlist, parser UID, no resume mount/network, read-only root, bounded tmpfs, cgroup/ulimit memory/CPU/PID, process group, timeout kill, and attachment/script rejection. The parser service only supervises these disposable children.

**Deterministic test seams and Linux IPC contract**
- Abstract DB clock, filesystem promote/fsync/open/rename, parser child controller, and fault injector behind internal interfaces; production implementations have fault injection compiled/disabled by environment guard, while test implementations advance deterministic fake time and record invariants.
- Linux Compose allocates distinct fixed parser and worker UIDs plus a fixed shared IPC GID. Socket parent is parser-owned and group-readable/writable; `SO_PEERCRED` exposes peer effective UID and primary GID, so parser accepts exact worker UID and expected primary GID, while worker accepts exact parser UID/GID and verifies socket owner/mode/inode. Add startup self-test that fails closed on non-Linux engines or runtimes where peer credentials/ownership cannot be verified.
