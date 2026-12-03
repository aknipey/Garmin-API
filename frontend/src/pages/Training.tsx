import * as React from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, Flame, Gauge, Scale, TrendingUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import { Input, Label } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatTile } from "@/components/layout/StatTile";
import { CalendarHeatmap } from "@/components/charts/CalendarHeatmap";
import { ChartBox, Legend, SwatchLegend, axisProps, gridProps, tip } from "@/components/charts/kit";
import { ErrorState, InfoTip, PageHeader, PageLoading, SectionTitle } from "@/components/layout/bits";
import { PmcChart, type PmcRow } from "@/components/charts/Pmc";
import { RunTypeBadge } from "@/components/RunTypeBadge";
import { useApi } from "@/lib/api";
import { RUN_TYPES, RUN_TYPE_COLOR, RUN_TYPE_LABEL, fmtDate, fmtHM, fmtNum, fmtPct, parseDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const INT = [
  { key: "low", label: "Low (Z1–2)", color: "var(--int-low)" },
  { key: "mod", label: "Moderate (Z3)", color: "var(--int-mod)" },
  { key: "high", label: "High (Z4–5)", color: "var(--int-high)" },
];

function isoAdd(iso: string, days: number) {
  const d = parseDate(iso);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function project(pmc: PmcRow[], weeks: number, factor: number, taperDays: number) {
  if (!pmc.length) return [];
  const last = pmc[pmc.length - 1];
  const recent = pmc.slice(-28);
  const base = recent.reduce((a, r) => a + (r.load ?? 0), 0) / recent.length;
  let ctl = last.ctl,
    atl = last.atl;
  const out: PmcRow[] = [];
  const days = weeks * 7;
  for (let i = 1; i <= days; i++) {
    const inTaper = i > days - taperDays;
    const load = i === days ? base * 2.2 : base * factor * (inTaper ? 0.5 : 1);
    const tsb = ctl - atl;
    ctl += (load - ctl) / 42;
    atl += (load - atl) / 7;
    out.push({ date: isoAdd(last.date, i), load: Math.round(load), ctl: +ctl.toFixed(1), atl: +atl.toFixed(1), tsb: +tsb.toFixed(1), projected: true });
  }
  return out;
}

export default function Training() {
  const { data, error, loading, reload } = useApi<any>("/api/training");
  const [range, setRange] = React.useState("52");
  const [unit, setUnit] = React.useState<"km" | "min">("km");
  const [weeks, setWeeks] = React.useState(8);
  const [factor, setFactor] = React.useState(100);
  const [taper, setTaper] = React.useState(10);

  const proj = React.useMemo(() => (data ? project(data.pmc, weeks, factor / 100, taper) : []), [data, weeks, factor, taper]);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <PageLoading />;

  const n = range === "all" ? data.weekly.length : Number(range);
  const wk = data.weekly.slice(-n).map((w: any) => {
    const tot = w.low_min + w.mod_min + w.high_min || 1;
    const row: any = { ...w, lowP: w.low_min / tot, modP: w.mod_min / tot, highP: w.high_min / tot, hasHr: w.low_min + w.mod_min + w.high_min > 0 };
    RUN_TYPES.forEach((t) => (row[t] = unit === "km" ? w.type_km[t] ?? 0 : w.type_min[t] ?? 0));
    return row;
  });
  const typesPresent = RUN_TYPES.filter((t) => wk.some((w: any) => w[t] > 0));
  const avgKm = wk.reduce((a: number, w: any) => a + w.km, 0) / (wk.length || 1);
  const i4 = data.intensity_4wk;
  const lastPmc = data.pmc[data.pmc.length - 1] ?? {};
  const lastRamp = [...data.weekly].reverse().find((w: any) => w.ramp != null)?.ramp;
  const pmcView = [...data.pmc.slice(-120), ...proj];
  const raceDay = proj[proj.length - 1];
  const pmcRange = data.pmc.slice(-n * 7);

  return (
    <div>
      <PageHeader
        eyebrow="Training"
        title="How you’ve been training"
        description="Load, intensity and injury-risk signals from heart rate."
        actions={
          <Tabs value={range} onValueChange={setRange}>
            <TabsList>
              <TabsTrigger value="26">26 wk</TabsTrigger>
              <TabsTrigger value="52">52 wk</TabsTrigger>
              <TabsTrigger value="all">All</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 sm:col-span-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Scale className="size-3.5 text-primary" /> Intensity split · last 4 weeks
            <InfoTip>Share of heart-rate time in low (Z1–2), moderate (Z3) and high (Z4–5) zones. Many endurance athletes aim for about 80% low. Drifting into lots of Z3 (the “grey zone”) is a common plateau cause.</InfoTip>
          </div>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-secondary">
            {INT.map((it, i) => (
              <div key={it.key} style={{ width: `${(i4[it.key] ?? 0) * 100}%`, background: it.color }} className={cn(i > 0 && "border-l-2 border-card")} />
            ))}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {INT.map((it) => (
              <div key={it.key}>
                <div className="tnum text-xl font-semibold">{fmtPct(i4[it.key])}</div>
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="size-2 rounded-[3px]" style={{ background: it.color }} /> {it.label}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 text-xs text-muted-foreground">
            {i4.low >= 0.75 ? "Nicely polarised: most of your time is easy." : i4.mod > 0.3 ? "A lot of moderate time. Easy days may be too hard." : "Intensity is fairly high relative to easy volume."}
          </div>
        </Card>
        <StatTile icon={<TrendingUp />} label="Avg weekly distance" value={fmtNum(avgKm, 1)} unit="km" sub={`over ${wk.length} weeks`} />
        <StatTile icon={<Gauge />} label="Ramp rate" value={lastRamp != null ? `${lastRamp > 0 ? "+" : ""}${lastRamp.toFixed(1)}` : "–"} unit="CTL/wk"
          info="How fast your fitness (CTL) changed last week. Sustained ramps above about +5 per week raise injury and illness risk."
          sub={`ACWR ${fmtNum(lastPmc.acwr, 2)} · sweet spot 0.8–1.3`} />
      </div>

      <Card className="mt-4">
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Weekly volume by session type</CardTitle>
            <CardDescription>Auto-classified sessions; correct a misclassified run from its detail page</CardDescription>
          </div>
          <Tabs value={unit} onValueChange={(v) => setUnit(v as "km" | "min")}>
            <TabsList>
              <TabsTrigger value="km">Distance</TabsTrigger>
              <TabsTrigger value="min">Time</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          <SwatchLegend className="mb-3" items={typesPresent.map((t) => ({ label: RUN_TYPE_LABEL[t], color: RUN_TYPE_COLOR[t] }))} />
          <ChartBox height={280}>
            <BarChart data={wk} margin={{ top: 4, right: 4, left: -12, bottom: 0 }} barCategoryGap="18%">
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="week" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={40} />
              <YAxis {...axisProps} width={44} tickFormatter={(v) => (unit === "km" ? `${v}` : fmtHM(v))} />
              <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({
                title: `Week of ${fmtDate(d.week)}`,
                rows: typesPresent.filter((t) => d[t] > 0).reverse().map((t) => ({ label: RUN_TYPE_LABEL[t], value: unit === "km" ? `${d[t].toFixed(1)} km` : fmtHM(d[t]), color: RUN_TYPE_COLOR[t] })),
                footer: `${d.km.toFixed(1)} km running · ${fmtHM(d.minutes)} total · ${d.runs} runs`,
              }))} />
              {typesPresent.map((t, i) => (
                <Bar key={t} dataKey={t} stackId="v" fill={RUN_TYPE_COLOR[t]} stroke="var(--card)" strokeWidth={1} isAnimationActive={false}
                  radius={i === typesPresent.length - 1 ? [3, 3, 0, 0] : 0} />
              ))}
            </BarChart>
          </ChartBox>
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Intensity distribution</CardTitle>
            <CardDescription>Weekly share of heart-rate time per intensity, with the 80% easy guide</CardDescription>
          </CardHeader>
          <CardContent>
            <SwatchLegend className="mb-3" items={INT.map((i) => ({ label: i.label, color: i.color }))} />
            <ChartBox height={240}>
              <BarChart data={wk.filter((w: any) => w.hasHr)} margin={{ top: 4, right: 4, left: -12, bottom: 0 }} barCategoryGap="14%">
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="week" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={40} />
                <YAxis {...axisProps} width={44} domain={[0, 1]} ticks={[0, 0.2, 0.4, 0.6, 0.8, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
                <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({
                  title: `Week of ${fmtDate(d.week)}`,
                  rows: [
                    { label: "High (Z4–5)", value: `${fmtPct(d.highP)} · ${fmtHM(d.high_min)}`, color: "var(--int-high)" },
                    { label: "Moderate (Z3)", value: `${fmtPct(d.modP)} · ${fmtHM(d.mod_min)}`, color: "var(--int-mod)" },
                    { label: "Low (Z1–2)", value: `${fmtPct(d.lowP)} · ${fmtHM(d.low_min)}`, color: "var(--int-low)" },
                  ],
                }))} />
                <Bar dataKey="lowP" stackId="i" fill="var(--int-low)" stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="modP" stackId="i" fill="var(--int-mod)" stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="highP" stackId="i" fill="var(--int-high)" stroke="var(--card)" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <ReferenceLine y={0.8} stroke="var(--foreground)" strokeDasharray="4 3" strokeOpacity={0.7} label={{ value: "80%", position: "insideTopLeft", fill: "var(--foreground)", fontSize: 10 }} />
              </BarChart>
            </ChartBox>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Fitness, fatigue &amp; form</CardTitle>
            <CardDescription>Heart-rate training load over the selected range</CardDescription>
          </CardHeader>
          <CardContent>
            <PmcChart data={pmcRange} height={170} showLoad={false} />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Consistency</CardTitle>
          <CardDescription>Last 12 months, shaded by distance run</CardDescription>
        </CardHeader>
        <CardContent>
          <CalendarHeatmap days={data.calendar ?? []} />
        </CardContent>
      </Card>

      <SectionTitle hint="Projects your fitness, fatigue and form forward from today using the standard 42-day and 7-day load model. Adjust planned load relative to your last 4 weeks and add a taper. Race day assumes a hard effort.">
        Race-day planner
      </SectionTitle>

      <Card>
        <CardContent className="grid gap-6 p-5 lg:grid-cols-[280px_1fr]">
          <div className="space-y-6">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between"><Label>Weeks until race</Label><span className="tnum text-sm font-semibold">{weeks}</span></div>
              <Slider min={1} max={20} step={1} value={[weeks]} onValueChange={(v) => setWeeks(v[0])} />
            </div>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between"><Label>Planned load vs last 4 wk</Label><span className="tnum text-sm font-semibold">{factor}%</span></div>
              <Slider min={40} max={160} step={5} value={[factor]} onValueChange={(v) => setFactor(v[0])} />
            </div>
            <div className="space-y-2.5">
              <Label htmlFor="taper">Taper length (days at 50% load)</Label>
              <Input id="taper" type="number" min={0} max={28} value={taper} onChange={(e) => setTaper(Math.max(0, Math.min(28, Number(e.target.value) || 0)))} />
            </div>
            {raceDay && (
              <div className="rounded-lg border bg-secondary/30 p-4">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarClock className="size-3.5 text-primary" /> Race day · {fmtDate(raceDay.date, "day")}</div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                  {[["Form", raceDay.tsb], ["Fitness", raceDay.ctl], ["Fatigue", raceDay.atl]].map(([k, v]) => (
                    <div key={k as string}>
                      <div className={cn("tnum text-lg font-semibold", k === "Form" && ((v as number) > 0 ? "text-primary" : "text-[var(--negative)]"))}>{(v as number).toFixed(0)}</div>
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{k as string}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-2 text-xs text-muted-foreground">
                  {raceDay.tsb > 5 && raceDay.tsb < 25 ? "Fresh and fit: a good race-day window." : raceDay.tsb >= 25 ? "Very fresh, possibly over-tapered. Shorten the taper." : "Still carrying fatigue. Lengthen the taper or reduce load."}
                </div>
              </div>
            )}
          </div>
          <PmcChart data={pmcView} height={240} splitAt={data.pmc[data.pmc.length - 1]?.date} />
        </CardContent>
      </Card>

      <SectionTitle hint="Warning signs from the sports-science literature. None is a diagnosis; they flag weeks worth a second look.">Injury-risk signals</SectionTitle>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Ramp rate</CardTitle>
            <CardDescription>Weekly change in fitness (CTL)</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartBox height={170}>
              <BarChart data={wk} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="week" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={40} />
                <YAxis {...axisProps} width={40} />
                <ReferenceLine y={5} stroke="var(--warning)" strokeDasharray="4 3" />
                <ReferenceLine y={0} stroke="var(--chart-axis)" />
                <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({ title: `Week of ${fmtDate(d.week)}`, rows: [{ label: "CTL change", value: d.ramp != null ? d.ramp.toFixed(1) : "–" }, { label: "CTL", value: fmtNum(d.ctl, 0) }] }))} />
                <Bar dataKey="ramp" fill="var(--lime-dim)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ChartBox>
            <Legend className="mt-2" items={[{ label: "+5 / week caution", color: "var(--warning)", dashed: true }]} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Acute : chronic workload</CardTitle>
            <CardDescription>7-day vs 28-day load</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartBox height={170}>
              <LineChart data={data.pmc.slice(-n * 7)} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={40} />
                <YAxis {...axisProps} width={40} domain={[0, 2]} ticks={[0, 0.5, 0.8, 1.3, 1.5, 2]} allowDataOverflow />
                <ReferenceArea y1={0.8} y2={1.3} fill="var(--lime)" fillOpacity={0.06} />
                <ReferenceLine y={1.5} stroke="var(--critical)" strokeDasharray="4 3" />
                <Tooltip content={tip((d: any) => ({ title: fmtDate(d.date, "day"), rows: [{ label: "ACWR", value: fmtNum(d.acwr, 2), color: "var(--lime)" }] }))} />
                <Line dataKey="acwr" stroke="var(--lime)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ChartBox>
            <Legend className="mt-2" items={[{ label: "0.8–1.3 sweet spot", color: "var(--lime-dim)" }, { label: "1.5 spike", color: "var(--critical)", dashed: true }]} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Long-run share</CardTitle>
            <CardDescription>Longest run as % of weekly distance</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartBox height={170}>
              <BarChart data={wk} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="week" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={40} />
                <YAxis {...axisProps} width={48} domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
                <ReferenceLine y={0.35} stroke="var(--warning)" strokeDasharray="4 3" />
                <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({ title: `Week of ${fmtDate(d.week)}`, rows: [{ label: "Long-run share", value: fmtPct(d.long_share) }, { label: "Longest run", value: `${d.long_run_km.toFixed(1)} km` }] }))} />
                <Bar dataKey="long_share" fill="var(--rt-long)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ChartBox>
            <Legend className="mt-2" items={[{ label: "35% caution", color: "var(--warning)", dashed: true }]} />
          </CardContent>
        </Card>
      </div>

      <SectionTitle>Session mix</SectionTitle>
      <Card>
        <CardContent className="p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Sessions</TableHead>
                <TableHead className="text-right">Distance</TableHead>
                <TableHead className="text-right">Avg duration</TableHead>
                <TableHead className="text-right">Avg HR</TableHead>
                <TableHead className="w-[30%]">Share of time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.types.map((t: any) => (
                <TableRow key={t.type}>
                  <TableCell><RunTypeBadge type={t.type} /></TableCell>
                  <TableCell className="text-right">{t.count}</TableCell>
                  <TableCell className="text-right">{t.km.toLocaleString()} km</TableCell>
                  <TableCell className="text-right">{fmtHM(t.avg_min)}</TableCell>
                  <TableCell className="text-right">{t.avg_hr ?? "–"}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                        <div className="h-full rounded-full" style={{ width: `${t.share * 100}%`, background: RUN_TYPE_COLOR[t.type] }} />
                      </div>
                      <span className="tnum w-10 text-right text-xs text-muted-foreground">{fmtPct(t.share)}</span>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground"><Flame className="size-3" /> Load = Banister TRIMP from heart-rate reserve.</div>
    </div>
  );
}
