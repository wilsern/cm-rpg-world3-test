// Stands in place of src/parent-control/api.js in the built Parent Panel. The existing file does all the work (api.base.js,
// unchanged); this one only remembers the sign-in, so the existing dashboard and the World 3 part share one session.
import * as base from './api.base.js';
export const { parentConfigured, parentRequest, tabletRequest } = base;
const listeners = new Set(); let session = null;
export const onSession = fn => { listeners.add(fn); fn(token()); };
export const token = () => (session && Date.now() < session.until ? session.token : null);
const set = s => { session = s; for (const fn of listeners) fn(token()); };
// A password sign-in goes through the same two steps of the dashboard as a code. The password is kept only until it has been
// sent once; nothing is stored, and no email is asked for.
let word = null;
export const usePassword = (email, password) => new Promise((ok, no) => { word = { email, password, ok, no }; });
async function withPassword({ email, password, ok, no }) {
  try { const data = await base.request('/auth/v1/token?grant_type=password', { email, password }); ok(); return data; }
  catch (e) { const x = new Error(e.name === 'AbortError' || e instanceof TypeError ? 'No connection. Please try again.' : 'The email or the password is not right. After many attempts, wait a few minutes.'); no(x); throw x; }
}
export async function request(path, body, accessToken) {
  if (word && path === '/auth/v1/otp') return {};
  let data; if (word && path === '/auth/v1/verify') { const w = word; word = null; data = await withPassword(w); } else data = await base.request(path, body, accessToken);
  if (path === '/auth/v1/verify' && data?.access_token) set({ token: data.access_token, until: Date.now() + Math.min(data.expires_in || 900, 1800) * 1000 });
  return data;
}
// Signing out must also end the session here, whatever the server answers.
document.addEventListener('click', e => { if (e.target.closest?.('#logout')) set(null); }, true);
setInterval(() => { if (session && !token()) set(null); }, 5000);
export function familyRequest(operation, payload = {}) {
  if (!token()) throw new Error('Sign in again to continue.');
  return base.request('/rest/v1/rpc/rpg_parent_family', { operation, payload }, token());
}
