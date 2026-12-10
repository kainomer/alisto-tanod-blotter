// Dashboard: month numbers, reports overview, quick actions, recent activity and security status.
import { api, initShell, esc, icon, formatDate, nowPH, emptyState, errorState, loadingRows } from '../core.js';

const ROLE_LINES = {
  tanod: 'Barangay tanod',
  secretary: 'Barangay secretary',
  captain: 'Punong barangay',
};

/** "18:00" from "YYYY-MM-DD HH:MM" → "6:00 PM". */
function clockTime(at) {
  const [h, m] = at.slice(11, 16).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Role line above the greeting. A tanod sees whether they are really on a patrol shift right now. */
function roleLine(user, myShift) {
  if (user.role !== 'tanod') return ROLE_LINES[user.role];
  if (myShift?.status === 'ongoing') return `Barangay tanod · On duty now until ${clockTime(myShift.ends_at)}`;
  if (myShift) return `Barangay tanod · Next shift ${myShift.starts_at.slice(0, 10) === nowPH().slice(0, 10) ? 'today' : 'tomorrow'} at ${clockTime(myShift.starts_at)}`;
  return 'Barangay tanod · Off duty';
}

function greeting() {
  const hour = new Date(Date.now() + 8 * 3600_000).getUTCHours();
  if (hour < 12) return 'Magandang umaga';
  if (hour < 18) return 'Magandang hapon';
  return 'Magandang gabi';
}

function stat(label, value, note, href, iconName, tone = 'navy') {
  return `<a href="${href}" class="card group flex items-center gap-4 p-4 transition hover:-translate-y-0.5 hover:border-amber-300 sm:p-5 dark:hover:border-civic-600">
    <span class="stat-icon stat-icon-${tone}">${icon(iconName, 'size-6')}</span>
    <span class="min-w-0">
      <span class="stat-value block" data-count="${Number(value) || 0}">${value ?? 0}</span>
      <span class="block text-sm font-semibold text-civic-900 dark:text-slate-100">${esc(label)}</span>
      ${note ? `<span class="block text-xs muted">${esc(note)}</span>` : ''}
    </span>
  </a>`;
}

function renderStats(data, user) {
  const s = data.stats;
  const fourth =
    user.role === 'captain'
      ? stat('Accounts to approve', s.pendingUsers, 'New tanod sign-ups', '/users?status=pending', 'users', 'gold')
      : user.role === 'tanod'
        ? stat('My entries this month', s.myEntriesThisMonth, 'Recorded by you', '/incidents?mine=true', 'doc', 'gold')
        : stat('Patrols on duty', s.ongoingPatrols, 'Ongoing right now', '/patrols?status=ongoing', 'shield', 'gold');
  document.getElementById('stats').innerHTML = [
    stat(`Incidents in ${data.monthLabel.split(' ')[0]}`, s.incidentsThisMonth, 'Recorded this month', `/incidents?from=${data.month}-01`, 'doc'),
    stat('Open cases', s.openCases, 'Filed or under mediation', '/incidents?status=open', 'shield'),
    stat('Under mediation', s.underMediation, 'Waiting for settlement', '/incidents?status=under_mediation', 'hourglass'),
    fourth,
  ].join('');
  [...document.querySelectorAll('#stats > *')].forEach((card, i) => {
    card.classList.add('reveal');
    card.style.setProperty('--i', String(i + 1));
  });
  document.querySelectorAll('#stats [data-count]').forEach((el) => countUp(el, Number(el.dataset.count)));
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Count a number up from 0 (ease-out), e.g. 0 → 17. Shows the final value at once with reduced motion. */
function countUp(el, to, duration = 900) {
  if (reduceMotion() || !to) {
    el.textContent = String(to);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    el.textContent = String(Math.round(to * (1 - (1 - t) ** 3)));
    if (t < 1) requestAnimationFrame(step);
  };
  el.textContent = '0';
  requestAnimationFrame(step);
}

/** What each role actually does day to day (see the role rules in src/services/*Rules.js). */
const QUICK_ACTIONS = {
  // records incidents, logs patrols, can edit only their own filed entries
  tanod: [
    { href: '/incidents/new', label: 'File a blotter report', icon: 'doc' },
    { href: '/patrols', label: 'Log patrol activity', icon: 'shield' },
    { href: '/incidents?mine=true', label: 'My blotter entries', icon: 'book' },
    { href: '/map', label: 'Open the incident map', icon: 'map' },
  ],
  // moves cases to mediation and settles them, manages patrol shifts, exports the monthly report
  secretary: [
    { href: '/incidents/new', label: 'File a blotter report', icon: 'doc' },
    { href: '/incidents?status=open', label: 'Review open cases', icon: 'hourglass' },
    { href: '/patrols', label: 'Manage patrol shifts', icon: 'shield' },
    { href: '/reports', label: 'Monthly report and export', icon: 'chart' },
  ],
  // decides cases (endorse, dismiss), approves accounts, reads the audit trail
  captain: [
    { href: '/incidents?status=open', label: 'Review open cases', icon: 'hourglass' },
    { href: '/users', label: 'Manage users and approvals', icon: 'users' },
    { href: '/reports', label: 'Monthly report and export', icon: 'chart' },
    { href: '/audit', label: 'View the audit trail', icon: 'list' },
  ],
};

function renderQuickActions(user) {
  const actions = QUICK_ACTIONS[user.role] ?? QUICK_ACTIONS.tanod;
  document.getElementById('quick-actions').innerHTML = actions
    .map((a) => `<a class="quick-action" href="${a.href}"><span class="stat-icon stat-icon-navy size-9 ring-2">${icon(a.icon, 'size-4')}</span>${esc(a.label)}</a>`)
    .join('');
}

const ROLE_SHORT = { tanod: 'Tanod', secretary: 'Secretary', captain: 'Punong Barangay' };

function renderTopUser(user) {
  const initials = user.full_name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  document.getElementById('dash-user').innerHTML = `
    <span class="hidden whitespace-nowrap text-right leading-tight xl:block"><span class="block text-sm font-bold text-civic-900 dark:text-white">${esc(user.full_name)}</span><span class="block text-xs muted">${ROLE_SHORT[user.role]}</span></span>
    <span class="grid size-10 place-items-center rounded-full bg-gradient-to-br from-civic-700 to-civic-950 text-sm font-bold text-white ring-2 ring-amber-400">${esc(initials)}</span>`;
}

function chartColors() {
  const dark = document.documentElement.classList.contains('dark');
  return {
    line: dark ? '#7d9bc4' : '#03204C',
    fill: dark ? 'rgba(125,155,196,0.15)' : 'rgba(3,32,76,0.08)',
    current: '#D4AF37',
    grid: dark ? 'rgba(148,163,184,0.15)' : 'rgba(3,32,76,0.07)',
    text: dark ? '#cbd5e1' : '#475569',
    point: dark ? '#0f1e36' : '#ffffff',
  };
}

let lastTrend = null;
function renderTrend(trend) {
  lastTrend = trend;
  const table = document.getElementById('trend-table');
  table.innerHTML = `<caption>Blotter reports and patrols per month</caption><tr><th>Month</th><th>Blotter reports</th><th>Patrols done</th></tr>${trend
    .map((t) => `<tr><td>${t.month}</td><td>${t.count}</td><td>${t.patrols}</td></tr>`)
    .join('')}`;
  if (!window.Chart) return;
  const c = chartColors();
  const line = (label, data, color, fill) => ({
    label,
    data,
    borderColor: color,
    backgroundColor: fill,
    fill: Boolean(fill),
    tension: 0.3,
    borderWidth: 2.5,
    pointRadius: 4.5,
    pointBackgroundColor: color,
    pointBorderColor: c.point,
    pointBorderWidth: 2,
  });
  const canvas = document.getElementById('trend-chart');
  const firstDraw = !window.Chart.getChart(canvas);
  window.Chart.getChart(canvas)?.destroy();
  // draw the lines from left to right the first time only (not when the theme changes)
  if (firstDraw) canvas.parentElement.classList.add('chart-draw');
  new window.Chart(canvas, {
    type: 'line',
    data: {
      labels: trend.map((t) => t.label),
      datasets: [
        line('Blotter reports', trend.map((t) => t.count), c.line, c.fill),
        line('Patrols done', trend.map((t) => t.patrols), c.current, null),
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      animation: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: c.text } },
        y: { beginAtZero: true, ticks: { precision: 0, color: c.text }, grid: { color: c.grid } },
      },
    },
  });
}

