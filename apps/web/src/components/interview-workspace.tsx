'use client';

import { useCallback, useEffect, useState } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiConnectionRequest, connectionKey, getActiveAIConnection, providerDisplayName } from '../lib/ai-connections/store';
import { useActiveAIConnection } from './use-active-connection';
import { createInterviewSession, deleteInterviewSession, generateInterview, listInterviewSessions, saveInterviewAnswers, type InterviewResult, type InterviewSession } from '../lib/interview/client';
import { getVersion, listResumes, listVersions } from '../lib/resumes/client';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

type Application = { id: string; jobId: string; resumeVersionId: string; job: { title: string; company: string }; resume: { label: string; version: number } };
type Pending = { applicationId: string; model: string; result: InterviewResult };

async function loadSource<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Could not load the application source.');
  return response.json() as Promise<T>;
}

export function InterviewWorkspace() {
  const [applications, setApplications] = useState<Application[]>([]);
  const ai = useActiveAIConnection();
  const apiConnection = ai.connection?.kind === 'api' ? ai.connection : null;
  const cliConnection = ai.connection?.kind === 'cli' ? ai.connection : null;
  const activeKey = connectionKey(ai.connection);
  const previousActiveKey = useRef(activeKey);
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [applicationId, setApplicationId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [answers, setAnswers] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const selected = sessions.find(item => item.id === selectedId);
  const dirty = !!selected && (answers.length !== selected.answers.length || answers.some((answer, index) => answer !== selected.answers[index]));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const canLeave = () => !dirty || window.confirm('Discard unsaved practice answers?');
  const model = apiConnection?.model ?? '';

  useEffect(() => {
    if (previousActiveKey.current !== activeKey) { previousActiveKey.current = activeKey; setConsent(false); }
  }, [activeKey]);

  const load = useCallback(async () => {
    try {
      savedCustom = getCustomAIConnection();
    } catch {
      throw new Error('The saved custom AI connection could not be read. Correct or clear it in Settings, then retry.');
    }
    const [applicationList, history] = await Promise.all([
      loadSource<{ data: Application[] }>('/api/v1/applications'), listInterviewSessions(),
    ]);
    return { applicationList, history };
  }, []);
      const { applicationList, history } = await load();
      setApplications(applicationList.data); setSessions(history);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void load().then(({ applicationList, savedConnections, history, savedCustom }) => {
        if (active) { setApplications(applicationList.data); setConnections(savedConnections); setSessions(history); setCustom(savedCustom); }
      }).catch(reason => { if (active) setLoadError(reason instanceof Error ? reason.message : 'Could not load interview preparation. Please retry.'); })
        .finally(() => { if (active) setLoading(false); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [load]);
  const retryLoad = () => {
    setLoading(true); setLoadError(''); setConsent(false);
    void load().then(({ applicationList, savedConnections, history, savedCustom }) => {
      setApplications(applicationList.data); setConnections(savedConnections); setSessions(history); setCustom(savedCustom);
    }).catch(reason => setLoadError(reason instanceof Error ? reason.message : 'Could not load interview preparation. Please retry.'))
      .finally(() => setLoading(false));
  };

  async function persistPending(value: Pending) {
    const session = await createInterviewSession({ ...value, consent: true });
    setSessions(current => [session, ...current]); setSelectedId(session.id); setAnswers(session.answers); setPending(null);
    setNotice('Interview session saved.');
  }
  async function generate() {
    const model = custom?.model ?? connection?.model;
    if (busy || !consent || !applicationId || !model || !canLeave()) return;
    setBusy(true); setError(''); setNotice(''); setConsent(false);
    if (busy || !consent || !apiConnection || !applicationId || !selectedApplication || !cvText || pending) return;
    const snapshot = apiConnection;
    try {
      const application = applications.find(item => item.id === applicationId);
      if (!application) throw new Error('Select an application.');
      const key = custom?.apiKey ?? getStoredOpenAIKey();
      const [jobList, resumes] = await Promise.all([
        loadSource<{ data: { id: string; description: string }[] }>('/api/v1/jobs'), listResumes(),
      ]);
      const job = jobList.data.find(item => item.id === application.jobId);
      if (!job) throw new Error('The application job is unavailable or archived.');
      const versions = await Promise.all(resumes.map(async resume => ({ resume, versions: await listVersions(resume.id) })));
      const owner = versions.find(item => item.versions.some(version => version.id === application.resumeVersionId));
      if (!owner) throw new Error('The application CV version is unavailable.');
      const version = await getVersion(owner.resume.id, application.resumeVersionId);
      if (version.extractionStatus !== 'ready' || version.reviewStatus !== 'reviewed' || !version.content) throw new Error('Review the application CV version before preparing an interview.');
      const cv = version.content.source === 'owner_edit' ? version.content.editedText : version.content.parsedText;
      if (!cv?.trim() || !job.description.trim()) throw new Error('The application needs a nonempty job description and reviewed CV.');
      const latest = getActiveAIConnection();
      if (!latest || latest.kind !== 'api' || connectionKey(latest) !== connectionKey(snapshot)) {
        ai.reload();
        throw new Error('AI provider settings changed. Review the destination and consent again.');
      }
      if (!key) throw new Error('No AI provider key is stored in this browser. Configure it in AI settings.');
      const result = await generateInterview({ key, model, baseURL: custom?.baseURL, responseFormat: custom?.responseFormat, job: job.description, cv });
      const value = { applicationId, model, result };
      const result = await generateInterviewRun({ ...apiConnectionRequest(snapshot), jobTitle: selectedApplication.job.title, job: selectedApplication.job.description, cv: cvText, questionCount, language });
      setPending(value);
      await persistPending(value);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Interview preparation failed.'); }
    finally { setBusy(false); }
  }
  async function retryPending() {
    if (!pending || busy || !canLeave()) return;
    setBusy(true); setError(''); setNotice('');
    try { await persistPending(pending); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save the session.'); }
    finally { setBusy(false); }
  }
  async function saveAnswers() {
    if (!selected || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await saveInterviewAnswers(selected.id, answers);
      setSessions(current => current.map(item => item.id === updated.id ? updated : item)); setAnswers(updated.answers); setNotice('Practice answers saved.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save answers.'); }
    finally { setBusy(false); }
  }
  async function removeSession(session: InterviewSession) {
    if (busy || !window.confirm('Delete this interview session and its practice answers?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await deleteInterviewSession(session.id);
      setSessions(current => current.filter(item => item.id !== session.id));
      if (selectedId === session.id) { setSelectedId(''); setAnswers([]); }
      setNotice('Interview session deleted.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not delete the session.'); }
    finally { setBusy(false); }
  }

  return <>
    <header className="page-heading"><div><h1>Interview preparation</h1><p className="finding">Prepare and practice using a saved application.</p></div></header>
    {loading ? <p role="status">Loading interview preparation…</p> : loadError ? <div role="alert"><p>{loadError}</p><Button type="button" variant="secondary" onClick={retryLoad}>Retry loading</Button></div> : <>
      <Card><CardHeader><CardTitle>Prepare questions</CardTitle></CardHeader><CardContent>
        {!applications.length && <p>No applications found. <a href="#/applications/new">Create an application</a> first.</p>}
        {!custom && !connection && <p>Configure an AI model and key in AI settings first.</p>}
        <div className="entry-form">
          <label className="form-field">Application<select value={applicationId} disabled={busy} onChange={event => { setApplicationId(event.target.value); setConsent(false); }}><option value="">Select an application</option>{applications.map(item => <option key={item.id} value={item.id}>{item.job.title} · {item.job.company} · {item.resume.label} v{item.resume.version}</option>)}</select></label>
          <p>With your consent, the full saved job description and this application’s reviewed CV text are sent directly from your browser to {custom ? 'your custom AI provider' : 'OpenAI'} at {custom?.baseURL ?? 'https://api.openai.com/v1'} using model {custom?.model ?? connection?.model ?? '(not configured)'}. They leave your machine and {custom ? 'your provider’s' : 'OpenAI’s'} processing and retention terms apply. Your API key remains in browser storage and is not sent to the Lokr server; browser scripts and extensions can access it. Generated questions, evidence excerpts, and practice answers are saved by Lokr.</p>
          <label><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} /> I consent to sending this application’s job description and reviewed CV to {custom ? 'this provider' : 'OpenAI'} for interview preparation.</label>
          <Button type="button" disabled={busy || !applicationId || !(custom || connection) || !consent || !!pending} onClick={() => void generate()}>Generate questions</Button>
      {ai.loading && <p role="status">Loading AI settings…</p>}
      {ai.error && <div role="alert"><p>{ai.error} <a href="#/settings">Settings</a></p><Button type="button" variant="secondary" onClick={ai.reload}>Retry AI settings</Button></div>}
      {!ai.loading && !ai.error && cliConnection && <p>CLI connection “{cliConnection.name}” is active, but AI tasks through CLI are not supported yet. Activate a BYOK connection in <a href="#/settings">Settings</a>.</p>}
      {!ai.loading && !ai.error && !apiConnection && !cliConnection && <p>Configure and activate a BYOK connection in AI settings first.</p>}
          <p className="interview-disclosure">With your consent, the job description, {cvSource === 'tailored' ? 'the tailored CV snapshot' : 'this CV'}, generated questions and tips, and each answer are sent directly from your browser to {apiConnection ? `“${apiConnection.name}” (${providerDisplayName(apiConnection.provider)}) at ${apiConnection.baseURL}` : 'the active BYOK connection'} using model {model || '(not configured)'}. Data leaves your machine under the provider’s terms. The key stays in browser storage. Lokr saves the questions, tips, evidence, answers, and evaluations.</p>
          <label className="interview-consent"><input type="checkbox" checked={consent} disabled={busy || !selectedApplication || !apiConnection} onChange={event => setConsent(event.target.checked)} /> <span>I consent to sending this application’s data to {apiConnection ? apiConnection.name : 'the active BYOK connection'} for the interview session.</span></label>
          <Button className="interview-generate" type="button" disabled={busy || !applicationId || !selectedApplication || !consent || !apiConnection || !model || !!pending} onClick={() => void start()}>{busy ? 'Starting interview…' : 'Start interview'}</Button>
        </div>
        {pending && <div><p>Questions were generated but could not be saved. Retry saving without another AI provider request, or discard them.</p><Button type="button" disabled={busy} onClick={() => void retryPending()}>Retry saving questions</Button> <Button type="button" variant="secondary" disabled={busy} onClick={() => setPending(null)}>Discard generated questions</Button></div>}
      </CardContent></Card>
      {busy && <p role="status">Working…</p>}{notice && <p role="status">{notice}</p>}{error && <div role="alert"><p>{error}</p></div>}
      <Card><CardHeader><CardTitle>Saved interview sessions</CardTitle></CardHeader><CardContent>
        {!sessions.length ? <p>No saved interview sessions yet.</p> : <ul>{sessions.map(session => { const application = applications.find(item => item.id === session.applicationId); return <li key={session.id}><p>{application ? `${application.job.title} · ${application.job.company} · ${application.resume.label} v${application.resume.version}` : 'Application unavailable'} · {session.model} · {new Date(session.createdAt).toLocaleString()}</p><Button type="button" variant="secondary" disabled={busy} onClick={() => { if (session.id !== selectedId && canLeave()) { setSelectedId(session.id); setAnswers(session.answers); setError(''); setNotice(''); } }}>Open session</Button> <Button type="button" variant="secondary" disabled={busy} onClick={() => void removeSession(session)}>Delete session</Button></li>; })}</ul>}
      </CardContent></Card>
      {selected && <Card><CardHeader><CardTitle>Practice questions</CardTitle></CardHeader><CardContent><p>AI suggestions can be inaccurate or misleading. Review the quoted evidence and use only your own truthful experiences.</p><ol>{selected.result.questions.map((item, index) => <li key={index}><h3>{item.question}</h3><p><strong>Why this question:</strong> {item.rationale}</p><p><strong>Talking points:</strong></p><ul>{item.talkingPoints.map((point, pointIndex) => <li key={pointIndex}>{point}</li>)}</ul><p><strong>Suggested structure:</strong> {item.answerStructure}</p><p><strong>Job evidence:</strong> “{item.jobEvidence}”</p><p><strong>CV evidence:</strong> “{item.cvEvidence}”</p><label className="form-field">Your practice answer<textarea value={answers[index] ?? ''} maxLength={10000} disabled={busy} onChange={event => { const value = event.target.value; setAnswers(current => current.map((answer, i) => i === index ? value : answer)); }} /></label></li>)}</ol><Button type="button" disabled={busy || !dirty} onClick={() => void saveAnswers()}>Save practice answers</Button>{dirty && <p>Unsaved practice answers.</p>}</CardContent></Card>}
    </>}
  </>;
}
