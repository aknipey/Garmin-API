import * as React from "react";
import { Bar, BarChart, CartesianGrid, Cell, ErrorBar, Line, LineChart, ReferenceArea, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { AlarmClock, BedDouble, HeartPulse, ShieldAlert, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatTile } from "@/components/layout/StatTile";
import { ChartBox, Legend, axisProps, gridProps, tip } from "@/components/charts/kit";
import { EmptyChart, ErrorState, InfoTip, PageHeader, PageLoading, SectionTitle } from "@/components/layout/bits";
import { useApi } from "@/lib/api";
import { RUN_TYPE_COLOR, fmtClock, fmtDate, fmtNum, fmtSigned } from "@/lib/format";
import { cn } from "@/lib/utils";

const GOOD = "var(--lime)";
const BAD = "var(--negative)";

export default function Recovery() {
  const { data, error, loading, reload } = useApi<any>("/api/recovery");
  const [outcome, setOutcome] = React.useState("rhr_dev");
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <PageLoading />;

  const st = data.status;
  const variant = st.level === "critical" ? "critical" : st.level === "warning" ? "warning" : "good";
  const rhr = data.rhr.slice(-180);
  const strain = data.strain;
  const latest = strain[strain.length - 1];
  const sleep = data.sleep.map((s: any) => ({
    ...s,
    win: s.bed != null && s.wake != null ? [s.bed, s.wake + 24] : null,
  }));
  const corr = data.correlations.find((c: any) => c.key === outcome) ?? data.correlations[0];
  const lowerBetter = corr?.sense?.startsWith("lower");
  const corrData = (corr?.factors ?? []).map((f: any) => ({
    ...f,
    err: f.ci ? [Math.max(0, f.r - f.ci[0]), Math.max(0, f.ci[1] - f.r)] : [0, 0],
    good: lowerBetter ? f.r < 0 : f.r > 0,
  }));
  const unit = outcome === "rhr_dev" ? " bpm" : "%";
  const reg = data.regularity;

  return (
    <div>
      <PageHeader
        eyebrow="Recovery"
        title="How you absorb training"
        description="Resting HR, sleep, stress and Body Battery, standing in for HRV status and Training Readiness."
        actions={
          <Badge variant={variant} className="px-2.5 py-1 text-xs">
            {st.level === "good" ? <ShieldCheck /> : <ShieldAlert />} {st.label}
          </Badge>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile accent={st.level === "good"} icon={<ShieldCheck />} label="Strain score (3-day)" value={fmtNum(st.score, 2)}
          info="How unusual your resting HR (45%), stress (20%), Body Battery (20%) and sleep (15%) are compared with your own last 30 days, in standard deviations. Resting HR is compared with nights the watch tracked, using a robust spread, so one late night doesn't widen what counts as normal. Above 0.8 is elevated and above 1.5 often comes before illness or overreaching."
          sub={latest ? `RHR ${fmtSigned(latest.rhr, 1)}σ · stress ${fmtSigned(latest.stress, 1)}σ` : undefined} />
        <StatTile icon={<HeartPulse />} label="Resting HR (latest)" value={fmtNum(rhr[rhr.length - 1]?.rhr, 0)} unit="bpm"
          sub={rhr[rhr.length - 1]?.base ? `14-day baseline ${fmtNum(rhr[rhr.length - 1].base, 0)} bpm` : undefined} />
        <StatTile icon={<BedDouble />} label="Sleep · 14-night avg" value={fmtNum(reg.avg_sleep_h, 1)} unit="h" />
        <StatTile icon={<AlarmClock />} label="Sleep regularity" value={reg.bed_sd_min != null ? `±${reg.bed_sd_min}` : "–"} unit="min"
          info="Standard deviation of your bedtime over the last 14 nights. A regular schedule is linked to better recovery, often more than total sleep time."
          sub={reg.wake_sd_min != null ? `Wake time ±${reg.wake_sd_min} min` : undefined} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Strain score</CardTitle>
            <CardDescription>Early-warning composite, last 5 months</CardDescription>
          </CardHeader>
          <CardContent>
            <Legend className="mb-3" items={[{ label: "Strain", color: "var(--lime)" }, { label: "Elevated (0.8)", color: "var(--warning)", dashed: true }, { label: "Strained (1.5)", color: "var(--critical)", dashed: true }]} />
            {strain.length ? (
              <ChartBox height={230}>
                <LineChart data={strain} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={50} />
                  <YAxis {...axisProps} width={44} domain={[-2, 3]} allowDataOverflow />
                  <ReferenceArea y1={1.5} y2={3} fill="var(--critical)" fillOpacity={0.07} />
                  <ReferenceArea y1={0.8} y2={1.5} fill="var(--warning)" fillOpacity={0.05} />
                  <ReferenceLine y={0.8} stroke="var(--warning)" strokeDasharray="4 3" strokeOpacity={0.6} />
                  <ReferenceLine y={1.5} stroke="var(--critical)" strokeDasharray="4 3" strokeOpacity={0.7} />
                  <Tooltip content={tip((d: any) => ({
                    title: fmtDate(d.date, "day"),
                    rows: [
                      { label: "Strain", value: d.score.toFixed(2), color: "var(--lime)" },
                      { label: "Resting HR", value: `${fmtSigned(d.rhr, 1)}σ`, muted: true },
                      { label: "Stress", value: d.stress != null ? `${fmtSigned(d.stress, 1)}σ` : "–", muted: true },
                      { label: "Low Body Battery", value: d.bb != null ? `${fmtSigned(d.bb, 1)}σ` : "–", muted: true },
                      { label: "Short sleep", value: d.sleep != null ? `${fmtSigned(d.sleep, 1)}σ` : "–", muted: true },
                    ],
                  }))} />
                  <Line dataKey="score" stroke="var(--lime)" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ChartBox>
            ) : <EmptyChart height={230}>Needs at least 10 days of resting HR.</EmptyChart>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Resting heart rate</CardTitle>
            <CardDescription>Daily value against your rolling 14-day baseline, last 6 months</CardDescription>
          </CardHeader>
          <CardContent>
            <Legend className="mb-3" items={[{ label: "Resting HR", color: "var(--lime)" }, { label: "14-day baseline", color: "var(--chart-axis)", dashed: true }]} />
            <ChartBox height={230}>
              <LineChart data={rhr} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={50} />
                <YAxis {...axisProps} width={44} domain={["dataMin - 2", "dataMax + 2"]} allowDecimals={false} />
                <Tooltip content={tip((d: any) => ({
                  title: fmtDate(d.date, "day"),
                  rows: [
                    { label: "Resting HR", value: `${d.rhr} bpm`, color: "var(--lime)" },
                    { label: "Baseline", value: d.base ? `${d.base.toFixed(0)} bpm` : "–", color: "var(--chart-axis)" },
                  ],
                }))} />
                <Line dataKey="base" stroke="var(--chart-axis)" strokeDasharray="4 3" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
                <Line dataKey="rhr" stroke="var(--lime)" strokeWidth={1.75} dot={false} isAnimationActive={false} />
              </LineChart>
            </ChartBox>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Sleep window</CardTitle>
          <CardDescription>Bedtime to wake time, last 60 nights; hover for duration</CardDescription>
        </CardHeader>
        <CardContent>
          {sleep.length ? (
            <ChartBox height={240}>
              <BarChart data={sleep} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => fmtDate(v, "day").split(" ").slice(1).join(" ")} minTickGap={36} />
                <YAxis {...axisProps} width={52} reversed domain={[20, 34]} ticks={[20, 22, 24, 26, 28, 30, 32, 34]} tickFormatter={(v) => fmtClock(v)} allowDataOverflow />
                <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({
                  title: `Night before ${fmtDate(d.date, "day")}`,
                  rows: [
                    { label: "Asleep", value: `${d.hours.toFixed(1)} h`, color: "var(--lime)" },
                    { label: "Bedtime", value: fmtClock(d.bed) },
                    { label: "Wake", value: fmtClock(d.wake) },
                  ],
                }))} />
                <Bar dataKey="win" radius={4} isAnimationActive={false}>
                  {sleep.map((s: any) => <Cell key={s.date} fill={s.hours >= 7 ? "var(--lime)" : s.hours >= 6 ? "var(--lime-dim)" : "var(--neutral-mark)"} />)}
                </Bar>
              </BarChart>
            </ChartBox>
          ) : <EmptyChart height={240}>No sleep data received yet.</EmptyChart>}
          <Legend className="mt-3" items={[{ label: "≥ 7 h", color: "var(--lime)", dot: true }, { label: "6–7 h", color: "var(--lime-dim)", dot: true }, { label: "< 6 h", color: "var(--neutral-mark)", dot: true }]} />
        </CardContent>
      </Card>

      <SectionTitle hint="Each factor is correlated with the next morning's outcome across your whole history. Whiskers are 90% bootstrap intervals that account for day-to-day autocorrelation. The effect shows the typical difference between your top and bottom quarter days (yes vs no for on/off factors).">
        What affects your next day
      </SectionTitle>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>{corr?.label}</CardTitle>
              <CardDescription>{corr?.sense}: green bars help, red bars hurt</CardDescription>
            </div>
            <Tabs value={outcome} onValueChange={setOutcome}>
              <TabsList>
                <TabsTrigger value="rhr_dev">Resting HR</TabsTrigger>
                <TabsTrigger value="run_quality">Run quality</TabsTrigger>
              </TabsList>
            </Tabs>
          </CardHeader>
          <CardContent>
            {corrData.length ? (
              <ChartBox height={corrData.length * 34 + 30}>
                <BarChart data={corrData} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap={7}>
                  <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
                  <XAxis type="number" domain={[-0.6, 0.6]} allowDataOverflow {...axisProps} tickFormatter={(v) => v.toFixed(1)} />
                  <YAxis type="category" dataKey="label" width={210} {...axisProps} tick={{ fill: "var(--chart-ink)", fontSize: 12 }} interval={0} />
                  <ReferenceLine x={0} stroke="var(--chart-axis)" />
                  <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({
                    title: d.label,
                    rows: [
                      { label: "Correlation r", value: fmtSigned(d.r, 2) },
                      ...(d.ci ? [{ label: "90% interval", value: `${d.ci[0].toFixed(2)} to ${d.ci[1].toFixed(2)}` }] : []),
                      { label: "Typical effect", value: fmtSigned(d.effect, 1, unit) },
                      { label: "Days", value: d.n },
                    ],
                    footer: d.robust ? (d.good ? "Robust: helps recovery" : "Robust: hurts recovery") : "Not distinguishable from noise",
                  }))} />
                  <Bar dataKey="r" radius={4} isAnimationActive={false}>
                    {corrData.map((d: any) => <Cell key={d.key} fill={d.good ? GOOD : BAD} fillOpacity={d.robust ? 1 : 0.3} />)}
                    <ErrorBar dataKey="err" direction="x" width={5} stroke="var(--chart-ink)" strokeOpacity={0.7} strokeWidth={1.25} />
                  </Bar>
                </BarChart>
              </ChartBox>
            ) : <EmptyChart>Not enough overlapping days yet.</EmptyChart>}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              Recovery time by session
              <InfoTip>After each hard session: how many days until your resting HR is back within 1 bpm of the week-before baseline. 0 means it never rose.</InfoTip>
            </CardTitle>
            <CardDescription>Average days for resting HR to return to baseline</CardDescription>
          </CardHeader>
          <CardContent>
            {data.recovery_time.length ? (
              <>
                <ChartBox height={data.recovery_time.length * 40 + 30}>
                  <BarChart data={data.recovery_time} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }} barCategoryGap={9}>
                    <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
                    <XAxis type="number" {...axisProps} allowDecimals={false} tickFormatter={(v) => `${v}d`} />
                    <YAxis type="category" dataKey="label" width={130} {...axisProps} tick={{ fill: "var(--chart-ink)", fontSize: 12 }} />
                    <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({
                      title: d.label,
                      rows: [
                        { label: "Avg recovery", value: `${d.days.toFixed(1)} days`, color: RUN_TYPE_COLOR[d.type] },
                        { label: "Sessions raising RHR", value: `${Math.round(d.pct_elevated * 100)}%` },
                        { label: "Sessions", value: d.n },
                      ],
                    }))} />
                    <Bar dataKey="days" radius={4} isAnimationActive={false} label={{ position: "right", fill: "var(--chart-ink)", fontSize: 11, formatter: (v: number) => `${v.toFixed(1)}d` }}>
                      {data.recovery_time.map((d: any) => <Cell key={d.type} fill={RUN_TYPE_COLOR[d.type]} />)}
                    </Bar>
                  </BarChart>
                </ChartBox>
                <p className={cn("mt-3 text-xs leading-relaxed text-muted-foreground")}>
                  Use this to space your hard days: give your slowest-recovering session type at least {Math.max(1, Math.ceil(data.recovery_time[0].days))} easy day(s) before the next quality session.
                </p>
              </>
            ) : <EmptyChart>Needs resting HR around several hard sessions.</EmptyChart>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
