import 'server-only';

import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getDatabase } from '@lokr/database';
import { sql } from 'drizzle-orm';

const cookieName = 'lokr_session';
const sessionSeconds = 30 * 24 * 60 * 60;
const maxPasswordBytes = 1024;
const scrypt = promisify((password: string, salt: Buffer, callback: (error: Error | null, key: Buffer) => void) => {
  scryptCallback(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, callback);
});

function configuredOrigin(): URL | null {
  try {
    const value = process.env.APP_BASE_URL;
    if (!value) return null;
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

export function isTrustedOrigin(request: Request): boolean {
  const origin = configuredOrigin();
  return origin !== null && request.headers.get('origin') === origin.origin;
}

function sessionToken(request: Request): string | null {
  const matches = (request.headers.get('cookie') ?? '').split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${cookieName}=`));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(cookieName.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function cookie(token: string, maxAge: number): string {
  const secure = configuredOrigin()?.protocol === 'https:' ? '; Secure' : '';
  return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

function response(body: object, status = 200, setCookie?: string): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (setCookie) headers.set('Set-Cookie', setCookie);
  return Response.json(body, { status, headers });
}

async function passwordFromRequest(request: Request): Promise<string | null> {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json' || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8192) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body) || !('password' in body) || typeof body.password !== 'string') return null;
    const password = body.password;
    const bytes = Buffer.byteLength(password, 'utf8');
    return bytes > 0 && bytes <= maxPasswordBytes ? password : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function derivePassword(password: string, salt: string): Promise<Buffer> {
  return scrypt(password, Buffer.from(salt, 'hex'));
}

export async function authenticateRequest(request: Request): Promise<{ ownerId: string } | null> {
  const token = sessionToken(request);
  if (!token) return null;
  const rows = await getDatabase().execute<{ owner_id: string }>(sql`
    SELECT owner_id FROM auth_sessions WHERE token_hash = ${tokenHash(token)} AND expires_at > now()
  `);
  return rows[0] ? { ownerId: rows[0].owner_id } : null;
}

export async function authStatus(request: Request): Promise<Response> {
  try {
    const rows = await getDatabase().execute<{ initialized: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM auth_owner) AS initialized`);
    return response({ initialized: rows[0].initialized, authenticated: (await authenticateRequest(request)) !== null });
  } catch {
    return response({ error: 'Authentication is unavailable.' }, 503);
  }
}

