import { spawn } from 'node:child_process';

const child = spawn('pnpm', ['start'], {
  env: { ...process.env, DATABASE_URL: 'postgresql://invalid:invalid@127.0.0.1:1/lokr_test' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
child.stdout.on('data', chunk => { output += chunk; });
child.stderr.on('data', chunk => { output += chunk; });
const timer = setTimeout(() => child.kill('SIGTERM'), 5_000);
const result = await new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal })));
clearTimeout(timer);
if (/\n\$ pnpm dev(?:\r?\n|$)|next dev|ready - started server/i.test(output)) throw new Error(`Development server launched after migration failure:\n${output}`);
if (result.code === 0 && !result.signal) throw new Error(`Startup unexpectedly succeeded:\n${output}`);
console.log('Startup failure was bounded and did not launch the development server.');
