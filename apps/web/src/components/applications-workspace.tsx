'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus } from 'lucide-react';
import { listResumes, listVersions } from '../lib/resumes/client';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

const statuses = ['saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn'] as const;
type Status = typeof statuses[number];
type Application = { id: string; jobId: string; resumeVersionId: string; status: Status; createdAt: string; updatedAt: string; nextAction: { text: string; dueAt: string | null } | null; job: { title: string; company: string }; resume: { label: string; version: number } };
type Event = { id: string; type: string; oldStatus: Status | null; newStatus: Status | null; note: string | null; createdAt: string };
type Detail = Application & { events: Event[] };
type Job = { id: string; title: string; company: string };
type Version = { id: string; label: string; version: number };
const label = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const localDateTime = (value: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new Error(body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string' ? body.detail : 'Request could not be completed.');
  }
  return response.json() as Promise<T>;
}
const mutation = (method: string, body: object): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function ApplicationsWorkspace({ id, jobId }: { id?: string; jobId?: string }) {
  const [items, setItems] = useState<Application[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [selectedJob, setSelectedJob] = useState(jobId || '');
  const [selectedVersion, setSelectedVersion] = useState('');
  const [status, setStatus] = useState<Status>('saved');
  const [note, setNote] = useState('');
  const [actionText, setActionText] = useState('');
  const [actionDue, setActionDue] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError(''); setDetail(null);
    try {
      if (id === 'new') {
        const [jobList, summaries] = await Promise.all([request<{ data: Job[] }>('/api/v1/jobs'), listResumes()]);
        const allVersions = (await Promise.all(summaries.map(async resume => (await listVersions(resume.id)).map(version => ({ id: version.id, label: resume.label, version: version.version }))))).flat();
        setJobs(jobList.data); setVersions(allVersions);
      } else if (id) {
        const result = await request<Detail>(`/api/v1/applications/${encodeURIComponent(id)}`);
        setDetail(result); setStatus(result.status);
        setActionText(result.nextAction?.text ?? '');
        setActionDue(localDateTime(result.nextAction?.dueAt ?? null));
      } else {
        const result = await request<{ data: Application[] }>('/api/v1/applications');
        setItems(result.data);
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Applications could not be loaded.'); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setSelectedJob(jobId || ''); setSelectedVersion(''); setNote(''); setSaveError(''); }, [id, jobId]);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setSaveError('');
    try {
      if (id === 'new') {
        const result = await request<Application>('/api/v1/applications', mutation('POST', { jobId: selectedJob, resumeVersionId: selectedVersion }));
        window.location.hash = `/applications/${encodeURIComponent(result.id)}`;
      } else if (detail) {
        const changes: { status?: Status; note?: string; nextAction?: { text: string; dueAt: string | null } | null } = {};
        if (status !== detail.status) changes.status = status;
        if (note.trim()) changes.note = note.trim();
        const text = actionText.trim();
        if (text !== (detail.nextAction?.text ?? '') || actionDue !== localDateTime(detail.nextAction?.dueAt ?? null)) {
          changes.nextAction = text ? { text, dueAt: actionDue === localDateTime(detail.nextAction?.dueAt ?? null) ? detail.nextAction?.dueAt ?? null : actionDue ? new Date(actionDue).toISOString() : null } : null;
        }
        if (!Object.keys(changes).length) return;
        await request<Application>(`/api/v1/applications/${encodeURIComponent(detail.id)}`, mutation('PATCH', changes));
        setNote('');
        await load();
      }
    } catch (reason) { setSaveError(reason instanceof Error ? reason.message : 'Application could not be saved.'); }
    finally { setBusy(false); }
  };
  return <>
    <header className="page-heading"><div><h1>{id === 'new' ? 'New application' : id ? 'Application detail' : 'Applications'}</h1><p className="finding">{id === 'new' ? 'Choose a saved job and a CV version.' : id ? 'Track your application and its history.' : 'Your saved applications and their progress.'}</p></div><div className="heading-actions">{id ? <Button variant="secondary" asChild><a href="#/applications"><ArrowLeft size={16} />Back to applications</a></Button> : <Button asChild><a href="#/applications/new"><Plus size={16} />New application</a></Button>}</div></header>
    {loading ? <p role="status">Loading applications…</p> : error ? <div role="alert"><p>Couldn’t load applications: {error}</p><Button variant="secondary" onClick={() => void load()}>Retry</Button></div> : id === 'new' ? <Card><CardHeader><CardTitle>New application</CardTitle></CardHeader><CardContent>{!jobs.length && <p>No saved jobs yet. <a href="#/jobs/new">Add a job</a> first.</p>}{!versions.length && <p>No CV versions available. <a href="#/cv/upload">Upload a CV</a> first.</p>}<form className="entry-form" onSubmit={event => void save(event)}><label className="form-field">Saved job<select required value={selectedJob} onChange={event => setSelectedJob(event.target.value)}><option value="">Choose a job</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.title} · {job.company}</option>)}</select></label><label className="form-field">CV version<select required value={selectedVersion} onChange={event => setSelectedVersion(event.target.value)}><option value="">Choose a CV version</option>{versions.map(version => <option key={version.id} value={version.id}>{version.label} · Version {version.version}</option>)}</select></label>{saveError && <p role="alert" className="form-error">{saveError}</p>}<Button type="submit" disabled={busy || !jobs.length || !versions.length}>{busy ? 'Creating application…' : 'Create application'}</Button></form></CardContent></Card> : id && detail ? <><Card><CardHeader><CardTitle>{detail.job.title} · {detail.job.company}</CardTitle></CardHeader><CardContent><p>CV: {detail.resume.label} · Version {detail.resume.version}</p><p>Current status: {label(detail.status)}</p><form className="entry-form" onSubmit={event => void save(event)}><label className="form-field">Status<select value={status} onChange={event => setStatus(event.target.value as Status)}>{statuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label><label className="form-field">Add note<textarea maxLength={10000} value={note} onChange={event => setNote(event.target.value)} /></label><label className="form-field">Next action<input maxLength={1000} value={actionText} onChange={event => setActionText(event.target.value)} /></label><label className="form-field">Due date and time (optional)<input type="datetime-local" value={actionDue} disabled={!actionText.trim()} onChange={event => setActionDue(event.target.value)} /></label>{detail.nextAction && <Button type="button" variant="secondary" onClick={() => { setActionText(''); setActionDue(''); }}>Clear next action</Button>}{saveError && <p role="alert" className="form-error">{saveError}</p>}<Button type="submit" disabled={busy || (status === detail.status && !note.trim() && actionText.trim() === (detail.nextAction?.text ?? '') && (!actionText.trim() || actionDue === localDateTime(detail.nextAction?.dueAt ?? null)))}>{busy ? 'Saving…' : 'Save changes'}</Button></form></CardContent></Card><Card><CardHeader><CardTitle>History</CardTitle></CardHeader><CardContent>{detail.events.length ? <ol className="item-list">{detail.events.map(item => <li key={item.id}><p>{item.oldStatus && item.newStatus ? `${label(item.oldStatus)} → ${label(item.newStatus)}` : item.newStatus ? `Status: ${label(item.newStatus)}` : label(item.type.replaceAll('_', ' '))}</p>{item.note && <p className="preview-copy">{item.note}</p>}<small><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></small></li>)}</ol> : <div className="blank">No history yet.</div>}</CardContent></Card></> : !id ? <Card><CardHeader><CardTitle>Applications</CardTitle></CardHeader><CardContent>{items.length ? <div className="item-list">{items.map(item => <a className="list-item" key={item.id} href={`#/applications/${encodeURIComponent(item.id)}`}><span className="list-item-identity"><span className="list-item-copy"><b>{item.job.title}</b><small>{item.job.company} · {item.resume.label} · Version {item.resume.version}</small></span></span><span className="pill">{label(item.status)}</span><span className="list-item-trailing"><ArrowRight size={16} /></span></a>)}</div> : <div className="blank">No applications yet. Create one from a saved job.</div>}</CardContent></Card> : null}
  </>;
}
