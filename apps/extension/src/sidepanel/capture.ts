import type { ExtractionResult } from '../extractors/types';

export type CaptureOutcome =
  | { kind: 'ok'; result: ExtractionResult; tabUrl: string }
  | { kind: 'unsupported'; tabUrl: string }
  | { kind: 'failed'; tabUrl: string };

// __lokrExtractJob is declared in src/extractors/entry.ts with DocLike.

export async function captureActiveTab(): Promise<CaptureOutcome> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) return { kind: 'failed', tabUrl: '' };
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['extractor.js'] });
    const injections = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (url: string) => window.__lokrExtractJob?.(document as never, url) ?? { status: 'failed' as const, source: 'generic' as const, warnings: ['extraction_failed'] },
      args: [tab.url],
    });
    const result = injections[0]?.result;
    if (!result) return { kind: 'failed', tabUrl: tab.url };
    return result.status === 'ok' ? { kind: 'ok', result, tabUrl: tab.url } : result.status === 'unsupported' ? { kind: 'unsupported', tabUrl: tab.url } : { kind: 'failed', tabUrl: tab.url };
  } catch {
    return { kind: 'failed', tabUrl: tab.url };
  }
}
