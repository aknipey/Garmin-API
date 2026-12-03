import * as React from "react";
import { CartesianGrid, ComposedChart, Line, ReferenceLine, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { Gauge, Mountain, Target, Timer, TrendingUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Input, Label } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatTile } from "@/components/layout/StatTile";
import { ChartBox, Legend, axisProps, gridProps, tip } from "@/components/charts/kit";
import { EmptyChart, ErrorState, InfoTip, PageHeader, PageLoading, SectionTitle } from "@/components/layout/bits";
import { useApi } from "@/lib/api";
import { fmtDate, fmtPct, toTs } from "@/lib/format";
import { PACE_LABEL, fmtRace, hillCost, paceOf, parseTime } from "@/lib/race";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";

const TARGET_KEY = "pacelab.raceTarget";

function readTarget() {
  try {
    return localStorage.getItem(TARGET_KEY) || "18:00";
  } catch {
    return "18:00";
  }
}

export default function Race() {
  const [targetText, setTargetText] = React.useState(readTarget);
  const parsed = parseTime(targetText);
  const target = parsed && parsed > 600 && parsed < 3600 ? Math.round(parsed) : 1080;
  const { data, error, loading, reload } = useApi<any>(`/api/race?target=${target}`);
  const [climb, setClimb] = React.useState(0);
  const [taper, setTaper] = React.useState(false);
  const [showAll, setShowAll] = React.useState(false);

  React.useEffect(() => {
    try {
      localStorage.setItem(TARGET_KEY, targetText);
    } catch {
      /* ignore */
    }
  }, [targetText]);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <PageLoading />;
  if (data.empty)
    return (
      <div>
        <PageHeader eyebrow="Race predictor" title="Race predictor" />
        <EmptyChart height={240}>No race-distance efforts found yet. Run a 5 km hard (parkrun is perfect) and sync.</EmptyChart>
      </div>
    );

  const five = data.distances[0];
  const goal = data.goal;
  const pace5 = five.time / 5;
  const scenario = (five.time + hillCost(climb, pace5, data.hill)) * (taper ? 1 - data.taper_gain : 1);
  const saturday = [...data.efforts].reverse().find((e: any) => e.maximal && e.climb_true > 20);
  const lastMax = [...data.efforts].reverse().find((e: any) => e.maximal);

  const history = data.history.map((h: any) => ({ ts: toTs(h.date), date: h.date, pred: h.time }));
  const effortsPts = data.efforts
    .filter((e: any) => e.maximal && e.distance === 5000)
    .map((e: any) => ({ ts: toTs(e.date), date: e.date, flat: e.flat_time, actual: e.time, climb: e.climb_true, id: e.id }));
  const allT = [...history.map((h: any) => h.pred), ...effortsPts.map((e: any) => e.flat), target];
  const yMin = Math.floor((Math.min(...allT) - 30) / 60) * 60;
  const yMax = Math.ceil((Math.max(...allT) + 30) / 60) * 60;

  const effortsShown = data.efforts.filter((e: any) => showAll || e.maximal).slice().reverse();
  // seconds of 5 km time per VDOT point around your current level
  const sPerV = (five.hi - five.lo) / Math.max(0.1, data.interval_vdot[1] - data.interval_vdot[0]);
  const maxFactor = Math.max(1, ...data.factors.map((f: any) => Math.abs(f.seconds)));

  return (
    <div>
      <PageHeader
        eyebrow="Race predictor"
        title="How fast are you right now?"
        description="Four models, back-tested on your own races and blended by accuracy. Flat-course times."
        actions={
          <div className="flex items-center gap-2">
            <Label htmlFor="target" className="whitespace-nowrap">5 km goal</Label>
            <Input id="target" className="w-24" value={targetText} onChange={(e) => setTargetText(e.target.value)} placeholder="18:00" />
          </div>
        }
      />

      {/* Hero */}
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="glow-lime relative overflow-hidden p-6">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Timer className="size-3.5 text-primary" /> Predicted 5 km today · flat course
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
            <div className="tnum text-6xl font-semibold leading-none tracking-tight">{fmtRace(five.time)}</div>
            <div className="pb-1 text-sm text-muted-foreground">
              <div className="tnum">{paceOf(5000 / five.time)} /km</div>
              <div className="tnum">80% range {fmtRace(five.lo)} – {fmtRace(five.hi)}</div>
            </div>
          </div>
          <RangeBar lo={five.lo} hi={five.hi} mid={five.time} target={target} />
          <div className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <div className="text-xs text-muted-foreground">Gap to {fmtRace(target)}</div>
              <div className={cn("tnum text-lg font-semibold", goal.gap_s <= 0 ? "text-primary" : "")}>
                {goal.gap_s > 0 ? `+${Math.round(goal.gap_s)} s` : `${Math.round(-goal.gap_s)} s under`}
              </div>
              <div className="text-xs text-muted-foreground">{fmtPct(Math.abs(goal.gap_pct), 1)} · {goal.gap_vdot > 0 ? `${goal.gap_vdot.toFixed(1)} VDOT to find` : "goal in reach"}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">With a proper taper</div>
              <div className="tnum text-lg font-semibold">{fmtRace(goal.with_taper)}</div>
              <div className="text-xs text-muted-foreground">about −2% (Bosquet 2007)</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">On your hilly Saturday course</div>
              <div className="tnum text-lg font-semibold">{saturday ? fmtRace(five.time + hillCost(saturday.climb_true, pace5, data.hill)) : "–"}</div>
              <div className="text-xs text-muted-foreground">{saturday ? `~${saturday.climb_true} m real climb, +${Math.round(hillCost(saturday.climb_true, pace5, data.hill))} s` : "no hilly race found"}</div>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-4">
          <StatTile label="VDOT now" icon={<Gauge />} value={data.vdot.toFixed(1)} sub={`goal needs ${goal.goal_vdot.toFixed(1)}`}
            info="Daniels' VDOT: a race-performance score, like a 'functional' VO2max. Every race time maps to one VDOT, which is how 5 km, 10 km and the rest are compared." />
          <StatTile label={`Chance of ${fmtRace(target)} today`} icon={<Target />} value={fmtPct(goal.p_now)}
            sub="on a flat course, from back-test error"
            info="How often a result this much faster than predicted would happen, given how widely your past races scattered around the predictions (normal approximation). It reflects day-to-day variation as well as fitness." />
          <StatTile label="Weeks to goal (typical)" icon={<TrendingUp />} value={goal.weeks_typical ? Math.ceil(goal.weeks_typical) : goal.gap_vdot <= 0 ? "0" : "–"}
            sub={goal.weeks_fast ? `fastest you've improved: ~${Math.ceil(goal.weeks_fast)} wk` : undefined}
            info={`From your own history: when your predicted VDOT was rising, the median rate was ${data.improvement_rate.typical?.toFixed(2) ?? "–"} VDOT/week, and your best 10% of stretches managed ${data.improvement_rate.best?.toFixed(2) ?? "–"}/week. That includes stretches with very little running, so consistent training usually beats the typical figure.`} />
          <StatTile label="Garmin VO2max" icon={<Gauge />} value={data.features_now.vo2?.toFixed(1) ?? "–"}
            sub={`your races run ~${data.features_now.vo2 ? Math.round((1 - data.vdot / data.features_now.vo2) * 100) : "–"}% below it`}
            info="Garmin's estimate comes from HR vs pace. On its own it overpredicts race times for most people, so here it is scaled by how your real races compared with it." />
        </div>
      </div>

      {/* Distances + scenario */}
      <SectionTitle hint="Daniels' VDOT equivalence. For a half or full marathon the equivalence assumes endurance training you aren't doing right now. The Tanda (2011) estimate uses your weekly km and training pace instead.">
        All distances
      </SectionTitle>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardContent className="pt-5">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Distance</TableHead>
                  <TableHead className="text-right">Predicted</TableHead>
                  <TableHead className="text-right">Pace</TableHead>
                  <TableHead className="text-right">80% range</TableHead>
                  <TableHead className="text-right">From last race (Riegel)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.distances.map((d: any) => (
                  <TableRow key={d.label}>
                    <TableCell className="font-medium">
                      {d.label}
                      {d.volume_warning && <Badge variant="warning" className="ml-2">needs more volume</Badge>}
                    </TableCell>
                    <TableCell className="tnum text-right font-semibold">{fmtRace(d.time)}</TableCell>
                    <TableCell className="tnum text-right text-muted-foreground">{paceOf(d.distance / d.time)}</TableCell>
                    <TableCell className="tnum whitespace-nowrap text-right text-muted-foreground">{fmtRace(d.lo)} – {fmtRace(d.hi)}</TableCell>
                    <TableCell className="tnum text-right text-muted-foreground">
                      {data.riegel ? fmtRace(data.riegel[d.label]) : "–"}
                      {d.tanda && <div className="text-[11px]">Tanda: {fmtRace(d.tanda)}</div>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {lastMax && (
              <p className="mt-3 text-xs text-muted-foreground">
                Riegel uses your last all-out effort, {lastMax.label} in {fmtRace(lastMax.time)} on {fmtDate(lastMax.date)} ({fmtRace(lastMax.flat_time)} flat-adjusted), with t₂ = t₁·(d₂/d₁)^1.06.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Mountain className="size-4 text-primary" /> Race-day scenario</CardTitle>
            <CardDescription>Add the course's real climb and a taper to see what to expect on the day.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between"><Label>Real climb on the course</Label><span className="tnum text-sm font-semibold">{climb} m</span></div>
              <Slider min={0} max={150} step={5} value={[climb]} onValueChange={(v) => setClimb(v[0])} />
              <div className="text-[11px] text-muted-foreground">
                Your watch has no barometer and reads about {data.hill.noise} m/km of phantom climb, so it shows roughly double on most courses. Use the course's published elevation if it has one.
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--lime)]" checked={taper} onChange={(e) => setTaper(e.target.checked)} />
              Tapered (2 weeks, volume down 40–60%)
            </label>
            <div className="rounded-lg border bg-secondary/40 p-4">
              <div className="text-xs text-muted-foreground">Expected 5 km</div>
              <div className="tnum text-3xl font-semibold">{fmtRace(scenario)}</div>
              <div className="tnum text-xs text-muted-foreground">
                {paceOf(5000 / scenario)} /km · {scenario <= target ? <span className="text-primary">under {fmtRace(target)}</span> : `${Math.round(scenario - target)} s over ${fmtRace(target)}`}
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Hill cost uses Daniels' rule: uphill costs ~12–15 s/mile per 1% grade and downhill gives back ~8 s, a net ≈{data.hill.s_per_m} s per metre climbed on a loop course.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* History chart */}
      <SectionTitle hint="Each week, the blended prediction is made using only the data available that week, so you can see how your 5 km fitness has moved. Dots are your all-out 5 km efforts, adjusted to a flat course.">
        5 km fitness over your history
      </SectionTitle>
      <Card>
        <CardContent className="pt-5">
          <Legend
            className="mb-3"
            items={[
              { label: "Predicted 5 km (flat)", color: "var(--lime)" },
              { label: "All-out 5 km, flat-adjusted", color: "var(--rt-race)", dot: true },
              { label: `Goal ${fmtRace(target)}`, color: "var(--chart-axis)", dashed: true },
            ]}
          />
          <ChartBox height={300}>
            <ComposedChart margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="ts" type="number" scale="time" domain={["dataMin", "dataMax"]} {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={40} />
              <YAxis type="number" domain={[yMin, yMax]} reversed={false} {...axisProps} width={48} tickFormatter={(v) => fmtRace(v)} />
              <ReferenceLine y={target} stroke="var(--chart-axis)" strokeDasharray="5 4" />
              <Tooltip
                cursor={{ stroke: "var(--chart-axis)", strokeOpacity: 0.4 }}
                content={tip((d) =>
                  d.flat != null
                    ? { title: fmtDate(d.date, "long"), rows: [{ label: "Actual time", value: fmtRace(d.actual) }, { label: "Real climb", value: `${d.climb} m` }, { label: "Flat-adjusted", value: fmtRace(d.flat), color: "var(--rt-race)" }] }
                    : { title: `Week of ${fmtDate(d.date)}`, rows: [{ label: "Predicted 5 km", value: fmtRace(d.pred), color: "var(--lime)" }] },
                )}
              />
              <Line data={history} dataKey="pred" stroke="var(--lime)" strokeWidth={2} dot={false} isAnimationActive={false} type="monotone" />
              <Scatter data={effortsPts} dataKey="flat" fill="var(--rt-race)" stroke="var(--card)" strokeWidth={2} isAnimationActive={false}
                onClick={(p: any) => p?.id && navigate(`activities/${p.id}`)} className="cursor-pointer" />
            </ComposedChart>
          </ChartBox>
          <p className="mt-2 text-xs text-muted-foreground">Lower is faster. Click a dot to open the run.</p>
        </CardContent>
      </Card>

      {/* Models + factors */}
      <SectionTitle hint="Rolling-origin back-test: for each past all-out race, every model predicted it using only data from before that day. Weight is 1/MAE², so the models that would have called your races best count most.">
        The models behind it
      </SectionTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="space-y-4 pt-5">
            {data.models.map((m: any) => (
              <div key={m.key}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    {m.label}
                    <InfoTip>{m.info}</InfoTip>
                  </div>
                  <div className="tnum text-sm font-semibold">{m.time5k ? fmtRace(m.time5k) : "–"}</div>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(m.weight * 100)}%` }} />
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                  <span>weight {Math.round(m.weight * 100)}%</span>
                  <span className="tnum">
                    {m.backtest
                      ? `tested on ${m.backtest.n} races · typical miss ±${m.backtest.mae.toFixed(1)} VDOT (~${Math.round(m.backtest.mae * sPerV)} s) · ${m.backtest.bias > 0.3 ? "runs optimistic" : m.backtest.bias < -0.3 ? "runs pessimistic" : "unbiased"}`
                      : "not enough history to test"}
                  </span>
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              Blended, the back-test missed by ±{data.ensemble_mae.toFixed(1)} VDOT on average ({data.backtest_n} races). That's about ±{Math.round(data.ensemble_mae * sPerV)} s over 5 km. Hot days and off days account for most of the misses, because no model can see the weather.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What's moving your prediction</CardTitle>
            <CardDescription>
              From the fitness-markers model ({data.regression_n} races): each marker now vs its level before your typical race. Faster is to the right.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.factors.length === 0 && <EmptyChart height={120}>Not enough races with matching data yet.</EmptyChart>}
            {data.factors.map((f: any) => {
              const faster = f.seconds < 0;
              const w = (Math.abs(f.seconds) / maxFactor) * 50;
              return (
                <div key={f.key}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">{f.label}</span>
                    <span className="tnum text-muted-foreground">
                      now {fmtFeature(f.key, f.value)} · typical {fmtFeature(f.key, f.typical)}
                    </span>
                  </div>
                  <div className="relative mt-1.5 h-3 rounded bg-secondary/50">
                    <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
                    <div
                      className={cn("absolute inset-y-0.5 rounded-sm", faster ? "bg-primary" : "bg-[var(--negative)]")}
                      style={faster ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }}
                    />
                  </div>
                  <div className={cn("tnum mt-0.5 text-right text-[11px]", faster ? "text-primary" : "text-[#f08a8a]")}>
                    {Math.abs(f.seconds) < 1 ? "no effect" : `${faster ? "−" : "+"}${Math.abs(Math.round(f.seconds))} s`}
                  </div>
                </div>
              );
            })}
            {data.factors.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                This model is trained on few races, so its weight in the blend is set by its back-test. Treat these as directions, not exact seconds.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Paces */}
      <SectionTitle hint="Daniels' training intensities from your current VDOT. The Plan tab steps these up as you get fitter.">Training paces from today's fitness</SectionTitle>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {(["easy", "threshold", "interval", "repetition", "race5k"] as const).map((k) => (
          <Card key={k} className="p-4">
            <div className="text-xs text-muted-foreground">{PACE_LABEL[k]}</div>
            <div className="tnum mt-1.5 text-xl font-semibold">
              {k === "easy" ? `${paceOf(data.paces.easy[0])}–${paceOf(data.paces.easy[1])}` : paceOf(data.paces[k])}
            </div>
            <div className="text-[11px] text-muted-foreground">/km</div>
          </Card>
        ))}
        <Card className="border-primary/40 p-4">
          <div className="text-xs text-primary">Goal {fmtRace(target)} pace</div>
          <div className="tnum mt-1.5 text-xl font-semibold">{paceOf(5000 / target)}</div>
          <div className="text-[11px] text-muted-foreground">/km · {fmtRace(target / 12.5)} per 400 m</div>
        </Card>
      </div>

      {/* Efforts */}
      <SectionTitle hint="All-out efforts train and test the models. One counts when it was labelled a race, or when your average HR was ≥85% of max and it's within 1.5 VDOT of your best effort within 45 days. That leaves out parkruns you jogged. Label a run as Race on its page to force it in, e.g. City2Surf.">
        Race efforts used
      </SectionTitle>
      <Card>
        <CardContent className="pt-5">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{data.efforts.filter((e: any) => e.maximal).length} all-out efforts · {data.efforts.length} candidates</span>
            <button className="text-xs text-primary hover:underline cursor-pointer" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Only all-out efforts" : "Show all candidates"}
            </button>
          </div>
          <div className="max-h-[420px] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Effort</TableHead>
                  <TableHead className="text-right">Time</TableHead>
                  <TableHead className="text-right">Watch climb</TableHead>
                  <TableHead className="text-right">Real climb</TableHead>
                  <TableHead className="text-right">Flat-adjusted</TableHead>
                  <TableHead className="text-right">Avg HR</TableHead>
                  <TableHead className="text-right">VDOT</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {effortsShown.map((e: any, i: number) => (
                  <TableRow key={e.id + e.label + i} className={cn("cursor-pointer", !e.maximal && "opacity-55")} onClick={() => navigate(`activities/${e.id}`)}>
                    <TableCell className="tnum whitespace-nowrap">{fmtDate(e.date)}</TableCell>
                    <TableCell>
                      {e.label}
                      {e.kind === "segment" && <span className="ml-1 text-[11px] text-muted-foreground">(inside a run)</span>}
                      {e.maximal && <Badge className="ml-2">all-out</Badge>}
                    </TableCell>
                    <TableCell className="tnum text-right">{fmtRace(e.time)}</TableCell>
                    <TableCell className="tnum text-right text-muted-foreground">{e.climb_raw} m</TableCell>
                    <TableCell className="tnum text-right text-muted-foreground">{e.climb_true} m</TableCell>
                    <TableCell className="tnum text-right font-medium">{fmtRace(e.flat_time)}</TableCell>
                    <TableCell className="tnum text-right text-muted-foreground">{e.avg_hr ? `${Math.round(e.avg_hr)} · ${fmtPct(e.hr_pct)}` : "–"}</TableCell>
                    <TableCell className="tnum text-right">{e.vdot.toFixed(1)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function fmtFeature(key: string, v: number | null) {
  if (v == null) return "–";
  if (key === "rhr") return `${Math.round(v)} bpm`;
  if (key === "km_week") return `${v.toFixed(1)} km/wk`;
  if (key === "runs_week") return `${v.toFixed(1)}/wk`;
  if (key === "aerobic") return `${paceOf(v)}/km`;
  return v.toFixed(1);
}

function RangeBar({ lo, hi, mid, target }: { lo: number; hi: number; mid: number; target: number }) {
  const a = Math.min(lo, target) - 20;
  const b = Math.max(hi, target) + 20;
  const pos = (t: number) => `${((b - t) / (b - a)) * 100}%`; // faster to the right
  return (
    <div className="relative mt-6 h-8">
      <div className="absolute inset-x-0 top-3 h-2 rounded-full bg-secondary" />
      <div className="absolute top-3 h-2 rounded-full bg-primary/35" style={{ left: pos(hi), right: `calc(100% - ${pos(lo)})` }} />
      <div className="absolute top-1.5 h-5 w-1 -translate-x-1/2 rounded-full bg-primary" style={{ left: pos(mid) }} />
      <div className="absolute top-0 h-8 border-l-2 border-dashed border-foreground/60" style={{ left: pos(target) }} />
      <div className="tnum absolute -top-4 -translate-x-1/2 text-[10px] text-foreground/80" style={{ left: pos(target) }}>goal {fmtRace(target)}</div>
      <div className="tnum absolute top-6 -translate-x-1/2 text-[10px] text-muted-foreground" style={{ left: pos(hi) }}>{fmtRace(hi)}</div>
      <div className="tnum absolute top-6 -translate-x-1/2 text-[10px] text-muted-foreground" style={{ left: pos(lo) }}>{fmtRace(lo)}</div>
    </div>
  );
}
