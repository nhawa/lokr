import 'server-only';

export { createDatabaseConnection, getDatabase } from './client.js';
export type { DatabaseClient, DatabaseConnection } from './client.js';
export { getDatabaseEnvironment } from './env.js';
export type { DatabaseEnvironment } from './env.js';
export * from './schema.js';
