// My account: change my own password and see where I am logged in.
import { api, initShell, esc, formatDateTime, toast, clearFieldErrors, showFieldErrors, withBusy, confirmDialog } from '../core.js';

const ROLE = { tanod: 'Barangay Tanod', secretary: 'Barangay Secretary', captain: 'Barangay Captain' };
const form = document.getElementById('pw-form');
const list = document.getElementById('sessions');

function device(ua = '') {
  const os = /Android/i.test(ua) ? 'Android phone' : /iPhone|iPad/i.test(ua) ? 'iPhone or iPad' : /Windows/i.test(ua) ? 'Windows computer' : /Mac/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux computer' : 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${os}, ${browser}`;
}

async function loadSessions() {
  const { data } = await api('/api/auth/sessions');
  list.innerHTML = data
    .map(
      (s) => `<li class="flex items-start justify-between gap-3 py-3 text-sm">
        <span><span class="font-semibold">${esc(device(s.user_agent))}</span>
          <span class="block muted">Logged in ${formatDateTime(s.created_at)}${s.ip ? ` · ${esc(s.ip)}` : ''}</span></span>
        ${s.current ? '<span class="badge badge-settled">This device</span>' : ''}
      </li>`,
    )
    .join('');
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  clearFieldErrors(form);
  const body = Object.fromEntries(new FormData(form));
  withBusy(form.querySelector('button[type=submit]'), 'Saving...', async () => {
    try {
      const res = await api('/api/auth/password', { method: 'POST', body });
      form.reset();
      toast(res.other_sessions_ended ? `Password changed. ${res.other_sessions_ended} other device(s) logged out.` : 'Password changed.');
      loadSessions();
    } catch (err) {
      showFieldErrors(form, err);
    }
  });
});

document.getElementById('logout-others').addEventListener('click', async () => {
  const ok = await confirmDialog({ title: 'Log out other devices?', message: 'Every other phone or computer using your account will have to log in again.', confirmLabel: 'Log them out' });
  if (!ok) return;
  const { ended } = await api('/api/auth/sessions/logout-others', { method: 'POST' });
  toast(ended ? `${ended} device(s) logged out.` : 'No other devices were logged in.');
  loadSessions();
});

const user = await initShell({ active: 'account' });
document.getElementById('acct-who').textContent = `${user.full_name} · ${ROLE[user.role]} · username ${user.username}`;
loadSessions();
