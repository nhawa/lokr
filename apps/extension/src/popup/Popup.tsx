import { useEffect, useState, type FormEvent } from 'react';

import type { ExtractedJob } from '../extractors/types';
import { ApiError, apiFetch, exchangeCode, revokeConnection } from '../lib/api';
import { clearConnection, getConnection, getInstanceUrl, setInstanceUrl, type Connection } from '../lib/storage';
import { captureActiveTab } from './capture';

type View = 'connect' | 'ready' | 'extracting' | 'form' | 'saving' | 'saved' | 'duplicate' | 'error';

const employmentTypes = ['full_time', 'part_time', 'contract', 'internship', 'temporary', 'other'] as const;
const workplaceTypes = ['remote', 'hybrid', 'on_site', 'unspecified'] as const;
const experienceLevels = ['entry', 'mid', 'senior', 'lead', 'unspecified'] as const;

const emptyJob = (url: string): ExtractedJob => ({
  title: '', company: null, location: null, employment_type: null, workplace_type: null, salary: null,
  description: null, responsibilities: null, requirements: null, qualifications: null, benefits: null,
  experience_level: null, posted_at: null, source_url: url, source_platform: 'other',
});

function joinList(values: string[] | null | undefined): string { return (values ?? []).join('\n'); }

function splitList(value: string): string[] {
  return value.split('\n').map((item) => item.trim()).filter(Boolean);
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export default function Popup() {
  const [instanceUrl, setInstanceUrlState] = useState('');
  const [connection, setConnectionState] = useState<Connection | null>(null);
  const [view, setView] = useState<View>('connect');
  const [job, setJob] = useState<ExtractedJob>(() => emptyJob(''));
  const [error, setError] = useState('');
  const [savedTitle, setSavedTitle] = useState('');
  const [existingUrl, setExistingUrl] = useState('');

  useEffect(() => {
    void Promise.all([getInstanceUrl(), getConnection()]).then(([url, stored]) => {
      setInstanceUrlState(url);
      if (stored) { setConnectionState(stored); setView('ready'); }
    }).catch(() => setError('Local storage is unavailable.'));
  }, []);

  async function connect(event: FormEvent) {
    event.preventDefault();
    setError('');
    let url: URL;
    try {
      url = new URL(instanceUrl.trim());
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error();
      if (url.protocol === 'http:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error();
    } catch {
      setError('Enter a valid HTTPS Lokr instance URL. HTTP is only allowed for localhost.');
      return;
    }
    const origin = `${url.origin}`;
    const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
    const stateBytes = crypto.getRandomValues(new Uint8Array(32));
    const verifier = base64Url(verifierBytes);
    const state = base64Url(stateBytes);
    const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const redirectUri = chrome.runtime.getURL('/');
    await setInstanceUrl(origin);
    setInstanceUrlState(origin);
    const tab = await chrome.tabs.create({ url: `${origin}/extension/connect?challenge=${encodeURIComponent(challenge)}&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}` });
    const started = Date.now();
    while (Date.now() - started < 120_000) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (!tab.id) break;
      const tabs = await chrome.tabs.query({ url: `${chrome.runtime.id}/*` }).catch(() => []);
      const found = tabs.find((item) => item.url?.startsWith(redirectUri));
      if (found?.url) {
        try {
          const returned = new URL(found.url);
          const code = returned.searchParams.get('code');
          const returnedState = returned.searchParams.get('state');
          if (!code || returnedState !== state) { setError('The authorization response could not be verified. Try connecting again.'); return; }
          await chrome.tabs.remove(found.id ?? tab.id).catch(() => undefined);
          await exchangeCode({ code, codeVerifier: verifier, state, redirectUri });
          setConnectionState(await getConnection());
          setView('ready');
          return;
        } catch {
          setError('Could not connect. Check the instance URL and try again.');
          return;
        }
      }
      const current = await chrome.tabs.get(tab.id).catch(() => null);
      if (!current) break;
    }
    setError('Connection timed out. Authorize the extension, then open it again.');
  }

  async function capture() {
    setView('extracting');
    setError('');
    const outcome = await captureActiveTab();
    if (outcome.kind === 'unsupported') {
      setError('This page does not look like a job detail page. Enter the job manually.');
      setJob(emptyJob(''));
      setView('form');
      return;
    }
    if (outcome.kind !== 'ok' || !outcome.result.job) {
      setError('Job information could not be extracted. Enter the job manually.');
      setJob(emptyJob(''));
      setView('form');
      return;
    }
    setJob(outcome.result.job);
    try {
      const check = await apiFetch<{ exists: boolean; job?: { id: string; title: string }; job_url?: string }>(`/api/v1/extension/jobs/check?source_url=${encodeURIComponent(outcome.result.job.source_url)}`);
      if (check.exists && check.job) {
        setSavedTitle(check.job.title);
        setExistingUrl(check.job_url ?? '');
        setView('duplicate');
        return;
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) { await clearConnection(); setConnectionState(null); setView('connect'); return; }
    }
    setView('form');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!job.title.trim() || !job.source_url.trim()) { setError('Job title and source URL are required.'); return; }
    setView('saving');
    setError('');
    try {
      const response = await apiFetch<{ data: { job_id: string; job: { title: string } } }>('/api/v1/extension/jobs', {
        method: 'POST', body: JSON.stringify({
          title: job.title.trim(), company: job.company || null, location: job.location || null,
          employment_type: job.employment_type || null, workplace_type: job.workplace_type || null, salary: job.salary || null,
          description: job.description || null, responsibilities: job.responsibilities ?? [], requirements: job.requirements ?? [],
          qualifications: job.qualifications ?? [], benefits: job.benefits ?? [], experience_level: job.experience_level || null,
          posted_at: job.posted_at || null, source_url: job.source_url, source_platform: job.source_platform, company_website: job.company_website || null,
        }),
      });
      setSavedTitle(response.data.job.title);
      setExistingUrl(`/#/jobs/${encodeURIComponent(response.data.job_id)}`);
      setView('saved');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        const body = caught.body as { existing_job_id?: string } | null;
        setExistingUrl(body?.existing_job_id ? `/#/jobs/${encodeURIComponent(body.existing_job_id)}` : '');
        setView('duplicate');
        return;
      }
      if (caught instanceof ApiError && caught.status === 401) { await clearConnection(); setConnectionState(null); setView('connect'); return; }
      setError('The job could not be saved. Your edits are preserved — check your connection and try again.');
      setView('form');
    }
  }

  async function disconnect() {
    await revokeConnection();
    setConnectionState(null);
    setView('connect');
  }

  function update(patch: Partial<ExtractedJob>) { setJob((current) => ({ ...current, ...patch })); }

  if (view === 'connect') {
    return <main className="popup">
      <h1>Lokr</h1><p>Capture a job from this page into your Lokr account.</p>
      <form onSubmit={connect}>
        <label htmlFor="instance-url">Lokr instance URL</label>
        <input id="instance-url" type="url" value={instanceUrl} onChange={(event) => setInstanceUrlState(event.target.value)} placeholder="https://lokr.example.com" required />
        <button type="submit">Connect to Lokr</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>;
  }

  if (view === 'extracting' || view === 'saving') {
    return <main className="popup" aria-live="polite"><p role="status">{view === 'extracting' ? 'Extracting job information…' : 'Saving job…'}</p></main>;
  }

  if (view === 'duplicate') {
    return <main className="popup"><h1>Already added</h1><p>{savedTitle || 'This job is already in Lokr.'}</p>
      {existingUrl && <a href={`${instanceUrl}${existingUrl}`} target="_blank" rel="noreferrer">Open existing job</a>}
      <button type="button" onClick={() => setView('ready')}>Done</button></main>;
  }

  if (view === 'saved') {
    return <main className="popup"><h1>Saved</h1><p>{savedTitle} was added to Lokr.</p>
      {existingUrl && <a href={`${instanceUrl}${existingUrl}`} target="_blank" rel="noreferrer">Open in Lokr</a>}
      <button type="button" onClick={capture}>Capture another</button></main>;
  }

  if (view === 'ready') {
    return <main className="popup">
      <header><span>Connected to {instanceUrl}</span><button type="button" onClick={disconnect}>Disconnect</button></header>
      <button type="button" onClick={capture}>Capture job</button>
      {error && <p role="alert">{error}</p>}
    </main>;
  }

  return <main className="popup">
    <header><span>Connected to {instanceUrl}</span><button type="button" onClick={disconnect}>Disconnect</button></header>
    <form onSubmit={save}>
      <label>Job title <input value={job.title} onChange={(event) => update({ title: event.target.value })} required /></label>
      <label>Company <input value={job.company ?? ''} onChange={(event) => update({ company: event.target.value || null })} /></label>
      <label>Location <input value={job.location ?? ''} onChange={(event) => update({ location: event.target.value || null })} /></label>
      <label>Employment type <select value={job.employment_type ?? ''} onChange={(event) => update({ employment_type: (event.target.value || null) as ExtractedJob['employment_type'] })}><option value="">Not specified</option>{employmentTypes.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>Workplace type <select value={job.workplace_type ?? ''} onChange={(event) => update({ workplace_type: (event.target.value || null) as ExtractedJob['workplace_type'] })}><option value="">Not specified</option>{workplaceTypes.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>Salary <input value={job.salary ?? ''} onChange={(event) => update({ salary: event.target.value || null })} /></label>
      <label>Experience level <select value={job.experience_level ?? ''} onChange={(event) => update({ experience_level: (event.target.value || null) as ExtractedJob['experience_level'] })}><option value="">Not specified</option>{experienceLevels.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>Posted <input type="date" value={job.posted_at ? job.posted_at.slice(0, 10) : ''} onChange={(event) => update({ posted_at: event.target.value ? `${event.target.value}T00:00:00.000Z` : null })} /></label>
      <label>Company website <input type="url" value={job.company_website ?? ''} onChange={(event) => update({ company_website: event.target.value || null })} /></label>
      <label>Source URL <input value={job.source_url} onChange={(event) => update({ source_url: event.target.value })} required /></label>
      <label>Description <textarea rows={6} value={job.description ?? ''} onChange={(event) => update({ description: event.target.value || null })} /></label>
      <label>Responsibilities <textarea rows={4} value={joinList(job.responsibilities)} onChange={(event) => update({ responsibilities: splitList(event.target.value) })} /></label>
      <label>Requirements <textarea rows={4} value={joinList(job.requirements)} onChange={(event) => update({ requirements: splitList(event.target.value) })} /></label>
      <label>Qualifications <textarea rows={4} value={joinList(job.qualifications)} onChange={(event) => update({ qualifications: splitList(event.target.value) })} /></label>
      <label>Benefits <textarea rows={4} value={joinList(job.benefits)} onChange={(event) => update({ benefits: splitList(event.target.value) })} /></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit">Save to Lokr</button>
      <button type="button" onClick={() => setView('ready')}>Cancel</button>
    </form>
  </main>;
}
