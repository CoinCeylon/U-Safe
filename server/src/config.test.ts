import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('database path configuration', () => {
  let savedDatabasePath: string | undefined;
  let savedDbPath: string | undefined;

  beforeEach(() => {
    savedDatabasePath = process.env.DATABASE_PATH;
    savedDbPath = process.env.DB_PATH;
    delete process.env.DATABASE_PATH;
    delete process.env.DB_PATH;
  });

  afterEach(() => {
    if (savedDatabasePath === undefined) {
      delete process.env.DATABASE_PATH;
    } else {
      process.env.DATABASE_PATH = savedDatabasePath;
    }
    if (savedDbPath === undefined) {
      delete process.env.DB_PATH;
    } else {
      process.env.DB_PATH = savedDbPath;
    }
  });

  it('treats an empty DB_PATH from .env as unset', () => {
    process.env.DB_PATH = '';
    expect(loadConfig().DATABASE_PATH).toBe('./data/usafe.db');
  });

  it('treats an empty DATABASE_PATH as unset and falls back to the alias', () => {
    process.env.DATABASE_PATH = '';
    process.env.DB_PATH = './data/custom.db';
    expect(loadConfig().DATABASE_PATH).toBe('./data/custom.db');
  });

  it('keeps a non-empty DB_PATH alias', () => {
    process.env.DB_PATH = './data/alias.db';
    expect(loadConfig().DATABASE_PATH).toBe('./data/alias.db');
  });
});
