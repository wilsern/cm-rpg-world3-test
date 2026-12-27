import { parentConfigured, parentRequest, request } from '../src/parent-control/api.js';
import { dayKey, policyStatus } from '../src/parent-control/policy.js';

const element = id => document.getElementById(id);
let session = null;
let email = '';
let family = {};
let devices = [];
let serverTime = Date.now();
let refreshing = false;
const timeFormat = new Intl.DateTimeFormat('en-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' });

function message(text, error = false) {
  const panel = element('message');
  panel.textContent = text;
  panel.hidden = !text;
  panel.toggleAttribute('data-error', error);
}

const values = form => Object.fromEntries(new FormData(form));
const minutes = time => time.split(':').reduce((hours, part) => hours * 60 + Number(part), 0);
const showTime = mins => String(Math.floor(mins / 60)).padStart(2,'0') + ':' + String(mins % 60).padStart(2,'0');
const scope = () => element('scope').value || null;
const loggedIn = () => session && Date.now() < session.until;
const showError = error => message(error.message, true);

function showSession() {
  const active = !!loggedIn();
  element('login').hidden = active;
  element('dashboard').hidden = !active;
  element('logout').hidden = !active;
}

async function control(operation, payload, success = 'Request saved. Check tablet confirmation below.') {
  if (!loggedIn()) throw new Error('Sign in again to send a command.');
  await parentRequest(operation, { ...payload, requestId: crypto.randomUUID() }, session.token);
  message(success);
  await refresh();
}

function formAction(id, callback) {
  element(id).addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = event.submitter || form.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    try { await callback(form); } catch (error) { showError(error); }
    finally { button.disabled = false; }
  });
}

formAction('send-code', async form => {
  email = values(form).email.trim();
  await request('/auth/v1/otp', { email, create_user: false });
  element('verify-code').hidden = false;
  message('If this email has a parent account, a sign-in code will arrive shortly.');
  element('verify-code').elements.code.focus();
});

formAction('verify-code', async form => {
  const data = await request('/auth/v1/verify', { email, token: values(form).code, type: 'email' });
  if (!data?.access_token) throw new Error('The code could not be verified.');
  session = { token: data.access_token, until: Date.now() + Math.min(data.expires_in || 900, 1800) * 1000 };
  form.reset();
  element('verify-code').hidden = true;
  showSession();
  message('');
  await refresh(true);
});

element('logout').addEventListener('click', () => {
  const token = session?.token;
  session = null;
  devices = [];
  element('devices').replaceChildren();
  showSession();
  message('Signed out.');
  if (token) void request('/auth/v1/logout?scope=local', {}, token).catch(() => {});
});

element('add-tablet').addEventListener('click', event => {
  const form = element('pair');
  form.hidden = !form.hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!form.hidden));
  if (!form.hidden) form.elements.name.focus();
});
formAction('pair', async form => {
  const { name, code } = values(form);
  await control('pair', { name, code: code.replace(/[^a-f\d]/gi, '') }, 'Tablet registered. Waiting for its first sync.');
  form.reset();
  form.hidden = true;
  element('add-tablet').setAttribute('aria-expanded','false');
});

for (const button of document.querySelectorAll('[data-command]')) {
  button.addEventListener('click', async () => {
    const operation = button.dataset.command;
    if ((operation === 'sleep' || button.dataset.value === 'true') &&
        !confirm(button.textContent + ' for ' + element('scope').selectedOptions[0].textContent + '?')) return;
    button.disabled = true;
    try { await control(operation, { device: scope(), on: button.dataset.value === 'true' }); }
    catch (error) { showError(error); }
    finally { button.disabled = false; }
  });
}
formAction('extension', form => {
  const data = values(form);
  return control(data.operation, { device: scope(), minutes: Number(data.minutes) });
});
formAction('bed-schedule', form => {
  const data = values(form);
  return control('bed-schedule', {
    on: form.elements.on.checked, warn: form.elements.warn.checked, days: data.days,
    school: minutes(data.school), weekend: minutes(data.weekend), wake: minutes(data.wake)
  });
});
formAction('play-policy', form => {
  const data = values(form);
  return control('play-policy', { weekday: Number(data.weekday), weekend: Number(data.weekend), reset: minutes(data.reset) });
});
formAction('learning', form => {
  return control('learning', { device: scope(), max: Number(form.elements.max.value), time: Number(form.elements.time.value),
    ...Object.fromEntries(['math','en','ms','zh','read','rotate'].map(k => [k, form.elements[k].checked])) });
});
formAction('world2', form => control('world2', { device: scope(), on: form.elements.on.checked }));

function node(tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}

