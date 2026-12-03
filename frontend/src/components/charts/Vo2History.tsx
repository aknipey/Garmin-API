import * as React from "react";
import { Area, ComposedChart, CartesianGrid, ReferenceDot, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChartBox, Legend, axisProps, gridProps, tip } from "./kit";
import { Delta, EmptyChart, InfoTip } from "@/components/layout/bits";
import { fmtDate, toTs } from "@/lib/format";

type Pt = { date: string; vo2max: number };

export function Vo2History({ data }: { data: Pt[] }) {
  const [range, setRange] = React.useState("all");
  const all = React.useMemo(() => data.map((d) => ({ ...d, ts: toTs(d.date) })), [data]);
  const lastTs = all.length ? all[all.length - 1].ts : 0;
  const days = range === "all" ? Infinity : Number(range) * 365;
  const pts = all.filter((p) => lastTs - p.ts <= days * 864e5);

  if (!all.length)
    return (
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>VO2max history</CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyChart height={220}>No VO2max readings yet. They arrive through the Garmin API (user metrics) or from the MaxMetData files in a Garmin data export.</EmptyChart>
        </CardContent>
      </Card>
    );

  const vals = pts.map((p) => p.vo2max);
  const peak = pts.reduce((a, b) => (b.vo2max > a.vo2max ? b : a), pts[0]);
  const low = pts.reduce((a, b) => (b.vo2max < a.vo2max ? b : a), pts[0]);
  const current = all[all.length - 1];
  const first = pts[0];
  const yearAgo = all.find((p) => p.ts >= lastTs - 365 * 864e5);
  const lo = Math.floor(Math.min(...vals)) - 2;
  const hi = Math.ceil(Math.max(...vals)) + 2;

  // yearly averages across the whole history
  const years = new Map<number, number[]>();
  all.forEach((p) => {
    const y = Number(p.date.slice(0, 4));
    years.set(y, [...(years.get(y) ?? []), p.vo2max]);
  });
  const yearly = [...years.entries()].map(([y, v]) => ({ y, avg: v.reduce((a, b) => a + b, 0) / v.length, max: Math.max(...v) }));

  return (
    <Card className="mt-4">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-1.5">
            VO2max history
            <InfoTip>Garmin’s running VO2max estimate, from pace and heart rate on outdoor runs. It moves in whole steps and lags real changes by a week or two; the aerobic pace marker above reacts faster.</InfoTip>
          </CardTitle>
          <CardDescription>
            {all.length} readings · {fmtDate(all[0].date)} – {fmtDate(current.date)}
          </CardDescription>
        </div>
        <Tabs value={range} onValueChange={setRange}>
          <TabsList>
            <TabsTrigger value="1">1 yr</TabsTrigger>
            <TabsTrigger value="2">2 yr</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent>
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { k: "Current", v: current.vo2max, sub: <><Delta value={yearAgo ? current.vo2max - yearAgo.vo2max : null} digits={0} /> <span className="text-muted-foreground">vs 1 yr ago</span></> },
            { k: "Peak", v: peak.vo2max, sub: <span className="text-muted-foreground">{fmtDate(peak.date)}</span> },
            { k: "Lowest", v: low.vo2max, sub: <span className="text-muted-foreground">{fmtDate(low.date)}</span> },
            { k: "Change over range", v: `${current.vo2max - first.vo2max >= 0 ? "+" : ""}${(current.vo2max - first.vo2max).toFixed(0)}`, sub: <span className="text-muted-foreground">since {fmtDate(first.date, "month")}</span> },
          ].map((s) => (
            <div key={s.k} className="rounded-lg border bg-secondary/30 px-3 py-2.5">
              <div className="text-[11px] font-medium text-muted-foreground">{s.k}</div>
              <div className="tnum mt-1 text-xl font-semibold">{typeof s.v === "number" ? s.v.toFixed(0) : s.v}</div>
              <div className="mt-0.5 text-xs">{s.sub}</div>
            </div>
          ))}
        </div>
        <Legend className="mb-3" items={[{ label: "VO2max", color: "var(--lime)" }, { label: "Peak", color: "var(--foreground)", dot: true }, { label: "Current level", color: "var(--chart-axis)", dashed: true }]} />
        <ChartBox height={280}>
          <ComposedChart data={pts} margin={{ top: 16, right: 12, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id="vo2Fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--lime)" stopOpacity={0.22} />
                <stop offset="100%" stopColor="var(--lime)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid {...gridProps} />
            <XAxis type="number" dataKey="ts" scale="time" domain={["dataMin", "dataMax"]} {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={56} />
            <YAxis {...axisProps} domain={[lo, hi]} allowDecimals={false} width={44} />
            <ReferenceLine y={current.vo2max} stroke="var(--chart-axis)" strokeDasharray="4 3" strokeOpacity={0.7} />
            <Tooltip content={tip((d: any) => ({ title: fmtDate(d.date, "long"), rows: [{ label: "VO2max", value: d.vo2max.toFixed(0), color: "var(--lime)" }] }))} />
            <Area type="stepAfter" dataKey="vo2max" stroke="var(--lime)" strokeWidth={2} fill="url(#vo2Fill)" baseValue={lo} isAnimationActive={false} dot={false} />
            <ReferenceDot x={peak.ts} y={peak.vo2max} r={4.5} fill="var(--foreground)" stroke="var(--card)" strokeWidth={2}
              label={{ value: `Peak ${peak.vo2max.toFixed(0)}`, position: "top", fill: "var(--foreground)", fontSize: 11 }} />
          </ComposedChart>
        </ChartBox>
        {yearly.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {yearly.map((y) => (
              <div key={y.y} className="rounded-md border px-2.5 py-1.5 text-xs">
                <span className="font-medium">{y.y}</span>
                <span className="tnum ml-2 text-muted-foreground">avg {y.avg.toFixed(1)} · best {y.max.toFixed(0)}</span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
