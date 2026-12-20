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
  const hasDetails = Boolean(r.id_type && r.id_number);
  const photo = r.has_id_photo
    ? `<a href="/api/residents/${r.id}/id-photo" target="_blank" rel="noopener" class="block">
         <img src="/api/residents/${r.id}/id-photo" alt="Photo of the ${esc(r.id_type_label ?? 'ID')} of ${esc(r.full_name)}" class="max-h-56 w-full rounded-lg border border-slate-200 bg-slate-50 object-contain dark:border-night-3 dark:bg-night-2" data-id-img>
         <span class="mt-1 block text-xs muted">Open the full image (each view is recorded in the audit trail)</span></a>`
    : '<p class="text-xs muted">No photo on file. A photo is optional: recording the ID type and number is enough.</p>';
  let decision;
  if (r.id_status === 'verified') {
    decision = `<p class="text-sm">Verified by <strong>${esc(r.verified_by_name ?? '-')}</strong> on ${formatDateTime(r.verified_at)}.</p>`;
  } else if (r.id_status === 'rejected') {
    decision = `<p class="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-800">Rejected by ${esc(r.verified_by_name ?? '-')} on ${formatDateTime(r.verified_at)}: ${esc(r.id_note ?? '')}</p>`;
  } else {
    decision = '';
  }
  // While the ID is not verified, show the two steps in order so the next action is obvious.
  const steps = r.id_status === 'verified'
    ? ''
    : `<ol class="space-y-3">
        <li class="flex gap-3">
          <span class="step-dot ${hasDetails ? 'step-done' : 'step-now'}">${hasDetails ? '✓' : '1'}</span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold">Record the ID they presented</p>
            ${hasDetails
              ? `<p class="text-sm">${esc(r.id_type_label)} · <span class="font-mono">${esc(r.id_number)}</span></p>`
              : '<p class="text-sm muted">Ask for one valid ID and copy its type and number.</p><button type="button" class="btn btn-primary btn-sm mt-2" data-act="edit">Add ID details</button>'}
          </div>
        </li>
        <li class="flex gap-3">
          <span class="step-dot ${hasDetails ? 'step-now' : 'step-later'}">2</span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold ${hasDetails ? '' : 'muted'}">Check it against the person, then verify</p>
            <div class="mt-2 flex flex-wrap gap-2">
              <button type="button" class="btn btn-primary btn-sm" data-act="verify" ${hasDetails ? '' : 'disabled'}>Verify ID</button>
              ${r.id_status !== 'rejected' ? `<button type="button" class="btn btn-secondary btn-sm" data-act="reject" ${hasDetails ? '' : 'disabled'}>Reject ID</button>` : ''}
            </div>
          </div>
        </li>
      </ol>`;
  return `<section class="card" aria-labelledby="id-title">
    <div class="card-head"><h2 class="card-title" id="id-title">Valid ID</h2>${idBadge(r.id_status, r.id_status_label)}</div>
    <div class="card-body space-y-4">
      ${decision}
      ${r.id_status === 'verified' ? `<dl class="grid gap-3 sm:grid-cols-2">${row('ID type', esc(r.id_type_label ?? ''))}${row('ID number', `<span class="font-mono">${esc(r.id_number ?? '')}</span>`)}</dl>` : steps}
      <div class="border-t border-slate-100 pt-3 dark:border-night-3">
        ${photo}
        <label class="btn btn-ghost btn-sm mt-2 cursor-pointer">${r.has_id_photo ? 'Replace photo' : 'Upload a photo of the ID'}<input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf" data-act="photo"></label>
      </div>
    </div>
  </section>`;
}

