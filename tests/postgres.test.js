import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openPostgres } from '../server/db.js';

const url = process.env.TEST_DATABASE_URL;
const options = { skip: !url && 'needs TEST_DATABASE_URL' };

test('a lost database connection fails one request and not the whole server', options, async () => {
  const db = await openPostgres(url);
  await assert.rejects(db.tx(async (query) => {
    const [{ pid }] = await query('select pg_backend_pid() as pid');
    await db.query('select pg_terminate_backend($1)', [pid]);
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    await query('select 1');
  }));
  assert.equal((await db.query('select 1 as one'))[0].one, 1);
  await db.close();
});

test('servers that start together on an empty database do not trip over each other', options, async () => {
  const admin = await openPostgres(url);
  const name = `parcha_start_${process.pid}`;
  await admin.query(`create database ${name}`);
  const fresh = new URL(url);
  fresh.pathname = `/${name}`;
  const servers = await Promise.allSettled(Array.from({ length: 4 }, () => openPostgres(fresh.href)));
  assert.deepEqual(servers.map((s) => s.reason?.message), Array(4).fill(undefined));
  await Promise.all(servers.map((s) => s.value.close()));
  await admin.query(`drop database ${name}`);
  await admin.close();
});
