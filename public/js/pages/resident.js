// One resident's record (secretary and captain): personal details, the valid ID and its
// check, and every blotter entry the person appears in.
import {
  api, initShell, esc, statusBadge, formatDate, formatDateTime, errorState, loadingRows, capitalize, toast, confirmDialog, formDialog, emptyState,
} from '../core.js';
import { idBadge, openResidentDialog, uploadIdPhoto } from '../residentForm.js';

const view = document.getElementById('resident-view');
const id = Number(window.location.pathname.split('/').pop());
let record = null;

const ROLE_STYLE = {
  complainant: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  respondent: 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  witness: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const row = (label, value) => `<div><dt class="text-xs font-semibold uppercase tracking-wide muted">${esc(label)}</dt><dd class="mt-0.5 text-sm">${value || '<span class="muted">-</span>'}</dd></div>`;

function idPanel(r) {
  const photo = r.has_id_photo
    ? `<a href="/api/residents/${r.id}/id-photo" target="_blank" rel="noopener" class="block">
         <img src="/api/residents/${r.id}/id-photo" alt="Photo of the ${esc(r.id_type_label ?? 'ID')} of ${esc(r.full_name)}" class="max-h-56 w-full rounded-lg border border-slate-200 bg-slate-50 object-contain dark:border-night-3 dark:bg-night-2" data-id-img>
         <span class="mt-1 block text-xs muted">Open the full image (each view is recorded in the audit trail)</span></a>`
    : '<p class="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-sm muted dark:border-night-3">No photo of the ID on file. Recording the ID type and number is enough to verify.</p>';
  const decision = r.id_status === 'verified'
    ? `<p class="text-sm">Verified by <strong>${esc(r.verified_by_name ?? '-')}</strong> on ${formatDateTime(r.verified_at)}.</p>`
    : r.id_status === 'rejected'
      ? `<p class="text-sm text-rose-800 dark:text-rose-300">Rejected by ${esc(r.verified_by_name ?? '-')} on ${formatDateTime(r.verified_at)}: ${esc(r.id_note ?? '')}</p>`
      : '<p class="text-sm">Check the ID against the person in front of you, then verify it.</p>';
  return `<section class="card" aria-labelledby="id-title">
    <div class="card-head"><h2 class="card-title" id="id-title">Valid ID</h2>${idBadge(r.id_status, r.id_status_label)}</div>
    <div class="card-body space-y-4">
      <dl class="grid gap-3 sm:grid-cols-2">${row('ID type', esc(r.id_type_label ?? ''))}${row('ID number', r.id_number ? `<span class="font-mono">${esc(r.id_number)}</span>` : '')}</dl>
      ${photo}
      ${decision}
      <div class="flex flex-wrap gap-2">
        ${r.id_status !== 'verified' ? `<button type="button" class="btn btn-primary btn-sm" data-act="verify" ${r.id_type && r.id_number ? '' : 'disabled title="Record the ID type and number first"'}>Verify ID</button>` : ''}
        ${r.id_status !== 'rejected' ? '<button type="button" class="btn btn-secondary btn-sm" data-act="reject">Reject ID</button>' : ''}
        <label class="btn btn-secondary btn-sm cursor-pointer">${r.has_id_photo ? 'Replace photo' : 'Upload photo'}<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf" data-act="photo"></label>
      </div>
    </div>
  </section>`;
}

function casesHtml(data) {
  if (!data.cases.length) return emptyState('No blotter entries yet', 'Entries where this person is chosen as a party appear here.');
  return `<table class="data-table"><caption class="sr-only">Blotter entries of ${esc(data.resident.full_name)}</caption>
    <thead><tr><th scope="col">Entry</th><th scope="col">Date</th><th scope="col">Role</th><th scope="col">Status</th></tr></thead>
    <tbody>${data.cases
      .map(
        (c) => `<tr class="row-link" data-href="/incidents/${c.incident_id}">
          <td class="cell-main"><a class="font-semibold hover:underline" href="/incidents/${c.incident_id}">${esc(c.title)}</a>
            <div class="text-xs muted"><span class="mono-ref">${esc(c.blotter_no)}</span> · ${esc(c.category_label)}</div></td>
          <td data-label="Date" class="whitespace-nowrap">${formatDate(c.incident_at)}</td>
          <td data-label="Role"><span class="rounded-md px-2 py-0.5 text-xs font-semibold ${ROLE_STYLE[c.party_role]}">${capitalize(c.party_role)}</span></td>
          <td data-label="Status">${c.voided_at ? statusBadge('voided', 'Voided') : statusBadge(c.status, c.status_label)}${!c.voided_at && c.party_role === 'complainant' && c.status === 'filed' && data.resident.id_status !== 'verified' ? ' <span class="badge badge-unverified">On hold: ID</span>' : ''}</td>
        </tr>`,
      )
      .join('')}</tbody></table>`;
}

function render(data) {
  const r = data.resident;
  document.title = `${r.full_name} · Residents · ALISTO Bolasi`;
  document.getElementById('crumb').textContent = r.full_name;
  const counts = Object.entries(data.counts)
    .filter(([, n]) => n)
    .map(([role, n]) => `<span class="rounded-md px-2 py-0.5 text-xs font-semibold ${ROLE_STYLE[role]}">${n} as ${role}</span>`)
    .join(' ');
  view.innerHTML = `
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="page-title">${esc(r.full_name)}</h1>
        <p class="page-sub">${r.is_resident ? `Resident of ${esc(r.purok_name ?? 'Bolasi')}` : 'Not a resident of Bolasi'} · registered by ${esc(r.created_by_name ?? '-')} on ${formatDate(r.created_at)}</p>
        <div class="mt-2 flex flex-wrap gap-1.5">${counts}${data.counts.respondent >= 2 ? '<span class="badge badge-endorsed_police">Repeat respondent</span>' : ''}</div>
      </div>
      <button type="button" class="btn btn-secondary" data-act="edit">Edit details</button>
    </div>
    ${data.on_hold ? `<p class="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:ring-amber-800" role="status"><strong>${data.on_hold} case${data.on_hold > 1 ? 's are' : ' is'} on hold</strong> until this person's ID is verified. Mediation, hearings and certified copies wait for it.</p>` : ''}
    ${!r.is_resident ? '<p class="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:ring-sky-800">Not from Bolasi: if the other party also lives in another town, the dispute may not be covered by the Lupon. Refer it to the police or the proper office.</p>' : ''}
    <div class="mt-6 grid gap-6 lg:grid-cols-5">
      <section class="card lg:col-span-2" aria-labelledby="pd-title">
        <div class="card-head"><h2 class="card-title" id="pd-title">Personal details</h2></div>
        <dl class="card-body grid gap-3">
          ${row('Birthdate', r.birthdate ? `${formatDate(r.birthdate)}${r.age !== null ? ` (${r.age} yrs)` : ''}` : '')}
          ${row('Sex', r.sex === 'M' ? 'Male' : r.sex === 'F' ? 'Female' : '')}
          ${row('Mobile no.', esc(r.contact_no ?? ''))}
          ${row('Email', esc(r.email ?? ''))}
          ${row('Case updates by text and email', r.notify_ok ? 'Agreed' : 'Not agreed (nothing is sent automatically)')}
          ${row('Address', esc(r.address ?? ''))}
        </dl>
      </section>
      <div class="lg:col-span-3">${idPanel(r)}</div>
    </div>
    <section class="card mt-6" aria-labelledby="cases-title">
      <div class="card-head"><h2 class="card-title" id="cases-title">Blotter records (${data.cases.length})</h2>
        <a class="btn btn-secondary btn-sm" href="/incidents/new?resident=${r.id}">New entry for this person</a></div>
      ${casesHtml(data)}
    </section>`;
}

async function load() {
  view.innerHTML = `<div class="card">${loadingRows(6)}</div>`;
  try {
    record = await api(`/api/residents/${id}`);
    render(record);
  } catch (err) {
    errorState(view, err, load);
  }
}

async function decide(decision) {
  const r = record.resident;
  let note = null;
  if (decision === 'verified') {
    const ok = await confirmDialog({
      title: `Verify the ID of ${r.full_name}?`,
      message: `${r.id_type_label} ${r.id_number}. Confirm that the ID is genuine and belongs to this person. Cases on hold can then go to mediation.`,
      confirmLabel: 'Verify ID',
    });
    if (!ok) return;
  } else {
    const values = await formDialog({
      title: `Reject the ID of ${r.full_name}?`,
      fields: [{ name: 'note', label: 'Reason', type: 'textarea', required: true, min: 5, hint: 'For example: the photo is blurred, the name does not match, the ID has expired.' }],
      confirmLabel: 'Reject ID',
      danger: true,
    });
    if (!values) return;
    note = values.note;
  }
  try {
    await api(`/api/residents/${id}/verification`, { method: 'POST', body: { decision, note } });
    toast(decision === 'verified' ? 'ID verified.' : 'ID rejected.');
    load();
  } catch (err) {
    toast(err.message, 'error');
  }
}

view.addEventListener('click', async (e) => {
  const trow = e.target.closest('tr[data-href]');
  if (trow && !e.target.closest('a')) window.location.href = trow.dataset.href;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'verify' || act === 'reject') decide(act === 'verify' ? 'verified' : 'rejected');
  if (act === 'edit') {
    const saved = await openResidentDialog({ resident: record.resident });
    if (saved) {
      toast('Details saved.');
      load();
    }
  }
});
view.addEventListener('change', async (e) => {
  if (e.target.dataset.act !== 'photo') return;
  const file = e.target.files[0];
  if (!file) return;
  try {
    await uploadIdPhoto(id, file);
    toast('ID photo uploaded. Check it, then verify.');
    load();
  } catch (err) {
    toast(err.message, 'error');
  }
});

await initShell({ active: 'residents' });
load();
