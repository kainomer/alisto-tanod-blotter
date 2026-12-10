// Dialog for scheduling or editing a patrol shift (used on the list and detail pages).
import { api, esc, getMeta, getPuroks, showFieldErrors, clearFieldErrors, withBusy } from './core.js';

/**
 * Open the patrol dialog.
 * @param {{ user: object, shift?: object }} options shift = existing patrol to edit
 * @returns {Promise<object|null>} the saved patrol, or null when cancelled
 */
export async function openPatrolDialog({ user, shift = null }) {
  const [meta, puroks, tanodRes] = await Promise.all([getMeta(), getPuroks(), api('/api/users/tanods')]);
  const tanods = tanodRes.data;
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const memberIds = new Set(shift ? shift.members.map((m) => m.id) : user.role === 'tanod' ? [user.id] : []);
  const route = new Set(shift ? shift.route_puroks.map((p) => p.id) : []);

  const dialog = document.createElement('dialog');
  dialog.className = 'modal w-[min(40rem,calc(100vw-2rem))]';
  dialog.setAttribute('aria-labelledby', 'patrol-dialog-title');
  dialog.innerHTML = `
    <form class="max-h-[85vh] overflow-y-auto p-5" novalidate>
      <h2 class="text-lg font-semibold" id="patrol-dialog-title">${shift ? `Edit ${esc(shift.shift_code)}` : 'Schedule a patrol'}</h2>
      <p class="mt-1 text-sm muted">Pick at least two active tanods. A tanod cannot be on two patrols at the same time.</p>
      <p class="field-error mt-3" data-form-error hidden tabindex="-1" role="alert"></p>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <div data-field-wrap><label class="label required" for="pd-date">Date</label><input class="input" id="pd-date" name="shift_date" type="date" required value="${shift?.shift_date ?? today}" min="${today}"></div>
        <div data-field-wrap><label class="label required" for="pd-type">Shift</label>
          <select class="input" id="pd-type" name="shift_type">${meta.shiftTypes
            .map((t) => `<option value="${t.value}" ${t.value === (shift?.shift_type ?? 'night') ? 'selected' : ''}>${esc(t.label)} (${esc(t.window)})</option>`)
            .join('')}</select></div>
        <fieldset class="sm:col-span-2" data-field="member_ids">
          <legend class="label required">Tanods on this patrol</legend>
          <div class="grid max-h-48 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2 dark:border-night-3">${tanods
            .map(
              (t) => `<label class="flex min-h-9 items-center gap-2 rounded px-2 text-sm hover:bg-slate-50 dark:hover:bg-night-3">
                <input type="checkbox" name="member" value="${t.id}" ${memberIds.has(t.id) ? 'checked' : ''} class="size-4 accent-civic-700">
                <span>${esc(t.full_name)} <span class="text-xs muted">${esc(t.badge_no ?? '')}</span></span></label>`,
            )
            .join('')}</div>
        </fieldset>
        <div data-field-wrap><label class="label required" for="pd-leader">Team leader</label><select class="input" id="pd-leader" name="leader_id"></select></div>
        <fieldset class="sm:col-span-2" data-field="route">
          <legend class="label">Route (puroks to cover)</legend>
          <div class="flex flex-wrap gap-2">${puroks
            .map(
              (p) => `<label class="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm has-[:checked]:border-civic-600 has-[:checked]:bg-civic-50 dark:border-night-3 dark:has-[:checked]:bg-civic-950">
                <input type="checkbox" name="route" value="${p.id}" ${route.has(p.id) ? 'checked' : ''} class="accent-civic-700">${esc(p.name)}</label>`,
            )
            .join('')}</div>
        </fieldset>
        <div class="sm:col-span-2" data-field-wrap><label class="label" for="pd-remarks">Remarks</label><input class="input" id="pd-remarks" name="remarks" maxlength="500" value="${esc(shift?.remarks ?? '')}" placeholder="e.g. Fiesta week, extra rounds near the plaza"></div>
      </div>
      <div class="mt-6 flex justify-end gap-2">
        <button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="submit" class="btn btn-primary" data-save>${shift ? 'Save changes' : 'Schedule patrol'}</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const leader = form.leader_id;

  const syncLeader = () => {
    const chosen = [...form.querySelectorAll('input[name="member"]:checked')].map((i) => Number(i.value));
    const current = Number(leader.value) || shift?.leader_id;
    leader.innerHTML = chosen.length
      ? chosen.map((cid) => `<option value="${cid}">${esc(tanods.find((t) => t.id === cid)?.full_name ?? cid)}</option>`).join('')
      : '<option value="">Choose members first</option>';
    if (chosen.includes(current)) leader.value = current;
  };
  form.addEventListener('change', (e) => {
    if (e.target.name === 'member') syncLeader();
  });
  syncLeader();

  return new Promise((resolve) => {
    let saved = null;
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(saved);
    });
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(form);
      const body = {
        shift_date: form.shift_date.value,
        shift_type: form.shift_type.value,
        leader_id: Number(leader.value) || null,
        member_ids: [...form.querySelectorAll('input[name="member"]:checked')].map((i) => Number(i.value)),
        route: [...form.querySelectorAll('input[name="route"]:checked')].map((i) => Number(i.value)),
        remarks: form.remarks.value.trim(),
      };
      if (body.member_ids.length < 2) {
        return showFieldErrors(form, { message: 'Pick at least two tanods (buddy system).', details: [{ field: 'member_ids', message: 'Pick at least two tanods' }] });
      }
      await withBusy(dialog.querySelector('[data-save]'), 'Saving...', async () => {
        try {
          const { patrol } = await api(shift ? `/api/patrols/${shift.id}` : '/api/patrols', { method: shift ? 'PUT' : 'POST', body });
          saved = patrol;
          dialog.close();
        } catch (err) {
          showFieldErrors(form, err);
        }
      });
    });
    dialog.showModal();
  });
}
