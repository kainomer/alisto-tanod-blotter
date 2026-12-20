// Shared browser helpers: API calls, page shell (sidebar + top bar), formatting,
// toasts, dialogs and form error display. Every page script imports from here.

// ---------- API ----------
export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/**
 * Call our own REST API. Sends and receives JSON, throws ApiError with the
 * server's friendly message. A 401 sends the user back to the login page.
 */
export async function api(path, { method = 'GET', body, query, redirectOn401 = true } = {}) {
  const url = new URL(path, window.location.origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
    }
  }
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your internet connection and try again.', 0);
  }
  if (response.status === 401 && redirectOn401) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    throw new ApiError('Session expired', 401);
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || `Request failed (${response.status})`, response.status, data.details);
  return data;
}

let metaPromise;
export const getMeta = () => (metaPromise ??= api('/api/meta'));
let puroksPromise;
export const getPuroks = () => (puroksPromise ??= api('/api/puroks').then((r) => r.data));

// ---------- Escaping and formatting ----------
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape text before putting it into HTML (prevents stored XSS from blotter text). */
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(value) {
  if (!value) return '';
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

export function formatTime(value) {
  if (!value || value.length < 16) return '';
  let h = Number(value.slice(11, 13));
  const min = value.slice(14, 16);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${min} ${suffix}`;
}

export const formatDateTime = (value) => (value ? `${formatDate(value)}, ${formatTime(value)}` : '');

/** 'YYYY-MM-DD HH:MM' in Philippine time, for default form values. */
export function nowPH() {
  const d = new Date(Date.now() + 8 * 3600_000);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}
export const toInputDateTime = (value) => (value ? value.replace(' ', 'T').slice(0, 16) : '');

export const statusBadge = (status, label) => `<span class="badge badge-${esc(status)}">${esc(label ?? status.replaceAll('_', ' '))}</span>`;

export function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

export function debounce(fn, wait = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

// ---------- Icons (simple 24px outline paths) ----------
const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  book: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5zM4 19.5V21.5M8 6h8M8 10h6',
  plus: 'M12 5v14M5 12h14',
  shield: 'M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z M9 12l2 2 4-4',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  users: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M22 19v-1a4 4 0 0 0-3-3.9M16 3.1a3.5 3.5 0 0 1 0 6.8',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  layers: 'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 18l10 5 10-5',
  compare: 'M12 3v18M4 7h5v10H4zM15 7h5v10h-5z',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6 6 18',
  doc: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  clipboard: 'M9 3h6v3H9zM9 4.5H6V21h12V4.5h-3M9 14l2 2 4-4',
  hourglass: 'M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9',
  check: 'M5 12.5 10 17.5 19 7',
  mail: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm0 1 9 6 9-6',
  idcard: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4M5.5 16a3.5 3.5 0 0 1 7 0M15 9h3M15 13h3',
  police: 'M4 21v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1M12 12a4 4 0 0 0 4-4V7H8v1a4 4 0 0 0 4 4M7 7l5-3 5 3',
  chevron: 'm9 6 6 6-6 6',
  sun: 'M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
  key: 'M14.5 9.5a4.5 4.5 0 1 1-1.3-3.2 4.5 4.5 0 0 1 1.3 3.2zM13.2 12.8 21 20.6M17.5 17l2-2M19.5 19l1.5-1.5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  scale: 'M12 3v18M7 21h10M5 7h14M5 7l-3 7a3.5 3.5 0 0 0 6 0zM19 7l-3 7a3.5 3.5 0 0 0 6 0z',
  paperclip: 'M20 11.5 12.5 19a5 5 0 0 1-7-7L13 4.5a3.3 3.3 0 0 1 4.7 4.7L10.2 16.7a1.7 1.7 0 0 1-2.4-2.4l7-7',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z',
};

// ---------- ALISTO brand ----------

/** Brand images cropped from the ALISTO design (public/img/alisto). */
export const BRAND = {
  logo: '/img/alisto/logo.png',
  wordmark: '/img/alisto/wordmark.png',
  sidebar: '/img/alisto/sidebar-brand.png',
  shieldClean: '/img/alisto/logo-clean.png',
  wordmarkLight: '/img/alisto/wordmark-light.png',
};

/** Brand block for light surfaces: shield logo and the ALISTO wordmark image. */
export function brandBlock({ size = 'md' } = {}) {
  const logo = size === 'sm' ? 'h-9' : 'h-14';
  const word = size === 'sm' ? 'h-7' : 'h-12';
  return `<span class="flex items-center gap-2.5">
    <img src="${BRAND.logo}" alt="" class="${logo} w-auto">
    <img src="${BRAND.wordmark}" alt="ALISTO" class="${word} w-auto dark:brightness-0 dark:invert">
  </span>`;
}
export const icon = (name, cls = 'nav-icon') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] ?? ''}"/></svg>`;

// ---------- Page shell ----------
const ROLE_LABELS = { tanod: 'Barangay Tanod', secretary: 'Barangay Secretary', captain: 'Barangay Captain' };

function navItems(user) {
  const items = [
    { href: '/dashboard', key: 'dashboard', label: 'Dashboard', icon: 'home' },
    { href: '/incidents', key: 'incidents', label: 'Incident blotter', icon: 'book' },
    { href: '/patrols', key: 'patrols', label: 'Patrol log', icon: 'shield' },
    { href: '/map', key: 'map', label: 'Incident map', icon: 'map' },
    { href: '/reports', key: 'reports', label: 'Monthly reports', icon: 'chart' },
  ];
  items.push({ href: '/residents', key: 'residents', label: 'Residents and IDs', icon: 'idcard' });
  if (user.role !== 'tanod') items.push({ href: '/people', key: 'people', label: 'Person records', icon: 'search' });
  if (user.role !== 'tanod') items.push({ href: '/emails', key: 'emails', label: 'Emails sent', icon: 'mail' });
  if (user.role === 'captain') {
    items.push({ href: '/users', key: 'users', label: 'Users and approvals', icon: 'users' });
    items.push({ href: '/audit', key: 'audit', label: 'Audit trail', icon: 'list' });
  }
  return items;
}

function sidebarHtml(user, active) {
  const links = navItems(user)
    .map((i) => `<a class="nav-link" href="${i.href}" ${i.key === active ? 'aria-current="page"' : ''}>${icon(i.icon)}<span>${i.label}</span></a>`)
    .join('');
  const initials = user.full_name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return `
    <div class="relative flex min-h-full flex-col">
      <a href="/dashboard" class="flex flex-col items-center px-4 pb-10 pt-4" aria-label="ALISTO dashboard">
        <span class="alisto-shield no-shine" aria-hidden="true"><img src="${BRAND.shieldClean}" alt="" class="h-14 w-auto"></span>
        <span class="alisto-wordmark no-shine mt-2.5 w-40"><img src="${BRAND.wordmarkLight}" alt="ALISTO, Barangay Safety and Incident Management System" class="block w-full"></span>
      </a>
      <a href="/incidents/new" class="btn btn-accent mx-4 mb-3 rounded-xl">${icon('plus', 'size-4')}New blotter entry</a>
      <nav class="relative z-10 space-y-1 px-3" aria-label="Main">${links}</nav>
      <div class="relative z-10 space-y-1 px-3 py-3">
        <a class="nav-link" href="/architecture" ${active === 'architecture' ? 'aria-current="page"' : ''}>${icon('layers')}<span>System architecture</span></a>
        <a class="nav-link" href="/compare" ${active === 'compare' ? 'aria-current="page"' : ''}>${icon('compare')}<span>AI slop vs. engineered</span></a>
      </div>
      <div class="relative mt-auto pt-20">
        <img src="/img/alisto/sidebar-footer.png" alt="" class="pointer-events-none absolute inset-x-0 bottom-[6.25rem] w-full">
        <div class="relative px-4 pb-5">
          <a href="/account" class="-m-1.5 flex items-center gap-3 rounded-xl p-1.5 hover:bg-white/10" title="My account and password" ${active === 'account' ? 'aria-current="page"' : ''}>
            <span class="grid size-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-warm to-amber-200 text-base font-extrabold text-civic-900 shadow-[0_4px_12px_-4px_rgb(0_0_0/0.6)] ring-2 ring-white/90">${esc(initials)}</span>
            <span class="min-w-0 flex-1 leading-tight">
              <span class="block truncate text-sm font-bold text-white">${esc(user.full_name)}</span>
              <span class="block truncate text-xs text-civic-100/80">${ROLE_LABELS[user.role]}${user.badge_no ? ` · ${esc(user.badge_no)}` : ''}</span>
            </span>
            ${icon('key', 'size-4 shrink-0 text-civic-100/70')}
          </a>
          <div class="mt-4 flex items-center gap-2">
            <button type="button" data-logout class="sidebar-btn flex-1">${icon('logout', 'size-4')}Log Out</button>
            <button type="button" data-theme-toggle class="sidebar-btn size-10 shrink-0" aria-label="Switch to dark mode" title="Switch to dark mode">${icon('moon', 'size-4 theme-moon')}${icon('sun', 'size-4 theme-sun')}</button>
          </div>
        </div>
      </div>
    </div>`;
}

/**
 * Slide the gold "current page" pill from the link that was clicked on the last page.
 * The clicked link's position is kept in sessionStorage across the page load.
 */
function slideActivePill(sidebar) {
  const KEY = 'alisto-pill-from';
  const from = Number(sessionStorage.getItem(KEY));
  sessionStorage.removeItem(KEY);
  const current = sidebar.querySelector('.nav-link[aria-current="page"]');
  if (current && from && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const delta = from - current.getBoundingClientRect().top;
    if (Math.abs(delta) > 2) {
      current.style.setProperty('--pill-from', `${Math.round(delta)}px`);
      current.classList.add('pill-slide');
      current.addEventListener('animationend', () => current.classList.remove('pill-slide'), { once: true });
    }
  }
  sidebar.querySelectorAll('.nav-link').forEach((link) =>
    link.addEventListener('click', () => {
      const pill = sidebar.querySelector('.nav-link[aria-current="page"]');
      if (pill && pill !== link) sessionStorage.setItem(KEY, String(pill.getBoundingClientRect().top));
    }),
  );
}

/**
 * Render the sidebar and mobile top bar, and return the logged-in user.
 * @param {{ active: string }} options
 */
export async function initShell({ active }) {
  const { user } = await api('/api/auth/me');
  const sidebar = document.getElementById('sidebar');
  const topbar = document.getElementById('topbar');
  sidebar.innerHTML = sidebarHtml(user, active);
  slideActivePill(sidebar);
  topbar.innerHTML = `
    <button type="button" class="btn-ghost btn -ml-2 px-2" data-menu-open aria-label="Open menu" aria-controls="sidebar" aria-expanded="false">${icon('menu', 'size-6')}</button>
    <a href="/dashboard" aria-label="ALISTO dashboard">${brandBlock({ size: 'sm' })}</a>
    <span class="flex items-center gap-1.5">
      <button type="button" data-theme-toggle class="btn-ghost btn px-2" aria-label="Switch to dark mode">${icon('moon', 'size-5 theme-moon')}${icon('sun', 'size-5 theme-sun')}</button>
      <a href="/incidents/new" class="btn btn-primary btn-sm" aria-label="New blotter entry">${icon('plus', 'size-4')}<span class="hidden sm:inline">New</span></a>
    </span>`;

  const backdrop = document.getElementById('nav-backdrop');
  const openBtn = topbar.querySelector('[data-menu-open]');
  const setOpen = (open) => {
    sidebar.classList.toggle('-translate-x-full', !open);
    backdrop.hidden = !open;
    openBtn.setAttribute('aria-expanded', String(open));
    if (open) sidebar.querySelector('a')?.focus();
  };
  openBtn.addEventListener('click', () => setOpen(true));
  backdrop.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !backdrop.hidden) setOpen(false);
  });
  const themeBtns = document.querySelectorAll('[data-theme-toggle]');
  const syncThemeBtns = () => {
    const label = window.alistoTheme?.isDark() ? 'Switch to light mode' : 'Switch to dark mode';
    themeBtns.forEach((b) => {
      b.setAttribute('aria-label', label);
      b.title = label;
    });
  };
  themeBtns.forEach((b) => b.addEventListener('click', () => window.alistoTheme?.toggle()));
  window.addEventListener('themechange', syncThemeBtns);
  syncThemeBtns();

  sidebar.querySelector('[data-logout]').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST', redirectOn401: false }).catch(() => {});
    clearDrafts();
    window.location.href = '/login';
  });

  if (new URLSearchParams(window.location.search).get('denied')) {
    toast('That page is only for the barangay captain.', 'error');
  }
  const flash = sessionStorage.getItem('flash');
  if (flash) {
    sessionStorage.removeItem('flash');
    toast(flash, 'success');
  }
  return user;
}

