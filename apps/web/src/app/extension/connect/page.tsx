'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';

type Status = 'checking' | 'login' | 'ready' | 'invalid' | 'error';

export default function ExtensionConnectPage() {
  const [status, setStatus] = useState<Status>('checking');
  const [params, setParams] = useState<URLSearchParams | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const search = new URLSearchParams(window.location.search);
    const challenge = search.get('challenge') ?? '';
    const state = search.get('state') ?? '';
    const redirectUri = search.get('redirect_uri') ?? '';
    let valid = /^[A-Za-z0-9_-]{43,128}$/.test(challenge) && /^[A-Za-z0-9_-]{43,128}$/.test(state);
    try {
      const url = new URL(redirectUri);
      // chrome-extension://<id>/ (runtime.getURL) or https://<id>.chromiumapp.org/ (launchWebAuthFlow).
      valid = valid && !url.search && !url.hash && url.pathname === '/' && (
        (url.protocol === 'chrome-extension:' && /^[a-z2-7]{32}$/.test(url.hostname)) ||
        (url.protocol === 'https:' && /^[a-z2-7]{32}\.chromiumapp\.org$/.test(url.hostname))
      );
    } catch { valid = false; }
    if (!valid) { setStatus('invalid'); return; }
    setParams(search);
    try {
      const response = await fetch('/api/auth/status', { cache: 'no-store' });
      const body = await response.json() as { initialized?: boolean; authenticated?: boolean };
      if (!response.ok || typeof body.initialized !== 'boolean' || typeof body.authenticated !== 'boolean') throw new Error();
      setStatus(body.authenticated && body.initialized ? 'ready' : 'login');
    } catch { setStatus('error'); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function authorize(event: FormEvent) {
    event.preventDefault();
    if (!params || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v1/extension/auth/authorize', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code_challenge: params.get('challenge'),
          code_challenge_method: 'S256',
          state: params.get('state'),
          redirect_uri: params.get('redirect_uri'),
        }),
      });
      if (!response.ok) throw new Error();
      const body = await response.json() as { code?: string };
      if (!body.code) throw new Error();
      const redirect = new URL(params.get('redirect_uri')!);
      redirect.searchParams.set('code', body.code);
      redirect.searchParams.set('state', params.get('state')!);
      window.location.href = redirect.toString();
    } catch {
      setError('Authorization could not be completed. Try connecting again from the extension.');
      setBusy(false);
    }
  }

  if (status === 'checking') return <main><p>Checking your Lokr session…</p></main>;
  if (status === 'invalid') return <main><h1>Invalid extension request</h1><p>This connection request is not valid. Return to the extension and try again.</p></main>;
  if (status === 'error') return <main><h1>Authentication unavailable</h1><p>Try again in a moment.</p></main>;
  if (status === 'login') return <main><h1>Log in to continue</h1><p>Log in to Lokr first, then reopen the extension and connect again.</p></main>;
  return <main className="mx-auto max-w-xl p-8">
    <h1 className="text-2xl font-semibold">Connect the Lokr extension</h1>
    <p className="mt-2">The extension will be able to read your Lokr owner identity and create jobs on your behalf. It will never receive your password.</p>
    <form onSubmit={authorize} className="mt-6 flex items-center gap-3">
      <button type="submit" disabled={busy} className="rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-50">{busy ? 'Authorizing…' : 'Authorize extension'}</button>
      <a href="/" className="rounded border border-neutral-300 px-4 py-2">Cancel</a>
    </form>
    {error && <p role="alert" className="mt-4 text-red-600">{error}</p>}
  </main>;
}
