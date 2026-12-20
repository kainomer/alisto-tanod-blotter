// Emails sent: every blotter update emailed to complainants and respondents (secretary and
// captain), with its status, so the office can see at a glance who was told what.
import { api, initShell, esc, emptyState, errorState, debounce, setQuery, paginationHtml, loadingRows, formatDateTime } from '../core.js';

const form = document.getElementById('filters');
const results = document.getElementById('results');
const pager = document.getElementById('pager');
const tabs = document.getElementById('status-tabs');
let page = 1;

const STATUS = {
  sent: ['badge-settled', 'Sent'],
  failed: ['badge-endorsed_police', 'Failed'],
  skipped: ['badge-dismissed', 'Not sent'],
  opened: ['badge-filed', 'Opened in email app'],
  queued: ['badge-scheduled', 'Sending'],
};
const TABS = [
  { value: '', label: 'All' },
  { value: 'sent', label: 'Sent' },
  { value: 'failed', label: 'Failed' },
  { value: 'skipped', label: 'Not sent' },
];
const EVENTS = {
  hearing: 'Hearing schedule',
  hearing_reminder: 'Hearing reminder',
  bring_id: 'Bring a valid ID',
  visit_office: 'Come to the barangay hall',
  id_verified: 'ID verified',
  id_rejected: 'ID rejected',
};
const eventLabel = (e) => EVENTS[e] ?? (e?.startsWith('status:') ? 'Blotter update' : e ?? '');

function tabsHtml(counts) {
  const current = form.status.value;
  const total = Object.values(counts ?? {}).reduce((a, b) => a + b, 0);
  return TABS.map((t) => {
    const n = t.value ? counts?.[t.value] ?? 0 : total;
    const urgent = t.value === 'failed' && n > 0 && current !== t.value;
    const count = urgent
      ? `<span class="ml-1 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">${n}</span>`
      : `<span class="ml-1 opacity-75">${n}</span>`;
    return `<button type="button" class="btn btn-sm ${current === t.value ? 'btn-primary' : 'btn-secondary'}" data-tab="${t.value}" aria-pressed="${current === t.value}">${esc(t.label)} ${count}</button>`;
  }).join('');
}

function rowHtml(m) {
  const [cls, label] = STATUS[m.status] ?? ['badge-dismissed', m.status];
  const role = m.role_label
    ? `<span class="badge ${m.party_role === 'respondent' ? 'badge-endorsed_police' : 'badge-filed'}">${esc(m.role_label)}</span>`
    : '';
  const person = m.resident_id
    ? `<a class="font-semibold hover:underline" href="/residents/${m.resident_id}">${esc(m.person_name ?? m.recipient ?? '-')}</a>`
    : `<span class="font-semibold">${esc(m.person_name ?? m.recipient ?? '-')}</span>`;
  return `<tr class="row-link" data-href="/incidents/${m.incident_id}#updates">
    <td class="cell-main">${person} ${role}<p class="text-xs muted break-all">${esc(m.recipient ?? '')}</p></td>
    <td data-label="Blotter"><a class="font-mono text-sm hover:underline" href="/incidents/${m.incident_id}#updates">${esc(m.blotter_no)}</a><p class="text-xs muted">${esc(m.incident_title ?? '')}</p></td>
    <td data-label="Message" class="text-sm"><span class="font-medium">${esc(eventLabel(m.event))}</span><p class="text-xs muted">${esc(m.subject ?? '')}</p></td>
    <td data-label="Status"><span class="badge ${cls}">${label}</span>${m.error ? `<p class="mt-1 text-xs muted">${esc(m.error)}</p>` : ''}</td>
    <td data-label="Date" class="text-sm whitespace-nowrap">${formatDateTime(m.created_at)}<p class="text-xs muted">${m.created_by_name ? `by ${esc(m.created_by_name)}` : 'Automatic'}</p></td>
  </tr>`;
}

async function load() {
  const filters = Object.fromEntries(new FormData(form));
  filters.q = filters.q.trim();
  setQuery({ ...filters, page: page > 1 ? page : '' });
  results.innerHTML = loadingRows(6);
  try {
    const res = await api('/api/emails', { query: { ...filters, page, limit: 20 } });
    tabs.innerHTML = tabsHtml(res.counts);
    results.innerHTML = res.data.length
      ? `<table class="data-table"><caption class="sr-only">Emails sent</caption>
          <thead><tr><th scope="col">Sent to</th><th scope="col">Blotter</th><th scope="col">Message</th><th scope="col">Status</th><th scope="col">Date</th></tr></thead>
          <tbody>${res.data.map(rowHtml).join('')}</tbody></table>`
      : emptyState('No emails yet', filters.q || filters.status || filters.role ? 'Try another search or filter.' : 'Emails appear here once a blotter update is sent.');
    pager.innerHTML = paginationHtml(res.pagination);
  } catch (err) {
    errorState(results, err, load);
  }
}

tabs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tab]');
  if (!btn) return;
  form.status.value = btn.dataset.tab;
  page = 1;
  load();
});
form.addEventListener('input', debounce(() => { page = 1; load(); }, 300));
form.addEventListener('change', () => { page = 1; load(); });
form.addEventListener('submit', (e) => e.preventDefault());
pager.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-page]');
  if (!btn) return;
  page = Number(btn.dataset.page);
  load();
});
results.addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-href]');
  if (row && !e.target.closest('a')) window.location.href = row.dataset.href;
});

await initShell({ active: 'emails' });
const params = new URLSearchParams(window.location.search);
for (const key of ['q', 'role', 'status']) if (params.get(key)) form.elements[key].value = params.get(key);
page = Number(params.get('page')) || 1;
load();
