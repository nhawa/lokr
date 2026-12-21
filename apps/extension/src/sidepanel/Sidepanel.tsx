import { useEffect, useState, type FormEvent } from 'react';

import type { ExtractedJob } from '../extractors/types';
import { ApiError, apiFetch, revokeConnection } from '../lib/api';
import { clearConnection, getConnection, getInstanceUrl, setInstanceUrl, type Connection } from '../lib/storage';
import { captureActiveTab } from './capture';

type View = 'connect' | 'connecting' | 'ready' | 'extracting' | 'form' | 'saving' | 'saved' | 'duplicate' | 'error';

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


function Icon({ path, size = 16 }: { path: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function Topbar({ connected }: { connected: boolean }) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">L</span>
        <span className="brand-name">Lokr</span>
      </div>
      {connected && (
        <span className="status">
          <span className="dot" aria-hidden="true" />
          Connected
        </span>
      )}
    </header>
  );
}
export default function Sidepanel() {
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
    await setInstanceUrl(origin);
    setInstanceUrlState(origin);
    // The service worker owns launchWebAuthFlow: popups close on focus loss,
    // which would kill a popup-initiated flow mid-redirect.
    chrome.runtime.sendMessage({ type: 'connect', instanceUrl: origin }).catch(() => undefined);
    setView('connecting');
    const started = Date.now();
    while (Date.now() - started < 120_000) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const stored = await getConnection();
      if (stored) { setConnectionState(stored); setView('ready'); return; }
    }
    setError('Connection timed out. Authorize the extension, then open it again.');
    setView('connect');
  }

  async function capture() {
    setView('extracting');
    setError('');
    const outcome = await captureActiveTab();
    if (outcome.kind === 'unsupported') {
      setError('Could not read this page automatically. Check the job title and source URL below, then fill in the rest.');
      setJob(emptyJob(outcome.tabUrl));
      setView('form');
      return;
    }
    if (outcome.kind !== 'ok' || !outcome.result.job) {
      setError('Job information could not be extracted. Check the source URL below, then enter the job manually.');
      setJob(emptyJob(outcome.tabUrl));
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
    return <main className="sidepanel">
      <Topbar connected={false} />
      <section className="card">
        <h1>Connect to Lokr</h1>
        <p className="hint">Capture a job from the page you're viewing into your Lokr account.</p>
        <form onSubmit={connect}>
          <label htmlFor="instance-url">Lokr instance URL
            <input id="instance-url" type="url" value={instanceUrl} onChange={(event) => setInstanceUrlState(event.target.value)} placeholder="https://lokr.example.com" required />
          </label>
          <button className="primary" type="submit"><Icon path="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />Connect to Lokr</button>
        </form>
        {error && <p className="alert" role="alert">{error}</p>}
      </section>
    </main>;
  }

  if (view === 'connecting') {
    return <main className="sidepanel" aria-live="polite"><Topbar connected={false} />
      <section className="card"><p role="status">Waiting for authorization… complete it in the opened tab.</p></section></main>;
  }

  if (view === 'extracting' || view === 'saving') {
    return <main className="sidepanel" aria-live="polite"><Topbar connected />
      <section className="card"><p role="status">{view === 'extracting' ? 'Fetching job information…' : 'Saving job…'}</p></section></main>;
  }

  if (view === 'duplicate') {
    return <main className="sidepanel"><Topbar connected />
      <section className="card">
        <p className="status-banner success"><Icon path="M20 6 9 17l-5-5" />{savedTitle || 'This job is already in Lokr.'}</p>
        {existingUrl && <a href={`${instanceUrl}${existingUrl}`} target="_blank" rel="noreferrer">Open existing job</a>}
        <button type="button" onClick={() => setView('ready')}>Done</button>
      </section></main>;
  }

  if (view === 'saved') {
    return <main className="sidepanel"><Topbar connected />
      <section className="card">
        <p className="status-banner success"><Icon path="M20 6 9 17l-5-5" />{savedTitle} was added to Lokr.</p>
        {existingUrl && <a href={`${instanceUrl}${existingUrl}`} target="_blank" rel="noreferrer">Open in Lokr</a>}
        <button className="primary" type="button" onClick={capture}>Fetch another job</button>
      </section></main>;
  }

  if (view === 'ready') {
    return <main className="sidepanel">
      <Topbar connected />
      <section className="card">
        <h1>Fetch a job</h1>
        <p className="hint">Reads the job details from the page you're viewing — LinkedIn, JobStreet, Indeed, Glints, or any job posting — and fills the review form.</p>
        <button className="primary" type="button" onClick={capture}><Icon path="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />Fetch job from this page</button>
      </section>
      <section className="card">
        <h2>Instance</h2>
        <p className="hint">{instanceUrl}</p>
        <button type="button" onClick={disconnect}>Disconnect</button>
      </section>
      {error && <p className="alert" role="alert">{error}</p>}
    </main>;
  }

  return <main className="sidepanel">
    <Topbar connected />
    <form onSubmit={save}>
      <section className="card">
        <h2>Job details</h2>
        <label>Job title <input value={job.title} onChange={(event) => update({ title: event.target.value })} required /></label>
        <label>Company <input value={job.company ?? ''} onChange={(event) => update({ company: event.target.value || null })} /></label>
        <label>Location <input value={job.location ?? ''} onChange={(event) => update({ location: event.target.value || null })} /></label>
        <label>Source URL <input value={job.source_url} onChange={(event) => update({ source_url: event.target.value })} required /></label>
      </section>
      <section className="card">
        <h2>Details</h2>
        <label>Employment type <select value={job.employment_type ?? ''} onChange={(event) => update({ employment_type: (event.target.value || null) as ExtractedJob['employment_type'] })}><option value="">Not specified</option>{employmentTypes.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>Workplace type <select value={job.workplace_type ?? ''} onChange={(event) => update({ workplace_type: (event.target.value || null) as ExtractedJob['workplace_type'] })}><option value="">Not specified</option>{workplaceTypes.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>Salary <input value={job.salary ?? ''} onChange={(event) => update({ salary: event.target.value || null })} /></label>
        <label>Experience level <select value={job.experience_level ?? ''} onChange={(event) => update({ experience_level: (event.target.value || null) as ExtractedJob['experience_level'] })}><option value="">Not specified</option>{experienceLevels.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>Posted <input type="date" value={job.posted_at ? job.posted_at.slice(0, 10) : ''} onChange={(event) => update({ posted_at: event.target.value ? `${event.target.value}T00:00:00.000Z` : null })} /></label>
        <label>Company website <input type="url" value={job.company_website ?? ''} onChange={(event) => update({ company_website: event.target.value || null })} /></label>
      </section>
      <section className="card">
        <h2>Description</h2>
        <label>Description <textarea rows={6} value={job.description ?? ''} onChange={(event) => update({ description: event.target.value || null })} /></label>
        <label>Responsibilities <textarea rows={4} value={joinList(job.responsibilities)} onChange={(event) => update({ responsibilities: splitList(event.target.value) })} /></label>
        <label>Requirements <textarea rows={4} value={joinList(job.requirements)} onChange={(event) => update({ requirements: splitList(event.target.value) })} /></label>
        <label>Qualifications <textarea rows={4} value={joinList(job.qualifications)} onChange={(event) => update({ qualifications: splitList(event.target.value) })} /></label>
        <label>Benefits <textarea rows={4} value={joinList(job.benefits)} onChange={(event) => update({ benefits: splitList(event.target.value) })} /></label>
      </section>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" type="submit"><Icon path="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 17h6v4" />Save to Lokr</button>
        <button type="button" onClick={() => setView('ready')}>Cancel</button>
      </div>
      <button type="button" onClick={() => { if (window.confirm('Fetch again? Unsaved edits in this form will be replaced.')) capture(); }} title="Re-extract job data from the current page, replacing unsaved edits">
        <Icon path="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />Fetch again
      </button>
    </form>
  </main>;
}
