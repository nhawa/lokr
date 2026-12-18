# Lokr

**A self-hosted workspace for managing your job search — from resumes and job listings to applications and AI-assisted interview preparation.**

Lokr is an open-source-oriented **job application manager** designed to bring the job search process into one private, organized workspace. Instead of juggling spreadsheets, multiple resume files, job boards, and disconnected AI chats, you can manage the entire application journey in one place.

> **Project status: MVP v0.1 — under development.** The self-hosted stack includes owner setup/login, isolated resume parsing, an extraction worker, PostgreSQL, and explicit migrations. Browser-direct AI matching, CV tailoring, and interview preparation are implemented; automated CV enrichment, CLI task execution, and release hardening remain incomplete. This is not production-ready.

## Why Lokr?

Searching for a job involves more than submitting applications. You need to keep track of opportunities, customize resumes for different roles, prepare for interviews, and remember where each application stands.

Lokr aims to make that workflow easier while keeping you in control:

- **Self-hosted first:** Run Lokr on your own machine or infrastructure using Docker Compose.
- **Single-user MVP:** One account owner per installation; data ownership is modeled explicitly for future extensibility.
- **Bring your own AI (BYOK):** Configure a supported AI API with your own key. The separate CLI task runner is not yet connected.
- **Privacy-focused:** Store resumes and application records locally. Sending data to external AI providers must be explicit and transparent.
- **Human-reviewed output:** AI helps analyze and draft content, but you remain responsible for reviewing resumes and submitting applications.

## MVP feature status

| Feature | Current status |
| --- | --- |
| **Resume Manager** | Implemented: private PDF/DOCX uploads, extraction, review, and version history. |
| **Job Manager** | Implemented: save and manage job opportunities separately from applications. |
| **Application Tracker** | Implemented: persistent stages, notes, history, and explicit next actions. |
| **AI Resume Matching** | Implemented: consented provider-backed analysis, source-linked evidence, heuristic scoring, and saved history. |
| **Tailored Resumes** | Implemented: generate from a reviewed CV and saved job, edit and compare with the source, then review and download PDF. |
| **Interview Preparation** | Implemented: consented CV-grounded questions, evidence, saved sessions, and text practice. |
| **Dashboard** | Implemented: application counts, recent activity, and outstanding next actions. |
| **AI Settings** | Implemented: browser-local list of BYOK and CLI connections (OpenAI, OpenRouter, 9Router, custom OpenAI-compatible endpoints, Codex) with one active connection. |
| **CV Enrichment** | Incomplete: requests can be queued, but the active worker does not process them. Local CLI results can be imported manually for review. |
| **Cover Letter** | Implemented: generate an editable letter from a reviewed tailored CV after explicit provider consent and save it with the draft. |

> **Important:** Resume-match ratings are explainable **heuristics**, not official applicant tracking system (ATS) scores or promises of interview success. Lokr must not invent qualifications, experience, or achievements when tailoring a resume.

### Core Workflow

```mermaid
flowchart LR
    A[Upload resume] --> B[Save job]
    B --> C[Analyze match]
    C --> D[Review tailored resume]
    D --> E[Track application]
    E --> F[Prepare for interview]
    F --> G[Monitor progress]
```

To tailor a CV, open a saved job and choose **Tailored CV**. Choose a reviewed CV version and consent to send its text and the job description directly to the selected provider from your browser. You can select requirements from a match and edit them to describe your own experience; explicitly confirm that every selected point is true before generating. These are user-asserted facts, not source CV quotes. Claims without CV evidence remain unverified and require review before export. The provider identifies sections and experience entries; Lokr checks the structure, source quotes and experience dates before creating a draft. A response that fails validation must be generated again. Hide a draft block to omit it from preview and PDF while retaining it for later; showing it again requires saving and reviewing the updated draft. To regenerate a block, choose a direction, consent to send the disclosed data to your AI provider, then review and apply or discard the suggestion. AI suggestions can be inaccurate and do not replace the original CV. Edit a skills list together and inspect the supporting quotes for its items. Review every claim before downloading a PDF. Saving or exporting a draft never changes your original CV. Existing saved drafts remain available.

