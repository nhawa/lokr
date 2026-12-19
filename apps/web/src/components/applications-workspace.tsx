'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, Eye, Plus } from 'lucide-react';
import { listResumes, listVersions } from '../lib/resumes/client';
import { listTailoredDrafts, type TailoredDraftSummary, type TailoringFocus } from '../lib/tailoring/client';
import { matchResultSchema, type MatchTask } from '../lib/ai-match/contract';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Badge } from './ui/badge';
import { CvPreviewDialog } from './cv-preview-dialog';
import { exportApplicationTailoredCv } from '../lib/pdf-download';
import { TailoredCv } from './tailored-cv';
import { ApplicationCoverLetter } from './application-cover-letter';
import { JobMatch } from './job-match';
import { InterviewWorkspace } from './interview-workspace';
import { TailoringFocusButton, useTailoringFocusSelection } from './tailoring-focus';

const statuses = ['saved', 'applied', 'screening', 'interview', 'offer', 'rejected', 'withdrawn'] as const;
type Status = typeof statuses[number];
type Application = { id: string; jobId: string; resumeVersionId: string; tailoredCv?: { draftId: string; revision: string; reviewedAt: string | null } | null; status: Status; createdAt: string; updatedAt: string; nextAction: { text: string; dueAt: string | null } | null; job: { title: string; company: string }; resume: { label: string; version: number } };
type Event = { id: string; type: string; oldStatus: Status | null; newStatus: Status | null; note: string | null; createdAt: string };
type Detail = Omit<Application, 'tailoredCv'> & { job: Application['job'] & { description: string; sourceUrl: string }; match: { score: number | null; result: unknown; completedAt: string | null } | null; tailoredCv?: (NonNullable<Application['tailoredCv']> & { text: string }) | null; events: Event[] };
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
type MatchCriterion = NonNullable<MatchTask['result']>['criteria'][number];

