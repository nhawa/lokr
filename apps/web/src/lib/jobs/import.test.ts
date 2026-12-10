import { EventEmitter } from 'node:events';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup: mocks.lookup }));
vi.mock('node:http', () => ({ request: mocks.request }));
vi.mock('node:https', () => ({ request: mocks.request }));

import { extractJobPosting, importJob } from './import';

type Reply = { status?: number; headers?: Record<string, string>; chunks?: string[]; hang?: boolean };
function reply(...replies: Reply[]) {
  mocks.request.mockImplementation((_url, options, callback) => {
    const next = replies.shift() ?? {};
    const req = new EventEmitter() as EventEmitter & { end: () => void };
    req.end = () => {
      options.signal.addEventListener('abort', () => req.emit('error', new Error('aborted')), { once: true });
      if (next.hang) return;
      queueMicrotask(() => {
        const response = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string>; destroy: () => void };
        response.statusCode = next.status ?? 200;
        response.headers = next.headers ?? { 'content-type': 'text/html' };
        let destroyed = false;
        response.destroy = () => { destroyed = true; };
        callback(response);
        for (const chunk of next.chunks ?? []) { if (!destroyed) response.emit('data', Buffer.from(chunk)); }
        if (!destroyed) response.emit('end');
      });
    };
    return req;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lookup.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
});

describe('job page extraction', () => {
  it('extracts JSON-LD graph and converts description HTML to text', () => {
    const html = `<script type="application/ld+json">{"@graph":[{"@type":["Thing","JobPosting"],"title":"Engineer","hiringOrganization":{"name":"Example & Co"},"description":"<p>Build &amp; ship</p><ul><li>First</li><li>Second</li></ul><script>ignore()</script>"}]}</script>`;
    // JSON-LD cannot contain a literal closing script tag in HTML.
    const safeHtml = html.replace('</script>\"}]', '<\\/script>\"}]');
    expect(extractJobPosting(safeHtml)).toEqual({ title: 'Engineer', company: 'Example & Co', description: 'Build & ship\n\nFirst\n\nSecond' });
  });

  it('ignores malformed JSON and allows partial metadata', () => {
    expect(extractJobPosting('<script type="application/ld+json">bad</script><meta property="og:title" content="Designer &amp; Writer">')).toEqual({ title: 'Designer & Writer', company: '', description: '' });
  });
});

describe('job page retrieval', () => {
  it('pins a resolved public IP and retains the hostname', async () => {
    reply({ chunks: ['<meta property="og:title" content="Engineer">'] });
    expect((await importJob('https://example.com/job')).title).toBe('Engineer');
    const [url, options] = mocks.request.mock.calls[0];
    expect(url.hostname).toBe('example.com');
    const callback = vi.fn();
    options.lookup('example.com', {}, callback);
    expect(callback).toHaveBeenCalledWith(null, '8.8.8.8', 4);
  });

  it('rejects credentials, non-public literals and mixed DNS responses', async () => {
    for (const url of ['http://user:pass@example.com', 'file:///etc/passwd', 'http://127.0.0.1', 'http://169.254.169.254', 'http://[::ffff:127.0.0.1]', 'http://[2001:db8::1]']) {
      await expect(importJob(url)).rejects.toMatchObject({ reason: 'invalid_url' });
    }
    mocks.lookup.mockResolvedValue([{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }]);
    await expect(importJob('https://example.com')).rejects.toMatchObject({ reason: 'invalid_url' });
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('checks every redirect before connecting', async () => {
    reply({ status: 302, headers: { location: 'http://127.0.0.1/private' } });
    await expect(importJob('https://example.com')).rejects.toMatchObject({ reason: 'invalid_url' });
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });

  it('rejects unsupported, oversized and unsuccessful responses', async () => {
    reply({ headers: { 'content-type': 'application/pdf' } });
    await expect(importJob('https://example.com')).rejects.toMatchObject({ reason: 'unsupported' });
    reply({ chunks: ['x'.repeat(1_000_001)] });
    await expect(importJob('https://example.com')).rejects.toMatchObject({ reason: 'too_large' });
    reply({ status: 403 });
    await expect(importJob('https://example.com')).rejects.toMatchObject({ reason: 'unavailable' });
  });

  it('resolves and pins the destination of a public redirect', async () => {
    mocks.lookup.mockResolvedValueOnce([{ address: '8.8.8.8', family: 4 }])
      .mockResolvedValueOnce([{ address: '1.1.1.1', family: 4 }]);
    reply(
      { status: 302, headers: { location: 'https://jobs.example.net/posting' } },
      { chunks: ['<meta name="description" content="A role">'] },
    );
    expect((await importJob('https://example.com')).description).toBe('A role');
    const [url, options] = mocks.request.mock.calls[1];
    expect(url.hostname).toBe('jobs.example.net');
    const callback = vi.fn();
    options.lookup('jobs.example.net', {}, callback);
    expect(callback).toHaveBeenCalledWith(null, '1.1.1.1', 4);
  });

  it('times out stalled requests', async () => {
    vi.useFakeTimers();
    try {
      reply({ hang: true });
      const pending = importJob('https://example.com');
      const assertion = expect(pending).rejects.toMatchObject({ reason: 'unavailable' });
      await vi.advanceTimersByTimeAsync(10_001);
      await assertion;
    } finally { vi.useRealTimers(); }
  });
});
