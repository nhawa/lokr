# Lokr MVP architecture — accepted stack

## Context
Single-user self-hosted **Next.js App Router + TypeScript modular monolith**, with **PostgreSQL + Drizzle ORM**, private local filesystem and optional separate restricted CLI AI Runner. UI and HTTP boundaries live in `apps/web`; business logic lives in framework-independent packages.

```mermaid
flowchart TB
  Browser[Local browser] --> Web[Web UI and app server]
  Web --> CV[CV/Document module]
  Web --> Jobs[Jobs/Applications module]
  Web --> Prep[AI features: Match / Tailor / Interview]
  Prep --> Gateway[AI Gateway: normalized task contract]
  Gateway --> API[API adapter: BYOK]
  Gateway --> Runner[Optional constrained CLI Runner]
  Gateway -. future .-> Local[Local model adapter]
  Runner --> Codex[Official Codex CLI]
  Runner --> Claude[Official Claude Code CLI]
  Runner -. validate .-> Other[Other supported CLI]
  CV --> Storage[(Private local file volume)]
  CV --> DB[(Database)]
  Worker[Separate resume extraction worker] --> Storage
  Worker --> DB
  Jobs --> DB
  Prep --> DB
  Web --> DB
```

## Stack and repository boundaries
- `apps/web`: Next.js App Router, React, Tailwind CSS, thin route handlers/server actions and UI. Owner identity comes from an authenticated session, not a client-supplied owner header.
- `packages/core`: domain entities, pure business logic, application use cases; no dependency on Next.js.
- `packages/database`: Drizzle schema, Postgres connection, migrations, repositories.
- `packages/ai`: typed gateway tasks, adapters, response validation, security constraints.
- `packages/storage`: private local filesystem adapter and interfaces.
- `apps/worker`: separate long-running resume extraction worker using the database queue and private file volume.
- `apps/ai-runner` (later optional): restricted CLI process/container, separate from web runtime and disabled by default.
- `deploy/self-hosted`: Compose app, extraction worker and Postgres, volume persistence, optional runner profile in later task.

Use Node.js server runtime for filesystem, CLI IPC and database connectivity, never an Edge runtime for these paths. Use Zod validation at all external boundaries. BYOK API keys stay in browser-local storage and must never be sent to server-side code.

## Modules
- `identity`: owner login, session and authorization. Single owner initially, `user_id` in domain records.
- `resumes`: original uploads, extracted text, versions, user corrections.
- `jobs`: saved job and companies.
- `applications`: status transition, notes, events.
- `ai-gateway`: provider-independent task interface; schema validation and deterministic score math.
- `ai-adapters`: official API adapters and CLI adapter clients.
- `ai-runner`: **separate process/container** with restricted commands, not a general shell/agent.
- `documents`: trusted extraction, export, and file lifecycle.
- `dashboard`: queries and charts based on local data.

## Runtime and trust boundaries
1. Browser -> server: single-owner authenticated sessions and same-origin protection guard application APIs. First setup must be accessible only to the trusted owner.
2. Server -> external API: only on user-triggered invocation; announce disclosure and provider.
3. Server -> CLI Runner: local authenticated IPC; send minimum necessary sanitized prompt and files; runner returns only bounded, parsed result.
4. Runner -> provider CLI: use official installed tooling/auth; no token harvesting. Treat CLI subscription support as provider/tool specific and subject to TOS/technical validation.
5. Server -> local storage: randomized opaque filename, path traversal prevention, ownership checks.

## Recommended flow for long AI tasks
`create task` -> `pending` -> worker/runner `running` -> output schema validate -> `completed/failed/cancelled`. Persist state and safe error category; no raw secrets and no unbounded transcript logging. Resume extraction uses a separate worker and database-backed jobs with leases and bounded retries.

## Deployment target
- Run the app and resume extraction worker as separate services with persistent database and private file volumes; add a separate AI Runner only if CLI integration is enabled.
- Never mount `/var/run/docker.sock` into app/runner.
- The Compose stack binds the web app to loopback. Apply migrations explicitly with the one-shot `migrate` service before starting or upgrading the app and worker.
- Resume parsing currently runs without a dedicated sandbox. The separate worker is not parser isolation; parser isolation and resource limits remain necessary before accepting untrusted documents.

## Compatibility principle
All AI features call `runTask(task, context, connection)` and never call `codex`, `claude` or a specific provider directly. See `docs/specs/AI_INTEGRATION.md`.
