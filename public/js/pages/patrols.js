// Patrol shift list with filters and the "schedule a patrol" dialog.
import { capitalize, api, initShell, esc, statusBadge, formatDate, formatTime, emptyState, errorState, setQuery, paginationHtml, loadingRows, setFlash } from '../core.js';
import { openPatrolDialog } from '../patrolForm.js';

const form = document.getElementById('filters');
const results = document.getElementById('results');
const pager = document.getElementById('pager');
let page = 1;
let user;

function readFilters() {
  const data = Object.fromEntries(new FormData(form));
  return { ...data, mine: form.mine.checked ? 'true' : '' };
}

function rowHtml(s) {
  const route = s.route_puroks.map((p) => p.name.replace(/^Purok (\d+).*/, 'P$1')).join(', ');
  return `<tr class="row-link" data-href="/patrols/${s.id}">
    <td class="cell-main"><a class="font-semibold hover:underline" href="/patrols/${s.id}">${esc(s.shift_label)}</a>
      <div class="mt-0.5 text-xs muted"><span class="mono-ref">${esc(s.shift_code)}</span></div></td>
    <td data-label="When"><span class="whitespace-nowrap">${formatDate(s.shift_date)}</span><div class="text-xs muted">${formatTime(s.starts_at)} to ${formatTime(s.ends_at)}</div></td>
    <td data-label="Leader">${esc(s.leader_name)}<div class="text-xs muted">${s.member_count} tanods</div></td>
    <td data-label="Route" class="text-sm">${esc(route || '-')}</td>
    <td data-label="Log">${s.entry_count} entr${s.entry_count === 1 ? 'y' : 'ies'}</td>
    <td data-label="Status">${statusBadge(s.status, capitalize(s.status))}</td>
  </tr>`;
}

async function load() {
  const filters = readFilters();
  setQuery({ ...filters, page: page > 1 ? page : '' });
  results.innerHTML = loadingRows(5);
  try {
    const { data, pagination } = await api('/api/patrols', { query: { ...filters, page, limit: 15 } });
    results.innerHTML = data.length
      ? `<table class="data-table"><caption class="sr-only">Patrol shifts</caption>
          <thead><tr><th scope="col">Shift</th><th scope="col">When</th><th scope="col">Leader</th><th scope="col">Route</th><th scope="col">Log</th><th scope="col">Status</th></tr></thead>
          <tbody>${data.map(rowHtml).join('')}</tbody></table>`
      : emptyState('No patrols match', 'Change the filters or schedule a new patrol.');
    pager.innerHTML = paginationHtml(pagination);
  } catch (err) {
    errorState(results, err, load);
    pager.innerHTML = '';
  }
}

results.addEventListener('click', (e) => {
  if (e.target.closest('a')) return;
  const row = e.target.closest('[data-href]');
  if (row) window.location.href = row.dataset.href;
});
pager.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-page]');
  if (!btn) return;
  page = Number(btn.dataset.page);
  load();
});
form.addEventListener('change', () => {
  page = 1;
  load();
});
document.getElementById('clear-filters').addEventListener('click', () => {
  form.reset();
  page = 1;
  load();
});
document.getElementById('new-shift').addEventListener('click', async () => {
  const patrol = await openPatrolDialog({ user });
  if (patrol) {
    setFlash(`Patrol ${patrol.shift_code} scheduled.`);
    window.location.href = `/patrols/${patrol.id}`;
  }
});

user = await initShell({ active: 'patrols' });
const params = new URLSearchParams(window.location.search);
for (const name of ['from', 'to', 'status']) if (params.has(name)) form.elements[name].value = params.get(name);
form.mine.checked = params.get('mine') === 'true';
page = Number(params.get('page')) || 1;
load();
