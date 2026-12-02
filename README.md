# Lokr

**A self-hosted workspace for managing your job search — from resumes and job listings to applications and AI-assisted interview preparation.**

Lokr is an open-source-oriented **job application manager** designed to bring the job search process into one private, organized workspace. Instead of juggling spreadsheets, multiple resume files, job boards, and disconnected AI chats, you can manage the entire application journey in one place.

> **Project status: MVP v0.1 — under development.** The self-hosted stack includes owner setup/login, a resume extraction worker, PostgreSQL, and explicit migrations. Resume parsing is not sandboxed and the full application workflow is not implemented; this is not production-ready.

## Why Lokr?

Searching for a job involves more than submitting applications. You need to keep track of opportunities, customize resumes for different roles, prepare for interviews, and remember where each application stands.

Lokr aims to make that workflow easier while keeping you in control:

- **Self-hosted first:** Run Lokr on your own machine or infrastructure using Docker Compose.
- **Single-user MVP:** One account owner per installation; data ownership is modeled explicitly for future extensibility.
- **Bring your own AI (BYOK):** Configure supported AI APIs with your own key, or connect compatible officially supported AI CLI tools.
- **Privacy-focused:** Store resumes and application records locally. Sending data to external AI providers must be explicit and transparent.
- **Human-reviewed output:** AI helps analyze and draft content, but you remain responsible for reviewing resumes and submitting applications.

## Planned MVP Features

| Feature | What it will do |
| --- | --- |
| **Resume Manager** | Upload PDF/DOCX resumes, extract and review text, and manage resume versions. |
| **Job Manager** | Save job opportunities, company details, source links, and job descriptions. |
| **Application Tracker** | Track stages, dates, notes, next steps, and application history. |
| **AI Resume Matching** | Compare a resume against a job description and explain strengths, relevant evidence, and skill gaps. |
| **Tailored Resumes** | Generate a job-specific draft that users can review, edit, and export as PDF. |
| **Interview Preparation** | Generate role-specific questions, talking points, and text-based answer frameworks. |
| **Dashboard** | See application status counts, recent activity, and an overview of the job search. |
| **AI Settings** | Configure connections, select a provider/model where supported, test connectivity, and understand errors. |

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

## AI Integrations

Lokr is designed around a **provider-agnostic AI Gateway**. Resume matching, resume tailoring, and interview preparation share a consistent task contract instead of depending directly on any individual AI provider.

| Connection type | Examples | MVP plan |
| --- | --- | --- |
| **AI API (BYOK)** | Supported providers using user-owned API keys | Primary integration path |
| **AI CLI / subscription** | Codex CLI, Claude Code CLI | Proof of concept through a restricted, isolated AI Runner |
| **Additional CLI tools** | Kilo Code and other compatible tools | Evaluate after the adapter contract is stable |
| **Local inference** | Ollama | Potential follow-up, not guaranteed for the first release |

**A subscription is not the same as API access.** Whether a CLI-backed subscription can be used depends on its official supported interfaces and terms. Lokr will not scrape session cookies, extract authentication tokens, or impersonate first-party clients.

The optional **AI Runner** will execute only explicitly supported CLI integrations in a restricted environment, separate from the web application. Non-AI functionality and API-based connections must remain usable without this runner.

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
- [ ] **Foundation:** Scaffold Next.js, PostgreSQL/Drizzle, Docker Compose, local authentication, and CI.
- [ ] **Core workflow:** Implement resume management, saved jobs, application tracking, and dashboard.
- [ ] **AI API:** Implement BYOK, explainable resume matching, and robust error handling.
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

2. On upgrades, stop the app and worker before migrating: `docker compose --env-file .env -f deploy/self-hosted/compose.yaml stop app worker`. Apply migrations explicitly using the image built from the current checkout. They are not run on service startup.

   ```bash
   docker compose --env-file .env -f deploy/self-hosted/compose.yaml --profile migrate run --build --rm migrate
   ```

3. Start the app, extraction worker, and PostgreSQL. The web app is bound to loopback only.

   ```bash
   docker compose --env-file .env -f deploy/self-hosted/compose.yaml up --build -d
   ```

4. Open the configured `APP_BASE_URL` and create the owner password during first setup. Keep the service accessible only to the trusted owner until setup is complete. The worker processes queued resume extractions separately and restarts unless stopped.

For host development, start PostgreSQL with Compose, then start the app from the repository root. `DATABASE_URL` in `.env` is for host commands; Compose services use the internal `db` hostname. Run the resume worker separately with `NODE_OPTIONS=--conditions=react-server pnpm --filter @lokr/resume-worker start`, supplying the same database and an absolute `RESUME_STORAGE_PATH` shared with the app. Compose migrations remain an explicit one-shot `migrate` profile operation.

