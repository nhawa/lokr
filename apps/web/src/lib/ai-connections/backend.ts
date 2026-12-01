import 'server-only';

import { randomUUID } from 'node:crypto';

import { AIConnectionRepository, getDatabase, type AIConnectionSnapshot } from '@lokr/database';

import type { SaveAIConnection } from './contract';

export function getAIConnectionRepository(): AIConnectionRepository {
  return new AIConnectionRepository(getDatabase());
}

export async function saveAIConnection(ownerId: string, input: SaveAIConnection): Promise<AIConnectionSnapshot> {
  return getAIConnectionRepository().saveSnapshot({
    id: input.id ?? `aic_${randomUUID().replaceAll('-', '')}`,
    ownerId,
    provider: input.provider,
    model: input.model ?? null,
    isDefault: input.isDefault,
  });
}

export function toAIConnectionResponse(connection: AIConnectionSnapshot): object {
  return {
    id: connection.id,
    kind: connection.kind,
    provider: connection.provider,
    model: connection.model,
    isDefault: connection.isDefault,
    lastTestedAt: connection.lastTestedAt?.toISOString() ?? null,
    lastTestStatus: connection.lastTestStatus,
  };
}
