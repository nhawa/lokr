'use client';

import { useEffect, useRef, useState } from 'react';
import { getStoredOpenAIKey, listAIConnections } from '../lib/ai-connections/client';
import { getCustomAIConnection, type CustomAIConnection } from '../lib/ai-connections/custom';
import type { ResumeSummary, ResumeVersionDetail } from '../lib/api-contract/resumes';
import { getVersion, listResumes, listVersions } from '../lib/resumes/client';
import {
  createTailoredDraft, deleteTailoredDraft, exportTailoredDraft, generateTailoredDraft, getTailoredDraft,
  listTailoredDrafts, reviewTailoredDraft, saveTailoredDraft,
  type CreateTailoredDraftInput, type TailoredBlock, type TailoredDraft, type TailoredDraftSummary,
} from '../lib/tailoring/client';
import { tailoredDraftEditBlocksSchema } from '../lib/tailoring/contract';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

type SourceOptions = { resumes: ResumeSummary[]; openAIModel: string | null; custom: CustomAIConnection | null };
type Editor = { draft: TailoredDraft } | { input: Omit<CreateTailoredDraftInput, 'blocks'>; sourceText: string; blocks: TailoredBlock[] };
type Row = { id: number; text: string };
type HistoryEntry = Pick<TailoredDraftSummary, 'id' | 'createdAt' | 'reviewedAt' | 'model'>;
type Props = { jobId: string; description: string };

export function TailoredCv(props: Props) {
  return <TailoredCvForJob key={props.jobId} {...props} />;
}

