'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BriefcaseBusiness, Check, CheckCircle2, ChevronDown, CircleAlert, Clipboard, Download, FileText, Files, LayoutDashboard, ListChecks, Menu, MessagesSquare, Plus, Search, Settings, Upload, WandSparkles, X } from 'lucide-react';
import { addJob, counts, createSample, emptyWorkspace, filteredApplications, reviewDocument, stageLabel, stages, tasks, updateStage, validateUpload, type Application, type Job, type Resume, type Stage, type WorkspaceData } from '../lib/workspace-data';
import { renderResumeTemplate, toResumeTemplateData } from '../lib/resume-template';
import { createResume, getVersion, listResumes, listVersions, retryExtraction, reviewVersion, saveVersionContent, uploadVersion } from '../lib/resumes/client';
import { cancelCvEnrichmentJob, createCvEnrichmentJob, createLocalImportManifest, importLocalOutput, listCvEnrichmentArtifacts, reviewCvEnrichmentArtifact } from '../lib/cv-enrichment/client';
import { createLocalCliTemplate } from '../lib/cv-enrichment/local-cli-template';
import type { CvEnrichmentArtifactResponse, CvEnrichmentJobResponse, LocalImportArtifactResponse, LocalImportManifestResponse } from '../lib/cv-enrichment/contract';
import type { ResumeSummary, ResumeVersionDetail } from '../lib/api-contract/resumes';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet';
import { Skeleton } from './ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { ByokSettingsCard } from './byok-settings-card';
import { CodexRunnerCard } from './codex-runner-card';

