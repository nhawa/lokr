# Plan: Enable Durable Private CV Uploads — Filesystem Volume

## Context

The existing upload path is complete except for durable bytes: `UploadForm` in `apps/web/src/components/workspace.tsx` validates and submits PDF/DOCX files; `apps/web/src/lib/resumes/client.ts` posts multipart data; `apps/web/src/app/api/v1/resumes/[resumeId]/versions/route.ts` validates it; and `PostgresResumeRepository.upload` writes version, file, job, and audit metadata. It currently uses `unavailableResumeFileStorage` from `apps/web/src/lib/resumes/storage.ts`, so every otherwise-valid upload returns `extraction_unavailable`.

This increment will add a private filesystem adapter and a persistent Docker volume. CV bytes will be written outside the public web root and survive app-container recreation. Extraction is deliberately not included: upload responses will remain `queued`, while UI copy and documentation will explicitly say that extraction processing is not enabled yet. Storage keys will be random opaque values, never caller-controlled filenames or resume IDs.

| Layer | Current state | Planned state |
|---|---|---|
| Upload UI/API/database metadata | Implemented | Reuse unchanged except queued-state wording |
| File bytes | Explicitly unavailable | Private local filesystem adapter |
| Local dev path | Not configured | Deterministic application data root via `RESUME_STORAGE_PATH` |
| Docker deployment | DB volume only | Named private resume-files volume mounted in app |
| Extraction worker | Not implemented | Out of scope; clearly documented queued state |

---

## Phase 1: Implement Hardened Private Filesystem Storage

**Why:** The storage adapter is the trust boundary for personally sensitive CVs. It must make public serving, path traversal, symlink escape, overwrite, and partial-write failures impossible or safely recoverable.

**Test first** → `apps/web/src/lib/resumes/storage.test.ts`
- Write and read a PDF-sized byte buffer beneath an isolated resolved storage root; assert the returned key is randomized and contains no owner/resume/version/file-name input.
- Reject roots equal to, inside, or containing `apps/web/public` after canonical `path.resolve`/`realpath` containment checks.
- Reject or safely handle symlinked storage components and symlink/path escape attempts.
- Assert restrictive directory/file modes, exclusive creation collision handling, atomic temporary-write/rename behavior, and cleanup of temporary files after write failures.
- Assert `remove` only removes validated opaque keys under the resolved root and normalizes I/O errors to `ResumeStorageUnavailableError`.

**Modify** → `apps/web/src/lib/resumes/storage.ts`
- Add a `LocalResumeFileStorage` adapter using Node `fs/promises`, `path`, and cryptographically random opaque key generation.
- Resolve and canonicalize the storage root once; enforce containment on every `put` and `remove` operation and refuse public-root overlap.
- Create private directories with restrictive modes; create temporary files exclusively, write bytes, atomically rename, and remove partial artifacts on failure.
- Preserve the narrow `ResumeFileStorage` `put`/`remove` interface and the existing unavailable adapter for initialization failures.

**New file** → `apps/web/src/lib/resumes/storage.test.ts`
- Unit-test security, persistence, collision, cleanup, and permission behavior with temporary directories and no real user data.

---

## Phase 2: Configure Runtime and Persistent Deployment Storage

**Why:** A relative path or container writable layer would lose uploaded CVs. Runtime configuration and Compose must resolve to the same absolute private path backed by a named volume.

**Test first** → `apps/web/src/lib/resumes/backend.test.ts`
- Verify an explicit valid `RESUME_STORAGE_PATH` selects `LocalResumeFileStorage`.
- Verify the documented deterministic local default is used when the variable is absent.
- Verify public-root overlap and invalid/unavailable initialization paths fail safely; separately verify write-time storage failures map to `extraction_unavailable`.

**Modify** → `apps/web/src/lib/resumes/backend.ts`
- Resolve `RESUME_STORAGE_PATH` deterministically against the repository/application data root, never against an incidental working directory.
- Initialize `PostgresResumeRepository` with `LocalResumeFileStorage`; retain safe unavailable behavior if initialization fails.

**Modify** → `deploy/self-hosted/compose.yaml`
- Add a named `resume-files` volume.
- Mount it into `app` at a fixed private absolute path (for example `/var/lib/lokr/resumes`).
- Set `RESUME_STORAGE_PATH` to that exact mount path; do not publish the mount or add a route to serve its contents.

**Modify** → `.env.example`
- Document the local development storage path and the requirement that it is outside public/static assets.

