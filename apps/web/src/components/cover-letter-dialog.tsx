'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { getStoredOpenAIKey, listAIConnections } from '../lib/ai-connections/client';
import { getCustomAIConnection, validateCustomAIConnection, type CustomAIConnection } from '../lib/ai-connections/custom';
import { downloadBlob } from '../lib/pdf-download';
import { generateCoverLetter } from '../lib/tailoring/cover-letter';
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

export function CoverLetterDialog({ open, onOpenChange, sourceCv, tailoredCv, job, returnFocusRef, page = false }: {
  open: boolean; onOpenChange: (open: boolean) => void; sourceCv: string; tailoredCv: string; job: string; returnFocusRef?: RefObject<HTMLButtonElement | null>; page?: boolean;
}) {
  const [connection, setConnection] = useState<CustomAIConnection | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [approach, setApproach] = useState('');
  const [consent, setConsent] = useState(false);
  const [letter, setLetter] = useState('');
  const [hasDraft, setHasDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const active = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const settingsGeneration = useRef(0);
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
    if (!page || !letter.trim()) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const confirmNavigation = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest('a[href^="#/"]');
      if (anchor && !window.confirm('Discard this unsaved cover letter?')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', confirmNavigation, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', confirmNavigation, true); };
  }, [page, letter]);
  function close(next: boolean) {
    if (next) { onOpenChange(true); return; }
    if (letter.trim() && !window.confirm('Discard this unsaved cover letter?')) return;
    generation.current++; active.current?.abort(); active.current = null;
    setApproach(''); setConsent(false); setLetter(''); setHasDraft(false); setError(''); setCopyStatus(''); setBusy(false); setConnection(null);
    onOpenChange(false);
  }
  async function generate() {
    if (!connection || !consent || busy || active.current) return;
    if (letter.trim() && !window.confirm('Replace the current cover letter if generation succeeds?')) return;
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
      setLetter(result); setHasDraft(true); setConsent(false); setCopyStatus('');
    } catch (reason) {
      if (generation.current === current && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not generate a cover letter.');
    } finally {
      if (generation.current === current) { setBusy(false); active.current = null; }
    }
  }
  const content = <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap gap-2" aria-label="Suggested approaches">{suggestions.map(([label, text]) => <Button key={label} type="button" variant="outline" size="sm" disabled={busy} onClick={() => {
        if (approach && approach !== text && !window.confirm('Replace your current cover letter approach?')) return;
        setApproach(text); setConsent(false);
      }}>{label}</Button>)}</div>
      <label className="form-field">Cover letter approach (optional)<textarea maxLength={1000} value={approach} disabled={busy} onChange={event => { setApproach(event.target.value); setConsent(false); }} /></label>
      {settingsError ? <div role="alert"><p>{settingsError} <a href="#/settings">Settings</a></p><Button type="button" variant="secondary" onClick={() => void loadSettings()}>Retry settings</Button></div> : connection ? <>
        <p className="text-sm">The reviewed source CV snapshot, reviewed tailored CV text, saved job description and optional approach will be sent directly from this browser to {connection.baseURL}, using model {connection.model}. This data leaves your browser; the provider’s processing and retention terms apply. The key stays in browser storage and is not sent to Lokr, but browser scripts and extensions may access it.</p>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />I agree to send this data to the selected provider for a cover letter.</label>
        <div><Button type="button" disabled={!consent || busy} onClick={() => void generate()}>{busy ? 'Generating cover letter…' : 'Generate cover letter'}</Button></div>
      </> : <p role="status">Loading AI settings…</p>}
      {error && <p role="alert">{error}</p>}
      {hasDraft && <><p>Review all claims before using this letter.</p><label className="form-field">Cover letter draft<textarea rows={10} maxLength={4000} value={letter} disabled={busy} onChange={event => { setLetter(event.target.value); setCopyStatus(''); }} /></label>
        <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={!letter.trim()} onClick={() => { void navigator.clipboard.writeText(letter).then(() => setCopyStatus('Copied to clipboard.'), () => setCopyStatus('Copy failed. Select the letter text and copy it manually.')); }}>Copy letter</Button><Button type="button" variant="secondary" disabled={!letter.trim()} onClick={() => downloadBlob(new Blob([letter], { type: 'text/plain;charset=utf-8' }), 'cover-letter.txt')}>Download .txt</Button></div>
        {copyStatus && <p role="status">{copyStatus}</p>}</>}
    </div>;
  return page ? <section aria-label="Cover letter editor" className="grid gap-4"><p>Not saved in Lokr. Copy or download before closing.</p>{content}</section> : <Dialog open={open} onOpenChange={close}><DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" onCloseAutoFocus={event => { if (returnFocusRef?.current) { event.preventDefault(); returnFocusRef.current.focus(); } }}>
    <DialogHeader><DialogTitle>AI cover letter</DialogTitle><DialogDescription>Not saved in Lokr. Copy or download before closing.</DialogDescription></DialogHeader>
    {content}
  </DialogContent></Dialog>;
}
