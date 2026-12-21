import { extractJob } from './index.js';

declare global {
  interface Window { __lokrExtractJob?: typeof extractJob }
}

window.__lokrExtractJob = extractJob;
