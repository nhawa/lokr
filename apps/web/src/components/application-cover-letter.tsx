'use client';

import { useEffect, useState } from 'react';
import { getTailoredDraft, listTailoredDrafts, type TailoredDraft, type TailoredDraftSummary } from '../lib/tailoring/client';
import { splitTailoredBlocks } from '../lib/tailoring/split-blocks';
import { sourceExperienceHeader } from '../lib/tailoring/source-dates';
import { splitSourceDates } from '../lib/tailoring/date-tokens';
import { CoverLetterDialog } from './cover-letter-dialog';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

function canGenerate(value: TailoredDraft, jobId: string) {
  const rows = splitTailoredBlocks(value.blocks).filter(row => !row.hidden);
  return value.jobId === jobId && !!value.reviewedAt && !!rows.length && !rows.some(row => (row.label === 'Work Experience' && row.structure?.blockKind !== 'bullet_list' && !sourceExperienceHeader(row.text, value.sourceText)?.verified) || splitSourceDates(row.text, value.sourceText, row.label).some(part => part.date && !part.verified));
}

export function ApplicationCoverLetter(props: { jobId: string; description: string; attachedDraftId?: string }) {
  return <ApplicationCoverLetterForJob key={JSON.stringify([props.jobId, props.attachedDraftId])} {...props} />;
}

function ApplicationCoverLetterForJob({ jobId, description, attachedDraftId }: { jobId: string; description: string; attachedDraftId?: string }) {
  const [drafts, setDrafts] = useState<TailoredDraftSummary[] | null>(null);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<TailoredDraft | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    // Start after effect cleanup can cancel a transient mount, without issuing a request.
    const timer = window.setTimeout(() => {
      listTailoredDrafts(jobId, controller.signal).then(async items => {
        if (controller.signal.aborted) return;
        const available = items.filter(item => item.reviewedAt || item.hasCoverLetter);
        const saved = available.find(item => item.id === attachedDraftId && item.hasCoverLetter) ?? available.find(item => item.hasCoverLetter);
        setDrafts(available);
        setSelected(saved?.id ?? available.find(item => item.id === attachedDraftId)?.id ?? available[0]?.id ?? '');
        if (saved) {
          setBusy(true);
          try {
            const value = await getTailoredDraft(saved.id, controller.signal);
            if (!controller.signal.aborted) {
              if (value.jobId !== jobId) throw new Error('This draft is no longer available for this job.');
              setDraft(value);
            }
          } catch (reason) {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not open draft.');
          } finally {
            if (!controller.signal.aborted) setBusy(false);
          }
        }
      }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load drafts.'); });
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [jobId, attachedDraftId, attempt]);
  async function openDraft() {
    if (!selected || busy) return;
    setBusy(true); setError('');
    try {
      const value = await getTailoredDraft(selected);
      if (value.jobId !== jobId || (!canGenerate(value, jobId) && !drafts?.find(item => item.id === selected)?.hasCoverLetter)) throw new Error('This draft is no longer reviewed or has dates that need verification. Review it before generating a cover letter.');
      setDraft(value);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not open draft.'); }
    finally { setBusy(false); }
  }
  const sections = new Set<string>();
  const text = draft ? splitTailoredBlocks(draft.blocks).filter(row => !row.hidden).map(row => {
    const structure = row.structure;
    const first = structure && !sections.has(structure.sectionId);
    if (structure) sections.add(structure.sectionId);
    return (first && structure.sectionKind !== 'header' && structure.heading ? `## ${structure.heading}\n\n` : '') + row.text;
  }).join('\n\n') : '';
  return <Card><CardHeader><CardTitle>AI cover letter</CardTitle></CardHeader><CardContent className="grid gap-4">
    {!description.trim() && <p>Save a job description before generating a cover letter.</p>}
    {error && <div role="alert"><p>{error}</p>{!drafts && <Button type="button" variant="secondary" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry loading drafts</Button>}</div>}
    {!drafts && !error && <p role="status">Loading reviewed drafts…</p>}
    {drafts?.length === 0 && <p>No reviewed tailored CVs for this job. Create and review one in Tailored CV first.</p>}
    {!!drafts?.length && !draft && <><label className="form-field">Tailored CV<select disabled={busy} value={selected} onChange={event => setSelected(event.target.value)}>{drafts.map(item => <option key={item.id} value={item.id}>{new Date(item.createdAt).toLocaleString()} · {item.model}{item.hasCoverLetter ? ' · Saved cover letter' : ''}{!item.reviewedAt ? ' · Needs review' : ''}</option>)}</select></label><div><Button type="button" disabled={busy || (!description.trim() && !drafts.find(item => item.id === selected)?.hasCoverLetter)} onClick={() => void openDraft()}>{busy ? 'Loading saved cover letter…' : 'Use this tailored CV'}</Button></div></>}
    {draft && <><p>Using this tailored CV. The attached application snapshot is not changed.</p><CoverLetterDialog key={`${draft.id}:${draft.revision}`} draftId={draft.id} page open onOpenChange={() => {}} sourceCv={draft.sourceText} tailoredCv={text} job={description} generationAllowed={canGenerate(draft, jobId) && !!description.trim()} onChooseDraft={drafts && drafts.length > 1 ? () => setDraft(null) : undefined} /></>}
  </CardContent></Card>;
}