// Where case updates come from: the "Complainant updates" card of each blotter entry.
function updatesPanel(data) {
  const r = data.resident;
  // Both sides get updates: the complainant and the respondent (summoned to the same hearings).
  const open = data.cases.filter((c) => ['complainant', 'respondent'].includes(c.party_role) && !c.voided_at && ['filed', 'under_mediation'].includes(c.status));
  const consent = r.notify_ok
    ? '<span class="badge badge-verified">Agreed to updates</span>'
    : '<span class="badge badge-unverified">No consent yet</span>';
  const consentNote = r.notify_ok && r.consent_at
    ? `<p class="text-xs muted">Agreed on ${formatDateTime(r.consent_at)}${r.consent_by_name ? `, recorded by ${esc(r.consent_by_name)}` : ''}.</p>`
    : '';
  let body;
  if (!open.length) {
    body = '<p class="text-sm muted">No open case where this person is a complainant or respondent. Updates are for cases still filed or in mediation.</p>';
  } else if (!r.email) {
    body = '<p class="text-sm">Updates are sent by email. Add their email first.</p><button type="button" class="btn btn-secondary btn-sm mt-2" data-act="edit">Add email</button>';
  } else {
    body = `<p class="text-sm">Open a case below to send an <strong>email</strong> update:</p>
      <ul class="mt-2 space-y-1.5">${open
        .map((c) => `<li><a class="btn btn-secondary btn-sm w-full justify-between" href="/incidents/${c.incident_id}#updates"><span class="truncate">${esc(c.blotter_no)} <span class="font-normal muted">· ${esc(c.party_role)}</span></span><span aria-hidden="true">Send update →</span></a></li>`)
        .join('')}</ul>`;
  }
  return `<section class="card" aria-labelledby="cu-title">
    <div class="card-head"><h2 class="card-title" id="cu-title">Case updates by email</h2>${consent}</div>
    <div class="card-body space-y-3">
      <dl class="grid gap-3">${row('Email', esc(r.email ?? ''))}${row('Mobile no.', esc(r.contact_no ?? ''))}</dl>
      ${consentNote}
      <div class="border-t border-slate-100 pt-3 dark:border-night-3">${body}</div>
      <p class="text-xs muted">${r.notify_ok
        ? 'An automatic email also goes out on every case update.'
        : 'Nothing is sent automatically until they agree. Ask them, then tick the consent box in Edit details.'}</p>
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
  const facts = [
    r.is_resident ? esc(r.purok_name ?? 'Bolasi') : 'Not from Bolasi',
    r.age !== null && r.age !== undefined ? `${r.age} yrs` : '',
    r.sex === 'M' ? 'Male' : r.sex === 'F' ? 'Female' : '',
  ].filter(Boolean).join(' · ');
  view.innerHTML = `
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2"><h1 class="page-title">${esc(r.full_name)}</h1>${idBadge(r.id_status, r.id_status_label)}</div>
        <p class="page-sub">${facts}</p>
        <div class="mt-2 flex flex-wrap gap-1.5">${counts}${data.counts.respondent >= 2 ? '<span class="badge badge-endorsed_police">Repeat respondent</span>' : ''}</div>
      </div>
      <div class="flex flex-wrap gap-2">
        <a class="btn btn-secondary" href="/incidents/new?resident=${r.id}">New entry</a>
        <button type="button" class="btn btn-secondary" data-act="edit">Edit details</button>
      </div>
    </header>
    ${data.on_hold ? `<p class="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:ring-amber-800" role="status"><strong>${data.on_hold} case${data.on_hold > 1 ? 's are' : ' is'} on hold.</strong> Mediation, hearings and certified copies wait until this person's ID is verified below.</p>` : ''}
    ${!r.is_resident ? '<p class="mt-4 rounded-lg bg-sky-50 px-4 py-3 text-sm text-sky-900 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:ring-sky-800">Not from Bolasi: if the other party also lives in another town, the dispute may not be covered by the Lupon. Refer it to the police or the proper office.</p>' : ''}
    <div class="mt-6 grid gap-6 lg:grid-cols-3">
      <div class="space-y-6 lg:col-span-2">
        ${idPanel(r)}
        <section class="card" aria-labelledby="cases-title">
          <div class="card-head"><h2 class="card-title" id="cases-title">Blotter records (${data.cases.length})</h2></div>
          ${casesHtml(data)}
        </section>
      </div>
      <div class="space-y-6">
        ${updatesPanel(data)}
        ${emailsPanel(data)}
        <section class="card" aria-labelledby="pd-title">
          <div class="card-head"><h2 class="card-title" id="pd-title">Personal details</h2></div>
          <dl class="card-body grid gap-3">
            ${row('Birthdate', r.birthdate ? formatDate(r.birthdate) : '')}
            ${row('Address', esc(r.address ?? ''))}
            ${row('Registered', `${esc(r.created_by_name ?? '-')}, ${formatDate(r.created_at)}`)}
          </dl>
        </section>
      </div>
    </div>`;
}

const EMAIL_STATUS = {
  sent: ['badge-settled', 'Sent'],
  queued: ['badge-scheduled', 'Sending'],
  failed: ['badge-endorsed_police', 'Failed'],
  skipped: ['badge-dismissed', 'Not sent'],
  opened: ['badge-filed', 'Opened in email app'],
};

// Every email this person received, newest first.
function emailsPanel(data) {
  const list = data.emails ?? [];
  const items = list.length
    ? `<ul class="divide-y divide-slate-100 dark:divide-night-3">${list
        .map((m) => {
          const [cls, label] = EMAIL_STATUS[m.status] ?? ['badge-dismissed', m.status];
          return `<li class="py-2 text-sm">
            <div class="flex items-center justify-between gap-2"><span class="badge ${cls}">${label}</span><span class="text-xs muted">${formatDateTime(m.created_at)}</span></div>
            <p class="mt-1 break-words">${esc(m.subject ?? '')}</p>
            <a class="text-xs font-semibold underline" href="/incidents/${m.incident_id}#updates">${esc(m.blotter_no)}</a>${m.role_label ? ` <span class="text-xs muted">· as ${esc(m.role_label.toLowerCase())}</span>` : ''}
            ${m.error ? `<p class="text-xs muted">${esc(m.error)}</p>` : ''}
          </li>`;
        })
        .join('')}</ul>`
    : '<p class="text-sm muted">No email sent to this person yet.</p>';
  return `<section class="card" aria-labelledby="em-title">
    <div class="card-head"><h2 class="card-title" id="em-title">Emails sent (${list.length})</h2>${list.length ? `<a class="text-xs font-semibold underline" href="/emails?q=${encodeURIComponent(data.resident.full_name)}">See all</a>` : ''}</div>
    <div class="card-body pt-1">${items}</div>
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
await load();
// Coming from "Create a record to add their email" on a blotter entry: open Edit details.
if (new URLSearchParams(window.location.search).get('edit') === 'email' && record) {
  history.replaceState(null, '', window.location.pathname);
  view.querySelector('[data-act="edit"]')?.click();
}
