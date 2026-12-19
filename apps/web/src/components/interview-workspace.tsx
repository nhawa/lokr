'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiConnectionRequest, connectionKey, getActiveAIConnection, providerDisplayName } from '../lib/ai-connections/store';
import { useActiveAIConnection } from './use-active-connection';
import { createInterviewRun, deleteInterviewSession, generateInterviewRun, listInterviewSessions, type InterviewResult, type InterviewSession } from '../lib/interview/client';
import { getVersion, listResumes, listVersions } from '../lib/resumes/client';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

type Application = { id: string; jobId: string; resumeVersionId: string; job: { title: string; company: string; description: string }; resume: { label: string; version: number }; tailoredCv: { text: string } | null };
type Pending = { applicationId: string; model: string; questionCount: number; language: 'job' | 'id' | 'en'; cvSource: 'tailored' | 'source'; result: InterviewResult };

async function loadSource<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Could not load the application source.');
  return response.json() as Promise<T>;
}

export function InterviewWorkspace({ applicationId: presetApplicationId }: { applicationId?: string }) {
  const [applications, setApplications] = useState<Application[]>([]);
  const ai = useActiveAIConnection();
  const apiConnection = ai.connection?.kind === 'api' ? ai.connection : null;
  const cliConnection = ai.connection?.kind === 'cli' ? ai.connection : null;
  const activeKey = connectionKey(ai.connection);
  const previousActiveKey = useRef(activeKey);
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [applicationId, setApplicationId] = useState(presetApplicationId ?? '');
  const [selectedApplication, setSelectedApplication] = useState<Application | null>(null);
  const [cvText, setCvText] = useState('');
  const [cvSource, setCvSource] = useState<'tailored' | 'source'>('source');
  const [questionCount, setQuestionCount] = useState(8);
  const [language, setLanguage] = useState<'job' | 'id' | 'en'>('job');
  const [pending, setPending] = useState<Pending | null>(null);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const model = apiConnection?.model ?? '';
  const filteredSessions = useMemo(() => sessions.filter(session => !applicationId || session.applicationId === applicationId), [sessions, applicationId]);

  useEffect(() => {
    if (previousActiveKey.current !== activeKey) { previousActiveKey.current = activeKey; setConsent(false); }
  }, [activeKey]);

  const load = useCallback(async () => {
    const [applicationList, history] = await Promise.all([
      loadSource<{ data: Application[] }>('/api/v1/applications'), listInterviewSessions(),
    ]);
    return { applicationList, history };
  }, []);
  const reload = useCallback(async () => {
    setLoading(true); setLoadError('');
    try {
      const { applicationList, history } = await load();
      setApplications(applicationList.data); setSessions(history);
    } catch (reason) { setLoadError(reason instanceof Error ? reason.message : 'Could not load interview preparation. Please retry.'); }
    finally { setLoading(false); }
  }, [load]);
  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    let active = true;
    setConsent(false); setSelectedApplication(null); setCvText(''); setError('');
    if (!applicationId) return () => { active = false; };
    void (async () => {
      const application = await loadSource<Application>(`/api/v1/applications/${encodeURIComponent(applicationId)}`);
      let content = '';
      let source: 'tailored' | 'source' = 'source';
      if (application.tailoredCv?.text) {
        content = application.tailoredCv.text;
        source = 'tailored';
      } else {
        const resumes = await listResumes();
        const versions = await Promise.all(resumes.map(async resume => ({ resume, versions: await listVersions(resume.id) })));
        const owner = versions.find(item => item.versions.some(version => version.id === application.resumeVersionId));
        if (!owner) throw new Error('The application CV version is unavailable.');
        const version = await getVersion(owner.resume.id, application.resumeVersionId);
        if (version.extractionStatus !== 'ready' || version.reviewStatus !== 'reviewed' || !version.content) throw new Error('Review the application CV version before preparing an interview.');
        content = version.content.source === 'owner_edit' ? version.content.editedText ?? '' : version.content.parsedText ?? '';
      }
      if (!active) return;
      if (!content.trim() || !application.job.description.trim()) throw new Error('The application needs a nonempty job description and reviewed CV.');
      setSelectedApplication(application); setCvText(content); setCvSource(source);
    })().catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load this application.'); });
    return () => { active = false; };
  }, [applicationId]);

  async function persistPending(value: Pending) {
    const session = await createInterviewRun({ ...value, consent: true });
    setSessions(current => [session, ...current]); setPending(null);
    window.location.hash = `#/interviews/${encodeURIComponent(session.id)}`;
  }
  async function start() {
    if (busy || !consent || !apiConnection || !applicationId || !selectedApplication || !cvText || pending) return;
    setBusy(true); setError(''); setConsent(false);
    const snapshot = apiConnection;
    try {
      const latest = getActiveAIConnection();
      if (!latest || latest.kind !== 'api' || connectionKey(latest) !== connectionKey(snapshot)) {
        ai.reload();
        throw new Error('AI provider settings changed. Review the destination and consent again.');
      }
      const result = await generateInterviewRun({ ...apiConnectionRequest(snapshot), jobTitle: selectedApplication.job.title, job: selectedApplication.job.description, cv: cvText, questionCount, language });
      const value = { applicationId, model, questionCount, language, cvSource, result };
      setPending(value);
      await persistPending(value);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Interview preparation failed.'); }
    finally { setBusy(false); }
  }
  async function retryPending() {
    if (!pending || busy) return;
    setBusy(true); setError('');
    try { await persistPending(pending); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save the session.'); }
    finally { setBusy(false); }
  }
  async function removeSession(session: InterviewSession) {
    if (busy || !window.confirm('Delete this interview session and its practice answers?')) return;
    setBusy(true); setError('');
    try { await deleteInterviewSession(session.id); setSessions(current => current.filter(item => item.id !== session.id)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not delete the session.'); }
    finally { setBusy(false); }
  }

  return <div className="interview-workspace">
    <header className="page-heading"><div><h1>Interview preparation</h1><p className="finding">Prepare and practice using a saved application.</p></div></header>
    {loading ? <p role="status">Loading interview preparation…</p> : loadError ? <div role="alert"><p>{loadError}</p><Button type="button" variant="secondary" onClick={() => void reload()}>Retry loading</Button></div> : <>
      {!applications.length && <p>No applications found. <a href="#/applications/new">Create an application</a> first.</p>}
      {ai.loading && <p role="status">Loading AI settings…</p>}
      {ai.error && <div role="alert"><p>{ai.error} <a href="#/settings">Settings</a></p><Button type="button" variant="secondary" onClick={ai.reload}>Retry AI settings</Button></div>}
      {!ai.loading && !ai.error && cliConnection && <p>CLI connection “{cliConnection.name}” is active, but AI tasks through CLI are not supported yet. Activate a BYOK connection in <a href="#/settings">Settings</a>.</p>}
      {!ai.loading && !ai.error && !apiConnection && !cliConnection && <p>Configure and activate a BYOK connection in AI settings first.</p>}
      <Card><CardHeader><CardTitle>Start an interview</CardTitle></CardHeader><CardContent>
        <div className="entry-form interview-form">
          <label className="form-field">Application<select value={applicationId} disabled={busy || !!presetApplicationId} onChange={event => setApplicationId(event.target.value)}><option value="">Select an application</option>{applications.map(item => <option key={item.id} value={item.id}>{item.job.title} · {item.job.company}</option>)}</select></label>
          {applicationId && (selectedApplication ? <p className="muted">CV sent: {cvSource === 'tailored' ? 'Tailored CV snapshot' : `Source CV ${selectedApplication.resume.label} v${selectedApplication.resume.version}`}</p> : !error && <p role="status">Loading application CV…</p>)}
          {error && <div role="alert"><p>{error}</p></div>}
          <label className="form-field">Questions<select value={questionCount} disabled={busy} onChange={event => setQuestionCount(Number(event.target.value))}>{Array.from({ length: 9 }, (_, index) => index + 4).map(count => <option key={count} value={count}>{count}</option>)}</select></label>
          <p className="muted">Estimated time: {questionCount * 3} minutes</p>
          <label className="form-field">Language<select value={language} disabled={busy} onChange={event => setLanguage(event.target.value as 'job' | 'id' | 'en')}><option value="job">Follow the job description</option><option value="id">Bahasa Indonesia</option><option value="en">English</option></select></label>
          <p className="interview-disclosure">With your consent, the job description, {cvSource === 'tailored' ? 'the tailored CV snapshot' : 'this CV'}, generated questions and tips, and each answer are sent directly from your browser to {apiConnection ? `“${apiConnection.name}” (${providerDisplayName(apiConnection.provider)}) at ${apiConnection.baseURL}` : 'the active BYOK connection'} using model {model || '(not configured)'}. Data leaves your machine under the provider’s terms. The key stays in browser storage. Lokr saves the questions, tips, evidence, answers, and evaluations.</p>
          <label className="interview-consent"><input type="checkbox" checked={consent} disabled={busy || !selectedApplication || !apiConnection} onChange={event => setConsent(event.target.checked)} /> <span>I consent to sending this application’s data to {apiConnection ? apiConnection.name : 'the active BYOK connection'} for the interview session.</span></label>
          <Button className="interview-generate" type="button" disabled={busy || !applicationId || !selectedApplication || !consent || !apiConnection || !model || !!pending} onClick={() => void start()}>{busy ? 'Starting interview…' : 'Start interview'}</Button>
        </div>
        {pending && <div className="interview-pending"><p>Questions were generated but could not be saved. Retry saving without another AI provider request, or discard them.</p><Button type="button" disabled={busy} onClick={() => void retryPending()}>Retry saving questions</Button> <Button type="button" variant="secondary" disabled={busy} onClick={() => setPending(null)}>Discard generated questions</Button></div>}
      </CardContent></Card>
      {error && <div role="alert" className="interview-error"><p>{error}</p></div>}
      <Card><CardHeader><CardTitle>Saved interview sessions</CardTitle></CardHeader><CardContent>
        {!filteredSessions.length ? <p className="interview-empty">No saved interview sessions yet.</p> : <ul className="interview-sessions">{filteredSessions.map(session => { const application = applications.find(item => item.id === session.applicationId); const state = session.status === 'legacy' ? 'Practice session' : session.status === 'completed' ? 'Completed' : 'In progress'; return <li key={session.id}><p>{application ? `${application.job.title} · ${application.job.company}` : 'Application unavailable'} · {session.model} · {new Date(session.createdAt).toLocaleString()} · {state}</p><div className="interview-session-actions"><Button type="button" variant="secondary" asChild><a href={`#/interviews/${encodeURIComponent(session.id)}`}>Open session</a></Button><Button type="button" variant="secondary" disabled={busy} onClick={() => void removeSession(session)}>Delete session</Button></div></li>; })}</ul>}
      </CardContent></Card>
    </>}
  </div>;
}
