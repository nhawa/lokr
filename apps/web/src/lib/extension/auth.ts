import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function hashSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function secretsEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isExtensionRedirectUri(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.search || url.hash) return false;
    // chrome-extension://<id>/ is what chrome.runtime.getURL('/') returns;
    // https://<id>.chromiumapp.org/ is the launchWebAuthFlow redirect form.
    if (url.protocol === 'chrome-extension:') {
      return /^[a-z2-7]{32}$/.test(url.hostname) && url.pathname === '/';
    }
    return url.protocol === 'https:' && /^[a-z2-7]{32}\.chromiumapp\.org$/.test(url.hostname) && url.pathname === '/';
  } catch {
    return false;
  }
}

const rateBuckets = new Map<string, { startedAt: number; count: number }>();
export function allowTokenRequest(key: string, now = Date.now()): boolean {
  const current = rateBuckets.get(key);
  if (!current || now - current.startedAt >= 60_000) {
    rateBuckets.set(key, { startedAt: now, count: 1 });
    if (rateBuckets.size > 10_000) {
      for (const [bucket, value] of rateBuckets) if (now - value.startedAt >= 60_000) rateBuckets.delete(bucket);
    }
    return true;
  }
  if (current.count >= 60) return false;
  current.count += 1;
  return true;
}