**Modify** → `README.md` or deployment documentation under `deploy/self-hosted/`
- Document the private resume-files volume and its backup/restore procedure alongside PostgreSQL backup/restore.
- Document that queued extraction is an interim state until a separate worker is deployed.

---

## Phase 3: Prove API Upload, Persistence, and Honest Queued UX

**Why:** The change is only complete if an authenticated multipart request persists bytes and metadata across container recreation without exposing data publicly or implying extraction runs today.

**Test first** → `apps/web/src/app/api/v1/resumes/[resumeId]/versions/route.test.ts` (new or existing route test)
- Create a resume and submit a valid multipart PDF through the route with a valid owner header; assert `201`, randomized storage key persistence, and `queued` state.
- Assert invalid signatures and upload-size failures leave no persisted bytes/metadata.
- Assert storage failures return the existing safe `extraction_unavailable` problem response without path disclosure.

**Modify** → `apps/web/src/components/workspace.tsx`
- Update upload success/queued wording to say the CV is stored safely and processing is not yet enabled; do not promise extraction will run.

**Modify** → `apps/web/src/lib/resumes/postgres-repository.integration.test.ts`
- Test repository transaction cleanup: a failed metadata transaction removes the stored private file.
- Verify valid bytes and metadata persist under the private root.

**Reference** → `apps/web/src/app/api/v1/resumes/[resumeId]/versions/route.ts`
- Keep multipart parsing, validation, owner isolation, and API response semantics unchanged.

---

## Critical Files

| File | Action |
|---|---|
| `apps/web/src/lib/resumes/storage.ts` | Modify — hardened private filesystem adapter |
| `apps/web/src/lib/resumes/storage.test.ts` | New — security and I/O tests |
| `apps/web/src/lib/resumes/backend.ts` | Modify — deterministic storage configuration |
| `apps/web/src/lib/resumes/backend.test.ts` | Modify — default/invalid-path wiring tests |
| `apps/web/src/app/api/v1/resumes/[resumeId]/versions/route.test.ts` | New — multipart API contract tests |
| `apps/web/src/lib/resumes/postgres-repository.integration.test.ts` | Modify — durable storage/cleanup coverage |
| `apps/web/src/components/workspace.tsx` | Modify — accurate queued-processing UX |
| `deploy/self-hosted/compose.yaml` | Modify — private persistent volume and mount path |
| `.env.example` | Modify — local storage configuration |
| `README.md` or `deploy/self-hosted/README.md` | Modify — volume backup/restore and interim extraction docs |

## Reusable Components (no changes needed)

- **`UploadForm`** in `apps/web/src/components/workspace.tsx` — accessible picker, drag/drop, client-side signature validation, and error display.
- **`uploadVersion`** in `apps/web/src/lib/resumes/client.ts` — multipart request construction and owner header.
- **`PostgresResumeRepository.upload`** — validates before storage, queues extraction, persists metadata transactionally, and calls `remove` on later transaction failure.
- **`ResumeFileStorage`** — existing minimal abstraction used unchanged by the repository.

## Verification

1. Run `pnpm --filter @lokr/web typecheck` and `pnpm --filter @lokr/web test` successfully.
2. Start Docker PostgreSQL and the app; create a resume and upload a valid PDF using the multipart API or existing dialog. Expect `201` and `queued` status with wording that processing is not enabled.
3. Confirm invalid signatures, oversize files, and storage failures do not leave file bytes or metadata records.
4. Recreate/restart the app container; confirm the uploaded metadata and byte file remain in the private `resume-files` volume.
5. Attempt to request the stored file through the app/public URL space and confirm no public path serves it.
6. Follow the documented backup/restore procedure for the resume-files volume and PostgreSQL metadata.

## Implementation Log

- Implemented `LocalResumeFileStorage` with random opaque object keys, private file and directory modes, atomic temporary-file writes, and normalized storage failures.
- Wired the backend to use `RESUME_STORAGE_PATH` or its private application-local `.data/resumes` default; Docker uses the fixed `/var/lib/lokr/resumes` mount through the `resume-files` named volume.
- Updated the upload dialog so it states that the CV is stored safely but processing is not enabled yet.
- Added storage tests and deployment/backup documentation.
- Verified locally on 2026-11-28: creating a resume then uploading a minimal valid PDF returned `201 Created` with `queued` / `not_ready` state. The stored object was written under the private application-local storage directory.
- `pnpm --filter @lokr/web typecheck` passed; `pnpm --filter @lokr/web test` passed with 29 tests and one opt-in integration test skipped. Docker container recreation persistence remains a deployment verification step because the app image was not rebuilt/recreated during this session.