When creating an application, choose a source CV version or a saved tailored draft for the selected job. Lokr records a snapshot of the selected draft, so later edits or deletion do not change the application. The application’s tailored CV history marks its attached draft and notes when that draft has changed or been deleted. Unreviewed drafts are identified; review is still required before PDF export. Interview preparation currently uses the source CV version.
From an application’s detail page, open **CV Match analysis** to compare a reviewed CV version with the saved job. You can select a different CV without changing the application’s attachment; the detail-page verdict uses the attached source version, not a tailored snapshot. Open **Tailored CV** to select requirements from the saved source-CV match and use them as draft priorities; the application detail also shows the match as a read-only reference. Selections stay in the current page session; choose the same reviewed source version and confirm the points before generation. Open **Cover letter** to generate a letter from a reviewed draft. Editing or deleting a draft does not change the snapshot already attached to the application.

Manage saved drafts, including those linked to archived jobs, from **My CVs → Manage tailored CVs**. A reviewed tailored CV can also generate a cover letter after consent. Review every claim and save the letter to reopen it with that draft, or copy or download it. Deleting the tailored draft also deletes its saved cover letter.
On an application's **Cover letter** page, a saved letter opens automatically, even if its tailored draft has since been edited and needs review again. If several drafts have saved letters, the attached draft is preferred; otherwise the newest saved draft opens. You can choose another draft without changing the application snapshot. Generating a new letter still requires a reviewed tailored CV.

## AI Integrations

Resume matching, tailoring, and interview preparation call the selected BYOK provider directly from the browser using validated task-specific contracts. A separate provider-agnostic AI Gateway and CLI task runner remain planned.

| Connection type | Examples | MVP plan |
| --- | --- | --- |
| **AI API (BYOK)** | Supported providers using user-owned API keys | Primary integration path |
| **AI CLI / subscription** | Codex CLI, Claude Code CLI | Separate task runner not connected; a localhost-only Codex checklist is available when configured |
| **Additional CLI tools** | Kilo Code and other compatible tools | Evaluate after the adapter contract is stable |
| **Local inference** | Ollama | Potential follow-up, not guaranteed for the first release |

**A subscription is not the same as API access.** Whether a CLI-backed subscription can be used depends on its official supported interfaces and terms. Lokr will not scrape session cookies, extract authentication tokens, or impersonate first-party clients.

The separate **AI Runner** does not yet execute AI tasks. An independent, localhost-only Codex checklist in Settings invokes a fixed read-only prompt from the web process when explicitly configured; it is not connected to CV matching, tailoring, or interview preparation. Non-AI and API-based features do not require it.

In Settings → **AI providers**, add one or more named BYOK connections (OpenAI, OpenRouter, 9Router, or a custom OpenAI-compatible endpoint) or CLI connections (Codex). One connection is active for all AI tasks at a time; activating another switches the active provider. Connections, API keys, and the active selection stay in the current browser only. For 9Router, enter its base URL ending in `/v1` and a model such as `cx/gpt-6-luna`. 9Router uses JSON-object mode; Lokr validates the response locally. Other custom providers must support JSON-schema responses. Requests go directly from the browser to the active endpoint and require browser CORS. Choose only a provider you trust: it receives the key and task data. HTTPS is required except for local loopback addresses. CLI connections can be stored and activated, but AI tasks still require an active BYOK connection until the CLI runner executes tasks.

CV Match failures are recorded in the app's server log with a task ID, failure code, and, when available, a diagnostic category. The log contains no CV text, job description, API key, or provider response. In Compose, inspect it with `docker compose --env-file .env -f deploy/self-hosted/compose.yaml logs --timestamps app`. Docker rotates the app's log files at 10 MB, retaining up to three files; logs are removed when the container is removed or recreated. Older failures cannot gain diagnostics retroactively.

