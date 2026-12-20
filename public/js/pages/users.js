// User management for the barangay captain: approve, add, edit, disable, delete.
import {
  api, initShell, getPuroks, esc, statusBadge, emptyState, errorState, debounce, setQuery, paginationHtml, loadingRows,
  confirmDialog, toast, showFieldErrors, clearFieldErrors, withBusy, formatDateTime,
} from '../core.js';

const form = document.getElementById('filters');
const results = document.getElementById('results');
const pager = document.getElementById('pager');
const dialog = document.getElementById('user-dialog');
const userForm = document.getElementById('user-form');
let page = 1;
let me;
let rows = [];
let editing = null;

const ROLE_NAMES = { tanod: 'Tanod', secretary: 'Secretary', captain: 'Captain' };
const STATUS_NAMES = { pending: 'Waiting for approval', active: 'Active', disabled: 'Disabled' };

function actionsHtml(u) {
  if (u.id === me.id) return '<span class="text-xs muted">This is you</span>';
  const buttons = [];
  if (u.status === 'pending') buttons.push(`<button type="button" class="btn btn-primary btn-sm" data-act="approve" data-id="${u.id}">Approve</button>`);
  if (u.status === 'active') buttons.push(`<button type="button" class="btn btn-secondary btn-sm" data-act="disable" data-id="${u.id}">Disable</button>`);
  if (u.status === 'disabled') buttons.push(`<button type="button" class="btn btn-secondary btn-sm" data-act="enable" data-id="${u.id}">Enable</button>`);
  buttons.push(`<button type="button" class="btn btn-ghost btn-sm" data-act="edit" data-id="${u.id}">Edit</button>`);
  buttons.push(`<button type="button" class="btn btn-ghost btn-sm text-slate-500 hover:text-rose-700 dark:hover:text-rose-400" data-act="delete" data-id="${u.id}">Delete</button>`);
  return `<div class="flex flex-nowrap items-center justify-end gap-1 whitespace-nowrap">${buttons.join('')}</div>`;
}

function rowHtml(u) {
  return `<tr>
    <td class="cell-main"><p class="font-semibold">${esc(u.full_name)}</p><p class="text-xs muted"><span class="font-mono">${esc(u.username)}</span>${u.badge_no ? ` · ${esc(u.badge_no)}` : ''}</p></td>
    <td data-label="Role">${ROLE_NAMES[u.role]}</td>
    <td data-label="Purok">${esc(u.purok_name ?? '-')}</td>
    <td data-label="Last login" class="text-sm">${u.last_login_at ? formatDateTime(u.last_login_at) : '<span class="muted">Never</span>'}</td>
    <td data-label="Status">${statusBadge(u.status, STATUS_NAMES[u.status])}</td>
    <td>${actionsHtml(u)}</td>
  </tr>`;
}

async function load() {
  const filters = Object.fromEntries(new FormData(form));
  filters.q = filters.q.trim();
  setQuery({ ...filters, page: page > 1 ? page : '' });
  results.innerHTML = loadingRows(6);
  try {
    const res = await api('/api/users', { query: { ...filters, page, limit: 15 } });
    rows = res.data;
    results.innerHTML = rows.length
      ? `<table class="data-table"><caption class="sr-only">User accounts</caption>
          <thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Purok</th><th scope="col">Last login</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>${rows.map(rowHtml).join('')}</tbody></table>`
      : emptyState('No users match', 'Try another role or status.');
    pager.innerHTML = paginationHtml(res.pagination);
  } catch (err) {
    errorState(results, err, load);
  }
}

function openDialog(user = null) {
  editing = user;
  clearFieldErrors(userForm);
  userForm.reset();
  document.getElementById('user-dialog-title').textContent = user ? `Edit ${user.full_name}` : 'Add user';
  document.getElementById('uf-password-label').classList.toggle('required', !user);
  document.getElementById('uf-password-hint').textContent = user
    ? 'Leave blank to keep the current password.'
    : 'At least 8 characters with letters and numbers.';
  if (user) {
    for (const name of ['full_name', 'username', 'role', 'email', 'phone', 'badge_no']) userForm.elements[name].value = user[name] ?? '';
    userForm.purok_id.value = user.purok_id ?? '';
  }
  dialog.showModal();
  userForm.full_name.focus();
}

userForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFieldErrors(userForm);
  const body = Object.fromEntries(new FormData(userForm));
  for (const key of Object.keys(body)) if (key !== 'password') body[key] = body[key].trim();
  body.purok_id = body.purok_id ? Number(body.purok_id) : null;
  if (editing && !body.password) delete body.password;
  await withBusy(document.getElementById('user-save'), 'Saving...', async () => {
    try {
      await api(editing ? `/api/users/${editing.id}` : '/api/users', { method: editing ? 'PUT' : 'POST', body });
      dialog.close();
      toast(editing ? 'User updated.' : `Account for ${body.full_name} created. They can log in now.`);
      load();
    } catch (err) {
      showFieldErrors(userForm, err);
    }
  });
});
dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());

results.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const user = rows.find((u) => u.id === Number(btn.dataset.id));
  const act = btn.dataset.act;
  try {
    if (act === 'edit') return openDialog(user);
    if (act === 'approve' || act === 'enable' || act === 'disable') {
      const status = act === 'disable' ? 'disabled' : 'active';
      if (act === 'disable') {
        const ok = await confirmDialog({ title: `Disable ${user.full_name}?`, message: 'They will be logged out and cannot log in until enabled again. Their records stay.', confirmLabel: 'Disable', danger: true });
        if (!ok) return;
      }
      await api(`/api/users/${user.id}/status`, { method: 'PATCH', body: { status } });
      toast(act === 'approve' ? `${user.full_name} approved.` : `${user.full_name} is now ${status}.`);
    }
    if (act === 'delete') {
      const ok = await confirmDialog({ title: `Delete ${user.full_name}?`, message: 'Only accounts without blotter or patrol records can be deleted. Disable the account otherwise.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      await api(`/api/users/${user.id}`, { method: 'DELETE' });
      toast(`${user.full_name} deleted.`);
    }
    load();
  } catch (err) {
    toast(err.message, 'error');
  }
});

pager.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-page]');
  if (!btn) return;
  page = Number(btn.dataset.page);
  load();
});
form.addEventListener('change', (e) => {
  if (e.target.name === 'q') return;
  page = 1;
  load();
});
form.q.addEventListener('input', debounce(() => {
  page = 1;
  load();
}, 350));
form.addEventListener('submit', (e) => e.preventDefault());
document.getElementById('new-user').addEventListener('click', () => openDialog());

me = await initShell({ active: 'users' });
const puroks = await getPuroks();
userForm.purok_id.insertAdjacentHTML('beforeend', puroks.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join(''));
const params = new URLSearchParams(window.location.search);
for (const name of ['q', 'role', 'status']) if (params.has(name)) form.elements[name].value = params.get(name);
load();