function TailoredCvForJob({ jobId, description }: Props) {
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [sources, setSources] = useState<SourceOptions | null>(null);
  const [resumeId, setResumeId] = useState('');
  const [versions, setVersions] = useState<ResumeVersionDetail[]>([]);
  const [versionId, setVersionId] = useState('');
  const [consent, setConsent] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [focusEditor, setFocusEditor] = useState(0);
  const editorField = useRef<HTMLFieldSetElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const nextRow = useRef(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadingHistory = !history && !historyError;
  const saved = editor && 'draft' in editor ? editor.draft : null;
  const baseline = editor && ('draft' in editor ? editor.draft.blocks : editor.blocks);
  const sourceText = editor && ('draft' in editor ? editor.draft.sourceText : editor.sourceText);
  const dirty = !!editor && (!saved || rows.length !== saved.blocks.length || rows.some((row, index) => row.text !== saved.blocks[index].text));
  const showReviewed = !!saved?.reviewedAt && !dirty;

  useEffect(() => {
    const controller = new AbortController();
    listTailoredDrafts(jobId, controller.signal).then(data => {
      if (!controller.signal.aborted) setHistory(data);
    }).catch(reason => {
      if (!controller.signal.aborted) setHistoryError(reason instanceof Error ? reason.message : 'Could not load draft history.');
    });
    return () => controller.abort();
  }, [jobId, historyAttempt]);

  useEffect(() => {
    if (focusEditor) editorField.current?.focus();
  }, [focusEditor]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ''; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function perform(message: string, run: () => Promise<void>) {
    if (busy) return;
    setBusy(message); setError(''); setNotice('');
    try { await run(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Tailored CV request could not be completed.'); }
    finally { setBusy(''); }
  }

  function openEditor(value: Editor) {
    setEditor(value);
    setRows(('draft' in value ? value.draft.blocks : value.blocks).map(({ text }) => ({ id: nextRow.current++, text })));
    setConfirmed(false);
  }

  function acceptSaved(draft: TailoredDraft) {
    const { id, createdAt, reviewedAt, model } = draft;
    const summary = { id, createdAt, reviewedAt, model };
    setHistory(items => items?.some(item => item.id === draft.id)
      ? items.map(item => item.id === draft.id ? summary : item)
      : [summary, ...(items ?? [])]);
    openEditor({ draft });
  }

  function openGenerator() {
    setGeneratorOpen(true);
    setSources(null); setResumeId(''); setVersionId(''); setVersions([]); setConsent(false);
    void perform('Loading CVs and AI settings…', async () => {
      const [resumes, connections] = await Promise.all([listResumes(), listAIConnections()]);
      const connection = connections.find(item => item.isDefault && item.model) ?? connections.find(item => item.model);
      setSources({ resumes, openAIModel: connection?.model ?? null, custom: getCustomAIConnection() });
    });
  }

  function chooseResume(id: string) {
    setResumeId(id); setVersionId(''); setVersions([]); setConsent(false);
    if (!id) return;
    void perform('Loading reviewed versions…', async () => {
      try {
        setVersions((await listVersions(id)).filter(version => version.extractionStatus === 'ready' && version.reviewStatus === 'reviewed'));
      } catch (reason) {
        setResumeId('');
        throw reason;
      }
    });
  }

  function generate() {
    const model = sources?.custom?.model ?? sources?.openAIModel;
    if (!sources || !model || !resumeId || !versionId || !description.trim() || !consent) return;
    if (dirty && !window.confirm('Replace the unsaved tailored CV changes if generation succeeds?')) return;
    setConsent(false);
    void perform('Generating draft with AI provider…', async () => {
      const key = sources.custom?.apiKey ?? getStoredOpenAIKey();
      const version = await getVersion(resumeId, versionId);
      if (version.extractionStatus !== 'ready' || version.reviewStatus !== 'reviewed' || !version.content) {
        throw new Error('This CV version is no longer ready and reviewed. Select another reviewed version.');
      }
      const cv = version.content.source === 'owner_edit' ? version.content.editedText : version.content.parsedText;
      if (!cv?.trim()) throw new Error('The reviewed CV version has no text.');
      const current = getCustomAIConnection();
      if (current?.baseURL !== sources.custom?.baseURL || current?.model !== sources.custom?.model || current?.apiKey !== sources.custom?.apiKey || current?.responseFormat !== sources.custom?.responseFormat) {
        setSources({ ...sources, custom: current });
        throw new Error('AI provider settings changed. Review the destination and consent again.');
      }
      if (!key) throw new Error('No API key is saved in this browser. Add it in Settings.');
      const blocks = await generateTailoredDraft({ key, model, baseURL: sources.custom?.baseURL, responseFormat: sources.custom?.responseFormat, job: description, cv, consent: true });
      setFocusEditor(value => value + 1);
      openEditor({ input: { jobId, resumeId, resumeVersionId: version.id, sourceRevision: version.content.revision, model, consent: true }, sourceText: cv, blocks });
      setGeneratorOpen(false);
      setNotice('Draft generated. Compare it with the source, then save it.');
    });
  }

  function save() {
    if (!editor || !dirty) return;
    const parsed = tailoredDraftEditBlocksSchema.safeParse(rows.map(({ text }) => ({ text })));
    if (!parsed.success) {
      setError('Use 1–50 nonempty blocks of at most 4,000 characters each and no more than 100,000 characters total, including spacing between blocks.');
      return;
    }
    void perform('Saving draft…', async () => {
      if ('draft' in editor) {
        acceptSaved(await saveTailoredDraft(editor.draft.id, editor.draft.revision, parsed.data));
      } else {
        const blocks = parsed.data.map(({ text }, index) => ({ text, evidence: text === editor.blocks[index]?.text ? editor.blocks[index].evidence : null }));
        acceptSaved(await createTailoredDraft({ ...editor.input, blocks }));
      }
      setNotice('Draft saved. Review every claim before exporting.');
    });
  }

  function openDraft(id: string) {
    if (dirty && !window.confirm('Discard unsaved tailored CV changes if the saved draft opens?')) return;
    void perform('Opening draft…', async () => {
      openEditor({ draft: await getTailoredDraft(id) });
      setGeneratorOpen(false);
      setConsent(false);
      setFocusEditor(value => value + 1);
    });
  }

  return <Card>
    <CardHeader><CardTitle>Tailored CV</CardTitle></CardHeader>
    <CardContent className="grid min-w-0 gap-5">
      <p>Draft a CV for this job without changing the original. You can compare, edit, review, and export the draft as a PDF.</p>
      {!description.trim() && <p>Save a job description before generating a draft.</p>}
      {!generatorOpen ? <div><Button type="button" variant="secondary" disabled={!!busy || !description.trim()} onClick={openGenerator}>Create tailored draft</Button></div> : <fieldset disabled={!!busy} className="min-w-0">
        {sources ? <>
          {!sources.resumes.length && <p>No CVs found. <a href="#/cv">Upload and review a CV</a> first.</p>}
          {!sources.custom && !sources.openAIModel && <p>Configure an AI model and browser key in <a href="#/settings">Settings</a> to generate a draft.</p>}
          {sources.resumes.length > 0 && <>
            <label className="form-field select-wrap">Source CV<select value={resumeId} onChange={event => chooseResume(event.target.value)}>
              <option value="">Choose a CV</option>
              {sources.resumes.map(resume => <option key={resume.id} value={resume.id}>{resume.label}</option>)}
            </select></label>
            {resumeId && (versions.length ? <label className="form-field select-wrap">Reviewed version<select value={versionId} onChange={event => { setVersionId(event.target.value); setConsent(false); }}>
              <option value="">Choose a reviewed version</option>
              {versions.map(version => <option key={version.id} value={version.id}>Version {version.version} · {version.document.filename}</option>)}
            </select></label> : !busy && <p>This CV has no versions that are ready and reviewed.</p>)}
          </>}
          {(sources.custom || sources.openAIModel) && <div className="job-source">
            <p>The selected CV text and this saved job description leave your machine and go directly from this browser to {sources.custom ? 'your custom AI provider' : 'OpenAI'} at {sources.custom?.baseURL ?? 'https://api.openai.com/v1'} using model {sources.custom?.model ?? sources.openAIModel}. {sources.custom ? 'Your provider’s processing and retention terms apply.' : 'OpenAI’s processing and retention terms apply.'} The key stays in browser storage and is not sent to Lokr, but browser scripts and extensions may be able to access it. Saving a draft stores its text, supporting quotes, and a snapshot of the source CV in Lokr.</p>
            <label className="mt-3 flex items-start gap-2"><input className="mt-1" type="checkbox" checked={consent} disabled={!versionId} onChange={event => setConsent(event.target.checked)} />I agree to send this CV text and job description to {sources.custom ? 'this provider' : 'OpenAI'} to generate a draft.</label>
          </div>}
        </> : !busy && <Button type="button" variant="secondary" onClick={openGenerator}>Retry loading CVs and settings</Button>}
        <div className="heading-actions">
          {sources && <Button type="button" disabled={!!busy || !versionId || !(sources.custom || sources.openAIModel) || !consent || !description.trim()} onClick={generate}>Generate draft</Button>}
          <Button type="button" variant="secondary" disabled={!!busy} onClick={() => { setGeneratorOpen(false); setConsent(false); setError(''); }}>Cancel generation</Button>
        </div>
      </fieldset>}

      {busy && <p role="status">{busy}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {editor && <fieldset ref={editorField} tabIndex={-1} disabled={!!busy} className="grid min-w-0 gap-4">
        <legend className="mb-2 font-semibold">Draft editor</legend>
        <p>{showReviewed ? 'Reviewed and ready to export.' : dirty ? 'Unsaved changes. Save before reviewing or downloading.' : 'Saved. Review every claim before exporting.'}</p>
        <div className="two-up items-start">
          <section className="min-w-0">
            <h3 className="font-semibold">Source CV snapshot</h3>
            <p className="muted">The reviewed CV text used to generate this draft. Editing the draft does not change it.</p>
            <div className="mt-3 max-h-[32rem] overflow-auto rounded-md border p-3" tabIndex={0} role="region" aria-label="Source CV snapshot text">
              <p className="preview-copy [overflow-wrap:anywhere]">{sourceText}</p>
            </div>
          </section>
          <section className="min-w-0">
            <h3 className="font-semibold">Tailored draft</h3>
            <p className="muted">Use plain text. Keep section headings and bullets on their own lines.</p>
            <ol className="my-3 grid gap-3">
              {rows.map((row, index) => {
                const original = baseline?.[index];
                const evidence = original?.text === row.text ? original.evidence : null;
                return <li key={row.id} className="min-w-0 rounded-md border p-3">
                  <label className="form-field">Draft block {index + 1}<textarea value={row.text} maxLength={4000} onChange={event => {
                    const text = event.target.value;
                    setRows(items => items.map(item => item.id === row.id ? { ...item, text } : item));
                    setConfirmed(false);
                  }} /></label>
                  {evidence ? <div className="mb-3"><p className="muted">Exact source quote (check that it supports this block):</p><blockquote className="preview-copy [overflow-wrap:anywhere]">{evidence}</blockquote></div>
                    : <p className="muted mb-3">Needs confirmation: no verified source quote.</p>}
                  <Button type="button" variant="secondary" disabled={!!busy || rows.length === 1} onClick={() => { setRows(items => items.filter(item => item.id !== row.id)); setConfirmed(false); }}>Remove block {index + 1}</Button>
                </li>;
              })}
            </ol>
            <Button type="button" variant="secondary" disabled={!!busy || rows.length >= 50} onClick={() => {
              const row = { id: nextRow.current++, text: '' };
              setRows(items => [...items, row]); setConfirmed(false);
            }}>Add block</Button>
          </section>
        </div>
        {saved && !dirty && !showReviewed && <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I confirm every claim in this saved draft is truthful, including claims with no verified source quote.</label>}
        <div className="heading-actions">
          <Button type="button" disabled={!!busy || !dirty || loadingHistory} onClick={save}>Save draft</Button>
          {dirty && <Button type="button" variant="secondary" disabled={!!busy} onClick={() => {
            if (!window.confirm('Discard unsaved tailored CV changes?')) return;
            if (saved) openEditor({ draft: saved }); else setEditor(null);
            setError(''); setNotice('');
          }}>Discard changes</Button>}
          <Button type="button" variant="secondary" disabled={!!busy || !saved || dirty || showReviewed || !confirmed || loadingHistory} onClick={() => {
            if (!saved || dirty || !confirmed || showReviewed) return;
            void perform('Reviewing draft…', async () => {
              acceptSaved(await reviewTailoredDraft(saved.id, saved.revision));
              setNotice('Draft reviewed. You can now download the PDF.');
            });
          }}>Mark draft reviewed</Button>
          <Button type="button" variant="secondary" disabled={!!busy || !showReviewed} onClick={() => {
            if (!saved || !showReviewed) return;
            void perform('Preparing PDF…', async () => {
              const url = URL.createObjectURL(await exportTailoredDraft(saved.id, saved.revision));
              const link = document.createElement('a');
              link.href = url;
              link.download = 'tailored-cv.pdf';
              document.body.append(link);
              link.click();
              link.remove();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            });
          }}>Download PDF</Button>
          {saved && <Button type="button" variant="secondary" disabled={!!busy || loadingHistory} onClick={() => {
            if (!window.confirm(dirty ? 'Delete this saved draft and discard your unsaved changes?' : 'Delete this saved draft?')) return;
            void perform('Deleting draft…', async () => {
              await deleteTailoredDraft(saved.id);
              setHistory(items => (items ?? []).filter(item => item.id !== saved.id));
              setEditor(null);
              setNotice('Draft deleted. The original CV is unchanged.');
            });
          }}>Delete draft</Button>}
        </div>
      </fieldset>}

      <section>
        <h3 className="mb-2 font-semibold">Draft history</h3>
        {historyError && <div role="alert"><p>{historyError}</p><Button type="button" variant="secondary" disabled={!!busy} onClick={() => { setHistory(null); setHistoryError(''); setHistoryAttempt(value => value + 1); }}>Retry loading draft history</Button></div>}
        {loadingHistory && <p role="status">Loading draft history…</p>}
        {history?.length === 0 && !historyError && <p>No saved drafts for this job.</p>}
        {!!history?.length && <ul className="item-list">{history.map(draft => <li className="imported-artifact" key={draft.id}>
          <div className="imported-artifact-meta">
            <time dateTime={draft.createdAt}>{new Date(draft.createdAt).toLocaleString()}</time>
            <span className="pill">{draft.reviewedAt ? 'Reviewed' : 'Needs review'}</span>
            <span>{draft.model}</span>
          </div>
          <div><Button type="button" variant="secondary" aria-current={saved?.id === draft.id ? 'true' : undefined} disabled={!!busy} onClick={() => openDraft(draft.id)}>Open draft</Button></div>
        </li>)}</ul>}
      </section>
    </CardContent>
  </Card>;
}
