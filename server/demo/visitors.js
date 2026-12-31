import { randomUUID } from 'node:crypto';
import { openSession } from '../core/accounts.js';
import { createClass } from './class.js';

/** A private class for each visitor, deleted after an hour without use. */
export class Visitors {
  constructor({ db, max = 60, maxEach = 8, idleMs = 60 * 60_000 }) {
    Object.assign(this, { db, max, maxEach, idleMs });
    this.demos = new Map(); // least recently used first
  }

  /** The address is kept only in memory, to stop one visitor from pushing out everyone else. */
  async start(address) {
    const id = randomUUID();
    this.demos.set(id, { address, usedAt: Date.now() });
    const mine = [...this.demos].filter(([, demo]) => demo.address === address);
    if (mine.length > this.maxEach) await this.drop(mine[0][0]);
    if (this.demos.size > this.max) await this.drop(this.demos.keys().next().value);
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
  }
}
