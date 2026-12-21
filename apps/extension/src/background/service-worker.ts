import { exchangeCode } from '../lib/api';

type ConnectMessage = { type: 'connect'; instanceUrl: string };

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function connect(instanceUrl: string): Promise<void> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const redirectUri = chrome.identity.getRedirectURL();
  const returnedUrl = await chrome.identity.launchWebAuthFlow({
    url: `${instanceUrl}/extension/connect?challenge=${encodeURIComponent(challenge)}&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
    interactive: true,
  });
  if (!returnedUrl) throw new Error('cancelled');
  const returned = new URL(returnedUrl);
  const code = returned.searchParams.get('code');
  if (!code || returned.searchParams.get('state') !== state) throw new Error('state mismatch');
  await exchangeCode({ code, codeVerifier: verifier, state, redirectUri });
}

chrome.runtime.onMessage.addListener((message: ConnectMessage) => {
  if (message?.type === 'connect') {
    void connect(message.instanceUrl).catch(() => {
      // The popup polls storage and times out; failures are surfaced there.
    });
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  await chrome.sidePanel.open({ tabId: tab.id });
});
