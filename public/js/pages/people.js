// Person records: every blotter entry a name appears in (secretary and captain).
import { api, initShell, esc, statusBadge, formatDate, emptyState, errorState, loadingRows, capitalize, setQuery } from '../core.js';

const form = document.getElementById('people-form');
const results = document.getElementById('people-results');

const ROLE_STYLE = {
  complainant: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  respondent: 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  witness: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function personHtml(p) {
  const counts = Object.entries(p.counts)
    .filter(([, n]) => n)
    .map(([role, n]) => `<span class="rounded-md px-2 py-0.5 text-xs font-semibold ${ROLE_STYLE[role]}">${n} as ${role}</span>`)
    .join(' ');
  return `<article class="card">
    <div class="card-head flex-wrap gap-2">
      <div><h2 class="card-title">${esc(p.name)}</h2>
        ${p.addresses.length ? `<p class="text-xs muted">${p.addresses.map(esc).join(' · ')}</p>` : ''}</div>
      <div class="flex flex-wrap items-center gap-1.5">${counts}${p.counts.respondent >= 2 ? '<span class="badge badge-endorsed_police">Repeat respondent</span>' : ''}</div>
    </div>
    <table class="data-table"><caption class="sr-only">Entries for ${esc(p.name)}</caption>
      <thead><tr><th scope="col">Entry</th><th scope="col">Date</th><th scope="col">Role</th><th scope="col">Status</th></tr></thead>
      <tbody>${p.cases
        .map(
          (c) => `<tr class="row-link" data-href="/incidents/${c.incident_id}">
            <td class="cell-main"><a class="font-semibold hover:underline" href="/incidents/${c.incident_id}">${esc(c.title)}</a>
              <div class="text-xs muted"><span class="mono-ref">${esc(c.blotter_no)}</span> · ${esc(c.category_label)}</div></td>
            <td data-label="Date" class="whitespace-nowrap">${formatDate(c.incident_at)}</td>
            <td data-label="Role">${capitalize(c.party_role)}</td>
            <td data-label="Status">${statusBadge(c.status, c.status_label)}</td></tr>`,
        )
        .join('')}</tbody></table>
  </article>`;
}

async function search(q) {
  setQuery({ q });
  results.innerHTML = `<div class="card">${loadingRows(4)}</div>`;
  try {
    const { data } = await api('/api/incidents/people', { query: { q } });
    results.innerHTML = data.length ? data.map(personHtml).join('') : `<div class="card">${emptyState('No one found', `No blotter entry has a person named "${q}".`)}</div>`;
  } catch (err) {
    errorState(results, err, () => search(q));
  }
}

results.addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-href]');
  if (row && !e.target.closest('a')) window.location.href = row.dataset.href;
});
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = form.q.value.trim();
  if (q.length >= 3) search(q);
});

await initShell({ active: 'people' });
const initial = new URLSearchParams(window.location.search).get('q');
if (initial) {
  form.q.value = initial;
  search(initial);
}