function formatStatus(tablet) {
  const st = tablet.status ?? {};
  const available = tablet.lastSeen && serverTime - Date.parse(tablet.lastSeen) < 35000;
  const today = dayKey(serverTime, family.play?.reset ?? 0);
  const limits = policyStatus({ family, device: tablet.policy }, serverTime, st.day === today ? st.used ?? 0 : 0);
  const remaining = limits.remaining === null ? 'Unlimited' : Math.ceil(limits.remaining / 60) + ' min';
  return {
    online: !!available,
    rows: {
      Connection: available ? 'Online' : 'Offline',
      'Last seen': tablet.lastSeen ? timeFormat.format(new Date(tablet.lastSeen)) : 'Waiting for first sync',
      World: ({ forest: 'World 1', island: 'Paradise Island', world2: 'World 2', desert: 'World 3' })[st.world] ?? '—',
      Hero: st.hero ? st.hero[0].toUpperCase() + st.hero.slice(1) + ' · level ' + st.level : '—',
      Game: st.restriction ? ({ locked:'Locked', bedtime:'Bedtime', playtime:'Daily limit reached' })[st.restriction]
        : st.playing ? 'Playing' : 'Idle',
      'Playtime remaining': remaining,
      'Next bedtime': st.nextBed ? timeFormat.format(new Date(st.nextBed)) : '—',
      Progress: st.hero ? st.xp + ' XP · ' + st.missions + ' mission rewards · ' + st.pets + ' pets' : '—',
      Learning: st.learning ? Object.entries(st.learning).map(([id, pair]) => id.toUpperCase() + ' ' + pair.join('/')).join(' · ') : '—',
      Sync: tablet.applied >= tablet.revision ? (tablet.lastSeen ? 'Up to date' : 'Waiting for first sync') : 'Awaiting tablet confirmation'
    }
  };
}

function tabletCard(tablet, details) {
  const card = node('article');
  card.className = 'device';
  card.append(node('h3',tablet.name));
  const dl = node('dl');
  for (const [key, value] of Object.entries(details.rows)) dl.append(node('dt',key),node('dd',value));
  card.append(dl);
  if (tablet.commands?.length) {
    const list = node('ul');
    const names = { 'bed-schedule':'Bedtime schedule', sleep:'Bedtime now', 'end-sleep':'End immediate bedtime',
      'bed-extra':'Delay bedtime', 'bed-skip':'Skip one bedtime', lock:'Lock setting',
      'play-policy':'Daily limits', 'play-extra':'Extra playtime', learning:'Learning settings', world2:'World 2 settings' };
    for (const cmd of tablet.commands.slice(0,4)) list.append(node('li', (names[cmd.kind] || cmd.kind) + ' · ' + cmd.state));
    card.append(node('h4','Recent commands'),list);
  }
  const rename = node('button','Rename');
  const revoke = node('button','Revoke access');
  rename.className = revoke.className = 'quiet';
  rename.addEventListener('click', () => {
    const name = prompt('New tablet name',tablet.name)?.trim();
    if (name) void control('rename', { device: tablet.id, name }, 'Tablet renamed.').catch(showError);
  });
  revoke.addEventListener('click', () => {
    if (confirm('Revoke ' + tablet.name + '? Pair it again from the tablet to restore remote access.'))
      void control('revoke', { device: tablet.id }, 'Tablet access revoked.').catch(showError);
  });
  card.append(rename,' ',revoke);
  return card;
}

function updateForms() {
  const bed = family.bed;
  if (bed) {
    const fields = element('bed-schedule').elements;
    Object.assign(fields.on,{ checked:bed.on });
    Object.assign(fields.warn,{ checked:bed.warn });
    for (const key of ['school','weekend','wake']) fields[key].value = showTime(bed[key]);
    fields.days.value = bed.days;
  }
  if (family.play) {
    const fields = element('play-policy').elements;
    fields.weekday.value = family.play.weekday;
    fields.weekend.value = family.play.weekend;
    fields.reset.value = showTime(family.play.reset);
  }
  updateScopeFields();
}
function updateScopeFields() {
  const device = devices.find(d => d.id === scope())?.policy;
  const prefs = family.learning ?? device?.learning;
  const fields = element('learning').elements;
  for (const id of ['math','en','ms','zh']) fields[id].checked = prefs?.subj[id] ?? true;
  fields.read.checked = prefs?.read ?? true;
  fields.rotate.checked = prefs?.rotate ?? false;
  fields.max.value = prefs?.max ?? 20;
  fields.time.value = prefs?.time ?? 20;
  element('world2').elements.on.checked = family.world2RunAway ?? device?.world2RunAway ?? false;
}
element('scope').addEventListener('change', updateScopeFields);

async function refresh(fillForms = false) {
  if (!loggedIn() || refreshing) return;
  refreshing = true;
  const previous = session;
  try {
    const result = await parentRequest('list', {}, session.token);
    if (session !== previous) return;
    family = result.family;
    devices = result.devices;
    serverTime = result.now;
    const overview = devices.map(d => [d,formatStatus(d)]);
    element('family-status').textContent = devices.length ? overview.filter(([,s]) => s.online).length + ' of ' + devices.length + ' online'
      + (family.locked ? ' · Family lock active' : '') : 'No tablets have been paired.';
    element('devices').replaceChildren(...overview.map(([d,s]) => tabletCard(d,s)));
    const select = element('scope');
    const selected = scope();
    select.replaceChildren(new Option('All tablets',''), ...devices.map(d => new Option(d.name,d.id)));
    if (devices.some(d => d.id === selected)) select.value = selected;
    if (fillForms) updateForms();
  } catch (error) {
    if (session === previous) showError(error);
  } finally { refreshing = false; }
}

showSession();
if (!parentConfigured) {
  element('send-code').querySelector('button').disabled = true;
  message('The Parent Control service needs to be configured before tablets can pair.', true);
}
setInterval(() => {
  if (session && !loggedIn()) {
    session = null;
    showSession();
    message('Session expired. Sign in again to continue.');
  } else if (loggedIn() && !document.hidden) void refresh();
}, 8000);