export async function authSetup(request: Request): Promise<Response> {
  if (!isTrustedOrigin(request)) return response({ error: 'Untrusted origin.' }, 403);
  const password = await passwordFromRequest(request);
  if (!password || Buffer.byteLength(password, 'utf8') < 12) return response({ error: 'Password must be at least 12 bytes and at most 1024 bytes.' }, 400);
  try {
    const salt = randomBytes(16).toString('hex');
    const ownerId = `owner_${randomUUID().replaceAll('-', '')}`;
    const token = randomBytes(32).toString('base64url');
    const created = await getDatabase().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(1817243642, 2)`);
      const existing = await tx.execute(sql`SELECT 1 FROM auth_owner`);
      if (existing.length) return false;
      const hash = (await derivePassword(password, salt)).toString('hex');
      // Freeze all legacy owner-scoped writes until every record is adopted.
      await tx.execute(sql`LOCK TABLE resumes, resume_audit_events, ai_connections, cv_enrichment_jobs, cv_enrichment_artifacts IN SHARE ROW EXCLUSIVE MODE`);
      // A running worker may still hold the legacy owner ID in memory.
      // Wait for it to finish or lose its lease before adopting its job.
      const running = await tx.execute(sql`SELECT 1 FROM cv_enrichment_jobs WHERE status = 'running' AND lease_expires_at > clock_timestamp() LIMIT 1`);
      if (running.length) return null;
      await tx.execute(sql`
        UPDATE cv_enrichment_jobs
        SET status = 'pending', locked_at = NULL, locked_by = NULL, lease_token = NULL,
            lease_expires_at = NULL, updated_at = clock_timestamp()
        WHERE status = 'running'
      `);
      await tx.execute(sql`INSERT INTO auth_owner (owner_id, password_salt, password_hash) VALUES (${ownerId}, ${salt}, ${hash})`);
      // Preserve all connections while retaining exactly one deterministic default.
      await tx.execute(sql`UPDATE ai_connections SET is_default = 0 WHERE is_default = 1 AND id <> (SELECT id FROM ai_connections WHERE is_default = 1 ORDER BY created_at, id LIMIT 1)`);
      await tx.execute(sql`UPDATE resumes SET owner_id = ${ownerId}`);
      await tx.execute(sql`UPDATE resume_audit_events SET owner_id = ${ownerId}`);
      await tx.execute(sql`UPDATE ai_connections SET owner_id = ${ownerId}`);
      await tx.execute(sql`UPDATE cv_enrichment_jobs SET owner_id = ${ownerId}`);
      await tx.execute(sql`UPDATE cv_enrichment_artifacts SET owner_id = ${ownerId}`);
      await tx.execute(sql`INSERT INTO auth_sessions (token_hash, owner_id, expires_at) VALUES (${tokenHash(token)}, ${ownerId}, now() + interval '30 days')`);
      return true;
    });
    if (created === null) return response({ error: 'Wait for active processing to finish before setup.' }, 503);
    return created ? response({ authenticated: true }, 200, cookie(token, sessionSeconds)) : response({ error: 'Already initialized.' }, 409);
  } catch {
    return response({ error: 'Authentication is unavailable.' }, 503);
  }
}

export async function authLogin(request: Request): Promise<Response> {
  if (!isTrustedOrigin(request)) return response({ error: 'Untrusted origin.' }, 403);
  const password = await passwordFromRequest(request);
  if (!password) return response({ error: 'Invalid credentials.' }, 400);
  try {
    const token = randomBytes(32).toString('base64url');
    const result = await getDatabase().transaction(async (tx) => {
      const rows = await tx.execute<{ owner_id: string; password_salt: string; password_hash: string; locked: boolean }>(sql`
        SELECT owner_id, password_salt, password_hash, COALESCE(locked_until > now(), false) AS locked
        FROM auth_owner WHERE singleton = 1 FOR UPDATE
      `);
      const owner = rows[0];
      if (!owner) return 'invalid';
      if (owner.locked) return 'locked';
      const actual = await derivePassword(password, owner.password_salt);
      const expected = Buffer.from(owner.password_hash, 'hex');
      if (expected.length !== actual.length || !timingSafeEqual(actual, expected)) {
        await tx.execute(sql`
          UPDATE auth_owner SET
            failed_attempts = CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_attempts + 1 END,
            locked_until = CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_attempts + 1 END) >= 5 THEN now() + interval '15 minutes' ELSE NULL END
          WHERE singleton = 1
        `);
        return 'invalid';
      }
      await tx.execute(sql`UPDATE auth_owner SET failed_attempts = 0, locked_until = NULL WHERE singleton = 1`);
      await tx.execute(sql`DELETE FROM auth_sessions WHERE expires_at <= now()`);
      await tx.execute(sql`INSERT INTO auth_sessions (token_hash, owner_id, expires_at) VALUES (${tokenHash(token)}, ${owner.owner_id}, now() + interval '30 days')`);
      return 'ok';
    });
    if (result === 'locked') return response({ error: 'Too many attempts. Try again later.' }, 429);
    if (result !== 'ok') return response({ error: 'Invalid credentials.' }, 401);
    return response({ authenticated: true }, 200, cookie(token, sessionSeconds));
  } catch {
    return response({ error: 'Authentication is unavailable.' }, 503);
  }
}

export async function authLogout(request: Request): Promise<Response> {
  if (!isTrustedOrigin(request)) return response({ error: 'Untrusted origin.' }, 403);
  try {
    const token = sessionToken(request);
    if (token) await getDatabase().execute(sql`DELETE FROM auth_sessions WHERE token_hash = ${tokenHash(token)}`);
    return response({ authenticated: false }, 200, cookie('', 0));
  } catch {
    return response({ error: 'Authentication is unavailable.' }, 503);
  }
}