// ---------- Form drafts (kept in this browser while the signal is weak) ----------
const DRAFT_PREFIX = 'alisto-draft:';
export const saveDraft = (key, data) => {
  try {
    localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify({ saved_at: Date.now(), data }));
  } catch {
    /* storage full or blocked: drafts are a convenience only */
  }
};
export function loadDraft(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_PREFIX + key) ?? 'null');
    // Drafts hold personal details, so they are dropped after 3 days.
    if (raw && Date.now() - raw.saved_at < 3 * 864e5) return raw;
  } catch {
    /* ignore a broken draft */
  }
  localStorage.removeItem(DRAFT_PREFIX + key);
  return null;
}
export const removeDraft = (key) => localStorage.removeItem(DRAFT_PREFIX + key);
/** Logging out removes every draft, so the next person on a shared phone cannot see them. */
export function clearDrafts() {
  Object.keys(localStorage).filter((k) => k.startsWith(DRAFT_PREFIX)).forEach((k) => localStorage.removeItem(k));
}

// ---------- Feedback ----------
/** Show a success message on the next page (after a redirect). */
export function setFlash(message) {
  sessionStorage.setItem('flash', message);
}

export function toast(message, type = 'success') {
  let region = document.getElementById('toasts');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toasts';
    region.className = 'pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:right-6 sm:left-auto sm:items-end';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
  }
  const item = document.createElement('div');
  item.className = `toast toast-${type}`;
  item.textContent = message;
  region.append(item);
  setTimeout(() => item.remove(), type === 'error' ? 6000 : 3500);
}

