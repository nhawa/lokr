# CV Extraction with AI CLI

## Goal
Provide a separate user-triggered AI enrichment job only after local CV extraction is `ready`. It uses minimum necessary bounded locally extracted text, never automatically runs at upload, never overwrites local source text, and never exposes credentials to web/browser processes.

## Plan
1. Define a versioned JSON `resume_extract` response schema (normalized text, sections, uncertainty flags, source-provenance references); reject non-JSON/malformed/oversized output. Sanitization preserves source text/provenance and never silently changes CV facts.
2. Add restricted runner IPC over permission-restricted Unix socket only; no public listener. Runner verifies authenticated peer identity before reading frames, caps frames/concurrency/backpressure, and returns parsed safe result/error code only.
3. Run CLI in isolated non-root runner with empty workspace, read-only rootfs, dropped capabilities, cleared environment allowlist, no host-home/Docker-socket mounts, provider-required egress only, fixed temp dir cleanup, CPU/memory/PID limits, timeout/process-group termination, independent stdout/stderr caps, ANSI/control stripping, and no shell.
4. Pin executable hash/version/provenance and fixed argv; block installer/update behavior. Runner alone owns official CLI authentication credentials and never exposes, reads, serializes, or logs tokens to app/worker.
5. Require official CLI flags/config which disable tools, writes, approvals, arbitrary file access, and uncontrolled network access. If unavailable, provider remains unsupported.
6. Before runner call, validate upload MIME/signature/size/decompression and safely extract inert bounded text without executing macros/active PDF/DOCX content. Send only that bounded text—never the original file—and never log CV content, prompts, stdout/stderr, or raw provider errors.
7. Create a distinct AI enrichment job (not `resume_extraction_jobs`) with owner authorization, same-origin CSRF, per-owner rate/concurrency limit, cancellation, bounded retry, and safe audit event. Snapshot owner, resume/version/revision, provider/CLI/model, disclosure version/timestamp, and bounded-text hash; reject if source revision/hash changes. CLI credentials exist only in runner dedicated credential storage/environment and are never returned/logged/accessed by app/worker.
8. Fail closed on Linux peer-credential plus socket owner/mode/inode verification and startup self-test. Test authenticated/unauthenticated IPC, runner outage/restart, CLI unauthenticated/unavailable, fixed executable identity, malformed/oversized output, prompt injection, resource exhaustion, forced cleanup, ANSI stripping, concurrent lease/cancel, backpressure, secret redaction, fabricated claims/provenance, and uncertainty review UX. AI output remains untrusted review-required suggestions; unsupported/fabricated claims are flagged, never persisted as verified source facts.

## Gate
CLI stays disabled until a local PoC proves official noninteractive structured JSON mode, allowed authentication/terms, and enforceable no-tools/read-only restrictions.
