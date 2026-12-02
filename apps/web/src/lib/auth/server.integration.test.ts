import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabaseConnection, type DatabaseClient, type DatabaseConnection } from '@lokr/database';
import { applyMigrations } from '@lokr/database/migration';

const state = vi.hoisted(() => ({ database: undefined as DatabaseClient | undefined }));
vi.mock('@lokr/database', async (original) => ({
  ...await original<Record<string, unknown>>(),
  getDatabase: () => state.database!,
}));

import { authenticateRequest, authLogin, authLogout, authSetup, authStatus } from './server';

const url = process.env.LOKR_TEST_DATABASE_URL;
const marked = (() => {
  try { return Boolean(url && new URL(url).pathname.includes('lokr_test')); } catch { return false; }
})();
const schema = `lokr_auth_test_${randomUUID().replaceAll('-', '')}`;
let admin: DatabaseConnection;
let connection: DatabaseConnection;
const origin = 'https://lokr.example';
const password = 'a strong test password';

function post(body: object, cookie?: string): Request {
  return new Request(`${origin}/api/auth`, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body),
  });
}
function withCookie(cookie: string): Request {
  return new Request(`${origin}/api`, { headers: { cookie } });
}

describe.skipIf(!marked)('PostgreSQL single-owner authentication', () => {
  beforeAll(async () => {
    vi.stubEnv('APP_BASE_URL', origin);
    admin = createDatabaseConnection(url!);
    await admin.sql.unsafe(`CREATE SCHEMA "${schema}"`);
    const scopedUrl = new URL(url!);
    scopedUrl.searchParams.set('search_path', `${schema},public`);
    connection = createDatabaseConnection(scopedUrl.toString());
    state.database = connection.db;
    await applyMigrations(connection);
  });
  afterAll(async () => {
    await connection?.close();
    if (admin) {
      await admin.sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.close();
    }
    vi.unstubAllEnvs();
  });

  it('atomically adopts all legacy records, bounds concurrent login attempts and revokes sessions', async () => {
    await connection.sql`INSERT INTO resumes (id, owner_id, label) VALUES ('r1', 'old1', 'One'), ('r2', 'old2', 'Two')`;
    await connection.sql`INSERT INTO resume_versions (id, resume_id, version, extraction_status, review_status, revision) VALUES ('v1', 'r1', 1, 'queued', 'not_ready', 'rev')`;
    await connection.sql`INSERT INTO resume_audit_events (id, resume_id, owner_id, event_type) VALUES ('audit1', 'r1', 'old1', 'upload')`;
    await connection.sql`INSERT INTO ai_connections (id, owner_id, kind, provider, is_default) VALUES ('c1', 'old1', 'api', 'openai', 1), ('c2', 'old2', 'api', 'openai', 1)`;
    await connection.sql`INSERT INTO cv_enrichment_jobs (id, owner_id, resume_id, resume_version_id, resume_revision, resume_text_hash, consent_provider, consent_data_leaves_machine) VALUES ('j1', 'old1', 'r1', 'v1', 'rev', 'hash', 'openai', 1)`;
    await connection.sql`UPDATE cv_enrichment_jobs SET status = 'running', locked_at = now(), locked_by = 'worker', lease_token = 'lease', lease_expires_at = now() + interval '1 minute' WHERE id = 'j1'`;
    expect((await authSetup(post({ password }))).status).toBe(503);
    await connection.sql`UPDATE cv_enrichment_jobs SET lease_expires_at = now() - interval '1 second' WHERE id = 'j1'`;
    await connection.sql`INSERT INTO cv_enrichment_artifacts (id, job_id, owner_id, resume_id, resume_version_id, resume_revision, resume_text_hash, provider, output, provenance) VALUES ('a1', 'j1', 'old1', 'r1', 'v1', 'rev', 'hash', 'openai', '{}', '{}')`;
    await connection.sql.unsafe(`CREATE FUNCTION reject_adoption() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$; CREATE TRIGGER reject_adoption BEFORE UPDATE ON cv_enrichment_jobs FOR EACH ROW EXECUTE FUNCTION reject_adoption()`);
    expect((await authSetup(post({ password }))).status).toBe(503);
    expect((await (await authStatus(new Request(origin))).json()).initialized).toBe(false);
    expect((await connection.sql`SELECT owner_id FROM resumes ORDER BY id`).map((row) => row.owner_id)).toEqual(['old1', 'old2']);
    expect((await connection.sql`SELECT status FROM cv_enrichment_jobs WHERE id = 'j1'`)[0].status).toBe('running');
    expect((await connection.sql`SELECT count(*)::int AS count FROM ai_connections WHERE is_default = 1`)[0].count).toBe(2);
    await connection.sql.unsafe('DROP TRIGGER reject_adoption ON cv_enrichment_jobs');

    const setups = await Promise.all([authSetup(post({ password })), authSetup(post({ password }))]);
    expect(setups.map((result) => result.status).sort()).toEqual([200, 409]);
    const setupCookie = setups.find((result) => result.status === 200)!.headers.get('set-cookie')!;
    expect(setupCookie).toContain('HttpOnly');
    expect(setupCookie).toContain('SameSite=Strict');
    expect((await connection.sql`SELECT status FROM cv_enrichment_jobs WHERE id = 'j1'`)[0].status).toBe('pending');
    expect(setupCookie).toContain('Secure');
    const session = await authenticateRequest(withCookie(setupCookie));
    expect(session?.ownerId).toMatch(/^owner_/);
    for (const table of ['resumes', 'resume_audit_events', 'ai_connections', 'cv_enrichment_jobs', 'cv_enrichment_artifacts']) {
      const owners = await connection.sql.unsafe(`SELECT DISTINCT owner_id FROM ${table}`);
      expect(owners.map((row) => row.owner_id)).toEqual([session!.ownerId]);
    }
    expect((await connection.sql`SELECT count(*)::int AS count FROM ai_connections`)[0].count).toBe(2);
    expect((await connection.sql`SELECT count(*)::int AS count FROM ai_connections WHERE is_default = 1`)[0].count).toBe(1);
    const stored = await connection.sql`SELECT token_hash FROM auth_sessions`;
    expect(stored[0].token_hash).not.toContain(setupCookie.split(';')[0].split('=')[1]);
    expect(await authenticateRequest(new Request(origin, { headers: { 'x-lokr-owner-id': session!.ownerId } }))).toBeNull();

    const failures = await Promise.all(Array.from({ length: 7 }, () => authLogin(post({ password: 'wrong' }))));
    expect(failures.filter((result) => result.status === 401)).toHaveLength(5);
    expect(failures.filter((result) => result.status === 429)).toHaveLength(2);
    expect((await authLogin(post({ password }))).status).toBe(429);
    await connection.sql`UPDATE auth_owner SET locked_until = now() - interval '1 second'`;
    const login = await authLogin(post({ password }));
    expect(login.status).toBe(200);
    const loginCookie = login.headers.get('set-cookie')!;
    expect(await authenticateRequest(withCookie(loginCookie))).toEqual(session);
    expect((await authLogout(post({}, loginCookie))).status).toBe(200);
    expect(await authenticateRequest(withCookie(loginCookie))).toBeNull();
    expect(await authenticateRequest(withCookie(setupCookie))).toEqual(session);
    await connection.sql`UPDATE auth_sessions SET expires_at = now() - interval '1 second'`;
    expect(await authenticateRequest(withCookie(setupCookie))).toBeNull();
  }, 30000);
});
