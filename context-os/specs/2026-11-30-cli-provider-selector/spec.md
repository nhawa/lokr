# CLI provider selector

## Goal
Make the Settings CLI runner provider-neutral while preserving Codex as the only functional local CLI integration. The local owner can select from an allowlisted provider list, see provider-specific availability, and understand that Claude support is forthcoming.

## User Stories
- As the local owner, I can see which CLI provider is active.
- As the local owner, I can select Codex and use the existing secure local action.
- As the local owner, I can see that Claude is planned but unavailable without mistaking it for a usable integration.

## Requirements
- Add a provider select control at the top of the CLI runner card.
- Allowlist `codex` and `claude`; only `codex` is enabled.
- Default to Codex and persist that non-secret preference in browser local storage.
- A disabled Claude option has a clear “Coming soon” label.
- Keep provider-neutral labels for runner, action, access, and security copy; display the active provider where relevant.
- Keep all existing Codex runner controls and security behavior unchanged.
- Structure client UI around a provider descriptor so future providers require a defined adapter, not user-supplied executable information.

## Visual Design
Within the existing CLI runner card, add a labeled full-width provider selector between the explanatory copy and runner status. Preserve the screenshot’s existing monochrome card, spacing, dividers, alerts, and button treatment. Claude’s disabled option reads `Claude — Coming soon`.

## Existing Code to Leverage
- `codex-runner-card.tsx` for the card, status request, and run control.
- Workspace `Select` conventions and settings layout.
- The existing secured Codex API and runner for the active provider.

## Out of Scope
- Implementing Claude CLI or any other provider.
- User-supplied executable paths, CLI arguments, prompts, or shell commands.
- Server-side persistence or multi-user provider settings.
- Changing Codex authentication, sandboxing, or local-only policy.
