import { spawnSync } from 'node:child_process';
import { accessSync, constants, realpathSync } from 'node:fs';

const POC_GATE_VALUE = '1';
const VERSION_TIMEOUT_MS = 5_000;
const MAX_VERSION_OUTPUT_BYTES = 16_384;

export type CliPocConfiguration = {
  enabled: boolean;
  executable: string | undefined;
  expectedVersion: string | undefined;
  structuredModeFlag: string | undefined;
};

export type CliPocResult =
  | { status: 'unsupported'; message: string }
  | { status: 'passed'; executable: string; version: string; structuredModeFlag: string };

export function readCliPocConfiguration(environment: NodeJS.ProcessEnv = process.env): CliPocConfiguration {
  return {
    enabled: environment.LOKR_AI_RUNNER_POC === POC_GATE_VALUE,
    executable: environment.LOKR_AI_RUNNER_POC_EXECUTABLE,
    expectedVersion: environment.LOKR_AI_RUNNER_POC_VERSION,
    structuredModeFlag: environment.LOKR_AI_RUNNER_POC_STRUCTURED_MODE_FLAG,
  };
}

export function verifyCliPoc(
  configuration: CliPocConfiguration,
  runVersion: typeof spawnSync = spawnSync,
): CliPocResult {
  if (!configuration.enabled) {
    return unsupported('CLI execution is disabled. Set LOKR_AI_RUNNER_POC=1 to run the verification-only proof of concept.');
  }

  if (!configuration.executable || !configuration.expectedVersion || !configuration.structuredModeFlag) {
    return unsupported('CLI proof of concept configuration is incomplete.');
  }

  if (!isSafeStructuredModeFlag(configuration.structuredModeFlag)) {
    return unsupported('CLI proof of concept structured-mode flag is invalid.');
  }

  const executable = resolveExecutable(configuration.executable);
  if (!executable) {
    return unsupported('Configured official CLI executable is unavailable.');
  }

  const versionResult = runVersion(executable, ['--version'], {
    encoding: 'utf8',
    timeout: VERSION_TIMEOUT_MS,
    maxBuffer: MAX_VERSION_OUTPUT_BYTES,
    shell: false,
    windowsHide: true,
  });

  if (versionResult.error || versionResult.status !== 0) {
    return unsupported('Configured official CLI version check failed.');
  }

  const version = normalizeVersionOutput(versionResult.stdout);
  if (version !== configuration.expectedVersion) {
    return unsupported('Configured official CLI version does not match the pinned proof of concept version.');
  }

  return {
    status: 'passed',
    executable,
    version,
    structuredModeFlag: configuration.structuredModeFlag,
  };
}

function resolveExecutable(executable: string): string | null {
  try {
    const resolvedExecutable = realpathSync(executable);
    accessSync(resolvedExecutable, constants.X_OK);
    return resolvedExecutable;
  } catch {
    return null;
  }
}

function normalizeVersionOutput(output: string | Buffer | null): string {
  const normalized = String(output ?? '').trim();
  return normalized.includes('\n') ? '' : normalized;
}

function isSafeStructuredModeFlag(flag: string): boolean {
  return /^--[A-Za-z0-9][A-Za-z0-9-]*$/.test(flag);
}

function unsupported(message: string): CliPocResult {
  return { status: 'unsupported', message };
}
