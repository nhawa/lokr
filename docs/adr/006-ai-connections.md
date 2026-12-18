# ADR-006: Multiple browser-local AI connections with one active connection

Owners can add, edit, test, delete, and explicitly activate multiple named AI connections of kind API (OpenAI, OpenRouter, 9Router, or custom OpenAI-compatible) or CLI. The whole list and active selection live in browser-local storage so BYOK keys are never sent to the server. At most one connection is active globally; feature dialogs disclose only that active connection and reset consent when it or its destination changes. Adding a connection does not activate it, and kind/provider variant are immutable after creation.

CLI connections can be stored and activated, but task execution remains unsupported until the restricted AI Runner is wired; features show that limitation instead of silently falling back. The server's `ai_connections` table and `GET /api/v1/ai-connections` are kept only as a read-only migration source for an existing OpenAI model while legacy browser keys are converted on first load; `PUT` and server-side writes are removed. Legacy browser keys are cleared after migration.

## Considered Options

- Server-stored connection metadata list: rejected because keys must stay in the browser for cross-feature use, so metadata without keys could not execute requests and would split truth across two stores.
- Multiple simultaneously active providers or per-task provider selection: rejected in favor of one explicit global active connection so disclosure and consent identify a single destination.
- Dropping the server table immediately: rejected to preserve the configured OpenAI model for existing installs during migration; table removal is deferred.

## Consequences

- Connection lists and active selection do not sync across browsers or devices.
- Legacy migration is asynchronous because it reads OpenAI metadata from the server once; corruption fails closed until the owner clears or repairs browser storage.