// ---------- Clock (Philippine time) ----------
const PH = 'Asia/Manila';
const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: PH, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
const dateFmt = new Intl.DateTimeFormat('en-US', { timeZone: PH, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: PH, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });

function startClock() {
  const box = document.getElementById('clock');
  if (!box) return;
  const hands = { h: box.querySelector('[data-hand="h"]'), m: box.querySelector('[data-hand="m"]'), s: box.querySelector('[data-hand="s"]') };
  const timeEl = box.querySelector('[data-clock-time]');
  const dateEl = box.querySelector('[data-clock-date]');
  const tick = () => {
    const now = new Date();
    const p = Object.fromEntries(partsFmt.formatToParts(now).map((x) => [x.type, Number(x.value)]));
    const turn = (el, deg) => el.setAttribute('transform', `rotate(${deg} 20 20)`);
    turn(hands.h, (p.hour % 12) * 30 + p.minute * 0.5);
    turn(hands.m, p.minute * 6 + p.second * 0.1);
    turn(hands.s, p.second * 6);
    timeEl.textContent = timeFmt.format(now);
    dateEl.textContent = dateFmt.format(now);
    box.setAttribute('aria-label', `${dateFmt.format(now)}, ${timeFmt.format(now).replace(/:\d\d (?=[AP]M)/, ' ')}`);
  };
  tick();
  // line the ticks up with the start of each second
  setTimeout(() => {
    tick();
    setInterval(tick, 1000);
  }, 1000 - (Date.now() % 1000));
}

