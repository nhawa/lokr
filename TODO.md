# Lokr Feature Board

Status based on the current repository; UI prototypes are not counted as complete backend features.

## ⬜ Not started

- [ ] **Production security review:** review remaining upload, deployment and dependency risks before exposure to untrusted users.
- [ ] **ADR-003 — License:** choose a license before public distribution. Related: [ADR-003](docs/adr/003-license-pending.md).

## 🚧 In progress

- [ ] **CV manager:** upload, version history, extraction status/retry, review and authentication are wired; verify the complete version/correction workflow end-to-end without API mocks. Related: [PRD](docs/PRD.md), [API contract](docs/specs/API_CONTRACT.md), [Data model](docs/specs/DATA_MODEL.md).
- [ ] **AI connection and matching:** multiple named browser-local BYOK/CLI connections with one active connection are implemented; OpenAI, OpenRouter, 9Router, and custom BYOK requests remain browser-direct. Consented matching stores owner-scoped validated results and evidence. Live-provider matching verification remains open; browser key exposure is an accepted security tradeoff.
- [ ] **Tailored CV:** file-first drafting, source comparison, review, and PDF export are implemented. Synthetic browser generation with live 9Router and OpenRouter passed with mocked Lokr APIs; a complete live-provider deployment flow remains unverified. Related: [ADR-004](docs/adr/004-resume-workflow.md), [API contract](docs/specs/API_CONTRACT.md).
- [ ] **Interview preparation:** owner-scoped applications, direct browser BYOK generation with explicit disclosure/consent, exact CV/job evidence validation, persisted sessions and practice answers, and deletion are implemented. Synthetic browser/API/PostgreSQL verification passed with mocked provider output; live OpenAI provider verification remains open. Related: [PRD](docs/PRD.md), [AI integration](docs/specs/AI_INTEGRATION.md).
- [ ] **CV enrichment:** requests can be queued, but the active worker does not process them; the UI disclosure suggesting active OpenAI processing is inaccurate. Manual local CLI result import requires review and does not run a CLI from Lokr.
- [ ] **AI CLI runner:** protocol/scaffold exists; runner transport and provider execution are not wired. Keep optional and gated by provider terms and isolation. Related: [AI integration](docs/specs/AI_INTEGRATION.md), [Security](docs/SECURITY.md), [Architecture](docs/ARCHITECTURE.md).
- [ ] **Release validation:** paired PostgreSQL and CV-volume backup/restore passed on isolated Compose with synthetic data; full isolated end-to-end acceptance tests remain open. Related: [Implementation plan](docs/implementation/PLAN.md), [Security](docs/SECURITY.md), [README](README.md).

## ✅ Done

- [x] **ADR-004 — CV workflow:** file-first accepted for the MVP. Related: [ADR-004](docs/adr/004-resume-workflow.md).
- [x] **ADR-006 — Multiple AI connections:** named browser-local BYOK/CLI list, one globally active connection, one-time legacy migration, and GET-only OpenAI metadata migration source. Synthetic browser/store/API tests passed; live provider calls are not part of this settings verification. Related: [ADR-006](docs/adr/006-ai-connections.md), [AI integration](docs/specs/AI_INTEGRATION.md), [API contract](docs/specs/API_CONTRACT.md).

- [x] **Saved jobs:** create, edit, view and archive manually entered jobs in PostgreSQL; jobs remain separate from applications. Related: [API contract](docs/specs/API_CONTRACT.md).

- [x] **Owner authentication and deployment:** first-run setup, login/logout, database-backed sessions, origin protection, and bounded login attempts. Isolated Compose fresh-install checks covered app, PostgreSQL, parser, worker, synthetic PDF/DOCX extraction and real-browser login. Upgrade checks covered database migrations from 008 and synthetic legacy PDF ownership migration, adoption and reprocessing. Related: [Security](docs/SECURITY.md), [Architecture](docs/ARCHITECTURE.md), [PRD](docs/PRD.md).
- [x] **Project foundation:** accepted stack, Next.js app, PostgreSQL/Drizzle migrations, and Docker Compose baseline. Related: [ADR-000](docs/adr/000-stack-accepted.md), [Architecture](docs/ARCHITECTURE.md), [Implementation plan](docs/implementation/PLAN.md).
- [x] **Private CV storage and extraction:** uploads persist in a private volume; the separate worker processes extraction jobs with leases and bounded retries. Related: [Architecture](docs/ARCHITECTURE.md), [Security](docs/SECURITY.md), [Data model](docs/specs/DATA_MODEL.md), [README](README.md).
- [x] **Backup instructions:** README documents backing up/restoring PostgreSQL and the private CV volume. Paired restore to a separate isolated Compose stack was verified with synthetic PDF/DOCX and application data. Related: [README](README.md), [Security](docs/SECURITY.md), [Implementation plan](docs/implementation/PLAN.md).
- [x] **P0 — Isolated document parsing:** PDF/DOCX parsing runs in a restricted parser service with resource limits, authenticated local IPC, and no network or CV-volume access. Synthetic PDF/DOCX and Compose isolation/recovery checks passed. Related: [Security](docs/SECURITY.md), [Architecture](docs/ARCHITECTURE.md).
- [x] **Worker startup and lease recovery:** the standard worker command needs no `NODE_OPTIONS`, stays active while idle, and recovers expired leases with bounded retries. Related: [Architecture](docs/ARCHITECTURE.md), [Data model](docs/specs/DATA_MODEL.md).
- [x] **Application tracking and dashboard:** owner-scoped persistent APIs cover application creation, status, notes, history, explicit next actions, counts, activity, and dashboard tasks. UI modules pass 25/25 with mocked APIs; real API/Compose evidence is recorded separately. Related: [PRD](docs/PRD.md), [API contract](docs/specs/API_CONTRACT.md), [Data model](docs/specs/DATA_MODEL.md).
