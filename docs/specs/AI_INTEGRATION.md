# AI Gateway & Subscription/CLI integration specification

## Connection types
- `api`: user supplies an official API key (BYOK) and chooses a model. The key stays only in browser-local storage; it is never sent to or stored by the Lokr server.
- `custom`: an owner-configured OpenAI-compatible base URL and model, stored with its API key in the browser only. Requests go directly to the configured endpoint; compatible endpoints must accept browser CORS and structured JSON output. Use HTTPS, or HTTP only for loopback. A custom endpoint receives the API key and the CV/job data disclosed for each task; its operator controls processing and retention. Redirects are rejected.
- `9router`: an owner-configured 9Router base URL and model, using the same browser-local storage and privacy protections. Requests use `response_format: json_object` and include the required output schema in the prompt; Lokr still validates the result and evidence locally. JSON-object mode alone does not guarantee schema compliance.
- `cli`: official CLI installed and authenticated in **runner's** execution environment (e.g., Codex CLI, Claude Code) if documented integration supports it and terms permit. Lokr does not proxy/capture tokens or simulate a first-party web client.
- `local`: optional Ollama/local inference adapter (P1, not required for first vertical slice).

## Owner-configured AI connections
- The owner can keep multiple named **AI connections** in browser-local storage: BYOK API connections (`openai`, `openrouter`, `9router`, `custom`) and CLI connections (`codex`). Each entry has an `id`, `name`, `kind`, provider, model/base URL or CLI provider, and test status where applicable.
- At most one connection is active at a time (`activeId`). AI features send requests only to the active API connection; CLI connections are stored and may be active, but tasks report that CLI execution is not yet supported.
- API keys remain only in browser-local storage. Adding, editing, activating, and deleting connections never sends keys or connection lists to the server.
- Feature dialogs disclose the active connection's name and destination (provider/base URL) and reset consent when the active connection changes.
- Existing single OpenAI metadata (`GET /api/v1/ai-connections`), legacy custom/OpenRouter/9Router local settings, and the legacy CLI preference are migrated once into the browser-local list on first load, preserving custom-over-OpenAI precedence and clearing legacy keys.

**Important:** A subscription to a chat service does not necessarily grant third-party API/automation rights. Validate plan, CLI invocation, auth, headless behavior, structured responses, and licensing/terms separately for each provider. Do not promise Grok or other subscriptions automatically integrate. “Command Code” product name remains unresolved.

## Provider-independent types (illustrative TypeScript, not a chosen runtime)
```ts
type AITaskType = 'resume_match' | 'resume_tailor' | 'interview_prep';
type AIConnection = { id: string; kind: 'api' | 'cli' | 'local'; provider: string; model?: string };
type AIRequest = {
  taskId: string;
  type: AITaskType;
  schemaVersion: 1;
  input: Record<string, unknown>;
  options: { timeoutMs: number; maxOutputBytes: number };
};
type AIResult = {
  taskId: string;
  schemaVersion: 1;
  status: 'completed' | 'failed' | 'cancelled';
  output?: Record<string, unknown>;
  error?: { code: 'AUTH' | 'NOT_INSTALLED' | 'TIMEOUT' | 'LIMIT' | 'BAD_OUTPUT' | 'UNSUPPORTED' | 'INTERNAL'; message: string };
};
interface AIAdapter { healthcheck(connection: AIConnection): Promise<unknown>; execute(request: AIRequest, connection: AIConnection): Promise<AIResult> }
```

## Matching rubric
Return a list of job criteria, per-criterion `status`: `supported` / `partial` / `not_found` / `unclear`, with `evidence` referencing existing CV spans and job requirements. Derive a **heuristic** score from criterion weights (e.g. supported=1, partial=0.5, not_found=0), exclude unclear or score conservatively and explain the rule. Never label it ATS score, probability of hiring, or certainty of job fit.
CV Match may reconcile bold Markdown markers and whitespace in provider evidence with the CV, but stores the exact matching source excerpt. When provider evidence cannot be grounded, the criterion is marked unclear and excluded from the score; the unverified text is not stored. The user can inspect the unverified quote in the current browser result, but it is lost on leaving or rerunning the analysis.