See [AI Integration Specification](docs/specs/AI_INTEGRATION.md), [AI Connectivity ADR](docs/adr/002-ai-connectivity.md), and [Security Model](docs/SECURITY.md).

## Technology Stack

The MVP stack is locked in [ADR-000](docs/adr/000-stack-accepted.md).

| Layer | Technology |
| --- | --- |
| Web application | Next.js App Router, React, TypeScript (strict mode) |
| Styling | Tailwind CSS |
| Application architecture | Modular monolith, server-side Node.js |
| Database | PostgreSQL |
| ORM and migrations | Drizzle ORM, Drizzle Kit |
| Validation | Zod |
| Document storage | Private local filesystem with persistent storage |
| AI | Provider-agnostic AI Gateway; optional isolated CLI Runner |
| Package manager | pnpm |
| Tests | Vitest, Playwright |
| Deployment | Docker Compose |
| CI | GitHub Actions |

## MVP Architecture

```mermaid
flowchart TB
    UI[Browser / Next.js UI] --> APP[Next.js Application Server]
    APP --> CORE[Domain Modules: Resumes, Jobs, Applications]
    APP --> AI[AI Gateway]
    CORE --> DB[(PostgreSQL)]
    CORE --> FS[(Private File Storage)]
    AI --> API[BYOK API Adapter]
    AI --> RUNNER[Optional Restricted CLI Runner]
    RUNNER --> CODEX[Codex CLI]
    RUNNER --> CLAUDE[Claude Code CLI]
```

**Planned repository structure** (some directories are not implemented yet):

```text
lokr/
├── apps/
│   ├── web/                    # Next.js UI and server (planned)
│   └── ai-runner/              # Optional IPC-only CLI runner scaffold; disabled pending an official CLI PoC
├── packages/
│   ├── core/                   # Domain and application logic
│   ├── database/               # Drizzle schemas, migrations, repositories
│   ├── ai/                     # AI Gateway and provider adapters
│   └── storage/                # Private document storage adapter
├── deploy/self-hosted/         # Docker Compose configuration
├── docs/                       # PRD, architecture, specs, ADRs, security
├── agent/tasks/                # Incremental coding-agent backlog
├── AGENTS.md                   # Instructions for AI coding agents
└── START_HERE_AGENT_PROMPT.md # Initial coding-agent prompt
```

Read the [Architecture](docs/ARCHITECTURE.md), [Data Model](docs/specs/DATA_MODEL.md), and [API Contract](docs/specs/API_CONTRACT.md) for implementation details.

## Roadmap

- [x] Define the self-hosted, single-user MVP scope.
- [x] Lock the technology stack and modular-monolith approach.
- [x] Document the AI Gateway contract and AI Runner security constraints.
- [ ] **Foundation:** Scaffold Next.js, PostgreSQL/Drizzle, Docker Compose, local authentication, and CI; core stack/auth are implemented, deployment/release verification remains open.
- [ ] **Core workflow:** Implement resume management, saved jobs, application tracking, and dashboard; major persistence/UI paths are implemented, full acceptance remains open.
- [ ] **AI API:** Browser-local BYOK and consented heuristic matching with persistent history are implemented; verify live provider behavior and finish remaining AI error/reliability gates.
- [ ] **CLI proof of concept:** Validate Codex/Claude Code compatibility, execution isolation, and provider terms.
- [ ] **AI features:** Build reviewable tailored resumes, PDF export, and interview preparation.
- [ ] **Release readiness:** Complete end-to-end tests, backup/restore guidance, setup documentation, and security review.

See the [Implementation Plan](docs/implementation/PLAN.md) and [Agent Task Backlog](agent/tasks/README.md).

## Getting Started

Requirements: Docker Compose, Node.js 22+, and pnpm.

1. Copy the environment template and set a unique database password. Keep the password in `POSTGRES_PASSWORD` and update the host-development `DATABASE_URL` password to match. Set `APP_BASE_URL` to the exact browser origin, including the port.

   ```bash
   cp .env.example .env
   ```

