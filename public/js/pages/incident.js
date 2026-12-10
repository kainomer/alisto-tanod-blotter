// Blotter entry details: parties, status workflow, Lupon proceedings, documents,
// attachments, history, map, print and void.
import {
  api, initShell, esc, statusBadge, formatDateTime, formatDate, capitalize, confirmDialog, formDialog, toast, errorState, withBusy, icon,
} from '../core.js';
import { createMap, statusMarker } from '../mapkit.js';

const root = document.getElementById('incident-root');
const id = Number(window.location.pathname.split('/')[2]);

const ROLE_STYLE = {
  complainant: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  respondent: 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  witness: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function partiesHtml(parties, office) {
  return `<ul class="divide-y divide-slate-100 dark:divide-night-3">${parties
    .map(
      (p) => `<li class="flex flex-wrap items-start justify-between gap-2 px-4 py-3 sm:px-5">
        <div>
          <p class="font-semibold">${office ? `<a class="hover:underline" href="/people?q=${encodeURIComponent(p.full_name)}" title="Other entries with this name">${esc(p.full_name)}</a>` : esc(p.full_name)}</p>
          <p class="text-sm muted">${p.masked ? 'Contact details hidden' : [p.age ? `${p.age} yrs` : '', p.sex ?? '', p.contact_no ?? ''].filter(Boolean).map(esc).join(' · ') || 'No other details'}</p>
          ${p.address ? `<p class="text-sm muted">${esc(p.address)}</p>` : ''}
        </div>
        <span class="rounded-md px-2 py-0.5 text-xs font-semibold ${ROLE_STYLE[p.party_role]}">${capitalize(p.party_role)}</span>
      </li>`,
    )
    .join('')}</ul>`;
}

function historyHtml(history) {
  return `<ol class="relative ml-2 space-y-5 border-l border-slate-200 pl-5 dark:border-night-3">${history
    .map(
      (h) => `<li class="relative">
        <span class="timeline-dot"></span>
        <p class="text-sm font-semibold">${h.from_label ? `${esc(h.from_label)} → ` : ''}${esc(h.to_label)}</p>
        <p class="text-xs muted">${formatDateTime(h.changed_at)} · ${esc(h.changed_by_name)} (${esc(h.changed_by_role)})</p>
        ${h.remarks ? `<p class="mt-1 text-sm">${esc(h.remarks)}</p>` : ''}
      </li>`,
    )
    .join('')}</ol>`;
}

function statusPanelHtml(incident) {
  const next = incident.permissions.nextStatuses;
  if (next.length === 0) {
    const closed = ['settled', 'endorsed_police', 'dismissed', 'cfa_issued'].includes(incident.status);
    if (incident.voided_at) return '<p class="text-sm muted">This entry was voided. It is kept on record but can no longer change.</p>';
    return `<p class="text-sm muted">${closed ? 'This case is closed.' : 'Your role cannot change the status of this case.'} ${
      incident.status === 'filed' ? 'The secretary or captain moves it to mediation.' : ''
    }</p>`;
  }
  return `<form id="status-form" class="space-y-3" novalidate>
    <fieldset>
      <legend class="label">Move this case to</legend>
      <div class="flex flex-wrap gap-2">${next
        .map(
          (s, i) => `<label class="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium has-[:checked]:border-civic-600 has-[:checked]:bg-civic-50 dark:border-night-3 dark:has-[:checked]:border-civic-400 dark:has-[:checked]:bg-civic-950">
            <input type="radio" name="status" value="${s.value}" data-needs-remarks="${s.needsRemarks}" ${i === 0 ? 'checked' : ''} class="accent-civic-700">${esc(s.label)}</label>`,
        )
        .join('')}</div>
    </fieldset>
    <div data-field-wrap>
      <label class="label" for="remarks" id="remarks-label">Remarks</label>
      <textarea class="input min-h-20" id="remarks" name="remarks" maxlength="1000" placeholder="e.g. Settlement terms, or reason for endorsement"></textarea>
    </div>
    <p class="field-error" data-form-error hidden tabindex="-1" role="alert"></p>
    <button type="submit" class="btn btn-primary" id="status-btn">Update status</button>
  </form>`;
}

// ---------- Lupon (Katarungang Pambarangay) ----------
function deadlineText(kp) {
  if (kp.days_left < 0) return `<span class="font-semibold text-rose-700 dark:text-rose-400">Overdue by ${-kp.days_left} day${kp.days_left === -1 ? '' : 's'}</span>`;
  if (kp.days_left <= 3) return `<span class="font-semibold text-amber-700 dark:text-amber-400">${kp.days_left} day${kp.days_left === 1 ? '' : 's'} left</span>`;
  return `<span class="font-semibold">${kp.days_left} days left</span>`;
}

function luponHtml(incident) {
  const { kp, hearings, settlements, permissions: p } = incident;
  if (!kp && hearings.length === 0 && settlements.length === 0) return '';
  const docs = p.canPrintDocuments;
  const hearingRows = hearings
    .map(
      (h) => `<li class="py-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div><p class="text-sm font-semibold">${formatDateTime(h.scheduled_at)}</p>
            <p class="text-xs muted">${esc(h.venue)} · ${h.stage === 'conciliation' ? 'Pangkat' : 'Punong Barangay'}${h.summons_served_at ? ` · summons served ${formatDate(h.summons_served_at)}` : ''}</p>
            ${h.notes ? `<p class="mt-1 text-sm">${esc(h.notes)}</p>` : ''}</div>
          <span class="badge badge-${h.status === 'held' ? 'settled' : h.status === 'scheduled' ? 'scheduled' : 'dismissed'}">${esc(h.status_label)}</span>
        </div>
        <div class="no-print mt-2 flex flex-wrap gap-2">
          ${docs ? `<a class="btn btn-secondary btn-sm" target="_blank" rel="noopener" href="/api/incidents/${incident.id}/hearings/${h.id}/summons.pdf">${icon('print', 'size-4')}Summons</a>` : ''}
          ${p.canManageHearings ? `<button type="button" class="btn btn-secondary btn-sm" data-hearing="${h.id}">Record result</button>` : ''}
        </div>
      </li>`,
    )
    .join('');
  const settlementRows = settlements
    .map(
      (st) => `<li class="py-3 text-sm">
        <p class="font-semibold">Kasunduan, ${formatDate(st.agreed_at)}</p>
        <p class="mt-1 whitespace-pre-line">${esc(st.terms)}</p>
        <p class="mt-1 text-xs muted">${st.repudiated_at ? `Repudiated ${formatDate(st.repudiated_at)}: ${esc(st.repudiation_reason)}` : st.can_repudiate ? `Can be repudiated until ${formatDate(st.repudiation_until)}` : 'Final (10-day repudiation period has passed)'}</p>
        ${docs ? `<a class="no-print btn btn-secondary btn-sm mt-2" target="_blank" rel="noopener" href="/api/incidents/${incident.id}/settlements/${st.id}/kasunduan.pdf">${icon('print', 'size-4')}Kasunduan</a>` : ''}
      </li>`,
    )
    .join('');
  return `<section class="card" aria-labelledby="kp-title">
    <div class="card-head"><h2 class="card-title" id="kp-title">${icon('scale', 'size-5 inline -mt-1 mr-1')}Lupon proceedings</h2></div>
    <div class="card-body space-y-4">
      ${kp ? `<div class="rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-amber-200 dark:bg-amber-950/40 dark:ring-amber-800">
          <p class="font-semibold">${esc(kp.stage_label)}${kp.extended ? ' (extended)' : ''}</p>
          <p class="mt-0.5">Deadline ${formatDate(kp.deadline)} · ${deadlineText(kp)}</p>
          <p class="mt-0.5 text-xs muted">Started ${formatDate(kp.started_at)}. ${kp.stage === 'mediation' ? 'If no settlement within 15 days, refer the case to the Pangkat.' : 'If the Pangkat cannot settle it, the captain issues a certificate to file action.'}</p>
        </div>` : ''}
      <div class="no-print flex flex-wrap gap-2">
        ${p.canManageHearings ? '<button type="button" class="btn btn-primary btn-sm" id="add-hearing">Schedule hearing</button>' : ''}
        ${p.canReferToPangkat ? '<button type="button" class="btn btn-secondary btn-sm" id="refer-pangkat">Refer to Pangkat</button>' : ''}
        ${p.canExtend ? '<button type="button" class="btn btn-secondary btn-sm" id="extend-kp">Extend 15 days</button>' : ''}
      </div>
      ${hearings.length ? `<div><h3 class="text-sm font-semibold">Hearings</h3><ul class="divide-y divide-slate-100 dark:divide-night-3">${hearingRows}</ul></div>` : ''}
      ${settlements.length ? `<div><h3 class="text-sm font-semibold">Settlements</h3><ul class="divide-y divide-slate-100 dark:divide-night-3">${settlementRows}</ul></div>` : ''}
    </div>
  </section>`;
}

function documentsHtml(incident) {
  if (!incident.permissions.canPrintDocuments || incident.voided_at) return '';
  return `<section class="card no-print" aria-labelledby="doc-title">
    <div class="card-head"><h2 class="card-title" id="doc-title">Documents</h2></div>
    <div class="card-body flex flex-col gap-2">
      <button type="button" class="btn btn-secondary justify-start" id="certified-copy">${icon('print', 'size-4')}Certified true copy</button>
      ${incident.status === 'cfa_issued' ? `<a class="btn btn-secondary justify-start" target="_blank" rel="noopener" href="/api/incidents/${incident.id}/cfa.pdf">${icon('doc', 'size-4')}Certificate to file action <span class="mono-ref ml-auto">${esc(incident.cfa_no)}</span></a>` : ''}
      <p class="text-xs muted">Every printed document is recorded in the audit trail.</p>
    </div>
  </section>`;
}

const fileSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

function attachmentsHtml(incident) {
  if (incident.personal_details_hidden) return '';
  const p = incident.permissions;
  const list = incident.attachments;
  if (!list.length && !p.canAttach) return '';
  const url = (a) => `/api/incidents/${incident.id}/attachments/${a.id}`;
  return `<section class="card" aria-labelledby="att-title">
    <div class="card-head"><h2 class="card-title" id="att-title">${icon('paperclip', 'size-5 inline -mt-1 mr-1')}Photos and documents (${list.length})</h2>
      ${p.canAttach ? `<label class="no-print btn btn-secondary btn-sm cursor-pointer">Add file<input type="file" id="att-input" class="sr-only" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment"></label>` : ''}</div>
    ${list.length ? `<ul class="grid gap-3 p-4 sm:grid-cols-3">${list
      .map(
        (a) => `<li class="overflow-hidden rounded-xl ring-1 ring-slate-200 dark:ring-night-3">
          <a href="${url(a)}" target="_blank" rel="noopener" class="block">
            ${a.mime.startsWith('image/') ? `<img src="${url(a)}" alt="${esc(a.caption || a.file_name)}" class="h-32 w-full object-cover" loading="lazy">` : `<span class="grid h-32 place-items-center bg-slate-50 text-sm font-semibold dark:bg-night-2">${icon('doc', 'size-8')} PDF</span>`}
          </a>
          <div class="p-2 text-xs"><p class="truncate font-semibold">${esc(a.caption || a.file_name)}</p>
            <p class="muted">${fileSize(a.size)} · ${esc(a.uploaded_by_name)}</p>
            ${p.canRemoveAttachment ? `<button type="button" class="no-print mt-1 text-rose-700 hover:underline dark:text-rose-400" data-remove-att="${a.id}" data-name="${esc(a.file_name)}">Remove</button>` : ''}</div>
        </li>`,
      )
      .join('')}</ul>` : '<p class="card-body text-sm muted">No files yet. Add photos of the scene, IDs or documents (JPG, PNG, WEBP or PDF, up to 5 MB).</p>'}
  </section>`;
}

function render(incident) {
  const p = incident.permissions;
  document.title = `${incident.blotter_no} · Bolasi Tanod Blotter`;
  document.getElementById('crumb').textContent = incident.blotter_no;
  root.setAttribute('aria-busy', 'false');
  root.innerHTML = `
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="min-w-0">
        <p class="mono-ref">${esc(incident.blotter_no)}</p>
        <h1 class="page-title mt-1">${esc(incident.title)}</h1>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-sm muted">${statusBadge(incident.status, incident.status_label)}<span>${esc(incident.category_label)}</span></div>
      </div>
      <div class="no-print flex flex-wrap gap-2">
        <button type="button" class="btn btn-secondary" id="print-btn">Print</button>
        ${p.canEdit ? `<a class="btn btn-secondary" href="/incidents/${incident.id}/edit">Edit</a>` : ''}
        ${p.canVoid ? '<button type="button" class="btn btn-danger" id="void-btn">Void entry</button>' : ''}
      </div>
    </div>

    ${incident.voided_at ? `<div class="mt-4 rounded-xl bg-slate-100 p-4 text-sm ring-1 ring-slate-300 dark:bg-night-2 dark:ring-night-3" role="note">
      <p class="font-semibold">${statusBadge('voided', 'Voided')} Voided on ${formatDateTime(incident.voided_at)} by ${esc(incident.voided_by_name)}</p>
      <p class="mt-1">Reason: ${esc(incident.void_reason)}</p>
      <p class="mt-1 text-xs muted">A voided entry stays in the blotter book for the record but is left out of lists, the map and reports.</p></div>` : ''}
    ${incident.personal_details_hidden ? '<p class="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:ring-sky-800">Ages, addresses, contact numbers and attachments are only shown to the office and the tanod who recorded this entry (Data Privacy Act).</p>' : ''}
    <div class="mt-6 grid gap-6 lg:grid-cols-3">
      <div class="space-y-6 lg:col-span-2">
        <section class="card" aria-labelledby="d-title">
          <div class="card-head"><h2 class="card-title" id="d-title">Details</h2></div>
          <dl class="card-body grid gap-4 text-sm sm:grid-cols-2">
            <div><dt class="muted">Date and time of incident</dt><dd class="font-semibold">${formatDateTime(incident.incident_at)}</dd></div>
            <div><dt class="muted">Purok</dt><dd class="font-semibold">${esc(incident.purok_name)}</dd></div>
            <div><dt class="muted">Exact place</dt><dd class="font-semibold">${esc(incident.location_detail || 'Not given')}</dd></div>
            <div><dt class="muted">Recorded by</dt><dd class="font-semibold">${esc(incident.recorded_by_name)} <span class="font-normal muted">on ${formatDateTime(incident.created_at)}</span></dd></div>
            ${incident.patrol_shift_id ? `<div><dt class="muted">During patrol</dt><dd><a class="mono-ref hover:underline" href="/patrols/${incident.patrol_shift_id}">${esc(incident.patrol_shift_code)}</a></dd></div>` : ''}
            <div class="sm:col-span-2"><dt class="muted">Narrative</dt><dd class="mt-1 whitespace-pre-line leading-relaxed">${esc(incident.narrative)}</dd></div>
            ${incident.action_taken ? `<div class="sm:col-span-2"><dt class="muted">Action taken</dt><dd class="mt-1 whitespace-pre-line">${esc(incident.action_taken)}</dd></div>` : ''}
          </dl>
        </section>
        <section class="card" aria-labelledby="p-title">
          <div class="card-head"><h2 class="card-title" id="p-title">People involved (${incident.parties.length})</h2></div>
          ${partiesHtml(incident.parties, incident.permissions.canPrintDocuments)}
        </section>
        ${attachmentsHtml(incident)}
        ${incident.lat !== null ? `<section class="card overflow-hidden" aria-labelledby="m-title"><div class="card-head"><h2 class="card-title" id="m-title">Location</h2><span class="text-xs muted">${incident.lat}, ${incident.lng}</span></div><div id="detail-map" class="h-64"></div></section>` : ''}
      </div>
      <div class="space-y-6">
        <section class="card no-print" aria-labelledby="s-title">
          <div class="card-head"><h2 class="card-title" id="s-title">Case status</h2></div>
          <div class="card-body">${statusPanelHtml(incident)}</div>
        </section>
        ${luponHtml(incident)}
        ${documentsHtml(incident)}
        <section class="card" aria-labelledby="h-title">
          <div class="card-head"><h2 class="card-title" id="h-title">History</h2></div>
          <div class="card-body">${historyHtml(incident.history)}</div>
        </section>
      </div>
    </div>`;

  document.getElementById('print-btn').addEventListener('click', () => window.print());
  document.getElementById('void-btn')?.addEventListener('click', () => voidEntry(incident));
  bindStatusForm(incident);
  bindLupon(incident);
  bindDocuments(incident);
  bindAttachments(incident);
  if (incident.lat !== null) {
    const map = createMap(document.getElementById('detail-map'), { center: [incident.lat, incident.lng], zoom: 17 });
    if (map) statusMarker(incident.lat, incident.lng, incident.status).addTo(map);
  }
}

function bindStatusForm(incident) {
  const form = document.getElementById('status-form');
  if (!form) return;
  const label = document.getElementById('remarks-label');
  const sync = () => {
    const needs = form.querySelector('input[name="status"]:checked')?.dataset.needsRemarks === 'true';
    label.classList.toggle('required', needs);
  };
  form.addEventListener('change', sync);
  sync();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = form.querySelector('input[name="status"]:checked').value;
    const remarks = form.remarks.value.trim();
    const error = form.querySelector('[data-form-error]');
    error.hidden = true;
    const needs = form.querySelector('input[name="status"]:checked').dataset.needsRemarks === 'true';
    if (needs && remarks.length < 5) {
      error.hidden = false;
      error.textContent = 'Please write remarks (at least 5 characters) for this status.';
      form.remarks.setAttribute('aria-invalid', 'true');
      form.remarks.focus();
      return;
    }
    const label = form.querySelector('input[name="status"]:checked').parentElement.textContent.trim();
    if (['endorsed_police', 'dismissed', 'cfa_issued'].includes(status)) {
      const ok = await confirmDialog({ title: `Mark as ${label.toLowerCase()}?`, message: 'This closes the case. Only the captain can change it afterwards if it was settled.', confirmLabel: label });
      if (!ok) return;
    }
    await withBusy(document.getElementById('status-btn'), 'Updating...', async () => {
      try {
        const { incident: updated } = await api(`/api/incidents/${incident.id}/status`, { method: 'PATCH', body: { status, remarks } });
        toast(`Status changed to ${updated.status_label.toLowerCase()}.`);
        render(updated);
      } catch (err) {
        error.hidden = false;
        error.textContent = err.message;
      }
    });
  });
}

async function act(path, body, message) {
  try {
    const { incident } = await api(path, { method: 'POST', body });
    toast(message);
    render(incident);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function voidEntry(incident) {
  const values = await formDialog({
    title: `Void ${incident.blotter_no}?`,
    message: 'A blotter entry is never deleted. Voiding keeps it on record with your reason and hides it from lists, the map and reports. It cannot be undone.',
    fields: [{ name: 'reason', label: 'Reason for voiding', type: 'textarea', required: true, min: 10, hint: 'For example: duplicate of BLT-2026-0012, or recorded under the wrong barangay.' }],
    confirmLabel: 'Void entry',
    danger: true,
  });
  if (values) act(`/api/incidents/${incident.id}/void`, values, `${incident.blotter_no} was voided.`);
}

function bindLupon(incident) {
  document.getElementById('add-hearing')?.addEventListener('click', async () => {
    const tomorrow = new Date(Date.now() + 32 * 3600_000).toISOString().slice(0, 10);
    const values = await formDialog({
      title: 'Schedule a hearing',
      message: 'After saving, print the summons and have a tanod serve it to the respondent.',
      fields: [
        { name: 'scheduled_at', label: 'Date and time', type: 'datetime-local', required: true, value: `${tomorrow}T09:00` },
        { name: 'venue', label: 'Venue', value: 'Barangay Hall' },
        { name: 'notes', label: 'Notes', type: 'textarea' },
      ],
      confirmLabel: 'Schedule',
    });
    if (values) act(`/api/incidents/${incident.id}/hearings`, { ...values, scheduled_at: values.scheduled_at.replace('T', ' ') }, 'Hearing scheduled.');
  });
  document.querySelectorAll('[data-hearing]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const h = incident.hearings.find((x) => x.id === Number(btn.dataset.hearing));
      const values = await formDialog({
        title: `Hearing on ${formatDateTime(h.scheduled_at)}`,
        fields: [
          { name: 'status', label: 'Result', type: 'select', value: h.status, options: [
            { value: 'scheduled', label: 'Still scheduled' }, { value: 'held', label: 'Held' }, { value: 'postponed', label: 'Postponed' },
            { value: 'no_show', label: 'A party did not appear' }, { value: 'cancelled', label: 'Cancelled' }] },
          { name: 'summons_served_at', label: 'Summons served on', type: 'datetime-local', value: h.summons_served_at ? h.summons_served_at.replace(' ', 'T') : '' },
          { name: 'notes', label: 'Notes', type: 'textarea', value: h.notes ?? '' },
        ],
      });
      if (!values) return;
      const body = { status: values.status, notes: values.notes || undefined, summons_served_at: values.summons_served_at ? values.summons_served_at.replace('T', ' ') : undefined };
      try {
        const { incident: updated } = await api(`/api/incidents/${incident.id}/hearings/${h.id}`, { method: 'PATCH', body });
        toast('Hearing updated.');
        render(updated);
      } catch (err) {
        toast(err.message, 'error');
      }
    }),
  );
  document.getElementById('refer-pangkat')?.addEventListener('click', async () => {
    const values = await formDialog({
      title: 'Refer to the Pangkat ng Tagapagkasundo?',
      message: 'Use this when the Punong Barangay could not settle the dispute. The Pangkat gets a new 15-day period.',
      fields: [{ name: 'remarks', label: 'Remarks', type: 'textarea' }],
      confirmLabel: 'Refer to Pangkat',
    });
    if (values) act(`/api/incidents/${incident.id}/kp/conciliation`, values, 'Case referred to the Pangkat.');
  });
  document.getElementById('extend-kp')?.addEventListener('click', async () => {
    const values = await formDialog({
      title: 'Extend the Pangkat period by 15 days?',
      message: 'The law allows one extension only.',
      fields: [{ name: 'remarks', label: 'Reason', type: 'textarea' }],
      confirmLabel: 'Extend',
    });
    if (values) act(`/api/incidents/${incident.id}/kp/extend`, values, 'Pangkat period extended.');
  });
}

function bindDocuments(incident) {
  document.getElementById('certified-copy')?.addEventListener('click', async () => {
    const values = await formDialog({
      title: 'Certified true copy',
      message: 'The secretary signs it and the captain attests it. Stamp it with the barangay dry seal.',
      fields: [
        { name: 'requested_by', label: 'Requested by', hint: 'Name of the person asking for the copy' },
        { name: 'purpose', label: 'Purpose', hint: 'For example: police report, insurance claim, employment' },
      ],
      confirmLabel: 'Open PDF',
    });
    if (!values) return;
    const q = new URLSearchParams(Object.entries(values).filter(([, v]) => v));
    window.open(`/api/incidents/${incident.id}/certified-copy.pdf?${q}`, '_blank', 'noopener');
  });
}

function bindAttachments(incident) {
  const input = document.getElementById('att-input');
  input?.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast('The file is larger than 5 MB.', 'error');
    const values = await formDialog({ title: `Attach ${file.name}`, fields: [{ name: 'caption', label: 'Caption', hint: 'What does it show? (optional)' }], confirmLabel: 'Upload' });
    if (!values) return;
    try {
      const res = await fetch(`/api/incidents/${incident.id}/attachments?caption=${encodeURIComponent(values.caption)}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
        body: file,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Upload failed');
      toast('File attached.');
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  document.querySelectorAll('[data-remove-att]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `Remove ${btn.dataset.name}?`, message: 'The file is deleted from the server. The removal is recorded in the audit trail.', confirmLabel: 'Remove', danger: true });
      if (!ok) return;
      try {
        await api(`/api/incidents/${incident.id}/attachments/${btn.dataset.removeAtt}`, { method: 'DELETE' });
        toast('File removed.');
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    }),
  );
}

async function load() {
  try {
    const { incident } = await api(`/api/incidents/${id}`);
    render(incident);
  } catch (err) {
    root.setAttribute('aria-busy', 'false');
    if (err.status === 404) {
      root.innerHTML = '<h1 class="page-title">Entry not found</h1><p class="page-sub">Check the blotter number and try again.</p><a class="btn btn-secondary mt-4" href="/incidents">Back to the blotter</a>';
    } else errorState(root, err, load);
  }
}

await initShell({ active: 'incidents' });
load();
