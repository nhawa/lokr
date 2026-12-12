'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';
import { getCodexStatus, runCodexChecklist, type CodexRunnerStatus } from '../lib/codex/client';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

const providerPreferenceKey = 'lokr.cli-provider';
const providers = [
  { id: 'codex', label: 'Codex', available: true },
  { id: 'claude', label: 'Claude — Coming soon', available: false },
] as const;
type ProviderId = typeof providers[number]['id'];

function selectedProvider(): ProviderId {
  const stored = window.localStorage.getItem(providerPreferenceKey);
  return stored === 'codex' ? stored : 'codex';
}

export function CodexRunnerCard() {
  const [provider, setProvider] = useState<ProviderId>('codex');
  const [status, setStatus] = useState<CodexRunnerStatus | null>(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = async (isActive: () => boolean = () => true) => {
    setError('');
    try { const value = await getCodexStatus(); if (isActive()) setStatus(value); }
    catch (reason) { if (isActive()) { setStatus(null); setError(reason instanceof Error ? reason.message : 'Could not check the CLI runner.'); } }
  };
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => { setProvider(selectedProvider()); void refresh(() => active); }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, []);
  const changeProvider = (next: ProviderId) => {
    if (next !== 'codex') return;
    window.localStorage.setItem(providerPreferenceKey, next);
    setProvider(next); setResult(''); setError('');
  };
  const run = async () => {
    if (busy || provider !== 'codex' || status?.state !== 'ready') return;
    setBusy(true); setError(''); setResult('');
    try { setResult((await runCodexChecklist()).result); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'The CLI provider could not complete the action.'); }
    finally { setBusy(false); void refresh(); }
  };
  const ready = provider === 'codex' && status?.state === 'ready';
  return <Card id="settings-runner" className="settings-runner" role="region" aria-labelledby="settings-runner-title"><CardHeader><CardTitle id="settings-runner-title">CLI provider</CardTitle></CardHeader><CardContent>
    <p className="muted">Runs the selected CLI only as a restricted server-side process. Credentials and CLI output traces never enter this browser.</p>
    <label className="select-wrap"><span className="sr-only">CLI provider</span><select aria-label="CLI provider" value={provider} onChange={event => changeProvider(event.target.value as ProviderId)} disabled={busy}>{providers.map(item => <option key={item.id} value={item.id} disabled={!item.available}>{item.label}</option>)}</select></label>
    <dl className="key-values"><div><dt>Runner</dt><dd>{status ? status.state === 'ready' ? 'Available' : 'Unavailable' : 'Checking…'}</dd></div><div><dt>Access</dt><dd>Local owner only</dd></div><div><dt>Action</dt><dd>Read-only review checklist</dd></div></dl>
    {status && <p className="muted">{status.message}</p>}
    {error && <Alert variant="destructive" className="status-alert"><CircleAlert size={16} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
    {result && <Alert className="status-alert"><CheckCircle2 size={16} aria-hidden="true" /><AlertDescription>{result}</AlertDescription></Alert>}
    <div className="settings-actions"><Button variant="secondary" onClick={() => void refresh()} disabled={busy}><RefreshCw size={16} aria-hidden="true" />Refresh status</Button><Button onClick={() => void run()} disabled={!ready || busy}>{busy && <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />}Run checklist</Button></div>
  </CardContent></Card>;
}
