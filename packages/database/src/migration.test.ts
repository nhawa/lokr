import { describe, expect, it, vi } from 'vitest';

import type { DatabaseConnection } from './client';
import { applyMigrations } from './migration';

describe('applyMigrations', () => {
  it('locks before checking an already-applied migration', async () => {
    const calls: string[] = [];
    const transaction = Object.assign(
      vi.fn(async (strings: TemplateStringsArray) => {
        calls.push(strings[0]);
        return [{ id: '001_resume_backend' }];
      }),
      { unsafe: vi.fn(async (query: string) => { calls.push(query); return query.startsWith('SELECT id') ? [{ id: '001_resume_backend' }] : []; }) },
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
    ]);
    expect(transaction.unsafe).toHaveBeenCalledTimes(3);
  });
});
