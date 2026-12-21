import { describe, expect, it, vi } from 'vitest';

import type { DatabaseConnection } from './client';
import { applyMigrations } from './migration';

describe('applyMigrations', () => {
  it('locks before checking an already-applied migration', async () => {
    const calls: string[] = [];
    const transaction = Object.assign(
      vi.fn(async (strings: TemplateStringsArray) => {
        calls.push(strings[0]);
        return [{ id: '004_remove_ai_connection_secrets' }];
      }),
      { unsafe: vi.fn(async (query: string) => { calls.push(query); return query.startsWith('SELECT id') ? [{ id: '004_remove_ai_connection_secrets' }] : []; }) },
    );
    const sql = Object.assign(
      vi.fn(),
      {
        unsafe: vi.fn(async (query: string) => { calls.push(query); }),
        begin: vi.fn(async (callback: (tx: typeof transaction) => Promise<void>) => callback(transaction)),
      },
    );

    await applyMigrations({ sql: sql as unknown as DatabaseConnection['sql'], db: {} as never, close: async () => undefined });

    expect(calls).toEqual([
      'SELECT pg_advisory_xact_lock(1817243642, 1)',
      'CREATE TABLE IF NOT EXISTS _lokr_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      "SELECT id FROM _lokr_migrations WHERE id = '001_resume_backend'",
      "SELECT id FROM _lokr_migrations WHERE id = '002_resume_extraction_worker'",
      "SELECT id FROM _lokr_migrations WHERE id = '003_ai_connection_snapshots'",
      "SELECT id FROM _lokr_migrations WHERE id = '004_remove_ai_connection_secrets'",
      "SELECT id FROM _lokr_migrations WHERE id = '005_cv_enrichment_jobs'",
      "SELECT id FROM _lokr_migrations WHERE id = '006_cv_enrichment_job_leases'",
      "SELECT id FROM _lokr_migrations WHERE id = '007_local_import_artifacts'",
      "SELECT id FROM _lokr_migrations WHERE id = '008_cv_enrichment_artifact_review'",
      "SELECT id FROM _lokr_migrations WHERE id = '009_single_owner_auth'",
      "SELECT id FROM _lokr_migrations WHERE id = '010_parser_request_id'",
      "SELECT id FROM _lokr_migrations WHERE id = '011_jobs'",
      "SELECT id FROM _lokr_migrations WHERE id = '012_applications'",
      "SELECT id FROM _lokr_migrations WHERE id = '013_application_next_action'",
      "SELECT id FROM _lokr_migrations WHERE id = '014_ai_match_tasks'",
      "SELECT id FROM _lokr_migrations WHERE id = '015_interview_sessions'",
      "SELECT id FROM _lokr_migrations WHERE id = '016_tailored_drafts'",
      "SELECT id FROM _lokr_migrations WHERE id = '017_application_tailored_cv'",
      "SELECT id FROM _lokr_migrations WHERE id = '018_tailored_cover_letter'",
      "SELECT id FROM _lokr_migrations WHERE id = '019_interview_session_run'",
      "SELECT id FROM _lokr_migrations WHERE id = '020_browser_extension'",
    ]);
    expect(transaction.unsafe).toHaveBeenCalledTimes(22);
  });
});
