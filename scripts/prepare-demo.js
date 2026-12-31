// Creating an empty in-memory database takes about 600 MB for a moment, more than a free server has.
// Doing it once while building, and only unpacking it at the start, keeps that under 300 MB.
import { writeFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { EMPTY_DATABASE } from '../server/db.js';

const db = await PGlite.create();
const file = await db.dumpDataDir('gzip');
await writeFile(EMPTY_DATABASE, Buffer.from(await file.arrayBuffer()));
await db.close();
