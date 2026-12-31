import { readFile } from 'node:fs/promises';

const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');

/** A PostgreSQL server. */
export async function openPostgres(connectionString) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on('error', (error) => console.error('Database connection:', error.message));
  // The lock is for two servers that start at the same moment. It ends with this one implicit transaction.
  await pool.query(`select pg_advisory_xact_lock(52710);\n${schema}`);
  return {
    query: async (sql, values) => (await pool.query(sql, values)).rows,
    async tx(work) {
      const client = await pool.connect();
      let broken;
      // Without a listener, a connection lost in here would end the whole process.
      const lost = (error) => { broken = error; };
      client.on('error', lost);
      try {
        await client.query('begin');
        const result = await work(async (sql, values) => (await client.query(sql, values)).rows);
        await client.query('commit');
        return result;
      } catch (error) {
        await client.query('rollback').catch((problem) => { broken = problem; });
        throw error;
      } finally {
        client.off('error', lost);
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

/** PostgreSQL inside this process and in memory, for the demo and quick tests. The SQL is the same. */
export async function openInMemory() {
  const { PGlite } = await import('@electric-sql/pglite');
  // Small buffers and a short log: the demo has to fit on a server with 512 MB.
  const settings = ['shared_buffers=16MB', 'wal_buffers=1MB', 'min_wal_size=32MB', 'max_wal_size=32MB'];
  const db = await PGlite.create({ startParams: [...PGlite.defaultStartParams, ...settings.flatMap((setting) => ['-c', setting])] });
  await db.exec(schema);
  return {
    query: async (sql, values) => (await db.query(sql, values)).rows,
    tx: (work) => db.transaction((t) => work(async (sql, values) => (await t.query(sql, values)).rows)),
    close: () => db.close(),
  };
}
