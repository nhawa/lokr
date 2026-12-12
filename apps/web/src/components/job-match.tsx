'use client';

import { useEffect, useRef, useState } from 'react';
import type { ResumeSummary, ResumeVersionDetail } from '../lib/api-contract/resumes';
import { getStoredOpenAIKey, listAIConnections, type AIConnectionSnapshot } from '../lib/ai-connections/client';
import { getCustomAIConnection, type CustomAIConnection } from '../lib/ai-connections/custom';
import { createMatchTask, deleteMatchTask, listMatchTasks, MatchError, matchJob, updateMatchTask, type MatchResult, type ProviderMatchResult } from '../lib/ai-match/client';
import type { MatchDiagnostic, MatchTask } from '../lib/ai-match/contract';
import { getVersion, listResumes, listVersions } from '../lib/resumes/client';
import type { TailoringFocus } from '../lib/tailoring/client';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { TailoringFocusButton, useTailoringFocusSelection } from './tailoring-focus';

const diagnosticHelp: Record<MatchDiagnostic, string> = {
  response_json: 'The provider response was not valid JSON.',
  response_envelope: 'The provider response did not contain the expected message.',
  analysis_json: 'The analysis in the provider message was not valid JSON.',
  analysis_schema: 'The analysis did not match the required criteria format.',
  job_quote_mismatch: 'A criterion was not an exact quote from the saved job description.',
  duplicate_requirement: 'The provider repeated a job requirement.',
  cv_quote_mismatch: 'A CV quotation could not be verified.',
  unexpected_cv_evidence: 'The provider supplied evidence for a criterion marked not found or unclear.',
};

function MatchCriteria({ criteria, resumeVersionId, focus, onSelect, unverifiedEvidence }: { criteria: MatchResult['criteria']; resumeVersionId: string; focus: TailoringFocus[]; onSelect?: (requirement: string, resumeVersionId: string) => void; unverifiedEvidence?: ProviderMatchResult['unverifiedEvidence'] }) {
  return <ul className="grid min-w-0 gap-3">{criteria.map(item => <li key={item.requirement} className="grid min-w-0 gap-3 rounded-lg border border-neutral-200 p-4">
    <Badge variant={item.status === 'supported' ? 'success' : item.status === 'partial' ? 'warning' : 'default'} className="capitalize">{item.status.replace('_', ' ')}</Badge>
    <div className="grid min-w-0 gap-1"><p className="text-xs font-medium text-neutral-500">Job requirement</p><p className="break-words">“{item.requirement}”</p></div>
    {item.evidence && <div className="grid min-w-0 gap-1"><p className="text-xs font-medium text-neutral-500">CV evidence</p><p className="break-words">“{item.evidence}”</p></div>}
    {item.evidenceIssue && <p className="text-sm text-amber-800">The AI’s evidence could not be verified against the CV. This criterion is unclear and excluded from the score.</p>}
    {item.evidenceIssue && (unverifiedEvidence?.some(entry => entry.requirement === item.requirement)
      ? <details className="text-sm"><summary className="cursor-pointer font-medium">Inspect the AI quote</summary><p className="mt-2">The AI quote below did not match the reviewed CV. Compare it with that CV; wording and capitalization must match, although bold markers and whitespace can differ. This unverified text is visible only until you leave or rerun the analysis; it is not saved.</p><p className="mt-2 whitespace-pre-wrap break-words"><span className="font-medium">Unverified AI quote: </span>{unverifiedEvidence.find(entry => entry.requirement === item.requirement)?.quote || '(No quote supplied)'}</p></details>
      : <p className="text-sm text-neutral-600">The AI quote was not saved. Run a new analysis to inspect any new mismatch.</p>)}
    {onSelect && <div><TailoringFocusButton requirement={item.requirement} resumeVersionId={resumeVersionId} focus={focus} onSelect={onSelect} /></div>}
  </li>)}</ul>;
}