/** Skeleton rows while data loads. */
export function loadingRows(count = 5) {
  return `<div class="px-4">${Array.from({ length: count }, () => '<div class="skeleton my-3 h-10 w-full"></div>').join('')}</div>`;
}

export function emptyState(title, text = '', actionHtml = '') {
  return `<div class="px-6 py-12 text-center">
    <p class="font-semibold text-slate-800 dark:text-slate-200">${esc(title)}</p>
    ${text ? `<p class="mx-auto mt-1 max-w-sm text-sm muted">${esc(text)}</p>` : ''}
    ${actionHtml ? `<div class="mt-4">${actionHtml}</div>` : ''}
  </div>`;
}

export function errorState(container, err, retry) {
  container.innerHTML = `<div class="px-6 py-10 text-center" role="alert">
    <p class="font-semibold text-rose-700 dark:text-rose-400">Could not load this section</p>
    <p class="mt-1 text-sm muted">${esc(err.message)}</p>
    ${retry ? '<button type="button" class="btn btn-secondary btn-sm mt-4" data-retry>Try again</button>' : ''}
  </div>`;
  container.querySelector('[data-retry]')?.addEventListener('click', retry);
}

/** Confirm with a real dialog element (no window.confirm). Resolves true/false. */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal';
    dialog.innerHTML = `
      <form method="dialog" class="p-5">
        <h2 class="text-lg font-semibold">${esc(title)}</h2>
        <p class="mt-2 text-sm muted">${esc(message)}</p>
        <div class="mt-6 flex justify-end gap-2">
          <button value="cancel" class="btn btn-secondary">Cancel</button>
          <button value="ok" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(confirmLabel)}</button>
        </div>
      </form>`;
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok');
      dialog.remove();
    });
    dialog.showModal();
  });
}

