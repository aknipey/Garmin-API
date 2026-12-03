import { fmtMinSec } from "@/lib/format";

/** "18:00" | "1:25:30" | "1080" -> seconds */
export function parseTime(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const parts = t.split(":").map((p) => Number(p));
  if (parts.some((p) => !isFinite(p) || p < 0)) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function fmtRace(sec?: number | null) {
  if (sec == null || !isFinite(sec)) return "–";
  const r = Math.round(sec);
  const h = Math.floor(r / 3600);
  const m = Math.floor((r % 3600) / 60);
  const s = r % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** m/s -> "3:36" (per km) */
export const paceOf = (speed?: number | null) => (speed && speed > 0 ? fmtMinSec(1000 / speed) : "–");

export const PACE_LABEL: Record<string, string> = {
  easy: "Easy",
  marathon: "Marathon",
  threshold: "Threshold (T)",
  interval: "Interval (I)",
  repetition: "Repetition (R)",
  goal: "Goal 5k pace",
  race5k: "Current 5k effort",
};

export const PACE_SHORT: Record<string, string> = {
  easy: "E",
  threshold: "T",
  interval: "I",
  repetition: "R",
  goal: "Goal",
  race5k: "5k",
  marathon: "M",
};

/** Hill cost in seconds for a given true climb, using the backend's coefficient. */
export function hillCost(climbM: number, paceSecKm: number, hill: { s_per_m: number; ref_pace: number }) {
  return Math.max(0, climbM) * hill.s_per_m * (paceSecKm / hill.ref_pace);
}
