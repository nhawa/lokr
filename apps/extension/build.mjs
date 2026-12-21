import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const outdir = new URL('./dist/', import.meta.url).pathname;
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp(new URL('./manifest.json', import.meta.url).pathname, `${outdir}manifest.json`);
await cp(new URL('./public/sidepanel/sidepanel.html', import.meta.url).pathname, `${outdir}sidepanel/sidepanel.html`, { recursive: true }).catch(async () => {
  await mkdir(`${outdir}sidepanel`, { recursive: true });
  await cp(new URL('./public/sidepanel/sidepanel.html', import.meta.url).pathname, `${outdir}sidepanel/sidepanel.html`);
});
await build({
  entryPoints: {
    'background/service-worker': 'src/background/service-worker.ts',
    'sidepanel/sidepanel': 'src/sidepanel/main.tsx',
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
