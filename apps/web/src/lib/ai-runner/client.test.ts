import { describe, expect, it } from 'vitest';

import { aiRunnerProtocolVersion, type AIRunnerRequest } from './contract';
import { AIRunnerClient, type AIRunnerClientError, type AIRunnerTransport } from './client';

function request(): AIRunnerRequest {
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

function client(response: unknown): AIRunnerClient {
  const transport: AIRunnerTransport = { request: async () => response };
  return new AIRunnerClient(transport);
}

describe('AI runner client', () => {
  it('accepts a matching, completed fixed JSON response', async () => {
    const response = await client({
      protocolVersion: aiRunnerProtocolVersion,
      requestId: 'request_12345678',
      result: { taskId: 'task_12345678', schemaVersion: 1, status: 'completed', output: { criteria: [] } },
    }).execute(request());

    expect(response.result.status).toBe('completed');
  });

  it('rejects malformed responses before they reach the web application', async () => {
    await expect(client({
      protocolVersion: aiRunnerProtocolVersion,
      requestId: 'request_12345678',
      result: { taskId: 'task_12345678', schemaVersion: 1, status: 'completed' },
    }).execute(request())).rejects.toMatchObject({ code: 'bad_response' } satisfies Partial<AIRunnerClientError>);
  });

  it('rejects responses for another request', async () => {
    await expect(client({
      protocolVersion: aiRunnerProtocolVersion,
      requestId: 'request_other12345678',
      result: { taskId: 'task_12345678', schemaVersion: 1, status: 'completed', output: {} },
    }).execute(request())).rejects.toMatchObject({ code: 'bad_response' } satisfies Partial<AIRunnerClientError>);
  });
});
