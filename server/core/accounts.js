import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from './errors.js';

const derive = promisify(scrypt);
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 32)).toString('hex')}`;
}

async function passwordMatches(password, stored) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt, 32), hash);
}

// Compared against when the email is unknown, so both cases take equally long.
const NOBODY = hashPassword(randomUUID());

/** Only a hash of the token is stored, so a leaked database gives nobody a session. */
export async function openSession(db, accountId) {
  const token = randomBytes(32).toString('hex');
  await db.query('insert into sessions values ($1, $2, $3)', [sha256(token), accountId, new Date(Date.now() + SESSION_MS)]);
  return token;
}

export async function accountForToken(db, token) {
  const [account] = await db.query(
    'select a.id, a.role, a.name, a.demo_id as "demoId" from sessions s join accounts a on a.id = s.account_id where s.token_hash = $1 and s.expires_at > now()',
    [sha256(token)],
  );
  return account ?? null;
}

export const closeSession = (db, token) => db.query('delete from sessions where token_hash = $1', [sha256(token)]);
export const clearOldSessions = (db) => db.query('delete from sessions where expires_at < now()');

export async function register(db, { role, name, email, password }) {
  const [account] = await db.query(
    'insert into accounts (id, role, name, email, password_hash) values ($1, $2, $3, $4, $5) on conflict (email) do nothing returning id',
    [randomUUID(), role, name, email, await hashPassword(password)],
  );
  if (!account) throw new AppError(409, 'This email already has an account.');
  return openSession(db, account.id);
}

export async function signIn(db, { email, password }) {
  const [account] = await db.query('select id, password_hash from accounts where email = $1', [email]);
  const matches = await passwordMatches(password, account?.password_hash ?? await NOBODY);
  if (!account || !matches) throw new AppError(401, 'The email or password is wrong.');
  return openSession(db, account.id);
}