// ---------- Form helpers ----------
/**
 * A dialog with a few fields. Resolves to the values ({ name: value }) or null when cancelled.
 * fields: [{ name, label, type: 'text' | 'email' | 'textarea' | 'datetime-local' | 'select' | 'checkbox', required, min, value, options, hint }]
 * A checkbox gives true or false.
 */
export function formDialog({ title, message = '', fields, confirmLabel = 'Save', danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal';
    const fieldHtml = (f, i) => {
      const idAttr = `fd-${f.name}-${i}`;
      if (f.type === 'checkbox') {
        return `<label class="flex items-start gap-2 text-sm" for="${idAttr}"><input id="${idAttr}" name="${esc(f.name)}" type="checkbox" class="mt-0.5 size-4" ${f.value ? 'checked' : ''}><span>${esc(f.label)}</span></label>`;
      }
      const common = `id="${idAttr}" name="${esc(f.name)}" class="input${f.type === 'textarea' ? ' min-h-24' : ''}" ${f.required ? 'required' : ''} ${f.min ? `minlength="${f.min}"` : ''}`;
      const control =
        f.type === 'textarea'
          ? `<textarea ${common}>${esc(f.value ?? '')}</textarea>`
          : f.type === 'select'
            ? `<select ${common}>${f.options.map((o) => `<option value="${esc(o.value)}" ${o.value === f.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
            : `<input ${common} type="${f.type ?? 'text'}" value="${esc(f.value ?? '')}">`;
      return `<div><label class="label ${f.required ? 'required' : ''}" for="${idAttr}">${esc(f.label)}</label>${control}${f.hint ? `<p class="mt-1 text-xs muted">${esc(f.hint)}</p>` : ''}</div>`;
    };
    dialog.innerHTML = `
      <form method="dialog" class="p-5" novalidate>
        <h2 class="text-lg font-semibold">${esc(title)}</h2>
        ${message ? `<p class="mt-2 text-sm muted">${esc(message)}</p>` : ''}
        <div class="mt-4 space-y-4">${fields.map(fieldHtml).join('')}</div>
        <p class="field-error mt-3" data-form-error hidden role="alert"></p>
        <div class="mt-6 flex justify-end gap-2">
          <button value="cancel" formnovalidate class="btn btn-secondary">Cancel</button>
          <button value="ok" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(confirmLabel)}</button>
        </div>
      </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    form.addEventListener('submit', (e) => {
      if (e.submitter?.value !== 'ok') return;
      const bad = fields.find((f) => {
        if (f.type === 'checkbox') return false;
        const v = form.elements[f.name].value.trim();
        return (f.required && !v) || (f.min && v.length < f.min) || (f.type === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
      });
      if (bad) {
        e.preventDefault();
        const err = form.querySelector('[data-form-error]');
        err.hidden = false;
        const v = form.elements[bad.name].value.trim();
        err.textContent = bad.type === 'email' && v ? `${bad.label}: write a valid email, like juan@gmail.com.` : bad.min ? `${bad.label}: write at least ${bad.min} characters.` : `${bad.label} is required.`;
        form.elements[bad.name].focus();
      }
    });
    dialog.addEventListener('close', () => {
      const values = dialog.returnValue === 'ok'
        ? Object.fromEntries(fields.map((f) => [f.name, f.type === 'checkbox' ? form.elements[f.name].checked : form.elements[f.name].value.trim()]))
        : null;
      resolve(values);
      dialog.remove();
    });
    dialog.showModal();
  });
}

export function clearFieldErrors(form) {
  form.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
  form.querySelectorAll('.field-error[data-generated]').forEach((el) => el.remove());
  const summary = form.querySelector('[data-form-error]');
  if (summary) {
    summary.hidden = true;
    summary.textContent = '';
  }
}

/** Show the API's field errors next to the matching inputs, plus a summary at the top. */
export function showFieldErrors(form, err) {
  clearFieldErrors(form);
  const summary = form.querySelector('[data-form-error]');
  if (summary) {
    summary.hidden = false;
    summary.textContent = err.message;
  }
  let firstInvalid = null;
  for (const detail of err.details ?? []) {
    const input = form.querySelector(`[name="${CSS.escape(detail.field)}"]`) ?? form.querySelector(`[data-field="${CSS.escape(detail.field)}"]`);
    if (!input) continue;
    input.setAttribute('aria-invalid', 'true');
    const message = document.createElement('p');
    message.className = 'field-error';
    message.dataset.generated = '';
    message.textContent = detail.message;
    (input.closest('[data-field-wrap]') ?? input.parentElement).append(message);
    firstInvalid ??= input;
  }
  (firstInvalid ?? summary)?.focus?.();
  if (!firstInvalid) summary?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/** Disable a submit button and show a busy label while a promise runs. */
export async function withBusy(button, busyLabel, task) {
  const original = button.innerHTML;
  button.disabled = true;
  button.textContent = busyLabel;
  try {
    return await task();
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
}

export function setQuery(params) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(params)) {
    if (value === '' || value === null || value === undefined || value === false) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.replaceState(null, '', url);
}

export function paginationHtml({ page, pages, total }) {
  if (pages <= 1) return `<p class="text-xs muted">${total} record${total === 1 ? '' : 's'}</p>`;
  return `<div class="flex items-center justify-between gap-3">
    <p class="text-xs muted">Page ${page} of ${pages} · ${total} records</p>
    <div class="flex gap-2">
      <button type="button" class="btn btn-secondary btn-sm" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button>
      <button type="button" class="btn btn-secondary btn-sm" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Next</button>
    </div>
  </div>`;
}