function MatchGroup({ title, hint, criteria, empty, marker, resumeVersionId, focus, onSelect, selectable }: { title: string; hint: string; criteria: MatchCriterion[]; empty: string; marker: string; resumeVersionId: string; focus: TailoringFocus[]; onSelect: (requirement: string, resumeVersionId: string) => void; selectable: boolean }) {
  return <section className="grid content-start gap-2">
    <div><h3 className="font-medium">{title}</h3><p className="text-sm text-neutral-500">{hint}</p></div>
    {criteria.length ? <ul className="grid gap-3">{criteria.map(item => <li key={item.requirement} className="flex min-w-0 items-start gap-2">
      <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${marker}`} />
      <div className="min-w-0 break-words">
        <p>{item.requirement}</p>
        {item.evidence && <p className="text-sm text-neutral-600">CV evidence: “{item.evidence}”</p>}
        {item.evidenceIssue && <p className="text-sm text-amber-800">The AI’s evidence could not be verified against the CV. This criterion is unclear and excluded from the score.</p>}
        {selectable && item.status !== 'supported' && <div className="mt-2"><TailoringFocusButton requirement={item.requirement} resumeVersionId={resumeVersionId} focus={focus} onSelect={onSelect} /></div>}
      </div>
    </li>)}</ul> : <p className="text-sm text-neutral-500">{empty}</p>}
  </section>;
}

function ApplicationMatchSummary({ detail, focus, onFocusChange, tailoring = false }: { detail: Detail; focus: TailoringFocus[]; onFocusChange: (focus: TailoringFocus[]) => void; tailoring?: boolean }) {
  const { job, match } = detail;
  const { focusError, selectFocus } = useTailoringFocusSelection(focus, onFocusChange);
  const result = matchResultSchema.safeParse(match?.result);
  const criteria = result.data?.criteria ?? [];
  const grouped = {
    not_found: criteria.filter(item => item.status === 'not_found'),
    partial: criteria.filter(item => item.status === 'partial'),
    supported: criteria.filter(item => item.status === 'supported'),
    unclear: criteria.filter(item => item.status === 'unclear'),
  };
  return <section aria-label={tailoring ? 'Tailoring match requirements' : 'Application fit'} className="my-4 grid min-w-0 gap-4">
    {!tailoring && <Card className="grid gap-3 rounded-2xl border-amber-200 bg-amber-50/60 p-5 sm:p-7">
      <h2 className="font-mono text-xs uppercase tracking-[0.22em] text-neutral-500">Verdict</h2>
      {match && result.success ? <>
        <div className="flex flex-wrap items-baseline gap-3">
          <p className="font-serif text-5xl">{match.score === null ? 'Score unavailable' : `${(match.score / 20).toFixed(1)}/5`}</p>
          <Badge variant="warning">Heuristic CV match</Badge>
        </div>
        <p className="text-sm text-neutral-600">Based on source CV version {detail.resume.version}{match.completedAt && <> · <time dateTime={match.completedAt}>{new Date(match.completedAt).toLocaleDateString()}</time></>}{detail.tailoredCv && ' · Not an assessment of the tailored CV'}.</p>
        <p className="text-sm text-neutral-600">{result.data.criteria.filter(item => item.status !== 'unclear').length} of {result.data.criteria.length} criteria included in the score.</p>
        <p className="text-sm text-neutral-600">Not an ATS score or hiring prediction. Review the quoted evidence and unknowns before deciding whether to proceed.</p>
      </> : <p>No completed CV match for this job and source CV version. <a className="underline underline-offset-4" href={`#/applications/${encodeURIComponent(detail.id)}/cv-match`}>Run CV Match for this application.</a></p>}
    </Card>}
    {result.success ? <Card className="grid gap-5 rounded-2xl p-5 sm:grid-cols-2 sm:p-7">
      <div className="sm:col-span-2"><h2 className="font-mono text-xs uppercase tracking-[0.22em] text-neutral-500">{tailoring ? 'CV match insights' : 'What would change this score'}</h2><p className="mt-2 text-sm text-neutral-600">Based on source CV version {detail.resume.version}. {tailoring ? 'Add requirements to Tailored CV, then edit and confirm them as truthful experience. A job requirement is not CV evidence; unsupported claims require review.' : 'Review these match insights against your source CV.'}</p>{tailoring && focusError && <p className="form-error mt-2" role="alert">{focusError}</p>}{tailoring && focus.length > 0 && <p className="mt-2 text-sm font-medium">{focus.length}/12 selected</p>}</div>
      <MatchGroup title="Holding it down" hint="Requirements with no supporting CV evidence." criteria={grouped.not_found} empty="No unsupported requirements identified." marker="bg-red-500" resumeVersionId={detail.resumeVersionId} focus={focus} onSelect={selectFocus} selectable={tailoring} />
      <MatchGroup title="Close calls" hint="Partly covered; compare each quote with the full requirement." criteria={grouped.partial} empty="No partial matches identified." marker="bg-amber-500" resumeVersionId={detail.resumeVersionId} focus={focus} onSelect={selectFocus} selectable={tailoring} />
      <MatchGroup title="Working for you" hint="Requirements supported by quotes from the CV." criteria={grouped.supported} empty="No supported requirements identified." marker="bg-emerald-500" resumeVersionId={detail.resumeVersionId} focus={focus} onSelect={selectFocus} selectable={tailoring} />
      <MatchGroup title="Check before you trust it" hint="Open questions the analysis could not assess." criteria={grouped.unclear} empty="No unclear requirements identified." marker="bg-sky-500" resumeVersionId={detail.resumeVersionId} focus={focus} onSelect={selectFocus} selectable={tailoring} />
    </Card> : tailoring && <p>No completed CV match for this job and source CV version. <a className="underline underline-offset-4" href={`#/applications/${encodeURIComponent(detail.id)}/cv-match`}>Run CV Match for this application.</a></p>}
    {!tailoring && <details open className="rounded-2xl border border-neutral-200 bg-white">
      <summary className="cursor-pointer px-5 py-4"><strong>Role summary</strong> <span className="ml-2 text-neutral-500">{job.title} · {job.company}</span></summary>
      <p className="job-description p-5">{job.description || 'No job description was saved.'}</p>
    </details>}
  </section>;
}

export function ApplicationsWorkspace({ id, jobId, page }: { id?: string; jobId?: string; page?: string }) {
  const [items, setItems] = useState<Application[]>([]);
  const [focus, setFocus] = useState<TailoringFocus[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [selectedJob, setSelectedJob] = useState(jobId || '');
  const [selectedVersion, setSelectedVersion] = useState('');
  const [drafts, setDrafts] = useState<TailoredDraftSummary[]>([]);
  const [selectedDraft, setSelectedDraft] = useState('');
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState('');
  const [draftAttempt, setDraftAttempt] = useState(0);
  const [status, setStatus] = useState<Status>('saved');
  const [note, setNote] = useState('');
  const [actionText, setActionText] = useState('');
  const [actionDue, setActionDue] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewText, setPreviewText] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewButton = useRef<HTMLButtonElement>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError(''); setDetail(null);
    try {
      if (id === 'new') {
        const [jobList, summaries] = await Promise.all([request<{ data: Job[] }>('/api/v1/jobs', { signal }), listResumes()]);
        if (signal?.aborted) return;
        const allVersions = (await Promise.all(summaries.map(async resume => (await listVersions(resume.id)).map(version => ({ id: version.id, label: resume.label, version: version.version }))))).flat();
        if (!signal?.aborted) { setJobs(jobList.data); setVersions(allVersions); }
      } else if (id) {
        const result = await request<Detail>(`/api/v1/applications/${encodeURIComponent(id)}`, { signal });
        if (!signal?.aborted) {
          setDetail(result); setStatus(result.status);
          setActionText(result.nextAction?.text ?? '');
          setActionDue(localDateTime(result.nextAction?.dueAt ?? null));
        }
      } else {
        const result = await request<{ data: Application[] }>('/api/v1/applications', { signal });
        if (!signal?.aborted) setItems(result.data);
      }
    } catch (reason) { if (!signal?.aborted) setError(reason instanceof Error ? reason.message : 'Applications could not be loaded.'); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [id]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void load(controller.signal); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load]);
  useEffect(() => { setSelectedJob(jobId || ''); setSelectedVersion(''); setSelectedDraft(''); setNote(''); setSaveError(''); }, [id, jobId]);
  useEffect(() => {
    setDrafts([]); setDraftError('');
    if (id !== 'new' || !selectedJob) { setDraftLoading(false); return; }
    const controller = new AbortController();
    setDraftLoading(true);
    const timer = window.setTimeout(() => {
      listTailoredDrafts(selectedJob, controller.signal).then(data => {
        if (!controller.signal.aborted) setDrafts(data);
      }).catch(reason => {
        if (!controller.signal.aborted) setDraftError(reason instanceof Error ? reason.message : 'Could not load tailored CVs.');
      }).finally(() => { if (!controller.signal.aborted) setDraftLoading(false); });
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [id, selectedJob, draftAttempt]);
  const previewCv = async () => {
    setPreviewOpen(true);
    setPreviewText('');
    setPreviewError('');
    if (detail?.tailoredCv?.text) { setPreviewText(detail.tailoredCv.text); return; }
    if (!detail) return;
    setPreviewLoading(true);
    try {
      const resumes = await listResumes();
      const versions = await Promise.all(resumes.map(async resume => ({ resume, versions: await listVersions(resume.id) })));
      const version = versions.flatMap(item => item.versions).find(item => item.id === detail.resumeVersionId);
      const text = version?.content?.editedText ?? version?.content?.parsedText;
      if (!text) throw new Error('This CV version has no extracted text to preview.');
      setPreviewText(text);
    } catch (reason) {
      setPreviewError(reason instanceof Error ? reason.message : 'CV preview could not be loaded.');
    } finally { setPreviewLoading(false); }
  };
  const setSuggestedDue = (days: number | null) => {
    if (days === null) { setActionDue(''); return; }
    const date = new Date();
    date.setDate(date.getDate() + days);
    date.setHours(9, 0, 0, 0);
    setActionDue(localDateTime(date.toISOString()));
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setSaveError('');
    try {
      if (id === 'new') {
        const draft = drafts.find(item => item.id === selectedDraft);
        const result = await request<Application>('/api/v1/applications', mutation('POST', { jobId: selectedJob, resumeVersionId: draft?.resumeVersionId ?? selectedVersion, ...(draft && { tailoredDraftId: draft.id, tailoredDraftRevision: draft.revision }) }));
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
        const refreshed = await request<Detail>(`/api/v1/applications/${encodeURIComponent(detail.id)}`);
        setDetail(refreshed); setStatus(refreshed.status);
        setActionText(refreshed.nextAction?.text ?? '');
        setActionDue(localDateTime(refreshed.nextAction?.dueAt ?? null));
      }
    } catch (reason) { setSaveError(reason instanceof Error ? reason.message : 'Application could not be saved.'); }
    finally { setBusy(false); }
  };
  if (id && id !== 'new' && page === 'interview-prep') return <InterviewWorkspace applicationId={id} />;
  if (id && id !== 'new' && (page === 'tailored-cv' || page === 'cover-letter' || page === 'cv-match')) return <>
    <header className="page-heading"><div><h1>{page === 'tailored-cv' ? 'Tailored CV' : page === 'cover-letter' ? 'Cover letter' : 'CV Match analysis'}</h1>{detail && <p className="finding">{detail.job.title} · {detail.job.company}</p>}</div><div className="heading-actions"><Button variant="secondary" asChild><a href={`#/applications/${encodeURIComponent(id)}`}><ArrowLeft size={16} />Back to application</a></Button></div></header>
    {loading ? <p role="status">Loading application…</p> : error ? <div role="alert"><p>{error}</p><Button variant="secondary" onClick={() => void load()}>Retry</Button></div> : detail && (page === 'tailored-cv' ? <section aria-label="Tailored CV workspace" className="grid gap-3"><p className="text-sm text-neutral-600">Changes to drafts here do not change the CV snapshot attached to this application.</p><ApplicationMatchSummary detail={detail} focus={focus} onFocusChange={setFocus} tailoring /><TailoredCv jobId={detail.jobId} description={detail.job.description} focus={focus} onFocusChange={setFocus} coverLetterHref={`#/applications/${encodeURIComponent(id)}/cover-letter`} attachedDraft={detail.tailoredCv} /></section> : page === 'cover-letter' ? <ApplicationCoverLetter jobId={detail.jobId} description={detail.job.description} attachedDraftId={detail.tailoredCv?.draftId} /> : <JobMatch jobId={detail.jobId} description={detail.job.description} focus={focus} onFocusChange={setFocus} applicationVersionId={detail.resumeVersionId} />)}
  </>;
  return <>
    <header className="page-heading"><div><h1>{id === 'new' ? 'New application' : id ? 'Application detail' : 'Applications'}</h1><p className="finding">{id === 'new' ? 'Choose a saved job and a source CV or tailored draft.' : id ? 'Track your application and its history.' : 'Your saved applications and their progress.'}</p></div><div className="heading-actions">{id ? <Button variant="secondary" asChild><a href="#/applications"><ArrowLeft size={16} />Back to applications</a></Button> : <Button asChild><a href="#/applications/new"><Plus size={16} />New application</a></Button>}</div></header>
    {loading ? <p role="status">Loading applications…</p> : error ? <div role="alert"><p>Couldn’t load applications: {error}</p><Button variant="secondary" onClick={() => void load()}>Retry</Button></div> : id === 'new' ? <Card><CardHeader><CardTitle>New application</CardTitle></CardHeader><CardContent>
      {!jobs.length && <p>No saved jobs yet. <a href="#/jobs/new">Add a job</a> first.</p>}
      {!versions.length && <p>No CV versions available. <a href="#/cv/upload">Upload a CV</a> first.</p>}
      <form className="entry-form" onSubmit={event => void save(event)}>
        <label className="form-field">Saved job<select required value={selectedJob} onChange={event => { setSelectedVersion(''); setSelectedDraft(''); setDrafts([]); setSelectedJob(event.target.value); }}><option value="">Choose a job</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.title} · {job.company}</option>)}</select></label>
        {draftLoading && <p role="status">Loading tailored CVs…</p>}
        {draftError && <div role="alert"><p>Couldn’t load tailored CVs: {draftError}</p><Button type="button" variant="secondary" onClick={() => setDraftAttempt(value => value + 1)}>Retry tailored CVs</Button></div>}
        {selectedJob && !draftLoading && !draftError && !drafts.some(draft => versions.some(version => version.id === draft.resumeVersionId)) && <p>No saved tailored CVs available for this job.</p>}
        <label className="form-field">CV version<select required value={selectedDraft ? `draft:${selectedDraft}` : selectedVersion} onChange={event => {
          const value = event.target.value;
          if (value.startsWith('draft:')) { setSelectedDraft(value.slice(6)); setSelectedVersion(''); }
          else { setSelectedDraft(''); setSelectedVersion(value); }
        }}><option value="">Choose a CV version</option>
          <optgroup label="Source CV versions">{versions.map(version => <option key={version.id} value={version.id}>{version.label} · Version {version.version}</option>)}</optgroup>
          <optgroup label="Saved tailored CVs">{drafts.map(draft => { const source = versions.find(version => version.id === draft.resumeVersionId); return source && <option key={draft.id} value={`draft:${draft.id}`}>{source.label} · Version {source.version} · Tailored {new Date(draft.createdAt).toLocaleString()} · {draft.reviewedAt ? 'Reviewed' : 'Not reviewed'}</option>; })}</optgroup>
        </select></label>
        <p>A tailored CV needs at least one visible block.</p>
        {selectedDraft && !drafts.find(draft => draft.id === selectedDraft)?.reviewedAt && <p>Not reviewed: this saved tailored CV has not been reviewed.</p>}
        {saveError && <div role="alert" className="form-error"><p>{saveError}</p>{selectedDraft && <><p>If the tailored CV is unavailable or has changed, reload the draft list and select it again.</p><Button type="button" variant="secondary" onClick={() => { setSelectedDraft(''); setSaveError(''); setDraftAttempt(value => value + 1); }}>Reload tailored CVs</Button></>}</div>}
        <Button type="submit" disabled={busy || !selectedJob || (!selectedVersion && !selectedDraft)}>{busy ? 'Creating application…' : 'Create application'}</Button>
      </form></CardContent></Card> : id && detail ? <><Card role="region" aria-label="Application details"><CardHeader><CardTitle>{detail.job.title} · {detail.job.company}</CardTitle></CardHeader><CardContent className="grid gap-5">
        <div className="grid gap-2 rounded-md border border-neutral-200 bg-neutral-50 p-3">
          <p className="min-w-0 break-words text-sm"><span className="font-medium">Attached CV:</span> {detail.resume.label} · Version {detail.resume.version}{detail.tailoredCv && <> · Tailored CV · {detail.tailoredCv.reviewedAt ? 'Reviewed' : 'Not reviewed'}</>}</p>
          <div className="flex flex-wrap gap-2">{detail.job.sourceUrl && <Button variant="secondary" size="sm" asChild><a href={detail.job.sourceUrl} target="_blank" rel="noopener noreferrer">Open job posting <ExternalLink size={16} /></a></Button>}<Button ref={previewButton} type="button" variant="secondary" size="sm" onClick={() => void previewCv()}><Eye size={16} />Preview CV</Button><Button variant="secondary" size="sm" asChild><a href={`#/applications/${encodeURIComponent(detail.id)}/cv-match`}>CV Match analysis</a></Button><Button variant="secondary" size="sm" asChild><a href={`#/applications/${encodeURIComponent(detail.id)}/tailored-cv`}>Tailored CV</a></Button><Button variant="secondary" size="sm" asChild><a href={`#/applications/${encodeURIComponent(detail.id)}/cover-letter`}>Cover letter</a></Button><Button variant="secondary" size="sm" asChild><a href={`#/applications/${encodeURIComponent(detail.id)}/interview-prep`}>Interview prep</a></Button></div>
        </div>
        <form className="grid gap-4" onSubmit={event => void save(event)}>
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            <div className="grid content-start gap-4">
              <label className="form-field !mb-0">Application status<select className="min-h-11 w-full cursor-pointer rounded-md border border-neutral-300 bg-white px-3 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900" value={status} onChange={event => setStatus(event.target.value as Status)}>{statuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
              {status !== detail.status && <p className="-mt-3 text-sm text-neutral-600">Saved status: {label(detail.status)}</p>}
              <label className="form-field !mb-0">Add note <span className="text-sm font-normal text-neutral-600">Optional · added to history when saved</span><textarea className="!min-h-[72px]" rows={2} maxLength={10000} value={note} onChange={event => setNote(event.target.value)} placeholder="Add an update or reminder" /></label>
            </div>
            <div className="grid min-w-0 content-start gap-3">
              <label className="form-field !mb-0">Next action <span className="text-sm font-normal text-neutral-600">Optional · choose a suggestion or write your own</span><input maxLength={1000} placeholder="e.g. Follow up with recruiter" value={actionText} onChange={event => setActionText(event.target.value)} /></label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Quick next-action suggestions">{['Follow up with recruiter', 'Prepare for interview', 'Send thank-you note', 'Check application status'].map(suggestion => <Button key={suggestion} type="button" variant="outline" size="sm" aria-pressed={actionText === suggestion} onClick={() => setActionText(suggestion)}>{suggestion}</Button>)}</div>
              <label className="form-field !mb-0">Due date and time (optional)<input type="datetime-local" value={actionDue} disabled={!actionText.trim()} onChange={event => setActionDue(event.target.value)} /></label>
              {!actionText.trim() && <p className="-mt-2 text-sm text-neutral-600">Add a next action to set a due date.</p>}
              <div className="flex flex-wrap gap-2" role="group" aria-label="Quick due-date suggestions">{[{ label: 'Tomorrow', days: 1 }, { label: 'In 3 days', days: 3 }, { label: 'In 1 week', days: 7 }, { label: 'No due date', days: null }].map(option => <Button key={option.label} type="button" variant="outline" size="sm" disabled={!actionText.trim()} aria-pressed={option.days === null ? !actionDue : !!actionDue && actionDue === localDateTime((() => { const date = new Date(); date.setDate(date.getDate() + option.days!); date.setHours(9, 0, 0, 0); return date.toISOString(); })())} onClick={() => setSuggestedDue(option.days)}>{option.label}</Button>)}</div>
              {detail.nextAction && <div><Button type="button" variant="ghost" size="sm" onClick={() => { setActionText(''); setActionDue(''); }}>Clear next action</Button></div>}
            </div>
          </div>
          {saveError && <p role="alert" className="form-error">{saveError}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3"><p className="text-sm text-neutral-600">Changes are saved together.</p><Button type="submit" disabled={busy || (status === detail.status && !note.trim() && actionText.trim() === (detail.nextAction?.text ?? '') && (!actionText.trim() || actionDue === localDateTime(detail.nextAction?.dueAt ?? null)))}>{busy ? 'Saving…' : 'Save changes'}</Button></div>
        </form>
      </CardContent></Card>
      <ApplicationMatchSummary detail={detail} focus={focus} onFocusChange={setFocus} />
      <CvPreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} title={detail.tailoredCv ? 'Saved tailored CV preview' : 'CV preview'} text={previewText} loading={previewLoading} error={previewError} returnFocusRef={previewButton} pdf={detail.tailoredCv ? detail.tailoredCv.reviewedAt ? { load: () => exportApplicationTailoredCv(detail.id) } : { unavailableReason: 'This attached CV was not reviewed when it was saved.' } : undefined} />
      <Card><CardHeader><CardTitle>History</CardTitle></CardHeader><CardContent>{detail.events.length ? <ol className="item-list">{detail.events.map(item => <li key={item.id}><p>{item.oldStatus && item.newStatus ? `${label(item.oldStatus)} → ${label(item.newStatus)}` : item.newStatus ? `Status: ${label(item.newStatus)}` : label(item.type.replaceAll('_', ' '))}</p>{item.note && <p className="preview-copy">{item.note}</p>}<small><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></small></li>)}</ol> : <div className="blank">No history yet.</div>}</CardContent></Card></> : !id ? <Card><CardHeader><CardTitle>Applications</CardTitle></CardHeader><CardContent>{items.length ? <div className="item-list">{items.map(item => <a className="list-item" key={item.id} href={`#/applications/${encodeURIComponent(item.id)}`}><span className="list-item-identity"><span className="list-item-copy"><b>{item.job.title}</b><small>{item.job.company} · {item.resume.label} · Version {item.resume.version}{item.tailoredCv && ' · Tailored CV'}</small></span></span><span className="pill">{label(item.status)}</span><span className="list-item-trailing"><ArrowRight size={16} /></span></a>)}</div> : <div className="blank">No applications yet. Create one from a saved job.</div>}</CardContent></Card> : null}
  </>;
}
