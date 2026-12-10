// Leaflet helpers shared by the form, the entry page and the incident map.
export const BOLASI_CENTER = [16.1484, 120.423];

export const STATUS_COLORS = {
  filed: '#0284c7',
  under_mediation: '#d97706',
  settled: '#059669',
  endorsed_police: '#e11d48',
  dismissed: '#64748b',
  cfa_issued: '#7c3aed',
};

/**
 * Official boundary of Barangay Bolasi as [lat, lng] corners, from the PSA barangay
 * boundary data (PSGC 015533009, about 1.89 km²) published in the
 * faeldon/philippines-json-maps dataset. OpenStreetMap has no barangay boundary here.
 * The source shape is simplified, so treat the line as approximate (within tens of meters).
 */
export const BOLASI_BOUNDARY = [
  [16.151785, 120.431510],
  [16.157305, 120.420275],
  [16.145665, 120.410795],
  [16.141828, 120.419414],
  [16.144766, 120.425772],
];

/** True when a point is inside the Bolasi boundary (ray casting). */
export function isInsideBolasi(lat, lng) {
  let inside = false;
  for (let i = 0, j = BOLASI_BOUNDARY.length - 1; i < BOLASI_BOUNDARY.length; j = i++) {
    const [yi, xi] = BOLASI_BOUNDARY[i];
    const [yj, xj] = BOLASI_BOUNDARY[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Draw the barangay line and dim everything outside it, so users can tell when a spot is no longer Bolasi. */
function addBoundary(map) {
  const L = window.L;
  const world = [[-90, -180], [-90, 180], [90, 180], [90, -180]];
  L.polygon([world, BOLASI_BOUNDARY], {
    stroke: false, fillColor: '#16263d', fillOpacity: 0.18, interactive: false,
  }).addTo(map);
  L.polygon(BOLASI_BOUNDARY, {
    color: '#16263d', weight: 3, dashArray: '8 6', fill: false, interactive: false,
  }).addTo(map);
}

/** Create a Leaflet map with OpenStreetMap tiles, or return null if Leaflet failed to load. */
export function createMap(element, { center = BOLASI_CENTER, zoom = 15 } = {}) {
  const L = window.L;
  if (!L || !element) {
    if (element) element.innerHTML = '<p class="p-6 text-sm muted">The map could not load. You can still save the entry without a pin.</p>';
    return null;
  }
  const map = L.map(element, { scrollWheelZoom: false }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  addBoundary(map);
  // Leaflet needs a size check when the map starts inside a layout that is still settling.
  setTimeout(() => map.invalidateSize(), 150);
  return map;
}

/** Small colored circle marker for an incident status. */
export function statusMarker(lat, lng, status) {
  return window.L.circleMarker([lat, lng], {
    radius: 8,
    color: '#ffffff',
    weight: 2,
    fillColor: STATUS_COLORS[status] ?? '#334155',
    fillOpacity: 0.95,
  });
}

/** Purok label marker (square, navy). */
export function purokMarker(purok) {
  return window.L.circleMarker([purok.lat, purok.lng], {
    radius: 5,
    color: '#16263d',
    weight: 2,
    fillColor: '#fbbf24',
    fillOpacity: 1,
  }).bindTooltip(purok.name, { direction: 'top' });
}
