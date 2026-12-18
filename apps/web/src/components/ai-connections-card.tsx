'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, LoaderCircle, Plus, RefreshCw } from 'lucide-react';

import { getCodexStatus, runCodexChecklist, type CodexRunnerStatus } from '../lib/codex/client';
import { testOpenAIConnection } from '../lib/ai-connections/client';
import { testCustomAIConnection } from '../lib/ai-connections/custom';
import {
  activateAIConnection, addAIConnection, apiProviders, clearAIConnectionStorage,
  defaultBaseURLs, defaultConnectionName, defaultOpenAIModel, deleteAIConnection, ensureAIConnectionState,
  providerDisplayName, setAIConnectionTestStatus, subscribeAIConnections, toCustomAIConnection,
  updateAIConnection, type AIConnectionState, type APIConnection, type APIProvider, type CLIConnection,
  type CLIProvider, type StoredAIConnection,
} from '../lib/ai-connections/store';
import { Alert, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

type FormState = {
  mode: 'add' | 'edit';
  id?: string;
  kind: 'api' | 'cli';
  provider: APIProvider | CLIProvider;
  name: string;
  baseURL: string;
  model: string;
  apiKey: string;
};

function freshForm(): FormState {
  return {
    mode: 'add', kind: 'api', provider: 'openai', name: defaultConnectionName('openai'),
    baseURL: '', model: defaultOpenAIModel, apiKey: '',
  };
}

function formForEdit(connection: StoredAIConnection): FormState {
  if (connection.kind === 'api') {
    return {
      mode: 'edit', id: connection.id, kind: 'api', provider: connection.provider, name: connection.name,
      baseURL: connection.baseURL, model: connection.model, apiKey: '',
    };
  }
  return {
    mode: 'edit', id: connection.id, kind: 'cli', provider: connection.provider, name: connection.name,
    baseURL: '', model: '', apiKey: '',
  };
}

function testStatusText(connection: APIConnection): string {
  if (connection.lastTestStatus === 'succeeded') return 'Test passed in this browser';
  if (connection.lastTestStatus === 'failed') return 'Test failed in this browser';
  return 'Not tested in this session';
}

function codexStatusText(status: CodexRunnerStatus | null, error: string): string {
  if (error) return error;
  if (!status) return 'Checking runner…';
  return status.state === 'ready' ? 'Available' : `Unavailable · ${status.message}`;
}

export function AIConnectionsCard(): React.ReactNode {
  const [state, setState] = useState<AIConnectionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [testingId, setTestingId] = useState('');
  const [cliStatus, setCliStatus] = useState<CodexRunnerStatus | null>(null);
  const [cliError, setCliError] = useState('');
  const [cliResult, setCliResult] = useState('');

  const hasCli = !!state?.connections.some(connection => connection.kind === 'cli');
  const refreshCodex = useCallback(async (isActive: () => boolean = () => true) => {
    setCliError('');
    try {
      const value = await getCodexStatus();
      if (isActive()) setCliStatus(value);
    } catch (reason) {
      if (isActive()) { setCliStatus(null); setCliError(reason instanceof Error ? reason.message : 'Could not check the CLI runner.'); }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async (showLoading: boolean) => {
      if (showLoading) setLoading(true);
      setLoadError('');
      try {
        const loaded = await ensureAIConnectionState();
        if (active) setState(loaded);
      } catch (reason) {
        if (active) setLoadError(reason instanceof Error ? reason.message : 'Could not load AI connections.');
      } finally {
        if (active && showLoading) setLoading(false);
      }
    };
    void load(true);
    const unsubscribe = subscribeAIConnections(() => { void load(false); });
    return () => { active = false; unsubscribe(); };
  }, [loadAttempt]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (!hasCli) { setCliStatus(null); setCliError(''); return; }
      void refreshCodex(() => active);
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [hasCli, refreshCodex]);

  function clearMessages(): void {
    setError('');
    setNotice('');
  }

  function openAdd(): void {
    clearMessages();
    setForm(freshForm());
  }

  function openEdit(connection: StoredAIConnection): void {
    clearMessages();
    setForm(formForEdit(connection));
  }

  function changeKind(kind: 'api' | 'cli'): void {
    const provider: APIProvider | CLIProvider = kind === 'api' ? 'openai' : 'codex';
    setForm(current => current && ({
      ...current, kind, provider, name: defaultConnectionName(provider),
      baseURL: '', model: kind === 'api' ? defaultOpenAIModel : '', apiKey: '',
    }));
    setError('');
  }

  function changeProvider(provider: APIProvider | CLIProvider): void {
    setForm(current => current && ({
      ...current, provider, name: defaultConnectionName(provider),
      baseURL: '', model: provider === 'openai' ? defaultOpenAIModel : '', apiKey: '',
    }));
    setError('');
  }

  function save(): void {
    if (!form || busy) return;
    setBusy(true);
    clearMessages();
    try {
      let next: AIConnectionState;
      if (form.mode === 'add') {
        next = form.kind === 'api'
          ? addAIConnection({
            kind: 'api', provider: form.provider as APIProvider, name: form.name,
            baseURL: form.baseURL, model: form.model, apiKey: form.apiKey,
          })
          : addAIConnection({ kind: 'cli', provider: form.provider as CLIProvider, name: form.name });
      } else {
        next = form.kind === 'api'
          ? updateAIConnection(form.id!, {
            kind: 'api', provider: form.provider as APIProvider, name: form.name,
            baseURL: form.baseURL, model: form.model, apiKey: form.apiKey || undefined,
          })
          : updateAIConnection(form.id!, { kind: 'cli', provider: form.provider as CLIProvider, name: form.name });
      }
      setState(next);
      setForm(null);
      setNotice(form.mode === 'add' ? 'Connection added. Activate it to use it for AI tasks.' : 'Connection updated.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the AI connection.');
    } finally {
      setBusy(false);
    }
  }

  function activate(id: string): void {
    if (busy) return;
    setBusy(true);
    clearMessages();
    try {
      const next = activateAIConnection(id);
      setState(next);
      setNotice('Connection activated.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not activate the AI connection.');
    } finally {
      setBusy(false);
    }
  }

  function remove(connection: StoredAIConnection): void {
    if (busy || !window.confirm(`Delete "${connection.name}" and any browser-saved API key?`)) return;
    setBusy(true);
    clearMessages();
    try {
      const next = deleteAIConnection(connection.id);
      setState(next);
      if (form?.id === connection.id) setForm(null);
      setNotice('Connection deleted.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete the AI connection.');
    } finally {
      setBusy(false);
    }
  }

  async function testConnection(connection: APIConnection): Promise<void> {
    if (busy) return;
    setBusy(true);
    setTestingId(connection.id);
    clearMessages();
    try {
      if (connection.provider === 'openai') await testOpenAIConnection({ model: connection.model, apiKey: connection.apiKey });
      else await testCustomAIConnection(toCustomAIConnection(connection));
      setState(setAIConnectionTestStatus(connection.id, 'succeeded'));
      setNotice(`Connection test passed for ${connection.name}. No CV or job data was sent.`);
    } catch (reason) {
      try { setState(setAIConnectionTestStatus(connection.id, 'failed')); } catch { /* Preserve the original test error. */ }
      setError(reason instanceof Error ? reason.message : 'The connection test could not be completed.');
    } finally {
      setTestingId('');
      setBusy(false);
    }
  }

  async function runChecklist(connection: CLIConnection): Promise<void> {
    if (busy || cliStatus?.state !== 'ready') return;
    setBusy(true);
    setCliResult('');
    setCliError('');
    clearMessages();
    try {
      setCliResult((await runCodexChecklist()).result);
    } catch (reason) {
      setCliError(reason instanceof Error ? reason.message : `The CLI provider ${connection.name} could not complete the action.`);
    } finally {
      setBusy(false);
      void refreshCodex();
    }
  }

  function clearStorage(): void {
    if (!window.confirm('Clear all browser-saved AI connections and keys? This cannot be undone.')) return;
    try {
      clearAIConnectionStorage();
      setForm(null);
      clearMessages();
      setLoadAttempt(value => value + 1);
      setNotice('Saved AI connections cleared. Add a connection to use AI tasks again.');
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : 'Could not clear browser storage.');
    }
  }

  const apiProviderOptions = apiProviders.map(provider => (
    <option key={provider} value={provider}>
      {provider === 'openai' ? 'OpenAI API (BYOK)' : provider === 'openrouter' ? 'OpenRouter' : provider === '9router' ? '9Router' : 'Custom OpenAI-compatible'}
    </option>
  ));

  return <Card id="settings-ai" className="settings-ai" role="region" aria-labelledby="settings-ai-title">
    <CardHeader><CardTitle id="settings-ai-title">AI providers</CardTitle></CardHeader>
    <CardContent className="grid min-w-0 gap-4">
      <p className="muted">Add one or more AI connections. API keys stay in this browser&apos;s local storage and are never sent to or retained by the server. Only the active connection is used by AI tasks, and each task asks for consent before sending CV or job data.</p>
      <p className="muted">Browser scripts and extensions with access to this site may read saved keys. Use only a browser you trust. CLI connections are managed here; running AI tasks through a CLI is not supported yet.</p>

      {error && <Alert variant="destructive" className="status-alert"><CircleAlert size={16} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
      {notice && <Alert className="status-alert"><CheckCircle2 size={16} aria-hidden="true" /><AlertDescription>{notice}</AlertDescription></Alert>}

      {loading ? <p role="status">Loading AI connections…</p> : loadError ? <div className="grid gap-2" role="alert">
        <p>{loadError}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => setLoadAttempt(value => value + 1)}>Retry</Button>
          <Button type="button" variant="secondary" onClick={clearStorage}>Clear saved AI connections</Button>
        </div>
      </div> : state && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">{state.activeId ? `Active connection: ${state.connections.find(item => item.id === state.activeId)?.name ?? ''}` : 'No active connection. Activate one before running AI tasks.'}</p>
          {!form && <Button type="button" onClick={openAdd} disabled={busy}><Plus size={16} aria-hidden="true" />Add connection</Button>}
        </div>

        {!state.connections.length && <p className="rounded-lg border border-dashed border-neutral-200 px-4 py-5 text-sm text-neutral-500">No AI connections yet. Add a BYOK API or CLI connection.</p>}

        {state.connections.length > 0 && <ul className="grid min-w-0 gap-3">
          {state.connections.map(connection => {
            const active = connection.id === state.activeId;
            return <li key={connection.id} className="grid min-w-0 gap-3 rounded-lg border border-neutral-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words text-sm font-semibold">{connection.name}</h3>
                    {active && <Badge variant="success">Active</Badge>}
                  </div>
                  <p className="break-words text-sm text-neutral-600">
                    {connection.kind === 'api'
                      ? `${providerDisplayName(connection.provider)} · ${connection.model} · ${connection.baseURL}`
                      : providerDisplayName(connection.provider)}
                  </p>
                  {connection.kind === 'api' && <dl className="mt-2 grid gap-1 text-sm text-neutral-600">
                    <div><dt className="inline font-medium">Key: </dt><dd className="inline">Saved in this browser only</dd></div>
                    <div><dt className="inline font-medium">Test: </dt><dd className="inline">{testStatusText(connection)}</dd></div>
                  </dl>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!active && <Button type="button" variant="secondary" disabled={busy} aria-label={`Activate ${connection.name}`} onClick={() => activate(connection.id)}>Activate</Button>}
                  <Button type="button" variant="secondary" disabled={busy} aria-label={`Edit ${connection.name}`} onClick={() => openEdit(connection)}>Edit</Button>
                  {connection.kind === 'api' && <Button type="button" variant="secondary" disabled={busy} aria-label={`Test ${connection.name}`} onClick={() => void testConnection(connection)}>{testingId === connection.id && <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />}Test</Button>}
                  <Button type="button" variant="secondary" disabled={busy} aria-label={`Delete ${connection.name}`} onClick={() => remove(connection)}>Delete</Button>
                </div>
              </div>
              {connection.kind === 'cli' && <div className="grid gap-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm">
                <div><span className="font-medium">Runner: </span><span>{codexStatusText(cliStatus, cliError)}</span></div>
                {connection.provider === 'codex' && <>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" disabled={busy} aria-label={`Refresh status for ${connection.name}`} onClick={() => void refreshCodex()}><RefreshCw size={16} aria-hidden="true" />Refresh status</Button>
                    <Button type="button" disabled={busy || cliStatus?.state !== 'ready'} aria-label={`Run checklist for ${connection.name}`} onClick={() => void runChecklist(connection)}>{busy && <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />}Run checklist</Button>
                  </div>
                  {cliResult && <p role="status">{cliResult}</p>}
                </>}
              </div>}
            </li>;
          })}
        </ul>}

        {form && <form className="grid min-w-0 gap-3 rounded-lg border border-neutral-200 p-4" onSubmit={event => { event.preventDefault(); save(); }}>
          <h3 className="text-sm font-semibold">{form.mode === 'add' ? 'Add connection' : `Edit ${form.name || 'connection'}`}</h3>
          <label className="form-field">Connection type
            <select aria-label="Connection type" value={form.kind} disabled={busy || form.mode === 'edit'} onChange={event => changeKind(event.target.value as 'api' | 'cli')}>
              <option value="api">API (BYOK)</option>
              <option value="cli">CLI</option>
            </select>
          </label>
          <label className="form-field">Provider
            <select aria-label="Provider" value={form.provider} disabled={busy || form.mode === 'edit'} onChange={event => changeProvider(event.target.value as APIProvider | CLIProvider)}>
              {form.kind === 'api' ? apiProviderOptions : <>
                <option value="codex">Codex</option>
                <option value="claude" disabled>Claude — Coming soon</option>
              </>}
            </select>
          </label>
          <label className="form-field">Connection name
            <input aria-label="Connection name" value={form.name} maxLength={80} disabled={busy} onChange={event => setForm(current => current && { ...current, name: event.target.value })} />
          </label>
          {form.kind === 'api' ? <>
            {form.provider === 'openai' || form.provider === 'openrouter'
              ? <p className="muted">Endpoint: {defaultBaseURLs[form.provider]}</p>
              : <label className="form-field">Base URL
                <input aria-label="Base URL" value={form.baseURL} disabled={busy} placeholder={form.provider === '9router' ? 'https://your-9router.example/v1' : 'https://provider.example/v1'} onChange={event => setForm(current => current && { ...current, baseURL: event.target.value })} />
              </label>}
            {form.provider === '9router' && <p className="muted">9Router uses JSON object mode. Lokr validates the returned structure and source evidence before accepting results.</p>}
            <label className="form-field">Model
              <input aria-label="Model" value={form.model} maxLength={200} disabled={busy} placeholder="provider/model:version" onChange={event => setForm(current => current && { ...current, model: event.target.value })} />
            </label>
            <label className="form-field">API key
              <input aria-label="API key" type="password" value={form.apiKey} placeholder={form.mode === 'edit' ? '••••••••••••' : undefined} autoComplete="off" spellCheck="false" disabled={busy} onChange={event => setForm(current => current && { ...current, apiKey: event.target.value })} />
              {form.mode === 'edit' && <small>Leave blank to keep the saved key.</small>}
            </label>
            {form.provider !== 'openai' && <p className="muted">Testing sends your API key directly from this browser to the endpoint; no CV or job data is sent. AI tasks send the disclosed data to this connection after consent.</p>}
          </> : <p className="muted">CLI connections rely on the restricted server-side runner. Authentication stays in the runner environment and is never stored in this browser.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{form.mode === 'add' ? 'Save connection' : 'Save changes'}</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setForm(null); setError(''); }}>Cancel</Button>
          </div>
        </form>}
      </>}
    </CardContent>
  </Card>;
}