export function JobMatch({ jobId, description, focus, onFocusChange, applicationVersionId }: { jobId: string; description: string; focus: TailoringFocus[]; onFocusChange: (focus: TailoringFocus[]) => void; applicationVersionId?: string }) {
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
  const [result, setResult] = useState<{ match: ProviderMatchResult; resumeVersionId: string } | null>(null);
  const { focusError, selectFocus } = useTailoringFocusSelection(focus, onFocusChange);
  const [history, setHistory] = useState<MatchTask[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const scope = useRef({ jobId, applicationVersionId });
  if (scope.current.jobId !== jobId || scope.current.applicationVersionId !== applicationVersionId) scope.current = { jobId, applicationVersionId };
  useEffect(() => {
    scope.current = { jobId, applicationVersionId };
    return () => { scope.current = { jobId: '', applicationVersionId: undefined }; };
  }, [jobId, applicationVersionId]);
  async function loadHistory(isActive: () => boolean = () => true) {
    setHistoryLoading(true); setHistoryError('');
    try { const tasks = await listMatchTasks(); if (isActive()) setHistory(tasks.filter(task => task.jobId === jobId)); }
    catch { if (isActive()) setHistoryError('Could not load match history.'); }
    finally { if (isActive()) setHistoryLoading(false); }
  }
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => { void loadHistory(() => active); }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [jobId, applicationVersionId]);
  const connection = connections.find(item => item.isDefault && item.model) ?? connections.find(item => item.model);

  async function open() {
    const currentScope = scope.current;
    const isActive = () => scope.current === currentScope;
    setBusy(true); setError('');
    try {
      const [savedResumes, savedConnections] = await Promise.all([listResumes(), listAIConnections()]);
      let savedCustom: CustomAIConnection | null;
      try { savedCustom = getCustomAIConnection(); }
      catch { if (isActive()) { setConsent(false); setError('Custom AI settings are invalid. Fix or clear them in AI settings before matching.'); } return; }
      let sourceResume: ResumeSummary | undefined;
      let sourceVersions: ResumeVersionDetail[] = [];
      if (applicationVersionId) {
        for (const resume of savedResumes) {
          const candidates = (await listVersions(resume.id)).filter(item => item.extractionStatus === 'ready' && item.reviewStatus === 'reviewed');
          const version = candidates.find(item => item.id === applicationVersionId);
          if (version) { sourceResume = resume; sourceVersions = candidates; break; }
        }
      }
      if (!isActive()) return;
      setResumes(savedResumes); setConnections(savedConnections); setCustom(savedCustom); setConsent(false);
      if (sourceResume) { setResumeId(sourceResume.id); setVersions(sourceVersions); setVersionId(applicationVersionId!); }
      setOpened(true);
    } catch { if (isActive()) setError(applicationVersionId ? 'Could not load the application’s source CV version or AI connections. Try again.' : 'Could not load CVs or AI connections. Try again.'); }
    finally { if (isActive()) setBusy(false); }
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
    const currentScope = scope.current;
    const isActive = () => scope.current === currentScope;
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
      if (!isActive()) return;
      let task: MatchTask;
      try { task = await createMatchTask({ jobId, resumeId, resumeVersionId: versionId, model, consent: true }); }
      catch (reason) {
        if (applicationVersionId) throw new Error(`${reason instanceof Error ? reason.message : 'Could not start the match.'} If the job or source CV is archived, restore it before retrying.`);
        throw reason;
      }
      if (!isActive()) return;
      setHistory(current => [task, ...current]);
      let analysis: ProviderMatchResult;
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
          const failed = await updateMatchTask(task.id, { failureCode: reason instanceof MatchError ? reason.code : 'internal_error', ...(reason instanceof MatchError && reason.diagnostic ? { diagnostic: reason.diagnostic } : {}) });
          setHistory(current => current.map(item => item.id === task.id ? failed : item));
        } catch { setHistoryError('Could not save the failure status; the task may remain pending.'); }
        throw reason;
      }
      const completed = await updateMatchTask(task.id, { result: { criteria: analysis.criteria } });
      if (isActive()) {
        setHistory(current => current.map(item => item.id === task.id ? completed : item));
        setResult({ match: { ...analysis, score: completed.score }, resumeVersionId: task.resumeVersionId });
      }
    } catch (reason) { if (isActive()) setError(reason instanceof MatchError && reason.diagnostic ? `${reason.message} ${diagnosticHelp[reason.diagnostic]} (${reason.diagnostic}) Try again or select another provider or model.` : reason instanceof Error ? reason.message : 'Match could not be completed.'); }
    finally { if (isActive()) setBusy(false); }
  }
  return <Card><CardHeader><CardTitle>CV match</CardTitle></CardHeader><CardContent className="grid min-w-0 gap-5">
    <p>{applicationVersionId ? 'Compare a reviewed source CV with this saved job. Choosing another CV does not change the CV attached to the application; its verdict uses the attached source version. Tailored CV attachments are not analyzed. Match results and their quoted evidence are saved in your history.' : 'Compare a reviewed CV version with this saved job. Match results and their quoted evidence are saved in your history.'}</p>
    {!applicationVersionId && <p className="text-sm text-neutral-600">Choose requirements as a focus for Tailored CV, then edit them to accurately describe your own experience and confirm every point before generation. A job requirement is not CV evidence. Claims not supported by the CV remain unverified and require review before export; dates and companies must still be validated against the source CV.</p>}
    {!applicationVersionId && focusError && <p className="form-error" role="alert">{focusError}</p>}
    {!opened ? <div><Button type="button" onClick={() => void open()} disabled={busy}>{busy ? 'Loading…' : 'Prepare match'}</Button></div> : <div className="entry-form gap-4">
      {!resumes.length && <p>No CVs found. Add and review a CV first.</p>}
      {!custom && !connection && <p>Configure an OpenAI model and key in AI settings first.</p>}
      <label className="form-field">{applicationVersionId ? 'Source CV' : 'CV'}<select value={resumeId} disabled={busy} onChange={event => void chooseResume(event.target.value)}><option value="">Select CV</option>{resumes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {resumeId && <label className="form-field">Reviewed version<select value={versionId} disabled={busy} onChange={event => { setVersionId(event.target.value); setConsent(false); setResult(null); }}><option value="">Select reviewed version</option>{versions.map(item => <option key={item.id} value={item.id}>Version {item.version} · {item.document.filename}</option>)}</select>{!versions.length && !busy && <small>No reviewed versions available. Review a version first.</small>}</label>}
      <p>Each analysis sends the full saved job description and selected reviewed CV text directly from your browser to {custom ? `the custom provider at ${custom.baseURL} using ${custom.model}` : `OpenAI at https://api.openai.com/v1${connection?.model ? ` using ${connection.model}` : ''}`}. This leaves your machine; retention is governed by the provider&apos;s terms. Your browser-stored API key is exposed to browser scripts and extensions; it is not sent to the Lokr server.</p>
      <label><input type="checkbox" checked={consent} disabled={busy} onChange={event => { let current: CustomAIConnection | null; try { current = getCustomAIConnection(); } catch { setConsent(false); setError('Custom AI settings are invalid. Fix or clear them in AI settings before matching.'); return; } if (JSON.stringify(current) !== JSON.stringify(custom)) { setCustom(current); setConsent(false); setError('AI provider settings changed. Review the destination and consent again.'); return; } setConsent(event.target.checked); }} /> I consent to sending this CV and job description to {custom ? 'this custom provider' : 'OpenAI'} for this analysis.</label>
      <Button type="button" onClick={() => void run()} disabled={busy || !consent || !versionId || (!custom && !connection)}>{busy ? 'Working…' : 'Send and analyze'}</Button>
    </div>}
    {busy && <p role="status">Working…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {result && <section aria-label="Match result" className="grid min-w-0 gap-4 border-t border-neutral-200 pt-5">
      <div className="grid gap-2"><h3 className="text-base font-semibold">Heuristic match: {result.match.score === null ? 'not available' : `${result.match.score}%`}</h3><p className="text-sm text-neutral-600">Equal-weighted criteria: supported = 1, partial = 0.5, not found = 0; unclear is excluded. This is not an ATS score or a hiring prediction. AI assessments and quoted evidence require your review.</p></div>
      <p className="text-sm text-neutral-600">{result.match.criteria.filter(item => item.status !== 'unclear').length} of {result.match.criteria.length} criteria included in the score.</p>
      <MatchCriteria criteria={result.match.criteria} resumeVersionId={result.resumeVersionId} focus={focus} onSelect={applicationVersionId ? undefined : selectFocus} unverifiedEvidence={result.match.unverifiedEvidence} />
    </section>}
    <section aria-label="Match history" className="grid min-w-0 gap-3 border-t border-neutral-200 pt-5"><h3 className="text-base font-semibold">Match history</h3>
      {historyLoading ? <p role="status">Loading match history…</p> : historyError ? <div role="alert"><p>{historyError}</p><Button type="button" variant="secondary" onClick={() => void loadHistory()}>Retry</Button></div> : !history.length ? <p>No saved matches for this job.</p> : <ul className="grid min-w-0 gap-4">{history.map(task => <li key={task.id} className="grid min-w-0 gap-4 rounded-lg border border-neutral-200 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="grid min-w-0 gap-1"><p className="break-words font-medium">{task.resumeLabel} · Version {task.resumeVersion}</p><p className="break-words text-sm text-neutral-500">{task.model} · {new Date(task.createdAt).toLocaleString()}</p></div><div className="flex flex-wrap items-center gap-2"><Badge className="capitalize">{task.status}</Badge>{task.status === 'completed' && <Badge>{task.score === null ? 'Score unavailable' : `${task.score}%`}</Badge>}</div></div>
        {task.failureCode && <p className="text-sm text-neutral-600">{task.failureCode.replaceAll('_', ' ')}</p>}
        {task.status === 'completed' && task.result && <details className="grid min-w-0"><summary className="cursor-pointer text-sm font-medium">Match details</summary><div className="mt-3"><MatchCriteria criteria={task.result.criteria} resumeVersionId={task.resumeVersionId} focus={focus} onSelect={applicationVersionId ? undefined : selectFocus} /></div></details>}
        <div><Button type="button" variant="secondary" disabled={busy} onClick={() => void (async () => { setBusy(true); setHistoryError(''); try { await deleteMatchTask(task.id); setHistory(current => current.filter(item => item.id !== task.id)); setResult(null); } catch { setHistoryError('Could not delete the match.'); } finally { setBusy(false); } })()}>Delete match</Button></div>
      </li>)}</ul>}
    </section>
    {!applicationVersionId && focus.length > 0 && <section aria-label="Selected tailoring focus" className="sticky bottom-0 z-10 grid min-w-0 gap-2 rounded-lg border border-neutral-200 bg-white p-4 shadow-lg"><h3 className="text-base font-semibold">Selected tailoring focus ({focus.length}/12)</h3><ul className="grid max-h-[min(40vh,20rem)] gap-2 overflow-y-auto">{focus.map(entry => <li key={JSON.stringify([entry.resumeVersionId, entry.requirement])} className="flex min-w-0 flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words">{entry.requirement}</span><Button type="button" variant="secondary" aria-label={`Remove tailoring focus for ${entry.requirement}`} onClick={() => selectFocus(entry.requirement, entry.resumeVersionId)}>Remove</Button></li>)}</ul></section>}
  </CardContent></Card>;
}
