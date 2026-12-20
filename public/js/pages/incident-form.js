// New / edit blotter entry form.
import {
  api, initShell, getMeta, getPuroks, esc, formatDateTime, nowPH, toInputDateTime,
  showFieldErrors, clearFieldErrors, withBusy, setFlash, toast, saveDraft, loadDraft, removeDraft, debounce,
} from '../core.js';
import { createMap, isInsideBolasi, purokMarker } from '../mapkit.js';
import { idBadge, openResidentDialog } from '../residentForm.js';

const form = document.getElementById('incident-form');
const partiesBox = document.getElementById('parties');
const template = document.getElementById('party-template');
const saveBtn = document.getElementById('save-btn');
const editMatch = window.location.pathname.match(/^\/incidents\/(\d+)\/edit$/);
const editId = editMatch ? Number(editMatch[1]) : null;
let dirty = false;
let pin = null; // { lat, lng }
let map = null;
let pinMarker = null;

// ---------- Parties ----------
function renumberParties() {
  [...partiesBox.querySelectorAll('.party')].forEach((fieldset, index) => {
    fieldset.querySelector('[data-party-number]').textContent = index + 1;
    fieldset.querySelectorAll('[data-party]').forEach((input) => {
      const name = `parties[${index}].${input.dataset.party}`;
      input.name = name;
      input.id = name;
      input.closest('[data-field-wrap]')?.querySelector('label')?.setAttribute('for', name);
    });
    fieldset.querySelector('[data-remove-party]').hidden = partiesBox.children.length === 1;
  });
}

// ---------- Resident record of each person (every complainant is tracked) ----------
const ID_LABELS = { verified: 'ID verified', unverified: 'ID not yet verified', rejected: 'ID rejected' };

function residentHint(node) {
  const role = node.querySelector('[data-party="party_role"]').value;
  const linked = node.querySelector('[data-party="resident_id"]').value;
  node.querySelector('[data-resident-hint]').textContent = role === 'complainant'
    ? linked
      ? node.dataset.idStatus === 'verified'
        ? 'ID verified. The case can go to mediation when the office is ready.'
        : 'Mediation and hearings wait until this ID is verified by the secretary or captain.'
      : 'Every complainant is tracked. Pick their record, or register them with their valid ID. If you skip this, a record is made from the details above and the ID is checked later.'
    : 'Optional: link the person so the office sees all their entries.';
}

/** Show the chosen record and fill the person's details from it. */
function chooseResident(node, r, { fill = true } = {}) {
  node.querySelector('[data-party="resident_id"]').value = r.id;
  node.querySelector('[data-resident-name]').textContent = r.full_name;
  node.querySelector('[data-resident-meta]').textContent = [r.purok_name, r.age ? `${r.age} yrs` : ''].filter(Boolean).join(' · ');
  const status = r.id_status ?? r.resident_id_status;
  node.dataset.idStatus = status ?? '';
  node.querySelector('[data-resident-badge]').innerHTML = status ? idBadge(status, ID_LABELS[status]) : '';
  node.querySelector('[data-resident-chosen]').hidden = false;
  node.querySelector('[data-resident-search]').hidden = true;
  node.querySelector('[data-resident-results]').innerHTML = '';
  const name = node.querySelector('[data-party="full_name"]');
  name.value = r.full_name;
  name.readOnly = true;
  if (fill) {
    const set = (key, value) => {
      const input = node.querySelector(`[data-party="${key}"]`);
      if (value !== null && value !== undefined && value !== '' && !input.value) {
        input.value = value;
        node._autofilled = [...(node._autofilled ?? []), key];
      }
    };
    set('age', r.age);
    set('sex', r.sex);
    set('address', r.address);
    set('contact_no', r.contact_no);
  }
  residentHint(node);
  dirty = true;
}

function clearResident(node) {
  node.querySelector('[data-party="resident_id"]').value = '';
  node.querySelector('[data-resident-chosen]').hidden = true;
  node.querySelector('[data-resident-search]').hidden = false;
  node.querySelector('[data-party="full_name"]').readOnly = false;
  // Details copied from the previous record belong to that person, not the next one.
  for (const key of node._autofilled ?? []) node.querySelector(`[data-party="${key}"]`).value = '';
  node._autofilled = [];
  node.dataset.idStatus = '';
  residentHint(node);
}

