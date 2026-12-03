export const RUN_TYPES = ["easy", "long", "tempo", "intervals", "hills", "cross", "recovery", "race"] as const;
export type RunType = (typeof RUN_TYPES)[number];

export const RUN_TYPE_LABEL: Record<string, string> = {
  easy: "Easy",
  long: "Long run",
  tempo: "Tempo",
  intervals: "Intervals",
  hills: "Hills",
  cross: "Cross-training",
  recovery: "Recovery",
  race: "Race",
};

export const RUN_TYPE_COLOR: Record<string, string> = {
  easy: "var(--rt-easy)",
  long: "var(--rt-long)",
  tempo: "var(--rt-tempo)",
  intervals: "var(--rt-intervals)",
  hills: "var(--rt-hills)",
  cross: "var(--rt-cross)",
  recovery: "var(--rt-recovery)",
  race: "var(--rt-race)",
};

/** seconds per km from m/s */
export const secPerKm = (speed?: number | null) => (speed && speed > 0 ? 1000 / speed : null);

export function fmtPace(speed?: number | null, unit = true) {
  const s = secPerKm(speed);
  if (s == null || !isFinite(s)) return "–";
  return fmtMinSec(s) + (unit ? " /km" : "");
}

export function fmtMinSec(sec?: number | null) {
  if (sec == null || !isFinite(sec)) return "–";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, "0")}`;
}

export function fmtDuration(sec?: number | null) {
  if (sec == null) return "–";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function fmtHM(min?: number | null) {
  if (min == null) return "–";
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

export const fmtKm = (m?: number | null, d = 1) => (m == null ? "–" : `${(m / 1000).toFixed(d)} km`);
export const fmtNum = (v?: number | null, d = 0) => (v == null || !isFinite(v) ? "–" : v.toFixed(d));
export const fmtPct = (v?: number | null, d = 0) => (v == null ? "–" : `${(v * 100).toFixed(d)}%`);
export const fmtSigned = (v?: number | null, d = 2, suffix = "") =>
  v == null ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}${suffix}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function parseDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}
export const toTs = (iso: string) => parseDate(iso).getTime();

export function fmtDate(iso?: string | number | null, style: "short" | "long" | "month" | "day" = "short") {
  if (iso == null) return "–";
  const d = typeof iso === "number" ? new Date(iso) : parseDate(iso);
  if (style === "month") return `${MONTHS[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}`;
  if (style === "day") return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (style === "long") return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function fmtClock(hours?: number | null) {
  if (hours == null) return "–";
  let h = hours % 24;
  if (h < 0) h += 24;
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${String(mm === 60 ? hh + 1 : hh).padStart(2, "0")}:${String(mm === 60 ? 0 : mm).padStart(2, "0")}`;
}

export function fmtDurLabel(sec: number) {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  return `${+(sec / 3600).toFixed(1)}h`;
}

export function linfit(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0,
    sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx };
}
