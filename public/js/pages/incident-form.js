// New / edit blotter entry form.
import {
  api, initShell, getMeta, getPuroks, esc, formatDateTime, nowPH, toInputDateTime,
  showFieldErrors, clearFieldErrors, withBusy, setFlash, toast, saveDraft, loadDraft, removeDraft, debounce,
} from '../core.js';
import { createMap, isInsideBolasi, purokMarker } from '../mapkit.js';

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

function addParty(party = {}) {
  if (partiesBox.children.length >= 10) return toast('A blotter entry can list at most 10 people.', 'error');
  const node = template.content.firstElementChild.cloneNode(true);
  for (const [key, value] of Object.entries(party)) {
    const input = node.querySelector(`[data-party="${key}"]`);
    if (input && value !== null && value !== undefined) input.value = value;
  }
  partiesBox.append(node);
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
  addParty({ party_role: 'complainant' });
  offerDraft();
}
syncOnline();
initPsgc();