const searchResidents = debounce(async (node, q) => {
  const list = node.querySelector('[data-resident-results]');
  if (q.length < 2) {
    list.innerHTML = '';
    return;
  }
  try {
    const { data } = await api('/api/residents', { query: { q, limit: 6 } });
    node._residents = data;
    list.innerHTML = data.length
      ? data
          .map((r, i) => `<li><button type="button" class="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-sm hover:bg-slate-50 dark:border-night-3 dark:bg-night dark:hover:bg-night-3" data-resident-pick="${i}">
              <span><span class="font-semibold">${esc(r.full_name)}</span> <span class="muted">${esc([r.is_resident ? r.purok_name : 'Not from Bolasi', r.age ? `${r.age} yrs` : ''].filter(Boolean).join(' · '))}</span></span>
              ${idBadge(r.id_status, r.id_status_label)}</button></li>`)
          .join('')
      : '<li class="text-sm muted">No record with that name. Register the person with their ID.</li>';
  } catch (err) {
    list.innerHTML = `<li class="text-sm text-rose-700">${esc(err.message)}</li>`;
  }
}, 250);

function bindResidentBox(node) {
  node.querySelector('[data-resident-q]').addEventListener('input', (e) => searchResidents(node, e.target.value.trim()));
  node.querySelector('[data-resident-results]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-resident-pick]');
    if (btn) chooseResident(node, node._residents[Number(btn.dataset.residentPick)]);
  });
  node.querySelector('[data-resident-clear]').addEventListener('click', () => clearResident(node));
  node.querySelector('[data-party="party_role"]').addEventListener('change', () => residentHint(node));
  node.querySelector('[data-resident-new]').addEventListener('click', async () => {
    const value = (key) => node.querySelector(`[data-party="${key}"]`).value.trim() || undefined;
    const saved = await openResidentDialog({
      prefill: { full_name: value('full_name') ?? node.querySelector('[data-resident-q]').value.trim(), sex: value('sex'), address: value('address'), contact_no: value('contact_no') },
    });
    if (!saved) return;
    if (saved.existing) {
      toast(`${saved.full_name} already has a record. It is now linked.`);
      chooseResident(node, { id: saved.id, full_name: saved.full_name }, { fill: false });
      return;
    }
    toast(`${saved.full_name} registered.`);
    chooseResident(node, saved);
  });
}

function addParty(party = {}) {
  if (partiesBox.children.length >= 10) return toast('A blotter entry can list at most 10 people.', 'error');
  const node = template.content.firstElementChild.cloneNode(true);
  for (const [key, value] of Object.entries(party)) {
    const input = node.querySelector(`[data-party="${key}"]`);
    if (input && value !== null && value !== undefined) input.value = value;
  }
  partiesBox.append(node);
  bindResidentBox(node);
  if (party.resident_id) chooseResident(node, { id: party.resident_id, full_name: party.full_name, resident_id_status: party.resident_id_status }, { fill: false });
  else residentHint(node);
  renumberParties();
  return node;
}

function readParties() {
  return [...partiesBox.querySelectorAll('.party')].map((fieldset) => {
    const party = {};
    fieldset.querySelectorAll('[data-party]').forEach((input) => {
      party[input.dataset.party] = input.value.trim();
    });
    if (party.age !== '') party.age = Number(party.age);
    party.resident_id = party.resident_id ? Number(party.resident_id) : null;
    return party;
  });
}

partiesBox.addEventListener('click', (e) => {
  const remove = e.target.closest('[data-remove-party]');
  if (!remove) return;
  remove.closest('.party').remove();
  renumberParties();
  dirty = true;
});
document.getElementById('add-party').addEventListener('click', () => {
  const roles = readParties().map((p) => p.party_role);
  const node = addParty({ party_role: roles.includes('respondent') ? 'witness' : 'respondent' });
  node?.querySelector('[data-party="full_name"]').focus();
  dirty = true;
});

// ---------- Map pin ----------
function setPin(lat, lng, { pan = true } = {}) {
  pin = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  const outside = !isInsideBolasi(pin.lat, pin.lng);
  const label = document.getElementById('pin-label');
  label.textContent = outside
    ? `Pin at ${pin.lat}, ${pin.lng} — outside Barangay Bolasi. Check the location.`
    : `Pin at ${pin.lat}, ${pin.lng}`;
  label.classList.remove('muted');
  label.classList.toggle('text-red-700', outside);
  label.classList.toggle('font-semibold', outside);
  document.getElementById('clear-pin').hidden = false;
  if (!map) return;
  if (pinMarker) pinMarker.setLatLng([pin.lat, pin.lng]);
  else {
    pinMarker = window.L.marker([pin.lat, pin.lng], { draggable: true, title: 'Incident location' }).addTo(map);
    pinMarker.on('dragend', () => {
      const p = pinMarker.getLatLng();
      setPin(p.lat, p.lng, { pan: false });
    });
  }
  if (pan) map.panTo([pin.lat, pin.lng]);
  dirty = true;
}

