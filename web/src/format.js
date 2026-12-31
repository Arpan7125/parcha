const pad = (n) => String(n).padStart(2, '0');

export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const marks = (n) => count(Math.round(n * 100) / 100, 'mark');
export const when = (value) => new Date(value).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function clock(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const rest = `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

export const span = (seconds) => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`);

/** For <input type="datetime-local">, which wants local time without a zone. */
export function toField(value) {
  const d = new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromField = (value) => (value ? new Date(value).toISOString() : '');

export const KINDS = { single: 'One right option', multi: 'Several right options', number: 'Number', short: 'Short answer', written: 'Written answer' };

export function stateOf(exam, now = Date.now()) {
  if (!exam.publishedAt) return 'draft';
  if (now < new Date(exam.opensAt).getTime()) return 'planned';
  if (now < new Date(exam.closesAt).getTime()) return 'open';
  return exam.releasedAt ? 'released' : 'closed';
}
export const STATES = { draft: 'Draft', planned: 'Planned', open: 'Open now', closed: 'Closed', released: 'Results out' };
