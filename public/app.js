'use strict';

const byId = id => document.getElementById(id);
const positions = { GK: 'Kaleci', DEF: 'Defans', MID: 'Orta saha', FWD: 'Forvet' };
let user;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showMessage(text, error = false, dialog) {
  const message = dialog?.open ? dialog.querySelector('[data-message]') : byId('message');
  message.textContent = text;
  message.className = error ? 'error' : '';
  message.hidden = !text;
}

async function perform(control, run, dialog) {
  control.disabled = true;
  showMessage('', false, dialog);
  try {
    await run();
  } catch (error) {
    showMessage(error.message, true, dialog);
  } finally {
    control.disabled = false;
  }
}

async function api(path, method = 'GET', data = {}) {
  const options = method === 'GET' ? {} : {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
  const response = await fetch('/api' + path, options);
  const result = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(result.error || 'İşlem tamamlanamadı.'), { status: response.status });
  }
  return result;
}

function bindForm(id, handler) {
  const form = byId(id);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const control = event.submitter || form.querySelector('button:not([type="button"])');
    const data = Object.fromEntries(new FormData(form));
    void perform(control, () => handler(data, form), form.closest('dialog'));
  });
}

function showSection(id) {
  for (const section of ['access', 'dashboard']) byId(section).hidden = section !== id;
  byId('logout').hidden = !user;
}

function syncProfile() {
  const profile = byId('profile').elements;
  profile.namedItem('primaryPosition').value = user.primaryPosition;
  profile.namedItem('secondaryPosition').value = user.secondaryPosition || '';
}

for (const select of document.querySelectorAll('[data-position]')) {
  select.append(new Option(select.hasAttribute('data-optional') ? 'Yok' : 'Pozisyon seçin', ''));
  for (const [value, label] of Object.entries(positions)) select.append(new Option(label, value));
}

for (const action of ['login', 'register']) {
  bindForm(action, async (data, form) => {
    await api('/' + action, 'POST', data);
    user = await api('/me');
    form.reset();
    syncProfile();
    showSection('dashboard');
  });
}

byId('logout').addEventListener('click', event => {
  void perform(event.currentTarget, async () => {
    await api('/logout', 'POST');
    user = undefined;
    showSection('access');
  });
});

bindForm('profile', async data => {
  user = await api('/me/positions', 'PATCH', data);
  syncProfile();
  showMessage('Pozisyon tercihlerin kaydedildi.');
});
async function start() {
  try {
    user = await api('/me');
  } catch (error) {
    if (error.status !== 401) throw error;
  }
  if (user) syncProfile();
  showSection(user ? 'dashboard' : 'access');
}
start().catch(error => showMessage(error.message, true));
