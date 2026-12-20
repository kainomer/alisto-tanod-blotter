// Register or edit a resident (complainant identity record), shared by the Residents pages
// and the blotter form. Resolves to the saved resident, or null when cancelled.
import { api, esc, getPuroks, showFieldErrors, clearFieldErrors, withBusy, toast } from './core.js';

let optionsPromise = null;
export const getResidentOptions = () => (optionsPromise ??= api('/api/residents/options'));

/** Send the ID photo or scan as the raw request body (JPG, PNG, WEBP or PDF, up to 5 MB). */
export async function uploadIdPhoto(residentId, file) {
  if (file.size > 5 * 1024 * 1024) throw new Error('The file is larger than 5 MB.');
  const res = await fetch(`/api/residents/${residentId}/id-photo`, {
    method: 'PUT',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'Upload failed');
  return body.resident;
}

/** Badge for an ID status: verified, unverified or rejected. */
export const idBadge = (status, label) => `<span class="badge badge-${esc(status)}">${esc(label ?? status)}</span>`;

export async function openResidentDialog({ resident = null, prefill = {} } = {}) {
  const [{ id_types: idTypes }, puroks] = await Promise.all([getResidentOptions(), getPuroks()]);
  const r = { is_resident: true, ...prefill, ...(resident ?? {}) };
  const editing = Boolean(resident);
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  dialog.setAttribute('aria-labelledby', 'rd-title');
  const opt = (value, label, current) => `<option value="${esc(value)}" ${String(current ?? '') === String(value) ? 'selected' : ''}>${esc(label)}</option>`;
  dialog.innerHTML = `
    <form class="p-5" novalidate>
      <h2 class="text-lg font-semibold" id="rd-title">${editing ? `Edit ${esc(resident.full_name)}` : 'Register a person'}</h2>
      <p class="mt-1 text-sm muted">${editing ? 'Changing the ID type or number sends the ID back for checking.' : 'Ask for a valid ID. Record its type and number; a photo is optional. The secretary or captain verifies it before the case can go to mediation.'}</p>
      <p class="field-error mt-2" data-form-error hidden tabindex="-1" role="alert"></p>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <div class="sm:col-span-2" data-field-wrap><label class="label required" for="rd-name">Full name</label>
          <input class="input" id="rd-name" name="full_name" maxlength="80" required value="${esc(r.full_name ?? '')}" autocomplete="off"></div>
        <div data-field-wrap><label class="label" for="rd-birth">Birthdate</label>
          <input class="input" id="rd-birth" name="birthdate" type="date" value="${esc(r.birthdate ?? '')}"></div>
        <div data-field-wrap><label class="label" for="rd-sex">Sex</label>
          <select class="input" id="rd-sex" name="sex">${opt('', '-', r.sex)}${opt('M', 'Male', r.sex)}${opt('F', 'Female', r.sex)}</select></div>
        <div class="sm:col-span-2"><label class="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="is_resident" ${r.is_resident ? 'checked' : ''}> Lives in Barangay Bolasi</label>
          <p class="hint" data-nonresident-hint ${r.is_resident ? 'hidden' : ''}>Not from Bolasi: the Lupon may not cover the case if the parties live in another town. It can still be recorded.</p></div>
        <div data-field-wrap data-purok-wrap ${r.is_resident ? '' : 'hidden'}><label class="label required" for="rd-purok">Purok</label>
          <select class="input" id="rd-purok" name="purok_id"><option value="">Choose a purok</option>${puroks.map((p) => opt(p.id, p.name, r.purok_id)).join('')}</select></div>
        <div data-field-wrap><label class="label" for="rd-phone">Mobile no.</label>
          <input class="input" id="rd-phone" name="contact_no" inputmode="tel" placeholder="09XXXXXXXXX" maxlength="13" value="${esc(r.contact_no ?? '')}"></div>
        <div data-field-wrap><label class="label" for="rd-email">Email</label>
          <input class="input" id="rd-email" name="email" type="email" maxlength="120" autocomplete="off" value="${esc(r.email ?? '')}"></div>
        <div class="sm:col-span-2"><label class="inline-flex items-start gap-2 text-sm"><input type="checkbox" class="mt-1" name="notify_ok" ${r.notify_ok ? 'checked' : ''}>
          <span>Agreed to receive updates on their case by text and email. <span class="muted">Ask the person first. Only the status of the case is sent.</span></span></label></div>
        <div class="sm:col-span-2" data-field-wrap><label class="label" for="rd-address">Address</label>
          <input class="input" id="rd-address" name="address" maxlength="160" placeholder="House no., street, purok, barangay, town" value="${esc(r.address ?? '')}"></div>
        <div data-field-wrap><label class="label" for="rd-idtype">Valid ID presented</label>
          <select class="input" id="rd-idtype" name="id_type"><option value="">No ID yet</option>${idTypes.map((t) => opt(t.value, t.label, r.id_type)).join('')}</select></div>
        <div data-field-wrap><label class="label" for="rd-idno">ID number</label>
          <input class="input font-mono" id="rd-idno" name="id_number" maxlength="40" autocomplete="off" value="${esc(r.id_number ?? '')}"></div>
        ${editing ? '' : `<div class="sm:col-span-2" data-field-wrap><label class="label" for="rd-photo">Photo or scan of the ID (optional)</label>
          <input class="input" id="rd-photo" name="id_photo" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment">
          <p class="hint">Only the secretary and captain can open it. JPG, PNG, WEBP or PDF up to 5 MB.</p></div>`}
      </div>
      <div class="mt-6 flex justify-end gap-2">
        <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="submit" class="btn btn-primary" data-save>${editing ? 'Save changes' : 'Register'}</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const residentBox = form.elements.is_resident;
  residentBox.addEventListener('change', () => {
    dialog.querySelector('[data-purok-wrap]').hidden = !residentBox.checked;
    dialog.querySelector('[data-nonresident-hint]').hidden = residentBox.checked;
  });

  return new Promise((resolve) => {
    let result = null;
    dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(form);
      const value = (name) => form.elements[name].value.trim();
      const body = {
        full_name: value('full_name'),
        birthdate: value('birthdate') || null,
        sex: value('sex') || null,
        contact_no: value('contact_no') || null,
        email: value('email') || null,
        notify_ok: form.elements.notify_ok.checked,
        address: value('address') || null,
        is_resident: residentBox.checked,
        purok_id: residentBox.checked && value('purok_id') ? Number(value('purok_id')) : null,
        id_type: value('id_type') || null,
        id_number: value('id_number') || null,
      };
      await withBusy(dialog.querySelector('[data-save]'), 'Saving...', async () => {
        try {
          let saved = (await api(editing ? `/api/residents/${resident.id}` : '/api/residents', { method: editing ? 'PUT' : 'POST', body })).resident;
          const file = form.elements.id_photo?.files?.[0];
          if (file) {
            try {
              saved = await uploadIdPhoto(saved.id, file);
            } catch (err) {
              toast(`Saved, but the ID photo was not uploaded: ${err.message}`, 'error');
            }
          }
          result = saved;
          dialog.close();
        } catch (err) {
          const existing = err.details?.find((d) => d.existing_id)?.existing_id;
          if (existing) {
            showFieldErrors(form, err);
            const use = document.createElement('button');
            use.type = 'button';
            use.className = 'btn btn-secondary btn-sm mt-2';
            use.textContent = 'Use the existing record';
            use.addEventListener('click', () => {
              result = { id: existing, existing: true, full_name: body.full_name };
              dialog.close();
            });
            form.querySelector('[data-form-error]').after(use);
            return;
          }
          showFieldErrors(form, err);
        }
      });
    });
    dialog.showModal();
    form.elements.full_name.focus();
  });
}
