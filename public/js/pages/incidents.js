// Blotter list: filters kept in the URL so a search can be shared or bookmarked.
import {
  api, initShell, getMeta, getPuroks, esc, statusBadge, formatDate, formatTime, emptyState, errorState,
  debounce, setQuery, paginationHtml, loadingRows,
} from '../core.js';

const form = document.getElementById('filters');
const results = document.getElementById('results');
const pager = document.getElementById('pager');
const card = document.getElementById('results-card');
let page = 1;
let requestId = 0;

function readFilters() {
  const data = Object.fromEntries(new FormData(form));
  return { ...data, q: data.q?.trim(), mine: form.mine.checked ? 'true' : '' };
}

function fillFromUrl() {
  const params = new URLSearchParams(window.location.search);
  for (const name of ['q', 'from', 'to', 'purok_id', 'category', 'status']) {
    if (params.has(name)) form.elements[name].value = params.get(name);
  }
  form.mine.checked = params.get('mine') === 'true';
  page = Number(params.get('page')) || 1;
}

function rowHtml(i) {
  return `<tr class="row-link" data-href="/incidents/${i.id}">
    <td class="cell-main">
      <a href="/incidents/${i.id}" class="font-semibold text-slate-900 hover:underline dark:text-white">${esc(i.title)}</a>
      <div class="mt-0.5 text-xs muted"><span class="mono-ref">${esc(i.blotter_no)}</span> · ${esc(i.category_label)}</div>
    </td>
    <td data-label="When"><span class="whitespace-nowrap">${formatDate(i.incident_at)}</span><div class="text-xs muted">${formatTime(i.incident_at)}</div></td>
    <td data-label="Purok">${esc(i.purok_name)}</td>
    <td data-label="Complainant">${esc(i.complainant_name ?? '-')}${i.party_count > 1 ? `<div class="text-xs muted">+${i.party_count - 1} more</div>` : ''}</td>
    <td data-label="Status">${i.voided_at ? statusBadge('voided', 'Voided') : statusBadge(i.status, i.status_label)}</td>
  </tr>`;
}

async function load() {
  const id = ++requestId;
  const filters = readFilters();
  setQuery({ ...filters, page: page > 1 ? page : '' });
  card.setAttribute('aria-busy', 'true');
  results.innerHTML = loadingRows(5);
  try {
    // "Voided entries" is a separate flag on the API, not a case status.
    const query = filters.status === 'voided' ? { ...filters, status: '', voided: 'true' } : filters;
    const { data, pagination } = await api('/api/incidents', { query: { ...query, page, limit: 15 } });
    if (id !== requestId) return; // a newer search already started
    form.querySelector('[data-form-error]').hidden = true;
    if (data.length === 0) {
      results.innerHTML = emptyState('No blotter entries match', 'Try a wider date range or clear the filters.');
    } else {
      results.innerHTML = `<table class="data-table">
        <caption class="sr-only">Blotter entries</caption>
        <thead><tr><th scope="col">Entry</th><th scope="col">When</th><th scope="col">Purok</th><th scope="col">Complainant</th><th scope="col">Status</th></tr></thead>
        <tbody>${data.map(rowHtml).join('')}</tbody></table>`;
    }
    pager.innerHTML = paginationHtml(pagination);
  } catch (err) {
    if (id !== requestId) return;
    if (err.status === 400) {
      const box = form.querySelector('[data-form-error]');
      box.hidden = false;
      box.textContent = err.message;
      results.innerHTML = '';
    } else {
      errorState(results, err, load);
    }
    pager.innerHTML = '';
  } finally {
    card.setAttribute('aria-busy', 'false');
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
  results.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
const reload = () => {
  page = 1;
  load();
};
form.addEventListener('change', (e) => {
  if (e.target.name !== 'q') reload();
});
form.q.addEventListener('input', debounce(reload, 350));
form.addEventListener('submit', (e) => {
  e.preventDefault();
  reload();
});
document.getElementById('clear-filters').addEventListener('click', () => {
  form.reset();
  reload();
});

const user = await initShell({ active: 'incidents' });
const [meta, puroks] = await Promise.all([getMeta(), getPuroks()]);
form.purok_id.insertAdjacentHTML('beforeend', puroks.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join(''));
form.category.insertAdjacentHTML('beforeend', meta.categories.map((c) => `<option value="${c.value}">${esc(c.label)}</option>`).join(''));
form.status.insertAdjacentHTML('beforeend', '<option value="open">Open (filed or in mediation)</option>' + meta.statuses.map((s) => `<option value="${s.value}">${esc(s.label)}</option>`).join('') + (user.role === 'tanod' ? '' : '<option value="voided">Voided entries</option>'));
fillFromUrl();
load();
