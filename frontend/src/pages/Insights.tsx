import * as React from "react";
import { Bar, BarChart, CartesianGrid, Cell, ErrorBar, Line, ComposedChart, ReferenceLine, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { BookOpen, FlaskConical, TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ChartBox, Legend, SwatchLegend, axisProps, gridProps, tip } from "@/components/charts/kit";
import { EmptyChart, ErrorState, InfoTip, PageHeader, PageLoading, SectionTitle, Spinner } from "@/components/layout/bits";
import { useApi } from "@/lib/api";
import { RUN_TYPE_COLOR, RUN_TYPE_LABEL, fmtDate, fmtSigned, linfit } from "@/lib/format";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";

type Feature = {
  key: string; label: string; group: string; n: number; r: number | null; rho: number | null; partial: number | null;
  ci: [number, number] | null; p: number | null; robust: boolean; strength: string;
  terciles: { bin: string; x_lo: number; x_hi: number; mean: number; n: number }[] | null;
};

const POS = "var(--lime)";
const NEG = "var(--negative)";

function fmtFeatureX(key: string, v: number) {
  if (key === "high_share") return `${(v * 100).toFixed(0)}%`;
  if (key === "km") return `${v.toFixed(1)} km`;
  if (key === "runs") return v.toFixed(1);
  if (key === "trimp") return v.toFixed(0);
  return `${v.toFixed(0)} min`;
}

function CorrBars({ items, valueKey = "partial", onSelect, selected, height, colorFor, domain = 1 }: {
  items: any[]; valueKey?: string; onSelect?: (k: string) => void; selected?: string; height?: number;
  colorFor?: (it: any) => string; domain?: number;
}) {
  const data = items.map((f) => {
    const v = f[valueKey] ?? 0;
    return { ...f, v, err: f.ci ? [Math.max(0, v - f.ci[0]), Math.max(0, f.ci[1] - v)] : [0, 0] };
  });
  const lim = Math.max(domain === 1 ? 0.3 : 0.5, ...data.flatMap((d) => (d.ci ? [Math.abs(d.ci[0]), Math.abs(d.ci[1])] : [Math.abs(d.v)])));
  const m = domain === 1 ? Math.min(1, Math.ceil(lim * 10) / 10) : Math.ceil(lim * 2) / 2;
  return (
    <ChartBox height={height ?? Math.max(160, data.length * 30 + 30)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap={6}
        onClick={(e: any) => e?.activePayload?.[0] && onSelect?.(e.activePayload[0].payload.key ?? e.activePayload[0].payload.type)}>
        <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
        <XAxis type="number" domain={[-m, m]} {...axisProps} tickFormatter={(v) => (domain === 1 ? v.toFixed(1) : `${v > 0 ? "+" : ""}${v}%`)} />
        <YAxis type="category" dataKey="label" width={210} {...axisProps} tick={{ fill: "var(--chart-ink)", fontSize: 12 }} interval={0} />
        <ReferenceLine x={0} stroke="var(--chart-axis)" />
        <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({
          title: d.label,
          rows: [
            { label: domain === 1 ? "Partial r" : "Effect vs other runs", value: domain === 1 ? fmtSigned(d.v, 2) : fmtSigned(d.v, 2, " pp") },
            ...(d.ci ? [{ label: "90% interval", value: domain === 1 ? `${d.ci[0].toFixed(2)} to ${d.ci[1].toFixed(2)}` : `${d.ci[0].toFixed(2)} to ${d.ci[1].toFixed(2)} pp` }] : []),
            ...(d.r != null ? [{ label: "Raw r", value: fmtSigned(d.r, 2), muted: true }] : []),
            { label: "Sample", value: d.n },
          ],
          footer: d.robust ? "Interval excludes zero: robust" : "Interval crosses zero: could be noise",
        }))} />
        <Bar dataKey="v" radius={4} isAnimationActive={false} className="cursor-pointer">
          {data.map((d) => (
            <Cell key={d.key ?? d.type} fill={colorFor ? colorFor(d) : d.v >= 0 ? POS : NEG}
              fillOpacity={d.robust ? 1 : 0.32}
              stroke={selected && (d.key ?? d.type) === selected ? "var(--foreground)" : "none"} strokeWidth={1.5} />
          ))}
          <ErrorBar dataKey="err" direction="x" width={5} stroke="var(--chart-ink)" strokeOpacity={0.7} strokeWidth={1.25} />
        </Bar>
      </BarChart>
    </ChartBox>
  );
}

