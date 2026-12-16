'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { getStoredOpenAIKey, listAIConnections } from '../lib/ai-connections/client';
import { getCustomAIConnection, validateCustomAIConnection, type CustomAIConnection } from '../lib/ai-connections/custom';
import { downloadBlob } from '../lib/pdf-download';
import { generateCoverLetter } from '../lib/tailoring/cover-letter';
import { getCoverLetter, saveCoverLetter } from '../lib/tailoring/client';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

const suggestions = [
  ['Lead with a result', 'Open with one outcome supported by my CV, then connect it to the role.'],
  ['Connect to the role', 'Explain why my relevant experience fits the role, using one example from my CV.'],
  ['Keep it concise', 'Use three short paragraphs and a direct, professional tone.'],
] as const;

async function selectedConnection(): Promise<CustomAIConnection> {
  const custom = getCustomAIConnection();
  if (custom) return validateCustomAIConnection(custom);
  const connections = await listAIConnections();
  const selected = connections.find(item => item.isDefault && item.model) ?? connections.find(item => item.model);
  return validateCustomAIConnection({ baseURL: 'https://api.openai.com/v1', model: selected?.model ?? '', apiKey: getStoredOpenAIKey() });
}

export function CoverLetterDialog({ draftId, open, onOpenChange, sourceCv, tailoredCv, job, returnFocusRef, page = false, onChooseDraft, generationAllowed = true }: {
  draftId: string; open: boolean; onOpenChange: (open: boolean) => void; sourceCv: string; tailoredCv: string; job: string; returnFocusRef?: RefObject<HTMLButtonElement | null>; page?: boolean; onChooseDraft?: () => void; generationAllowed?: boolean;
}) {
  const [connection, setConnection] = useState<CustomAIConnection | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [approach, setApproach] = useState('');
  const [consent, setConsent] = useState(false);
  const [letter, setLetter] = useState('');
  const [savedLetter, setSavedLetter] = useState('');
  const [loadingLetter, setLoadingLetter] = useState(true);
  const [letterError, setLetterError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [hasDraft, setHasDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const active = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const settingsGeneration = useRef(0);
  const letterRequest = useRef<AbortController | null>(null);
  const dirty = letter !== savedLetter;
  const loadSettings = useCallback(async () => {
    const current = generation.current;
    const settingsRequest = ++settingsGeneration.current;
    setConsent(false); setSettingsError('');
    try {
      const value = await selectedConnection();
      if (generation.current === current && settingsGeneration.current === settingsRequest) setConnection(value);
    } catch {
      if (generation.current === current && settingsGeneration.current === settingsRequest) { setConnection(null); setSettingsError('Configure a valid AI connection and browser key in Settings.'); }
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    generation.current++;
    const timer = window.setTimeout(() => { void loadSettings(); }, 0);
    const changed = () => { void loadSettings(); };
    window.addEventListener('storage', changed);
    return () => { window.clearTimeout(timer); generation.current++; settingsGeneration.current++; active.current?.abort(); active.current = null; window.removeEventListener('storage', changed); };
  }, [open, loadSettings]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    letterRequest.current = controller;
    setLoadingLetter(true); setLetterError(''); setSaveStatus('');
    const timer = window.setTimeout(() => {
      getCoverLetter(draftId, controller.signal).then(({ text }) => {
        if (controller.signal.aborted) return;
        setLetter(text ?? ''); setSavedLetter(text ?? ''); setHasDraft(text !== null);
      }).catch(reason => {
        if (!controller.signal.aborted) setLetterError(reason instanceof Error ? reason.message : 'Could not load cover letter.');
      }).finally(() => {
        if (!controller.signal.aborted) setLoadingLetter(false);
      });
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); letterRequest.current?.abort(); letterRequest.current = null; };
  }, [draftId, open, loadAttempt]);
  useEffect(() => {
    if (!open || !dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const confirmNavigation = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest('a[href^="#/"]');
      if (anchor && !window.confirm('Discard this unsaved cover letter?')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', confirmNavigation, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', confirmNavigation, true); };
  }, [open, dirty]);
  function close(next: boolean) {
    if (next) { onOpenChange(true); return; }
    if (dirty && !window.confirm('Discard this unsaved cover letter?')) return;
    generation.current++; active.current?.abort(); active.current = null;
    letterRequest.current?.abort(); letterRequest.current = null;
    setApproach(''); setConsent(false); setLetter(''); setSavedLetter(''); setHasDraft(false); setError(''); setLetterError(''); setSaveStatus(''); setCopyStatus(''); setBusy(false); setSaving(false); setConnection(null);
    onOpenChange(false);
  }
  async function save() {
    if (loadingLetter || saving || busy || !dirty || !letter.trim()) return;
    const controller = new AbortController();
    letterRequest.current = controller;
    setSaving(true); setLetterError(''); setSaveStatus('');
    try {
      const result = await saveCoverLetter(draftId, letter, controller.signal);
      if (!controller.signal.aborted) { setSavedLetter(result.text); setSaveStatus('Cover letter saved.'); }
    } catch (reason) {
      if (!controller.signal.aborted) setLetterError(reason instanceof Error ? reason.message : 'Could not save cover letter.');
    } finally {
      if (!controller.signal.aborted) { setSaving(false); letterRequest.current = null; }
    }
  }
  async function generate() {
    if (!generationAllowed || !connection || !consent || busy || saving || loadingLetter || letterError || active.current) return;
    if (dirty && !window.confirm('Replace your unsaved cover letter if generation succeeds?')) return;
    const controller = new AbortController();
    const current = generation.current;
    active.current = controller; setBusy(true); setError('');
    try {
      const latest = await selectedConnection();
      if (generation.current !== current || controller.signal.aborted) return;
      if (JSON.stringify(latest) !== JSON.stringify(connection)) {
        setConnection(latest); setConsent(false);
        throw new Error('AI provider settings changed. Review the destination and consent again.');
      }
      const result = await generateCoverLetter({ connection: latest, sourceCv, tailoredCv, job, approach, consent: true, signal: controller.signal });
      if (generation.current !== current || controller.signal.aborted) return;
      setLetter(result); setHasDraft(true); setConsent(false); setCopyStatus(''); setSaveStatus('');
    } catch (reason) {
      if (generation.current === current && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not generate a cover letter.');
    } finally {
      if (generation.current === current) { setBusy(false); active.current = null; }
    }
  }
  const content = <div className="grid min-w-0 gap-3">
      {onChooseDraft && <div><Button type="button" variant="secondary" disabled={busy || saving || loadingLetter} onClick={() => { if (!dirty || window.confirm('Discard this unsaved cover letter?')) onChooseDraft(); }}>Choose another tailored CV</Button></div>}
      {loadingLetter ? <p role="status">Loading saved cover letter…</p> : letterError ? <div role="alert"><p>{letterError}</p>{!hasDraft && <Button type="button" variant="secondary" onClick={() => setLoadAttempt(value => value + 1)}>Retry loading cover letter</Button>}</div> : null}
      {!loadingLetter && !letterError && !hasDraft && <div><Button type="button" variant="secondary" onClick={() => setHasDraft(true)}>Write a cover letter</Button></div>}
      {!generationAllowed && <p>Review the tailored CV and save a job description before generating a new cover letter.</p>}
      {generationAllowed && <>
      <div className="flex flex-wrap gap-2" aria-label="Suggested approaches">{suggestions.map(([label, text]) => <Button key={label} type="button" variant="outline" size="sm" disabled={busy || saving} onClick={() => {
        if (approach && approach !== text && !window.confirm('Replace your current cover letter approach?')) return;
        setApproach(text); setConsent(false);
      }}>{label}</Button>)}</div>
      <label className="form-field">Cover letter approach (optional)<textarea maxLength={1000} value={approach} disabled={busy} onChange={event => { setApproach(event.target.value); setConsent(false); }} /></label>
      {settingsError ? <div role="alert"><p>{settingsError} <a href="#/settings">Settings</a></p><Button type="button" variant="secondary" onClick={() => void loadSettings()}>Retry settings</Button></div> : connection ? <>
        <p className="text-sm">The reviewed source CV snapshot, reviewed tailored CV text, saved job description and optional approach will be sent directly from this browser to {connection.baseURL}, using model {connection.model}. This data leaves your browser; the provider’s processing and retention terms apply. The key stays in browser storage and is not sent to Lokr, but browser scripts and extensions may access it.</p>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />I agree to send this data to the selected provider for a cover letter.</label>
        <div><Button type="button" disabled={!consent || busy || saving || loadingLetter || !!letterError} onClick={() => void generate()}>{busy ? 'Generating cover letter…' : 'Generate cover letter'}</Button></div>
      </> : <p role="status">Loading AI settings…</p>}
      </>}
      {error && <p role="alert">{error}</p>}
      {hasDraft && !loadingLetter && <><p>Review all claims before using this letter.</p><label className="form-field">Cover letter draft<textarea rows={10} maxLength={4000} value={letter} disabled={busy || saving} onChange={event => { setLetter(event.target.value); setCopyStatus(''); setSaveStatus(''); if (letterError) setLetterError(''); }} /></label>
        <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy || saving || !dirty || !letter.trim()} onClick={() => void save()}>{saving ? 'Saving…' : 'Save cover letter'}</Button><Button type="button" variant="secondary" disabled={!letter.trim()} onClick={() => { void navigator.clipboard.writeText(letter).then(() => setCopyStatus('Copied to clipboard.'), () => setCopyStatus('Copy failed. Select the letter text and copy it manually.')); }}>Copy letter</Button><Button type="button" variant="secondary" disabled={!letter.trim()} onClick={() => downloadBlob(new Blob([letter], { type: 'text/plain;charset=utf-8' }), 'cover-letter.txt')}>Download .txt</Button></div>
        {saveStatus && <p role="status">{saveStatus}</p>}
        {copyStatus && <p role="status">{copyStatus}</p>}</>}
    </div>;
  return page ? <section aria-label="Cover letter editor" className="grid gap-4"><p>Save your letter to keep it with this tailored CV draft.</p>{content}</section> : <Dialog open={open} onOpenChange={close}><DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" onCloseAutoFocus={event => { if (returnFocusRef?.current) { event.preventDefault(); returnFocusRef.current.focus(); } }}>
    <DialogHeader><DialogTitle>AI cover letter</DialogTitle><DialogDescription>Save your letter to keep it with this tailored CV draft.</DialogDescription></DialogHeader>
    {content}
  </DialogContent></Dialog>;
}
