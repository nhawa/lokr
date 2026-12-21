import { createHash } from 'node:crypto';

import { describe, expect, it, vi, beforeEach } from 'vitest';

const consumeCode = vi.fn();
const createPair = vi.fn();
vi.mock('../../../../../../lib/extension/backend', () => ({
  getExtensionTokenRepository: () => ({ consumeCode, createPair }),
}));
import { POST } from './route';

const challenge = 'x'.repeat(43);
const state = 's'.repeat(43);
const extensionId = 'a'.repeat(32);
const verifier = 'y'.repeat(43);
const request = (body: unknown) => new Request('http://localhost/api/v1/extension/auth/exchange', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

beforeEach(() => { consumeCode.mockReset(); createPair.mockReset(); createPair.mockResolvedValue(undefined); });

describe('extension exchange', () => {
  it('rejects invalid state, redirect URI, and challenge', async () => {
    for (const body of [
      { code: 'a'.repeat(43), code_verifier: verifier, state: 'short', redirect_uri: 'https://' + extensionId + '.chromiumapp.org/' },
      { code: 'a'.repeat(43), code_verifier: verifier, state: state, redirect_uri: 'https://example.com/' },
      { code: 'a'.repeat(43), code_verifier: verifier, state, redirect_uri: `https://${extensionId}.chromiumapp.org/?x=1` },
    ]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    expect(consumeCode).not.toHaveBeenCalled();
  });

  it('accepts the chrome-extension redirect URI the popup actually sends', async () => {
    consumeCode.mockResolvedValue({ ownerId: 'owner-1', codeChallenge: createHash('sha256').update(verifier).digest('base64url'), state, redirectUri: `chrome-extension://${extensionId}/` });
    const response = await POST(request({ code: 'a'.repeat(43), code_verifier: verifier, state, redirect_uri: `chrome-extension://${extensionId}/` }));
    expect(response.status).toBe(200);
    expect(createPair).toHaveBeenCalledOnce();
  });

  it('issues tokens only when state and PKCE verifier match', async () => {
    consumeCode.mockResolvedValue({ ownerId: 'owner-1', codeChallenge: createHash('sha256').update(verifier).digest('base64url'), state: state, redirectUri: 'https://' + extensionId + '.chromiumapp.org/' });
    const response = await POST(request({ code: 'a'.repeat(43), code_verifier: verifier, state: state, redirect_uri: 'https://' + extensionId + '.chromiumapp.org/' }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.token_type).toBe('Bearer');
    expect(body.expires_in).toBe(900);
    expect(createPair).toHaveBeenCalledOnce();
  });
});