// ---------- Recent activity ----------
const ACTIVITY = {
  filed: { label: "New blotter entry filed", icon: "doc", tone: "stat-icon-navy" },
  under_mediation: { label: "Case moved to mediation", icon: "hourglass", tone: "stat-icon-gold" },
  settled: { label: "Case resolved", icon: "check", tone: "bg-gradient-to-br from-emerald-400 to-emerald-700 ring-emerald-100 dark:ring-emerald-900" },
  endorsed_police: { label: "Endorsed to the police", icon: "police", tone: "bg-gradient-to-br from-rose-400 to-rose-700 ring-rose-100 dark:ring-rose-900" },
  dismissed: { label: "Case dismissed", icon: "close", tone: "bg-gradient-to-br from-slate-400 to-slate-600 ring-slate-100 dark:ring-slate-800" },
  cfa_issued: { label: "Certificate to file action issued", icon: "doc", tone: "bg-gradient-to-br from-violet-400 to-violet-700 ring-violet-100 dark:ring-violet-900" },
  patrol: { label: "Patrol log submitted", icon: "shield", tone: "stat-icon-navy" },
};

/** "5m ago", "3h ago", "2d ago" from two "YYYY-MM-DD HH:MM" Philippine times. */
function timeAgo(at) {
  const toMs = (v) => Date.parse(`${v.slice(0, 16).replace(" ", "T")}:00Z`);
  const minutes = Math.max(0, Math.round((toMs(nowPH()) - toMs(at)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 7 * 1440) return `${Math.floor(minutes / 1440)}d ago`;
  return formatDate(at);
}

function renderActivity(list) {
  const box = document.getElementById("activity");
  if (list.length === 0) {
    box.innerHTML = emptyState("Nothing yet", "New blotter entries, case updates and patrol logs will show here.");
    return;
  }
  box.innerHTML = `<ul class="divide-y divide-[#f1ead8] px-2 pb-3 dark:divide-night-3">${list
    .map((a) => {
      const k = ACTIVITY[a.kind] ?? ACTIVITY.filed;
      const href = a.kind === "patrol" ? `/patrols/${a.ref_id}` : `/incidents/${a.ref_id}`;
      return `<li><a href="${href}" class="activity-item flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-warm/60 dark:hover:bg-night-3/60">
        <span class="stat-icon ${k.tone} size-9 ring-2">${icon(k.icon, "size-4")}</span>
        <span class="min-w-0 flex-1 leading-tight">
          <span class="block truncate text-sm font-semibold text-civic-900 dark:text-slate-100">${esc(k.label)}</span>
          <span class="mt-0.5 block truncate text-xs muted" title="${esc(a.title)}">${esc(timeAgo(a.at))} · ${esc(a.title)}</span>
        </span>
        ${icon("chevron", "activity-chevron size-4 shrink-0 text-slate-400")}
      </a></li>`;
    })
    .join("")}</ul>`;
}

// ---------- Barangay security status ----------
function ring({ value, label, sub, pct, color, iconName }, index = 0) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const full = `${label}: ${value}${sub ? `, ${sub}` : ""}`;
  return `<div class="ring-item flex flex-col items-center text-center" title="${esc(full)}">
    <div class="ring-dial relative grid size-[4.5rem] place-items-center rounded-full" style="--ring-to:${p}%;--ring-color:${color};--i:${index}" role="img" aria-label="${esc(full)}">
      <div class="grid size-[3.6rem] place-items-center rounded-full bg-white dark:bg-night-2">
        <span class="flex flex-col items-center leading-none text-civic-900 dark:text-white">${icon(iconName, "size-4")}<span class="mt-0.5 text-base font-extrabold tabular-nums"${typeof value === "number" ? ` data-count="${value}"` : ""}>${value}</span></span>
      </div>
    </div>
    <span class="mt-1.5 whitespace-nowrap text-xs font-semibold text-civic-900 dark:text-slate-100" aria-hidden="true">${esc(label)}</span>
  </div>`;
}

function renderSecurity(s, ongoingPatrols) {
  const total = s.totalReports || 0;
  const share = (n) => (total ? (n / total) * 100 : 0);
  document.getElementById("security").innerHTML = [
    ring({ value: total, label: "Total reports", sub: "this month", pct: total ? 100 : 0, color: "#03204C", iconName: "users" }),
    ring({ value: s.resolved, label: "Resolved", sub: `${Math.round(share(s.resolved))}% of reports`, pct: share(s.resolved), color: "#D4AF37", iconName: "check" }, 1),
    ring({ value: s.pending, label: "Pending", sub: "Filed or in mediation", pct: share(s.pending), color: "#D4AF37", iconName: "hourglass" }, 2),
    ring({ value: `${s.patrolsDone}/${s.patrolsPlanned}`, label: "Patrols done", sub: "of planned patrols this month", pct: s.patrolsPlanned ? (s.patrolsDone / s.patrolsPlanned) * 100 : 0, color: "#03204C", iconName: "shield" }, 3),
  ].join("");
  document.querySelectorAll("#security [data-count]").forEach((el, i) => setTimeout(() => countUp(el, Number(el.dataset.count), 1100), 400 + i * 120));
  document.getElementById("security-note").innerHTML = ongoingPatrols > 0
    ? `<span class="size-2.5 rounded-full bg-emerald-500"></span>${ongoingPatrols} on duty now`
    : `<span class="size-2.5 rounded-full bg-amber-400"></span>No patrol on duty`;
}

// ---------- Lupon deadlines (secretary and captain) ----------
function renderLupon(lupon) {
  const card = document.getElementById('lupon-card');
  if (!lupon) return;
  card.hidden = false;
  const due = (d) => {
    const [tone, text] =
      d.days_left < 0 ? ['badge-endorsed_police', `Overdue ${-d.days_left}d`] : d.days_left <= 3 ? ['badge-under_mediation', `${d.days_left}d left`] : ['badge-scheduled', `${d.days_left}d left`];
    return `<span class="badge ${tone} w-[5.5rem] justify-center sm:w-28">${text}</span>`;
  };
  const head = (title, count) =>
    `<div class="mb-1 flex h-6 items-center justify-between"><h3 class="text-xs font-bold uppercase tracking-wide muted">${title}</h3><span class="text-xs muted">${count}</span></div>`;
  const empty = (text, iconName) =>
    `<div class="grid min-h-40 place-items-center rounded-xl border border-dashed border-slate-200 text-center text-sm muted dark:border-night-3"><span>${icon(iconName, 'mx-auto mb-2 size-6 opacity-60')}${text}</span></div>`;

  const deadlines = lupon.deadlines.length
    ? `<ul class="divide-y divide-slate-100 dark:divide-night-3">${lupon.deadlines
        .map(
          (d) => `<li><a class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-lg px-2 py-2.5 hover:bg-slate-50 sm:grid-cols-[minmax(0,1fr)_7.5rem_auto] dark:hover:bg-night-2" href="/incidents/${d.id}">
            <span class="min-w-0"><span class="block truncate text-sm font-semibold">${esc(d.title)}</span>
              <span class="block truncate text-xs muted">${esc(d.blotter_no)} · ${d.stage === 'conciliation' ? 'Pangkat' : 'Punong Barangay'}</span></span>
            <span class="hidden text-right text-xs sm:block"><span class="block muted">Due</span><span class="font-semibold">${formatDate(d.deadline)}</span></span>
            ${due(d)}</a></li>`,
        )
        .join('')}</ul>`
    : empty('No cases under mediation.', 'scale');

  const hearings = lupon.hearings.length
    ? `<ul class="divide-y divide-slate-100 dark:divide-night-3">${lupon.hearings
        .map((h) => {
          const [y, m, d] = h.scheduled_at.slice(0, 10).split('-').map(Number);
          const mon = new Date(Date.UTC(y, m - 1, d)).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
          return `<li><a class="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-slate-50 dark:hover:bg-night-2" href="/incidents/${h.incident_id}">
            <span class="grid size-11 shrink-0 place-items-center rounded-xl bg-civic-900 text-center leading-none text-white"><span><span class="block text-[10px] font-semibold uppercase text-warm">${mon}</span><span class="block text-base font-extrabold">${d}</span></span></span>
            <span class="min-w-0"><span class="block truncate text-sm font-semibold">${esc(h.title)}</span>
              <span class="block truncate text-xs muted">${clockTime(h.scheduled_at)} · ${esc(h.venue)}</span></span></a></li>`;
        })
        .join('')}</ul>`
    : empty('No hearings scheduled.', 'hourglass');

  document.getElementById('lupon').innerHTML = `<div class="min-w-0">${head('Nearest deadlines', `${lupon.deadlines.length} shown`)}${deadlines}</div>
    <div class="min-w-0 lg:border-l lg:border-slate-100 lg:pl-6 dark:lg:border-night-3">${head('Coming hearings', lupon.hearings.length ? `${lupon.hearings.length} scheduled` : '')}${hearings}</div>`;
}

async function load(user) {
  const activity = document.getElementById("activity");
  activity.innerHTML = loadingRows(4);
  try {
    const data = await api("/api/reports/dashboard");
    document.getElementById("dash-sub").textContent = `${data.monthLabel} at a glance for Barangay Bolasi, San Fabian.`;
    document.getElementById('role-line').textContent = roleLine(user, data.myShift);
    renderStats(data, user);
    renderTrend(data.trend);
    renderActivity(data.activity);
    renderSecurity(data.security, data.stats.ongoingPatrols);
    renderLupon(data.lupon);
  } catch (err) {
    errorState(document.getElementById("stats"), err, () => load(user));
    activity.innerHTML = "";
  }
}

const user = await initShell({ active: 'dashboard' });
document.getElementById('greeting').textContent = `${greeting()}, ${user.full_name.split(' ')[0]}!`;
document.getElementById('role-line').textContent = ROLE_LINES[user.role];
// a tanod's activity list holds only their own entries, so "View all" opens their own entries too
if (user.role === 'tanod') document.getElementById('activity-all').href = '/incidents?mine=true';
startClock();
renderTopUser(user);
renderQuickActions(user);
window.addEventListener('themechange', () => {
  if (lastTrend) renderTrend(lastTrend);
});
await load(user);
