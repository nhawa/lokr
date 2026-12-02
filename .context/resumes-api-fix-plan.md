# Fix `/api/v1/resumes` HTTP 500 — revised

## What was verified
- Docker PostgreSQL is healthy on `127.0.0.1:5432`; it has the resume tables and migration `001_resume_backend`.
- The local `.env` pointed at inactive port `5433`; it was corrected to `5432`, and the dev server was restarted.
- Direct PostgreSQL and Drizzle queries now succeed against the configured database.
- `GET /api/v1/resumes` still returns HTTP 500 after the configuration correction.

## Why the precise exception is hidden
The route catches all unknown errors and returns the generic `internal_error` response without emitting the underlying exception to the server log. The route's static database query works outside the request handler, so the remaining failure is in the server route/module execution path and cannot be identified safely from the client payload.

## Proposed next steps
1. Add server-side diagnostic logging for unexpected resume-route errors, including the request ID and error stack/cause. The API response will remain unchanged and will not expose internals.
2. Reproduce the request and read the local server log to identify the actual exception.
3. Apply the smallest permanent fix based on that exception, then verify the endpoint with a valid owner header.
4. Keep useful safe error logging (or remove temporary-only logging) and re-run verification.

## Scope
This requires a small source-code change solely to make a currently swallowed server error observable. No database data or schema changes are planned.