const navigation = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }, { key: 'cv', label: 'My CVs', icon: Files },
  { key: 'jobs', label: 'Jobs', icon: BriefcaseBusiness }, { key: 'applications', label: 'Applications', icon: ListChecks },
  { key: 'interviews', label: 'Interview prep', icon: MessagesSquare }, { key: 'settings', label: 'Settings', icon: Settings },
] as const;
type View = typeof navigation[number]['key'];
const now = () => new Date().toISOString();
const date = (value: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Makassar' }).format(new Date(value));
const time = (value: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Makassar' }).format(new Date(value));
const go = (target: string) => { window.location.hash = target.replace(/^#/, ''); };
const subscribe = (listener: () => void) => { window.addEventListener('hashchange', listener); return () => window.removeEventListener('hashchange', listener); };
const clientRoute = () => window.location.hash || '#/dashboard';
const serverRoute = () => '#/dashboard';
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const reviewState = (detail: ResumeVersionDetail): Resume['reviewState'] => detail.reviewStatus === 'reviewed' ? 'reviewed' : detail.extractionStatus === 'ready' ? 'pending' : 'unparsed';
const apiResume = (summary: ResumeSummary, detail: ResumeVersionDetail): Resume => ({ id: detail.id, resumeId: summary.id, versionId: detail.id, revision: detail.content?.revision, apiBacked: true, name: summary.label, reviewState: reviewState(detail), extractionStatus: detail.extractionStatus, extractionFailureCategory: detail.extractionFailureCategory, text: detail.content?.editedText ?? detail.content?.parsedText ?? '', createdAt: detail.createdAt });
type WorkspaceContextValue = { data: WorkspaceData; update: (data: WorkspaceData, message: string) => void; updateVersion: (detail: ResumeVersionDetail) => void; addVersion: (source: Resume, detail: ResumeVersionDetail) => void; heading: (title: string, body: string, actions?: ReactNode) => ReactNode };
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function Action({ children, href, onClick, primary, secondary, disabled, label, type = 'button' }: { children: ReactNode; href?: string; onClick?: () => void; primary?: boolean; secondary?: boolean; disabled?: boolean; label?: string; type?: 'button' | 'submit' }) {
  const variant = primary ? 'default' : secondary ? 'secondary' : 'ghost';
  return href ? <Button asChild variant={variant} aria-label={label}><a href={href}>{children}</a></Button> : <Button variant={variant} type={type} onClick={onClick} disabled={disabled} aria-label={label}>{children}</Button>;
}
function ListItem({ title, subtitle, leading, meta, status, detail, trailing, href, onClick, pressed, label }: { title: ReactNode; subtitle?: ReactNode; leading?: ReactNode; meta?: ReactNode; status?: ReactNode; detail?: ReactNode; trailing?: ReactNode; href?: string; onClick?: () => void; pressed?: boolean; label?: string }) {
  const content = <><span className="list-item-identity"><span className="list-item-leading" aria-hidden="true">{leading}</span><span className="list-item-copy"><b>{title}</b><small>{subtitle}</small></span></span><span className="list-item-meta">{meta}</span><span className="list-item-status">{status}</span><span className="list-item-detail">{detail}</span><span className="list-item-trailing" aria-hidden={!trailing}>{trailing}</span></>;
  return href ? <a className="list-item" href={href} aria-label={label}>{content}</a> : <button className="list-item" type="button" onClick={onClick} aria-pressed={pressed} aria-label={label}>{content}</button>;
}
function Panel({ id, title, action, children, className = '' }: { id: string; title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <Card id={id} className={className} role="region" aria-labelledby={`${id}-title`}><CardHeader><CardTitle id={`${id}-title`}>{title}</CardTitle>{action}</CardHeader><CardContent>{children}</CardContent></Card>;
}
function Empty({ children }: { children: ReactNode }) { return <div className="blank">{children}</div>; }
function Select({ label, value, onChange, children, className = '' }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode; className?: string }) {
  return <label className={`select-wrap ${className}`}><span className="sr-only">{label}</span><select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>{children}</select><ChevronDown size={14} aria-hidden="true" /></label>;
}
function StageOptions() { return <>{stages.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</>; }
function Trail({ data, application }: { data: WorkspaceData; application: Application }) {
  const job = data.jobs.find(item => item.id === application.jobId)!;
  const cv = data.resumes.find(item => item.id === application.resumeVersionId);
  return <ol className="trail"><li>{job.title}</li><li>{cv?.name || 'Not linked'}</li><li>{stageLabel(application.status)}</li></ol>;
}
function StatusGate({ fixture, block, children, rows = 3, retry }: { fixture: string; block: string; children: ReactNode; rows?: number; retry: () => void }) {
  if (!fixture) return <>{children}</>;
  if (fixture === 'loading') return <div className="loading-rows" role="status" aria-label={`Loading ${block}`}>{Array.from({ length: rows }, (_, index) => <Skeleton className="skeleton" key={index} />)}</div>;
  if (fixture === 'error') return <Alert variant="destructive" className="status-alert"><CircleAlert size={16} aria-hidden="true" /><AlertDescription>Couldn’t load {block}. <Action onClick={retry}>Retry</Action></AlertDescription></Alert>;
  return <>{children}</>;
}

export default function Workspace() {
  const route = useSyncExternalStore(subscribe, clientRoute, serverRoute);
  const [pathWithQuery = 'dashboard', query = ''] = route.replace(/^#\/?/, '').split('?');
  const segments = pathWithQuery.split('/').filter(Boolean);
  const rawView = segments[0] || 'dashboard';
  const view: View | 'missing' = navigation.some(item => item.key === rawView) ? rawView as View : 'missing';
  const id = segments[1]; const subroute = segments[2];
  const params = new URLSearchParams(query);
  const fixture = params.get('fixture') || '';
  const fixtureBlock = params.get('block') || '';
  const [storedData, setStoredData] = useState<WorkspaceData>(createSample);
  const [menuOpen, setMenuOpen] = useState(false);
  const addOpen = rawView === 'jobs' && id === 'new';
  const uploadOpen = rawView === 'cv' && id === 'upload';
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState(params.get('stage') || '');
  const [order, setOrder] = useState<'newest' | 'oldest'>('newest');
  const [jobTab, setJobTab] = useState<'saved' | 'search'>('saved');
  const [selectedDocument, setSelectedDocument] = useState('CV02');
  const [selectedInterview, setSelectedInterview] = useState('A05');
  const [retries, setRetries] = useState<string[]>([]);
  const data = fixture === 'empty' ? emptyWorkspace() : storedData;
  const retry = (block: string) => () => setRetries(current => [...current, block]);
  const gated = (block: string, content: ReactNode, rows?: number) => <StatusGate fixture={fixtureBlock && fixtureBlock !== block ? '' : retries.includes(block) ? '' : fixture} block={block} rows={rows} retry={retry(block)}>{content}</StatusGate>;
  const tally = counts(data); const pending = tasks(data);
  const currentTitle = view === 'dashboard' ? 'Overview' : navigation.find(item => item.key === view)?.label || 'Page not found';
  useEffect(() => { document.title = `${currentTitle} · Lokr`; }, [currentTitle]);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const summaries = await listResumes();
        const remote = (await Promise.all(summaries.map(async item => (await listVersions(item.id)).map(detail => apiResume(item, detail))))).flat();
        if (active) setStoredData(current => ({ ...current, resumes: [...remote, ...current.resumes.filter(item => item.apiBacked && !remote.some(version => version.id === item.id))] }));
      } catch (error) {
        if (active) setNotice(error instanceof Error ? `Resume service unavailable: ${error.message}` : 'Resume service unavailable.');
      }
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 3200); return () => window.clearTimeout(timer); }, [notice]);
  const update = (next: WorkspaceData, message: string) => { setStoredData(next); setNotice(message); };
  const updateVersion = (detail: ResumeVersionDetail) => setStoredData(current => ({ ...current, resumes: current.resumes.map(item => item.resumeId === detail.resumeId && item.versionId === detail.id ? { ...item, revision: detail.content?.revision, reviewState: reviewState(detail), extractionStatus: detail.extractionStatus, extractionFailureCategory: detail.extractionFailureCategory, text: detail.content?.editedText ?? detail.content?.parsedText ?? '' } : item) }));
  const addVersion = (source: Resume, detail: ResumeVersionDetail) => setStoredData(current => ({ ...current, resumes: [{ ...source, id: detail.id, versionId: detail.id, revision: detail.content?.revision, reviewState: reviewState(detail), extractionStatus: detail.extractionStatus, extractionFailureCategory: detail.extractionFailureCategory, text: detail.content?.editedText ?? detail.content?.parsedText ?? '', createdAt: detail.createdAt }, ...current.resumes.filter(item => item.id !== detail.id)] }));
  const stageSelect = (next: string) => { setStageFilter(next); go(`#/applications${next ? `?stage=${next}` : ''}`); };
  const apps = filteredApplications(data, search, stageFilter, order);
  const openApp = data.applications.find(item => item.id === id);
  const openJob = data.jobs.find(item => item.id === id);
  const openDoc = [...data.resumes, ...data.drafts].find(item => item.id === id);

  const nav = <><a className="brand-name" href="#/dashboard" onClick={() => setMenuOpen(false)}><span className="brand-mark" aria-hidden="true" />Lokr</a><p className="workspace-label">Personal workspace</p><p className="nav-label">Job search</p><nav aria-label="Primary navigation">{navigation.map(({ key, label, icon: Icon }) => <a key={key} className="nav-link" href={`#/${key}`} onClick={() => setMenuOpen(false)} aria-current={view === key ? 'page' : undefined}><span><Icon size={16} />{label}</span></a>)}</nav><div className="sidebar-bottom"><p className="owner"><span className="owner-initial">O</span><span>Local owner<small>Session data only</small></span></p></div></>;
  const heading = (title: string, body: string, actions?: ReactNode) => <header className="page-heading"><div><h1>{title}</h1><p className="finding">{body}</p><p className="sample-notice">Sample data<span className="notice-detail"> · Changes remain in this browser session</span></p></div>{actions && <div className="heading-actions">{actions}</div>}</header>;

  function dashboard() {
    const recent = filteredApplications(data, '', stageFilter, 'newest').slice(0, 5);
    const interviews = data.applications.filter(item => item.status === 'interview');
    return <>{heading('Overview', tally.saved ? `${tally.saved} saved applications need a next step.` : 'No saved applications are waiting.', <><Action href="#/cv/upload" secondary><Upload size={16} />Upload CV</Action><Action href="#/jobs/new" primary><Plus size={16} />Add job</Action></>)}
      <div className="kpi-strip" aria-label="Application counts">{[['Saved jobs', tally.saved], ['Applications', data.applications.length], ['Interviews', tally.interview], ['Offers', tally.offer]].map(([label, value]) => <a href="#/applications" className="kpi" key={String(label)}><span>{label}</span><strong className="num">{value}</strong></a>)}</div>
      <div className="dashboard-grid">
        <Panel id="dashboard-pipeline" title="Application pipeline" action={<Action href="#/applications">View all <ArrowRight size={14} /></Action>} className="pipeline-panel">{gated('pipeline', <Pipeline tally={tally} selected={stageFilter || 'saved'} choose={next => { setStageFilter(next); go(`#/dashboard${next ? `?stage=${next}` : ''}`); }} />, 4)}</Panel>
        <Panel id="dashboard-next-work" title="Continue working" action={<span className="meta">{pending.length} tasks</span>} className="tasks-panel">{gated('tasks', pending.length ? <div className="item-list">{pending.map(task => <ListItem title={task.action} subtitle={task.name} trailing={<ArrowRight size={16} />} href={task.target} key={task.id} />)}</div> : <Empty>No pending tasks.</Empty>, 3)}</Panel>
        <Panel id="dashboard-recent-applications" title="Recent applications" action={<Action href="#/applications">View all <ArrowRight size={14} /></Action>} className="applications-panel">{gated('applications', <ApplicationRows data={data} applications={recent} empty="No applications match this stage." />, 5)}</Panel>
        <div className="right-stack">
          <Panel id="dashboard-upcoming-interviews" title="Interview preparation" action={<span className="meta">{interviews.length} applications</span>}>{gated('interviews', interviews.length ? <div className="item-list">{interviews.map(item => { const job = data.jobs.find(value => value.id === item.jobId)!; return <ListItem title={job.title} subtitle={`${job.company} · Interview`} status={<span className="pill">Prepare</span>} href={`#/interviews/${item.id}`} key={item.id} />; })}</div> : <Empty>No interview preparation is needed.</Empty>, 2)}</Panel>
          <Panel id="dashboard-activity" title="Recent activity">{gated('activity', data.events.length ? <div className="item-list">{data.events.slice(0, 3).map(event => <ListItem title={event.text} detail={<><span>{date(event.occurredAt)}</span><small>{time(event.occurredAt)}</small></>} href={event.target} key={event.id} />)}</div> : <Empty>No activity yet.</Empty>, 3)}</Panel>
          <Panel id="dashboard-readiness" title="Workspace readiness">{gated('readiness', <dl className="key-values"><div><dt>Primary CV</dt><dd>{data.resumes[0]?.name || '—'} · {data.resumes[0]?.reviewState || 'Not linked'}</dd></div><div><dt>AI</dt><dd>Not configured</dd></div></dl>, 2)}</Panel>
        </div>
      </div></>;
  }
  function cvManager() {
    const documents = [...data.resumes, ...data.drafts]; const chosen = documents.find(item => item.id === selectedDocument) || documents[0];
    return <>{heading('My CVs', `${data.resumes.length} CV versions and ${data.drafts.length} tailored draft are available.`, <Action href="#/cv/upload" primary><Upload size={16} />Upload CV</Action>)}<div className="split-8-4"><Panel id="cv-documents" title="Documents">{gated('cv-documents', documents.length ? <div className="item-list item-list-selectable">{documents.map(doc => <ListItem key={doc.id} title={doc.name} subtitle={`${date(doc.createdAt)} · ${doc.id.startsWith('D') ? 'Tailored draft' : 'CV version'}`} leading={<FileText size={18} />} status={<span className={`pill ${doc.reviewState === 'reviewed' ? 'pill-positive' : 'pill-warning'}`}>{doc.reviewState === 'reviewed' ? 'Reviewed' : doc.reviewState === 'unparsed' ? 'Not extracted' : 'Needs review'}</span>} onClick={() => setSelectedDocument(doc.id)} pressed={chosen?.id === doc.id} label={`Select ${doc.name}`} />)}</div> : <Empty>No CVs yet.<Action href="#/cv/upload">Upload CV</Action></Empty>, 3)}</Panel><Panel id="cv-selection" title="Selected document" className="cv-selection-panel">{chosen ? <><div className="cv-selection-summary"><FileText size={20} aria-hidden="true" /><div><p className="object-id">{chosen.id}</p><h3>{chosen.name}</h3></div></div><dl className="key-values"><div><dt>Document type</dt><dd>{chosen.id.startsWith('D') ? 'Tailored draft' : 'CV version'}</dd></div><div><dt>Added</dt><dd>{date(chosen.createdAt)}</dd></div><div><dt>Review status</dt><dd>{chosen.reviewState === 'reviewed' ? 'Reviewed' : chosen.reviewState === 'unparsed' ? 'Text not extracted' : 'Needs review'}</dd></div></dl><p className="muted">{chosen.reviewState === 'unparsed' ? 'Extraction has not run, so no text preview is available yet.' : 'Open this document to review its extracted text before using it in a job application.'}</p><div className="cv-selection-actions">{chosen.reviewState === 'pending' && <Action onClick={() => update(reviewDocument(data, chosen.id, now()), 'Document marked as reviewed.')}>Mark as reviewed</Action>}<Action href={`#/cv/${chosen.id}${chosen.id.startsWith('D') ? '/tailored' : ''}`} primary>Open document <ArrowRight size={14} /></Action></div></> : <Empty>Select a document.</Empty>}</Panel></div></>;
  }
  function cvDetail() {
    if (!openDoc) return <NotFound back="#/cv" />;
    if (subroute === 'tailored' && openDoc.id.startsWith('D')) return <Tailored draft={openDoc} />;
    return <DocumentEditor key={JSON.stringify([openDoc.id, openDoc.versionId])} doc={openDoc} />;
  }
  function jobsView() {
    const savedJobs = data.jobs.filter(job => data.applications.find(item => item.jobId === job.id)?.status === 'saved');
    const jobs = savedJobs.filter(job => `${job.title} ${job.company}`.toLowerCase().includes(search.toLowerCase()));
    return <>{heading('Jobs', `${savedJobs.length} saved jobs are waiting for an application.`, <Action href="#/jobs/new" primary><Plus size={16} />Add job</Action>)}<Tabs value={jobTab} onValueChange={value => setJobTab(value as 'saved' | 'search')} className="jobs-tabs"><TabsList className="tabs"><TabsTrigger value="search">Search jobs</TabsTrigger><TabsTrigger value="saved">Saved jobs <span className="tab-count num">{savedJobs.length}</span></TabsTrigger></TabsList><TabsContent value="search"><Panel id="job-search-unavailable" title="Search jobs"><div className="feature-unavailable"><CircleAlert size={20} aria-hidden="true" /><div><h3>Job search is not available yet</h3><p>Discovery and importing from job boards have not been implemented. Add a job manually to keep it in this private workspace.</p></div><Action href="#/jobs/new" primary><Plus size={16} />Add job</Action></div></Panel></TabsContent><TabsContent value="saved"><Panel id="jobs-list" title="Saved jobs"><div className="list-toolbar"><label className="search-input"><Search size={15} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search saved jobs" aria-label="Search saved jobs" /></label><span className="meta">{jobs.length} saved</span></div>{gated('jobs', jobs.length ? <div className="item-list">{jobs.map(job => { const application = data.applications.find(item => item.jobId === job.id); return <ListItem href={`#/jobs/${job.id}`} key={job.id} title={job.title} subtitle={job.company} meta={job.description ? 'Description available' : 'Description missing'} status={<span className="pill">Saved</span>} detail={application ? <><span>{date(application.updatedAt)}</span><small>{time(application.updatedAt)}</small></> : undefined} label={`Open ${job.title} at ${job.company}`} />; })}</div> : <Empty>No saved jobs match this search.<Action onClick={() => setSearch('')}>Reset search</Action></Empty>, 3)}</Panel></TabsContent></Tabs></>;
  }
  function jobDetail() {
    if (!openJob) return <NotFound back="#/jobs" />;
    const app = data.applications.find(item => item.jobId === openJob.id)!;
    if (subroute === 'match') return <MatchAnalysis application={app} />;
    return <JobEditor job={openJob} application={app} />;
  }
  function applicationsView() {
    if (id && subroute === 'flow') {
      if (!openApp) return <NotFound back="#/applications" />;
      const job = data.jobs.find(item => item.id === openApp.jobId);
      if (!job) return <NotFound back="#/applications" />;
      return <ApplicationFlow job={job} application={openApp} step={segments[3] || 'analysis'} fixture={fixture} gated={gated} />;
    }
    if (id) return <ApplicationDetail application={openApp} />;
    return <>{heading('Applications', `${data.applications.length} applications across seven stages.`, <Action href="#/jobs/new" primary><Plus size={16} />Add job</Action>)}<div className="list-toolbar board-toolbar"><label className="search-input"><Search size={15} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search role or company" aria-label="Search applications" /></label><Select label="Filter applications by stage" value={stageFilter} onChange={stageSelect}><option value="">All stages</option><StageOptions /></Select><Select label="Order applications" value={order} onChange={value => setOrder(value as 'newest' | 'oldest')}><option value="newest">Newest</option><option value="oldest">Oldest</option></Select></div>{gated('applications', <Panel id="applications-grouped" title="Applications"><GroupedApplicationList key={stageFilter || 'all'} data={data} applications={apps} update={update} initialStage={stageFilter || 'interview'} /></Panel>, 4)}</>;
  }
  function interviewsView() {
    const interviewApps = data.applications.filter(item => item.status === 'interview');
    if (id && subroute === 'practice') return <InterviewPractice application={openApp} />;
    return <>{heading('Interview prep', `${interviewApps.length} interview-stage applications are ready for manual preparation.`)}<div className="split-4-8"><Panel id="interview-applications" title="Interview applications"><div className="item-list item-list-selectable">{interviewApps.map(item => { const job = data.jobs.find(value => value.id === item.jobId)!; return <ListItem key={item.id} title={job.title} subtitle={job.company} trailing={<ArrowRight size={16} />} onClick={() => setSelectedInterview(item.id)} pressed={selectedInterview === item.id} label={`Prepare interview for ${job.title} at ${job.company}`} />; })}</div></Panel><InterviewSetup application={interviewApps.find(item => item.id === selectedInterview) || interviewApps[0]} /></div></>;
  }
  function settingsView() { return <>{heading('Settings', 'AI connections, data sharing, and local tool status.')}<div className="settings-grid"><div className="settings-notice" role="status"><CircleAlert size={18} aria-hidden="true" /><p>API keys stay in this browser&apos;s local storage and are never sent to or retained by the server.</p></div><ByokSettingsCard /><CodexRunnerCard /><Panel id="settings-status" className="settings-status" title="Local workspace status"><dl className="key-values"><div><dt>API provider</dt><dd>OpenAI BYOK available</dd></div><div><dt>CLI provider</dt><dd>Codex requires its separate restricted runner</dd></div><div><dt>AI features</dt><dd>Run only after you explicitly choose a provider and confirm the privacy disclosure.</dd></div></dl></Panel></div></>;
  }
  return <WorkspaceContext.Provider value={{ data, update, updateVersion, addVersion, heading }}><div className="lokr-app"><aside className="lokr-sidebar">{nav}</aside><div className="mobile-top"><Action onClick={() => setMenuOpen(true)} label="Open navigation"><Menu size={20} /></Action><span>{currentTitle}</span></div><main className="lokr-canvas">{view === 'dashboard' && dashboard()}{view === 'cv' && (id ? cvDetail() : cvManager())}{view === 'jobs' && (id && id !== 'new' ? jobDetail() : jobsView())}{view === 'applications' && applicationsView()}{view === 'interviews' && interviewsView()}{view === 'settings' && settingsView()}{view === 'missing' && <NotFound back="#/dashboard" />}</main>{notice && <div className="live-notice" role="status"><Check size={16} />{notice}</div>}<Sheet open={menuOpen} onOpenChange={setMenuOpen}><SheetContent className="mobile-sheet"><SheetHeader><SheetTitle>Personal workspace</SheetTitle></SheetHeader><div className="mobile-navigation">{nav}</div></SheetContent></Sheet><Dialog open={addOpen} onOpenChange={open => { if (!open) go('#/jobs'); }}><DialogContent><DialogHeader><DialogTitle>Add job</DialogTitle></DialogHeader><JobForm onSave={input => { update(addJob(storedData, input, now()), 'Job saved locally.'); go('#/jobs'); }} /></DialogContent></Dialog><Dialog open={uploadOpen} onOpenChange={open => { if (!open) go('#/cv'); }}><DialogContent><DialogHeader><DialogTitle>Upload CV</DialogTitle></DialogHeader><UploadForm onSave={async file => { const created = await createResume(file.name); const detail = await uploadVersion(created.id, file); const resume = apiResume(created, detail); update({ ...storedData, resumes: [...storedData.resumes, resume] }, 'CV uploaded.'); go(`#/cv/${resume.id}`); }} /></DialogContent></Dialog></div></WorkspaceContext.Provider>;
}

function Pipeline({ tally, selected, choose }: { tally: Record<Stage, number>; selected: string; choose: (value: string) => void }) { const ceiling = 4; return <div className="pipeline"><div className="chart-scale" aria-hidden="true">{[4, 3, 2, 1, 0].map(value => <span key={value} style={{ bottom: `${value / ceiling * 100}%` }}>{value}</span>)}</div><div className="stage-columns">{stages.map(([stage, label]) => <button key={stage} className={`stage-column ${selected === stage ? 'data-focus' : ''}`} onClick={() => choose(selected === stage ? '' : stage)} aria-pressed={selected === stage}><span className="bar-area"><svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y={100 - tally[stage] / ceiling * 100} width="10" height={tally[stage] / ceiling * 100} /></svg><b className="num">{tally[stage]}</b></span><span>{label}</span></button>)}</div></div>; }
function ApplicationRows({ data, applications, empty }: { data: WorkspaceData; applications: Application[]; empty: string }) { return applications.length ? <div className="item-list">{applications.map(app => { const job = data.jobs.find(item => item.id === app.jobId)!; const resume = data.resumes.find(item => item.id === app.resumeVersionId); return <ListItem href={`#/applications/${app.id}`} key={app.id} title={job.title} subtitle={job.company} meta={resume?.name || 'Not linked'} status={<span className="pill">{stageLabel(app.status)}</span>} detail={<><span>{date(app.updatedAt)}</span><small>{time(app.updatedAt)}</small></>} trailing={<ArrowRight size={16} />} label={`Open ${job.title} application`} />; })}</div> : <Empty>{empty}</Empty>; }
function GroupedApplicationList({ data, applications, update, initialStage }: { data: WorkspaceData; applications: Application[]; update: (data: WorkspaceData, message: string) => void; initialStage: string }) { const [expanded, setExpanded] = useState(initialStage); return <div className="grouped-applications" role="region" aria-label="Applications grouped by stage">{stages.map(([stage, label]) => { const items = applications.filter(item => item.status === stage); const open = expanded === stage; return <section className="application-group" key={stage} aria-labelledby={`group-${stage}`}><button className="application-group-toggle" id={`group-${stage}`} type="button" aria-expanded={open} aria-controls={`group-items-${stage}`} aria-label={`${open ? 'Collapse' : 'Expand'} ${label} applications, ${items.length} total`} onClick={() => setExpanded(open ? '' : stage)}><ChevronDown size={18} aria-hidden="true" /><span>{label}</span><span className="group-count num">{items.length}</span></button><div id={`group-items-${stage}`} hidden={!open}>{items.length ? <div className="grouped-application-cards">{items.map(app => { const job = data.jobs.find(item => item.id === app.jobId)!; const resume = data.resumes.find(item => item.id === app.resumeVersionId); return <article className="grouped-application-card" key={app.id}><a href={`#/applications/${app.id}`}><span className="identity"><b>{job.title}</b><small>{job.company}</small></span><span className="grouped-card-meta"><span className="pill">{stageLabel(app.status)}</span><small>{resume?.name || 'Not linked'}</small></span></a><Select className="grouped-stage-select" label={`Change stage for ${job.title}`} value={app.status} onChange={value => update(updateStage(data, app.id, value as Stage, now()), 'Application stage saved locally.')}><StageOptions /></Select></article>; })}</div> : <p className="zero-state">No applications in this stage.</p>}</div></section>; })}</div>; }
function InlineMarkdown({ text }: { text: string }) {
  const unescape = (value: string) => value.replace(/\\([\\`*_{}\[\]<>#|~])/g, '$1');
  return <>{text.split(/(\\[\\`*_{}\[\]<>#|~]|\*\*\*(?:\\.|[^*\\\n])+\*\*\*|\*\*(?:\\.|[^*\\\n])+\*\*|__(?:\\.|[^_\\\n])+__|\*(?:\\.|[^*\\\n])+\*|_(?:\\.|[^_\\\n])+_|`[^`\n]+`)/g).map((part, index) => {
    if (part.startsWith('\\')) return unescape(part);
    if (part.startsWith('***') && part.endsWith('***')) return <strong key={index}><em>{unescape(part.slice(3, -3))}</em></strong>;
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) return <strong key={index}>{unescape(part.slice(2, -2))}</strong>;
    if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) return <em key={index}>{unescape(part.slice(1, -1))}</em>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    return part;
  })}</>;
}
function MarkdownPreview({ text, label = 'CV live preview' }: { text: string; label?: string }) {
  const lines = text.split(/\r?\n/); const blocks: ReactNode[] = []; let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) { const Tag = (`h${heading[1].length}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'); blocks.push(<Tag key={index}><InlineMarkdown text={heading[2]} /></Tag>); index += 1; continue; }
    const list = /^\s*(?:([-*+•●])|(\d+)[.)])\s+/.exec(line);
    if (list) {
      const ordered = !!list[2]; const items: string[] = [];
      while (index < lines.length) {
        const item = /^\s*(?:([-*+•●])|(\d+)[.)])\s+/.exec(lines[index]);
        if (!item || !!item[2] !== ordered) break;
        items.push(lines[index].slice(item[0].length)); index += 1;
      }
      const children = items.map((item, itemIndex) => <li key={itemIndex}><InlineMarkdown text={item} /></li>);
      blocks.push(ordered ? <ol key={index} start={Number(list[2])}>{children}</ol> : <ul key={index}>{children}</ul>); continue;
    }
    const paragraph: string[] = []; while (index < lines.length && lines[index].trim() && !/^(#{1,6})\s+/.test(lines[index]) && !/^\s*(?:[-*+•●]|\d+[.)])\s+/.test(lines[index])) { paragraph.push(lines[index]); index += 1; } blocks.push(<p key={index} style={{ whiteSpace: 'pre-line' }}><InlineMarkdown text={paragraph.join('\n')} /></p>);
  }
  return <article className="markdown-preview" aria-label={label}>{blocks.length ? blocks : <p className="muted">No extracted text to preview.</p>}</article>;
}
function DocumentEditor({ doc }: { doc: Resume }) {
  const [uploadCount, setUploadCount] = useState(0);
  const workspace = useWorkspace(); const [text, setText] = useState(doc.text); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [enrichmentJob, setEnrichmentJob] = useState<CvEnrichmentJobResponse | null>(null); const [enrichmentError, setEnrichmentError] = useState(''); const [enrichmentBusy, setEnrichmentBusy] = useState(false); const dirty = text !== doc.text;
  const previousServerText = useRef(doc.text);
  useEffect(() => {
    const previous = previousServerText.current;
    previousServerText.current = doc.text;
    setText(current => current === previous ? doc.text : current);
  }, [doc.text]);
  const [candidate, setCandidate] = useState<ResumeVersionDetail | null>(null);
  const [candidateBase, setCandidateBase] = useState<{ text: string; revision: string } | null>(null);
  const [candidateBusy, setCandidateBusy] = useState(false);
  const [candidateError, setCandidateError] = useState('');
  const [candidatePoll, setCandidatePoll] = useState(0);
  const candidateGeneration = useRef(0);
  const latestDraft = useRef({ text, revision: doc.revision });
  latestDraft.current = { text, revision: doc.revision };
  useEffect(() => () => { candidateGeneration.current += 1; }, []);
  const cancelCandidate = () => {
    candidateGeneration.current += 1;
    setCandidate(null); setCandidateBase(null); setCandidateBusy(false); setCandidateError('');
  };
  const reprocess = async () => {
    if (!doc.resumeId || !doc.versionId || !doc.revision || candidateBusy || candidate) return;
    const generation = ++candidateGeneration.current;
    const base = { text, revision: doc.revision };
    setCandidateBase(base); setCandidateBusy(true); setCandidateError('');
    try {
      const response = await fetch(`/api/v1/resumes/${encodeURIComponent(doc.resumeId)}/versions/${encodeURIComponent(doc.versionId)}/reprocess`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: base.revision }),
      });
      if (!response.ok) throw new Error();
      const detail: ResumeVersionDetail = await response.json();
      if (generation !== candidateGeneration.current) return;
      workspace.addVersion(doc, detail);
      setCandidate(detail);
    } catch {
      if (generation === candidateGeneration.current) { setCandidateBase(null); setCandidateError('Could not start reprocessing. The source may have changed; refresh and try again.'); }
    } finally {
      if (generation === candidateGeneration.current) setCandidateBusy(false);
    }
  };
  const applyCandidate = async () => {
    if (!candidate || !candidateBase || !doc.resumeId || !doc.versionId || candidateBusy || busy || candidateBase.text !== text || candidateBase.revision !== doc.revision) return;
    const generation = candidateGeneration.current;
    setCandidateBusy(true); setCandidateError('');
    try {
      const source = await getVersion(doc.resumeId, doc.versionId);
      if (generation !== candidateGeneration.current) return;
      if (source.content?.revision !== candidateBase.revision || latestDraft.current.revision !== candidateBase.revision || latestDraft.current.text !== candidateBase.text) {
        setCandidateError('The draft or saved version changed since reprocessing started. Reject this candidate and start again.');
        return;
      }
      setText(candidate.content?.parsedText ?? '');
      cancelCandidate();
    } catch {
      if (generation === candidateGeneration.current) setCandidateError('Could not verify the source version. Try again.');
    } finally {
      if (generation === candidateGeneration.current) setCandidateBusy(false);
    }
  };
  useEffect(() => {
    if (!candidate || !doc.resumeId || (candidate.extractionStatus !== 'queued' && candidate.extractionStatus !== 'processing')) return;
    let active = true;
    let timer: number;
    const generation = candidateGeneration.current;
    const deadline = Date.now() + 60_000;
    const poll = async () => {
      try {
        const detail = await getVersion(doc.resumeId!, candidate.id);
        if (!active || generation !== candidateGeneration.current) return;
        setCandidate(detail); workspace.updateVersion(detail); setCandidateError('');
        if (detail.extractionStatus === 'queued' || detail.extractionStatus === 'processing') {
          if (Date.now() >= deadline) setCandidateError('Automatic updates stopped. Refresh candidate status to try again.');
          else timer = window.setTimeout(poll, 1000);
        }
      } catch {
        if (active && generation === candidateGeneration.current) setCandidateError('Could not refresh candidate status. Try again.');
      }
    };
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [candidate?.id, candidatePoll, doc.resumeId]);
  const [pollCycle, setPollCycle] = useState(0);
  const [pollStopped, setPollStopped] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const pollGeneration = useRef(0);
  const pendingExtraction = doc.extractionStatus === 'queued' || doc.extractionStatus === 'processing';
  useEffect(() => {
    if (!doc.resumeId || !doc.versionId || !pendingExtraction) return;
    let active = true;
    const generation = pollGeneration.current;
    let timer: number;
    const deadline = Date.now() + 60_000;
    setPollStopped(false);
    const poll = async () => {
      try {
        const detail = await getVersion(doc.resumeId!, doc.versionId!);
        if (!active || generation !== pollGeneration.current) return;
        workspace.updateVersion(detail);
        setStatusError('');
        if (detail.extractionStatus !== 'queued' && detail.extractionStatus !== 'processing') return;
        if (Date.now() >= deadline) { setPollStopped(true); return; }
        timer = window.setTimeout(poll, 1000);
      } catch {
        if (active && generation === pollGeneration.current) { setStatusError('Could not refresh extraction status.'); setPollStopped(true); }
      }
    };
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [doc.resumeId, doc.versionId, pendingExtraction, pollCycle]);
  const refreshExtraction = async (retry: boolean) => {
    if (!doc.resumeId || !doc.versionId || statusBusy) return;
    pollGeneration.current += 1;
    setStatusBusy(true); setStatusError('');
    try {
      const detail = retry ? await retryExtraction(doc.resumeId, doc.versionId) : await getVersion(doc.resumeId, doc.versionId);
      workspace.updateVersion(detail);
      setPollCycle(value => value + 1);
    } catch {
      setStatusError(retry ? 'Retry is not available. The retry limit may have been reached.' : 'Could not refresh extraction status.');
      if (pendingExtraction) setPollStopped(true);
    } finally { setStatusBusy(false); }
  };
  const [localManifest, setLocalManifest] = useState<LocalImportManifestResponse | null>(null);
  const [localArtifact, setLocalArtifact] = useState<LocalImportArtifactResponse | null>(null);
  const [localResult, setLocalResult] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [artifacts, setArtifacts] = useState<CvEnrichmentArtifactResponse[]>([]);
  const [artifactsLoaded, setArtifactsLoaded] = useState(false);
  const [artifactError, setArtifactError] = useState('');
  const [reviewingArtifactId, setReviewingArtifactId] = useState<string | null>(null);
  const reviewLabel = dirty ? 'Unsaved changes · Needs review' : doc.reviewState === 'reviewed' ? 'Reviewed' : doc.reviewState === 'unparsed' ? 'Text not extracted' : 'Needs review';
  useEffect(() => {
    if (!doc.apiBacked || !doc.resumeId || !doc.versionId) return;
    let active = true;
    void (async () => {
      try {
        const result = await listCvEnrichmentArtifacts(doc.resumeId!, doc.versionId!);
        if (active) setArtifacts(result);
      } catch (reason) {
        if (active) setArtifactError(reason instanceof Error ? reason.message : 'Imported suggestions could not be loaded.');
      } finally {
        if (active) setArtifactsLoaded(true);
      }
    })();
    return () => { active = false; };
  }, [doc.apiBacked, doc.resumeId, doc.versionId]);
  const replaceVersion = (detail: ResumeVersionDetail, message: string) => {
    const updated: Resume = { ...doc, versionId: detail.id, revision: detail.content?.revision, reviewState: reviewState(detail), extractionStatus: detail.extractionStatus, extractionFailureCategory: detail.extractionFailureCategory, text: detail.content?.editedText ?? detail.content?.parsedText ?? '', createdAt: detail.createdAt };
    workspace.update({ ...workspace.data, resumes: workspace.data.resumes.map(item => item.id === doc.id ? updated : item), drafts: workspace.data.drafts.map(item => item.id === doc.id ? updated : item) }, message);
  };
  const save = async () => { if (busy || !dirty) return; setBusy(true); setError(''); try { if (doc.apiBacked && doc.resumeId && doc.versionId && doc.revision) replaceVersion(await saveVersionContent(doc.resumeId, doc.versionId, text, doc.revision), 'CV changes saved. Review is required again.'); else workspace.update({ ...workspace.data, resumes: workspace.data.resumes.map(item => item.id === doc.id ? { ...item, text, reviewState: item.reviewState === 'reviewed' ? 'pending' : item.reviewState } : item), drafts: workspace.data.drafts.map(item => item.id === doc.id ? { ...item, text, reviewState: item.reviewState === 'reviewed' ? 'pending' : item.reviewState } : item) }, 'CV changes saved locally.'); } catch (reason) { setError(reason instanceof Error ? reason.message : 'CV changes could not be saved.'); } finally { setBusy(false); } };
  const review = async () => { if (busy || doc.reviewState !== 'pending') return; setBusy(true); setError(''); try { if (doc.apiBacked && doc.resumeId && doc.versionId && doc.revision) replaceVersion(await reviewVersion(doc.resumeId, doc.versionId, doc.revision), 'Document marked as reviewed.'); else workspace.update(reviewDocument(workspace.data, doc.id, now()), 'Document marked as reviewed.'); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Document could not be reviewed.'); } finally { setBusy(false); } };
  const preview = () => document.getElementById('cv-preview')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  const createEnrichment = async () => {
    if (!doc.apiBacked || !doc.resumeId || !doc.versionId || !doc.revision || doc.reviewState !== 'reviewed' || enrichmentBusy) return;
    setEnrichmentBusy(true); setEnrichmentError('');
    try {
      setEnrichmentJob(await createCvEnrichmentJob({ resumeId: doc.resumeId, resumeVersionId: doc.versionId, revision: doc.revision, consent: { provider: 'openai', dataLeavesMachine: true } }));
    } catch (reason) {
      setEnrichmentError(reason instanceof Error ? reason.message : 'CV enrichment could not be requested.');
    } finally {
      setEnrichmentBusy(false);
    }
  };
  const cancelEnrichment = async () => {
    if (!enrichmentJob || enrichmentJob.status !== 'pending' || enrichmentBusy) return;
    setEnrichmentBusy(true); setEnrichmentError('');
    try {
      setEnrichmentJob(await cancelCvEnrichmentJob(enrichmentJob.id));
    } catch (reason) {
      setEnrichmentError(reason instanceof Error ? reason.message : 'CV enrichment could not be cancelled.');
    } finally {
      setEnrichmentBusy(false);
    }
  };
  const issueLocalManifest = async () => {
    if (!doc.apiBacked || !doc.resumeId || !doc.versionId || !doc.revision || doc.reviewState !== 'reviewed' || dirty || localBusy) return;
    setLocalBusy(true); setLocalError('');
    try {
      setLocalArtifact(null);
      setLocalManifest(await createLocalImportManifest({ resumeId: doc.resumeId, resumeVersionId: doc.versionId, revision: doc.revision }));
    } catch (reason) {
      setLocalError(reason instanceof Error ? reason.message : 'Local import manifest could not be issued.');
    } finally {
      setLocalBusy(false);
    }
  };
  const copyLocalManifest = async () => {
    if (!localManifest) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(localManifest, null, 2));
      workspace.update(workspace.data, 'Local import manifest copied to the clipboard.');
    } catch {
      setLocalError('Copy was unavailable in this browser. Download the manifest instead.');
    }
  };
  const copyLocalCliInstructions = async () => {
    if (!localManifest) return;
    try {
      await navigator.clipboard.writeText(createLocalCliTemplate(localManifest).instructions);
      workspace.update(workspace.data, 'Fixed local CLI instructions copied to the clipboard.');
    } catch {
      setLocalError('Copy was unavailable in this browser. Download the manifest instead.');
    }
  };
  const downloadLocalManifest = () => {
    if (!localManifest) return;
    const blob = new Blob([JSON.stringify(localManifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lokr-local-import-${localManifest.jobId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const importLocalResult = async () => {
    if (!localResult.trim() || localBusy) return;
    setLocalBusy(true); setLocalError('');
    try {
      const parsed: unknown = JSON.parse(localResult);
      setLocalArtifact(await importLocalOutput(parsed as never));
      setArtifacts(await listCvEnrichmentArtifacts(doc.resumeId!, doc.versionId!));
      setArtifactsLoaded(true);
      setLocalManifest(null);
      setLocalResult('');
    } catch (reason) {
      setLocalError(reason instanceof Error ? reason.message : 'The local CLI result could not be imported.');
    } finally {
      setLocalBusy(false);
    }
  };
  const reviewArtifact = async (artifact: CvEnrichmentArtifactResponse, action: 'accept' | 'reject') => {
    if (!doc.resumeId || !doc.versionId || reviewingArtifactId) return;
    setReviewingArtifactId(artifact.id);
    setArtifactError('');
    try {
      const result = await reviewCvEnrichmentArtifact(doc.resumeId, doc.versionId, artifact.id, action);
      setArtifacts(current => current.map(item => item.id === result.id ? { ...item, reviewStatus: result.reviewStatus, reviewedAt: result.reviewedAt } : item));
      workspace.update(workspace.data, `Imported suggestion ${action === 'accept' ? 'accepted' : 'rejected'} for review. The CV source was not changed.`);
    } catch (reason) {
      setArtifactError(reason instanceof Error ? reason.message : 'Imported suggestion could not be reviewed.');
    } finally {
      setReviewingArtifactId(null);
    }
  };
  return <>{workspace.heading('CV editor', `${doc.name} · ${reviewLabel}. Edit the extracted source text with a live preview.`, <><Action href="#/cv/upload" secondary><Upload size={16} />Upload CV</Action><Action onClick={preview} secondary>Preview</Action><Action onClick={() => void save()} primary disabled={!dirty || busy}>Save</Action><Action href="#/cv" secondary><ArrowLeft size={16} />Back to CVs</Action></>)}
    {doc.apiBacked && doc.resumeId && <Panel id="cv-versions" title="CV versions"><p className="muted">Select a version to view or edit it. Uploading another file adds a version to this CV.</p><div className="item-list">{workspace.data.resumes.filter(item => item.resumeId === doc.resumeId).map(item => <ListItem key={item.id} title={item.id === doc.id ? 'Current version' : 'Other version'} subtitle={`${date(item.createdAt)} ${time(item.createdAt)} · ${item.versionId}`} status={<span className="pill">{item.extractionStatus === 'queued' ? 'Queued' : item.extractionStatus === 'processing' ? 'Processing' : item.extractionStatus === 'failed' ? 'Failed' : item.reviewState === 'reviewed' ? 'Reviewed' : 'Needs review'}</span>} pressed={item.id === doc.id} onClick={() => { if (item.id !== doc.id && (!dirty || window.confirm('Discard unsaved changes and switch versions?'))) go(`#/cv/${item.id}`); }} label={`Open version ${item.versionId}`} />)}</div><h3>Upload a new version</h3>{uploadCount > 0 && <p role="status">Version uploaded. Select it above to view its extraction status.</p>}<UploadForm key={uploadCount} onSave={async file => { const detail = await uploadVersion(doc.resumeId!, file); workspace.addVersion(doc, detail); setUploadCount(count => count + 1); }} /></Panel>}
    {doc.extractionStatus && <section aria-label="Extraction status"><p role="status">Extraction status: {doc.extractionStatus === 'queued' ? 'Queued' : doc.extractionStatus === 'processing' ? 'Processing' : doc.extractionStatus === 'ready' ? 'Ready' : 'Failed'}</p>{doc.extractionStatus === 'failed' && <p>{doc.extractionFailureCategory === 'unsupported_document' ? 'This document is not supported.' : doc.extractionFailureCategory === 'unreadable_document' ? 'This document could not be read. Try another file.' : 'Extraction is temporarily unavailable.'}</p>}{pollStopped && pendingExtraction && <p>Automatic status updates stopped. Refresh to check again.</p>}{statusError && <p className="form-error" role="alert">{statusError}</p>}<div className="form-actions"><Action secondary disabled={statusBusy} onClick={() => void refreshExtraction(false)}>Refresh status</Action>{doc.extractionStatus === 'failed' && doc.extractionFailureCategory === 'processing_unavailable' && <Action secondary disabled={statusBusy} onClick={() => void refreshExtraction(true)}>Retry extraction</Action>}</div></section>}
    {doc.apiBacked && (candidateBusy || candidate) && <p className="muted">Cancel or reject closes this preview only; a separate candidate may still finish processing and remain in version history.</p>}
    {doc.apiBacked && doc.resumeId && doc.versionId && doc.revision && <Panel id="cv-reprocess" title="Reprocess original file"><p className="muted">Extract the original file again locally as a separate version. Your current draft and saved version are unchanged unless you explicitly apply and save the result.</p>{!candidate && !candidateBusy && <Action secondary onClick={() => void reprocess()}>Reprocess original file</Action>}{candidateBusy && !candidate && <p role="status">Starting reprocessing…</p>}{candidate && <><p role="status">Candidate status: {candidate.extractionStatus === 'queued' ? 'Queued' : candidate.extractionStatus === 'processing' ? 'Processing' : candidate.extractionStatus === 'ready' ? 'Ready' : 'Failed'}</p>{candidate.extractionStatus === 'failed' && <p>Candidate extraction failed. Your source and draft are unchanged.</p>}{candidate.extractionStatus === 'ready' && <><p>Review this candidate before replacing the editor contents. Applying does not save it.</p><MarkdownPreview text={candidate.content?.parsedText ?? ''} label="Reprocessing candidate preview" />{candidateBase && (candidateBase.text !== text || candidateBase.revision !== doc.revision) && <p role="alert">The draft or saved version changed since reprocessing started. Reject this candidate and start again to protect your changes.</p>}</>}<div className="form-actions">{candidate.extractionStatus === 'ready' && <Action primary disabled={!candidateBase || candidateBase.text !== text || candidateBase.revision !== doc.revision || busy || candidateBusy} onClick={() => void applyCandidate()}>{candidateBusy ? 'Checking source…' : 'Apply to editor'}</Action>}{candidateError && (candidate.extractionStatus === 'queued' || candidate.extractionStatus === 'processing') && <Action secondary onClick={() => setCandidatePoll(value => value + 1)}>Refresh candidate status</Action>}<Action secondary onClick={cancelCandidate}>Reject candidate</Action></div></>}{candidateBusy && !candidate && <Action secondary onClick={cancelCandidate}>Cancel</Action>}{candidateError && <p className="form-error" role="alert">{candidateError}</p>}</Panel>}
    <div className="cv-detail-layout cv-file-layout"><Panel id="cv-editor" title="CV source" className="cv-editor-panel"><div className="cv-source-meta"><span>Markdown editor</span><span>{text.length.toLocaleString()} characters</span></div><label className="sr-only" htmlFor="cv-source">CV source (Markdown)</label><textarea id="cv-source" className="cv-source-editor" value={text} onChange={event => setText(event.target.value)} aria-describedby="cv-editor-guidance" spellCheck="false" disabled={doc.reviewState === 'unparsed'} /><p id="cv-editor-guidance" className="muted">Use headings, bold text, and bullet lists to make the source easier to review. The original uploaded file is unchanged.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="form-actions"><Action onClick={() => void save()} primary disabled={!dirty || busy || doc.reviewState === 'unparsed'}>{busy ? 'Saving' : 'Save changes'}</Action>{doc.reviewState === 'pending' && <Action secondary disabled={dirty || busy} onClick={() => void review()}>Mark as reviewed</Action>}</div></Panel><Panel id="cv-preview" title="Live preview" className="cv-preview-panel"><div className="cv-preview-meta"><span className={`pill ${doc.reviewState === 'reviewed' ? 'pill-positive' : 'pill-warning'}`}>{reviewLabel}</span><span className="meta">{dirty ? 'Unsaved changes' : doc.apiBacked ? 'Saved to resume service' : 'Saved locally'}</span></div><MarkdownPreview text={text} /><p className="muted">Preview uses the current CV source. Export becomes available after review.</p></Panel><Panel id="cv-enrichment" title="CV enrichment"><p className="muted">When requested, your reviewed CV text is sent to OpenAI. This data leaves your machine under OpenAI&apos;s terms. No API key or CLI is used or exposed by this action.</p>{doc.reviewState !== 'reviewed' && <p className="muted">Mark this CV version as reviewed before requesting enrichment.</p>}{enrichmentJob?.status === 'pending' && <p className="muted" role="status">Enrichment request is pending. You can cancel it before processing begins.</p>}{enrichmentJob?.status === 'cancelled' && <p className="muted" role="status">Enrichment request was cancelled.</p>}{enrichmentError && <p className="form-error" role="alert">{enrichmentError}</p>}<div className="form-actions">{!enrichmentJob && <Action primary onClick={() => void createEnrichment()} disabled={doc.reviewState !== 'reviewed' || !doc.apiBacked || dirty || enrichmentBusy}>{enrichmentBusy ? 'Requesting' : 'Request enrichment'}</Action>}{enrichmentJob?.status === 'pending' && <Action secondary onClick={() => void cancelEnrichment()} disabled={enrichmentBusy}>{enrichmentBusy ? 'Cancelling' : 'Cancel request'}</Action>}</div></Panel><Panel id="cv-local-import" title="Local CLI import"><p className="muted">Issue a short-lived manifest for this reviewed CV, then use your local CLI independently. The manifest contains no CV text, paths, or secrets. Paste only its validated JSON result here; imported suggestions always need review.</p>{!localManifest && !localArtifact && <div className="form-actions"><Action primary onClick={() => void issueLocalManifest()} disabled={doc.reviewState !== 'reviewed' || !doc.apiBacked || dirty || localBusy}>{localBusy ? 'Issuing manifest' : 'Issue local-import manifest'}</Action></div>}{localManifest && <><p className="muted" role="status">Manifest issued. It expires {new Date(localManifest.expiresAt).toLocaleTimeString()}. It can be imported once.</p><p className="muted">Pinned provider: Codex. The disclosed command uses fixed argv only: <code>{createLocalCliTemplate(localManifest).command}</code>. It does not run from Lokr and accepts no secrets, paths, prompts, or shell interpolation.</p><div className="form-actions"><Action onClick={() => void copyLocalManifest()}><Clipboard size={16} />Copy manifest</Action><Action onClick={() => void copyLocalCliInstructions()}><Clipboard size={16} />Copy CLI instructions</Action><Action secondary onClick={downloadLocalManifest}><Download size={16} />Download manifest</Action></div><label className="form-field">Validated local CLI JSON result<textarea value={localResult} onChange={event => setLocalResult(event.target.value)} placeholder="Paste the local CLI JSON result" spellCheck="false" /></label><Action primary onClick={() => void importLocalResult()} disabled={!localResult.trim() || localBusy}>{localBusy ? 'Importing result' : 'Import local result'}</Action></>}{localArtifact && <Alert className="status-alert"><CircleAlert size={16} aria-hidden="true" /><AlertDescription>Local artifact imported {date(localArtifact.importedAt)}. Status: <strong>Needs review</strong>. No suggestion has been applied to this CV.</AlertDescription></Alert>}{localError && <p className="form-error" role="alert">{localError}</p>}</Panel><Panel id="cv-imported-suggestions" title="Imported suggestions">{!artifactsLoaded && <p className="muted" role="status">Loading imported suggestions.</p>}{artifactError && <p className="form-error" role="alert">{artifactError}</p>}{artifactsLoaded && !artifacts.length && <p className="muted">No local CLI suggestions have been imported for this CV version.</p>}{artifacts.map(artifact => <article className="imported-artifact" key={artifact.id}><div className="imported-artifact-meta"><span className={`pill ${artifact.reviewStatus === 'reviewed' ? 'pill-positive' : 'pill-warning'}`}>{artifact.reviewStatus === 'reviewed' ? 'Reviewed' : 'Needs review'}</span><span className="meta">Imported {date(artifact.importedAt)} · {artifact.provenance.provider}{artifact.provenance.model ? ` · ${artifact.provenance.model}` : ''}{artifact.provenance.cliVersion ? ` · CLI ${artifact.provenance.cliVersion}` : ''}</span></div><p className="preview-copy">{artifact.summary}</p><p className="muted">Provenance: local import. This artifact is tied to revision {artifact.revision}; it does not modify parsed text, edited text, or the original upload.</p><div className="imported-suggestions">{artifact.suggestions.map((suggestion, index) => <div className="imported-suggestion" key={`${artifact.id}-${index}`}><p><strong>Source:</strong> {suggestion.sourceText}</p><p><strong>Suggestion:</strong> {suggestion.text}</p>{artifact.reviewStatus === 'needs_review' && <div className="suggestion-actions"><Action onClick={() => void reviewArtifact(artifact, 'accept')} disabled={reviewingArtifactId !== null}><Check size={15} />Accept</Action><Action onClick={() => void reviewArtifact(artifact, 'reject')} disabled={reviewingArtifactId !== null}><X size={15} />Reject</Action></div>}</div>)}</div></article>)}</Panel></div></>;
}
function ResumeTemplatePreview({ markdown }: { markdown: string }) {
  return <div className="resume-template-preview" dangerouslySetInnerHTML={{ __html: renderResumeTemplate(toResumeTemplateData(markdown)) }} />;
}
function ApplicationFlow({ job, application, step, fixture, gated }: { job: Job; application: Application; step: string; fixture: string; gated: (block: string, content: ReactNode, rows?: number) => ReactNode }) {
  const workspace = useWorkspace();
  const [baseCv, setBaseCv] = useState(application.resumeVersionId || workspace.data.resumes[0]?.id || '');
  const [strategy, setStrategy] = useState('balanced');
  const [emphasis, setEmphasis] = useState<string[]>(['Systems', 'APIs', 'Reliability']);
  const [review, setReview] = useState<Record<string, 'accepted' | 'rejected' | 'pending'>>({ summary: 'accepted', fastapi: 'rejected', impact: 'accepted' });
  const [letter, setLetter] = useState(`Dear Hiring Manager,\n\nI am writing to express interest in the ${job.title} role at ${job.company}. My experience should be reviewed against the selected CV before any application materials are finalized.\n\nI am interested in the opportunity to contribute to reliable, well-integrated systems. I would welcome the chance to discuss the role and the evidence in my CV.\n\nSincerely,\n[Your name]`);
  const [tone, setTone] = useState('Professional');
  const [length, setLength] = useState('Medium, 3–4 paragraphs');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const selectedCv = workspace.data.resumes.find(item => item.id === baseCv);
  const base = `#/applications/${application.id}/flow`;
  const steps = [
    ['analysis', '1. Job analysis'], ['cv', '2. Tailor CV'], ['review', '3. Review CV'], ['letter', '4. Cover letter'],
  ] as const;
  const toggle = (value: string) => setEmphasis(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value]);
  const copyLetter = async () => { try { await navigator.clipboard.writeText(letter); workspace.update(workspace.data, 'Cover letter copied to the clipboard.'); } catch { workspace.update(workspace.data, 'Copy was unavailable in this browser. Select the letter text and copy it manually.'); } };
  const updateReview = (id: string, value: 'accepted' | 'rejected') => setReview(current => ({ ...current, [id]: value }));
  const approvedForExport = selectedCv?.reviewState === 'reviewed' && Object.values(review).every(value => value !== 'pending');
  const exportPdf = async () => {
    if (!selectedCv || !approvedForExport || exporting) return;
    setExporting(true); setExportError('');
    try {
      const response = await fetch('/api/resume-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markdown: selectedCv.text, filename: selectedCv.name }) });
      if (!response.ok) {
        const result: { detail?: unknown } | null = await response.json().catch(() => null);
        const message = typeof result?.detail === 'string' ? result.detail : 'PDF export could not be completed.';
        throw new Error(message);
      }
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${selectedCv.name.replace(/\.[^.]+$/, '') || 'tailored-cv'}.pdf`; link.click(); URL.revokeObjectURL(url);
      workspace.update(workspace.data, `Exported CV version ${selectedCv.id} as PDF.`);
    } catch (error) { setExportError(error instanceof Error ? error.message : 'PDF export could not be completed.'); }
    finally { setExporting(false); }
  };
  const nav = <nav className="flow-steps" aria-label="Application preparation steps">{steps.map(([key, label]) => <a key={key} href={`${base}${key === 'analysis' ? '' : `/${key}`}`} aria-current={step === key ? 'step' : undefined}>{label}</a>)}</nav>;
  const open = (next: string) => go(`${base}/${next}`);
  const safeNote = <p className="flow-safety"><CircleAlert size={16} aria-hidden="true" />Sample UI only. AI is not configured and no CV or job content is sent anywhere.</p>;
  const empty = !workspace.data.resumes.length || !job.description.trim();

  if (fixture === 'empty' || empty) return <>{workspace.heading('Application preparation', 'Complete the job description and select a reviewed CV before preparing this application.', <Action href={`#/applications/${application.id}`} secondary><ArrowLeft size={16} />Back to application</Action>)}{nav}<Panel id="flow-empty" title="Preparation is not ready"><Empty>{!workspace.data.resumes.length ? 'Add a CV to begin this application flow.' : 'Add the job description to begin this application flow.'}</Empty></Panel></>;
  if (step === 'cv') return <>{workspace.heading('Generate tailored CV', `Choose a reviewed source CV and tailoring preferences for ${job.company}.`, <Action href={base} secondary><ArrowLeft size={16} />Job analysis</Action>)}{nav}{safeNote}{gated('tailored-cv', <div className="flow-form-grid"><Panel id="flow-source" title="Source and target"><label className="form-field">Base CV<Select label="Base CV" value={baseCv} onChange={setBaseCv}>{workspace.data.resumes.map(cv => <option value={cv.id} key={cv.id}>{cv.name} · {cv.reviewState}</option>)}</Select></label><dl className="key-values"><div><dt>Target job</dt><dd>{job.title} · {job.company}</dd></div><div><dt>CV status</dt><dd>{selectedCv?.reviewState === 'reviewed' ? 'Reviewed' : 'Needs review'}</dd></div></dl></Panel><Panel id="flow-strategy" title="Tailoring strategy"><fieldset className="choice-list"><legend>Tailoring mode</legend>{[['balanced', 'Balanced, preserve evidence and relevance'], ['concise', 'Concise, keep only the strongest evidence'], ['keywords', 'Keyword-led, flag unsupported coverage']].map(([value, label]) => <label key={value}><input type="radio" name="strategy" checked={strategy === value} onChange={() => setStrategy(value)} />{label}</label>)}</fieldset><fieldset className="choice-list"><legend>Emphasis, select up to three</legend>{['Systems', 'APIs', 'Reliability', 'Automation', 'Collaboration'].map(item => <label key={item}><input type="checkbox" checked={emphasis.includes(item)} disabled={!emphasis.includes(item) && emphasis.length >= 3} onChange={() => toggle(item)} />{item}</label>)}</fieldset></Panel><Panel id="flow-controls" title="Fact-safety controls"><ul className="check-list"><li><CheckCircle2 size={16} />Use only evidence from the selected CV</li><li><CheckCircle2 size={16} />Flag unverified claims for review</li><li><CheckCircle2 size={16} />Require manual approval before export</li></ul><p className="muted">A real provider must be selected and disclosed before this action can generate content.</p></Panel><div className="flow-footer-actions"><Action href={base} secondary>Cancel</Action><Action primary onClick={() => { workspace.update(workspace.data, 'Sample tailoring preferences saved locally.'); open('review'); }} disabled={selectedCv?.reviewState === 'unparsed'}><WandSparkles size={16} />Prepare CV review <ArrowRight size={16} /></Action></div></div>, 4)}</>;
  if (step === 'review') return <>{workspace.heading('Review tailored CV', 'Accept, reject, or edit each suggestion before exporting. This demo uses local review guidance and does not verify review state on the server.', <Action href={`${base}/cv`} secondary><ArrowLeft size={16} />Tailor CV</Action>)}{nav}{safeNote}{gated('cv-review', <div className="review-layout"><Panel id="flow-changes" title="Review changes"><div className="review-section-tabs" role="tablist"><button role="tab" aria-selected="true">Summary</button><button role="tab" aria-selected="false">Experience</button><button role="tab" aria-selected="false">Skills</button></div>{[['summary', 'Clarify scope in the professional summary', 'Rewrites the sample summary for a systems-focused role.'], ['fastapi', 'Add FastAPI experience', 'No evidence exists in the selected source CV.'], ['impact', 'Bring reliability work forward', 'Reorders existing source evidence only.']].map(([id, title, description]) => <article className={`suggestion-card ${review[id]}`} key={id}><div><span className="pill">{review[id] === 'accepted' ? 'Accepted' : review[id] === 'rejected' ? 'Dropped' : 'Needs review'}</span><h3>{title}</h3><p>{description}</p></div><div className="suggestion-actions"><Action onClick={() => updateReview(id, 'accepted')} disabled={review[id] === 'accepted'}><Check size={15} />Accept</Action><Action onClick={() => updateReview(id, 'rejected')} disabled={review[id] === 'rejected'}><X size={15} />Reject</Action><Action onClick={() => workspace.update(workspace.data, 'Suggestion opened for manual editing in this sample UI.')}>Edit</Action></div></article>)}</Panel><Panel id="flow-preview" title="Live CV preview" className="flow-preview"><ResumeTemplatePreview markdown={selectedCv?.text || ''} /></Panel><Panel id="flow-export" title="Export"><p className="muted">US Letter · ATS-friendly · {selectedCv ? `Version ${selectedCv.id}` : 'No CV selected'}</p><ul className="check-list compact"><li><CheckCircle2 size={16} />{selectedCv?.reviewState === 'reviewed' ? 'Content reviewed' : 'CV version still needs review'}</li><li><CheckCircle2 size={16} />No unreviewed suggestions</li></ul>{exportError && <p className="form-error" role="alert">{exportError}</p>}<Action primary onClick={exportPdf} disabled={!approvedForExport || exporting}><Download size={16} />{exporting ? 'Exporting PDF' : 'Export PDF'}</Action>{!approvedForExport && <p className="muted">Mark the selected CV version as reviewed before exporting.</p>}</Panel></div>, 4)}</>;
  if (step === 'letter') return <>{workspace.heading('Generate tailored cover letter', `Write and refine an editable letter for ${job.company}.`, <Action href={`${base}/review`} secondary><ArrowLeft size={16} />Review CV</Action>)}{nav}{safeNote}{gated('cover-letter', <div className="letter-layout"><Panel id="flow-letter-settings" title="Letter settings"><div className="letter-controls"><label className="form-field">Tone<Select label="Cover letter tone" value={tone} onChange={setTone}><option>Professional</option><option>Direct</option><option>Warm</option></Select></label><label className="form-field">Length<Select label="Cover letter length" value={length} onChange={setLength}><option>Short, 2 paragraphs</option><option>Medium, 3–4 paragraphs</option><option>Detailed, 5 paragraphs</option></Select></label></div><label className="form-field">Optional context<input aria-label="Optional context" placeholder="Availability, motivation, or hiring context" /></label><Action primary onClick={() => workspace.update(workspace.data, `Sample ${tone.toLowerCase()} cover letter prepared locally. No provider was used.`)}><WandSparkles size={16} />Prepare letter</Action></Panel><Panel id="flow-letter-editor" title="Generated cover letter"><div className="editor-actions"><span className="muted">Editable sample · {length}</span><Action onClick={copyLetter}><Clipboard size={16} />Copy to clipboard</Action></div><label className="sr-only" htmlFor="cover-letter-text">Cover letter</label><textarea id="cover-letter-text" className="letter-editor" value={letter} onChange={event => setLetter(event.target.value)} /></Panel></div>, 3)}</>;
  return <>{workspace.heading('Job detail and analysis', `${job.title} at ${job.company} · Heuristic matching estimate, not an ATS score or hiring prediction.`, <Action href={`#/applications/${application.id}`} secondary><ArrowLeft size={16} />Back to application</Action>)}{nav}{safeNote}{gated('analysis', <div className="analysis-layout"><Panel id="flow-overview" title="Role overview"><div className="job-identity"><BriefcaseBusiness size={20} aria-hidden="true" /><div><h3>{job.title}</h3><p>{job.company} · {stageLabel(application.status)} application</p></div><span className="pill">{stageLabel(application.status)}</span></div><p className="preview-copy">{job.description || 'No description added.'}</p><div className="match-score"><span>Heuristic match</span><strong>Not calculated</strong><p>Connect an AI provider and explicitly run analysis to create evidence-linked results.</p></div></Panel><Panel id="flow-next" title="Continue preparation"><div className="flow-quick-actions"><Action href={`${base}/cv`} primary><FileText size={16} />Tailor CV <ArrowRight size={16} /></Action><Action href={`${base}/review`} secondary>Review CV</Action><Action href={`${base}/letter`} secondary>Cover letter</Action></div></Panel><Panel id="flow-strengths" title="Evidence and gaps"><div className="evidence-columns"><div><h3>Strengths</h3><Empty>No analysis has been run.</Empty></div><div><h3>Gaps to address</h3><Empty>Unverified requirements will appear here for review.</Empty></div></div></Panel><Panel id="flow-requirements" title="Requirement match"><Empty>Run an explicit, provider-disclosed analysis to see evidence-linked requirements.</Empty></Panel></div>, 4)}</>;
}
function Tailored({ draft }: { draft: Resume }) { const workspace = useWorkspace(); const source = workspace.data.resumes.find(item => item.id === draft.sourceResumeId); const job = workspace.data.jobs.find(item => item.id === draft.jobId); return <>{workspace.heading('Tailored CV', `${draft.name} · Source: ${source?.name || 'Not linked'} · ${draft.reviewState === 'reviewed' ? 'Reviewed' : 'Needs review'}.`, <Action href="#/cv" secondary><ArrowLeft size={16} />Back to CVs</Action>)}<div className="two-up"><Panel id="source-cv" title="Source CV"><p className="object-id">{source?.id || '—'}</p><p className="preview-copy">{source?.text || 'Not linked.'}</p></Panel><Panel id="tailored-draft" title="Tailored draft"><p className="object-id">{draft.id}</p><p className="muted">Job: {job ? `${job.title} at ${job.company}` : 'Not linked'}</p><p className="preview-copy">{draft.text}</p>{draft.reviewState === 'pending' && <Action onClick={() => workspace.update(reviewDocument(workspace.data, draft.id, now()), 'Draft marked as reviewed.')}>Review draft</Action>}</Panel></div></>; }
function JobEditor({ job, application }: { job: Job; application: Application }) { const workspace = useWorkspace(); const [description, setDescription] = useState(job.description); const [notes, setNotes] = useState(job.notes); return <>{workspace.heading('Job detail', `${job.title} at ${job.company} · Application stage: ${stageLabel(application.status)}.`, <><Action href={`#/applications/${application.id}/flow`} primary>Prepare application <ArrowRight size={16} /></Action><Action href={`#/jobs/${job.id}/match`} secondary>Analyze job match</Action><Action href="#/jobs" secondary><ArrowLeft size={16} />Back to jobs</Action></>)}<div className="split-8-4"><Panel id="job-overview" title="Overview and requirements"><p className="object-id">{job.id}</p>{job.description ? <p className="preview-copy">{job.description}</p> : <label className="form-field">Job description<textarea value={description} onChange={event => setDescription(event.target.value)} required /></label>}{!job.description && <Action primary disabled={!description.trim()} onClick={() => workspace.update({ ...workspace.data, jobs: workspace.data.jobs.map(item => item.id === job.id ? { ...item, description: description.trim() } : item), events: [{ id: `E-${job.id}-${Date.now()}`, text: `${job.company} description completed`, target: `#/jobs/${job.id}`, occurredAt: now() }, ...workspace.data.events] }, 'Description saved locally.')}>Save description</Action>}</Panel><Panel id="job-context" title="Job notes"><label className="form-field">Notes about this job<textarea value={notes} maxLength={2000} onChange={event => setNotes(event.target.value)} placeholder="Write follow-up, salary, contact, or application notes" /></label><Action disabled={notes === job.notes} onClick={() => workspace.update({ ...workspace.data, jobs: workspace.data.jobs.map(item => item.id === job.id ? { ...item, notes } : item) }, 'Job notes saved locally.')}>Save notes</Action><div className="job-trail"><Trail data={workspace.data} application={application} /><Action href={`#/applications/${application.id}`}>Open application <ArrowRight size={14} /></Action></div></Panel></div></>; }
function MatchAnalysis({ application }: { application: Application }) { const workspace = useWorkspace(); return <>{workspace.heading('CV match analysis', 'No analysis is available. AI is not configured and no CV or job data has been sent to a provider.', <Action href={`#/jobs/${application.jobId}`} secondary><ArrowLeft size={16} />Back to job</Action>)}<Panel id="match-status" title="Analysis status"><Trail data={workspace.data} application={application} /><dl className="key-values"><div><dt>Provider</dt><dd>Not selected</dd></div><div><dt>Data sharing</dt><dd>No data has left this workspace.</dd></div><div><dt>Heuristic analysis</dt><dd>Unavailable until configured and explicitly requested.</dd></div></dl><Action href="#/settings">Open settings <ArrowRight size={14} /></Action></Panel></>; }
function ApplicationDetail({ application }: { application?: Application }) { const workspace = useWorkspace(); const [stage, setStage] = useState(application?.status || 'saved'); const [note, setNote] = useState(application?.notes || ''); const [tab, setTab] = useState('overview'); const [reminder, setReminder] = useState(''); if (!application) return <NotFound back="#/applications" />; const job = workspace.data.jobs.find(item => item.id === application.jobId)!; const reminders = workspace.data.reminders.filter(item => item.applicationId === application.id); return <>{workspace.heading('Application detail', `${job.title} at ${job.company} · CV: ${workspace.data.resumes.find(item => item.id === application.resumeVersionId)?.name || 'Not linked'} · ${stageLabel(application.status)}.`, <><Action href={`#/applications/${application.id}/flow`} primary>Prepare application <ArrowRight size={16} /></Action><Action href="#/applications" secondary><ArrowLeft size={16} />Back to applications</Action></>)}<div className="split-8-4"><Panel id="application-work" title="Application record"><div className="tabs" role="tablist">{['overview', 'timeline', 'notes'].map(item => <button key={item} role="tab" aria-selected={tab === item} onClick={() => setTab(item)}>{item[0].toUpperCase() + item.slice(1)}</button>)}</div>{tab === 'overview' && <><Trail data={workspace.data} application={application} /><label className="form-field">Application stage<Select label="Application stage" value={stage} onChange={value => setStage(value as Stage)}><StageOptions /></Select></label><Action primary disabled={stage === application.status} onClick={() => workspace.update(updateStage(workspace.data, application.id, stage as Stage, now()), 'Application stage saved locally.')}>Save stage</Action></>}{tab === 'timeline' && <div className="event-list">{workspace.data.events.filter(event => event.target.endsWith(application.id) || event.target.endsWith(job.id)).map(event => <div key={event.id}><span>{event.text}</span><small>{date(event.occurredAt)} {time(event.occurredAt)}</small></div>)}<p className="muted">Timeline records successful local actions.</p></div>}{tab === 'notes' && <><label className="form-field">Application notes<textarea value={note} onChange={event => setNote(event.target.value)} placeholder="Write down a follow-up" /></label><Action disabled={note === application.notes} onClick={() => workspace.update({ ...workspace.data, applications: workspace.data.applications.map(item => item.id === application.id ? { ...item, notes: note } : item) }, 'Note saved locally.')}>Save note</Action></>}</Panel><Panel id="application-reminders" title="Local reminders">{reminders.length ? reminders.map(item => <p key={item.id}>{item.text}</p>) : <p className="muted">No reminders yet.</p>}<label className="form-field">New reminder<input value={reminder} maxLength={300} onChange={event => setReminder(event.target.value)} placeholder="Write a follow-up" /></label><Action disabled={!reminder.trim()} onClick={() => { workspace.update({ ...workspace.data, reminders: [...workspace.data.reminders, { id: `R-${Date.now()}`, applicationId: application.id, text: reminder.trim() }] }, 'Reminder saved locally.'); setReminder(''); }}>Save reminder</Action></Panel></div></>; }
function InterviewSetup({ application }: { application?: Application }) { const workspace = useWorkspace(); const [focus, setFocus] = useState<string[]>(['Execution']); const [selectedCv, setSelectedCv] = useState<string | null>(null); if (!application) return <Panel id="interview-setup" title="Preparation setup"><Empty>No interview-stage application is available.</Empty></Panel>; const job = workspace.data.jobs.find(item => item.id === application.jobId)!; const resume = workspace.data.resumes.find(item => item.id === application.resumeVersionId); return <Panel id="interview-setup" title="Preparation setup"><p className="muted">{job.title} at {job.company}</p><label className="form-field">CV<Select label="CV for interview preparation" value={selectedCv ?? resume?.id ?? ''} onChange={setSelectedCv}><option value="">Not linked</option>{workspace.data.resumes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label><p className="muted">CV and focus selections are for this sample setup; practice is manual.</p><fieldset className="focus-list"><legend>Manual focus areas</legend>{['Product sense', 'Execution', 'Behavioural'].map(item => <label key={item}><input type="checkbox" checked={focus.includes(item)} onChange={() => setFocus(current => current.includes(item) ? current.filter(value => value !== item) : [...current, item])} />{item}</label>)}</fieldset><Action onClick={() => go(`#/interviews/${application.id}/practice`)} primary disabled={!focus.length}>Start practice</Action></Panel>; }
function InterviewPractice({ application }: { application?: Application }) { const workspace = useWorkspace(); const [note, setNote] = useState(application?.interviewNote || ''); if (!application) return <NotFound back="#/interviews" />; const job = workspace.data.jobs.find(item => item.id === application.jobId)!; return <>{workspace.heading('Interview practice', `${job.title} at ${job.company} · Manual preparation notes · AI is not configured.`, <Action href="#/interviews" secondary><ArrowLeft size={16} />Back to prep</Action>)}<div className="split-8-4"><Panel id="practice-note" title="Manual question and answer"><label className="form-field">Practice prompt<textarea defaultValue="Describe how you would approach the first 30 days in this role." /></label><label className="form-field">Your response<textarea value={note} onChange={event => setNote(event.target.value)} placeholder="Write notes for your response" /></label><Action primary disabled={note === application.interviewNote} onClick={() => workspace.update({ ...workspace.data, applications: workspace.data.applications.map(item => item.id === application.id ? { ...item, interviewNote: note } : item) }, 'Practice note saved locally.')}>Save practice note</Action></Panel><Panel id="practice-guidance" title="Guidance"><p className="preview-copy">Keep the response specific to the job, state assumptions, and add examples only from your own experience.</p><p className="muted">Recording and AI feedback are unavailable.</p></Panel></div></>; }
function JobForm({ onSave }: { onSave: (input: { title: string; company: string; description: string; sourceUrl: string }) => void }) { const [error, setError] = useState(''); const [busy, setBusy] = useState(false); return <form className="entry-form" onSubmit={event => { event.preventDefault(); if (busy) return; setBusy(true); const value = new FormData(event.currentTarget); try { onSave({ title: String(value.get('title') || ''), company: String(value.get('company') || ''), description: String(value.get('description') || ''), sourceUrl: String(value.get('sourceUrl') || '') }); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Job could not be saved.'); setBusy(false); } }}><div className="job-source"><label className="form-field">Job URL <small>Paste the job posting first. Only http or https URLs are accepted.</small><input name="sourceUrl" type="url" maxLength={2000} placeholder="https://" /></label><div className="job-source-actions"><Action secondary disabled>Fetch job details with AI</Action><p className="muted">Optional. Connect an AI provider in Settings before Lokr can fetch or structure a job description.</p></div></div><p className="form-divider"><span>Or enter the job manually</span></p><label className="form-field">Role<input name="title" required maxLength={150} /></label><label className="form-field">Company<input name="company" required maxLength={150} /></label><label className="form-field">Job description<textarea name="description" required maxLength={20000} /></label>{error && <p className="form-error" role="alert">{error}</p>}<Action primary type="submit" disabled={busy}>{busy ? 'Saving job' : 'Save job'}</Action></form>; }
function UploadForm({ onSave }: { onSave: (file: File) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [dragging, setDragging] = useState(false);
  const chooseFile = (next: File | null) => { setFile(next); setError(''); };
  const preventFileNavigation = (event: DragEvent<HTMLLabelElement>) => event.preventDefault();
  return <form className="entry-form" onSubmit={async event => { event.preventDefault(); if (!file || busy) return; setBusy(true); try { const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer()); const issue = validateUpload(file.name, file.size, bytes); if (issue) { setError(issue); return; } await onSave(file); } catch (reason) { setError(reason instanceof Error ? reason.message : 'The file could not be uploaded. Try again.'); } finally { setBusy(false); } }}><label className={`upload-dropzone ${dragging ? 'is-dragging' : ''}`} onDragEnter={event => { preventFileNavigation(event); setDragging(true); }} onDragOver={preventFileNavigation} onDragLeave={() => setDragging(false)} onDrop={event => { preventFileNavigation(event); setDragging(false); chooseFile(event.dataTransfer.files.item(0)); }}><Upload size={22} aria-hidden="true" /><span><b>{file ? file.name : 'Drop a CV here'}</b><small>{file ? 'Ready to upload to your resume workspace.' : 'PDF or DOCX, up to 10 MiB.'}</small></span><span className="upload-dropzone-action">Choose file</span><input type="file" accept=".pdf,.docx" aria-label="CV file" onChange={event => chooseFile(event.target.files?.[0] || null)} /></label><p className="muted">The file is stored in your resume workspace and queued for text extraction. It is not sent to an AI provider for extraction.</p>{error && <p className="form-error" role="alert">{error}</p>}<Action primary type="submit" disabled={!file || busy}>{busy ? 'Uploading file' : 'Upload CV'}</Action></form>;
}
function NotFound({ back }: { back: string }) { return <><header className="page-heading"><div><h1>Not found</h1><p className="finding">This local record is not available.</p></div></header><Panel id="not-found" title="Missing record"><Action href={back}>Go back</Action></Panel></>; }
function useWorkspace() { const value = useContext(WorkspaceContext); if (!value) throw new Error('Workspace context unavailable'); return value; }
