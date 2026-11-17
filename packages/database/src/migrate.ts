import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/postgres-js/migrator';

import { createDatabaseConnection } from './client.js';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
const connection = createDatabaseConnection();

try {
  await migrate(connection.db, { migrationsFolder });
  console.log('Database migrations applied successfully.');
} finally {
  await connection.close();
}