Authentication uses an HttpOnly session cookie. For HTTPS behind a trusted reverse proxy, set `APP_BASE_URL` to the public HTTPS origin and configure TLS at the proxy. Requests from a different origin are rejected. Back up PostgreSQL and the private CV volume together before upgrading.

On upgrade, first setup adopts existing local owner-scoped records. If an AI enrichment job is still running, let it finish or its lease expire before retrying setup. Record the password securely; database and file backups do not recover a forgotten password.

```bash
pnpm install --frozen-lockfile
pnpm start
```

`pnpm start` runs database migrations before starting Next.js. Migrations use a transaction-scoped PostgreSQL advisory lock with Lokr's reserved signed-int32 key pair `(1817243642, 1)`, and a migration ledger, so concurrent local starts serialize bootstrap, check, and apply steps. If `DATABASE_URL` is missing, PostgreSQL is unavailable, or migration fails, startup stops and Next.js does not start. Use `pnpm dev` only when you intentionally need the UI development server without running migrations.

The migration-concurrency integration test is opt-in: run `pnpm --filter @lokr/database test:integration` with `LOKR_TEST_DATABASE_URL` set to a dedicated database whose name includes `lokr_test`. It creates and removes a unique schema; ordinary database tests exclude it.

### Database backup and restore

Back up the PostgreSQL database to a file on the host:

```bash
docker compose --env-file .env -f deploy/self-hosted/compose.yaml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > lokr.dump
```

Restore into an existing database:

```bash
cat lokr.dump | docker compose --env-file .env -f deploy/self-hosted/compose.yaml exec -T db \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists'
```

Resume metadata, versions, extraction jobs, and audit records are persisted in PostgreSQL. Original CV bytes are stored separately in the private named `resume-files` Docker volume, mounted into both the app and the extraction worker at `/var/lib/lokr/resumes`; the app does not expose a public file route. Extraction uses leased jobs with bounded automatic and manual retries.

Back up the resume-files volume together with the database metadata:

```bash
docker run --rm -v lokr_resume-files:/data -v "$PWD":/backup alpine \
  tar czf /backup/lokr-resume-files.tar.gz -C /data .
```

Restore only after stopping both the Lokr app and worker, and after restoring the matching database backup:

```bash
docker run --rm -v lokr_resume-files:/data -v "$PWD":/backup alpine \
  tar xzf /backup/lokr-resume-files.tar.gz -C /data
```

For host development, `RESUME_STORAGE_PATH` defaults to `.data/resumes` under the application working directory. Configure it only to a private path outside `apps/web/public`.

### Database integration tests

The local-import and resume-repository integration tests use the existing host-development `DATABASE_URL` from `.env` (or the environment). They create a randomly named schema and remove it after the run, leaving the configured database's `public` schema untouched. The normal test suite does not require PostgreSQL.

```bash
scripts/test-resume-db.sh
```

The configured database must be local (`localhost` or `127.0.0.1`). Start it before the command; the tests apply migrations only inside their temporary schema.

## Out of Scope for MVP v0.1

The first version does **not** include hosted SaaS, billing, managed AI credits, team accounts, automatic job submissions, browser extensions, automated job scraping, email synchronization, or camera/microphone-based mock interviews.

The goal is to deliver one reliable, end-to-end application-management workflow before expanding the feature set.

## Security and Privacy

Resumes, job descriptions, and AI credentials may contain sensitive information. The implementation must enforce owner authentication, secure uploads, private file storage, browser-local-only BYOK API keys that are never sent to or stored by the server, secret redaction in logs, and least-privilege AI Runner execution. Users should understand when resume content is sent to an external AI provider.

Review the [Security and Privacy Threat Model](docs/SECURITY.md) before implementing uploads or AI integrations. **Never commit** `.env` files, personal resumes, API keys, or CLI authentication tokens.

## Contributing

Lokr is currently in the foundation stage. Feedback on product requirements, user flows, accessibility, security, and AI adapter design is welcome.

Before implementing changes, review [`AGENTS.md`](AGENTS.md), the relevant specification, and the accepted architecture decisions. Keep contributions focused, testable, and consistent with the MVP scope.

**Open decisions:** resume editing strategy ([ADR-004](docs/adr/004-resume-workflow.md)) and open-source license ([ADR-003](docs/adr/003-license-pending.md)).

## License

**Not selected yet.** Lokr is intended to become an open-source project, but this repository does **not** grant an open-source license until the project owner selects a license and adds an appropriate `LICENSE` file. Please do not assume redistribution or reuse rights before that happens.

---

**Lokr** — *Track applications. Tailor resumes. Prepare with AI. Stay in control.*
