import 'server-only';

import { existsSync } from 'node:fs';
import { chromium, type Browser } from '@playwright/test';
import { problem, problemResponse } from '../api-contract/problem';

const systemChromium = '/usr/bin/chromium';

export async function renderCvPdf(text: string, filename: string, requestId: string): Promise<Response> {
  let browser: Browser | undefined;
  try {
    const options = { headless: true, timeout: 15_000 };
    browser = existsSync(systemChromium)
      ? await chromium.launch({ ...options, executablePath: systemChromium })
      : await chromium.launch(options).catch(() => chromium.launch({ ...options, channel: 'chrome' }));
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true });
    const safeText = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Tailored CV</title><style>@page{size:Letter;margin:0.65in}body{font:11pt/1.4 sans-serif;color:#161616}main{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body><main>${safeText}</main></body></html>`, { timeout: 10_000 });
    const pdf = await page.pdf({ format: 'Letter', preferCSSPageSize: true });
    const name = filename.replace(/\.pdf$/i, '').replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 100);
    return new Response(new Uint8Array(pdf), { headers: {
      'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name || 'tailored-cv'}.pdf"`, 'Cache-Control': 'no-store',
    } });
  } catch {
    return problemResponse(problem('export_unavailable', requestId));
  } finally {
    await browser?.close().catch(() => undefined);
  }
}
