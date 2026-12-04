'use client';

import { useEffect, useState } from 'react';
import type { ResumeSummary, ResumeVersionDetail } from '../lib/api-contract/resumes';
import { getStoredOpenAIKey, listAIConnections, type AIConnectionSnapshot } from '../lib/ai-connections/client';
import { getCustomAIConnection, type CustomAIConnection } from '../lib/ai-connections/custom';
import { createMatchTask, deleteMatchTask, listMatchTasks, MatchError, matchJob, updateMatchTask, type MatchResult } from '../lib/ai-match/client';
import type { MatchTask } from '../lib/ai-match/contract';
import { getVersion, listResumes, listVersions } from '../lib/resumes/client';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

export function JobMatch({ jobId, description }: { jobId: string; description: string }) {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resumes, setResumes] = useState<ResumeSummary[]>([]);
  const [connections, setConnections] = useState<AIConnectionSnapshot[]>([]);
  const [custom, setCustom] = useState<CustomAIConnection | null>(null);
  const [resumeId, setResumeId] = useState('');
  const [versions, setVersions] = useState<ResumeVersionDetail[]>([]);
  const [versionId, setVersionId] = useState('');
  const [consent, setConsent] = useState(false);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [history, setHistory] = useState<MatchTask[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  async function loadHistory() {
    setHistoryLoading(true); setHistoryError('');
    try { setHistory((await listMatchTasks()).filter(task => task.jobId === jobId)); }
    catch { setHistoryError('Could not load match history.'); }
    finally { setHistoryLoading(false); }
  }
  useEffect(() => { void loadHistory(); }, [jobId]);
  const connection = connections.find(item => item.isDefault && item.model) ?? connections.find(item => item.model);

  async function open() {
    setBusy(true); setError('');
    try {
      const [savedResumes, savedConnections] = await Promise.all([listResumes(), listAIConnections()]);
      let savedCustom: CustomAIConnection | null;
      try { savedCustom = getCustomAIConnection(); }
      catch { setConsent(false); setError('Custom AI settings are invalid. Fix or clear them in AI settings before matching.'); return; }
      setResumes(savedResumes); setConnections(savedConnections); setCustom(savedCustom); setConsent(false); setOpened(true);
    } catch { setError('Could not load CVs or AI connections. Try again.'); }
    finally { setBusy(false); }
  }
  async function chooseResume(id: string) {
    setResumeId(id); setVersionId(''); setVersions([]); setConsent(false); setResult(null); setError('');
    if (!id) return;
    setBusy(true);
    try { setVersions((await listVersions(id)).filter(item => item.extractionStatus === 'ready' && item.reviewStatus === 'reviewed')); }
    catch { setResumeId(''); setError('Could not load CV versions. Select the CV again to retry.'); }
    finally { setBusy(false); }
  }
  async function run() {
    if (busy || !consent || !resumeId || !versionId || (!custom && !connection?.model)) return;
    setConsent(false); setResult(null); setError(''); setBusy(true);
    try {
      const current = getCustomAIConnection();
      if (JSON.stringify(current) !== JSON.stringify(custom)) {
        setCustom(current);
        throw new Error('AI provider settings changed. Review the destination and consent again.');
      }
      const key = custom?.apiKey ?? getStoredOpenAIKey();
      const model = custom?.model ?? connection!.model!;
      if (!key) throw new Error('No OpenAI key is stored in this browser. Configure it in AI settings.');
      const version = await getVersion(resumeId, versionId);
      if (version.extractionStatus !== 'ready' || version.reviewStatus !== 'reviewed' || !version.content) throw new Error('This CV version is no longer reviewed. Review it before matching.');
      const text = version.content.source === 'owner_edit' ? version.content.editedText : version.content.parsedText;
      if (!text?.trim()) throw new Error('This CV version has no text to match.');
      const task = await createMatchTask({ jobId, resumeId, resumeVersionId: versionId, model, consent: true });
      setHistory(current => [task, ...current]);
      let analysis: MatchResult;
      try {
        const latest = getCustomAIConnection();
        if (JSON.stringify(latest) !== JSON.stringify(custom)) {
          setCustom(latest);
          throw new Error('AI provider settings changed. Review the destination and consent again.');
        }
        analysis = await matchJob({ key, model, job: description, resume: text, baseURL: custom?.baseURL, responseFormat: custom?.responseFormat });
      }
      catch (reason) {
        try {
          const failed = await updateMatchTask(task.id, { failureCode: reason instanceof MatchError ? reason.code : 'internal_error' });
          setHistory(current => current.map(item => item.id === task.id ? failed : item));
        } catch { setHistoryError('Could not save the failure status; the task may remain pending.'); }
        throw reason;
      }
      const completed = await updateMatchTask(task.id, { result: { criteria: analysis.criteria } });
      setHistory(current => current.map(item => item.id === task.id ? completed : item));
      setResult({ criteria: analysis.criteria, score: completed.score });
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Match could not be completed.'); }
    finally { setBusy(false); }
  }
  return <Card><CardHeader><CardTitle>CV match</CardTitle></CardHeader><CardContent>
    <p>Compare a reviewed CV version with this saved job. Match results and their quoted evidence are saved in your history.</p>
    {!opened ? <Button type="button" onClick={() => void open()} disabled={busy}>{busy ? 'Loading…' : 'Prepare match'}</Button> : <div className="entry-form">
      {!resumes.length && <p>No CVs found. Add and review a CV first.</p>}
      {!custom && !connection && <p>Configure an OpenAI model and key in AI settings first.</p>}
      <label className="form-field">CV<select value={resumeId} disabled={busy} onChange={event => void chooseResume(event.target.value)}><option value="">Select CV</option>{resumes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {resumeId && <label className="form-field">Reviewed version<select value={versionId} disabled={busy} onChange={event => { setVersionId(event.target.value); setConsent(false); setResult(null); }}><option value="">Select reviewed version</option>{versions.map(item => <option key={item.id} value={item.id}>Version {item.version} · {item.document.filename}</option>)}</select>{!versions.length && !busy && <small>No reviewed versions available. Review a version first.</small>}</label>}
      <p>Each analysis sends the full saved job description and selected reviewed CV text directly from your browser to {custom ? `the custom provider at ${custom.baseURL} using ${custom.model}` : `OpenAI at https://api.openai.com/v1${connection?.model ? ` using ${connection.model}` : ''}`}. This leaves your machine; retention is governed by the provider&apos;s terms. Your browser-stored API key is exposed to browser scripts and extensions; it is not sent to the Lokr server.</p>
      <label><input type="checkbox" checked={consent} disabled={busy} onChange={event => { let current: CustomAIConnection | null; try { current = getCustomAIConnection(); } catch { setConsent(false); setError('Custom AI settings are invalid. Fix or clear them in AI settings before matching.'); return; } if (JSON.stringify(current) !== JSON.stringify(custom)) { setCustom(current); setConsent(false); setError('AI provider settings changed. Review the destination and consent again.'); return; } setConsent(event.target.checked); }} /> I consent to sending this CV and job description to {custom ? 'this custom provider' : 'OpenAI'} for this analysis.</label>
      <Button type="button" onClick={() => void run()} disabled={busy || !consent || !versionId || (!custom && !connection)}>{busy ? 'Working…' : 'Send and analyze'}</Button>
    </div>}
    {busy && <p role="status">Working…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <section aria-label="Match history"><h3>Match history</h3>
      {historyLoading ? <p role="status">Loading match history…</p> : historyError ? <div role="alert"><p>{historyError}</p><Button type="button" variant="secondary" onClick={() => void loadHistory()}>Retry</Button></div> : !history.length ? <p>No saved matches for this job.</p> : <ul>{history.map(task => <li key={task.id}>
        <p>{task.resumeLabel} · Version {task.resumeVersion} · {task.model} · {new Date(task.createdAt).toLocaleString()} · {task.status}{task.status === 'completed' ? ` · ${task.score === null ? 'score unavailable' : `${task.score}%`}` : task.failureCode ? ` · ${task.failureCode.replaceAll('_', ' ')}` : ''}</p>
        {task.status === 'completed' && task.result && <ul>{task.result.criteria.map(item => <li key={item.requirement}><strong>{item.status.replace('_', ' ')}</strong> — Job: “{item.requirement}”{item.evidence && <> · CV: “{item.evidence}”</>}</li>)}</ul>}
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void (async () => { setBusy(true); setHistoryError(''); try { await deleteMatchTask(task.id); setHistory(current => current.filter(item => item.id !== task.id)); setResult(null); } catch { setHistoryError('Could not delete the match.'); } finally { setBusy(false); } })()}>Delete match</Button>
      </li>)}</ul>}
    </section>
    {result && <section aria-label="Match result"><h3>Heuristic match: {result.score === null ? 'not available' : `${result.score}%`}</h3><p>Equal-weighted criteria: supported = 1, partial = 0.5, not found = 0; unclear is excluded. This is not an ATS score or a hiring prediction. AI assessments and quoted evidence require your review.</p><ul>{result.criteria.map(item => <li key={item.requirement}><p><strong>{item.status.replace('_', ' ')}</strong> — Job: “{item.requirement}”</p>{item.evidence && <p>CV: “{item.evidence}”</p>}</li>)}</ul></section>}
  </CardContent></Card>;
}