## Tailoring
LLM may suggest rewrites and ordering **without adding unverified claims**. Every concrete employment/education claim must trace to the source CV or explicit user edits. Any suspected new claim goes into an explicit `needs_review` field and must not be silently exported.
For user-confirmed tailoring points, prefer adding a capability to a relevant existing point or skill category over creating a new bullet. Rephrasing must preserve the original information; additions unsupported by the source quote remain unverified and require review.

The browser sends the reviewed CV text and saved job description directly to the selected provider only after disclosure and explicit consent. Each draft block may cite an exact excerpt of the reviewed CV. An excerpt is not proof that a rewrite is accurate. Blocks without evidence and owner edits require confirmation; the saved draft cannot be exported until the owner reviews the exact saved revision. The source CV is never modified.

Reviewed tailored drafts can also be used to generate an editable cover-letter draft. After explicit consent, the browser sends the reviewed source snapshot, visible tailored text, saved job description and optional writing approach directly to the selected provider. Users must review its claims and can explicitly save the letter with the tailored draft, or copy or download it. Deleting the tailored draft also deletes its saved letter.

## Interview preparation
Interview Prep creates sequential sessions of 4–12 questions (default 8), with per-question interview tips and exact job/CV evidence. The browser sends the job description and either the application's immutable Tailored CV Snapshot or its reviewed Source CV after one explicit consent; question generation, tips and each answer are sent directly to the selected provider, while the API key stays in browser storage. Each answer can be evaluated against the question, tips, job and CV; evaluations are heuristic estimates, are owner-scoped, and never enter CV drafts or exports. The browser validates provider output and the server rechecks evidence against the same CV text before saving. See ADR-005 for the decision to store provider-authored answer evaluations.

## CLI runner contract
- A typed IPC client exists in `apps/web/src/lib/ai-runner/client.ts`, but it is not wired to task execution. Separately, the web application can spawn a localhost-only Codex checklist with a fixed prompt when explicitly configured; this checklist does not process CV or job text and is not the isolated AI Runner.
- Protocol v1 request/response envelopes include matching `requestId` and `taskId`, a fixed schema version, bounded task options, and only `completed`, `failed`, or `cancelled` results. Malformed or mismatched responses fail closed as `bad_response`.
- The transport is not wired to a socket or CLI. `apps/ai-runner` validates the fixed protocol over standard input/output and returns `UNSUPPORTED`; it neither opens a listener nor spawns a provider CLI. Task execution requires a separate authenticated, isolated runner; the web application must never send credentials to it.
- CV enrichment jobs store source revision/hash and support lifecycle transitions, but the active worker loop does not claim them. Creating a request does not invoke a provider, and requests can remain pending. Manual local CLI result import is available for review without running a CLI from Lokr.
- Run as separate unprivileged process/service with minimal filesystem access, finite memory/CPU, temp directory and cleanup.
- Explicit allowlist by executable identity (resolved path and pinned command), argv flags controlled by adapter; never generic `sh -c` or arbitrary user commands.
- For agents whose CLI has tool-use/write capability: run in an empty isolated workspace and disable tools/approvals/permissions using **officially documented controls**; do not rely on a prompt alone. If safe restriction is not possible, mark adapter unsupported.
- No password/API key/session token transmission from app to runner; owner performs official authentication in runner's own environment as supported by vendor.
- IPC authenticated, preferably Unix socket with strict permissions or protected loopback; no public listener. Set output byte cap, input size cap, timeout and cancellation.
- Structured JSON output validated against explicit schema; strip ANSI codes; bound stdout/stderr; redact secrets and avoid logging resume content.
- CLI adapter is optional: if unavailable, API BYOK still works.
- Never mount host home directories or Docker socket by default. Explicit install/login instructions must acknowledge security and privacy implications.

## Adapter rollout gates
1. API BYOK adapter: baseline complete and tested.
2. Codex CLI PoC: confirm official noninteractive command, authenticated subscription behavior, input/output format, safe no-tools execution, errors; only then enable.
3. Claude Code CLI PoC with the same gates.
4. Additional tools (Kilo Code, Grok routes, other coding agents) added only after verifying official support and safety. Product names and aliases must be confirmed.

## Required integration tests
- key missing, invalid, exhausted quota, CLI binary missing, unauthenticated, malformed JSON, timeout, cancellation, oversized response, prompt injection in job description, AI fabricated CV claim, CLI permissions disabled, runner outage.
