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

const ID_LABELS = { verified: 'ID verified', unverified: 'ID not yet verified', rejected: 'ID rejected' };

/** The case waits for the complainant's verified ID before mediation (like the desk at the hall). */
function idHoldHtml(incident) {
  if (!incident.id_check?.on_hold) return '';
  const office = incident.permissions.canPrintDocuments;
  const names = incident.id_check.waiting
    .map((w) => (office && w.resident_id ? `<a class="font-semibold underline" href="/residents/${w.resident_id}">${esc(w.full_name)}</a>` : `<strong>${esc(w.full_name)}</strong>`))
    .join(', ');
  return `<div class="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-100 dark:ring-amber-800" role="status">
    <p class="font-semibold">On hold: the complainant's ID is not yet verified</p>
    <p class="mt-1">Waiting: ${names}. ${office ? 'Open the record, check their valid ID, then verify it.' : 'Ask the complainant to show a valid ID at the barangay hall; the secretary or captain verifies it.'} Mediation, hearings and certified copies wait until then. The captain may still endorse the case to the police or dismiss it.</p>
  </div>`;
}

function partiesHtml(parties, office) {
  return `<ul class="divide-y divide-slate-100 dark:divide-night-3">${parties
    .map(
      (p) => `<li class="flex flex-wrap items-start justify-between gap-2 px-4 py-3 sm:px-5">
        <div>
          <p class="font-semibold">${office ? `<a class="hover:underline" href="${p.resident_id ? `/residents/${p.resident_id}` : `/people?q=${encodeURIComponent(p.full_name)}`}" title="${p.resident_id ? 'Resident record and all their entries' : 'Other entries with this name'}">${esc(p.full_name)}</a>` : esc(p.full_name)}
            ${p.resident_id_status ? `<span class="badge badge-${esc(p.resident_id_status)} ml-1 align-middle">${ID_LABELS[p.resident_id_status]}</span>` : ''}</p>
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
  if (next.length && next.every((s) => s.needsVerifiedId)) {
    return `<p class="text-sm">This case can go to <strong>${esc(next.map((s) => s.label.toLowerCase()).join(' or '))}</strong> once the complainant's ID is verified.</p>`;
  }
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
            <input type="radio" name="status" value="${s.value}" data-needs-remarks="${s.needsRemarks}" ${s.needsVerifiedId ? 'disabled' : i === next.findIndex((x) => !x.needsVerifiedId) ? 'checked' : ''} class="accent-civic-700">${esc(s.label)}${s.needsVerifiedId ? ' <span class="text-xs muted">(needs verified ID)</span>' : ''}</label>`,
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

// ---------- Email updates to both sides: complainants and respondents (office only) ----------
const CHANNEL_LABELS = { email: 'Email', email_manual: 'Email from own app', sms: 'Text', sms_manual: 'Text' };
const NOTICE_STATUS = {
  sent: ['badge-settled', 'Sent'],
  queued: ['badge-scheduled', 'Sending'],
  failed: ['badge-endorsed_police', 'Failed'],
  skipped: ['badge-dismissed', 'Not sent'],
  opened: ['badge-filed', 'Opened in email app'],
};

const UPDATE_ROLE = {
  complainant: { label: 'Complainant', hint: 'filed the complaint', cls: 'text-sky-700 dark:text-sky-300', ring: 'border-sky-200 dark:border-sky-900' },
  respondent: { label: 'Respondent', hint: 'the complaint is against them', cls: 'text-red-700 dark:text-red-300', ring: 'border-red-200 dark:border-red-900' },
};

const check = (ok, text) => `<li class="flex items-center gap-1.5 ${ok ? '' : 'muted'}">
  <span class="flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${ok ? 'bg-emerald-600 text-white' : 'border border-slate-300 dark:border-night-3'}" aria-hidden="true">${ok ? '✓' : ''}</span>
  <span>${text}<span class="sr-only">: ${ok ? 'yes' : 'not yet'}</span></span></li>`;

function personCard(r) {
  const role = UPDATE_ROLE[r.party_role] ?? UPDATE_ROLE.complainant;
  const ready = Boolean(r.email && r.templates?.length);
  const action = ready
    ? `<button type="button" class="btn btn-primary btn-sm w-full" data-compose data-party="${r.party_id}">Email update</button>`
    : `<button type="button" class="btn btn-secondary btn-sm w-full" data-add-email="${r.party_id}">Add email</button>`;
  return `<li class="flex flex-col rounded-xl border ${role.ring} p-3">
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <p class="text-[11px] font-bold uppercase tracking-wide ${role.cls}">${role.label} <span class="font-normal normal-case muted">· ${role.hint}</span></p>
        <p class="mt-0.5 truncate font-semibold">${esc(r.full_name)}</p>
        <p class="truncate text-xs ${r.email ? 'muted' : 'italic muted'}">${r.email ? esc(r.email) : 'No email yet'}</p>
      </div>
      ${r.email ? `<button type="button" class="shrink-0 text-xs font-semibold underline" data-add-email="${r.party_id}">Change</button>` : ''}
    </div>
    <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">${check(Boolean(r.email), 'Email on record')}${check(r.notify_ok, 'Agreed to updates')}</ul>
    <div class="mt-auto pt-3">${action}</div>
  </li>`;
}

function updatesHtml(incident) {
  const u = incident.complainant_updates;
  if (!u || incident.voided_at) return '';
  const people = u.recipients.map(personCard).join('');
  const history = u.history.length
    ? `<ul class="mt-2 space-y-2 text-xs">${u.history
        .slice(0, 5)
        .map((h) => {
          const [cls, label] = NOTICE_STATUS[h.status] ?? ['badge-dismissed', h.status];
          const who = h.person_name ? `${esc(h.person_name)}${h.party_role ? ` <span class="muted">(${h.party_role})</span>` : ''}` : esc(h.recipient ?? '-');
          return `<li class="flex items-start justify-between gap-2"><span class="min-w-0">${who}<span class="block muted">${formatDateTime(h.created_at)}</span>${h.error ? `<span class="block muted">${esc(h.error)}</span>` : ''}</span><span class="badge ${cls} shrink-0">${label}</span></li>`;
        })
        .join('')}</ul>`
    : '<p class="mt-1 text-xs muted">No email sent yet.</p>';
  return `<section class="card no-print scroll-mt-20" id="updates" aria-labelledby="upd-title">
    <div class="card-head"><h2 class="card-title" id="upd-title">Email updates</h2><a class="text-xs font-semibold underline" href="/emails?q=${encodeURIComponent(incident.blotter_no)}">All emails</a></div>
    <div class="card-body space-y-4">
      <p class="text-sm muted">Send each side the latest status, date and next step. The message is ready; you can edit it first.</p>
      ${people ? `<ul class="grid gap-3 sm:grid-cols-2">${people}</ul>` : '<p class="text-sm muted">No complainant or respondent on this entry.</p>'}
      <div class="border-t border-slate-100 pt-3 dark:border-night-3">
        <h3 class="text-xs font-semibold uppercase tracking-wide muted">Sent so far${u.history.length ? ` (${u.history.length})` : ''}</h3>
        ${history}
      </div>
      <p class="flex items-start gap-2 rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-night-2">
        <span class="mt-1 size-2 shrink-0 rounded-full ${u.auto.email ? 'bg-emerald-500' : 'bg-slate-400'}" aria-hidden="true"></span>
        <span>${u.auto.email
          ? '<strong>Automatic email is on.</strong> Everyone here who agreed also gets an email by itself on each case change.'
          : '<strong>Automatic email is off</strong> (no Mailjet keys). Email update opens your own email app instead.'} Only the status is sent, never the narrative.</span>
      </p>
    </div>
  </section>`;
}

/** Add or change a person's email and consent without leaving the blotter entry. */
async function addEmailDialog(incident, person) {
  const values = await formDialog({
    title: `${person.email ? 'Change the email of' : 'Add an email for'} ${person.full_name}`,
    message: `${UPDATE_ROLE[person.party_role]?.label ?? 'Party'} on ${incident.blotter_no}. Blotter updates are sent to this email.`,
    fields: [
      { name: 'email', label: 'Email', type: 'email', required: true, value: person.email ?? '' },
      { name: 'notify_ok', label: 'They agreed to receive case updates by email (ask them first)', type: 'checkbox', value: person.notify_ok },
    ],
    confirmLabel: 'Save email',
  });
  if (!values) return;
  try {
    await api(`/api/incidents/${incident.id}/parties/${person.party_id}/email`, {
      method: 'PUT',
      body: { email: values.email.trim(), notify_ok: Boolean(values.notify_ok) },
    });
    toast(`Email saved for ${person.full_name}.`);
    load();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/**
 * Write the update before sending: pick a ready-made message (already filled in with the
 * person's name, the blotter number, the status and the next step), edit it if needed, then
 * send it from the system (Mailjet) or, without Mailjet, open it in the secretary's email app.
 */
function composeDialog(incident, person) {
  const to = person.email;
  const direct = Boolean(incident.complainant_updates.auto?.email);
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  dialog.innerHTML = `
    <form method="dialog" class="p-5" novalidate>
      <h2 class="text-lg font-semibold">Email update to ${esc(person.full_name)} <span class="badge ${person.party_role === 'respondent' ? 'badge-endorsed_police' : 'badge-filed'} align-middle">${esc(person.role_label ?? '')}</span></h2>
      <p class="mt-1 text-sm muted">To: <span class="font-mono">${esc(to)}</span></p>
      <div class="mt-4 space-y-4">
        <div><label class="label" for="cmp-template">Ready-made message</label>
          <select class="input" id="cmp-template" name="template">${person.templates.map((t) => `<option value="${esc(t.key)}">${esc(t.label)}</option>`).join('')}</select>
          <p class="mt-1 text-xs muted">Already filled in with the name, blotter number, status and next step. You can still edit it below.</p></div>
        <div><label class="label" for="cmp-subject">Subject</label><input class="input" id="cmp-subject" name="subject" maxlength="200"></div>
        <div><label class="label" for="cmp-body">Message</label>
          <textarea class="input font-sans" id="cmp-body" name="body" rows="11" maxlength="2000"></textarea></div>
      </div>
      <p class="mt-3 text-sm">${direct
        ? 'The system sends it right away from Barangay Bolasi\'s email.'
        : 'Automatic email is off, so this opens your email app with the message ready.'}</p>
      <p class="mt-1 text-xs muted">Only the case status goes in the message, never the narrative or the other party's details.</p>
      <p class="mt-3 hidden rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert" data-send-error></p>
      <div class="mt-6 flex flex-wrap items-center justify-end gap-2">
        <button value="cancel" formnovalidate class="btn btn-ghost">Cancel</button>
        <button type="button" class="btn btn-ghost" data-copy>Copy</button>
        ${direct
          ? '<button type="button" class="btn btn-primary" data-send>Send email now</button>'
          : '<button value="open" class="btn btn-primary">Open in email app</button>'}
      </div>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const fill = () => {
    const t = person.templates.find((x) => x.key === form.elements.template.value) ?? person.templates[0];
    form.elements.body.value = t.text;
    form.elements.subject.value = t.subject;
  };
  form.elements.template.addEventListener('change', fill);
  dialog.querySelector('[data-copy]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(`${form.elements.subject.value}\n\n${form.elements.body.value}`);
      toast('Message copied. Paste it in your email app.');
    } catch {
      form.elements.body.select();
      toast('Select the message and copy it.', 'error');
    }
  });
  // Send email now: stays open while sending, then shows a clear "Email sent" pop-up.
  // If Mailjet refuses it, the reason shows inside this dialog so nothing typed is lost.
  dialog.querySelector('[data-send]')?.addEventListener('click', async (event) => {
    const errorBox = dialog.querySelector('[data-send-error]');
    errorBox.classList.add('hidden');
    const body = form.elements.body.value.trim();
    const subject = form.elements.subject.value.trim();
    if (body.length < 10) {
      errorBox.textContent = 'Write the message first.';
      errorBox.classList.remove('hidden');
      return;
    }
    try {
      await withBusy(event.currentTarget, 'Sending…', () =>
        api(`/api/incidents/${incident.id}/notifications`, {
          method: 'POST',
          body: { channel: 'email', resident_id: person.resident_id, template: form.elements.template.value, subject, body },
        }),
      );
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.classList.remove('hidden');
      return;
    }
    dialog.close();
    load();
    sentDialog(person, subject);
  });
  dialog.addEventListener('close', async () => {
    const choice = dialog.returnValue;
    const body = form.elements.body.value.trim();
    const subject = form.elements.subject.value.trim();
    const template = form.elements.template.value;
    dialog.remove();
    if (choice !== 'open') return;
    if (body.length < 10) {
      toast('Write the message first.', 'error');
      return;
    }
    const payload = { resident_id: person.resident_id, template, subject, body };
    try {
      // Keep a record of what was sent from here, then hand the message to the email app.
      await api(`/api/incidents/${incident.id}/notifications`, { method: 'POST', body: { channel: 'email_manual', ...payload } });
      window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      setTimeout(load, 1500);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  fill();
  dialog.showModal();
  form.elements.template.focus();
}

/** The pop-up after a successful send: who got it and what it was about. */
function sentDialog(person, subject) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  dialog.innerHTML = `
    <form method="dialog" class="p-6 text-center">
      <div class="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" aria-hidden="true">
        <svg class="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>
      </div>
      <h2 class="mt-3 text-lg font-semibold">Email sent</h2>
      <p class="mt-1 text-sm">The blotter update was sent to <strong>${esc(person.full_name)}</strong>${person.role_label ? ` (${esc(person.role_label.toLowerCase())})` : ''}.</p>
      <p class="mt-1 text-sm muted break-all">${esc(person.email)}</p>
      ${subject ? `<p class="mt-3 rounded-lg bg-slate-50 p-2 text-xs muted dark:bg-night-2">${esc(subject)}</p>` : ''}
      <p class="mt-3 text-xs muted">If they don't see it, ask them to check their Spam or Junk folder.</p>
      <div class="mt-5 flex justify-center"><button value="ok" class="btn btn-primary">OK</button></div>
    </form>`;
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}

function bindUpdates(incident) {
  document.querySelectorAll('[data-compose]').forEach((button) =>
    button.addEventListener('click', () => {
      const person = incident.complainant_updates.recipients.find((r) => r.party_id === Number(button.dataset.party));
      if (person) composeDialog(incident, person);
    }),
  );
  document.querySelectorAll('[data-add-email]').forEach((button) =>
    button.addEventListener('click', () => {
      const person = incident.complainant_updates.recipients.find((r) => r.party_id === Number(button.dataset.addEmail));
      if (person) addEmailDialog(incident, person);
    }),
  );
}

function documentsHtml(incident) {
  if (!incident.permissions.canPrintDocuments || incident.voided_at) return '';
  return `<section class="card no-print" aria-labelledby="doc-title">
    <div class="card-head"><h2 class="card-title" id="doc-title">Documents</h2></div>
    <div class="card-body flex flex-col gap-2">
      ${incident.id_check?.on_hold
        ? `<button type="button" class="btn btn-secondary justify-start" disabled title="Verify the complainant's ID first">${icon('print', 'size-4')}Certified true copy</button>
           <p class="text-xs muted">Released once the complainant's ID is verified.</p>`
        : `<button type="button" class="btn btn-secondary justify-start" id="certified-copy">${icon('print', 'size-4')}Certified true copy</button>`}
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

// Where the case stands, at a glance: Filed -> Mediation -> Resolved (how it ended).
const RESOLVED = { settled: 'Settled', cfa_issued: 'Certificate to file action', endorsed_police: 'Endorsed to police', dismissed: 'Dismissed' };
function progressHtml(incident) {
  if (incident.voided_at) return '';
  const st = incident.status;
  const stage = st === 'filed' ? 0 : st === 'under_mediation' ? 1 : 2;
  const skippedMediation = stage === 2 && !incident.hearings?.length && !incident.kp;
  const steps = [
    { label: 'Filed', sub: 'Recorded in the blotter' },
    { label: 'Mediation', sub: skippedMediation ? 'Not needed' : 'Hearings with the Punong Barangay' },
    { label: stage === 2 ? RESOLVED[st] ?? 'Resolved' : 'Resolved', sub: stage === 2 ? 'Case closed at the barangay' : 'Settled, CFA, endorsed or dismissed' },
  ];
  return `<ol class="no-print mt-5 grid grid-cols-3 gap-2" aria-label="Case progress">${steps
    .map((step, i) => {
      const done = i < stage || (i === 2 && stage === 2);
      const now = i === stage && stage < 2;
      const bar = done ? 'bg-emerald-500' : now ? 'bg-civic-700 dark:bg-amber-400' : 'bg-slate-200 dark:bg-night-3';
      const text = done || now ? '' : 'muted';
      return `<li class="min-w-0" ${now ? 'aria-current="step"' : ''}>
        <div class="h-1.5 rounded-full ${bar}"></div>
        <p class="mt-2 truncate text-sm font-semibold ${text}">${done ? '✓ ' : ''}${esc(step.label)}${now ? ' <span class="text-xs font-normal muted">(now)</span>' : ''}</p>
        <p class="hidden truncate text-xs muted sm:block">${esc(step.sub)}</p>
      </li>`;
    })
    .join('')}</ol>`;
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
    ${progressHtml(incident)}

    ${incident.voided_at ? `<div class="mt-4 rounded-xl bg-slate-100 p-4 text-sm ring-1 ring-slate-300 dark:bg-night-2 dark:ring-night-3" role="note">
      <p class="font-semibold">${statusBadge('voided', 'Voided')} Voided on ${formatDateTime(incident.voided_at)} by ${esc(incident.voided_by_name)}</p>
      <p class="mt-1">Reason: ${esc(incident.void_reason)}</p>
      <p class="mt-1 text-xs muted">A voided entry stays in the blotter book for the record but is left out of lists, the map and reports.</p></div>` : ''}
    ${idHoldHtml(incident)}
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
        ${updatesHtml(incident)}
        ${luponHtml(incident)}
        ${attachmentsHtml(incident)}
        ${incident.lat !== null ? `<section class="card overflow-hidden" aria-labelledby="m-title"><div class="card-head"><h2 class="card-title" id="m-title">Location</h2><span class="text-xs muted">${incident.lat}, ${incident.lng}</span></div><div id="detail-map" class="h-64"></div></section>` : ''}
        <section class="card" aria-labelledby="h-title">
          <div class="card-head"><h2 class="card-title" id="h-title">History</h2></div>
          <div class="card-body">${historyHtml(incident.history)}</div>
        </section>
      </div>
      <aside class="space-y-6 lg:sticky lg:top-6 lg:self-start" aria-label="Actions">
        <section class="card no-print" aria-labelledby="s-title">
          <div class="card-head"><h2 class="card-title" id="s-title">Case status</h2></div>
          <div class="card-body">${statusPanelHtml(incident)}</div>
        </section>
        ${documentsHtml(incident)}
      </aside>
    </div>`;

  document.getElementById('print-btn').addEventListener('click', () => window.print());
  document.getElementById('void-btn')?.addEventListener('click', () => voidEntry(incident));
  bindStatusForm(incident);
  bindLupon(incident);
  bindDocuments(incident);
  bindUpdates(incident);
  if (window.location.hash === '#updates' && !render.scrolled) {
    render.scrolled = true;
    document.getElementById('updates')?.scrollIntoView({ block: 'start' });
  }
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
