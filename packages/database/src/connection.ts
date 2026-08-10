import DatabaseDriver from 'better-sqlite3';
import { Kysely, SqliteDialect, sql } from 'kysely';
import type { Database } from './schema.js';

export interface OpenDatabaseOptions {
  filename: string;
}

export function openDatabase({ filename }: OpenDatabaseOptions): Kysely<Database> {
  const sqlite = new DatabaseDriver(filename);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  return new Kysely<Database>({ dialect: new SqliteDialect({ database: sqlite }) });
}

export async function assertForeignKeys(db: Kysely<Database>): Promise<void> {
  const result = await sql<{ foreign_keys: number }>`pragma foreign_keys`.execute(db);
  if (result.rows[0]?.foreign_keys !== 1) throw new Error('SQLite foreign key enforcement is disabled');
}
