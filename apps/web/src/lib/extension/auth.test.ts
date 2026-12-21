import { describe, expect, it } from 'vitest';

import { isExtensionRedirectUri } from './auth';

const id = 'a'.repeat(32);

describe('isExtensionRedirectUri', () => {
  it('accepts chrome-extension origin used by chrome.runtime.getURL', () => {
    expect(isExtensionRedirectUri(`chrome-extension://${id}/`)).toBe(true);
  });

  it('accepts launchWebAuthFlow chromiumapp form', () => {
    expect(isExtensionRedirectUri(`https://${id}.chromiumapp.org/`)).toBe(true);
  });

  it.each([
    ['https://example.com/', 'non-extension host'],
    [`chrome-extension://${id}/popup`, 'non-root path'],
    [`chrome-extension://${id}/?code=x`, 'query string'],
    [`chrome-extension://${'1'.repeat(32)}/`, 'non-base32 id'],
    [`chrome-extension://${id.slice(0, 31)}/`, 'short id'],
    [`http://${id}.chromiumapp.org/`, 'http chromiumapp'],
    [`chrome-extension://${id}.example.com/`, 'suffixed host'],
    ['not-a-url', 'malformed'],
  ])('rejects %s (%s)', (value) => {
    expect(isExtensionRedirectUri(value)).toBe(false);
  });
});
