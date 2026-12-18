import 'server-only';

import { AIConnectionRepository, getDatabase, type AIConnectionSnapshot } from '@lokr/database';

export function getAIConnectionRepository(): AIConnectionRepository {
  return new AIConnectionRepository(getDatabase());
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
