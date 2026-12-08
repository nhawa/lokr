'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, Search } from 'lucide-react';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { JobMatch } from './job-match';
import { TailoredCv } from './tailored-cv';

type Job = { id: string; title: string; company: string; description: string; sourceUrl: string };
type JobInput = Omit<Job, 'id'>;

async function request(path = '', init?: RequestInit): Promise<Response> {
  const response = await fetch(`/api/v1/jobs${path}`, init);
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const detail = body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string' ? body.detail : 'Job request could not be completed.';
    throw new Error(detail);
  }
  return response;
}

function JobForm({ job, onSave }: { job?: Job; onSave: (input: JobInput) => Promise<void> }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <form className="entry-form" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const input = { title: String(form.get('title') || '').trim(), company: String(form.get('company') || '').trim(), description: String(form.get('description') || '').trim(), sourceUrl: String(form.get('sourceUrl') || '').trim() };
    if (!input.title || !input.company || !input.description) { setError('Enter a title, company, and job description.'); return; }
    if (input.sourceUrl) {
      try { if (!['http:', 'https:'].includes(new URL(input.sourceUrl).protocol)) throw new Error(); }
      catch { setError('Enter a valid http or https URL.'); return; }
    }
    setBusy(true); setError('');
    try { await onSave(input); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Job could not be saved.'); }
    finally { setBusy(false); }
  }}>
    <label className="form-field">Job URL <small>Optional; only http or https URLs are accepted.</small><input name="sourceUrl" type="url" maxLength={2000} defaultValue={job?.sourceUrl} placeholder="https://" /></label>
    <label className="form-field">Role<input name="title" required maxLength={150} defaultValue={job?.title} /></label>
    <label className="form-field">Company<input name="company" required maxLength={150} defaultValue={job?.company} /></label>
    <label className="form-field">Job description<textarea name="description" required maxLength={20000} defaultValue={job?.description} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <Button type="submit" disabled={busy}>{busy ? 'Saving job' : 'Save job'}</Button>
  </form>;
}

export function JobsWorkspace({ id }: { id?: string }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const response = await request(); const result = await response.json() as { data: Job[] }; setJobs(result.data); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Jobs could not be loaded.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setEditing(false); setArchiveError(''); }, [id]);
  const job = jobs.find(item => item.id === id);
  const filtered = jobs.filter(item => `${item.title} ${item.company}`.toLowerCase().includes(search.toLowerCase()));
  const save = async (input: JobInput) => {
    await request(id && id !== 'new' ? `/${encodeURIComponent(id)}` : '', { method: id && id !== 'new' ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    setEditing(false);
    if (id === 'new') window.location.hash = '/jobs';
    await load();
  };
  const archive = async () => {
    if (!job || archiving || !window.confirm(`Archive ${job.title} at ${job.company}?`)) return;
    setArchiving(true); setArchiveError('');
    try { await request(`/${encodeURIComponent(job.id)}`, { method: 'DELETE' }); window.location.hash = '/jobs'; await load(); }
    catch (reason) { setArchiveError(reason instanceof Error ? reason.message : 'Job could not be archived.'); }
    finally { setArchiving(false); }
  };
  const isDetail = Boolean(id && id !== 'new');
  return <>
    <header className="page-heading"><div><h1>{isDetail ? 'Job detail' : 'Jobs'}</h1><p className="finding">{isDetail ? 'Saved job details' : 'Your saved jobs are separate from applications.'}</p></div><div className="heading-actions">{isDetail ? <Button variant="secondary" asChild><a href="#/jobs"><ArrowLeft size={16} />Back to jobs</a></Button> : <Button asChild><a href="#/jobs/new"><Plus size={16} />Add job</a></Button>}</div></header>
    {loading ? <p role="status">Loading jobs…</p> : error ? <div role="alert"><p>Couldn’t load jobs: {error}</p><Button variant="secondary" onClick={() => void load()}>Retry</Button></div> : isDetail ? job ? <><Card><CardHeader><CardTitle>{job.title} · {job.company}</CardTitle></CardHeader><CardContent><p className="preview-copy">{job.description || 'No description added.'}</p>{job.sourceUrl && <p><a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">Open job posting <ArrowRight size={14} /></a></p>}<div className="heading-actions"><Button asChild><a href={`#/applications/new?jobId=${encodeURIComponent(job.id)}`}>Create application</a></Button><Button onClick={() => setEditing(true)}>Edit job</Button><Button variant="secondary" onClick={() => void archive()} disabled={archiving}>{archiving ? 'Archiving job' : 'Archive job'}</Button></div>{archiveError && <p className="form-error" role="alert">{archiveError}</p>}</CardContent></Card><JobMatch key={`${job.id}:${job.description}`} jobId={job.id} description={job.description} /></> : <div className="blank">Job not found. It may have been archived.</div> : <Card id="jobs-list"><CardHeader><CardTitle>Saved jobs</CardTitle></CardHeader><CardContent><div className="list-toolbar"><label className="search-input"><Search size={15} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search saved jobs" aria-label="Search saved jobs" /></label><span className="meta">{filtered.length} saved</span></div>{filtered.length ? <div className="item-list">{filtered.map(item => <a className="list-item" key={item.id} href={`#/jobs/${encodeURIComponent(item.id)}`}><span className="list-item-identity"><span className="list-item-copy"><b>{item.title}</b><small>{item.company}</small></span></span><span className="list-item-trailing"><ArrowRight size={16} /></span></a>)}</div> : <div className="blank">{search ? 'No saved jobs match this search.' : 'No saved jobs yet. Add a job to get started.'}</div>}</CardContent></Card>}
    {!loading && !error && isDetail && job && <TailoredCv jobId={job.id} description={job.description} />}
      <Card className="min-w-0 overflow-hidden">
        <CardHeader className="block border-b border-neutral-100 px-6 py-6 sm:px-8">
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-neutral-500">Saved opportunity</p>
          <CardTitle className="break-words text-xl font-semibold leading-snug sm:text-2xl">{job.title} · {job.company}</CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 px-6 py-6 sm:px-8 sm:py-8">
          <section aria-labelledby="job-description-heading" className="max-w-3xl min-w-0">
            <h3 id="job-description-heading" className="text-sm font-semibold text-neutral-900">Job description</h3>
            <p className="preview-copy job-description-copy break-words text-neutral-700">{job.description || 'No description added.'}</p>
          </section>
          <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-6">
            <Button asChild><a href={`#/applications/new?jobId=${encodeURIComponent(job.id)}`}>Create application</a></Button>
            <Button variant="outline" onClick={() => setEditing(true)}>Edit job</Button>
            <Button variant="secondary" onClick={() => void archive()} disabled={archiving}>{archiving ? 'Archiving job' : 'Archive job'}</Button>
            {job.sourceUrl && <Button variant="ghost" asChild><a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">Open job posting <ArrowRight size={14} /></a></Button>}
          </div>
          {archiveError && <p className="form-error" role="alert">{archiveError}</p>}
        </CardContent>
      </Card>
    <Dialog open={id === 'new' || editing} onOpenChange={open => { if (!open) { setEditing(false); if (id === 'new') window.location.hash = '/jobs'; } }}><DialogContent><DialogHeader><DialogTitle>{editing ? 'Edit job' : 'Add job'}</DialogTitle></DialogHeader><JobForm key={editing ? job?.id : 'new'} job={editing ? job : undefined} onSave={save} /></DialogContent></Dialog>
  </>;
}