2. For upgrades, stop the app and worker, and back up PostgreSQL and the private resume volume together before changing ownership or applying migrations. Restore both from the same backup if an upgrade must be rolled back. Initialize a new volume or migrate an existing one while both services are stopped:

   ```bash
   docker compose --env-file .env -f deploy/self-hosted/compose.yaml stop app worker
   docker compose --env-file .env -f deploy/self-hosted/compose.yaml --profile migrate run --build --rm resume-ownership
   docker compose --env-file .env -f deploy/self-hosted/compose.yaml --profile migrate run --build --rm migrate
   ```

   The ownership step accepts existing UID 1001 and migrated UID 20002 files; it refuses unexpected entries, owners and symlinks without deleting data. If interrupted, fix the cause and rerun it before starting the app or worker.

3. Start the app, extraction worker, parser and PostgreSQL. The web app is bound to loopback only.

   ```bash
   docker compose --env-file .env -f deploy/self-hosted/compose.yaml up --build -d
   ```

4. Open the configured `APP_BASE_URL` and create the owner password during first setup. Keep the service accessible only to the trusted owner until setup is complete. The worker processes queued resume extractions separately and restarts unless stopped.

### Public development mode

To serve live web-source changes at the configured public HTTPS origin without rebuilding on every edit, start the app with the development override:

```bash
docker compose --env-file .env \
  -f deploy/self-hosted/compose.yaml \
  -f deploy/self-hosted/compose.dev.yaml up -d --no-deps app
```

The override bind-mounts web and shared-package sources; Next.js hot reloads changes. It retains the existing database, CV volume, owner authentication, and loopback-only app port. No migration or database backup is needed for code-only edits. Schema changes still require a database backup and migration before using the changed code.

The public URL remains internet-accessible and runs a development server, which can expose source and detailed errors. Keep owner authentication enabled and use synthetic/private-safe data only; do not use this mode for real users. To return to the production server, run the standard Compose deployment without the development override.

For development, run the worker and parser through Compose with the same private volume as the app:

```bash
docker compose --env-file .env -f deploy/self-hosted/compose.yaml up --build -d db parser app worker
```

Do not run an in-process or host-only parser as a fallback. If the parser is unavailable, uploads remain available and extraction jobs stay queued until it recovers.

Authentication uses an HttpOnly session cookie. For HTTPS behind a trusted reverse proxy, set `APP_BASE_URL` to the public HTTPS origin and configure TLS at the proxy. Requests from a different origin are rejected. Back up PostgreSQL and the private CV volume together before upgrading.

On upgrade, first setup adopts existing local owner-scoped records. If an AI enrichment job is still running, let it finish or its lease expire before retrying setup. Record the password securely; database and file backups do not recover a forgotten password.

`pnpm start` runs the web app on the host and does not share the Compose resume volume by default; do not use it for the upload/extraction workflow unless the app and Compose worker are explicitly configured to share the same private storage. Migrations use a transaction-scoped PostgreSQL advisory lock and ledger.

The migration-concurrency integration test is opt-in: run `pnpm --filter @lokr/database test:integration` with `LOKR_TEST_DATABASE_URL` set to a dedicated database whose name includes `lokr_test`. It creates and removes a unique schema; ordinary database tests exclude it.

### Database backup and restore

Back up the PostgreSQL database to a file on the host:

```bash
docker compose --env-file .env -f deploy/self-hosted/compose.yaml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > lokr.dump
```

Restore into a fresh, empty database with the same database user. `--clean` only removes objects in the archive; it does not guarantee removal of unrelated objects in an existing database.

```bash
cat lokr.dump | docker compose --env-file .env -f deploy/self-hosted/compose.yaml exec -T db \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists'
```

