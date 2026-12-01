'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';

import { getStoredOpenAIKey, listAIConnections, saveOpenAIConnection, testAIConnection, type AIConnectionSnapshot } from '../lib/ai-connections/client';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

const defaultModel = 'gpt-4.1-mini';

function connectionStatus(connection: AIConnectionSnapshot | null, hasLocalKey: boolean): string {
  if (!hasLocalKey) return 'Not connected';
  if (connection?.lastTestStatus === 'succeeded') return 'Connected';
  if (connection?.lastTestStatus === 'failed') return 'Connection needs attention';
  return 'Key saved locally · not tested';
}

export function ByokSettingsCard(): React.ReactNode {
  const [connection, setConnection] = useState<AIConnectionSnapshot | null>(null);
  const [model, setModel] = useState(defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [hasLocalKey, setHasLocalKey] = useState(() => Boolean(getStoredOpenAIKey()));
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function refresh(): Promise<void> {
    setError('');
    try {
      const connections = await listAIConnections();
      const activeConnection = connections.find((item) => item.isDefault) ?? connections[0] ?? null;
      setConnection(activeConnection);
      if (activeConnection?.model) setModel(activeConnection.model);
      setHasLocalKey(Boolean(getStoredOpenAIKey()));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load AI connection settings.');
    }
  }

  useEffect(() => {
    queueMicrotask(() => { void refresh(); });
  }, []);

  async function save(): Promise<void> {
    if (busy || !apiKey || !consented) return;

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const savedConnection = await saveOpenAIConnection({ model, apiKey, privacyConsent: true });
      setConnection(savedConnection);
      setApiKey('');
      setHasLocalKey(true);
      setNotice('API key saved in this browser only.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The AI connection could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function testConnection(): Promise<void> {
    if (busy || !connection || !hasLocalKey) return;

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const testedConnection = await testAIConnection(connection.id);
      setConnection(testedConnection);
      setNotice(testedConnection.lastTestStatus === 'succeeded' ? 'Connection test succeeded.' : 'Connection test failed. Check the API key and try again.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The connection test could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return <Card id="settings-byok" className="settings-byok" role="region" aria-labelledby="settings-byok-title">
    <CardHeader><CardTitle id="settings-byok-title">AI provider (BYOK)</CardTitle></CardHeader>
    <CardContent>
      <p className="muted">Use your own official OpenAI API key. The key stays in this browser&apos;s local storage and is never sent to or stored by the server.</p>
      <label className="form-field">
        Provider
        <select aria-label="AI provider" value="openai" disabled>
          <option value="openai">OpenAI API (BYOK)</option>
          <option value="codex" disabled>Codex CLI — unavailable</option>
        </select>
      </label>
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
        <div><dt>Connection</dt><dd>{connectionStatus(connection, hasLocalKey)}</dd></div>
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
      <div className="settings-actions">
        <Button variant="secondary" onClick={() => void refresh()} disabled={busy}><RefreshCw size={16} aria-hidden="true" />Refresh status</Button>
        <Button variant="secondary" onClick={() => void save()} disabled={busy || !apiKey || !consented}>{busy && <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />}Save API key locally</Button>
        <Button onClick={() => void testConnection()} disabled={busy || !connection || !hasLocalKey}>Test connection</Button>
      </div>
    </CardContent>
  </Card>;
}
