import 'server-only';

import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';

import { getDatabaseEnvironment } from './env.js';
import * as schema from './schema.js';

export type DatabaseClient = PostgresJsDatabase<typeof schema>;

export interface DatabaseConnection {
  db: DatabaseClient;
  sql: Sql;
  close: () => Promise<void>;
}

export function createDatabaseConnection(databaseUrl = getDatabaseEnvironment().databaseUrl): DatabaseConnection {
  const sql = postgres(databaseUrl);
  const db = drizzle(sql, { schema });

  return {
    db,
    sql,
    async close(): Promise<void> {
      await sql.end();
    },
  };
}

const globalForDatabase = globalThis as typeof globalThis & {
  lokrDatabaseConnection?: DatabaseConnection;
};

export function getDatabase(): DatabaseClient {
  if (!globalForDatabase.lokrDatabaseConnection) {
    globalForDatabase.lokrDatabaseConnection = createDatabaseConnection();
  }

  return globalForDatabase.lokrDatabaseConnection.db;
}
