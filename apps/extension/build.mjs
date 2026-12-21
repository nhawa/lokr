import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const outdir = new URL('./dist/', import.meta.url).pathname;
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp(new URL('./manifest.json', import.meta.url).pathname, `${outdir}manifest.json`);
await cp(new URL('./public/popup.html', import.meta.url).pathname, `${outdir}popup/popup.html`, { recursive: true }).catch(async () => {
  await mkdir(`${outdir}popup`, { recursive: true });
  await cp(new URL('./public/popup.html', import.meta.url).pathname, `${outdir}popup/popup.html`);
});
await build({
  entryPoints: {
    'background/service-worker': 'src/background/service-worker.ts',
    'popup/popup': 'src/popup/main.tsx',
    extractor: 'src/extractors/entry.ts',
  },
  outdir,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  jsx: 'automatic',
  loader: { '.css': 'css' },
  logLevel: 'info',
});
