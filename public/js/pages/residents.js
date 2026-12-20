// Residents and IDs: every person on record, their ID status and how many blotter entries
// they appear in. Every role may register a walk-in; the office opens the full record.
import { api, initShell, getPuroks, esc, emptyState, errorState, debounce, setQuery, paginationHtml, loadingRows, toast } from '../core.js';
import { idBadge, openResidentDialog } from '../residentForm.js';

const form = document.getElementById('filters');
const results = document.getElementById('results');
const pager = document.getElementById('pager');
const tabs = document.getElementById('status-tabs');
let page = 1;
let office = false;

const TABS = [
  { value: '', label: 'Everyone' },
  { value: 'unverified', label: 'Waiting for ID check' },
  { value: 'verified', label: 'ID verified' },
  { value: 'rejected', label: 'ID rejected' },
];

function tabsHtml(counts) {
  const current = form.id_status.value;
  const total = Object.values(counts ?? {}).reduce((a, b) => a + b, 0);
  return TABS.map((t) => {
    const n = t.value ? counts?.[t.value] ?? 0 : total;
    // The waiting list is the office's to-do list, so its count stands out while it has people in it.
    const urgent = t.value === 'unverified' && n > 0 && current !== t.value;
    const count = urgent
      ? `<span class="ml-1 rounded-full bg-amber-400 px-1.5 text-xs font-bold text-civic-950">${n}</span>`
      : `<span class="ml-1 opacity-75">${n}</span>`;
    return `<button type="button" class="btn btn-sm ${current === t.value ? 'btn-primary' : 'btn-secondary'}" data-tab="${t.value}" aria-pressed="${current === t.value}">${esc(t.label)} ${count}</button>`;
  }).join('');
}

function rowHtml(r) {
  const where = r.is_resident ? esc(r.purok_name ?? '-') : '<span class="badge badge-dismissed">Not from Bolasi</span>';
  const id = r.id_type ? `${esc(r.id_type_label)}<div class="font-mono text-xs muted">${esc(r.id_number ?? '')}</div>` : '<span class="muted">No ID recorded</span>';
  const name = office ? `<a class="font-semibold hover:underline" href="/residents/${r.id}">${esc(r.full_name)}</a>` : `<span class="font-semibold">${esc(r.full_name)}</span>`;
  return `<tr ${office ? `class="row-link" data-href="/residents/${r.id}"` : ''}>
    <td class="cell-main">${name}<p class="text-xs muted">${[r.age ? `${r.age} yrs` : '', r.sex ?? ''].filter(Boolean).join(' · ')}</p></td>
    <td data-label="Purok">${where}</td>
    <td data-label="Valid ID" class="text-sm">${id}</td>
    <td data-label="ID status">${idBadge(r.id_status, r.id_status_label)}${r.has_id_photo ? ' <span class="text-xs muted" title="ID photo on file">· photo</span>' : ''}</td>
    <td data-label="Blotter entries" class="text-sm">${r.case_count}${r.complainant_count ? ` <span class="muted">(${r.complainant_count} as complainant)</span>` : ''}</td>
  </tr>`;
}

async function load() {
  const filters = Object.fromEntries(new FormData(form));
  filters.q = filters.q.trim();
  setQuery({ ...filters, page: page > 1 ? page : '' });
  results.innerHTML = loadingRows(6);
  try {
    const res = await api('/api/residents', { query: { ...filters, page, limit: 20 } });
    tabs.innerHTML = tabsHtml(res.counts);
    results.innerHTML = res.data.length
      ? `<table class="data-table"><caption class="sr-only">Residents</caption>
          <thead><tr><th scope="col">Name</th><th scope="col">Purok</th><th scope="col">Valid ID</th><th scope="col">ID status</th><th scope="col">Blotter entries</th></tr></thead>
          <tbody>${res.data.map(rowHtml).join('')}</tbody></table>`
      : emptyState('No one matches', 'Try another name, or register the person.');
    pager.innerHTML = paginationHtml(res.pagination);
  } catch (err) {
    errorState(results, err, load);
  }
}

tabs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tab]');
  if (!btn) return;
  form.id_status.value = btn.dataset.tab;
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
document.getElementById('new-resident').addEventListener('click', async () => {
  const saved = await openResidentDialog();
  if (!saved) return;
  if (saved.existing) {
    if (office) window.location.href = `/residents/${saved.id}`;
    else toast(`${saved.full_name} already has a record. Choose it on the blotter form.`);
    return;
  }
  toast(`${saved.full_name} registered. ${office ? '' : 'The secretary will verify the ID.'}`);
  if (office) window.location.href = `/residents/${saved.id}`;
  else load();
});

const user = await initShell({ active: 'residents' });
office = user?.role !== 'tanod';
const params = new URLSearchParams(window.location.search);
for (const key of ['q', 'purok_id', 'id_status']) if (params.get(key)) form.elements[key].value = params.get(key);
page = Number(params.get('page')) || 1;
const puroks = await getPuroks();
form.purok_id.insertAdjacentHTML('beforeend', puroks.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join(''));
if (params.get('purok_id')) form.purok_id.value = params.get('purok_id');
load();
