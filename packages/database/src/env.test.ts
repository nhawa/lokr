import { describe, expect, it } from 'vitest';

import { getDatabaseEnvironment } from './env.js';

describe('getDatabaseEnvironment', () => {
  it('rejects missing connection configuration', () => {
    expect(() => getDatabaseEnvironment({})).toThrow('DATABASE_HOST is required');
  });

  it('accepts a PostgreSQL connection URL', () => {
    expect(
      getDatabaseEnvironment({
        DATABASE_URL: 'postgresql://lokr:password@127.0.0.1:5432/lokr',
      }),
    ).toEqual({
      databaseUrl: 'postgresql://lokr:password@127.0.0.1:5432/lokr',
    });
  });

  it('constructs a safe URL from Compose connection fields', () => {
    expect(getDatabaseEnvironment({
      DATABASE_HOST: 'db', DATABASE_PORT: '5432', DATABASE_NAME: 'lokr', DATABASE_USER: 'lokr', DATABASE_PASSWORD: 'a@b:c',
    })).toEqual({ databaseUrl: 'postgresql://lokr:a%40b%3Ac@db:5432/lokr' });
  });

  it('does not echo credentials in validation errors', () => {
    const databaseUrl = 'not-a-url://lokr:secret-password@localhost/lokr';

    expect(() => getDatabaseEnvironment({ DATABASE_URL: databaseUrl })).toThrow(
      'DATABASE_URL must be a valid PostgreSQL connection URL.',
    );

    try {
      getDatabaseEnvironment({ DATABASE_URL: databaseUrl });
    } catch (error) {
      expect(String(error)).not.toContain('secret-password');
    }
  });
});
