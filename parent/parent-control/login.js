// Signing in with a password. New Supabase projects on the Free plan cannot put the six-digit code into their emails unless
// they use a mail server of their own, so the password is the normal way and the code stays as the second one.
// The existing dashboard is not changed: this form fills in its two steps, and api.js turns them into one password sign-in.
import { usePassword } from '../src/parent-control/api.js';
// The panel never works inside another page, so nobody can lay something over its buttons.
if (window.top !== window.self) { document.body.replaceChildren('Please open the Parent Panel on its own.'); throw new Error('framed'); }
const $ = id => document.getElementById(id), form = $('w3-password'), send = $('send-code'), verify = $('verify-code'), other = $('w3-other'); send.hidden = true;
form.addEventListener('submit', async e => {
  e.preventDefault(); const b = form.querySelector('button'); if (b.disabled) return; b.disabled = true; const email = form.elements.email.value.trim(), done = usePassword(email, form.elements.password.value); form.elements.password.value = '';
  try { send.elements.email.value = email; send.requestSubmit(); for (let i = 0; i < 50 && verify.hidden; i++) await new Promise(r => setTimeout(r, 20)); verify.hidden = true; $('message').hidden = true; verify.elements.code.value = '000000'; verify.requestSubmit(); await done; } catch { /* the dashboard shows the reason */ } finally { b.disabled = false; verify.elements.code.value = ''; }
});
other.addEventListener('click', () => { const code = send.hidden; send.hidden = !code; form.hidden = code; if (!code) verify.hidden = true; other.textContent = code ? 'Use the password instead' : 'Use a code from an email instead'; other.setAttribute('aria-expanded', String(code)); });
