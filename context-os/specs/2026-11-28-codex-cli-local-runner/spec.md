# Codex CLI local runner

## Goal
Allow the single local Lokr owner to use an already-authenticated Codex CLI through a safe, server-side integration. The browser receives only runner status and a bounded response from a fixed, read-only task.

## User Stories
- As the local owner, I can see whether Codex CLI is installed and authenticated on this machine.
- As the local owner, I can run the designated read-only assistant action without exposing my ChatGPT/Codex credentials to the browser.
- As the local owner, I receive useful setup, timeout, unavailable, and failed-authentication messages.

## Requirements
- Run only within the Next.js Node.js runtime, bound to the local-owner flow.
- Detect the executable with a controlled executable path and a short timeout.
- Invoke only a fixed `codex exec --json` command constructed server-side; do not use a shell or accept browser-provided flags.
- Use a fixed work directory outside the Lokr repository and a read-only sandbox when supported by the installed CLI.
- Enforce a per-request timeout, one active invocation, and a maximum response/output size.
- Parse JSONL server-side, return a sanitized terminal result only, and do not log credentials, prompt text, raw events, or tokens.
- Fail closed when Codex is unavailable, not authenticated, unsupported, busy, timed out, or returns malformed output.
- Do not start device authentication or parse terminal login links/codes. The owner signs in manually on the host.

## Visual Design
Extend the existing Settings → CLI runner card using the same monochrome card, status pill, and action styling:
- unavailable/not connected: setup guidance and disabled action;
- ready: a concise connected status and one labeled run button;
- busy: disabled button with progress text;
- error: existing destructive alert treatment.

No new visual assets are required.

## Existing Code to Leverage
- `apps/web/src/components/workspace.tsx` for Settings UI and existing `Action`, `Panel`, `Alert`, and status patterns.
- `apps/web/src/app/api/v1/resumes/route.ts` for Node.js route structure and consistent error response handling.
- `apps/web/src/lib/resumes/client.ts` as the shape for a typed browser API client.

## Out of Scope
- Multi-user tenancy or remote access.
- Hosting Codex credentials in the app/database/browser.
- Browser execution of CLI commands.
- Arbitrary user prompts, shell commands, files, model selection, or CLI options.
- Automated ChatGPT/Codex login, device code generation/parsing, or OAuth subscription delegation.
- Persistent execution histories or raw traces.
