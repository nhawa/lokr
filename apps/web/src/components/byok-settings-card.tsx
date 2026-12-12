'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';

import { getStoredOpenAIKey, listAIConnections, saveOpenAIConnection, testAIConnection, type AIConnectionSnapshot } from '../lib/ai-connections/client';
import { deleteCustomAIConnection, getCustomAIConnection } from '../lib/ai-connections/custom';
import { CustomAISettingsForm } from './custom-ai-settings-card';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

const defaultModel = 'gpt-4.1-mini';
const openRouterURL = 'https://openrouter.ai/api/v1';
type Provider = 'openai' | 'openrouter' | '9router' | 'custom';

function connectionStatus(status: 'succeeded' | 'failed' | null, hasLocalKey: boolean): string {
  if (!hasLocalKey) return 'Not connected';
  if (status === 'succeeded') return 'Model access verified in this browser';
  if (status === 'failed') return 'Connection test failed in this browser';
  return 'Key saved locally · not tested in this session';
}

export function ByokSettingsCard(): React.ReactNode {
  const [provider, setProvider] = useState<Provider>('openai');
  const [customActive, setCustomActive] = useState(false);
  const [connection, setConnection] = useState<AIConnectionSnapshot | null>(null);
  const [model, setModel] = useState(defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [hasLocalKey, setHasLocalKey] = useState(() => Boolean(getStoredOpenAIKey()));
  const [consented, setConsented] = useState(false);
  const [testStatus, setTestStatus] = useState<'succeeded' | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function refresh(isActive: () => boolean = () => true): Promise<void> {
    setError('');
    setNotice('');
    setTestStatus(null);
    try {
      const connections = await listAIConnections();
      if (!isActive()) return;
      const activeConnection = connections.find((item) => item.isDefault) ?? connections[0] ?? null;
      setConnection(activeConnection);
      if (activeConnection?.model) setModel(activeConnection.model);
      setHasLocalKey(Boolean(getStoredOpenAIKey()));
    } catch (reason) {
      if (isActive()) setError(reason instanceof Error ? reason.message : 'Could not load AI connection settings.');
    }
  }

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      try {
        const custom = getCustomAIConnection();
        if (custom) { setCustomActive(true); setProvider(custom.responseFormat === 'json_object' ? '9router' : custom.baseURL === openRouterURL ? 'openrouter' : 'custom'); }
      } catch {
        setCustomActive(true);
        setProvider('custom');
      }
      void refresh(() => active);
    }, 0);
    function onStorage(event: StorageEvent): void {
      if (event.storageArea === window.localStorage && (event.key === 'lokr.ai.openai.api-key' || event.key === null)) {
        setHasLocalKey(Boolean(getStoredOpenAIKey()));
        setNotice('');
        setTestStatus(null);
      }
    }
    window.addEventListener('storage', onStorage);
    return () => { active = false; window.clearTimeout(timer); window.removeEventListener('storage', onStorage); };
  }, []);

  async function save(): Promise<void> {
    if (busy || !apiKey || !consented) return;

    setBusy(true);
    setError('');
    setNotice('');
    setTestStatus(null);
    try {
      const savedConnection = await saveOpenAIConnection({ model, apiKey, privacyConsent: true });
      deleteCustomAIConnection();
      setCustomActive(false);
      setConnection(savedConnection);
      setApiKey('');
      setHasLocalKey(true);
      setNotice('API key saved in this browser only.');
    } catch (reason) {
      setHasLocalKey(Boolean(getStoredOpenAIKey()));
      setError(reason instanceof Error ? reason.message : 'The AI connection could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function testConnection(): Promise<void> {
    if (busy || !connection?.model || !hasLocalKey) return;

    setBusy(true);
    setError('');
    setNotice('');
    setTestStatus(null);
    const testedKey = getStoredOpenAIKey();
    try {
      await testAIConnection(connection.model);
      if (getStoredOpenAIKey() !== testedKey) return;
      setTestStatus('succeeded');
      setNotice('OpenAI confirmed access to the saved model from this browser.');
    } catch (reason) {
      if (getStoredOpenAIKey() !== testedKey) return;
      setTestStatus('failed');
      setError(reason instanceof Error ? reason.message : 'The connection test could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return <Card id="settings-byok" className="settings-byok" role="region" aria-labelledby="settings-byok-title">
    <CardHeader><CardTitle id="settings-byok-title">AI provider (BYOK)</CardTitle></CardHeader>
    <CardContent>
      <p className="muted">Use your own API key. The key stays in this browser&apos;s local storage and is never sent to or stored by the server.</p>
      <p className="muted">Browser scripts and extensions with access to this site may be able to read your saved key. Only use this option on a browser you trust.</p>
      <label className="form-field">
        Provider
        <select aria-label="AI provider" value={provider} disabled={busy} onChange={event => { setProvider(event.target.value as Provider); setError(''); setNotice(''); setConsented(false); }}>
          <option value="openai">OpenAI API (BYOK)</option>
          <option value="openrouter">OpenRouter</option>
          <option value="9router">9Router</option>
          <option value="custom">Custom OpenAI-compatible</option>
        </select>
      </label>
      {provider === 'openai' ? <>
      <label className="form-field">
        Model
        <input aria-label="AI model" value={model} onChange={(event) => setModel(event.target.value)} placeholder={defaultModel} disabled={busy} />
      </label>
      <label className="form-field">
        OpenAI API key
        <input aria-label="OpenAI API key" type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} autoComplete="off" spellCheck="false" disabled={busy} />
        <small>{hasLocalKey ? 'A key is saved only in this browser. Enter a new key to replace it.' : 'Enter a key only when you are ready to save it in this browser.'}</small>
      </label>
      <dl className="key-values">
        <div><dt>Connection</dt><dd>{connectionStatus(testStatus, hasLocalKey)}</dd></div>
        <div><dt>Stored key</dt><dd>{hasLocalKey ? 'This browser only' : 'Not configured'}</dd></div>
        <div><dt>Data sharing</dt><dd>No CV or job data is sent until you explicitly run an AI task.</dd></div>
      </dl>
      <fieldset className="privacy-consent">
        <legend>Privacy disclosure</legend>
        <p>When you explicitly run an AI task, Lokr sends the selected CV and job description to OpenAI. OpenAI&apos;s retention and processing are governed by its terms. The API key remains in this browser and is never sent to Lokr&apos;s server.</p>
        <label><input type="checkbox" checked={consented} onChange={(event) => setConsented(event.target.checked)} disabled={busy} />I understand this disclosure and consent to use OpenAI for future AI tasks.</label>
      </fieldset>
      {error && <Alert variant="destructive" className="status-alert"><CircleAlert size={16} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
      {notice && <Alert className="status-alert"><CheckCircle2 size={16} aria-hidden="true" /><AlertDescription>{notice}</AlertDescription></Alert>}
      {customActive && <p className="muted">Another provider remains active until you save or activate OpenAI.</p>}
      <div className="settings-actions">
        <Button variant="secondary" onClick={() => void refresh()} disabled={busy}><RefreshCw size={16} aria-hidden="true" />Refresh status</Button>
        <Button variant="secondary" onClick={() => void save()} disabled={busy || !apiKey || !consented}>{busy && <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />}Save API key locally</Button>
        {customActive && hasLocalKey && connection?.model && <Button variant="secondary" onClick={() => { deleteCustomAIConnection(); setCustomActive(false); setNotice('OpenAI activated in this browser.'); }} disabled={busy}>Use saved OpenAI connection</Button>}
        <Button onClick={() => void testConnection()} disabled={busy || !connection?.model || !hasLocalKey}>Test saved model</Button>
      </div>
      </> : <CustomAISettingsForm key={provider} provider={provider} onActiveChange={setCustomActive} />}
    </CardContent>
  </Card>;
}
