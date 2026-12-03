import { ArrowRight, BedDouble, Footprints, HeartPulse, ShieldAlert, ShieldCheck, Thermometer, Timer, Wind, Zap } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatTile } from "@/components/layout/StatTile";
import { Delta, ErrorState, PageHeader, PageLoading, SectionTitle } from "@/components/layout/bits";
import { RunTypeBadge } from "@/components/RunTypeBadge";
import { useApi } from "@/lib/api";
import { navigate } from "@/lib/router";
import { fmtDate, fmtDuration, fmtKm, fmtMinSec, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";

const ILLNESS = {
  good: { label: "Normal", cls: "text-primary" },
  ok: { label: "Slightly up", cls: "text-warning" },
  warn: { label: "Elevated", cls: "text-[#f08a8a]" },
} as Record<string, { label: string; cls: string }>;

export default function Overview() {
  const { data, error, loading, reload } = useApi<any>("/api/overview");
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <PageLoading />;
  if (data.empty) return null;

  const st = data.status;
  const statusVariant = st.level === "critical" ? "critical" : st.level === "warning" ? "warning" : "good";
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const r5 = data.race5k;
  const gap = r5 ? r5.time - data.goal_s : null;
  const ill = ILLNESS[data.illness?.status] ?? null;

  return (
    <div>
      <PageHeader
        eyebrow={fmtDate(data.range[1], "long")}
        title={greet}
        actions={
          <Badge variant={statusVariant} className="px-2.5 py-1 text-xs">
            {st.level === "good" ? <ShieldCheck /> : <ShieldAlert />}
            {st.label}
          </Badge>
        }
      />

      <SectionTitle>Training</SectionTitle>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatTile className="pb-12" icon={<Footprints />} label="This week" value={fmtNum(data.week.km, 1)} unit="km"
          sub={`${data.week.runs} runs · 4-wk avg ${fmtNum(data.week.avg4_km, 1)} km`}
          spark={data.week.spark} sparkKey="km" onClick={() => navigate("training")} />
        <StatTile className="pb-12" accent icon={<Timer />} label="5 km prediction" value={r5 ? fmtMinSec(r5.time) : "–"}
          sub={gap != null ? (gap > 0 ? `${Math.round(gap)} s off ${fmtMinSec(data.goal_s)}` : `Under ${fmtMinSec(data.goal_s)}`) : undefined}
          spark={r5?.history} sparkKey="time" sparkReversed onClick={() => navigate("race")} />
        <StatTile icon={<Wind />} label="VO2max" value={fmtNum(data.vo2.value, 0)}
          sub={<span className="flex items-center gap-1.5"><Delta value={data.vo2.delta} /> vs 90 days ago</span>}
          onClick={() => navigate("fitness")} />
        <StatTile className="pb-12" icon={<Zap />} label="Form" value={fmtNum(data.form.tsb, 0)}
          info="Fitness (42-day load) minus fatigue (7-day load), from heart-rate TRIMP."
          sub={data.form.label} spark={data.form.spark} sparkKey="tsb" onClick={() => navigate("training")} />
      </div>

      <SectionTitle>Body</SectionTitle>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatTile className="pb-12" icon={<HeartPulse />} label="Resting HR · 7 days" value={fmtNum(data.rhr.recent, 0)} unit="bpm"
          sub={<span className="flex items-center gap-1.5"><Delta value={data.rhr.recent != null && data.rhr.baseline != null ? data.rhr.recent - data.rhr.baseline : null} goodWhen="down" suffix=" bpm" /> vs 60 days</span>}
          spark={data.rhr.spark} sparkKey="rhr" onClick={() => navigate("recovery")} />
        <StatTile icon={<Thermometer />} label="Illness check"
          value={<span className={ill?.cls}>{ill?.label ?? "–"}</span>}
          sub={data.illness?.dev != null ? `RHR ${data.illness.dev > 0 ? "+" : ""}${data.illness.dev} bpm · alert at +${data.illness.threshold}` : undefined}
          onClick={() => navigate("health")} />
        <StatTile icon={<BedDouble />} label="Sleep · 7 nights" value={fmtNum(data.sleep.avg, 1)} unit="h"
          sub={`${data.sleep.nights} of 7 nights tracked`} onClick={() => navigate("recovery")} />
        <StatTile icon={<Zap />} label="Intensity minutes" value={fmtNum(data.intensity.week, 0)} unit="/wk"
          sub="WHO target 150–300" onClick={() => navigate("health")} />
      </div>

      <Card className="mt-8">
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Recent sessions</CardTitle>
          <Button variant="ghost" size="sm" onClick={() => navigate("activities")}>
            All activities <ArrowRight />
          </Button>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {data.recent.map((r: any) => (
            <button
              key={r.id}
              onClick={() => navigate(`activities/${encodeURIComponent(r.id)}`)}
              className={cn("group rounded-lg border bg-secondary/20 p-3 text-left transition-colors hover:border-primary/40 hover:bg-secondary/50 cursor-pointer")}
            >
              <div className="flex items-center justify-between">
                <RunTypeBadge type={r.run_type} />
                <span className="text-[11px] text-muted-foreground">{fmtDate(r.date, "day")}</span>
              </div>
              <div className="mt-2.5 truncate text-sm font-medium">{r.name || "Activity"}</div>
              <div className="tnum mt-1 flex gap-3 text-xs text-muted-foreground">
                <span>{fmtKm(r.distance_m)}</span>
                <span>{fmtDuration(r.moving_s ?? r.duration_s)}</span>
                {r.avg_hr && <span>{Math.round(r.avg_hr)} bpm</span>}
              </div>
            </button>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
