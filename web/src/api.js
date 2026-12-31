// Kept per tab, so a teacher and a student can be open side by side.
const KEY = 'parcha-session';
export function savedSession() {
  try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; }
}
export function saveSession(session) {
  if (session) sessionStorage.setItem(KEY, JSON.stringify(session));
  else sessionStorage.removeItem(KEY);
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function call(path, { token, body, method = body ? 'POST' : 'GET', keepalive = false } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method, keepalive,
      signal: AbortSignal.timeout(10_000), // a stalled request must not hold up the ones behind it
      body: body && JSON.stringify(body),
      headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    });
  } catch {
    throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error ?? 'Something went wrong. Try again.');
  return data;
}
