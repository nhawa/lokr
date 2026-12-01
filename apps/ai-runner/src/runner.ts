import {
  aiRunnerProtocolVersion,
  aiRunnerRequestSchema,
  type AIRunnerResponse,
} from './contract.js';
import { readCliPocConfiguration, verifyCliPoc } from './poc.js';

export const OFFICIAL_CLI_POC_PASSED = false;

export function handleRequest(payload: unknown): AIRunnerResponse | null {
  const request = aiRunnerRequestSchema.safeParse(payload);
  if (!request.success) return null;

  return unsupportedResponse(request.data.requestId, request.data.task.taskId);
}

export function verifyConfiguredCliPoc(): void {
  const result = verifyCliPoc(readCliPocConfiguration());
  if (result.status === 'unsupported') {
    process.stderr.write(`AI runner CLI PoC not verified: ${result.message}\n`);
    process.exitCode = 1;
    return;
  }

  process.stdout.write(`AI runner CLI PoC verified: ${result.executable} ${result.version}\n`);
}

function unsupportedResponse(requestId: string, taskId: string): AIRunnerResponse {
  return {
    protocolVersion: aiRunnerProtocolVersion,
    requestId,
    result: {
      taskId,
      schemaVersion: 1,
      status: 'failed',
      error: {
        code: 'UNSUPPORTED',
        message: 'CLI task execution is unsupported. This runner only performs an opt-in verification proof of concept.',
      },
    },
  };
}
