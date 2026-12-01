import { describe, expect, it } from 'vitest';

import type { AIConnectionSnapshot } from './ai-connection-repository';
import { AIConnectionRepository } from './ai-connection-repository';

function createDatabase(connection: Record<string, unknown>): { select: () => unknown } {
  return {
    select() {
      return {
        from() {
          return {
            where() {
              return {
                orderBy: async () => [connection],
                limit: async () => [connection],
              };
            },
          };
        },
      };
    },
  };
}

const connection = {
  id: 'connection-1',
  ownerId: 'owner-1',
  kind: 'api',
  provider: 'openai',
  model: 'gpt-4.1-mini',
  isDefault: 1,
  lastTestedAt: null,
  lastTestStatus: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('AIConnectionRepository', () => {
  it('returns metadata only', async () => {
    const repository = new AIConnectionRepository(createDatabase(connection) as never);

    const snapshot = await repository.getSnapshot('owner-1', 'connection-1');

    expect(snapshot).toEqual<AIConnectionSnapshot>({
      id: 'connection-1',
      ownerId: 'owner-1',
      kind: 'api',
      provider: 'openai',
      model: 'gpt-4.1-mini',
      isDefault: true,
      lastTestedAt: null,
      lastTestStatus: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(snapshot).not.toHaveProperty('secretRef');
    expect(snapshot).not.toHaveProperty('hasSecret');
  });

  it('resolves an owner-scoped worker snapshot without secret fields', async () => {
    const repository = new AIConnectionRepository(createDatabase(connection) as never);

    const snapshot = await repository.resolveWorkerSnapshot('owner-1', 'connection-1');

    expect(snapshot).toEqual({
      id: 'connection-1',
      kind: 'api',
      provider: 'openai',
      model: 'gpt-4.1-mini',
    });
    expect(snapshot).not.toHaveProperty('ownerId');
    expect(snapshot).not.toHaveProperty('secretRef');
    expect(snapshot).not.toHaveProperty('hasSecret');
  });
});
