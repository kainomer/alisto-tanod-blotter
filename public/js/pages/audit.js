// Audit trail (captain only).
import { api, initShell, esc, formatDateTime, errorState, paginationHtml, loadingRows, emptyState, toast, withBusy } from '../core.js';

async function loadBackups() {
  const box = document.getElementById('backups');
  try {
    const { data } = await api('/api/backups');
    box.innerHTML = data.length
      ? data
          .slice(0, 5)
          .map(
            (b) => `<li class="flex items-center justify-between gap-3 py-2"><span><span class="mono-ref">${esc(b.name)}</span>
              <span class="block text-xs muted">${formatDateTime(b.created_at)} · ${Math.round(b.size / 1024)} KB</span></span>
              <a class="btn btn-secondary btn-sm" href="/api/backups/${encodeURIComponent(b.name)}">Download</a></li>`,
          )
          .join('')
      : '<li class="py-3 muted">No backups yet.</li>';
  } catch (err) {
    box.innerHTML = `<li class="py-3 text-rose-700">${esc(err.message)}</li>`;
  }
}
document.getElementById('backup-now').addEventListener('click', (e) =>
  withBusy(e.currentTarget, 'Backing up...', async () => {
    try {
      const { backup } = await api('/api/backups', { method: 'POST' });
      toast(`Saved ${backup.name}.`);
      loadBackups();
    } catch (err) {
      toast(err.message, 'error');
    }
  }),
);

const results = document.getElementById('results');
const pager = document.getElementById('pager');
const entity = document.getElementById('a-entity');
let page = 1;

const LINKS = { incident: '/incidents/', patrol: '/patrols/', resident: '/residents/' };
const ENTITY_NAMES = { incident: 'Blotter entry', patrol: 'Patrol', user: 'User account', resident: 'Resident', report: 'Report', database: 'Database' };

// Plain words for each recorded action, so the trail reads like a logbook.
const ACTIONS = {
  login: 'Logged in', logout: 'Logged out', logout_others: 'Logged out other devices', password_change: 'Changed password', register: 'Registered an account',
  create: 'Created', update: 'Edited', delete: 'Deleted', void: 'Voided', attach: 'Added a file', 'attachment:remove': 'Removed a file',
  log: 'Added a patrol log entry', backup: 'Backed up the database', download: 'Downloaded',
  'hearing:create': 'Scheduled a hearing', 'kp:conciliation': 'Moved to conciliation', 'kp:extend': 'Extended the 15-day period',
  'resident:create': 'Registered a person', 'resident:update': 'Edited a resident record', 'resident:id_upload': 'Uploaded an ID photo',
  'resident:id_view': 'Viewed an ID photo', 'resident:id_verified': 'Verified an ID', 'resident:id_rejected': 'Rejected an ID',
  'resident:consent_given': 'Recorded consent to updates', 'resident:consent_withdrawn': 'Recorded withdrawn consent',
  'notify:email': 'Sent an email update', 'notify:email_manual': 'Opened an email update in own app', 'notify:sms_manual': 'Sent a text update',
};
function actionLabel(action) {
  if (ACTIONS[action]) return ACTIONS[action];
  const [kind, rest = ''] = action.split(':');
  const words = rest.replace(/_/g, ' ');
  if (kind === 'status') return `Changed the status to ${words}`;
  if (kind === 'hearing') return `Marked a hearing ${words}`;
  if (kind === 'print') return `Printed ${words}`;
  if (kind === 'export') return `Downloaded the report (${rest.toUpperCase()})`;
  return action.replace(/[:_]/g, ' ');
}

function describe(row) {
  const name = ENTITY_NAMES[row.entity] ?? row.entity;
  const target = LINKS[row.entity] && !row.action.startsWith('delete') && row.entity_id
    ? `<a class="hover:underline" href="${LINKS[row.entity]}${row.entity_id}">${esc(name)} #${row.entity_id}</a>`
    : `${esc(name)}${row.entity_id ? ` #${row.entity_id}` : ''}`;
  const extra = row.details?.blotter_no ?? row.details?.shift_code ?? row.details?.username ?? (row.details?.month ? `month ${row.details.month}` : null) ?? row.details?.name ?? row.details?.file ?? "";
  return `<span class="font-semibold">${esc(actionLabel(row.action))}</span>
    <div class="text-xs muted">${target}${extra ? ` · <span class="mono-ref">${esc(extra)}</span>` : ''}</div>`;
}

async function load() {
  results.innerHTML = loadingRows(8);
  try {
    const { data, pagination } = await api('/api/audit', { query: { page, entity: entity.value } });
    results.innerHTML = data.length
      ? `<table class="data-table"><caption class="sr-only">Audit trail</caption>
          <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th></tr></thead>
          <tbody>${data
            .map(
              (r) => `<tr><td class="cell-main whitespace-nowrap text-sm">${formatDateTime(r.created_at)}</td>
                <td data-label="Who">${esc(r.user_name ?? 'System')}<div class="text-xs muted">${esc(r.user_role ?? '')}</div></td>
                <td data-label="What" class="text-sm">${describe(r)}</td></tr>`,
            )
            .join('')}</tbody></table>`
      : emptyState('Nothing recorded yet');
    pager.innerHTML = paginationHtml(pagination);
  } catch (err) {
    errorState(results, err, load);
  }
}

pager.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-page]');
  if (!btn) return;
  page = Number(btn.dataset.page);
  load();
});
entity.addEventListener('change', () => {
  page = 1;
  load();
});

await initShell({ active: 'audit' });
loadBackups();
load();
