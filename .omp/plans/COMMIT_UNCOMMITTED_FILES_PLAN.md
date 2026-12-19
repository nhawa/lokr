# Commit all uncommitted files

## Context
The user requested that all uncommitted files be committed. The working tree contains modified tracked files and untracked files across interview evaluation, UI, database migration/schema, tests, specs, glossary, and agent configuration. Preserve the complete current change set; do not omit pre-existing files or split the changes.

## Approach
1. Review the full staged and unstaged diffs and read every untracked file/directory entry in the current working tree. Confirm the changes are coherent and contain no secrets or unrelated user data. Include every current modified and untracked path in the commit; do not reset, discard, or stage unrelated existing changes. Existing staged changes, if any, must be included in the same commit.
2. Run the targeted verification for the interview evaluation changes: web typecheck; relevant interview API/client/summary Vitest files; interview-session PostgreSQL integration test when `LOKR_TEST_DATABASE_URL` is configured, otherwise report it skipped with that exact reason. Run the interview browser spec if its dependencies and local services are already available; do not weaken tests or modify deployment state just to enable a check.
3. Commit the complete change set through the eval `commit` namespace, using a concise subject describing interview answer evaluation and session UI. Verify the commit result and that the committed change set is exactly the reviewed current work, without incorporating later unrelated edits.

## Critical files & anchors
- `apps/web/src/lib/interview/` — interview client, contracts, summary/evaluation logic and unit tests.
- `apps/web/src/app/api/v1/interview-sessions/` — session and evaluation/answer API routes.
- `packages/database/src/interview-session-repository.ts` and `packages/database/migrations/019_interview_session_run.sql` — persistence and migration.
- `apps/web/tests/review-fixes.spec.ts` — browser assertions; inspect its diff before running browser tests.
- `docs/adr/005-interview-evaluation.md` — decision governing persisted evaluations.

## Verification
- From repository root, run the package's defined web typecheck command and the narrow Vitest files covering interview client, summary, API routes, repository/migration as available.
- Run `packages/database/src/interview-session-repository.integration.test.ts` against the configured isolated PostgreSQL URL; if `LOKR_TEST_DATABASE_URL` is absent, state it was skipped because the variable is unset.
- For browser verification, run the relevant interview Playwright spec only if the existing local test setup is available; inspect `review-fixes.spec.ts` changes first. Report exact command and outcome for each check.
- After committing, report the commit hash, subject, files/change scope, checks and any skipped verification. Confirm no further action remains unless a check was unavailable or failed.

## Assumptions & contingencies
- “Uncommitted files” means all modified and untracked files currently shown by the repository, including `.agents/`, `.claude/`, and `skills-lock.json`; the explicit request authorizes including them. If review finds secret material or private user data, stop before committing and report the exact affected path(s) without exposing the sensitive value.