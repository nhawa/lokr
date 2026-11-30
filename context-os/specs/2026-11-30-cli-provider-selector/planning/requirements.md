# Confirmed requirements

- A provider selector is visible now.
- Codex is the sole available provider and is selected by default.
- Claude appears as a disabled **Coming soon** option.
- The selector uses server-owned allowlisted provider IDs only; users cannot enter executable paths or commands.
- Persist the non-secret selected-provider preference locally in the browser until authenticated server-side settings exist.
- Existing local-only, read-only, fixed-action, timeout, output-bound, and credential-isolation controls remain mandatory for every future adapter.
- Reuse the existing CLI runner card, Lokr `Select`, status, alerts, and monochrome visual style. No new assets are required.

## Existing code to reuse

- `apps/web/src/components/codex-runner-card.tsx`: current runner Settings card.
- `apps/web/src/components/workspace.tsx`: shared `Select` control and Settings layout.
- `apps/web/src/lib/codex/runner.ts`: existing secured Codex adapter that should move behind a provider-neutral contract.

## Visual reference

The supplied screenshot confirms the current card structure. Add the selector above runner status and revise all user-facing wording from Codex-specific to provider-neutral except where the selected provider name is intentionally displayed.
