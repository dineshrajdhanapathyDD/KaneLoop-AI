import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { config } from '../config.js';

// require() keeps bundlers (vitest/vite) from rewriting the `node:sqlite` specifier.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

/**
 * Document store interface. SQLite today; a DynamoDB implementation
 * (pk = collection, sk = id) can replace SqliteStore without touching callers.
 */
export interface DocStore {
  put<T extends { id: string }>(collection: string, doc: T): T;
  get<T>(collection: string, id: string): T | undefined;
  list<T>(collection: string, filter?: (d: T) => boolean): T[];
}

export class SqliteStore implements DocStore {
  private db: DatabaseSyncType;
  constructor(file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS docs (
        collection TEXT NOT NULL,
        id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        json TEXT NOT NULL,
        PRIMARY KEY (collection, id)
      );
      CREATE INDEX IF NOT EXISTS docs_col_seq ON docs (collection, seq);
      CREATE TABLE IF NOT EXISTS audit (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        detail TEXT NOT NULL
      );
    `);
  }
  put<T extends { id: string }>(collection: string, doc: T): T {
    this.db
      .prepare(
        `INSERT INTO docs (collection, id, seq, json)
         VALUES (?, ?, (SELECT COALESCE(MAX(seq),0)+1 FROM docs WHERE collection = ?), ?)
         ON CONFLICT(collection, id) DO UPDATE SET json = excluded.json`,
      )
      .run(collection, doc.id, collection, JSON.stringify(doc));
    return doc;
  }
  get<T>(collection: string, id: string): T | undefined {
    const row = this.db.prepare('SELECT json FROM docs WHERE collection = ? AND id = ?').get(collection, id) as
      | { json: string }
      | undefined;
    return row ? (JSON.parse(row.json) as T) : undefined;
  }
  list<T>(collection: string, filter?: (d: T) => boolean): T[] {
    const rows = this.db.prepare('SELECT json FROM docs WHERE collection = ? ORDER BY seq DESC').all(collection) as {
      json: string;
    }[];
    const docs = rows.map((r) => JSON.parse(r.json) as T);
    return filter ? docs.filter(filter) : docs;
  }
  audit(actor: string, action: string, detail: unknown) {
    this.db
      .prepare('INSERT INTO audit (ts, actor, action, detail) VALUES (?, ?, ?, ?)')
      .run(new Date().toISOString(), actor, action, JSON.stringify(detail));
  }
  listAudit(limit = 200) {
    return this.db.prepare('SELECT * FROM audit ORDER BY seq DESC LIMIT ?').all(limit);
  }
}

let instance: SqliteStore | undefined;
export function getStore(): SqliteStore {
  instance ??= new SqliteStore(path.join(config.dataDir, 'kaneloop.sqlite'));
  return instance;
}
export function setStoreForTests(s: SqliteStore) {
  instance = s;
}

export const COL = {
  projects: 'projects',
  flows: 'flows',
  executions: 'executions',
  analyses: 'analyses',
  repairs: 'repairs',
} as const;
