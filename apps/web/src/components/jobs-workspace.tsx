'use client';

import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { ArrowLeft, ArrowRight, Plus, Search } from 'lucide-react';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { JobMatch } from './job-match';
import { TailoredCv } from './tailored-cv';
import type { TailoringFocus } from '../lib/tailoring/client';

type Job = { id: string; title: string; company: string; description: string; sourceUrl: string; location?: string | null; sourcePlatform?: string | null; employmentType?: string | null; workplaceType?: string | null; salaryText?: string | null; experienceLevel?: string | null; postedAt?: string | null; companyWebsite?: string | null; responsibilities?: string[] | null; requirements?: string[] | null; qualifications?: string[] | null; benefits?: string[] | null };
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
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [fields, setFields] = useState({ title: job?.title || '', company: job?.company || '', description: job?.description || '' });
  const manualEdits = useRef({ title: false, company: false, description: false });
  const sourceUrlRevision = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);
  const pasteDescription = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const html = event.clipboardData.getData('text/html');
    if (!html) return;
    event.preventDefault();
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const blocks = new Set(['ADDRESS', 'ARTICLE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'OL', 'P', 'PRE', 'SECTION', 'UL']);
    const convert = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
      if (!(node instanceof Element) || ['SCRIPT', 'STYLE', 'TEMPLATE'].includes(node.tagName)) return '';
      const content = Array.from(node.childNodes, convert).join('');
      if (node.tagName === 'BR') return '\n';
      if (node.tagName === 'LI') return `• ${content.trim()}\n`;
      return blocks.has(node.tagName) ? `${content.trim()}\n\n` : content;
    };
    const pasted = convert(parsed.body).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const target = event.currentTarget;
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const value = `${target.value.slice(0, start)}${pasted}${target.value.slice(end)}`;
    setFields(current => ({ ...current, description: value }));
    manualEdits.current.description = true;
    requestAnimationFrame(() => {
      target.setSelectionRange(start + pasted.length, start + pasted.length);
      target.focus();
    });
  };
  const updateField = (name: 'title' | 'company' | 'description', value: string) => {
    manualEdits.current[name] = true;
    setFields(current => ({ ...current, [name]: value }));
  };
  const importJob = async () => {
    if (importing || busy || !formRef.current) return;
    const url = String(new FormData(formRef.current).get('sourceUrl') || '').trim();
    try { if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error(); }
    catch { setImportMessage(''); setError('Enter a valid http or https URL to fetch job details.'); return; }
    const initialSourceUrlRevision = sourceUrlRevision.current;
    setImporting(true); setError(''); setImportMessage('');
    try {
      const response = await request('/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
      const { data } = await response.json() as { data: { title: string; company: string; description: string } };
      if (sourceUrlRevision.current !== initialSourceUrlRevision) {
        setImportMessage('The URL changed while fetching. Fetch again to use the new URL.');
        return;
      }
      setFields(current => ({
        title: manualEdits.current.title ? current.title : data.title,
        company: manualEdits.current.company ? current.company : data.company,
        description: manualEdits.current.description ? current.description : data.description,
      }));
      setImportMessage([data.title, data.company, data.description].some(value => !value.trim())
        ? 'Some details could not be fetched. Review and complete the form before saving.'
        : 'Latest details fetched. Your edits were kept; review the form before saving.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Job details could not be fetched.');
    } finally { setImporting(false); }
  };
  return <form ref={formRef} className="entry-form" onSubmit={async event => {
    event.preventDefault();
    if (busy || importing) return;
    const form = new FormData(event.currentTarget);
    const input = { title: String(form.get('title') || '').trim(), company: String(form.get('company') || '').trim(), description: String(form.get('description') || '').replace(/\\r\\n?/g, '\\n'), sourceUrl: String(form.get('sourceUrl') || '').trim() };
    if (!input.title || !input.company || !input.description.trim()) { setError('Enter a title, company, and job description.'); return; }
    if (input.sourceUrl) {
      try { if (!['http:', 'https:'].includes(new URL(input.sourceUrl).protocol)) throw new Error(); }
      catch { setError('Enter a valid http or https URL.'); return; }
    }
    setBusy(true); setError('');
    try { await onSave(input); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Job could not be saved.'); }
    finally { setBusy(false); }
  }}>
    <label className="form-field">Job URL <small>Optional; only http or https URLs are accepted.</small><input name="sourceUrl" type="url" maxLength={2000} defaultValue={job?.sourceUrl} placeholder="https://" onChange={() => { sourceUrlRevision.current++; }} /></label>
    {!job && <Button type="button" variant="secondary" disabled={importing || busy} onClick={() => void importJob()}>{importing ? 'Fetching job details…' : 'Fetch job details'}</Button>}
    {importMessage && <p role="status">{importMessage}</p>}
    <label className="form-field">Role<input name="title" required maxLength={150} value={fields.title} onChange={event => updateField('title', event.target.value)} /></label>
    <label className="form-field">Company<input name="company" required maxLength={150} value={fields.company} onChange={event => updateField('company', event.target.value)} /></label>
    <label className="form-field">Job description<small>Paste keeps paragraphs and lists; plain text line breaks and indentation are preserved.</small><textarea name="description" required maxLength={20000} value={fields.description} onPaste={pasteDescription} onChange={event => updateField('description', event.target.value)} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <Button type="submit" disabled={busy || importing}>{busy ? 'Saving job' : 'Save job'}</Button>
  </form>;
}

function JobTools({ job }: { job: Job }) {
  const [focus, setFocus] = useState<TailoringFocus[]>([]);
  return <>
    <JobMatch jobId={job.id} description={job.description} focus={focus} onFocusChange={setFocus} />
    <TailoredCv jobId={job.id} description={job.description} focus={focus} onFocusChange={setFocus} />
  </>;
}

function labelize(value?: string | null): string {
  if (!value) return '';
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}


export function JobsWorkspace({ id }: { id?: string }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const load = useCallback(async (isActive: () => boolean = () => true) => {
    setLoading(true); setError('');
    try { const response = await request(); const result = await response.json() as { data: Job[] }; if (isActive()) setJobs(result.data); }
    catch (reason) { if (isActive()) setError(reason instanceof Error ? reason.message : 'Jobs could not be loaded.'); }
    finally { if (isActive()) setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => { void load(() => active); }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [load]);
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
    {loading ? <p role="status">Loading jobs…</p> : error ? <div role="alert"><p>Couldn’t load jobs: {error}</p><Button variant="secondary" onClick={() => void load()}>Retry</Button></div> : isDetail ? job ? <div className="grid min-w-0 gap-5">
      <Card className="min-w-0 overflow-hidden">
        <CardHeader className="block border-b border-neutral-100 px-6 py-6 sm:px-8">
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-neutral-500">Saved opportunity</p>
          <CardTitle className="break-words text-xl font-semibold leading-snug sm:text-2xl">{job.title} · {job.company}</CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 px-6 py-6 sm:px-8 sm:py-8">
          {(() => {
            const meta: [string, string][] = [
              ['Location', job.location ?? ''],
              ['Employment type', labelize(job.employmentType)],
              ['Workplace type', labelize(job.workplaceType)],
              ['Salary', job.salaryText ?? ''],
              ['Experience level', labelize(job.experienceLevel)],
              ['Posted', job.postedAt ? new Date(job.postedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''],
              ['Company website', job.companyWebsite ?? ''],
              ['Source', labelize(job.sourcePlatform)],
            ].filter((pair): pair is [string, string] => Boolean(pair[1].trim()));
            return meta.length ? (
              <dl className="mb-6 grid max-w-3xl min-w-0 gap-x-8 gap-y-3 sm:grid-cols-2">
                {meta.map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs font-medium uppercase tracking-wider text-neutral-500">{label}</dt>
                    <dd className="mt-1 break-words text-sm text-neutral-900">{label === 'Company website' ? <a className="underline" href={value} target="_blank" rel="noopener noreferrer">{value}</a> : value}</dd>
                  </div>
                ))}
              </dl>
            ) : null;
          })()}
          <section aria-labelledby="job-description-heading" className="max-w-3xl min-w-0">
            <h3 id="job-description-heading" className="text-sm font-semibold text-neutral-900">Job description</h3>
            <p className="job-description mt-3 text-neutral-700">{job.description || 'No description added.'}</p>
          </section>
          {([
            ['Responsibilities', job.responsibilities],
            ['Requirements', job.requirements],
            ['Qualifications', job.qualifications],
            ['Benefits', job.benefits],
          ] as const).filter(([, items]) => items?.length).map(([heading, items]) => (
            <section key={heading} aria-label={heading} className="mt-6 max-w-3xl min-w-0">
              <h3 className="text-sm font-semibold text-neutral-900">{heading}</h3>
              <ul className="job-description mt-3 list-disc space-y-1 pl-5 text-neutral-700">
                {items!.map((item, index) => <li key={index}>{item}</li>)}
              </ul>
            </section>
          ))}
          <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-6">
            <Button asChild><a href={`#/applications/new?jobId=${encodeURIComponent(job.id)}`}>Create application</a></Button>
            <Button variant="outline" onClick={() => setEditing(true)}>Edit job</Button>
            <Button variant="secondary" onClick={() => void archive()} disabled={archiving}>{archiving ? 'Archiving job' : 'Archive job'}</Button>
            {job.sourceUrl && <Button variant="ghost" asChild><a href={job.sourceUrl} target="_blank" rel="noopener noreferrer">Open job posting <ArrowRight size={14} /></a></Button>}
          </div>
          {archiveError && <p className="form-error" role="alert">{archiveError}</p>}
        </CardContent>
      </Card>
      <JobTools key={JSON.stringify([job.id, job.description])} job={job} />
    </div> : <div className="blank">Job not found. It may have been archived.</div> : <Card id="jobs-list"><CardHeader><CardTitle>Saved jobs</CardTitle></CardHeader><CardContent><div className="list-toolbar"><label className="search-input"><Search size={15} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search saved jobs" aria-label="Search saved jobs" /></label><span className="meta">{filtered.length} saved</span></div>{filtered.length ? <div className="item-list">{filtered.map(item => <a className="list-item" key={item.id} href={`#/jobs/${encodeURIComponent(item.id)}`}><span className="list-item-identity"><span className="list-item-copy"><b>{item.title}</b><small>{item.company}</small></span></span><span className="list-item-trailing"><ArrowRight size={16} /></span></a>)}</div> : <div className="blank">{search ? 'No saved jobs match this search.' : 'No saved jobs yet. Add a job to get started.'}</div>}</CardContent></Card>}
    <Dialog open={id === 'new' || editing} onOpenChange={open => { if (!open) { setEditing(false); if (id === 'new') window.location.hash = '/jobs'; } }}><DialogContent><DialogHeader><DialogTitle>{editing ? 'Edit job' : 'Add job'}</DialogTitle></DialogHeader><JobForm key={editing ? job?.id : 'new'} job={editing ? job : undefined} onSave={save} /></DialogContent></Dialog>
  </>;
}
