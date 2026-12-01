import { and, desc, eq, sql } from 'drizzle-orm';

import { aiConnections, aiConnectionSnapshotColumns } from './schema';
import type { DatabaseClient } from './client';

export type AIConnectionSnapshot = Readonly<{
  id: string;
  ownerId: string;
  kind: 'api';
  provider: string;
  model: string | null;
  isDefault: boolean;
  lastTestedAt: Date | null;
  lastTestStatus: 'succeeded' | 'failed' | null;
  createdAt: Date;
  updatedAt: Date;
}>;

export type WorkerAIConnectionSnapshot = Readonly<{
  id: string;
  kind: 'api';
  provider: string;
  model: string | null;
}>;

type ConnectionSnapshotRow = Readonly<{
  id: string;
  ownerId: string;
  kind: string;
  provider: string;
  model: string | null;
  isDefault: number;
  lastTestedAt: Date | null;
  lastTestStatus: string | null;
  createdAt: Date;
  updatedAt: Date;
}>;

export class AIConnectionRepository {
  constructor(private readonly database: DatabaseClient) {}

  async listSnapshots(ownerId: string): Promise<AIConnectionSnapshot[]> {
    const connections = await this.database
      .select(aiConnectionSnapshotColumns)
      .from(aiConnections)
      .where(eq(aiConnections.ownerId, ownerId))
      .orderBy(desc(aiConnections.updatedAt));

    return connections.map(toSnapshot);
  }

  async getSnapshot(ownerId: string, connectionId: string): Promise<AIConnectionSnapshot | null> {
    const [connection] = await this.database
      .select(aiConnectionSnapshotColumns)
      .from(aiConnections)
      .where(and(eq(aiConnections.ownerId, ownerId), eq(aiConnections.id, connectionId)))
      .limit(1);

    return connection ? toSnapshot(connection) : null;
  }

  async resolveWorkerSnapshot(ownerId: string, connectionId: string): Promise<WorkerAIConnectionSnapshot | null> {
    const snapshot = await this.getSnapshot(ownerId, connectionId);
    if (!snapshot) return null;

    return {
      id: snapshot.id,
      kind: snapshot.kind,
      provider: snapshot.provider,
      model: snapshot.model,
    };
  }

  async saveSnapshot(input: SaveAIConnectionSnapshot): Promise<AIConnectionSnapshot> {
    return this.database.transaction(async (transaction) => {
      if (input.isDefault) {
        await transaction
          .update(aiConnections)
          .set({ isDefault: 0, updatedAt: sql`clock_timestamp()` })
          .where(eq(aiConnections.ownerId, input.ownerId));
      }

      const [connection] = await transaction
        .insert(aiConnections)
        .values({
          id: input.id,
          ownerId: input.ownerId,
          kind: 'api',
          provider: input.provider,
          model: input.model,
          isDefault: input.isDefault ? 1 : 0,
        })
        .returning(aiConnectionSnapshotColumns);

      return toSnapshot(connection);
    });
  }
}

export type SaveAIConnectionSnapshot = Readonly<{
  id: string;
  ownerId: string;
  provider: string;
  model?: string | null;
  isDefault: boolean;
}>;

function toSnapshot(connection: ConnectionSnapshotRow): AIConnectionSnapshot {
  return {
    id: connection.id,
    ownerId: connection.ownerId,
    kind: 'api',
    provider: connection.provider,
    model: connection.model,
    isDefault: connection.isDefault === 1,
    lastTestedAt: connection.lastTestedAt,
    lastTestStatus: connection.lastTestStatus as AIConnectionSnapshot['lastTestStatus'],
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
  };
}
