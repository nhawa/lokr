# Local-first CLI Bridge (mengikuti Career Ops)

## Keputusan
CLI berjalan di mesin pengguna. Server tidak menjalankan CLI atau menyimpan key. Browser-local key tidak pernah masuk manifest/instruksi. Manifest memberi input bounded bagi perintah CLI resmi/pinned; hasil diimpor sebagai artifact review-only.

## Kontrak manifest
`cv_enrichment_manifest` v1 adalah schema ketat (unknown field ditolak): task `resume_enrich`, job ID, owner-visible expiry/single-use nonce, provider/model/CLI version, consent disclosure snapshot, SHA-256 text hash, source revision, schema version, dan teks UTF-8 bounded. Limits: 1 MiB text, 8 KiB strings, 32 array items, depth 8, and 15-minute lifetime. Nonce is cryptographically random, stored server-side only as a hash, atomically consumed on import, and never logged. Manifest tidak berisi credential, storage path, executable argument arbitrary, atau file mentah.

UI hanya memberikan perintah CLI resmi yang pinned dengan flag aman/no-tools/no-workspace bila provider mendukungnya, provider disclosure, dan peringatan CV akan meninggalkan mesin. CLI bridge uses fixed executable allowlist and argv arrays—never shell interpolation, arbitrary path, or user arguments—and validates versioned output JSON before import. Jika CLI tidak mendukung flags tersebut, flow ditolak sebagai unsupported.

## Import
Manifest issuance and owner-scoped import require authentication, authorization, same-origin CSRF, per-owner rate limit, and content-free audit events. Import memakai body/nesting limit, Zod schema exact, dan transaksi idempotent. Ia memverifikasi pending local-import mode, owner/job/task/provider/model/schema/nonce/expiry, current revision, serta server-computed source text hash. Cancelled/running/terminal/stale/deleted source ditolak. Satu job hanya dapat `pending → imported|failed`; unique import record mencegah overwrite/concurrent replay.

Evidence offsets harus berada di source text; score dihitung ulang deterministik; fabricated/unsupported claim ditandai, bukan fact. Strings dirender aman.

## Storage/lifecycle
Migrasi menambah execution mode `local_import` dan state `imported`; worker tidak mengklaim mode tersebut. Existing pending/running worker jobs dimigrasi/ditolak eksplisit sebelum rollout. Import menyimpan `cv_enrichment_artifacts` owner-scoped terpisah: output, provider/model/CLI/schema/source revision/hash, provenance/citations, review status, audit metadata. Ia tidak mengubah `parsedText` atau source edit.

Artifacts dihapus bersama owner/source/job sesuai retention, tidak masuk logs/telemetry, dan backup/retention didokumentasikan.

## Tests
Manifest redaction/limits; command disclosure; malformed/deep/oversized/unknown JSON; replay/concurrency; expired/duplicate nonce; revision/hash race; unauthorized/rate-limited issuance/import; unsupported CLI version/flags; owner/task/provider/schema/nonce mismatch; stale/deleted/cancelled job; evidence offsets; fabricated claims; score tampering; unsafe render; import retention/deletion.