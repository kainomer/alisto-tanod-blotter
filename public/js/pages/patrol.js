// Patrol shift details: members, route, start/complete/cancel, time-stamped log entries.
import {
  capitalize, api, initShell, esc, statusBadge, formatDate, formatDateTime, formatTime, getMeta, getPuroks, nowPH, toInputDateTime,
  confirmDialog, toast, setFlash, errorState, showFieldErrors, clearFieldErrors, withBusy, emptyState,
} from '../core.js';
import { openPatrolDialog } from '../patrolForm.js';

const root = document.getElementById('patrol-root');
const id = Number(window.location.pathname.split('/')[2]);
let user;

const ACTION_LABELS = { ongoing: 'Start patrol', completed: 'Complete patrol', cancelled: 'Cancel patrol' };
const ENTRY_STYLE = {
  routine: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  observation: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  incident: 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  assistance: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
};

function entriesHtml(patrol) {
  if (patrol.entries.length === 0) {
    return emptyState('No log entries yet', patrol.status === 'scheduled' ? 'Start the patrol to begin logging rounds.' : 'Rounds and observations will appear here.');
  }
  return `<ol class="relative ml-6 mr-4 space-y-5 border-l border-slate-200 py-5 pl-5 sm:mr-5 dark:border-night-3">${patrol.entries
    .map(
      (e) => `<li class="relative">
        <span class="timeline-dot"></span>
        <div class="flex flex-wrap items-center gap-2">
          <time class="text-sm font-semibold tabular-nums" datetime="${e.logged_at.replace(' ', 'T')}">${formatTime(e.logged_at)}</time>
          <span class="rounded px-2 py-0.5 text-xs font-semibold ${ENTRY_STYLE[e.entry_type]}">${esc(e.entry_label)}</span>
          <span class="text-xs muted">${esc(e.purok_name)} · ${esc(e.logged_by_name)}</span>
          ${patrol.permissions.canDelete || (e.logged_by === user.id && patrol.status === 'ongoing') ? `<button type="button" class="ml-auto text-xs font-medium text-slate-400 hover:text-rose-700 hover:underline dark:hover:text-rose-400" data-delete-entry="${e.id}">Remove</button>` : ''}
        </div>
        <p class="mt-1 text-sm">${esc(e.observation)}</p>
        ${e.incident_id ? `<a class="mt-1 inline-block text-xs font-semibold text-civic-700 hover:underline dark:text-civic-300" href="/incidents/${e.incident_id}">Blotter ${esc(e.blotter_no)}</a>` : ''}
      </li>`,
    )
    .join('')}</ol>`;
}

async function entryFormHtml(patrol) {
  if (!patrol.permissions.canLog) return '';
  const [meta, puroks] = await Promise.all([getMeta(), getPuroks()]);
  const routeIds = new Set(patrol.route_puroks.map((p) => p.id));
  const sorted = [...puroks].sort((a, b) => Number(routeIds.has(b.id)) - Number(routeIds.has(a.id)));
  const now = nowPH();
  const defaultTime = now > patrol.ends_at ? patrol.ends_at : now;
  return `<section class="card no-print" aria-labelledby="add-title">
    <div class="card-head"><h2 class="card-title" id="add-title">Add to the patrol log</h2></div>
    <form id="entry-form" class="card-body grid gap-3 sm:grid-cols-2" novalidate>
      <p class="field-error sm:col-span-2" data-form-error hidden tabindex="-1" role="alert"></p>
      <div data-field-wrap><label class="label required" for="e-time">Time</label><input class="input" id="e-time" name="logged_at" type="datetime-local" value="${toInputDateTime(defaultTime)}"></div>
      <div data-field-wrap><label class="label required" for="e-type">Type</label><select class="input" id="e-type" name="entry_type">${meta.entryTypes.map((t) => `<option value="${t.value}">${esc(t.label)}</option>`).join('')}</select></div>
      <div class="sm:col-span-2" data-field-wrap><label class="label required" for="e-purok">Purok</label><select class="input" id="e-purok" name="purok_id">${sorted
        .map((p) => `<option value="${p.id}">${esc(p.name)}${routeIds.has(p.id) ? ' (on route)' : ''}</option>`)
        .join('')}</select></div>
      <div class="sm:col-span-2" data-field-wrap><label class="label required" for="e-obs">What you saw or did</label><textarea class="input min-h-20" id="e-obs" name="observation" maxlength="1000" placeholder="e.g. Checked the waiting shed and school gate. All clear."></textarea></div>
      <div class="sm:col-span-2 flex justify-end"><button class="btn btn-primary" type="submit" id="entry-btn">Add log entry</button></div>
    </form>
  </section>`;
}

