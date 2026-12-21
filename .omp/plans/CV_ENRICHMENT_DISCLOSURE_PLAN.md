# CV enrichment disclosure fix

## Context
The CV editor currently states that a request sends reviewed CV text to OpenAI and records consent, but the deployed worker does not invoke `runCvEnrichmentWorkerOnce`; requests remain unprocessed. Make the UI accurately state that automatic enrichment is unavailable and direct users to the existing Local CLI import flow. Preserve the backend job APIs and their existing tests; this change does not add a provider runner.

## Approach
1. In `apps/web/src/components/workspace.tsx`, remove the `createCvEnrichmentJob` and `cancelCvEnrichmentJob` client imports, the `CvEnrichmentJobResponse` type import, the `enrichmentJob`/`enrichmentError`/`enrichmentBusy` state, and the `createEnrichment`/`cancelEnrichment` handlers. These are only used by the CV editor’s nonfunctional request panel.
2. In the same file’s `DocumentEditor` JSX panel `id="cv-enrichment"`, replace the claim that CV text is sent to OpenAI and all request/cancel/pending UI with a concise notice: “Automatic CV enrichment is not available yet. No CV data is sent from this panel. Use Local CLI import below to prepare suggestions locally; imported suggestions require review.” Retain the panel title and ID. Do not alter the adjacent Local CLI import panel or its manifest/import/review behavior.
3. In `TODO.md`, update only the CV enrichment bullet to state that the UI no longer offers automatic requests, the active worker still does not process queued jobs, and local CLI result import remains manual and reviewable.

## Verification
From the repository root, after the final edit:
- `pnpm --filter @lokr/web typecheck` — must exit 0.
- `pnpm --filter @lokr/web exec vitest run src/lib/cv-enrichment src/app/api/v1/cv-enrichment-jobs` — run the full matching test modules; all tests must pass.
- Search `apps/web/src/components/workspace.tsx` for `createCvEnrichmentJob`, `cancelCvEnrichmentJob`, `provider: 'openai'`, `Enrichment request is pending`, and `sent to OpenAI`; none should remain in the editor UI. Search the whole `apps/web/src` tree for the same creation/cancellation APIs to confirm only route/client tests and backend/API definitions remain.
- E2E browser evidence is not required for this copy/control removal because this environment’s E2E config builds and starts a separate server and no isolated DB is configured; report that limitation rather than claiming visual verification.

## Assumptions & contingencies
- Keep API routes and client exports: their contracts/tests remain independently valid, and deleting them is not necessary to stop the misleading UI behavior.
- If the web typecheck finds unrelated existing failures, report them separately; do not expand this change to fix unrelated code.