'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { evaluateAnswer, listInterviewSessions, saveInterviewAnswer, saveInterviewEvaluation, type InterviewSession as Session } from '../lib/interview/client';
import type { InterviewTips } from '../lib/interview/contract';
import { apiConnectionRequest, connectionKey, getActiveAIConnection, providerDisplayName } from '../lib/ai-connections/store';
import { useActiveAIConnection } from './use-active-connection';
import { getVersion, listResumes, listVersions } from '../lib/resumes/client';
import { Button } from './ui/button';
import { InterviewSummary } from './interview-summary';

type Application = { resumeVersionId: string; job: { title: string; description: string }; resume: { label: string; version: number }; tailoredCv: { text: string } | null };
async function loadJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(response.status === 404 ? 'Session not found' : 'Could not load interview preparation.');
  return response.json() as Promise<T>;
}

export function InterviewSession({ sessionId }: { sessionId: string }) {
  const ai = useActiveAIConnection();
  const apiConnection = ai.connection?.kind === 'api' ? ai.connection : null;
  const cliConnection = ai.connection?.kind === 'cli' ? ai.connection : null;
  const [session, setSession] = useState<Session | null>(null);
  const [drafts, setDrafts] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [evalConsent, setEvalConsent] = useState(false);
  const previousActiveKey = useRef(connectionKey(ai.connection));
  const [mobileTab, setMobileTab] = useState<'question' | 'tips' | 'progress'>('question');
  const [jobTitle, setJobTitle] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [retry, setRetry] = useState(false);
  const savedText = useRef<string[]>([]);
  const cvRef = useRef('');
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const inFlight = useRef(0);
  const question = session?.result.questions[index];
  const answer = drafts[index] ?? '';
  const evaluation = session?.evaluations[index] ?? null;
  const isEditable = session?.status === 'in_progress';

  useEffect(() => {
    if (previousActiveKey.current !== connectionKey(ai.connection)) {
      previousActiveKey.current = connectionKey(ai.connection);
      setEvalConsent(false);
    }
  }, [ai.connection]);
  useEffect(() => {
    let active = true;
    void (async () => {
      const sessions = await listInterviewSessions();
      const found = sessions.find(item => item.id === sessionId);
      if (!found) throw new Error('Session not found');
      let application: Application | null = null;
      let source = '';
      if (found.status !== 'legacy') {
        application = await loadJson<Application>(`/api/v1/applications/${encodeURIComponent(found.applicationId)}`);
        if (found.cvSource === 'tailored') source = application.tailoredCv?.text ?? '';
        else if (found.cvSource === 'source') {
          const resumes = await listResumes();
          const versions = await Promise.all(resumes.map(async resume => ({ resume, versions: await listVersions(resume.id) })));
          const owner = versions.find(item => item.versions.some(version => version.id === application!.resumeVersionId));
          if (!owner) throw new Error('The application CV version is unavailable.');
          const version = await getVersion(owner.resume.id, application.resumeVersionId);
          if (version.extractionStatus !== 'ready' || version.reviewStatus !== 'reviewed' || !version.content) throw new Error('Review the application CV version before continuing.');
          source = version.content.source === 'owner_edit' ? version.content.editedText ?? '' : version.content.parsedText ?? '';
        }
        if (!source.trim()) throw new Error('The CV text sent for this session is unavailable.');
      }
      if (!active) return;
      savedText.current = [...found.answers];
      cvRef.current = source;
      if (application) { setJobTitle(application.job.title); setJobDescription(application.job.description); }
      setSession(found); setDrafts([...found.answers]);
    })().catch(reason => { if (active) setLoadError(reason instanceof Error ? reason.message : 'Could not load interview preparation.'); });
    return () => { active = false; };
  }, [sessionId]);

  const persistDraft = useCallback((i: number, text: string): Promise<void> => {
    if (!session || session.status !== 'in_progress' || savedText.current[i] === text) return Promise.resolve();
    const operation = queue.current.then(async () => {
      if (savedText.current[i] === text) return;
      inFlight.current++;
      try {
        const updated = await saveInterviewAnswer(session.id, i, text);
        savedText.current[i] = text;
        setSession(updated);
      } finally { inFlight.current--; }
    });
    queue.current = operation.catch(() => undefined);
    return operation;
  }, [session]);

  useEffect(() => {
    if (!session || session.status !== 'in_progress' || answer === savedText.current[index]) return;
    const timer = window.setTimeout(() => { void persistDraft(index, answer).catch(reason => setError(reason instanceof Error ? reason.message : 'Your answer could not be saved.')); }, 1000);
    return () => window.clearTimeout(timer);
  }, [answer, index, persistDraft, session]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (inFlight.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  async function flushDraft() {
    await persistDraft(index, answer);
    await queue.current;
  }
  async function submitForEvaluation() {
    if (!session || !question || !answer.trim() || busy || !evalConsent || !apiConnection || session.status !== 'in_progress') return;
    setBusy(true); setError(''); setRetry(false);
    try {
      await flushDraft();
      if (!apiConnection) throw new Error('Configure and activate a BYOK AI connection in Settings.');
      const snapshot = apiConnection;
      const latest = getActiveAIConnection();
      if (!latest || latest.kind !== 'api' || connectionKey(latest) !== connectionKey(snapshot)) {
        ai.reload();
        throw new Error('AI provider settings changed. Review the destination and consent again.');
      }
      const tips: InterviewTips = question.tips ?? { lookingFor: '', pointsToCover: [], framework: '', industry: { metrics: [], tools: [], terminology: [] }, mistakes: [], proTip: '' };
      const providerEvaluation = await evaluateAnswer({ ...apiConnectionRequest(snapshot), jobTitle, job: jobDescription, cv: cvRef.current, question: question.question, tips, answer, language: session.language ?? 'job' });
      const updated = await saveInterviewEvaluation(session.id, index, providerEvaluation);
      setSession(updated); setError(''); setRetry(false); setEvalConsent(false);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'AI evaluation failed.';
      setError(`${message} Your answer is saved. Retry when ready.`); setRetry(true);
    } finally { setBusy(false); }
  }
  function navigateQuestion(next: number) {
    if (next < 0 || !session || next >= session.result.questions.length || next === index) return;
    void flushDraft().catch(reason => setError(reason instanceof Error ? reason.message : 'Your answer could not be saved.'));
    setIndex(next); setMobileTab('question'); setError(''); setRetry(false);
  }
  if (loadError) return <div role="alert"><p>{loadError}</p><a href="#/interviews">Back to interviews</a></div>;
  if (!session || !question) return <p role="status">Loading interview session…</p>;
  if (session.status === 'completed') return <InterviewSummary session={session} />;
  const evaluated = session.answerState.filter(state => state === 'evaluated').length;
  const tips = question.tips;
  const panel = (name: 'question' | 'tips' | 'progress') => mobileTab === name;

  return <div className="interview-workspace">
    <header className="page-heading"><div><h1>Interview practice</h1><p className="finding">{session.model} · {session.status === 'legacy' ? 'Practice session' : 'In progress'}</p></div><Button variant="secondary" asChild><a href="#/interviews">All sessions</a></Button></header>
    <div className="tabs interview-mobile-tabs" role="tablist" aria-label="Interview panels">{(['question', 'tips', 'progress'] as const).map((tab, i) => <button key={tab} role="tab" aria-selected={mobileTab === tab} onClick={() => setMobileTab(tab)}>{['Question', 'Tips', 'Progress'][i]}</button>)}</div>
    <div className="interview-run">
      <section className={`interview-question interview-run-panel${panel('question') ? ' active' : ''}`} role="tabpanel" aria-label="Question">
        <p className="muted">Question {index + 1} of {session.result.questions.length}</p>
        <h2>{question.question}</h2>
        <div className="interview-evidence"><div><h4>Job evidence</h4><blockquote>{question.jobEvidence}</blockquote></div><div><h4>CV evidence</h4><blockquote>{question.cvEvidence}</blockquote></div></div>
        <label className="form-field">Your answer<textarea maxLength={10000} value={answer} disabled={busy || !isEditable} onChange={event => setDrafts(current => { const next = current.slice(); next[index] = event.target.value; return next; })} /></label>
        {evaluation && <div className="interview-feedback"><h3>Score: {evaluation.score}/100 <span className="muted">Heuristic estimate, not a hiring prediction.</span></h3><h4>Strengths</h4><ul>{evaluation.strengths.map((item, i) => <li key={i}>{item}</li>)}</ul><h4>To improve</h4><ul>{evaluation.improvements.map((item, i) => <li key={i}>{item}</li>)}</ul><h4>Missing key points</h4>{evaluation.missingPoints.length ? <ul>{evaluation.missingPoints.map((item, i) => <li key={i}>{item}</li>)}</ul> : <p>None identified</p>}<p>Job relevance: {evaluation.relevance} ({evaluation.relevanceScore}/100)</p><details><summary>Suggested answer (review before use)</summary><p className="interview-structure">{evaluation.suggestedAnswer}</p></details></div>}
        {error && <div role="alert" className="interview-error"><p>{error}</p>{retry && <Button type="button" variant="secondary" disabled={busy} onClick={() => void submitForEvaluation()}>Retry evaluation</Button>}</div>}
        {ai.loading ? <p role="status">Loading AI settings…</p> : ai.error ? <div role="alert"><p>{ai.error} <a href="#/settings">Settings</a></p><Button type="button" variant="secondary" disabled={busy} onClick={ai.reload}>Retry AI settings</Button></div> : apiConnection ? <div className="interview-consent">
          <p>Submitting an answer sends this question, its tips, the saved job description, the CV text used for this session, and your answer directly from this browser to “{apiConnection.name}” ({providerDisplayName(apiConnection.provider)}) at {apiConnection.baseURL} using {apiConnection.model}. The key stays in browser storage.</p>
          <label><input type="checkbox" checked={evalConsent} disabled={busy} onChange={event => setEvalConsent(event.target.checked)} /> <span>I consent to sending this answer to {apiConnection.name} for feedback.</span></label>
        </div> : cliConnection ? <p>CLI connection “{cliConnection.name}” is active, but AI tasks through CLI are not supported yet. Activate a BYOK connection in <a href="#/settings">Settings</a>.</p> : <p>Configure and activate a BYOK AI connection in <a href="#/settings">Settings</a> to evaluate answers.</p>}
        <div className="interview-session-actions"><Button type="button" variant="secondary" disabled={index === 0 || busy} onClick={() => navigateQuestion(index - 1)}>Previous</Button><Button type="button" disabled={!answer.trim() || busy || !evalConsent || !apiConnection || session.status !== 'in_progress' || (session.answerState[index] === 'evaluated' && answer === session.answers[index])} onClick={() => void submitForEvaluation()}>{busy ? 'Evaluating…' : 'Submit for feedback'}</Button><Button type="button" variant="secondary" disabled={index === session.result.questions.length - 1 || session.answerState[index] !== 'evaluated' || busy} onClick={() => navigateQuestion(index + 1)}>Next</Button></div>
      </section>
      <section className={`interview-tips interview-run-panel${panel('tips') ? ' active' : ''}`} role="tabpanel" aria-label="Tips">
        <h2>Interview tips</h2>{tips ? <><details open><summary>What they’re looking for</summary><p>{tips.lookingFor}</p></details><details><summary>Points to cover</summary><ul>{tips.pointsToCover.map((item, i) => <li key={i}>{item}</li>)}</ul></details><details><summary>Answer framework</summary><p>{tips.framework}</p></details><details><summary>Industry specifics</summary>{(['metrics', 'tools', 'terminology'] as const).map(name => <div key={name}><h3>{name[0].toUpperCase() + name.slice(1)}</h3>{tips.industry[name].length ? <ul>{tips.industry[name].map((item, i) => <li key={i}>{item}</li>)}</ul> : <p>Not specified</p>}</div>)}</details><details><summary>Mistakes to avoid</summary><ul>{tips.mistakes.map((item, i) => <li key={i}>{item}</li>)}</ul></details><details><summary>Pro tip</summary><p>{tips.proTip}</p></details></> : <p>Tips were not generated for this session.</p>}
      </section>
      <section className={`interview-progress interview-run-panel${panel('progress') ? ' active' : ''}`} role="tabpanel" aria-label="Progress">
        <h2>Progress: {evaluated} of {session.result.questions.length} answered</h2><p>Estimated time: {session.result.questions.length * 3} minutes</p><div className="interview-question-grid">{session.result.questions.map((item, i) => { const state = session.answerState[i] ?? 'draft'; const label = state === 'evaluated' ? 'Answered' : state === 'submitted' ? 'In progress' : 'Not answered'; return <Button key={i} type="button" variant={i === index ? 'default' : 'secondary'} aria-current={i === index ? 'step' : undefined} aria-label={`Question ${i + 1}: ${label}`} onClick={() => navigateQuestion(i)}>{i + 1}<span>{label}</span></Button>; })}</div>
      </section>
    </div>
  </div>;
}