async function render(patrol) {
  const p = patrol.permissions;
  document.title = `${patrol.shift_code} · Bolasi Tanod Blotter`;
  document.getElementById('crumb').textContent = patrol.shift_code;
  root.setAttribute('aria-busy', 'false');
  const actions = p.nextStatuses
    .map((s) => `<button type="button" class="btn ${s === 'cancelled' ? 'btn-secondary' : 'btn-primary'}" data-status="${s}">${ACTION_LABELS[s]}</button>`)
    .join('');
  root.innerHTML = `
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p class="mono-ref">${esc(patrol.shift_code)}</p>
        <h1 class="page-title mt-1">${esc(patrol.shift_label)}, ${formatDate(patrol.shift_date)}</h1>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-sm muted">${statusBadge(patrol.status, capitalize(patrol.status))}<span>${esc(patrol.shift_window)}</span></div>
      </div>
      <div class="no-print flex flex-wrap gap-2">
        ${p.canDelete ? '<button type="button" class="btn btn-ghost text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40" id="delete-btn">Delete shift</button>' : ''}
        ${p.canEdit ? '<button type="button" class="btn btn-secondary" id="edit-btn">Edit</button>' : ''}
        ${actions}
      </div>
    </div>
    <div class="mt-6 grid gap-6 lg:grid-cols-3">
      <div class="space-y-6 lg:col-span-2">
        <div id="entry-form-slot"></div>
        <section class="card" aria-labelledby="log-title">
          <div class="card-head"><h2 class="card-title" id="log-title">Patrol log (${patrol.entries.length})</h2></div>
          ${entriesHtml(patrol)}
        </section>
      </div>
      <div class="space-y-6">
        <section class="card" aria-labelledby="team-title">
          <div class="card-head"><h2 class="card-title" id="team-title">Team</h2></div>
          <ul class="divide-y divide-slate-100 dark:divide-night-3">${patrol.members
            .map((m) => `<li class="flex items-center justify-between gap-2 px-4 py-2.5 text-sm sm:px-5"><span>${esc(m.full_name)}${m.id === patrol.leader_id ? ' <span class="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">Leader</span>' : ''}</span><span class="text-xs muted">${esc(m.badge_no ?? '')}</span></li>`)
            .join('')}</ul>
        </section>
        <section class="card" aria-labelledby="info-title">
          <div class="card-head"><h2 class="card-title" id="info-title">Shift details</h2></div>
          <dl class="card-body space-y-3 text-sm">
            <div><dt class="muted">Scheduled</dt><dd class="font-semibold">${formatDateTime(patrol.starts_at)} to ${formatDateTime(patrol.ends_at)}</dd></div>
            ${patrol.started_at ? `<div><dt class="muted">Started</dt><dd class="font-semibold">${formatDateTime(patrol.started_at)}</dd></div>` : ''}
            ${patrol.ended_at ? `<div><dt class="muted">Ended</dt><dd class="font-semibold">${formatDateTime(patrol.ended_at)}</dd></div>` : ''}
            <div><dt class="muted">Route</dt><dd>${patrol.route_puroks.length ? patrol.route_puroks.map((r) => esc(r.name)).join(', ') : 'Not set'}</dd></div>
            <div><dt class="muted">Scheduled by</dt><dd>${esc(patrol.created_by_name)}</dd></div>
            ${patrol.remarks ? `<div><dt class="muted">Remarks</dt><dd>${esc(patrol.remarks)}</dd></div>` : ''}
          </dl>
        </section>
      </div>
    </div>`;

  document.getElementById('entry-form-slot').innerHTML = await entryFormHtml(patrol);
  bind(patrol);
}

function bind(patrol) {
  root.querySelectorAll('[data-status]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const status = btn.dataset.status;
      if (status !== 'ongoing') {
        const ok = await confirmDialog({
          title: `${ACTION_LABELS[status]}?`,
          message: status === 'completed' ? 'The end time is recorded now. Members can no longer add log entries.' : 'The patrol will be marked as cancelled.',
          confirmLabel: ACTION_LABELS[status],
          danger: status === 'cancelled',
        });
        if (!ok) return;
      }
      await withBusy(btn, 'Updating...', async () => {
        try {
          const { patrol: updated } = await api(`/api/patrols/${patrol.id}/status`, { method: 'PATCH', body: { status } });
          toast(`Patrol is now ${updated.status}.`);
          await render(updated);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }),
  );

  document.getElementById('edit-btn')?.addEventListener('click', async () => {
    const updated = await openPatrolDialog({ user, shift: patrol });
    if (updated) {
      toast('Patrol updated.');
      await render(updated);
    }
  });

  document.getElementById('delete-btn')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: `Delete ${patrol.shift_code}?`, message: 'The shift and its log entries will be removed. Blotter entries linked to it are kept.', confirmLabel: 'Delete patrol', danger: true });
    if (!ok) return;
    try {
      await api(`/api/patrols/${patrol.id}`, { method: 'DELETE' });
      setFlash(`${patrol.shift_code} was deleted.`);
      window.location.href = '/patrols';
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  root.querySelectorAll('[data-delete-entry]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Remove this log entry?', message: 'The removal is recorded in the audit trail.', confirmLabel: 'Remove', danger: true });
      if (!ok) return;
      try {
        await api(`/api/patrols/${patrol.id}/entries/${btn.dataset.deleteEntry}`, { method: 'DELETE' });
        toast('Log entry removed.');
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    }),
  );

  const form = document.getElementById('entry-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFieldErrors(form);
    const body = {
      logged_at: form.logged_at.value,
      entry_type: form.entry_type.value,
      purok_id: Number(form.purok_id.value),
      observation: form.observation.value.trim(),
    };
    if (body.observation.length < 5) {
      return showFieldErrors(form, { message: 'Describe what you saw or did.', details: [{ field: 'observation', message: 'At least 5 characters' }] });
    }
    await withBusy(document.getElementById('entry-btn'), 'Adding...', async () => {
      try {
        await api(`/api/patrols/${patrol.id}/entries`, { method: 'POST', body });
        toast('Log entry added.');
        load();
      } catch (err) {
        showFieldErrors(form, err);
      }
    });
  });
}

async function load() {
  try {
    const { patrol } = await api(`/api/patrols/${id}`);
    await render(patrol);
  } catch (err) {
    root.setAttribute('aria-busy', 'false');
    if (err.status === 404) root.innerHTML = '<h1 class="page-title">Patrol not found</h1><a class="btn btn-secondary mt-4" href="/patrols">Back to the patrol log</a>';
    else errorState(root, err, load);
  }
}

user = await initShell({ active: 'patrols' });
load();
