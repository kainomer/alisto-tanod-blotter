// Incident map: pins colored by status, filters, purok hotspots.
import { api, initShell, getMeta, getPuroks, esc, formatDateTime, statusBadge } from '../core.js';
import { BOLASI_BOUNDARY, createMap, statusMarker, purokMarker, STATUS_COLORS } from '../mapkit.js';

const form = document.getElementById('filters');
let layer = null;
let map = null;

function daysAgo(n) {
  return new Date(Date.now() + 8 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
}

async function load() {
  const query = Object.fromEntries(new FormData(form));
  const count = document.getElementById('map-count');
  count.textContent = 'Loading pins...';
  try {
    const { data } = await api('/api/incidents/map', { query });
    layer?.clearLayers();
    for (const i of data) {
      statusMarker(i.lat, i.lng, i.status)
        .bindPopup(
          `<strong>${esc(i.title)}</strong><br><span class="mono-ref">${esc(i.blotter_no)}</span><br>${esc(i.category_label)} · ${esc(i.purok_name)}<br>${formatDateTime(i.incident_at)}<br>${statusBadge(i.status, i.status_label)}<br><a href="/incidents/${i.id}">Open entry</a>`,
        )
        .addTo(layer);
    }
    count.textContent = `${data.length} pinned entr${data.length === 1 ? 'y' : 'ies'}`;
    const byPurok = {};
    for (const i of data) byPurok[i.purok_name] = (byPurok[i.purok_name] ?? 0) + 1;
    document.getElementById('hotspots').innerHTML = Object.entries(byPurok)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, n], idx) => `<li class="flex justify-between"><span>${idx + 1}. ${esc(name)}</span><span class="font-semibold tabular-nums">${n}</span></li>`)
      .join('');
  } catch (err) {
    count.textContent = err.message;
  }
}

await initShell({ active: 'map' });
const [meta, puroks] = await Promise.all([getMeta(), getPuroks()]);
form.category.insertAdjacentHTML('beforeend', meta.categories.map((c) => `<option value="${c.value}">${esc(c.label)}</option>`).join(''));
form.status.insertAdjacentHTML('beforeend', meta.statuses.map((s) => `<option value="${s.value}">${esc(s.label)}</option>`).join(''));
document.getElementById('legend').innerHTML =
  meta.statuses.map((s) => `<li class="flex items-center gap-2"><span class="size-3 rounded-full ring-2 ring-white" style="background:${STATUS_COLORS[s.value]}"></span>${esc(s.label)}</li>`).join('') +
  '<li class="flex items-center gap-2"><span class="size-3 rounded-full bg-amber-400 ring-2 ring-civic-900"></span>Purok center</li>' +
  '<li class="flex items-center gap-2"><span class="w-4 border-t-[3px] border-dashed border-civic-900"></span>Barangay Bolasi boundary (shaded area is outside)</li>';
form.from.value = daysAgo(90);
form.to.value = daysAgo(0);

map = createMap(document.getElementById('map'), { zoom: 16 });
if (map) {
  // Show the whole barangay so it is clear where Bolasi ends.
  map.fitBounds(window.L.latLngBounds(BOLASI_BOUNDARY), { padding: [24, 24] });
  puroks.forEach((p) => purokMarker(p).addTo(map));
  layer = window.L.layerGroup().addTo(map);
  load();
}
form.addEventListener('change', load);
