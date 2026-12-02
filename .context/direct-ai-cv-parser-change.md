# Perubahan Rencana: Ekstraksi CV dengan AI dari Settings

## Kontrak dan alur

Tambahkan task provider-netral `resume_extract` dengan schema Zod versioned. Input terdiri dari teks inert/metadata yang bounded, bukan instruksi yang dipercaya dari CV; sistem prompt tetap menyatakan seluruh isi CV untrusted. Output schema berisi `markdown`, `truncated`, dan `schemaVersion`; hasil hanya dapat mengisi `parsedText` setelah validasi.

Upload tidak menerima provider/model/credential. Settings menyimpan active connection snapshot owner-scoped. Saat upload, aplikasi membuat version + consent snapshot + job dalam salah satu state:
- `awaiting_configuration`: belum ada connection aktif;
- `awaiting_consent`: connection ada tetapi owner belum menyetujui transfer;
- `queued`: snapshot connection dan consent immutable tersedia.

Settings change tidak mengubah job/version yang sudah consented. Reprocess membuat consent + connection snapshot baru secara eksplisit.

## Settings

- `byok_openai`: server-only API, endpoint/model allowlist, API key encrypted at rest dengan owner-controlled secret, masked GET, rotation/deletion/healthcheck, redaction dari respons/log/telemetry.
- `codex_cli`: disabled sampai PoC dokumenter membuktikan official noninteractive invocation, terms/auth yang diizinkan, structured output, dan no-tools/no-write restriction. Setelah itu hanya runner terpisah melalui IPC yang boleh menjalankannya.
- Consent per version menyimpan owner, provider/model/kind snapshot, CV data category, retention disclosure/policy version, timestamp, dan revocation status.

## Worker

Worker mengambil owner/version/file/consent/connection snapshot dari database, memverifikasi ownership, consent aktif, checksum/size, dan open private storage descriptor. Ia hanya mengirim minimum konten ke adapter; tidak melog filename/path/storage key/CV/prompt/secret/raw response.

BYOK berjalan server-side. Codex berjalan di runner unprivileged: IPC authenticated, executable/argv fixed, workspace kosong, input/output bounded, timeout/cancel, restricted egress/resource, tanpa home/resume volume/secret/Docker socket. Runner tak menerima API key/token dan tak mengembalikan transcript/stderr.

## File safety dan state

Sebelum AI: magic/size validation, archive/decompression limits, macro/encrypted/active PDF/external relationship/traversal/malformed rejection. Gunakan sanitizer/extractor terisolasi untuk menghasilkan teks inert; raw file hanya jika provider resmi mendukung dan structural gate lulus.

Tambahkan failure code: `configuration_missing`, `consent_missing`, `authentication`, `quota`, `rate_limited`, `timeout`, `runner_unavailable`, `unsupported_input`, `malformed_output`, `output_too_large`, `cancelled`. Consent/configuration tidak memakai automatic attempt. Worker memperluas claim menjadi heartbeat/renewal/reclaim/cancel/failure atomic, fence lease token, dan active-reader cleanup.

## Implementation order

1. Migrations/state/consent + connection snapshot.
2. Provider-neutral AI contract/gateway + BYOK Settings/secret lifecycle.
3. Isolated sanitizer and worker AI adapter; BYOK path.
4. Privacy UX/disclosure/reprocess/test.
5. Codex runner PoC, deployment, and adapter—optional/disabled until accepted.

Update `docs/specs/CV_LOCAL_EXTRACTION_STAGE1.md`, architecture/deployment docs, backup/deletion policy, and E2E/unit/integration tests for settings/consent/snapshot/provider errors/security redaction.

## Operational security details

The owner-controlled secret is created during authenticated server setup, entered only on a server-rendered unlock flow, derived with Argon2id plus per-owner salt, and never persisted or sent to the browser after submission. The server validates key material at startup and remains locked/fail-closed until owner unlock. Rotation unwraps/re-wraps credential DEKs; backups include ciphertext/wrapped DEK/salt/version but never secret. Losing it permanently disables recovery of encrypted BYOK keys.

Consent revocation blocks all unclaimed jobs immediately and sends cancellation to running work; it cannot recall data already accepted by a provider, which the disclosure states. Snapshots reference immutable connection ID + credential version only—never copied secret material.

Sanitization runs in separate no-network container/process: non-root, read-only root, bounded tmpfs, CPU/memory/PID/time limits, no resume volume (bytes IPC only), and cleanup/process-group kill on failure. Raw-file transfer is disabled by default and requires separate per-version consent disclosure naming original-document transfer.

Provider endpoints are fixed/allowlisted HTTPS origins; redirect is rejected and DNS/IP validation blocks loopback, private, link-local, and metadata ranges. Endpoint choice never comes from request/Settings input.

Retention/deletion: raw upload, sanitized text, temporary data, jobs, and response payloads are deleted per owner lifecycle; consent/audit preserves only minimal non-secret record. Connection deletion deletes encrypted material; provider retention is disclosed as external/non-recallable.

All upload/version/consent/job rows use owner-scoped idempotency key and transactional snapshots. Worker completion/retry/reprocess require version revision + lease token/state predicates; provider request idempotency derives from immutable job ID. Reprocess creates a new explicit snapshot/job, and stale outputs cannot overwrite newer revision.