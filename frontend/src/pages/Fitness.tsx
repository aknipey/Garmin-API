import * as React from "react";
import { CartesianGrid, Cell, ComposedChart, Line, LineChart, ReferenceArea, ReferenceLine, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { Gauge, HeartPulse, Timer, Wind } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatTile } from "@/components/layout/StatTile";
import { ChartBox, Legend, axisProps, gridProps, tip } from "@/components/charts/kit";
import { Delta, EmptyChart, ErrorState, InfoTip, PageHeader, PageLoading } from "@/components/layout/bits";
import { Vo2History } from "@/components/charts/Vo2History";
import { useApi } from "@/lib/api";
import { navigate } from "@/lib/router";
import { RUN_TYPE_LABEL, fmtDate, fmtDurLabel, fmtDuration, fmtMinSec, fmtNum, fmtPace, secPerKm, toTs } from "@/lib/format";

function pct(arr: number[], q: number) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)))];
}

export default function Fitness() {
  const { data, error, loading, reload } = useApi<any>("/api/fitness");
  const [decView, setDecView] = React.useState("duration");
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <PageLoading />;

  const aer = data.aerobic;
  const pts = aer.points.map((p: any) => ({ ...p, ts: toTs(p.date), pace: secPerKm(p.speed) }));
  const trend = aer.trend.map((p: any) => ({ ts: toTs(p.date), trend: secPerKm(p.speed), date: p.date }));
  const paces = pts.map((p: any) => p.pace);
  const yLo = paces.length ? Math.floor((pct(paces, 0.02) - 10) / 15) * 15 : 0;
  const yHi = paces.length ? Math.ceil((pct(paces, 0.98) + 10) / 15) * 15 : 600;
  const now = secPerKm(aer.current);
  const d90 = secPerKm(aer.d90);
  const d365 = secPerKm(aer.d365);
  const vo2 = data.vo2max.map((v: any) => ({ ...v, ts: toTs(v.date) }));
  const vo2Latest = vo2.length ? vo2[vo2.length - 1].vo2max : null;
  const vo2YearAgo = vo2.find((v: any) => v.ts >= (vo2.length ? vo2[vo2.length - 1].ts - 365 * 864e5 : 0))?.vo2max;
  const cs = data.pace_curve.cs;
  const lastTs = pts.length ? pts[pts.length - 1].ts : 0;
  const dec = data.decoupling.map((d: any) => ({ ...d, ts: toTs(d.date), recent: lastTs - toTs(d.date) < 90 * 864e5 }));
  const curve = data.pace_curve.curve.map((c: any) => ({
    ...c, label: fmtDurLabel(c.duration), allP: secPerKm(c.all), d90P: secPerKm(c.d90), lyP: secPerKm(c.last_year),
  }));

  return (
    <div>
      <PageHeader
        eyebrow="Fitness"
        title="Is your engine getting better?"
        description="Aerobic pace, cardiac drift, pace–duration curve and critical speed."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile accent icon={<Gauge />} label={`Aerobic pace @ ${aer.band[0]}–${aer.band[1]} bpm`} value={fmtPace(aer.current, false)} unit="/km"
          info="Median grade-adjusted pace while your heart rate sits in the band, over the last 6 weeks. Change the band on the Data page."
          sub={<span className="flex flex-wrap gap-x-3"><span><Delta value={now && d90 ? d90 - now : null} digits={0} suffix=" s" /> vs 90 d</span><span><Delta value={now && d365 ? d365 - now : null} digits={0} suffix=" s" /> vs 1 yr</span></span>} />
        <StatTile icon={<Timer />} label="Critical speed" value={cs ? fmtPace(cs.cs, false) : "–"} unit="/km"
          info="The fastest pace you could sustain for a long time, roughly your threshold, fitted from your best 2–20 minute efforts (last 90 days). D′ is the distance you can run above it before tiring."
          sub={cs ? `D′ ≈ ${cs.d_prime} m · fit R² ${cs.r2}` : "Needs hard efforts of 2–20 min"} />
        <StatTile icon={<Wind />} label="VO2max (Garmin)" value={fmtNum(vo2Latest, 0)}
          sub={<span><Delta value={vo2Latest != null && vo2YearAgo != null ? vo2Latest - vo2YearAgo : null} digits={0} /> vs a year ago</span>} />
        <StatTile icon={<HeartPulse />} label="Avg decoupling (90 d)" value={fmtNum(dec.filter((d: any) => d.recent).reduce((a: number, d: any, _i: number, arr: any[]) => a + d.decoupling / arr.length, 0) || null, 1)} unit="%"
          info="Pace-to-heart-rate drift between the first and second half of steady runs of 45 minutes or more. Under 5% means you're aerobically durable at that duration."
          sub={`${dec.filter((d: any) => d.recent).length} steady runs ≥ 45 min`} />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            Aerobic pace at {aer.band[0]}–{aer.band[1]} bpm
            <InfoTip>Each dot is one run (after a 10-minute warm-up, at least 5 minutes in the band). The line is a rolling 6-week median. Higher on the chart = faster at the same effort.</InfoTip>
          </CardTitle>
          <CardDescription>Grade-adjusted, so hills don’t look like lost fitness</CardDescription>
        </CardHeader>
        <CardContent>
          <Legend className="mb-3" items={[{ label: "Single run", color: "var(--lime-dim)", dot: true }, { label: "6-week trend", color: "var(--lime)" }]} />
          {pts.length ? (
            <ChartBox height={300}>
              <ComposedChart margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis type="number" dataKey="ts" scale="time" domain={["dataMin", "dataMax"]} {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={50} />
                <YAxis type="number" dataKey="pace" reversed domain={[yLo, yHi]} allowDataOverflow {...axisProps} tickFormatter={(v) => fmtMinSec(v)} width={48} />
                <ZAxis range={[20, 20]} />
                <Tooltip cursor={{ stroke: "#3a4038" }} content={tip((d: any) => d.id ? ({
                  title: fmtDate(d.date, "long"),
                  rows: [
                    { label: "Pace in band", value: `${fmtMinSec(d.pace)} /km`, color: "var(--lime-dim)" },
                    { label: "Time in band", value: `${Math.round((d.seconds ?? 0) / 60)} min` },
                    { label: "Session", value: RUN_TYPE_LABEL[d.type] ?? d.type },
                  ],
                  footer: "Click to open the run",
                }) : ({ title: fmtDate(d.date, "long"), rows: [{ label: "6-week trend", value: `${fmtMinSec(d.trend)} /km`, color: "var(--lime)" }] }))} />
                <Scatter data={pts} dataKey="pace" fill="var(--lime-dim)" fillOpacity={0.45} isAnimationActive={false} className="cursor-pointer"
                  onClick={(d: any) => d?.id && navigate(`activities/${encodeURIComponent(d.id)}`)} />
                <Line data={trend} dataKey="trend" type="monotone" stroke="var(--lime)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ChartBox>
          ) : (
            <EmptyChart height={300}>No runs with enough time in your heart-rate band yet. Check the band on the Data page.</EmptyChart>
          )}
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Aerobic durability</CardTitle>
              <CardDescription>Cardiac drift on steady runs ≥ 45 min; lower is better</CardDescription>
            </div>
            <Tabs value={decView} onValueChange={setDecView}>
              <TabsList>
                <TabsTrigger value="duration">vs duration</TabsTrigger>
                <TabsTrigger value="time">over time</TabsTrigger>
              </TabsList>
            </Tabs>
          </CardHeader>
          <CardContent>
            <Legend className="mb-3" items={[{ label: "Last 90 days", color: "var(--lime)", dot: true }, { label: "Earlier", color: "var(--neutral-mark)", dot: true }, { label: "5% durability line", color: "var(--warning)", dashed: true }]} />
            {dec.length ? (
              <ChartBox height={260}>
                <ScatterChart margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  {decView === "duration" ? (
                    <XAxis type="number" dataKey="minutes" domain={[40, "dataMax + 10"]} {...axisProps} tickFormatter={(v) => `${v}m`} />
                  ) : (
                    <XAxis type="number" dataKey="ts" scale="time" domain={["dataMin", "dataMax"]} {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={50} />
                  )}
                  <YAxis type="number" dataKey="decoupling" {...axisProps} tickFormatter={(v) => `${v}%`} width={44} />
                  <ZAxis range={[40, 40]} />
                  <ReferenceArea y1={5} y2={100} fill="var(--warning)" fillOpacity={0.04} ifOverflow="hidden" />
                  <ReferenceLine y={5} stroke="var(--warning)" strokeDasharray="4 4" strokeOpacity={0.7} />
                  <Tooltip cursor={false} content={tip((d: any) => ({
                    title: fmtDate(d.date, "long"),
                    rows: [{ label: "Decoupling", value: `${d.decoupling.toFixed(1)}%` }, { label: "Duration", value: `${d.minutes} min` }, { label: "Session", value: RUN_TYPE_LABEL[d.type] }],
                  }))} />
                  <Scatter data={dec} isAnimationActive={false} className="cursor-pointer" onClick={(d: any) => navigate(`activities/${encodeURIComponent(d.id)}`)}>
                    {dec.map((d: any) => <Cell key={d.id} fill={d.recent ? "var(--lime)" : "var(--neutral-mark)"} stroke="var(--card)" strokeWidth={1.5} />)}
                  </Scatter>
                </ScatterChart>
              </ChartBox>
            ) : <EmptyChart height={260}>No steady runs of 45 minutes or more with heart rate yet.</EmptyChart>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              Pace–duration curve
              <InfoTip>Your best average pace for every effort length, taken from inside any run, not only whole activities. Compare your current shape with your all-time best and with the same time last year.</InfoTip>
            </CardTitle>
            <CardDescription>Best sustained pace for each effort length</CardDescription>
          </CardHeader>
          <CardContent>
            <Legend className="mb-3" items={[{ label: "All-time best", color: "var(--lime)" }, { label: "Last 90 days", color: "var(--rt-easy)" }, { label: "Same period last year", color: "var(--chart-axis)", dashed: true }]} />
            <ChartBox height={260}>
              <LineChart data={curve} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis reversed {...axisProps} domain={["dataMin - 10", "dataMax + 10"]} tickFormatter={(v) => fmtMinSec(v)} width={48} />
                <Tooltip content={tip((d: any) => ({
                  title: `Best ${fmtDurLabel(d.duration)} effort`,
                  rows: [
                    { label: "All-time", value: d.allP ? `${fmtMinSec(d.allP)} /km` : "–", color: "var(--lime)" },
                    { label: "Last 90 days", value: d.d90P ? `${fmtMinSec(d.d90P)} /km` : "–", color: "var(--rt-easy)" },
                    { label: "Last year", value: d.lyP ? `${fmtMinSec(d.lyP)} /km` : "–", color: "var(--chart-axis)" },
                  ],
                  footer: d.all_date ? `All-time best set ${fmtDate(d.all_date)}` : undefined,
                }))} />
                <Line dataKey="lyP" stroke="var(--chart-axis)" strokeDasharray="4 3" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
                <Line dataKey="d90P" stroke="var(--rt-easy)" strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: "var(--rt-easy)" }} isAnimationActive={false} connectNulls />
                <Line dataKey="allP" stroke="var(--lime)" strokeWidth={2.25} dot={{ r: 3.5, strokeWidth: 2, stroke: "var(--card)", fill: "var(--lime)" }} isAnimationActive={false} connectNulls />
              </LineChart>
            </ChartBox>
          </CardContent>
        </Card>
      </div>

      <Vo2History data={data.vo2max} />

      <div className="mt-4">
        <Card>
          <CardHeader>
            <CardTitle>Best efforts</CardTitle>
            <CardDescription>Fastest segments found inside any run (GPS distance)</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Distance</TableHead>
                  <TableHead className="text-right">All-time</TableHead>
                  <TableHead className="text-right">Pace</TableHead>
                  <TableHead className="text-right">Set on</TableHead>
                  <TableHead className="text-right">Last 90 days</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.best_efforts.map((b: any) => {
                  const meters = { "400 m": 400, "1 km": 1000, "1 mile": 1609.34, "5 km": 5000, "10 km": 10000, "Half marathon": 21097.5, Marathon: 42195 }[b.label as string] ?? 1000;
                  return (
                    <TableRow key={b.label} className="cursor-pointer" onClick={() => navigate(`activities/${encodeURIComponent(b.best.id)}`)}>
                      <TableCell className="font-medium">{b.label}</TableCell>
                      <TableCell className="text-right font-semibold text-primary">{fmtDuration(b.best.time)}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{fmtMinSec(b.best.time / (meters / 1000))} /km</TableCell>
                      <TableCell className="text-right text-muted-foreground">{fmtDate(b.best.date)}</TableCell>
                      <TableCell className="text-right">{b.best90 ? fmtDuration(b.best90.time) : "–"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

      </div>
    </div>
  );
}
