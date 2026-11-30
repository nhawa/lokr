# Confirmed requirements

- Scope is a local Lokr owner on the same host; remote or other-user access is rejected.
- Reuse the existing **Settings → CLI runner** panel and the current Next.js API-route style.
- First increment exposes CLI availability/authentication status plus one fixed, read-only Codex action using `codex exec --json`.
- The browser provides no arbitrary command, argument, model, sandbox, or work-directory control.
- Codex must not modify the Lokr source tree. It runs with a read-only sandbox when the installed CLI supports it, a dedicated working directory, timeout, and bounded output.
- Host-side Codex authentication is completed manually before the app runs. The browser only displays status/setup guidance; it neither starts nor parses an interactive login flow.
- Credentials, `auth.json`, raw JSONL events, and complete prompts are never persisted or returned to the browser. Responses are sanitized and bounded.
- No visual assets were supplied; match the existing monochrome Settings card UI.

## Existing code to reuse

- `apps/web/src/components/workspace.tsx`: Settings screen already describes the required restricted-process CLI runner boundary.
- `apps/web/src/app/api/v1/resumes/route.ts`: Node.js API-route error handling pattern.
- Existing project uses a single local-owner browser boundary and is presently a browser-only demo; server-side capability must fail closed if the runner configuration is missing.

## Provider constraint

Codex CLI is authenticated on the local host. This is an owner-scoped local integration, not a multi-user ChatGPT subscription bridge.
