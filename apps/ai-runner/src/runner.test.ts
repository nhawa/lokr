import { describe, expect, it } from 'vitest';

import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { aiRunnerProtocolVersion } from './contract.js';
import { readCliPocConfiguration, verifyCliPoc } from './poc.js';
import { handleRequest, OFFICIAL_CLI_POC_PASSED } from './runner.js';

function request(): unknown {
  return {
    protocolVersion: aiRunnerProtocolVersion,
    requestId: 'request_12345678',
    task: {
      taskId: 'task_12345678',
      type: 'resume_match',
      schemaVersion: 1,
      input: { resumeText: 'Candidate text' },
      options: { timeoutMs: 30_000, maxOutputBytes: 16_384 },
    },
    connection: { id: 'connection_12345678', kind: 'cli', provider: 'codex' },
  };
}

describe('AI runner scaffold', function (): void {
  it('is disabled until an official CLI proof of concept passes', function (): void {
    const response = handleRequest(request());

    expect(OFFICIAL_CLI_POC_PASSED).toBe(false);
    expect(response).toEqual({
      protocolVersion: aiRunnerProtocolVersion,
      requestId: 'request_12345678',
      result: {
        taskId: 'task_12345678',
        schemaVersion: 1,
        status: 'failed',
        error: {
          code: 'UNSUPPORTED',
          message: 'CLI task execution is unsupported. This runner only performs an opt-in verification proof of concept.',
        },
      },
    });
  });

  it('rejects malformed IPC payloads without a response', function (): void {
    expect(handleRequest({ command: 'codex exec --json' })).toBeNull();
  });

  it('rejects unexpected credential fields', function (): void {
    const payload = request() as Record<string, unknown>;
    payload.apiKey = 'secret';

    expect(handleRequest(payload)).toBeNull();
  });
});

describe('CLI proof of concept verification', function (): void {
  it('is disabled unless the explicit environment gate is set', function (): void {
    const configuration = readCliPocConfiguration({
      LOKR_AI_RUNNER_POC_EXECUTABLE: '/unused/official-cli',
      LOKR_AI_RUNNER_POC_VERSION: 'official-cli 1.2.3',
      LOKR_AI_RUNNER_POC_STRUCTURED_MODE_FLAG: '--json',
    });

    expect(verifyCliPoc(configuration)).toEqual({
      status: 'unsupported',
      message: 'CLI execution is disabled. Set LOKR_AI_RUNNER_POC=1 to run the verification-only proof of concept.',
    });
  });

  it('verifies only a pinned executable version and declared structured-mode flag', function (): void {
    const directory = mkdtempSync(join(tmpdir(), 'lokr-ai-runner-'));
    const executable = join(directory, 'official-cli');
    writeFileSync(executable, '#!/bin/sh\nprintf "official-cli 1.2.3\\n"\n');
    chmodSync(executable, 0o700);

    const result = verifyCliPoc({
      enabled: true,
      executable,
      expectedVersion: 'official-cli 1.2.3',
      structuredModeFlag: '--json',
    });

    expect(result).toMatchObject({
      status: 'passed',
      version: 'official-cli 1.2.3',
      structuredModeFlag: '--json',
    });
    expect(result.status === 'passed' && result.executable.endsWith('/official-cli')).toBe(true);
  });

  it('rejects unpinned versions and unsafe structured-mode values', function (): void {
    const configuration = {
      enabled: true,
      executable: '/unused/official-cli',
      expectedVersion: 'official-cli 1.2.3',
      structuredModeFlag: '--json; arbitrary-command',
    };

    expect(verifyCliPoc(configuration)).toEqual({
      status: 'unsupported',
      message: 'CLI proof of concept structured-mode flag is invalid.',
    });
  });
});
