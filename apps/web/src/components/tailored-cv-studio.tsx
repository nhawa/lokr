'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from './ui/button';
import { TailoredCv } from './tailored-cv';
import { listTailoredStudioJobs, type TailoredStudioJob } from '../lib/tailoring/client';
import type { TailoringFocus } from '../lib/tailoring/client';

const noFocus: TailoringFocus[] = [];
const ignoreFocusChange = () => {};

export function TailoredCvStudio() {
  const [jobs, setJobs] = useState<TailoredStudioJob[] | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const selected = jobs?.find(job => job.id === selectedId);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      listTailoredStudioJobs(controller.signal).then(catalog => {
        if (controller.signal.aborted) return;
        setJobs(catalog);
        setSelectedId(catalog[0]?.id ?? '');
        setError('');
      }).catch(reason => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load tailored CVs.');
      });
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [attempt]);

  const removeSelected = useCallback(() => {
    const remaining = (jobs ?? []).filter(job => job.id !== selectedId);
    setJobs(remaining);
    setSelectedId(remaining[0]?.id ?? '');
  }, [jobs, selectedId]);

  return <main className="grid min-w-0 gap-5">
    <header className="page-heading">
      <div><h1>Tailored CV Studio</h1><p className="finding">Manage saved tailored drafts by job. Create new drafts from Job Details.</p></div>
      <div className="heading-actions"><Button asChild variant="secondary"><a href="#/cv">Back to My CVs</a></Button></div>
    </header>
    {error && <div role="alert" className="grid gap-2"><p>{error}</p><Button type="button" variant="secondary" onClick={() => { setJobs(null); setError(''); setAttempt(value => value + 1); }}>Retry loading tailored CVs</Button></div>}
    {jobs === null && !error && <p role="status">Loading tailored CVs…</p>}
    {jobs?.length === 0 && !error && <p>No saved tailored CVs yet. <a href="#/jobs">Browse jobs</a> to create one.</p>}
    {selected && <TailoredCv key={selected.id} jobId={selected.id} description={selected.description} focus={noFocus} onFocusChange={ignoreFocusChange} mode="studio" onDraftsEmpty={removeSelected} renderJobPicker={canSwitch => <>
      <label className="form-field select-wrap">Job<select aria-label="Select job for tailored CV management" value={selectedId} onChange={event => {
        const next = event.target.value;
        if (next !== selectedId && canSwitch()) setSelectedId(next);
      }}>
        {jobs?.map(job => <option key={job.id} value={job.id}>{job.title} · {job.company}{job.archived ? ' · Archived' : ''}</option>)}
      </select></label>
      {!selected.archived && <a href={`#/jobs/${selected.id}`}>Open Job Details to create a new draft</a>}
    </>} />}
  </main>;
}
