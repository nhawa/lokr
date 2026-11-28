export interface DatabaseEnvironment {
  databaseUrl: string;
}

function required(environment: NodeJS.ProcessEnv, name: string): string {
  const value = environment[name];
  if (!value) throw new Error(`${name} is required to connect to the database.`);
  return value;
}

function databaseUrlFromFields(environment: NodeJS.ProcessEnv): string {
  const host = required(environment, 'DATABASE_HOST');
  const database = required(environment, 'DATABASE_NAME');
  const user = required(environment, 'DATABASE_USER');
  const password = required(environment, 'DATABASE_PASSWORD');
  const port = environment.DATABASE_PORT ?? '5432';

  if (!/^\d+$/.test(port)) throw new Error('DATABASE_PORT must be a valid port number.');

  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(database)}`;
}

export function getDatabaseEnvironment(environment: NodeJS.ProcessEnv = process.env): DatabaseEnvironment {
  const databaseUrl = environment.DATABASE_URL ?? databaseUrlFromFields(environment);

  try {
    const url = new URL(databaseUrl);
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') throw new Error('invalid protocol');
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }

  return { databaseUrl };
}