function clearPin() {
  pin = null;
  pinMarker?.remove();
  pinMarker = null;
  document.getElementById('pin-label').textContent = 'No pin yet';
  document.getElementById('pin-label').classList.add('muted');
  document.getElementById('pin-label').classList.remove('text-red-700', 'font-semibold');
  document.getElementById('clear-pin').hidden = true;
}
document.getElementById('clear-pin').addEventListener('click', clearPin);

// Nominatim search goes through our server (/api/geo/search), never straight from the browser.
async function searchMap() {
  const q = document.getElementById('geo-q').value.trim();
  const status = document.getElementById('geo-status');
  const list = document.getElementById('geo-results');
  list.innerHTML = '';
  if (q.length < 3) {
    status.textContent = 'Type at least 3 characters.';
    return;
  }
  status.textContent = 'Searching OpenStreetMap...';
  try {
    const { results, source } = await api('/api/geo/search', { query: { q } });
    if (results.length === 0) {
      status.textContent = 'No match inside San Fabian. Tap the map to drop the pin by hand.';
      return;
    }
    status.textContent = `${results.length} match${results.length > 1 ? 'es' : ''}${source === 'cache' ? ' (saved result)' : ''}. Choose one:`;
    list.innerHTML = results
      .map((r, i) => `<li><button type="button" class="w-full rounded-md border border-slate-200 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:border-night-3 dark:hover:bg-night-3" data-result="${i}">${esc(r.name)}</button></li>`)
      .join('');
    list.onclick = (e) => {
      const btn = e.target.closest('[data-result]');
      if (!btn) return;
      const r = results[Number(btn.dataset.result)];
      setPin(r.lat, r.lng);
      map?.setZoom(17);
      if (!form.location_detail.value) form.location_detail.value = r.name.split(',').slice(0, 2).join(',').trim();
      list.innerHTML = '';
      status.textContent = 'Pin placed. Drag it to adjust.';
    };
  } catch (err) {
    status.textContent = err.message;
  }
}
document.getElementById('geo-search').addEventListener('click', searchMap);
document.getElementById('geo-q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    searchMap();
  }
});

// ---------- PSGC address helper ----------
async function initPsgc() {
  const muni = document.getElementById('psgc-muni');
  const brgy = document.getElementById('psgc-brgy');
  const apply = document.getElementById('psgc-apply');
  const status = document.getElementById('psgc-status');
  try {
    const { data, source } = await api('/api/psgc/municipalities');
    muni.innerHTML = `<option value="">Choose a town</option>${data.map((m) => `<option value="${m.code}">${esc(m.name)}</option>`).join('')}`;
    if (source === 'offline-copy') status.textContent = 'PSGC service is offline; using the saved Pangasinan list.';
  } catch (err) {
    muni.innerHTML = '<option value="">Unavailable</option>';
    status.textContent = err.message;
    return;
  }
  muni.addEventListener('change', async () => {
    brgy.disabled = true;
    apply.disabled = true;
    if (!muni.value) return;
    brgy.innerHTML = '<option value="">Loading barangays...</option>';
    try {
      const { data } = await api('/api/psgc/barangays', { query: { municipality: muni.value } });
      brgy.innerHTML = `<option value="">Choose a barangay</option>${data.map((b) => `<option>${esc(b.name)}</option>`).join('')}`;
      brgy.disabled = false;
      status.textContent = '';
    } catch (err) {
      brgy.innerHTML = '<option value="">Unavailable</option>';
      status.textContent = err.message;
    }
  });
  brgy.addEventListener('change', () => {
    apply.disabled = !brgy.value;
  });
  apply.addEventListener('click', () => {
    const fields = partiesBox.querySelectorAll('[data-party="address"]');
    const target = fields[fields.length - 1];
    const town = muni.options[muni.selectedIndex].text;
    target.value = `Brgy. ${brgy.value}, ${town}, Pangasinan`;
    target.focus();
    dirty = true;
  });
  muni.value = '015533000'; // San Fabian
  muni.dispatchEvent(new Event('change'));
}

// ---------- Form ----------
function collect() {
  const value = (name) => form.elements[name].value.trim();
  return {
    category: value('category'),
    title: value('title'),
    narrative: value('narrative'),
    incident_at: value('incident_at'),
    purok_id: value('purok_id') ? Number(value('purok_id')) : '',
    location_detail: value('location_detail'),
    action_taken: value('action_taken'),
    patrol_shift_id: value('patrol_shift_id') ? Number(value('patrol_shift_id')) : null,
    lat: pin?.lat ?? null,
    lng: pin?.lng ?? null,
    parties: readParties(),
  };
}

