import 'server-only';

import type { AIRunnerRequest, AIRunnerResponse } from './contract';
import { aiRunnerResponseSchema } from './contract';

export type AIRunnerTransport = {
  request(request: AIRunnerRequest): Promise<unknown>;
};

export class AIRunnerClientError extends Error {
  constructor(public readonly code: 'unavailable' | 'bad_response', message: string) {
    super(message);
  }
}

export class AIRunnerClient {
  constructor(private readonly transport: AIRunnerTransport) {}

  async execute(request: AIRunnerRequest): Promise<AIRunnerResponse> {
    let response: unknown;
    try {
      response = await this.transport.request(request);
    } catch {
      throw new AIRunnerClientError('unavailable', 'The AI runner is unavailable.');
    }

    const parsed = aiRunnerResponseSchema.safeParse(response);
    if (!parsed.success) {
      throw new AIRunnerClientError('bad_response', 'The AI runner returned an invalid response.');
    }
    if (parsed.data.requestId !== request.requestId || parsed.data.result.taskId !== request.task.taskId) {
      throw new AIRunnerClientError('bad_response', 'The AI runner returned a response for a different request.');
    }
    return parsed.data;
  }
}
