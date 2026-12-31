import { randomUUID } from 'node:crypto';
import { openSession } from '../core/accounts.js';
import { AppError } from '../core/errors.js';
import { createClass } from './class.js';

/** A private class for each visitor, deleted after an hour without use. */
export class Visitors {
  constructor({ db, max = 60, maxEach = 20, idleMs = 60 * 60_000, busyMs = 10 * 60_000 }) {
    Object.assign(this, { db, max, maxEach, idleMs, busyMs });
    this.demos = new Map(); // least recently used first
  }

  /**
   * A new visitor may take the place of a class nobody has used for a while, never of one in use.
   * The address is kept only in memory, to stop one visitor from taking every place.
   */
  async start(address) {
    const all = [...this.demos];
    const mine = all.filter(([, demo]) => demo.address === address);
    const full = mine.length >= this.maxEach ? mine : all.length >= this.max ? all : null;
    if (full && Date.now() - full[0][1].usedAt < this.busyMs) throw new AppError(429, 'All demo classes are in use right now. Try again in a few minutes.');
    const id = randomUUID();
    this.demos.set(id, { address, usedAt: Date.now() });
    if (full) await this.drop(full[0][0]);
    const { teacher, student, code } = await createClass(this.db, id);
    return { teacher: await openSession(this.db, teacher), student: await openSession(this.db, student), code };
  }

  touch(id) {
    const demo = this.demos.get(id);
    if (!demo) return;
    this.demos.delete(id);
    this.demos.set(id, { ...demo, usedAt: Date.now() });
  }

  async drop(id) {
    this.demos.delete(id);
    await this.db.query('delete from accounts where demo_id = $1', [id]);
  }

  async clear() {
    for (const [id, { usedAt }] of this.demos) if (Date.now() - usedAt > this.idleMs) await this.drop(id);
    await this.db.query('vacuum');
    await this.db.query('checkpoint'); // the in-memory database does not shorten its log by itself
  }
}
