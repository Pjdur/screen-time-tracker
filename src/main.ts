import "./styles.css";
import { invoke } from "@tauri-apps/api/core";

type DayStat = { date: string; total_seconds: number };
type AppStats = { date: string; total_seconds: number; history: DayStat[] };
type RangeOption = "7" | "30" | "all";

let latestStats: AppStats | null = null;
let selectedRange: RangeOption = "7";
let historyFilter = "";

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

function formatShort(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

function buildDailySeries(stats: AppStats): DayStat[] {
  const map = new Map<string, number>();
  for (const item of stats.history) {
    map.set(item.date, (map.get(item.date) ?? 0) + item.total_seconds);
  }
  map.set(stats.date, stats.total_seconds);
  return [...map.entries()]
    .map(([date, total_seconds]) => ({ date, total_seconds }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function sliceLastDays(series: DayStat[], days: number): DayStat[] {
  const end = new Date();
  const out: DayStat[] = [];
  const lookup = new Map(series.map((d) => [d.date, d.total_seconds]));

  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(end);
    dt.setDate(end.getDate() - i);
    const key = dt.toISOString().slice(0, 10);
    out.push({ date: key, total_seconds: lookup.get(key) ?? 0 });
  }
  return out;
}

function computeStreak(series: DayStat[]): number {
  const lookup = new Map(series.map((d) => [d.date, d.total_seconds]));
  let streak = 0;
  const cursor = new Date();
  while (true) {
    const key = cursor.toISOString().slice(0, 10);
    if ((lookup.get(key) ?? 0) > 0) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function renderBars(container: HTMLElement, items: DayStat[], onHover?: (item: DayStat) => void) {
  const max = Math.max(...items.map((i) => i.total_seconds), 1);
  container.innerHTML = items
    .map((item) => {
      const pct = Math.round((item.total_seconds / max) * 100);
      return `
        <div class="bar-row" data-date="${item.date}" data-sec="${item.total_seconds}">
          <span>${item.date.slice(5)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          <span>${formatShort(item.total_seconds)}</span>
        </div>
      `;
    })
    .join("");

  if (onHover) {
    container.querySelectorAll<HTMLElement>(".bar-row").forEach((row) => {
      row.addEventListener("mouseenter", () => {
        onHover({
          date: row.dataset.date ?? "",
          total_seconds: Number(row.dataset.sec ?? 0),
        });
      });
    });
  }
}

function render(stats: AppStats) {
  latestStats = stats;
  const series = buildDailySeries(stats);
  const last7 = sliceLastDays(series, 7);
  const last30 = sliceLastDays(series, 30);

  const weekTotal = last7.reduce((sum, d) => sum + d.total_seconds, 0);
  const monthTotal = last30.reduce((sum, d) => sum + d.total_seconds, 0);

  (document.getElementById("today-label")!).textContent = stats.date;
  (document.getElementById("time-display")!).textContent = formatDuration(stats.total_seconds);
  (document.getElementById("overview-subtitle")!).textContent =
    `Recorded ${series.length} day(s) in local Tauri storage`;

  (document.getElementById("kpi-week")!).textContent = formatShort(weekTotal);
  (document.getElementById("kpi-month")!).textContent = formatShort(monthTotal);
  (document.getElementById("kpi-avg")!).textContent = formatShort(Math.round(weekTotal / 7));
  (document.getElementById("kpi-streak")!).textContent = `${computeStreak(series)}d`;
  (document.getElementById("overview-range")!).textContent = `${last7[0].date} → ${last7[6].date}`;

  renderBars(document.getElementById("overview-chart")!, last7);

  // Statistics tab
  const rangeData =
    selectedRange === "all" ? series : sliceLastDays(series, Number(selectedRange));
  const rangeTotal = rangeData.reduce((sum, d) => sum + d.total_seconds, 0);
  const peak = rangeData.reduce(
    (best, d) => (d.total_seconds > best.total_seconds ? d : best),
    { date: "—", total_seconds: 0 }
  );

  (document.getElementById("stat-total")!).textContent = formatShort(rangeTotal);
  (document.getElementById("stat-avg")!).textContent = formatShort(
    Math.round(rangeTotal / Math.max(rangeData.length, 1))
  );
  (document.getElementById("stat-peak")!).textContent =
    peak.total_seconds > 0 ? `${formatShort(peak.total_seconds)} (${peak.date.slice(5)})` : "—";

  renderBars(document.getElementById("stats-chart")!, rangeData, (item) => {
    const tip = document.getElementById("stats-tooltip");
    if (tip) tip.textContent = `${item.date}: ${formatDuration(item.total_seconds)}`;
  });

  // History tab
  const filtered = [...series]
    .reverse()
    .filter((d) => d.date.includes(historyFilter.trim()));
  const maxAll = Math.max(...series.map((d) => d.total_seconds), 1);

  (document.getElementById("history-body")!).innerHTML = filtered
    .map((d) => {
      const pct = Math.round((d.total_seconds / maxAll) * 100);
      return `
        <tr>
          <td>${d.date}</td>
          <td>${formatDuration(d.total_seconds)}</td>
          <td><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div></td>
        </tr>
      `;
    })
    .join("");
}

function setupControls() {
  document.querySelectorAll<HTMLButtonElement>(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const view = btn.dataset.view ?? "overview";
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
      (document.getElementById("view-title")!).textContent = btn.textContent ?? "Overview";
    });
  });

  document.getElementById("sidebar-toggle")?.addEventListener("click", () => {
    document.getElementById("sidebar")?.classList.toggle("collapsed");
  });

  document.getElementById("theme-toggle")?.addEventListener("click", () => {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
  });

  document.querySelectorAll<HTMLButtonElement>(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedRange = (btn.dataset.range as RangeOption) ?? "7";
      document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      if (latestStats) render(latestStats);
    });
  });

  document.getElementById("history-search")?.addEventListener("input", (e) => {
    historyFilter = (e.target as HTMLInputElement).value;
    if (latestStats) render(latestStats);
  });

  document.getElementById("export-csv")?.addEventListener("click", async () => {
    const csv = await invoke<string>("export_history_csv");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `screen-time-${latestStats?.date ?? "export"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

async function boot() {
  setupControls();
  const initial = await invoke<AppStats>("get_stats");
  render(initial);

  setInterval(async () => {
    const updated = await invoke<AppStats>("tick");
    render(updated);
  }, 1000);
}

boot();