/** Quick checks for instant feedback. The server repeats every check. */
function localProblems(body) {
  const problems = [];
  if (!body.category) problems.push({ field: 'category', message: 'Choose a category' });
  if (!body.incident_at) problems.push({ field: 'incident_at', message: 'Enter the date and time' });
  else if (body.incident_at.replace('T', ' ') > nowPH()) problems.push({ field: 'incident_at', message: 'The incident cannot be in the future' });
  if (body.title.length < 5) problems.push({ field: 'title', message: 'Title needs at least 5 characters' });
  if (body.narrative.length < 20) problems.push({ field: 'narrative', message: 'Narrative needs at least 20 characters' });
  if (!body.purok_id) problems.push({ field: 'purok_id', message: 'Choose a purok' });
  body.parties.forEach((p, i) => {
    if (p.full_name.length < 2) problems.push({ field: `parties[${i}].full_name`, message: `Person ${i + 1}: enter a name` });
    if (p.contact_no && !/^(09|\+639)\d{9}$/.test(p.contact_no.replace(/[\s-]/g, ''))) {
      problems.push({ field: `parties[${i}].contact_no`, message: `Person ${i + 1}: use 09XXXXXXXXX` });
    }
  });
  if (!body.parties.some((p) => p.party_role === 'complainant')) problems.push({ field: 'parties', message: 'At least one person must be the complainant' });
  return problems;
}

form.addEventListener('input', () => {
  dirty = true;
});
form.narrative.addEventListener('input', () => {
  document.getElementById('narrative-count').textContent = form.narrative.value.length;
});
window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFieldErrors(form);
  const body = collect();
  const problems = localProblems(body);
  if (problems.length) return showFieldErrors(form, { message: 'Please fix the highlighted fields.', details: problems });

  await withBusy(saveBtn, 'Saving...', async () => {
    try {
      const { incident } = await api(editId ? `/api/incidents/${editId}` : '/api/incidents', {
        method: editId ? 'PUT' : 'POST',
        body,
      });
      dirty = false;
      removeDraft(DRAFT_KEY);
      setFlash(editId ? 'Blotter entry updated.' : `Saved as ${incident.blotter_no}.`);
      window.location.href = `/incidents/${incident.id}`;
    } catch (err) {
      if (!navigator.onLine || err.status === 0) {
        // No signal: nothing reached the server. The draft is already on this phone.
        storeDraft();
        document.getElementById('offline-note').hidden = false;
        toast('No signal. The entry is saved on this phone; press Save again when you are back online.', 'error');
        return;
      }
      showFieldErrors(form, err);
    }
  });
});

// ---------- Draft on this phone (new entries only), for patrols with weak signal ----------
const DRAFT_KEY = editId ? `incident-${editId}` : 'incident-new';
function storeDraft() {
  if (editId) return; // edits are short and load from the server again
  saveDraft(DRAFT_KEY, collect());
}
form.addEventListener('input', debounce(storeDraft, 600));
form.addEventListener('change', debounce(storeDraft, 600));
const syncOnline = () => {
  document.getElementById('offline-note').hidden = navigator.onLine;
};
window.addEventListener('online', syncOnline);
window.addEventListener('offline', syncOnline);

function restoreDraft(data) {
  for (const name of ['category', 'title', 'narrative', 'location_detail', 'action_taken', 'incident_at']) {
    if (data[name] !== undefined && data[name] !== null) form.elements[name].value = data[name];
  }
  if (data.purok_id) form.purok_id.value = data.purok_id;
  if (data.patrol_shift_id && form.patrol_shift_id.querySelector(`option[value="${data.patrol_shift_id}"]`)) form.patrol_shift_id.value = data.patrol_shift_id;
  partiesBox.innerHTML = '';
  (data.parties?.length ? data.parties : [{ party_role: 'complainant' }]).forEach((p) => addParty(p));
  if (data.lat !== null && data.lat !== undefined) setPin(data.lat, data.lng);
  document.getElementById('narrative-count').textContent = form.narrative.value.length;
  dirty = true;
}

