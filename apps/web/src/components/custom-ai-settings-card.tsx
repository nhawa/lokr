'use client';

import { useState } from 'react';
import { CheckCircle2, CircleAlert } from 'lucide-react';

import { deleteCustomAIConnection, getCustomAIConnection, saveCustomAIConnection, testCustomAIConnection } from '../lib/ai-connections/custom';
import { Alert, AlertDescription } from './ui/alert';
import { Button } from './ui/button';

export function CustomAISettingsForm({ provider, onActiveChange }: { provider: 'openrouter' | '9router' | 'custom'; onActiveChange: (active: boolean) => void }): React.ReactNode {
  const [initial] = useState(() => {
    try {
      return { saved: getCustomAIConnection(), error: '' };
    } catch (reason) {
      return { saved: null, error: reason instanceof Error ? reason.message : 'Could not load custom AI settings.' };
    }
  });
  const endpoint = provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : undefined;
  const savedForProvider = initial.saved && (provider === '9router' ? initial.saved.responseFormat === 'json_object' : !initial.saved.responseFormat && (provider === 'openrouter' ? initial.saved.baseURL === endpoint : initial.saved.baseURL !== 'https://openrouter.ai/api/v1')) ? initial.saved : null;
  const [baseURL, setBaseURL] = useState(savedForProvider?.baseURL ?? endpoint ?? '');
  const [model, setModel] = useState(savedForProvider?.model ?? '');
  const [apiKey, setApiKey] = useState('');
  const [active, setActive] = useState(Boolean(savedForProvider));
  const [activeDescription, setActiveDescription] = useState(savedForProvider ? `${savedForProvider.baseURL} · ${savedForProvider.model}` : '');
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initial.error);
  const [notice, setNotice] = useState('');

  function save(): void {
    setError('');
    setNotice('');
    try {
      let savedKey = '';
      try { const current = getCustomAIConnection(); if (current?.baseURL === baseURL.replace(/\/+$/, '')) savedKey = current.apiKey; } catch { /* Replace an invalid saved connection. */ }
      const saved = saveCustomAIConnection({ baseURL, model, apiKey: apiKey || savedKey, ...(provider === '9router' ? { responseFormat: 'json_object' as const } : {}) });
      setBaseURL(saved.baseURL);
      setModel(saved.model);
      setApiKey('');
      setActive(true);
      onActiveChange(true);
      setActiveDescription(`${saved.baseURL} · ${saved.model}`);
      setConsented(false);
      setNotice('Custom provider activated in this browser. AI tasks will ask for consent before sending data.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save custom AI settings.');
    }
  }

  function clear(): void {
    setError('');
    setNotice('');
    try {
      deleteCustomAIConnection();
      onActiveChange(false);
      setBaseURL(endpoint ?? '');
      setModel('');
      setApiKey('');
      setActive(false);
      setActiveDescription('');
      setConsented(false);
      setNotice('Custom provider cleared. AI tasks will use the existing OpenAI settings.');
    } catch {
      setError('Could not clear custom AI settings from this browser.');
    }
  }

  async function test(): Promise<void> {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = getCustomAIConnection();
      if (!saved) throw new Error('Activate a custom provider before testing it.');
      await testCustomAIConnection(saved);
      const current = getCustomAIConnection();
      if (!current || current.baseURL !== saved.baseURL || current.model !== saved.model || current.apiKey !== saved.apiKey || current.responseFormat !== saved.responseFormat) {
        throw new Error('Custom provider settings changed during the test. Test the active settings again.');
      }
      setNotice(saved.responseFormat === 'json_object'
        ? '9Router returned a valid JSON-object response using the selected model. No CV or job data was sent.'
        : 'The provider returned a model list. This does not guarantee access to the selected model.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not test the custom provider.');
    } finally {
      setBusy(false);
    }
  }

  return <>
      {provider === 'openrouter' ? <p className="muted">Endpoint: https://openrouter.ai/api/v1</p> : <label className="form-field">Base URL<input aria-label="Custom provider base URL" value={baseURL} onChange={(event) => { setBaseURL(event.target.value); setConsented(false); }} placeholder={provider === '9router' ? 'https://your-9router.example/v1' : 'https://provider.example/v1'} disabled={busy} /></label>}
      {provider === '9router' && <p className="muted">9Router uses JSON object mode. Lokr validates the returned structure and source evidence before accepting results.</p>}
      <label className="form-field">Model<input aria-label="Custom provider model" value={model} onChange={(event) => { setModel(event.target.value); setConsented(false); }} placeholder="provider/model:version" disabled={busy} /></label>
      <label className="form-field">API key<input aria-label="Custom provider API key" type="password" value={apiKey} placeholder={active ? '••••••••••••' : undefined} onChange={(event) => { setApiKey(event.target.value); setConsented(false); }} autoComplete="off" spellCheck="false" disabled={busy} /><small>{active ? 'Leave blank to keep the saved key.' : 'The key is stored only in this browser.'}</small></label>
      <p className="muted">{active ? `Active: ${activeDescription}` : 'Custom provider is not active.'}</p>
      {!active && initial.saved && <p className="muted">The existing provider at {initial.saved.baseURL} remains active until you save these settings.</p>}
      <fieldset className="privacy-consent">
        <legend>Privacy disclosure</legend>
        <p>{provider === '9router' ? 'Testing sends a short JSON-object prompt and your API key directly from your browser to the active model’s /chat/completions endpoint. No CV or job data is sent. AI tasks send the disclosed CV or job data to the provider; its terms govern processing and retention.' : 'Testing sends your API key directly from your browser to the active custom base URL&apos;s /models endpoint. AI tasks send the key and the disclosed task data to the selected provider; its terms govern processing and retention. No CV or job data is sent by the connection test.'}</p>
        <label><input type="checkbox" checked={consented} onChange={(event) => setConsented(event.target.checked)} disabled={busy} />I understand and want to activate these custom provider settings.</label>
      </fieldset>
      {error && <Alert variant="destructive" className="status-alert"><CircleAlert size={16} aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
      {notice && <Alert className="status-alert"><CheckCircle2 size={16} aria-hidden="true" /><AlertDescription>{notice}</AlertDescription></Alert>}
      <div className="settings-actions">
        <Button onClick={save} disabled={busy || !consented}>Save and activate</Button>
        <Button variant="secondary" onClick={() => void test()} disabled={busy || !active}>Test active connection</Button>
        <Button variant="secondary" onClick={clear} disabled={busy || (!active && !initial.error)}>Clear custom provider</Button>
      </div>
  </>;
}
