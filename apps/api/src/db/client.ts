import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;

/** What a query needs: the database or an open transaction. */
export type Conn = Pick<Db, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

/** Run `fn` on a fresh connection and close it after. One client per unit of work, as Hyperdrive pools in transaction mode. */
export type OpenDb = <T>(fn: (db: Db) => Promise<T>) => Promise<T>;

export function pgOpenDb(connectionString: string): OpenDb {
  return async (fn) => {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      return await fn(drizzle(client, { schema }));
    } finally {
      await client.end();
    }
  };
}
