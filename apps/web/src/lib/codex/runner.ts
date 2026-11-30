import 'server-only';

import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const STATUS_TIMEOUT_MS = 2_500;
const RUN_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 16_384;
const MAX_RESPONSE_CHARS = 3_000;
const FIXED_PROMPT = 'Provide a concise, read-only checklist for reviewing a job application. Do not inspect files, run commands, or make changes.';

export type CodexRunnerStatus = {
  state: 'ready' | 'unavailable' | 'not_authenticated' | 'misconfigured';
  message: string;
};

type ProcessResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean };

let activeRun = false;

function executable(): string { return process.env.LOKR_CODEX_BIN?.trim() || 'codex'; }

async function configuredWorkdir(): Promise<string | null> {
  const configured = process.env.LOKR_CODEX_WORKDIR?.trim();
  if (!configured) return null;
  try {
    const [workspace, appRoot] = await Promise.all([realpath(path.resolve(configured)), realpath(process.cwd())]);
    const relative = path.relative(appRoot, workspace);
    if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) return null;
    return workspace;
  } catch { return null; }
}

function runProcess(args: string[], cwd: string | undefined, timeoutMs: number): Promise<ProcessResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    const finish = (result: ProcessResult) => { if (!settled) { settled = true; resolve(result); } };
    let child;
    try {
      child = spawn(executable(), args, { cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      finish({ code: null, stdout: '', stderr: '', timedOut: false });
      return;
    }
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); }, timeoutMs);
    const collect = (current: string, chunk: Buffer) => current.length >= MAX_OUTPUT_BYTES ? current : `${current}${chunk.toString('utf8')}`.slice(0, MAX_OUTPUT_BYTES);
    child.stdout.on('data', (chunk: Buffer) => { stdout = collect(stdout, chunk); });
    child.stderr.on('data', (chunk: Buffer) => { stderr = collect(stderr, chunk); });
    child.once('error', () => { clearTimeout(timer); finish({ code: null, stdout, stderr, timedOut }); });
    child.once('close', (code) => { clearTimeout(timer); finish({ code, stdout, stderr, timedOut }); });
  });
}

function isMissingCli(result: ProcessResult): boolean { return result.code === null && !result.stdout && !result.stderr; }

export async function getCodexRunnerStatus(): Promise<CodexRunnerStatus> {
  const workdir = await configuredWorkdir();
  if (!workdir) return { state: 'misconfigured', message: 'Set LOKR_CODEX_WORKDIR to an existing directory outside this project.' };
  const result = await runProcess(['login', 'status'], workdir, STATUS_TIMEOUT_MS);
  if (isMissingCli(result)) return { state: 'unavailable', message: 'Codex CLI was not found on this host.' };
  if (result.timedOut) return { state: 'unavailable', message: 'Codex CLI did not respond in time.' };
  if (result.code !== 0) return { state: 'not_authenticated', message: 'Codex CLI is not authenticated. Run codex login on this host.' };
  return { state: 'ready', message: 'Codex CLI is connected on this host.' };
}

function readableText(value: unknown, parts: string[]): void {
  if (parts.join('').length >= MAX_RESPONSE_CHARS || value === null || value === undefined) return;
  if (typeof value === 'string') { parts.push(value); return; }
  if (Array.isArray(value)) { value.forEach(item => readableText(item, parts)); return; }
  if (typeof value === 'object') {
    const item = value as Record<string, unknown>;
    if (typeof item.text === 'string') parts.push(item.text);
    else if (item.type === 'agent_message' && typeof item.content === 'string') parts.push(item.content);
  }
}

function sanitizedResult(jsonl: string): string {
  const parts: string[] = [];
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { readableText(JSON.parse(line), parts); } catch { /* Ignore malformed events; no raw trace is returned. */ }
  }
  const result = parts.join('\n').replace(/\s+\n/g, '\n').trim();
  return result ? result.slice(0, MAX_RESPONSE_CHARS) : 'Codex completed the requested read-only action.';
}

export async function runReadOnlyCodexAction(): Promise<{ result: string }> {
  if (activeRun) throw new CodexRunnerError('busy', 'A Codex action is already running.');
  const status = await getCodexRunnerStatus();
  if (status.state !== 'ready') throw new CodexRunnerError(status.state, status.message);
  const cwd = await configuredWorkdir();
  if (!cwd) throw new CodexRunnerError('misconfigured', 'The Codex working directory is not configured.');
  activeRun = true;
  try {
    const result = await runProcess(['exec', '--json', '--sandbox', 'read-only', '--skip-git-repo-check', FIXED_PROMPT], cwd, RUN_TIMEOUT_MS);
    if (result.timedOut) throw new CodexRunnerError('timeout', 'Codex did not finish in time.');
    if (result.code !== 0) throw new CodexRunnerError('failed', 'Codex could not complete the action. Check the local CLI setup.');
    return { result: sanitizedResult(result.stdout) };
  } finally { activeRun = false; }
}

export class CodexRunnerError extends Error {
  constructor(public readonly code: 'busy' | 'unavailable' | 'not_authenticated' | 'misconfigured' | 'timeout' | 'failed', message: string) { super(message); }
}
