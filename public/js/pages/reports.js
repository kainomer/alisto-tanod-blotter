// Monthly incident summary with PDF, Word, Excel and CSV downloads and print.
import { api, initShell, esc, statusBadge, errorState, setQuery } from '../core.js';

const root = document.getElementById('report-root');
const monthInput = document.getElementById('month');
const downloadMenu = document.getElementById('download-menu');
let chart;

const currentMonth = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7);

function bars(rows, labelKey) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return `<ul class="space-y-2.5">${rows
    .map(
      (r) => `<li>
        <div class="flex justify-between gap-2 text-sm"><span>${esc(r[labelKey])}</span><span class="font-semibold tabular-nums">${r.count}</span></div>
        <div class="mt-1 h-2 rounded-full bg-slate-100 dark:bg-night-3"><div class="h-2 rounded-full bg-civic-600 dark:bg-civic-400" style="width:${(r.count / max) * 100}%"></div></div>
      </li>`,
    )
    .join('')}</ul>`;
}

function card(title, body) {
  return `<section class="card"><div class="card-head"><h2 class="card-title">${title}</h2></div><div class="card-body">${body}</div></section>`;
}

function render(r) {
  const t = r.totals;
  const change =
    t.changeFromPreviousMonth === null
      ? 'No cases last month to compare'
      : `${t.changeFromPreviousMonth > 0 ? '+' : ''}${t.changeFromPreviousMonth}% vs. last month (${t.previousMonthIncidents})`;
  const h = r.highlights;
  document.getElementById('report-title').textContent = `${r.monthLabel} incident summary`;
  document.getElementById('report-sub').textContent = `Barangay ${r.barangay.name}, ${r.barangay.municipality}, ${r.barangay.province}. Generated ${r.generatedAt}.`;

  root.innerHTML = `
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div class="card card-body"><p class="text-sm muted">Total incidents</p><p class="stat-value">${t.incidents}</p><p class="mt-1 text-xs muted">${change}</p></div>
      <div class="card card-body"><p class="text-sm muted">Still open</p><p class="stat-value">${t.open}</p><p class="mt-1 text-xs muted">Filed or under mediation</p></div>
      <div class="card card-body"><p class="text-sm muted">Settled</p><p class="stat-value">${t.settled}</p><p class="mt-1 text-xs muted">${t.settlementRate}% of this month's cases</p></div>
      <div class="card card-body"><p class="text-sm muted">Patrol hours</p><p class="stat-value">${r.patrols.hours}</p><p class="mt-1 text-xs muted">${r.patrols.completed} of ${r.patrols.shifts} shifts completed · ${r.patrols.logEntries} log entries</p></div>
    </div>

    ${
      t.incidents === 0
        ? '<div class="card card-body mt-6 text-center"><p class="font-semibold">No incidents recorded this month.</p><p class="text-sm muted">Choose another month above.</p></div>'
        : `
    <section class="card mt-6"><div class="card-head"><h2 class="card-title">Incidents per day</h2></div>
      <div class="card-body"><div class="relative h-56"><canvas id="daily-chart" role="img" aria-label="Incidents per day of the month"></canvas></div></div></section>

    <div class="mt-6 grid gap-6 lg:grid-cols-3">
      ${card('By category', bars(r.byCategory, 'label'))}
      ${card('By purok', bars(r.byPurok, 'name'))}
      ${card(
        'By status',
        `<ul class="space-y-2">${r.byStatus.map((s) => `<li class="flex items-center justify-between">${statusBadge(s.value, s.label)}<span class="font-semibold tabular-nums">${s.count}</span></li>`).join('')}</ul>`,
      )}
    </div>

    <section class="card mt-6"><div class="card-head"><h2 class="card-title">Highlights for the barangay council</h2></div>
      <ul class="card-body grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <li><p class="muted">Most common</p><p class="font-semibold">${h.topCategory ? `${esc(h.topCategory.label)} (${h.topCategory.count})` : '-'}</p></li>
        <li><p class="muted">Hotspot purok</p><p class="font-semibold">${h.hotspot ? `${esc(h.hotspot.name)} (${h.hotspot.count})` : '-'}</p></li>
        <li><p class="muted">Busiest day</p><p class="font-semibold">${h.busiestDay ? `${esc(h.busiestDay.label)} (${h.busiestDay.count})` : '-'}</p></li>
        <li><p class="muted">Busiest time</p><p class="font-semibold">${h.busiestTime ? `${esc(h.busiestTime.label)} (${h.busiestTime.count})` : '-'}</p></li>
      </ul>
    </section>`
    }`;

  if (t.incidents > 0 && window.Chart) {
    const dark = document.documentElement.classList.contains('dark');
    chart?.destroy();
    chart = new window.Chart(document.getElementById('daily-chart'), {
      type: 'bar',
      data: { labels: r.daily.map((d) => d.day), datasets: [{ label: 'Incidents', data: r.daily.map((d) => d.count), backgroundColor: dark ? '#85a3c8' : '#2e4e7a', borderRadius: 3 }] },
      options: {
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: dark ? '#cbd5e1' : '#475569' } },
          y: { beginAtZero: true, ticks: { precision: 0, color: dark ? '#cbd5e1' : '#475569' }, grid: { color: dark ? 'rgba(148,163,184,.15)' : 'rgba(15,23,42,.08)' } },
        },
      },
    });
  }
}

let lastReport = null;
window.addEventListener('themechange', () => {
  if (lastReport) render(lastReport);
});

async function load() {
  const month = monthInput.value || currentMonth();
  setQuery({ month });
  const urls = {
    pdf: `/api/reports/monthly.pdf?month=${month}&download=1`,
    docx: `/api/reports/monthly.docx?month=${month}`,
    xlsx: `/api/reports/monthly.xlsx?month=${month}`,
    csv: `/api/reports/monthly.csv?month=${month}`,
    view: `/api/reports/monthly.pdf?month=${month}`,
  };
  downloadMenu.querySelectorAll('[data-format]').forEach((a) => {
    a.href = urls[a.dataset.format];
  });
  root.innerHTML = '<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">' + '<div class="card card-body"><div class="skeleton h-16 w-full"></div></div>'.repeat(4) + '</div>';
  try {
    lastReport = await api('/api/reports/monthly', { query: { month } });
    render(lastReport);
  } catch (err) {
    errorState(root, err, load);
  }
}

const user = await initShell({ active: 'reports' });
if (user.role !== 'tanod') {
  downloadMenu.hidden = false;
}
monthInput.max = currentMonth();
monthInput.value = new URLSearchParams(window.location.search).get('month') || currentMonth();
monthInput.addEventListener('change', load);
document.getElementById('month-form').addEventListener('submit', (e) => {
  e.preventDefault();
  load();
});
document.getElementById('print-btn').addEventListener('click', () => window.print());
load();

// close the download menu after picking a format, or when clicking elsewhere
downloadMenu.addEventListener('click', (e) => {
  if (e.target.closest('[data-format]')) downloadMenu.open = false;
});
document.addEventListener('click', (e) => {
  if (!downloadMenu.contains(e.target)) downloadMenu.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') downloadMenu.open = false;
});
