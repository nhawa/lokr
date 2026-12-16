'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { getStoredOpenAIKey, listAIConnections } from '../lib/ai-connections/client';
import { getCustomAIConnection, type CustomAIConnection } from '../lib/ai-connections/custom';
import type { ResumeSummary, ResumeVersionDetail } from '../lib/api-contract/resumes';
import { getVersion, listResumes, listVersions } from '../lib/resumes/client';
import {
  createTailoredDraft, deleteTailoredDraft, exportTailoredDraft, generateTailoredDraft, getTailoredDraft,
  listTailoredDrafts, reviewTailoredDraft, saveTailoredDraft, TailoringValidationError,
  type CreateTailoredDraftInput, type TailoredBlock, type TailoredDraft, type TailoredDraftSummary, type TailoringFocus,
} from '../lib/tailoring/client';
import { tailoredDraftEditBlocksSchema } from '../lib/tailoring/contract';
import { splitTailoredBlocks } from '../lib/tailoring/split-blocks';
import { sourceExperienceHeader } from '../lib/tailoring/source-dates';
import { splitSourceDates } from '../lib/tailoring/date-tokens';
import { rewriteTailoredBlock } from '../lib/tailoring/rewrite';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { CvPreview } from './cv-preview';
import { CvPreviewDialog } from './cv-preview-dialog';
import { CoverLetterDialog } from './cover-letter-dialog';

type SourceOptions = { resumes: ResumeSummary[]; openAIModel: string | null; custom: CustomAIConnection | null };
type Editor = { draft: TailoredDraft } | { input: Omit<CreateTailoredDraftInput, 'blocks'>; sourceText: string; blocks: TailoredBlock[] };
type Row = { id: number; text: string; label: string; hidden?: boolean; clearEvidence?: boolean; structure?: TailoredBlock['structure']; originalIndex?: number };
type HistoryEntry = Pick<TailoredDraftSummary, 'id' | 'createdAt' | 'reviewedAt' | 'model' | 'revision'>;
const generatingDraft = 'Generating draft with AI provider…';
type Props = {
  jobId: string; description: string; focus: TailoringFocus[]; onFocusChange: (focus: TailoringFocus[]) => void;
  mode?: 'job' | 'studio'; renderJobPicker?: (canSwitch: () => boolean) => ReactNode; onDraftsEmpty?: () => void; coverLetterHref?: string; attachedDraft?: { draftId: string; revision: string } | null;
};

export function TailoredCv(props: Props) {
  return <TailoredCvForJob key={props.jobId} {...props} />;
}

