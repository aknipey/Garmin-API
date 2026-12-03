import * as React from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { BookOpen, CalendarDays, Check, ChevronDown, Dumbbell, Flag, Footprints, History, Settings2, Target, TrendingUp, Trophy, Users, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatTile } from "@/components/layout/StatTile";
import { ChartBox, SwatchLegend, axisProps, gridProps, tip } from "@/components/charts/kit";
import { ErrorState, PageHeader, PageLoading, SectionTitle, Spinner } from "@/components/layout/bits";
import { api, invalidateCache, useApi } from "@/lib/api";
import { RUN_TYPE_LABEL, fmtDate, fmtPct } from "@/lib/format";
import { PACE_SHORT, fmtRace, paceOf, parseTime } from "@/lib/race";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";

const PHASES: Record<string, { label: string; color: string; blurb: string }> = {
  base: { label: "Base", color: "var(--rt-easy)", blurb: "Re-entry: hills, 30-30s, threshold parkruns. Gets your legs used to 4 runs a week." },
  build: { label: "Build", color: "var(--rt-intervals)", blurb: "VO2max focus: 4×4 min, 1000s and 800s, plus threshold blocks. This is the engine for both 5k and football." },
  sharpen: { label: "Sharpen", color: "var(--rt-race)", blurb: "Race-specific: reps at goal pace, R-pace 400s, goal-pace parkrun segments." },
  taper: { label: "Taper", color: "var(--rt-tempo)", blurb: "Volume down 40–60%, intensity kept, then race." },
};