Resume metadata, versions, extraction jobs, and audit records are persisted in PostgreSQL. Original CV bytes are stored separately in the private named `resume-files` Docker volume; the app mounts it read-write, the worker mounts it read-only, and the parser cannot mount it. Extraction uses leased jobs with bounded automatic and manual retries.

Back up the resume-files volume together with the database metadata:

```bash
docker run --rm -v lokr_resume-files:/data -v "$PWD":/backup alpine \
  tar czf /backup/lokr-resume-files.tar.gz -C /data .
```

Restore into a fresh, empty resume-files volume only after stopping both the Lokr app and worker and restoring the matching database backup. Do not extract over an existing volume: files absent from the archive would remain. Confirm the actual volume name for your Compose project; `lokr_resume-files` below is an example.

```bash
docker run --rm -v lokr_resume-files:/data -v "$PWD":/backup alpine \
  tar xzf /backup/lokr-resume-files.tar.gz -C /data
```

The parser is Linux-only and accepts one document at a time through an authenticated Unix socket in a dedicated private volume. The socket directory is mode `0770`, owned by UID 20001 and GID 21000; the socket is mode `0660`. The app and worker use UID 20002, and the worker has supplemental GID 21000. The parser has no database credentials or network and runs non-root with a read-only root filesystem, a 512 MiB memory limit, one CPU, and 32 PIDs. Its bounded subprocess receives only the document being parsed. If the socket, peer credentials, or parser are unavailable, no local in-process fallback is used.

Each parser child has a 30-second CPU and wall-time limit and a 2 GiB virtual-address-space limit; the latter is not a RAM allocation. On startup the parser checks that its runtime can process synthetic PDF and DOCX fixtures under these limits. A failed check leaves extraction unavailable.

### Database integration tests

The local-import and resume-repository integration tests use the existing host-development `DATABASE_URL` from `.env` (or the environment). They create a randomly named schema and remove it after the run, leaving the configured database's `public` schema untouched. The normal test suite does not require PostgreSQL.

```bash
scripts/test-resume-db.sh
```

The configured database must be local (`localhost` or `127.0.0.1`). Start it before the command; the tests apply migrations only inside their temporary schema.

The native parser integration test is opt-in and must target an isolated Compose parser container with its worker stopped:

```bash
LOKR_TEST_PARSER_CONTAINER=<isolated-parser-container> pnpm --filter @lokr/document-parser test:integration
```

## Out of Scope for MVP v0.1

The first version does **not** include hosted SaaS, billing, managed AI credits, team accounts, automatic job submissions, browser extensions, automated job scraping, email synchronization, or camera/microphone-based mock interviews.

The goal is to deliver one reliable, end-to-end application-management workflow before expanding the feature set.

## Security and Privacy

Resumes, job descriptions, and AI credentials may contain sensitive information. The implementation must enforce owner authentication, secure uploads, private file storage, browser-local-only BYOK API keys that are never sent to or stored by the server, secret redaction in logs, and least-privilege AI Runner execution. Users should understand when resume content is sent to an external AI provider.

Review the [Security and Privacy Threat Model](docs/SECURITY.md) before implementing uploads or AI integrations. **Never commit** `.env` files, personal resumes, API keys, or CLI authentication tokens.

## Contributing

Lokr is currently in the foundation stage. Feedback on product requirements, user flows, accessibility, security, and AI adapter design is welcome.

Before implementing changes, review [`AGENTS.md`](AGENTS.md), the relevant specification, and the accepted architecture decisions. Keep contributions focused, testable, and consistent with the MVP scope.

**Open decision:** open-source license ([ADR-003](docs/adr/003-license-pending.md)). The [file-first CV workflow](docs/adr/004-resume-workflow.md) is accepted.

## License

**Not selected yet.** Lokr is intended to become an open-source project, but this repository does **not** grant an open-source license until the project owner selects a license and adds an appropriate `LICENSE` file. Please do not assume redistribution or reuse rights before that happens.

---

**Lokr** — *Track applications. Tailor resumes. Prepare with AI. Stay in control.*