function offerDraft() {
  const draft = loadDraft(DRAFT_KEY);
  if (!draft || editId) return;
  const minutes = Math.round((Date.now() - draft.saved_at) / 60000);
  const note = document.getElementById('draft-note');
  document.getElementById('draft-text').textContent = `You have an unsaved draft on this phone from ${minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`}${draft.data.title ? `: "${draft.data.title}"` : ''}.`;
  note.hidden = false;
  document.getElementById('draft-restore').addEventListener('click', () => {
    restoreDraft(draft.data);
    note.hidden = true;
  });
  document.getElementById('draft-discard').addEventListener('click', () => {
    removeDraft(DRAFT_KEY);
    note.hidden = true;
  });
}

// ---------- Start ----------
await initShell({ active: 'incidents' });
const [meta, puroks] = await Promise.all([getMeta(), getPuroks()]);
form.category.insertAdjacentHTML('beforeend', meta.categories.map((c) => `<option value="${c.value}">${esc(c.label)}</option>`).join(''));
form.purok_id.insertAdjacentHTML('beforeend', puroks.map((p) => `<option value="${p.id}">${esc(p.name)} · ${esc(p.landmark)}</option>`).join(''));
form.incident_at.max = toInputDateTime(nowPH());

map = createMap(document.getElementById('form-map'), { zoom: 16 });
if (map) {
  puroks.forEach((p) => purokMarker(p).addTo(map));
  map.on('click', (e) => setPin(e.latlng.lat, e.latlng.lng, { pan: false }));
}
form.purok_id.addEventListener('change', () => {
  const purok = puroks.find((p) => p.id === Number(form.purok_id.value));
  if (purok && map && !pin) map.setView([purok.lat, purok.lng], 17);
});

// Patrol shifts from the last 2 days (to link the entry to a patrol).
const since = new Date(Date.now() + 8 * 3600_000 - 2 * 86400_000).toISOString().slice(0, 10);
api('/api/patrols', { query: { from: since, limit: 30 } })
  .then(({ data }) => {
    const options = data
      .filter((s) => s.status === 'ongoing' || s.status === 'completed')
      .map((s) => `<option value="${s.id}">${esc(s.shift_code)} · ${esc(s.leader_name)} · ${formatDateTime(s.starts_at)}</option>`);
    form.patrol_shift_id.insertAdjacentHTML('beforeend', options.join(''));
  })
  .catch(() => {})
  .finally(() => {
    if (editId) loadExisting();
  });

async function loadExisting() {
  document.title = 'Edit blotter entry · Bolasi Tanod Blotter';
  try {
    const { incident } = await api(`/api/incidents/${editId}`);
    if (!incident.permissions.canEdit) {
      setFlash('This entry can no longer be edited.');
      window.location.href = `/incidents/${editId}`;
      return;
    }
    document.getElementById('form-title').textContent = `Edit ${incident.blotter_no}`;
    document.getElementById('crumb').textContent = incident.blotter_no;
    document.getElementById('form-sub').textContent = 'Changes are recorded in the audit trail.';
    document.getElementById('cancel-link').href = `/incidents/${editId}`;
    saveBtn.textContent = 'Save changes';
    for (const name of ['category', 'title', 'narrative', 'location_detail', 'action_taken']) form.elements[name].value = incident[name] ?? '';
    form.incident_at.value = toInputDateTime(incident.incident_at);
    form.purok_id.value = incident.purok_id;
    if (incident.patrol_shift_id) {
      if (!form.patrol_shift_id.querySelector(`option[value="${incident.patrol_shift_id}"]`)) {
        form.patrol_shift_id.insertAdjacentHTML('beforeend', `<option value="${incident.patrol_shift_id}">${esc(incident.patrol_shift_code)}</option>`);
      }
      form.patrol_shift_id.value = incident.patrol_shift_id;
    }
    partiesBox.innerHTML = '';
    incident.parties.forEach((p) => addParty(p));
    if (incident.lat !== null) {
      setPin(incident.lat, incident.lng);
      map?.setZoom(17);
    }
    document.getElementById('narrative-count').textContent = form.narrative.value.length;
    dirty = false;
  } catch (err) {
    showFieldErrors(form, err);
  }
}

if (!editId) {
  form.incident_at.value = toInputDateTime(nowPH());
  const first = addParty({ party_role: 'complainant' });
  // "New entry for this person" from a resident record.
  const residentId = Number(new URLSearchParams(window.location.search).get('resident'));
  if (residentId) {
    api(`/api/residents/${residentId}`)
      .then(({ resident }) => {
        chooseResident(first, resident);
        if (resident.purok_id) form.purok_id.value = resident.purok_id;
        dirty = false;
      })
      .catch(() => {});
  }
  offerDraft();
}
syncOnline();
initPsgc();
