'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Workspace from './workspace';

type AuthState = 'loading' | 'setup' | 'login' | 'authenticated' | 'unavailable';

export default function AuthGate() {
  const [state, setState] = useState<AuthState>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const checkStatus = useCallback(async (signal?: AbortSignal) => {
    setState('loading');
    setError('');
    try {
      const response = await fetch('/api/auth/status', { cache: 'no-store', signal });
      if (!response.ok) throw new Error('Status unavailable');
      const status: unknown = await response.json();
      if (!status || typeof status !== 'object' || !('initialized' in status) || !('authenticated' in status) || typeof status.initialized !== 'boolean' || typeof status.authenticated !== 'boolean') throw new Error('Invalid status');
      if (!signal?.aborted) setState(status.authenticated && status.initialized ? 'authenticated' : status.initialized ? 'login' : 'setup');
    } catch {
      if (!signal?.aborted) setState('unavailable');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void checkStatus(controller.signal); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [checkStatus]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (state !== 'setup' && state !== 'login')) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get('password') ?? '');
    if (state === 'setup' && password !== values.get('confirmation')) {
      setError('Passwords do not match. Please try again.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/auth/${state}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        if (state === 'setup' && response.status === 409) {
          setError('Setup could not be completed. Reload the page to check whether this workspace has already been set up, or contact your administrator.');
          return;
        }
        setError(state === 'login' && (response.status === 401 || response.status === 403)
          ? 'Unable to sign in. Check your password and try again.'
          : state === 'setup' && response.status === 400
            ? 'Password must be between 8 and 1,024 UTF-8 bytes. Choose another password and try again.'
            : state === 'setup' && response.status === 503
              ? 'Setup is temporarily unavailable while existing work finishes. Wait a moment and try again.'
              : 'The request could not be completed. Please try again.');
        return;
      }
      form.reset();
      await checkStatus();
    } catch {
      setError('Could not reach Lokr. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Logout failed');
      await checkStatus();
    } catch {
      setError('Could not sign out. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (state === 'authenticated') return <Workspace onSignOut={() => void logout()} signOutBusy={busy} signOutError={error} />;
  return <main className="auth-page"><section className="panel auth-card" aria-labelledby="auth-title">
    <div className="brand-name">Lokr</div>
    {state === 'loading' ? <p id="auth-title" role="status">Checking your session…</p> : state === 'unavailable' ? <>
      <h1 id="auth-title">Unable to check your session</h1>
      <p>Check your connection and try again.</p>
      <button className="action action-primary" type="button" onClick={() => void checkStatus()}><span>Try again</span></button>
    </> : <>
      <h1 id="auth-title">{state === 'setup' ? 'Set up your workspace' : 'Sign in to Lokr'}</h1>
      <p>{state === 'setup' ? 'Create a password of 8–1,024 UTF-8 bytes to protect your personal workspace. A longer, unique password is safer. Keep it somewhere safe.' : 'Enter your password to open your workspace.'}</p>
      <form onSubmit={submit}>
        <label className="form-field">Password<input name="password" type="password" autoComplete={state === 'setup' ? 'new-password' : 'current-password'} required /></label>
        {state === 'setup' && <label className="form-field">Confirm password<input name="confirmation" type="password" autoComplete="new-password" required /></label>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="action action-primary" type="submit" disabled={busy}><span>{busy ? 'Please wait…' : state === 'setup' ? 'Create password' : 'Sign in'}</span></button>
      </form>
    </>}
  </section></main>;
}
