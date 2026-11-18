import { createDatabaseConnection } from './client.js';
import { applyMigrations } from './migration.js';

const connection = createDatabaseConnection();
try {
  await applyMigrations(connection);
  console.log('Database migrations applied successfully.');
} finally {
  await connection.close();
}