function TailoredCvForJob({ jobId, description, focus, onFocusChange, mode = 'job', renderJobPicker, onDraftsEmpty, coverLetterHref, attachedDraft }: Props) {
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [generationAttempted, setGenerationAttempted] = useState(false);
  const [sources, setSources] = useState<SourceOptions | null>(null);
  const [resumeId, setResumeId] = useState('');
  const [versions, setVersions] = useState<ResumeVersionDetail[]>([]);
  const [versionId, setVersionId] = useState('');
  const [consent, setConsent] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [confirmedFocus, setConfirmedFocus] = useState<TailoringFocus[] | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [focusEditor, setFocusEditor] = useState(0);
  const editorField = useRef<HTMLFieldSetElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const nextRow = useRef(0);
  const [rewrite, setRewrite] = useState<{ id: number; steering: string; consent: boolean; model: string | null; custom: CustomAIConnection | null; candidate: string | null } | null>(null);
  const rewriteKey = useRef('');
  const rewriteSnapshot = useRef<{ rows: Row[]; sourceText: string; description: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewButton = useRef<HTMLButtonElement>(null);
  const [letterOpen, setLetterOpen] = useState(false);
  const letterButton = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const focusMismatch = focus.some(item => (versionId && item.resumeVersionId !== versionId) || !description.includes(item.requirement));
  const invalidFocus = focus.some(item => !(item.promptText ?? item.requirement).trim());
  const generationErrors = [
    ...(!sources ? ['Load CVs and AI settings before generating.'] : []),
    ...(sources && !resumeId ? ['Choose a source CV.'] : []),
    ...(sources && resumeId && !versionId ? ['Choose a reviewed CV version.'] : []),
    ...(focusMismatch ? ['Choose the same reviewed CV version used for these matches and remove requirements no longer in the job description.'] : []),
    ...(invalidFocus ? ['Enter a tailoring point for every selected requirement.'] : []),
    ...(focus.length > 0 && confirmedFocus !== focus ? ['Confirm that all selected tailoring points are true.'] : []),
    ...(sources && !(sources.custom || sources.openAIModel) ? ['Configure an AI model and browser key in Settings.'] : []),
    ...(!description.trim() ? ['Save a job description before generating a draft.'] : []),
    ...(sources && (sources.custom || sources.openAIModel) && !consent ? ['Agree to send the disclosed data to the selected provider.'] : []),
  ];

  const loadingHistory = !history && !historyError;
  const saved = editor && 'draft' in editor ? editor.draft : null;
  const baseline = editor && splitTailoredBlocks('draft' in editor ? editor.draft.blocks : editor.blocks);
  const sourceText = editor && ('draft' in editor ? editor.draft.sourceText : editor.sourceText);
  const rewriteContext = useRef({ rows, sourceText, description });
  rewriteContext.current = { rows, sourceText, description };
  const dirty = !!editor && (!saved || rows.length !== baseline?.length || rows.some((row, index) => row.originalIndex === undefined || row.text !== baseline?.[index]?.text || !!row.hidden !== !!baseline?.[index]?.hidden));
  const unverifiedDates = rows.some(row => !row.hidden && ((row.label === 'Work Experience' && row.structure?.blockKind !== 'bullet_list' && !sourceExperienceHeader(row.text, sourceText ?? '')?.verified)
    || splitSourceDates(row.text, sourceText ?? '', row.label).some(part => part.date && !part.verified)));
  const showReviewed = !!saved?.reviewedAt && !dirty && !unverifiedDates;
  const groups: { label: string; sectionId?: string; items: { row: Row; index: number }[] }[] = [];
  rows.forEach((row, index) => {
    const previous = groups.at(-1);
    if (previous && ((row.structure && previous.sectionId === row.structure.sectionId)
      || (!row.structure && !previous.sectionId && row.label === 'Work Experience' && previous.label === row.label))) previous.items.push({ row, index });
    else groups.push({ label: row.label, sectionId: row.structure?.sectionId, items: [{ row, index }] });
  });
  const previewSections = new Set<string>();
  const previewText = rows.filter(row => !row.hidden).map(row => {
    const structure = row.structure;
    const first = structure && !previewSections.has(structure.sectionId);
    if (structure) previewSections.add(structure.sectionId);
    const heading = first && structure.sectionKind !== 'header' && structure.heading ? `## ${structure.heading}\n\n` : '';
    return heading + row.text;
  }).join('\n\n');


  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      listTailoredDrafts(jobId, controller.signal).then(data => {
        if (!controller.signal.aborted) setHistory(data);
      }).catch(reason => {
        if (!controller.signal.aborted) setHistoryError(reason instanceof Error ? reason.message : 'Could not load draft history.');
      });
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [jobId, historyAttempt]);

  useEffect(() => {
    if (focusEditor) editorField.current?.focus();
  }, [focusEditor]);

  useEffect(() => { setConsent(false); setConfirmedFocus(null); }, [focus]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ''; }
    const confirmNavigation = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest('a[href^="#/"]');
      if (anchor && !window.confirm('Discard unsaved tailored CV changes?')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', confirmNavigation, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', confirmNavigation, true); };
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
    const source = 'draft' in value ? value.draft.sourceText : value.sourceText;
    setRewrite(null);
    setRows(splitTailoredBlocks('draft' in value ? value.draft.blocks : value.blocks).map(({ text, label, structure, hidden }, originalIndex) => {
      const match = label === 'Work Experience' && structure?.blockKind !== 'bullet_list' ? sourceExperienceHeader(text, source) : null;
      const content = match?.verified ? match.prefix + match.description : text;
      return { id: nextRow.current++, text: splitSourceDates(content, source, label).map(part => part.text).join(''), label, structure, hidden, originalIndex };
    }));
    setConfirmed(false);
  }

  function acceptSaved(draft: TailoredDraft) {
    const { id, createdAt, reviewedAt, model, revision } = draft;
    const summary = { id, createdAt, reviewedAt, model, revision };
    setHistory(items => items?.some(item => item.id === draft.id)
      ? items.map(item => item.id === draft.id ? summary : item)
      : [summary, ...(items ?? [])]);
    openEditor({ draft });
  }

  function openGenerator() {
    setGeneratorOpen(true);
    setSources(null); setResumeId(''); setVersionId(''); setVersions([]); setConsent(false); setGenerationAttempted(false);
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
    if (busy) return;
    setGenerationAttempted(true);
    const model = sources?.custom?.model ?? sources?.openAIModel;
    if (generationErrors.length || !sources || !model) return;
    if (dirty && !window.confirm('Replace the unsaved tailored CV changes if generation succeeds?')) return;
    setGenerationAttempted(false);
    void perform(generatingDraft, async () => {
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
      let blocks: TailoredBlock[];
      try {
        blocks = await generateTailoredDraft({ key, model, baseURL: sources.custom?.baseURL, responseFormat: sources.custom?.responseFormat, job: description, cv, focus, consent: true, ...(focus.length > 0 && { confirmedFocus: true as const }) });
      } catch (reason) {
        if (reason instanceof TailoringValidationError) {
          console.warn('[Tailored CV] Invalid provider response', { diagnostic: reason.diagnostic });
          try {
            const report = await fetch('/api/v1/tailored-cvs/diagnostics', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(3000),
              body: JSON.stringify({ diagnostic: reason.diagnostic }),
            });
            if (!report.ok) console.warn('[Tailored CV] Could not report diagnostic to server');
          } catch {
            console.warn('[Tailored CV] Could not report diagnostic to server');
          }
        }
        throw reason;
      }
      setFocusEditor(value => value + 1);
      openEditor({ input: { jobId, resumeId, resumeVersionId: version.id, sourceRevision: version.content.revision, model, consent: true }, sourceText: cv, blocks });
      setGeneratorOpen(false);
      setNotice('Draft generated. Compare it with the source, then save it.');
    }).finally(() => setConsent(false));
  }

  function save() {
    if (!editor || !dirty) return;
    const parsed = tailoredDraftEditBlocksSchema.safeParse(rows.map(({ text, structure, hidden }) => ({
      text, ...(hidden && { hidden: true }), ...(structure && { structure: { sectionId: structure.sectionId, heading: structure.heading, sectionKind: structure.sectionKind, blockKind: structure.blockKind } }),
    })));
    if (!parsed.success) {
      setError('Use 1–50 nonempty blocks of at most 4,000 characters each and no more than 100,000 characters total, including spacing between blocks.');
      return;
    }
    void perform('Saving draft…', async () => {
      if ('draft' in editor) {
        acceptSaved(await saveTailoredDraft(editor.draft.id, editor.draft.revision, parsed.data.map((block, index) => ({ ...block, ...(rows[index].clearEvidence && { clearEvidence: true }) }))));
      } else {
        const blocks = parsed.data.map(({ text, structure, hidden }, index) => {
          const original = baseline?.[rows[index].originalIndex ?? -1];
          const unchanged = text === original?.text;
          return { text, ...(hidden && { hidden: true }), ...(structure && { structure: { ...structure, ...(unchanged && original?.structure?.itemEvidence && { itemEvidence: original.structure.itemEvidence }) } }), evidence: unchanged ? original!.evidence : null };
        });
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

  function updateBlock(list: { row: Row; index: number }[], value: string, prefix: string, isList: boolean, rewritten = false) {
    const row = list[0].row;
    const updated = prefix + value;
    if (isList) {
      const candidates = list.map(item => item.row);
      const texts: string[] = [];
      let remaining = updated;
      while (true) {
        const match = candidates.reduce((longest, candidate) =>
          candidate.text.length > longest.length && (remaining === candidate.text || (remaining.startsWith(`${candidate.text}\n`) && /^[-*+•]\s/.test(remaining.slice(candidate.text.length + 1).trimStart())))
            ? candidate.text : longest, '');
        const boundary = /\n(?=[ \t]*[-*+•]\s)/.exec(remaining);
        const length = match ? match.length : boundary?.index ?? remaining.length;
        texts.push(remaining.slice(0, length));
        if (length === remaining.length) break;
        remaining = remaining.slice(length + 1);
      }
      setRows(items => {
        const ids = new Set(list.map(item => item.row.id));
        const replacements = texts.map(text => {
          const matches = candidates.filter(candidate => candidate.text === text
            || (candidate.originalIndex !== undefined && baseline?.[candidate.originalIndex]?.text === text));
          const originalRow = matches.length === 1 && texts.filter(value => value === text).length === 1 ? matches[0] : undefined;
          if (originalRow) return { ...originalRow, text, ...(rewritten && { originalIndex: undefined, clearEvidence: true }) };
          const extending = candidates.filter(candidate => candidate.originalIndex !== undefined && text.startsWith(candidate.text)
            && /^\n[ \t]*[-*+•]?$/.test(text.slice(candidate.text.length)));
          return { ...row, id: nextRow.current++, text, originalIndex: !rewritten && extending.length === 1 ? extending[0].originalIndex : undefined, ...(rewritten && { clearEvidence: true }) };
        });
        const start = items.findIndex(item => ids.has(item.id));
        return [...items.slice(0, start), ...replacements, ...items.slice(start).filter(item => !ids.has(item.id))];
      });
    } else setRows(items => items.map(item => item.id === row.id ? { ...item, text: updated, ...(rewritten && { originalIndex: undefined, clearEvidence: true }) } : item));
    setConfirmed(false);
    setRewrite(null);
  }

  function openRewrite(id: number) {
    void perform('Loading AI settings…', async () => {
      const connections = await listAIConnections();
      const connection = connections.find(item => item.isDefault && item.model) ?? connections.find(item => item.model);
      setRewrite({ id, steering: '', consent: false, model: connection?.model ?? null, custom: getCustomAIConnection(), candidate: null });
    });
  }

  async function rewriteSettingsMatch(settings: NonNullable<typeof rewrite>, key: string) {
    const connections = await listAIConnections();
    const connection = connections.find(item => item.isDefault && item.model) ?? connections.find(item => item.model);
    const custom = getCustomAIConnection();
    return connection?.model === (settings.model ?? undefined) && custom?.baseURL === settings.custom?.baseURL
      && custom?.model === settings.custom?.model && custom?.apiKey === settings.custom?.apiKey
      && custom?.responseFormat === settings.custom?.responseFormat && (custom?.apiKey ?? getStoredOpenAIKey()) === key;
  }

  function generateRewrite(text: string, list: { row: Row; index: number }[]) {
    if (!rewrite || !rewrite.consent || !sourceText) return;
    const settings = rewrite;
    const snapshot = { rows: list.map(item => item.row), sourceText, description };
    setRewrite({ ...settings, consent: false });
    void perform('Generating suggestion…', async () => {
      const connections = await listAIConnections();
      const connection = connections.find(item => item.isDefault && item.model) ?? connections.find(item => item.model);
      const custom = getCustomAIConnection();
      if (connection?.model !== (settings.model ?? undefined) || custom?.baseURL !== settings.custom?.baseURL || custom?.model !== settings.custom?.model || custom?.apiKey !== settings.custom?.apiKey || custom?.responseFormat !== settings.custom?.responseFormat) {
        setRewrite({ ...settings, model: connection?.model ?? null, custom, consent: false, candidate: null });
        throw new Error('AI provider settings changed. Review the destination and consent again.');
      }
      const model = custom?.model ?? settings.model;
      const key = custom?.apiKey ?? getStoredOpenAIKey();
      if (!model || !key) throw new Error('Configure an AI model and browser key in Settings.');
      let candidate: string;
      try {
        candidate = await rewriteTailoredBlock({ key, model, baseURL: custom?.baseURL, responseFormat: custom?.responseFormat, sourceCV: sourceText, job: description, text, steering: settings.steering, consent: true });
      } catch {
        throw new Error('Could not generate a suggestion. Check your AI settings and try again.');
      }
      if (!await rewriteSettingsMatch(settings, key) || rewriteContext.current.sourceText !== snapshot.sourceText || rewriteContext.current.description !== snapshot.description || snapshot.rows.some(row => !rewriteContext.current.rows.includes(row))) {
        setRewrite(null);
        throw new Error('The draft or AI provider changed. Open the rewrite again and review consent.');
      }
      rewriteKey.current = key;
      rewriteSnapshot.current = snapshot;
      setRewrite(current => current?.id === settings.id ? { ...current, candidate, consent: false } : current);
    });
  }

  function applyRewrite(list: { row: Row; index: number }[], prefix: string, isList: boolean) {
    if (!rewrite?.candidate) return;
    const settings = rewrite;
    const key = rewriteKey.current;
    const snapshot = rewriteSnapshot.current;
    void perform('Checking AI settings…', async () => {
      if (!snapshot || !await rewriteSettingsMatch(settings, key) || rewriteContext.current.sourceText !== snapshot.sourceText || rewriteContext.current.description !== snapshot.description || snapshot.rows.some(row => !rewriteContext.current.rows.includes(row))) {
        setRewrite(null);
        throw new Error('The draft or AI provider changed. Open the rewrite again and review consent.');
      }
      updateBlock(list, settings.candidate!, prefix, isList, true);
    });
  }

  return <Card>
    <CardHeader><CardTitle>Tailored CV</CardTitle></CardHeader>
    <CardContent className="grid min-w-0 gap-5">
      {mode === 'studio' ? <p>Manage saved tailored CVs for this job. Create new drafts from Job Details.</p> : <>
        {!description.trim() && <p>Save a job description before generating a draft.</p>}
        {!generatorOpen ? <div><Button type="button" variant="secondary" disabled={!!busy} onClick={openGenerator}>Create tailored draft</Button></div> : <fieldset disabled={!!busy} className="min-w-0">
        {sources ? <>
          {!sources.resumes.length && <p>No CVs found. <a href="#/cv">Upload and review a CV</a> first.</p>}
          {!sources.custom && !sources.openAIModel && <p>Configure an AI model and browser key in <a href="#/settings">Settings</a> to generate a draft.</p>}
          {focus.length > 0 && <div className="job-source">
            <div className="mb-4">
              <p className="font-semibold">Selected job requirements <span className="font-normal text-neutral-500">({focus.length})</span></p>
              <p className="mt-1 text-sm leading-relaxed text-neutral-600">Edit each point so it accurately describes your experience. The AI can use confirmed points in your draft.</p>
            </div>
            <ul className="grid gap-3">{focus.map((item, index) => {
              const text = item.promptText ?? item.requirement;
              const invalid = !text.trim();
              const errorId = `tailoring-focus-error-${index}`;
              const update = (value: string) => {
                const original = { requirement: item.requirement, resumeVersionId: item.resumeVersionId };
                onFocusChange(focus.map((entry, position) => position === index
                  ? value === item.requirement ? original : { ...original, promptText: value }
                  : entry));
                setConsent(false);
              };
              return <li key={`${item.resumeVersionId}:${item.requirement}`} className="min-w-0 rounded-lg border border-neutral-200 bg-white">
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-4 rounded-lg p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-950 [&::-webkit-details-marker]:hidden" aria-label={`Edit tailoring point for ${item.requirement}`}>
                    <span className="flex min-w-0 items-start gap-3">
                      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-medium text-neutral-600">{index + 1}</span>
                      <span className="min-w-0"><span className="block break-words whitespace-pre-wrap text-sm font-medium">{text || 'Empty tailoring point'}</span>{item.promptText !== undefined && <span className="mt-1 block text-xs text-neutral-500">Edited</span>}</span>
                    </span>
                    <span className="shrink-0 text-sm font-medium text-neutral-600 group-open:hidden">Edit</span>
                    <span className="hidden shrink-0 text-sm font-medium text-neutral-600 group-open:inline">Close</span>
                  </summary>
                  <div className="grid gap-3 border-t border-neutral-200 px-4 pb-4 pt-3">
                    {item.promptText !== undefined && <p className="break-words whitespace-pre-wrap text-xs leading-relaxed text-neutral-500"><span className="font-medium">Original requirement:</span> {item.requirement}</p>}
                    <label className="form-field !mb-0 text-sm">Your experience
                      <textarea rows={3} className="!min-h-20" aria-label={`Edit tailoring point: ${item.requirement}`} value={text} maxLength={1000} aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} onChange={event => update(event.target.value)} />
                    </label>
                    {item.promptText !== undefined && <div><Button type="button" variant="outline" size="sm" onClick={() => update(item.requirement)}>Reset to original</Button></div>}
                  </div>
                </details>
                {invalid && <p id={errorId} className="form-error px-4 pb-3" role="alert">Enter a tailoring point; it cannot be blank.</p>}
              </li>;
            })}</ul>
            <div className="mt-4 rounded-lg border border-neutral-200 bg-white p-4">
              <label className="flex cursor-pointer items-start gap-3 text-sm font-medium leading-relaxed"><input className="mt-1 size-4 shrink-0" type="checkbox" checked={confirmedFocus === focus} disabled={invalidFocus} onChange={event => setConfirmedFocus(event.target.checked ? focus : null)} />I confirm these tailoring points are true about my own experience, including all selected and edited points.</label>
              <p className="mt-2 pl-7 text-xs leading-relaxed text-neutral-500">These are your statements, not verified CV quotes. Claims without CV evidence require review before export. Dates and companies must still match the source CV.</p>
            </div>
            {focusMismatch && <p role="alert" className="text-amber-800">Choose the same reviewed CV version used for these matches, and remove requirements no longer present in this job description.</p>}
          </div>}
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
            <p>The selected CV text, saved job description, selected requirements and edited tailoring points leave your machine and go directly from this browser to {sources.custom ? 'your custom AI provider' : 'OpenAI'} at {sources.custom?.baseURL ?? 'https://api.openai.com/v1'} using model {sources.custom?.model ?? sources.openAIModel}. {sources.custom ? 'Your provider’s processing and retention terms apply.' : 'OpenAI’s processing and retention terms apply.'} The key stays in browser storage and is not sent to Lokr, but browser scripts and extensions may be able to access it. Saving a draft stores its text, supporting quotes, and a snapshot of the source CV in Lokr.</p>
            <label className="mt-3 flex items-start gap-2"><input className="mt-1" type="checkbox" checked={consent} disabled={!versionId || !!focusMismatch || invalidFocus} onChange={event => setConsent(event.target.checked)} />I agree to send this CV text, job description, selected requirements and edited tailoring points to {sources.custom ? 'this provider' : 'OpenAI'} to generate a draft.</label>
          </div>}
        </> : !busy && <Button type="button" variant="secondary" onClick={openGenerator}>Retry loading CVs and settings</Button>}
        {generationAttempted && generationErrors.length > 0 && <div className="form-error my-3" role="alert"><p>Before generating a draft:</p><ul className="list-disc pl-5">{generationErrors.map(message => <li key={message}>{message}</li>)}</ul></div>}
        <div className="heading-actions">
          <Button type="button" onClick={generate}>{busy === generatingDraft ? 'Generating draft…' : 'Generate draft'}</Button>
          <Button type="button" variant="secondary" disabled={!!busy} onClick={() => { setGeneratorOpen(false); setConsent(false); setError(''); }}>Cancel generation</Button>
        </div>
        </fieldset>}
      </>}

      {renderJobPicker?.(() => {
        if (busy) return false;
        if (dirty && !window.confirm('Discard unsaved tailored CV changes if you switch jobs?')) return false;
        return true;
      })}


      {busy && <div role="status" className="flex items-start gap-3">{busy === generatingDraft && <LoaderCircle className="mt-0.5 shrink-0 animate-spin motion-reduce:animate-none" size={20} aria-hidden="true" />}<div><p>{busy}</p>{busy === generatingDraft && <p className="text-sm text-neutral-600">This may take a moment. Keep this page open.</p>}</div></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {editor && <fieldset ref={editorField} tabIndex={-1} disabled={!!busy} className="grid min-w-0 gap-4">
        <legend className="mb-2 text-lg font-semibold">Draft editor</legend>
        <p className="text-sm text-neutral-600">{showReviewed ? 'Reviewed and ready to export.' : dirty ? 'Unsaved changes. Save before reviewing or downloading.' : 'Saved. Review every claim before exporting.'}</p>
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-2">
          <section className="min-w-0" aria-label="Tailored draft editor">
            <div className="mb-4">
              <h3 className="font-semibold">Tailored draft</h3>
              <p className="text-sm text-neutral-600">Edit each block and check its source. Start each list item with a bullet (for example, - ); use **text** for bold.</p>
            </div>
            <ol className="grid gap-3">
              {groups.map((group, groupIndex) => <li key={groupIndex} className="min-w-0 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                {(group.label === 'Work Experience' || (group.sectionId && group.label !== 'Title' && group.items.length > 1)) && <h4 className="mb-3 font-semibold">{group.label}</h4>}
                <ol className="grid gap-3" aria-label={group.label === 'Work Experience' ? 'Work Experience' : undefined} role={group.label === 'Work Experience' ? 'group' : undefined}>
                  {group.items.reduce<{ row: Row; index: number }[][]>((lists, item) => {
                    const previous = lists.at(-1);
                    if (item.row.structure?.blockKind === 'bullet_list' && previous?.[0].row.structure?.blockKind === 'bullet_list' && !!item.row.hidden === !!previous[0].row.hidden) previous.push(item);
                    else lists.push([item]);
                    return lists;
                  }, []).map((list, position) => {
                    const { row, index } = list[0];
                    const isList = row.structure?.blockKind === 'bullet_list';
                    const text = list.map(item => item.row.text).join('\n');
                    const original = baseline?.[row.originalIndex ?? -1];
                    const evidence = original?.text === row.text ? original.evidence : null;
                    const experience = !isList && row.label === 'Work Experience' ? sourceExperienceHeader(text, sourceText ?? '') : null;
                    const description = experience ? experience.description : text;
                    const itemEvidence = original?.text === row.text ? original.structure?.itemEvidence : undefined;
                    const bulletCount = experience ? (description.match(/^[ \t]*[-*+•]\s+/gm)?.length ?? 0) : 0;
                    const hasItemQuotes = !!itemEvidence?.length;
                    const missingItemQuotes = hasItemQuotes && (itemEvidence.length !== bulletCount || itemEvidence.some(quote => !quote));
                    const prefix = experience ? text.slice(0, text.length - experience.description.length) : '';
                    const verifiedParts = splitSourceDates(description, sourceText ?? '', row.label);
                    const parts = isList ? [{ text: description, date: false, verified: true }]
                      : splitSourceDates(description, description, row.label).map((part, partIndex) => ({ ...part, verified: verifiedParts[partIndex]?.verified ?? part.verified }));
                    if (!parts.length) parts.push({ text: '', date: false, verified: true });
                    const hasDates = parts.some(part => part.date);
                    if (hasDates && parts[0]?.date) parts.unshift({ text: '', date: false, verified: true });
                    return <li key={position} className={row.label === 'Work Experience' && !isList ? 'min-w-0 rounded-lg border border-neutral-200 bg-white p-3' : 'min-w-0'}>
                      {row.label === 'Work Experience' && !isList && <p className="mb-2 whitespace-pre-line font-medium [overflow-wrap:anywhere]">{prefix || text}</p>}
                      {row.label !== 'Work Experience' || isList || experience ? <div className="grid gap-2">{parts.map((part, partIndex) => part.date
                        ? <p key={partIndex} className="text-sm font-medium">{part.verified ? 'Source date' : 'Unverified date'}: {part.text}</p>
                        : <label key={partIndex} className="form-field">{row.label === 'Work Experience' && !isList ? `Description ${position + 1}` : row.label}{hasDates ? ` · text ${partIndex + 1}` : ''}<textarea value={part.text} maxLength={isList ? 100000 : 4000} onChange={event => {
                          updateBlock(list, parts.map((item, itemIndex) => itemIndex === partIndex ? event.target.value : item.text).join(''), prefix, isList);
                        }} /></label>)}</div> : null}
                      {((row.label === 'Work Experience' && !isList && !experience?.verified) || verifiedParts.some(part => part.date && !part.verified)) && <p className="mb-3 text-sm text-amber-800">Dates could not be verified against the source CV. Correct the source CV and create a new draft before review or download.</p>}
                      {isList ? <details className="mb-3 rounded-lg border border-neutral-200 bg-white p-3 text-sm">
                        <summary className="cursor-pointer font-medium">View item source quotes</summary>
                        <ul>{list.map(({ row: item }, itemIndex) => {
                          const source = baseline?.[item.originalIndex ?? -1];
                          return <li key={item.id} className="mt-2 [overflow-wrap:anywhere]">
                            <span className="font-medium">Item {itemIndex + 1}: {item.text}</span>
                            {source?.text === item.text && source.structure?.itemEvidence?.length
                              ? source.structure.itemEvidence.map((quote, quoteIndex) => <p key={quoteIndex}>{quote ?? 'No verified source quote for this item.'}</p>)
                              : <p>{source?.text === item.text && source.evidence ? source.evidence : 'No verified source quote for this item.'}</p>}
                          </li>;
                        })}</ul>
                      </details> : <>
                        {hasItemQuotes ? <>
                          {missingItemQuotes && <p className="mb-3 text-sm text-amber-800">Needs confirmation: one or more items have no verified source quote.</p>}
                          <details className="mb-3 rounded-lg border border-neutral-200 bg-white p-3 text-sm">
                            <summary className="cursor-pointer font-medium">View item source quotes</summary>
                            <p className="mt-2 text-neutral-600">Check that each quote supports its item.</p>
                            <ol>{itemEvidence.map((quote, itemIndex) => <li key={itemIndex} className="mt-2 [overflow-wrap:anywhere]"><span className="font-medium">Item {itemIndex + 1}:</span> {quote ?? 'No verified source quote for this item.'}</li>)}</ol>
                          </details>
                        </> : evidence ? <details className="mb-3 rounded-lg border border-neutral-200 bg-white p-3 text-sm">
                          <summary className="cursor-pointer font-medium">View exact source quote</summary>
                          <p className="mt-2 text-neutral-600">Check that this quote supports the block.</p>
                          <blockquote className="preview-copy mt-2 [overflow-wrap:anywhere]">{evidence}</blockquote>
                        </details> : <p className="mb-3 text-sm text-amber-800">Needs confirmation: no verified source quote.</p>}
                      </>}
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="secondary" disabled={!!busy || (!row.hidden && rows.filter(item => !item.hidden).length <= list.length)} onClick={() => {
                          const ids = new Set(list.map(item => item.row.id));
                          setRows(items => items.map(item => ids.has(item.id) ? { ...item, hidden: !row.hidden } : item));
                          setConfirmed(false); setRewrite(null);
                        }}>{row.hidden ? 'Show' : 'Hide'} block {index + 1}</Button>
                        {!row.hidden && <Button type="button" variant="secondary" disabled={!!busy || (row.label === 'Work Experience' && !isList && !experience?.verified)} onClick={() => openRewrite(row.id)}>Regenerate block {index + 1}</Button>}
                      </div>
                      {row.hidden && <p className="mt-2 text-sm text-neutral-600">Hidden from preview and PDF; this block remains in the draft.</p>}
                      {rewrite?.id === row.id && !row.hidden && <div className="mt-3 grid gap-3 rounded-lg border border-neutral-200 bg-white p-3">
                        <p className="text-sm">Suggestions can contain mistakes or invented facts. Review against the source CV before applying. The original CV is never changed.</p>
                        <label className="form-field">Rewrite direction<textarea value={rewrite.steering} maxLength={1000} onChange={event => setRewrite({ ...rewrite, steering: event.target.value, consent: false, candidate: null })} /></label>
                        <div className="flex flex-wrap gap-2" aria-label="Suggested rewrite directions">
                          {['Shorter', 'Lead with result', 'Plain wording', 'Use a job keyword only if true'].map(direction => <Button key={direction} type="button" variant="outline" size="sm" onClick={() => setRewrite({ ...rewrite, steering: direction, consent: false, candidate: null })}>{direction}</Button>)}
                        </div>
                        <p className="text-sm">The source CV snapshot, job description, block text and rewrite direction will be sent directly from this browser to {rewrite.custom ? 'your custom AI provider' : 'OpenAI'} at {rewrite.custom?.baseURL ?? 'https://api.openai.com/v1'}, using model {rewrite.custom?.model ?? rewrite.model ?? 'not configured'}. Provider processing and retention terms apply. Your key stays in browser storage and is not sent to Lokr; browser scripts and extensions may access it.</p>
                        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={rewrite.consent} onChange={event => setRewrite({ ...rewrite, consent: event.target.checked })} />I agree to send this data to the selected provider for this suggestion.</label>
                        <div><Button type="button" disabled={!!busy || !rewrite.consent || !(rewrite.custom?.model ?? rewrite.model)} onClick={() => generateRewrite(description, list)}>Generate suggestion</Button></div>
                        {rewrite.candidate !== null && <>
                          <label className="form-field">Suggested rewrite<textarea value={rewrite.candidate} maxLength={isList ? 100000 : 4000} onChange={event => setRewrite({ ...rewrite, candidate: event.target.value })} /></label>
                          {JSON.stringify(splitSourceDates(rewrite.candidate, sourceText ?? '', row.label).filter(part => part.date).map(part => part.text)) !== JSON.stringify(splitSourceDates(description, sourceText ?? '', row.label).filter(part => part.date).map(part => part.text)) && <p role="alert" className="text-sm text-amber-800">Dates must remain unchanged. Restore the original dates before applying.</p>}
                          <div className="flex flex-wrap gap-2">
                            <Button type="button" disabled={!rewrite.candidate.trim() || rewrite.candidate === description || JSON.stringify(splitSourceDates(rewrite.candidate, sourceText ?? '', row.label).filter(part => part.date).map(part => part.text)) !== JSON.stringify(splitSourceDates(description, sourceText ?? '', row.label).filter(part => part.date).map(part => part.text))} onClick={() => applyRewrite(list, prefix, isList)}>Apply suggestion</Button>
                            <Button type="button" variant="secondary" onClick={() => setRewrite(null)}>Discard suggestion</Button>
                          </div>
                        </>}
                      </div>}
                    </li>;
                  })}
                </ol>
              </li>)}
            </ol>
            <div className="mt-3"><Button type="button" variant="secondary" disabled={!!busy || rows.length >= 50} onClick={() => {
              const row = { id: nextRow.current++, text: '', label: 'Custom section' };
              setRows(items => [...items, row]); setConfirmed(false);
            }}>Add block</Button></div>
            <details className="mt-4 rounded-xl border border-neutral-200 p-4">
              <summary className="cursor-pointer font-medium">Source CV snapshot</summary>
              <p className="mt-2 text-sm text-neutral-600">The reviewed CV text used to generate this draft. Editing the draft does not change it.</p>
              <div className="mt-3 max-h-[32rem] overflow-auto rounded-md border bg-white p-3" tabIndex={0} role="region" aria-label="Source CV snapshot text">
                <p className="preview-copy [overflow-wrap:anywhere]">{sourceText}</p>
              </div>
            </details>
          </section>
          <section aria-label="Live preview" className="min-w-0 rounded-xl border border-neutral-200 bg-neutral-50 p-3 xl:sticky xl:top-4">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 text-sm text-neutral-600">
              <h3 className="font-medium text-neutral-900">Live preview</h3>
              <span>Fit to width · Letter size</span>
            </div>
            <CvPreview text={previewText} />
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
          <Button type="button" variant="secondary" disabled={!!busy || !saved || dirty || showReviewed || unverifiedDates || !confirmed || loadingHistory} onClick={() => {
            if (!saved || dirty || !confirmed || showReviewed || unverifiedDates) return;
            void perform('Reviewing draft…', async () => {
              acceptSaved(await reviewTailoredDraft(saved.id, saved.revision));
              setNotice('Draft reviewed. You can now download the PDF.');
            });
          }}>Mark draft reviewed</Button>
          <Button ref={previewButton} type="button" variant="secondary" disabled={!!busy || !previewText.trim()} onClick={() => setPreviewOpen(true)}>Preview CV</Button>
          {coverLetterHref && !busy && showReviewed && description.trim() ? <Button type="button" variant="secondary" asChild><a href={coverLetterHref}>Generate cover letter</a></Button> : <Button ref={letterButton} type="button" variant="secondary" disabled={!!busy || !showReviewed || !description.trim()} onClick={() => setLetterOpen(true)}>Generate cover letter</Button>}
          {(!showReviewed || !description.trim()) && <p className="text-sm text-neutral-600">{!showReviewed ? 'Save and review this draft before generating a cover letter.' : 'Save a job description before generating a cover letter.'}</p>}
          {saved && <Button type="button" variant="secondary" disabled={!!busy || loadingHistory} onClick={() => {
            if (!window.confirm(dirty ? 'Delete this saved draft and discard your unsaved changes?' : 'Delete this saved draft?')) return;
            void perform('Deleting draft…', async () => {
              await deleteTailoredDraft(saved.id);
              if (history?.length === 1 && history[0].id === saved.id) onDraftsEmpty?.();
              setHistory(items => (items ?? []).filter(item => item.id !== saved.id));
              setEditor(null);
              setNotice('Draft deleted. The original CV is unchanged.');
            });
          }}>Delete draft</Button>}
        </div>
      </fieldset>}
      <CvPreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} title="Tailored CV preview" text={previewText} returnFocusRef={previewButton} pdf={saved && showReviewed ? { load: () => exportTailoredDraft(saved.id, saved.revision) } : { unavailableReason: 'Save and review this draft before downloading.' }} />
      {saved && sourceText && <CoverLetterDialog key={`${saved.id}:${saved.revision}`} draftId={saved.id} open={letterOpen} onOpenChange={setLetterOpen} sourceCv={sourceText} tailoredCv={previewText} job={description} returnFocusRef={letterButton} />}

      <section>
        <h3 className="mb-2 font-semibold">Draft history</h3>
        {historyError && <div role="alert"><p>{historyError}</p><Button type="button" variant="secondary" disabled={!!busy} onClick={() => { setHistory(null); setHistoryError(''); setHistoryAttempt(value => value + 1); }}>Retry loading draft history</Button></div>}
        {loadingHistory && <p role="status">Loading draft history…</p>}
        {history?.length === 0 && !historyError && <p>No saved drafts for this job.</p>}
        {attachedDraft && history && !history.some(draft => draft.id === attachedDraft.draftId) && <p className="text-sm text-neutral-600">The attached draft is no longer in this history. The application’s saved CV snapshot remains available in Application Detail.</p>}
        {!!history?.length && <ul className="item-list">{history.map(draft => <li className="imported-artifact" key={draft.id}>
          <div className="imported-artifact-meta">
            <time dateTime={draft.createdAt}>{new Date(draft.createdAt).toLocaleString()}</time>
            <span className="pill">{draft.reviewedAt ? 'Reviewed' : 'Needs review'}</span>
            {attachedDraft?.draftId === draft.id && <span className="pill">Used by this application</span>}
            <span>{draft.model}</span>
          </div>
          {attachedDraft?.draftId === draft.id && attachedDraft.revision !== draft.revision && <p className="text-sm text-neutral-600">This draft has changed since it was attached. The application keeps its original snapshot.</p>}
          <div><Button type="button" variant="secondary" aria-current={saved?.id === draft.id ? 'true' : undefined} disabled={!!busy} onClick={() => openDraft(draft.id)}>Open draft</Button></div>
        </li>)}</ul>}
      </section>
    </CardContent>
  </Card>;
}