export default function Insights() {
  const [metric, setMetric] = React.useState("aerobic");
  const [lag, setLag] = React.useState("3");
  const [block, setBlock] = React.useState("1");
  const [group, setGroup] = React.useState("all");
  const [sel, setSel] = React.useState<string | null>(null);
  const { data, error, loading, reload } = useApi<any>(`/api/insights?metric=${metric}&lag=${lag}&block=${block}`);

  const marker = metric === "aerobic" ? "aerobic pace" : "VO2max";
  const controls = (
    <>
      <Select value={metric} onValueChange={setMetric}>
        <SelectTrigger className="w-[230px]"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="aerobic">Aerobic pace @ fixed HR</SelectItem>
          <SelectItem value="vo2max">Garmin VO2max</SelectItem>
        </SelectContent>
      </Select>
      <Select value={lag} onValueChange={setLag}>
        <SelectTrigger className="w-[175px]"><SelectValue /></SelectTrigger>
        <SelectContent>
          {[1, 2, 3, 4, 6, 8].map((l) => <SelectItem key={l} value={String(l)}>Effect after {l} wk</SelectItem>)}
        </SelectContent>
      </Select>
      <Tabs value={block} onValueChange={setBlock}>
        <TabsList>
          <TabsTrigger value="1">Per week</TabsTrigger>
          <TabsTrigger value="2">2-wk blocks</TabsTrigger>
          <TabsTrigger value="4">4-wk blocks</TabsTrigger>
        </TabsList>
      </Tabs>
    </>
  );

  const header = (
    <PageHeader
      eyebrow="The lab"
      title="What works for you"
      description={`Which training was followed by gains in your ${marker}. Correlations, adjusted for volume and starting fitness.`}
      actions={controls}
    />
  );

  if (error) return <div>{header}<ErrorState message={error} onRetry={reload} /></div>;
  if (!data) return <PageLoading />;
  if (data.insufficient)
    return (
      <div>
        {header}
        <EmptyChart height={240}>
          Only {data.series_n} measurements of {data.metric_label.toLowerCase()} so far. The lab needs at least 10, ideally a season or more of runs with heart rate.
        </EmptyChart>
      </div>
    );

  const w = data.weekly;
  const r = data.per_run;
  const feats: Feature[] = w.features.filter((f: Feature) => group === "all" || f.group === group);
  const selected: Feature | undefined = w.features.find((f: Feature) => f.key === sel) ?? feats[0];
  const unitLabel = block === "1" ? "week" : `${block}-week block`;

  // scatter + fit for selected feature
  const pts = selected ? w.rows.filter((row: any) => row[selected.key] != null).map((row: any) => ({ x: row[selected.key], y: row.change, week: row.week, noRuns: row.no_run_weeks === Number(block) })) : [];
  const fit = linfit(pts.map((p: any) => p.x), pts.map((p: any) => p.y));
  const xs = pts.map((p: any) => p.x);
  const fitLine = fit && xs.length ? [Math.min(...xs), Math.max(...xs)].map((x) => ({ x, fit: fit.intercept + fit.slope * x })) : [];

  // per-run strip plot
  const typeOrder: string[] = r.types.map((t: any) => t.type);
  const strip = (r.points ?? []).filter((p: any) => typeOrder.includes(p.type)).map((p: any, i: number) => ({
    ...p, xi: typeOrder.indexOf(p.type) + ((((i * 2654435761) % 1000) / 1000) - 0.5) * 0.55,
  }));
  const yClip = 6;

  return (
    <div>
      {header}
      {loading && <div className="-mt-3 mb-3 flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="size-3" /> Recomputing…</div>}

      {/* Findings */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data.findings.length === 0 && (
          <Card className="md:col-span-2 xl:col-span-3 p-5 text-sm text-muted-foreground">
            No robust findings with these settings. Try a longer lag or 2–4 week blocks, which average out week-to-week noise.
          </Card>
        )}
        {data.findings.map((f: any, i: number) => (
          <Card key={i} className={cn("relative overflow-hidden p-4", i === 0 && f.positive && "glow-lime")}>
            <div className="flex items-center gap-2">
              <span className={cn("grid size-7 place-items-center rounded-md", f.positive ? "bg-primary/15 text-primary" : "bg-[var(--negative)]/15 text-[var(--negative)]")}>
                {f.positive ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}
              </span>
              <Badge variant="outline" className="uppercase tracking-wider">{f.kind === "weekly" ? `per ${unitLabel}` : "per run"}</Badge>
            </div>
            <div className="mt-3 text-[14px] font-semibold leading-snug">{f.title}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{f.text}</p>
          </Card>
        ))}
      </div>

      <SectionTitle hint={`For every ${unitLabel}: the change in ${marker} from just before it to ${lag} week(s) after it, against what you did in it. Partial correlation removes the effect of total training time (for minutes features) and of starting fitness, since lower fitness tends to improve faster. Whiskers are 90% moving-block bootstrap intervals. ${unitLabel[0].toUpperCase() + unitLabel.slice(1)}s with no runs are included as zero-volume samples when your watch logged at least 4 days that week, so rest is compared against training. High-intensity share skips ${unitLabel}s with no training, where it is undefined.`}>
        Per {unitLabel} · {w.n} samples{w.n_no_runs ? ` · ${w.n_no_runs} with no runs` : ""}
      </SectionTitle>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Training features vs. {marker} change</CardTitle>
              <CardDescription>Partial correlation; click a bar to inspect it</CardDescription>
            </div>
            <Tabs value={group} onValueChange={setGroup}>
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="type">Run types</TabsTrigger>
                <TabsTrigger value="intensity">Intensity</TabsTrigger>
                <TabsTrigger value="volume">Volume</TabsTrigger>
              </TabsList>
            </Tabs>
          </CardHeader>
          <CardContent>
            <Legend className="mb-3" items={[
              { label: "Linked to bigger gains", color: POS },
              { label: "Linked to smaller gains", color: NEG },
              { label: "Faded = interval crosses zero", color: "var(--neutral-mark)" },
            ]} />
            <CorrBars items={feats} onSelect={setSel} selected={selected?.key} />
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {selected?.label ?? "Select a feature"}
              {selected && <Badge variant={selected.robust ? "default" : "outline"}>{selected.robust ? "robust" : "uncertain"}</Badge>}
            </CardTitle>
            <CardDescription>Average {marker} change after low, mid and high {unitLabel}s</CardDescription>
          </CardHeader>
          <CardContent>
            {selected?.terciles ? (
              <ChartBox height={190}>
                <BarChart data={selected.terciles} margin={{ top: 16, right: 8, left: -14, bottom: 0 }} barCategoryGap="28%">
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="bin" {...axisProps} tickFormatter={(b) => `${b} third`} />
                  <YAxis {...axisProps} tickFormatter={(v) => `${v.toFixed(1)}%`} width={52} />
                  <ReferenceLine y={0} stroke="var(--chart-axis)" />
                  <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({
                    title: `${d.bin} third of ${unitLabel}s`,
                    rows: [
                      { label: "Range", value: `${fmtFeatureX(selected.key, d.x_lo)} – ${fmtFeatureX(selected.key, d.x_hi)}` },
                      { label: `Avg ${marker} change`, value: fmtSigned(d.mean, 2, "%") },
                      { label: "Samples", value: d.n },
                    ],
                  }))} />
                  <Bar dataKey="mean" radius={4} isAnimationActive={false} label={{ position: "top", fill: "var(--chart-ink)", fontSize: 11, formatter: (v: number) => fmtSigned(v, 1, "%") }}>
                    {selected.terciles.map((t, i) => <Cell key={t.bin} fill={["#4d7c0f", "#84cc16", "#d9f99d"][i]} />)}
                  </Bar>
                </BarChart>
              </ChartBox>
            ) : <EmptyChart height={190}>Not enough samples</EmptyChart>}
            {selected && (
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                {[
                  ["Partial r", fmtSigned(selected.partial, 2)],
                  ["Raw r", fmtSigned(selected.r, 2)],
                  ["Spearman ρ", fmtSigned(selected.rho, 2)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg border bg-secondary/30 py-2">
                    <div className="tnum text-base font-semibold">{v}</div>
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{k}</div>
                  </div>
                ))}
              </div>
            )}
            {selected && (
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                Effect size is <span className="font-medium text-foreground">{selected.strength}</span>
                {selected.ci && <> (90% interval {selected.ci[0].toFixed(2)} to {selected.ci[1].toFixed(2)})</>}, n = {selected.n}.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <CardTitle>{selected?.label} vs. {marker} change</CardTitle>
            <CardDescription>Each dot is one {unitLabel} (grey: no runs); the line is the least-squares fit</CardDescription>
          </CardHeader>
          <CardContent>
            {selected && (
              <ChartBox height={260}>
                <ComposedChart margin={{ top: 8, right: 12, left: -10, bottom: 4 }}>
                  <CartesianGrid stroke="var(--chart-grid)" />
                  <XAxis type="number" dataKey="x" domain={["auto", "auto"]} {...axisProps} tickFormatter={(v) => fmtFeatureX(selected.key, v)} />
                  <YAxis type="number" dataKey="y" {...axisProps} tickFormatter={(v) => `${v.toFixed(0)}%`} width={46} />
                  <ReferenceLine y={0} stroke="var(--chart-axis)" strokeOpacity={0.6} />
                  <Tooltip cursor={false} content={tip((d: any) => d.week ? ({
                    title: `${unitLabel === "week" ? "Week of" : "Block from"} ${fmtDate(d.week)}`,
                    rows: [
                      { label: selected.label, value: fmtFeatureX(selected.key, d.x) },
                      { label: `${marker} change`, value: fmtSigned(d.y, 2, "%") },
                    ],
                    footer: d.noRuns ? `No runs this ${unitLabel}` : undefined,
                  }) : null)} />
                  <Scatter data={pts.filter((p: any) => !p.noRuns)} fill="var(--lime)" fillOpacity={0.55} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
                  <Scatter data={pts.filter((p: any) => p.noRuns)} fill="var(--chart-axis)" fillOpacity={0.6} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
                  <Line data={fitLine} dataKey="fit" stroke="var(--foreground)" strokeWidth={2} dot={false} isAnimationActive={false} legendType="none" />
                </ComposedChart>
              </ChartBox>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              Relative contribution of each run type
              <InfoTip>Ridge regression of the {marker} change on minutes of every run type at once (standardised), plus starting fitness as a control. Bars compare run types against each other while holding the others constant.</InfoTip>
            </CardTitle>
            <CardDescription>
              Joint model · explains {w.model ? `${Math.round(w.model.r2 * 100)}%` : "–"} of the variance
            </CardDescription>
          </CardHeader>
          <CardContent>
            {w.model ? (
              <ChartBox height={Math.max(180, w.model.coefficients.length * 30 + 20)}>
                <BarChart data={w.model.coefficients} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap={6}>
                  <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
                  <XAxis type="number" {...axisProps} tickFormatter={(v) => v.toFixed(1)} />
                  <YAxis type="category" dataKey="label" width={170} {...axisProps} tick={{ fill: "var(--chart-ink)", fontSize: 12 }} interval={0} />
                  <ReferenceLine x={0} stroke="var(--chart-axis)" />
                  <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({ title: d.label, rows: [{ label: "Standardised β", value: fmtSigned(d.beta, 2) }], footer: d.control ? "Control variable, not a training choice" : undefined }))} />
                  <Bar dataKey="beta" radius={4} isAnimationActive={false}>
                    {w.model.coefficients.map((c: any) => (
                      <Cell key={c.key} fill={c.control ? "var(--neutral-mark)" : RUN_TYPE_COLOR[c.key.replace("type:", "")] ?? POS} />
                    ))}
                  </Bar>
                </BarChart>
              </ChartBox>
            ) : <EmptyChart>Not enough weeks for the joint model yet.</EmptyChart>}
          </CardContent>
        </Card>
      </div>

      <SectionTitle hint={`For each run: median ${marker} 1 to ${1 + Number(lag)} weeks after it, compared with the 4 weeks before. The effect is versus all your other runs, after removing the influence of training volume in the surrounding ±2 weeks and of starting fitness.`}>
        Per run · {r.n} runs
      </SectionTitle>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Fitness change after each run type</CardTitle>
            <CardDescription>Adjusted difference vs. other runs, in percentage points of {marker}</CardDescription>
          </CardHeader>
          <CardContent>
            <SwatchLegend className="mb-3" items={r.types.map((t: any) => ({ label: `${t.label} (${t.n})`, color: RUN_TYPE_COLOR[t.type] }))} />
            {r.types.length ? (
              <CorrBars items={r.types.map((t: any) => ({ ...t, partial: t.effect }))} domain={2} colorFor={(d) => RUN_TYPE_COLOR[d.type]} />
            ) : <EmptyChart>Not enough runs yet.</EmptyChart>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Distribution by run type</CardTitle>
            <CardDescription>Every run’s adjusted {marker} change (clipped at ±{yClip}%); click a dot to open the run</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartBox height={300}>
              <ScatterChart margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis type="number" dataKey="xi" domain={[-0.6, typeOrder.length - 0.4]} ticks={typeOrder.map((_, i) => i)} tickFormatter={(i) => RUN_TYPE_LABEL[typeOrder[i]] ?? ""} {...axisProps} interval={0} />
                <YAxis type="number" dataKey="adjc" domain={[-yClip, yClip]} {...axisProps} tickFormatter={(v) => `${v}%`} width={44} />
                <ZAxis range={[22, 22]} />
                <ReferenceLine y={0} stroke="var(--chart-axis)" />
                <Tooltip cursor={false} content={tip((d: any) => ({
                  title: `${RUN_TYPE_LABEL[d.type]} · ${fmtDate(d.date)}`,
                  rows: [
                    { label: "Adjusted change", value: fmtSigned(d.adj, 2, "%") },
                    { label: "Raw change", value: fmtSigned(d.change, 2, "%"), muted: true },
                    { label: "Duration", value: `${Math.round(d.duration_min)} min` },
                  ],
                  footer: "Click to open",
                }))} />
                <Scatter data={strip.map((s: any) => ({ ...s, adjc: Math.max(-yClip, Math.min(yClip, s.adj)) }))} isAnimationActive={false}
                  onClick={(d: any) => d?.id && navigate(`activities/${encodeURIComponent(d.id)}`)} className="cursor-pointer">
                  {strip.map((s: any) => <Cell key={s.id} fill={RUN_TYPE_COLOR[s.type]} fillOpacity={0.6} />)}
                </Scatter>
              </ScatterChart>
            </ChartBox>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Run characteristics vs. later fitness</CardTitle>
          <CardDescription>Partial correlations per run, controlling for surrounding volume and starting fitness</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <CorrBars items={r.features} />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Feature</TableHead>
                <TableHead className="text-right">Partial r</TableHead>
                <TableHead className="text-right">90% CI</TableHead>
                <TableHead className="text-right">n</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.features.map((f: any) => (
                <TableRow key={f.key}>
                  <TableCell className="font-medium">{f.label}</TableCell>
                  <TableCell className={cn("text-right", f.robust && (f.partial > 0 ? "text-primary" : "text-[var(--negative)]"))}>{fmtSigned(f.partial, 2)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{f.ci ? `${f.ci[0].toFixed(2)} – ${f.ci[1].toFixed(2)}` : "–"}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{f.n}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>All weekly features</CardTitle>
          <CardDescription>Table view of the per-{unitLabel} analysis</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Feature</TableHead>
                <TableHead className="text-right">Partial r</TableHead>
                <TableHead className="text-right">Raw r</TableHead>
                <TableHead className="text-right">Spearman ρ</TableHead>
                <TableHead className="text-right">90% CI</TableHead>
                <TableHead className="text-right">Low → high third</TableHead>
                <TableHead className="text-right">Verdict</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {w.features.map((f: Feature) => (
                <TableRow key={f.key} className="cursor-pointer" onClick={() => { setSel(f.key); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  <TableCell className="font-medium">{f.label}</TableCell>
                  <TableCell className={cn("text-right font-medium", f.robust && ((f.partial ?? 0) > 0 ? "text-primary" : "text-[var(--negative)]"))}>{fmtSigned(f.partial, 2)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{fmtSigned(f.r, 2)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{fmtSigned(f.rho, 2)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{f.ci ? `${f.ci[0].toFixed(2)} – ${f.ci[1].toFixed(2)}` : "–"}</TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {f.terciles ? `${fmtSigned(f.terciles[0].mean, 1, "%")} → ${fmtSigned(f.terciles[2].mean, 1, "%")}` : "–"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Badge variant={f.robust ? "default" : "outline"}>{f.robust ? f.strength : "uncertain"}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="mt-4 border-dashed bg-transparent">
        <CardContent className="flex gap-4 p-5">
          <BookOpen className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            <div className="text-sm font-medium text-foreground">How to read this</div>
            <p>
              <FlaskConical className="mr-1 inline size-3.5 text-primary" />
              This is an observational analysis of <em>your</em> history, not a controlled experiment. A robust link means the pattern is unlikely to be noise,
              not that it is the cause. Blocks with lots of long runs are often also blocks with good sleep and no illness.
            </p>
            <p>
              The fitness marker is your grade-adjusted pace inside a fixed easy heart-rate band (set on the Data page), measured on every run, or Garmin’s VO2max estimate.
              Runs without heart rate, and weeks without enough measurements around them, are skipped. Run types are auto-classified; you can correct any run from its detail page.
            </p>
            <p>Use 2–4 week blocks and a 3–6 week lag for the most stable answers. Training adaptations take weeks, and single weeks are noisy.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