const KIND_STYLE: Record<string, string> = {
  quality: "border-[var(--rt-intervals)]/50 bg-[var(--rt-intervals)]/10",
  check: "border-[var(--rt-race)]/50 bg-[var(--rt-race)]/10",
  race: "border-primary/70 bg-primary/15",
  easy: "border-[var(--rt-easy)]/40 bg-[var(--rt-easy)]/8",
  team: "border-[var(--rt-cross)]/50 bg-[var(--rt-cross)]/10",
  rest: "border-dashed bg-transparent",
};
const KIND_ICON: Record<string, React.ReactNode> = {
  quality: <TrendingUp />,
  check: <Target />,
  race: <Trophy />,
  easy: <Footprints />,
  team: <Users />,
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function Plan() {
  const { data, error, loading, reload } = useApi<any>("/api/plan");
  const [openWeeks, setOpenWeeks] = React.useState<Set<number> | null>(null);
  const [showSettings, setShowSettings] = React.useState(false);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <PageLoading />;
  if (data.empty) return <ErrorState message="Not enough race data to build a plan yet" onRetry={reload} />;

  const today = todayIso();
  const weeks = data.weeks as any[];
  const curIdx = Math.max(0, weeks.findIndex((w) => today >= w.start && today < addDays(w.start, 7)));
  const notStarted = today < weeks[0].start;
  const open = openWeeks ?? new Set([notStarted ? 1 : weeks[curIdx].week]);
  const toggle = (n: number) => {
    const s = new Set(open);
    s.has(n) ? s.delete(n) : s.add(n);
    setOpenWeeks(s);
  };
  const raceDay = weeks[weeks.length - 1].days.find((d: any) => d.kind === "race");
  const peak = Math.max(...weeks.map((w) => w.km));
  const ref = data.reference;
  const now = data.now;
  const projOk = data.projection.time <= data.goal.time;

  const doneCount = weeks.flatMap((w) => w.days).filter((d: any) => d.status === "done").length;
  const dueCount = weeks.flatMap((w) => w.days).filter((d: any) => d.status !== "upcoming" && d.kind !== "team" && d.kind !== "rest").length;

  return (
    <div>
      <PageHeader
        eyebrow="Training plan"
        title={`Sub-${fmtRace(data.goal.time)} 5 km, fit for football`}
        description="Built around your current fitness, your early-2022 block and your team days."
        actions={
          <Button variant="outline" size="sm" onClick={() => setShowSettings(!showSettings)}>
            <Settings2 /> Plan settings
          </Button>
        }
      />

      {showSettings && <PlanSettings cfg={data.config} onSaved={() => { invalidateCache(); reload(); setShowSettings(false); }} />}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Now (flat 5 km)" icon={<Target />} value={fmtRace(data.current.time5k)} sub={`VDOT ${data.current.vdot.toFixed(1)} · ${Math.round(data.goal.gap_s)} s to find`} />
        <StatTile
          accent={projOk}
          label="Projected on race day"
          icon={<TrendingUp />}
          value={fmtRace(data.projection.time)}
          sub={projOk ? "goal within reach if you hit the sessions" : `${Math.round(data.projection.time - data.goal.time)} s short. Consider more weeks.`}
          info={`Current VDOT plus your own typical rate of improvement (${data.projection.rate.toFixed(2)} VDOT/week, measured from your history), plus a 2% taper effect. That rate came from periods of inconsistent running, so it's deliberately conservative.`}
        />
        <StatTile label="Race day" icon={<Flag />} value={raceDay ? fmtDate(raceDay.date, "day") : "–"} sub={`${weeks.length} weeks from ${fmtDate(weeks[0].start, "day")}`} />
        <StatTile label="Peak week" icon={<Footprints />} value={peak.toFixed(0)} unit="km" sub={`now ~${data.recent_km.toFixed(0)} km/wk running + team sport`} />
      </div>

      {/* 2022 vs now */}
      <SectionTitle hint="Your reference block is the Feb–Apr 2022 build that ended with an 18:27 parkrun. Change the dates in Plan settings.">What worked in early 2022</SectionTitle>
      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><History className="size-4 text-primary" /> {fmtDate(ref.from)} – {fmtDate(ref.to)} vs the last 8 weeks</CardTitle>
            <CardDescription>
              {ref.best5k ? <>Best flat-adjusted 5 km in that block: <span className="tnum font-medium text-foreground">{fmtRace(ref.best5k.flat_time)}</span>, on {fmtDate(ref.best5k.date)}.</> : "No all-out 5 km in that window."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 gap-y-2.5 text-sm">
              <div className="text-xs text-muted-foreground" />
              <div className="text-right text-xs text-muted-foreground">2022 block</div>
              <div className="text-right text-xs text-muted-foreground">Now</div>
              <CompareRow label="Runs per week" a={ref.runs_per_week} b={now.runs_per_week} d={1} />
              <CompareRow label="Running km per week" a={ref.km_per_week} b={now.km_per_week} d={1} />
              <CompareRow label="Typical run" a={ref.avg_run_km} b={now.avg_run_km} d={1} unit=" km" />
              <CompareRow label="Longest run" a={ref.longest_km} b={now.longest_km} d={1} unit=" km" />
              <CompareRow label="Time in Z4–5" a={ref.intensity?.high} b={now.intensity?.high} pct />
              <CompareRow label="Time in Z1–2" a={ref.intensity?.low} b={now.intensity?.low} pct />
            </div>
            <div className="mt-5">
              <div className="mb-1.5 text-xs text-muted-foreground">Session mix in 2022</div>
              <div className="flex h-2.5 overflow-hidden rounded-full">
                {Object.entries(ref.types ?? {}).sort((a: any, b: any) => b[1] - a[1]).map(([t, n]: any) => (
                  <div key={t} style={{ flex: n, background: `var(--rt-${t})` }} className="border-r-2 border-card last:border-r-0" title={`${RUN_TYPE_LABEL[t]}: ${n}`} />
                ))}
              </div>
              <SwatchLegend className="mt-2" items={Object.entries(ref.types ?? {}).sort((a: any, b: any) => b[1] - a[1]).map(([t, n]: any) => ({ label: `${RUN_TYPE_LABEL[t]} ${n}`, color: `var(--rt-${t})` }))} />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>How this plan uses it</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-[13px] leading-relaxed text-muted-foreground">
            <p>
              <span className="font-medium text-foreground">Kept:</span> frequent short runs, plenty of hills and intervals, and Saturday parkrun as a key session. That block produced {ref.best5k ? <>your best flat 5 km ({fmtRace(ref.best5k.flat_time)})</> : "strong results"} on only ~{ref.km_per_week?.toFixed(0)} km a week.
            </p>
            <p>
              <span className="font-medium text-foreground">Changed:</span> {fmtPct(ref.intensity?.high)} of your 2022 running was in Z4–5, with very little easy.{ref.best5k && ref.best5k.flat_time > data.goal.time ? <> Breaking {fmtRace(data.goal.time)} needs {fmtPct((ref.best5k.flat_time - data.goal.time) / data.goal.time, 1)} more than that block delivered, so this plan</> : <> This plan</>} adds two short easy runs and moves running volume toward 30–35 km. The intensity stays concentrated in 2 run sessions plus your team sport, the pattern well-trained endurance athletes use (Seiler 2010).
            </p>
            <p>
              <span className="font-medium text-foreground">Football:</span> Wednesday's 4×4 min is the same protocol that lifted footballers' VO2max ~11% and match distance ~20% (Helgerud 2001). Hill sprints and strides cover repeated-sprint speed without adding fatigue.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Volume chart */}
      <SectionTitle hint="Running km only. Futsal and football aren't counted, but are scheduled as hard days. Volume never rises more than 12% above your biggest week so far, and every 4th week is easier with a time trial.">The block at a glance</SectionTitle>
      <Card>
        <CardContent className="pt-5">
          <SwatchLegend className="mb-3" items={Object.values(PHASES).map((p) => ({ label: p.label, color: p.color }))} />
          <ChartBox height={200}>
            <BarChart data={weeks.map((w) => ({ ...w, label: `W${w.week}` }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={3}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} interval={0} />
              <YAxis {...axisProps} width={32} />
              {!notStarted && <ReferenceLine x={`W${weeks[curIdx].week}`} stroke="var(--lime)" strokeDasharray="4 3" />}
              <Tooltip
                cursor={{ fill: "var(--chart-grid)" }}
                content={tip((w) => ({
                  title: `Week ${w.week} · ${fmtDate(w.start, "day")}`,
                  rows: [
                    { label: "Phase", value: `${PHASES[w.phase].label}${w.deload ? " (easier week)" : ""}`, color: PHASES[w.phase].color },
                    { label: "Running", value: `${w.km} km` },
                    { label: "Paces from", value: `VDOT ${w.pace_vdot.toFixed(1)}` },
                  ],
                }))}
              />
              <Bar dataKey="km" radius={[4, 4, 0, 0]} isAnimationActive={false} onClick={(w: any) => { const s = new Set(open); s.add(w.week); setOpenWeeks(s); document.getElementById(`week-${w.week}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="cursor-pointer">
                {weeks.map((w) => (
                  <Cell key={w.week} fill={PHASES[w.phase].color} fillOpacity={w.deload ? 0.55 : 1} />
                ))}
              </Bar>
            </BarChart>
          </ChartBox>
          <div className="mt-4 grid gap-3 text-xs text-muted-foreground sm:grid-cols-2 xl:grid-cols-4">
            {Object.entries(PHASES).map(([k, p]) => (
              <div key={k} className="flex gap-2">
                <span className="mt-1 inline-block size-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} />
                <span><span className="font-medium text-foreground">{p.label}.</span> {p.blurb}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Weeks */}
      <SectionTitle hint="Completed runs are ticked off automatically when you sync. Missed sessions don't shift the plan. Just pick up with the current week.">
        Week by week
      </SectionTitle>
      {dueCount > 0 && (
        <div className="mb-3 text-xs text-muted-foreground">
          Completed <span className="tnum font-medium text-foreground">{doneCount}</span> of {dueCount} runs due so far.
        </div>
      )}
      <div className="space-y-3">
        {weeks.map((w, i) => {
          const isOpen = open.has(w.week);
          const isCur = !notStarted && i === curIdx;
          const ph = PHASES[w.phase];
          return (
            <Card key={w.week} id={`week-${w.week}`} className={cn("scroll-mt-20 overflow-hidden", isCur && "border-primary/50")}>
              <button className="flex w-full items-center gap-4 px-5 py-3.5 text-left cursor-pointer hover:bg-secondary/30" onClick={() => toggle(w.week)}>
                <span className="h-8 w-1 rounded-full" style={{ background: ph.color }} />
                <div className="min-w-[88px]">
                  <div className="text-sm font-semibold">Week {w.week}</div>
                  <div className="text-[11px] text-muted-foreground">{fmtDate(w.start, "day")}</div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" style={{ color: ph.color, borderColor: ph.color }}>{ph.label}</Badge>
                  {w.deload && <Badge variant="secondary">easier week</Badge>}
                  {isCur && <Badge>this week</Badge>}
                </div>
                <div className="ml-auto hidden gap-6 text-xs text-muted-foreground md:flex">
                  {w.days.filter((d: any) => d.kind === "quality" || d.kind === "check" || d.kind === "race").map((d: any) => (
                    <span key={d.date}><span className="text-foreground">{d.dow}</span> {d.title}</span>
                  ))}
                </div>
                <div className="tnum w-16 text-right text-sm font-medium">{w.km} km</div>
                <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && (
                <div className="border-t px-5 py-4">
                  <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-muted-foreground">
                    <span>Paces this week (VDOT {w.pace_vdot.toFixed(1)}):</span>
                    <span>E <span className="tnum text-foreground">{paceOf(w.paces.easy[0])}–{paceOf(w.paces.easy[1])}</span></span>
                    <span>T <span className="tnum text-foreground">{paceOf(w.paces.threshold)}</span></span>
                    <span>I <span className="tnum text-foreground">{paceOf(w.paces.interval)}</span></span>
                    <span>R <span className="tnum text-foreground">{paceOf(w.paces.repetition)}</span></span>
                    <span>Goal <span className="tnum text-foreground">{fmtRace(data.goal.pace)}</span></span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
                    {w.days.map((d: any) => (
                      <DayCard key={d.date} d={d} today={today} />
                    ))}
                  </div>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* Strength + evidence */}
      <div className="mt-10 grid gap-4 lg:grid-cols-[1fr_1.6fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Dumbbell className="size-4 text-primary" /> {data.strength.title}</CardTitle>
            <CardDescription>{data.strength.why}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5 text-sm">
              {data.strength.items.map((it: string) => (
                <li key={it} className="flex items-start gap-2"><span className="mt-2 inline-block size-1.5 shrink-0 rounded-full bg-primary" />{it}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><BookOpen className="size-4 text-primary" /> The evidence behind the plan</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.evidence.map((e: any) => (
              <div key={e.key} id={`ev-${e.key}`} className="text-[13px]">
                <div className="font-medium">{e.cite}</div>
                <div className="text-muted-foreground">{e.finding}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function CompareRow({ label, a, b, d = 0, unit = "", pct }: { label: string; a?: number; b?: number; d?: number; unit?: string; pct?: boolean }) {
  const f = (v?: number) => (v == null ? "–" : pct ? fmtPct(v) : `${v.toFixed(d)}${unit}`);
  return (
    <>
      <div className="text-muted-foreground">{label}</div>
      <div className="tnum text-right font-medium">{f(a)}</div>
      <div className="tnum text-right text-muted-foreground">{f(b)}</div>
    </>
  );
}

function DayCard({ d, today }: { d: any; today: string }) {
  const isToday = d.date === today;
  const goalOrRep = d.targets?.find((t: any) => t.rep_time);
  return (
    <div className={cn("relative flex min-h-[148px] flex-col rounded-lg border p-3", KIND_STYLE[d.kind], isToday && "ring-2 ring-primary/70")}>
      <div className="flex items-center justify-between text-[11px]">
        <span className={cn("font-semibold uppercase tracking-wider", isToday ? "text-primary" : "text-muted-foreground")}>{d.dow} {Number(d.date.slice(8))}</span>
        {d.status === "done" && <span className="flex items-center gap-1 text-primary"><Check className="size-3.5" /> done</span>}
        {d.status === "missed" && <span className="flex items-center gap-1 text-muted-foreground"><X className="size-3.5" /> missed</span>}
      </div>
      <div className="mt-1.5 flex items-start gap-1.5 text-[13px] font-semibold leading-tight [&_svg]:mt-px [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
        {KIND_ICON[d.kind]}
        {d.title}
      </div>
      {d.structure && <div className="mt-1 text-xs text-foreground/85">{d.structure}</div>}
      {d.targets?.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {d.targets.map((t: any, i: number) => (
            <span key={i} className="tnum rounded bg-background/60 px-1.5 py-0.5 text-[11px]">
              {PACE_SHORT[t.key] ?? t.key} {t.range ? `${paceOf(t.range[0])}–${paceOf(t.range[1])}` : paceOf(t.speed)}/km
            </span>
          ))}
          {goalOrRep && goalOrRep.rep_m && (
            <span className="tnum rounded bg-background/60 px-1.5 py-0.5 text-[11px]">{fmtRace(goalOrRep.rep_time)} per {goalOrRep.rep_m} m</span>
          )}
        </div>
      )}
      <div className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{d.note}</div>
      {d.strength && d.kind === "easy" && <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><Dumbbell className="size-3" /> + strength</div>}
      <div className="mt-auto flex items-end justify-between pt-2 text-[11px] text-muted-foreground">
        <span className="tnum">{d.km ? `~${d.km} km` : ""}{d.hr ? ` · HR ${d.hr[0]}–${d.hr[1]}` : ""}</span>
      </div>
      {d.done && (
        <button onClick={() => navigate(`activities/${d.done.id}`)} className="tnum mt-1.5 rounded bg-background/60 px-1.5 py-1 text-left text-[11px] text-foreground hover:bg-background cursor-pointer">
          Did {d.done.km} km @ {fmtRace(d.done.pace)}/km{d.done.avg_hr ? ` · ${Math.round(d.done.avg_hr)} bpm` : ""}
        </button>
      )}
    </div>
  );
}

function PlanSettings({ cfg, onSaved }: { cfg: any; onSaved: () => void }) {
  const [target, setTarget] = React.useState(fmtRace(cfg.target_s));
  const [weeks, setWeeks] = React.useState<number>(cfg.weeks);
  const [rpw, setRpw] = React.useState<number>(cfg.runs_per_week);
  const [start, setStart] = React.useState<string>(cfg.start);
  const [peak, setPeak] = React.useState<number>(cfg.peak_km);
  const [team, setTeam] = React.useState<Record<string, string>>(cfg.team_days ?? {});
  const [refFrom, setRefFrom] = React.useState<string>(cfg.reference?.[0] ?? "");
  const [refTo, setRefTo] = React.useState<string>(cfg.reference?.[1] ?? "");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function save() {
    const t = parseTime(target);
    if (!t || t < 600 || t > 3600) {
      setErr("Enter the goal as mm:ss, e.g. 18:00");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api("/api/plan", {
        method: "PUT",
        body: JSON.stringify({ target_s: Math.round(t), weeks, runs_per_week: rpw, start, peak_km: peak, team_days: team, reference: [refFrom, refTo] }),
      });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarDays className="size-4 text-primary" /> Plan settings</CardTitle>
        <CardDescription>The plan rebuilds instantly. Your runs stay ticked off against their dates.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="pt">5 km goal</Label>
            <Input id="pt" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="18:00" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ps">Start (Monday)</Label>
            <Input id="ps" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Runs per week</Label>
            <Select value={String(rpw)} onValueChange={(v) => setRpw(Number(v))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {[3, 4, 5].map((n) => <SelectItem key={n} value={String(n)}>{n} runs</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>2022 reference block</Label>
            <div className="flex gap-2">
              <Input type="date" value={refFrom} onChange={(e) => setRefFrom(e.target.value)} />
              <Input type="date" value={refTo} onChange={(e) => setRefTo(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between"><Label>Length</Label><span className="tnum text-sm font-semibold">{weeks} weeks</span></div>
            <Slider min={6} max={24} step={1} value={[weeks]} onValueChange={(v) => setWeeks(v[0])} />
          </div>
          <div className="space-y-2.5">
            <div className="flex items-center justify-between"><Label>Peak running km / week</Label><span className="tnum text-sm font-semibold">{peak} km</span></div>
            <Slider min={20} max={60} step={1} value={[peak]} onValueChange={(v) => setPeak(v[0])} />
          </div>
        </div>
        <div className="space-y-2">
          <Label>Team sport days (click to toggle)</Label>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((dn, i) => {
              const on = team[String(i)];
              return (
                <div key={dn} className={cn("flex items-center gap-1.5 rounded-md border px-2 py-1.5", on ? "border-[var(--rt-cross)] bg-[var(--rt-cross)]/15" : "")}>
                  <button
                    className="text-xs font-medium cursor-pointer"
                    onClick={() => {
                      const t = { ...team };
                      if (t[String(i)]) delete t[String(i)];
                      else t[String(i)] = i === 0 ? "Futsal" : i === 6 ? "Football" : "Team sport";
                      setTeam(t);
                    }}
                  >
                    {dn}
                  </button>
                  {on && (
                    <input className="w-20 bg-transparent text-xs outline-none" value={on} onChange={(e) => setTeam({ ...team, [String(i)]: e.target.value || "Team sport" })} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Button onClick={save} disabled={busy}>{busy ? <Spinner /> : <Check />} Save & rebuild</Button>
          {err && <span className="text-xs text-[#f08a8a]">{err}</span>}
        </div>
      </CardContent>
    </Card>
  );
}
