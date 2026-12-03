import * as React from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceArea, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { BedDouble, BookOpen, ChevronDown, CalendarClock, ExternalLink, Footprints, HeartPulse, Thermometer, TrendingUp, Zap } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatTile } from "@/components/layout/StatTile";
import { ChartBox, Legend, axisProps, gridProps, tip } from "@/components/charts/kit";
import { EmptyChart, ErrorState, InfoTip, PageHeader, PageLoading, SectionTitle, Spinner } from "@/components/layout/bits";
import { api, invalidateCache, useApi } from "@/lib/api";
import { fmtDate, fmtNum } from "@/lib/format";
import { StatusContext } from "@/lib/status";
import { cn } from "@/lib/utils";

type Source = { key: string; cite: string; title: string; url: string };
type Marker = Record<string, any> & {
  key: string;
  title: string;
  metric: string;
  unit: string;
  value: number | null;
  status: "good" | "ok" | "warn" | "info" | "unknown";
  headline: string;
  findings: string[];
  caveat: string;
  sources: Source[];
  evidence: "strong" | "moderate" | "emerging";
  series?: any[];
};

const STATUS: Record<string, { label: string; variant: "good" | "warning" | "critical" | "secondary" | "outline" }> = {
  good: { label: "In the healthy range", variant: "good" },
  ok: { label: "Borderline", variant: "warning" },
  warn: { label: "Worth improving", variant: "critical" },
  info: { label: "Add birth year", variant: "secondary" },
  unknown: { label: "Not enough data", variant: "outline" },
};

const ILLNESS_STATUS: Record<string, { label: string; variant: "good" | "warning" | "critical" }> = {
  good: { label: "Normal", variant: "good" },
  ok: { label: "Slightly up", variant: "warning" },
  warn: { label: "Elevated: possible illness", variant: "critical" },
};

const EVIDENCE: Record<string, string> = {
  strong: "Strong evidence: large meta-analyses",
  moderate: "Moderate evidence: large cohorts, some confounding",
  emerging: "Emerging evidence: smaller studies",
};

const ICON: Record<string, React.ReactNode> = {
  fitness: <TrendingUp />,
  activity: <Zap />,
  steps: <Footprints />,
  rhr: <HeartPulse />,
  sleep: <BedDouble />,
  regularity: <CalendarClock />,
  illness: <Thermometer />,
};

const ordinal = (n: number) => `${n}${n % 100 >= 10 && n % 100 <= 20 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;

const monthTick = (v: string) => fmtDate(`${v}-01`, "month");

function MarkerCard({ m, children, extra }: { m: Marker; children?: React.ReactNode; extra?: React.ReactNode }) {
  const st = (m.key === "illness" ? ILLNESS_STATUS[m.status] : undefined) ?? STATUS[m.status] ?? STATUS.unknown;
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <span className="text-primary [&_svg]:size-4">{ICON[m.key]}</span>
              {m.title}
            </CardTitle>
            <CardDescription>{m.metric}</CardDescription>
          </div>
          <Badge variant={st.variant}>{st.label}</Badge>
        </div>
        <div className="mt-3 flex items-baseline gap-1.5">
          <span className="tnum text-3xl font-semibold tracking-tight">{m.value == null ? "–" : m.key === "illness" ? `${m.value > 0 ? "+" : ""}${m.value.toFixed(1)}` : m.value >= 1000 ? m.value.toLocaleString() : fmtNum(m.value, m.unit === "h" || m.key === "illness" ? 1 : 0)}</span>
          <span className="text-xs text-muted-foreground">{m.unit}</span>
        </div>
        <p className="mt-1 text-sm">{m.headline}</p>
        {extra}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {children}
        <details className="group mt-auto rounded-lg border bg-secondary/20 px-3 py-2 [&[open]]:pb-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
            <BookOpen className="size-3.5 text-primary" />
            The research · {m.sources.length} {m.sources.length === 1 ? "source" : "sources"}
            <span className="ml-auto text-[10px] uppercase tracking-wider">{m.evidence}</span>
            <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-muted-foreground">
            {m.findings?.map((f, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-[7px] size-1 shrink-0 rounded-full bg-primary/70" />
                <span>{f}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground/80">Caveat · </span>
            {m.caveat}
          </p>
          <div className="mt-3 text-[11px] text-muted-foreground">{EVIDENCE[m.evidence]}</div>
          <ul className="mt-1 space-y-0.5">
            {m.sources.map((s) => (
              <li key={s.key}>
                <a href={s.url} target="_blank" rel="noreferrer" className="group/l inline-flex items-start gap-1 text-xs text-muted-foreground hover:text-foreground">
                  <ExternalLink className="mt-0.5 size-3 shrink-0 opacity-60 group-hover/l:opacity-100" />
                  <span>
                    <span className="font-medium text-foreground/80">{s.cite}</span> · {s.title}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </details>
      </CardContent>
    </Card>
  );
}

function TrendLine({ data = [], xKey = "month", unit, band, refLine, refLabel, domain, digits = 0, height = 170, tickFmt = monthTick }: {
  data?: any[];
  xKey?: string;
  unit: string;
  band?: [number, number];
  refLine?: number;
  refLabel?: string;
  domain?: any;
  digits?: number;
  height?: number;
  tickFmt?: (v: string) => string;
}) {
  if (!data?.length) return <EmptyChart height={height}>No history yet.</EmptyChart>;
  const big = Math.max(...data.map((d) => d.value ?? 0)) >= 1000;
  return (
    <ChartBox height={height}>
      <LineChart data={data} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
        <CartesianGrid {...gridProps} />
        <XAxis dataKey={xKey} {...axisProps} tickFormatter={tickFmt} minTickGap={50} />
        <YAxis {...axisProps} width={big ? 54 : 44} tickFormatter={big ? (v: number) => `${(v / 1000).toFixed(1)}k` : undefined}
          domain={domain ?? [(d: number) => Math.floor(d - 2), (d: number) => Math.ceil(d + 2)]} allowDecimals={digits > 0} />
        {band && <ReferenceArea y1={band[0]} y2={band[1]} fill="var(--lime)" fillOpacity={0.07} />}
        {refLine != null && <ReferenceLine y={refLine} stroke="var(--chart-axis)" strokeDasharray="4 3" />}
        <Tooltip content={tip((d: any) => ({
          title: tickFmt(d[xKey]),
          rows: [{ label: refLabel ?? "Value", value: `${fmtNum(d.value, digits)} ${unit}`, color: "var(--lime)" }],
        }))} />
        <Line dataKey="value" stroke="var(--lime)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ChartBox>
  );
}

/** Hazard ratio per group from a paper, with the group you fall into highlighted. */
function RiskBars({ rows, height = 130 }: { rows: { label: string; hr: number; you: boolean }[]; height?: number }) {
  return (
    <ChartBox height={height}>
      <BarChart data={rows} margin={{ top: 14, right: 4, left: -18, bottom: 0 }}>
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="label" {...axisProps} interval={0} />
        <YAxis {...axisProps} width={44} domain={[0, 1.1]} ticks={[0, 0.5, 1]} />
        <ReferenceLine y={1} stroke="var(--chart-axis)" strokeDasharray="4 3" />
        <Tooltip cursor={{ fill: "var(--lime-soft)" }} content={tip((d: any) => ({
          title: d.label,
          rows: [{ label: "Mortality hazard vs reference", value: d.hr.toFixed(2), color: d.you ? "var(--lime)" : "var(--chart-axis)" }],
          footer: d.you ? "Your group" : undefined,
        }))} />
        <Bar dataKey="hr" radius={[3, 3, 0, 0]} isAnimationActive={false} label={{ position: "top", fontSize: 10, fill: "var(--chart-ink)", formatter: (v: number) => v.toFixed(2) }}>
          {rows.map((r, i) => (
            <Cell key={i} fill={r.you ? "var(--lime)" : "var(--chart-axis)"} fillOpacity={r.you ? 0.9 : 0.35} />
          ))}
        </Bar>
      </BarChart>
    </ChartBox>
  );
}

function AgePrompt({ onSaved }: { onSaved: () => void }) {
  const [year, setYear] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  async function save() {
    const y = Number(year);
    if (!y || y < 1920 || y > new Date().getFullYear() - 10) return setErr("Enter a four-digit year");
    setBusy(true);
    setErr(null);
    try {
      await api("/api/settings", { method: "PUT", body: JSON.stringify({ birth_year: y }) });
      invalidateCache();
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="mb-4 border-primary/30">
      <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
        <div className="flex-1 text-sm">
          <div className="font-medium">Add your birth year for age-normed results</div>
          <div className="text-xs text-muted-foreground">Fitness age, your VO2max percentile and the step plateau all depend on age. It stays in your local database.</div>
        </div>
        <div className="flex items-center gap-2">
          <Input className="w-28" inputMode="numeric" placeholder="e.g. 1998" value={year} onChange={(e) => setYear(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
          <Button onClick={save} disabled={busy}>{busy ? <Spinner /> : null} Save</Button>
        </div>
        {err && <div className="text-xs text-[#f08a8a]">{err}</div>}
      </CardContent>
    </Card>
  );
}

function IllnessHistory({ h }: { h: any }) {
  const [sel, setSel] = React.useState<string | null>(null);
  if (!h?.series?.length) return null;
  const eps: any[] = h.episodes ?? [];
  const tracked = h.series.map((d: any) => ({ ...d, tracked: d.slept ? d.rhr : null }));
  const active = eps.find((e) => e.start === sel);
  return (
    <Card className="mt-4">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Illness history · since {fmtDate(h.series[0].date, "month")}</CardTitle>
          <CardDescription>
            {h.counts.likely} likely and {h.counts.possible} possible episodes · {h.blips} shorter blips ignored
          </CardDescription>
        </div>
        <InfoTip>
          An episode needs 3+ days with resting HR 1.5+ spreads above your baseline, at least 2 of them on tracked nights.
          "Likely" also needs Body Battery or stress to be off on 2+ of those days. One- or two-day spikes (late nights, alcohol,
          a hard race) are counted as blips, not illness. These are inferred from your data, not diagnoses.
        </InfoTip>
      </CardHeader>
      <CardContent>
        <Legend className="mb-2" items={[
          { label: "Resting HR (tracked night)", color: "var(--lime)" },
          { label: "Baseline", color: "var(--chart-axis)", dashed: true },
          { label: "Alert line", color: "var(--warning)", dashed: true },
          { label: "Likely ill", color: "var(--critical)" },
          { label: "Possible", color: "var(--warning)" },
        ]} />
        <ChartBox height={220}>
          <LineChart data={tracked} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={60} />
            <YAxis {...axisProps} width={44} domain={[(d: number) => Math.floor(d - 2), (d: number) => Math.ceil(d + 2)]} allowDecimals={false} />
            {eps.map((e) => (
              <ReferenceArea key={e.start} x1={e.start} x2={e.end} ifOverflow="extendDomain"
                fill={e.confidence === "likely" ? "var(--critical)" : "var(--warning)"} fillOpacity={sel === e.start ? 0.35 : 0.16} />
            ))}
            <Tooltip content={tip((d: any) => ({
              title: fmtDate(d.date, "day"),
              rows: [
                { label: "Resting HR", value: d.rhr != null ? `${d.rhr} bpm${d.slept ? "" : " (untracked night)"}` : "–", color: "var(--lime)" },
                { label: "Baseline", value: `${d.base} bpm`, muted: true },
                { label: "Alert line (3-day avg)", value: `${d.alert} bpm`, muted: true },
              ],
            }))} />
            <Line dataKey="base" stroke="var(--chart-axis)" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
            <Line dataKey="alert" stroke="var(--warning)" strokeOpacity={0.6} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
            <Line dataKey="tracked" stroke="var(--lime)" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
          </LineChart>
        </ChartBox>
        {eps.length ? (
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {eps.map((e) => (
              <button key={e.start} onClick={() => setSel(sel === e.start ? null : e.start)}
                className={cn("rounded-lg border bg-secondary/20 p-3 text-left text-xs transition-colors hover:border-primary/40 cursor-pointer",
                  sel === e.start && "border-primary/60 bg-secondary/50")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {fmtDate(e.start, "day")}{e.end !== e.start ? ` – ${fmtDate(e.end, "day")}` : ""}
                  </span>
                  <Badge variant={e.confidence === "likely" ? "critical" : "warning"}>{e.confidence}</Badge>
                </div>
                <div className="tnum mt-1.5 text-muted-foreground">
                  {new Date(e.start).getFullYear()} · {e.days} days · peak {e.peak_rhr} bpm (+{e.peak_dev})
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  {e.elevated_days} high days · {e.abnormal_days} with low Body Battery / high stress
                  {e.after_hard && <span className="text-warning"> · right after a hard session</span>}
                </div>
              </button>
            ))}
          </div>
        ) : <p className="mt-3 text-xs text-muted-foreground">No sustained episodes found.</p>}
        {active && <p className="mt-2 text-[11px] text-muted-foreground">Highlighted on the chart: {fmtDate(active.start)} – {fmtDate(active.end)}.</p>}
      </CardContent>
    </Card>
  );
}

export default function Health() {
  const { data, error, loading, reload } = useApi<any>("/api/health");
  const { reload: reloadStatus } = React.useContext(StatusContext);
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <PageLoading />;
  if (data.empty) return <EmptyChart>No data yet. Sync from Data &amp; settings.</EmptyChart>;

  const M: Record<string, Marker> = Object.fromEntries(data.markers.map((m: Marker) => [m.key, m]));
  const fit = M.fitness, act = M.activity, steps = M.steps, rhr = M.rhr, sleep = M.sleep, reg = M.regularity, ill = M.illness;
  const sexWord = data.sex === "female" ? "women" : "men";

  return (
    <div>
      <PageHeader
        eyebrow="Health"
        title="What your watch says about long-term health"
        description="Your numbers against peer-reviewed cohort studies. Population associations, not a diagnosis."
      />

      {data.age == null && <AgePrompt onSaved={() => { reload(); reloadStatus(); }} />}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatTile accent icon={<TrendingUp />} label="Fitness age" value={fit.fitness_age_label ?? "–"} unit={fit.fitness_age_label ? "yrs" : undefined}
          info={`The age at which the average healthy Norwegian ${data.sex === "female" ? "woman" : "man"} (HUNT3, Loe 2013) has your VO2max. The norms start at the 20–29 group, so the youngest it can show is "under 25".`}
          sub={fit.percentile != null ? `${ordinal(fit.percentile)} percentile · age ${data.age}` : fit.value ? `VO2max ${fit.value}` : undefined} />
        <StatTile icon={<Zap />} label="Intensity min / week" value={fmtNum(act.value)} sub={act.value != null ? "WHO: 150–300" : undefined} />
        <StatTile icon={<Footprints />} label="Steps / day" value={steps.value != null ? steps.value.toLocaleString() : "–"} sub={steps.quartile ? `Paluch quartile ${steps.quartile} of 4` : undefined} />
        <StatTile icon={<HeartPulse />} label="Resting HR" value={fmtNum(rhr.value)} unit="bpm" sub={rhr.year_change != null ? `${rhr.year_change > 0 ? "+" : ""}${rhr.year_change} bpm vs a year ago` : undefined} />
        <StatTile icon={<CalendarClock />} label="Sleep regularity" value={fmtNum(reg.value)} unit="SRI" sub={reg.quintile ? `Windred quintile ${reg.quintile} of 5` : undefined}
          info="Sleep Regularity Index: the chance you're in the same state (asleep or awake) at any minute 24 hours apart, scaled so 100 is perfectly regular and 0 is random." />
      </div>

      <SectionTitle hint="VO2max is the single strongest predictor of all-cause mortality found in these studies, stronger than smoking or diabetes in Mandsager's cohort.">Fitness</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-2">
        <MarkerCard m={fit} extra={fit.percentile != null && (
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-md bg-secondary/50 px-2.5 py-2"><div className="text-muted-foreground">Average at {data.age}</div><div className="tnum mt-0.5 font-medium">{fit.age_mean} ml/kg/min</div></div>
            <div className="rounded-md bg-secondary/50 px-2.5 py-2"><div className="text-muted-foreground">Category (Mandsager)</div><div className="mt-0.5 font-medium">{fit.category}</div></div>
            <div className="rounded-md bg-secondary/50 px-2.5 py-2"><div className="text-muted-foreground">Mortality vs average*</div><div className="tnum mt-0.5 font-medium">{fit.rr_vs_avg < 1 ? `${Math.round((1 - fit.rr_vs_avg) * 100)}% lower` : `${Math.round((fit.rr_vs_avg - 1) * 100)}% higher`}</div></div>
          </div>
        )}>
          <div>
            <Legend className="mb-2" items={[{ label: "Best Garmin VO2max each month", color: "var(--lime)" }, ...(fit.age_mean ? [{ label: `Average for ${sexWord} your age`, color: "var(--chart-axis)", dashed: true }] : [])]} />
            <TrendLine data={fit.series} unit="ml/kg/min" refLine={fit.age_mean} refLabel="VO2max" />
            {fit.rr_vs_avg != null && <p className="mt-2 text-[11px] text-muted-foreground">*Kodama: −13% per MET above your age average.</p>}
            {fit.change && (
              <p className="mt-2 text-xs text-muted-foreground">
                Since {monthTick(fit.change.from_month)}: {fit.change.first} → {fit.change.last} ({fit.change.delta > 0 ? "+" : ""}{fit.change.delta} ml/kg/min)
              </p>
            )}
          </div>
        </MarkerCard>

        <MarkerCard m={act} extra={act.value != null && (
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-md bg-secondary/50 px-2.5 py-2"><div className="text-muted-foreground">Moderate</div><div className="tnum mt-0.5 font-medium">{act.moderate} min/wk</div></div>
            <div className="rounded-md bg-secondary/50 px-2.5 py-2"><div className="text-muted-foreground">Vigorous</div><div className="tnum mt-0.5 font-medium">{act.vigorous} min/wk</div></div>
            <div className="rounded-md bg-secondary/50 px-2.5 py-2"><div className="text-muted-foreground">Wen cohort at {act.per_day} min/day</div><div className="tnum mt-0.5 font-medium">~{act.wen_reduction}% lower mortality</div></div>
          </div>
        )}>
          <div>
            <Legend className="mb-2" items={[{ label: "Weekly intensity minutes (vigorous ×2)", color: "var(--lime)" }, { label: "WHO 150–300", color: "var(--lime-dim)" }]} />
            {act.series?.length ? (
              <ChartBox height={170}>
                <BarChart data={act.series} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="week" {...axisProps} tickFormatter={(v) => fmtDate(v, "month")} minTickGap={50} />
                  <YAxis {...axisProps} width={50} />
                  <ReferenceArea y1={150} y2={300} fill="var(--lime)" fillOpacity={0.07} />
                  <Tooltip cursor={{ fill: "var(--lime-soft)" }} content={tip((d: any) => ({ title: `Week of ${fmtDate(d.week, "day")}`, rows: [{ label: "Intensity minutes", value: `${d.value} min`, color: "var(--lime)" }] }))} />
                  <Bar dataKey="value" radius={[2, 2, 0, 0]} isAnimationActive={false}>
                    {act.series.map((r: any, i: number) => <Cell key={i} fill="var(--lime)" fillOpacity={r.value >= 150 ? 0.85 : 0.4} />)}
                  </Bar>
                </BarChart>
              </ChartBox>
            ) : <EmptyChart height={170}>No intensity minutes recorded.</EmptyChart>}
          </div>
        </MarkerCard>

        <MarkerCard m={steps}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-2 text-xs text-muted-foreground">Monthly average · shaded: plateau {steps.plateau?.[0]?.toLocaleString()}–{steps.plateau?.[1]?.toLocaleString()}</div>
              <TrendLine data={steps.series} unit="steps" band={steps.plateau} refLabel="Steps/day" height={150} />
            </div>
            <div>
              <div className="mb-2 text-xs text-muted-foreground">Paluch 2022 mortality hazard by step quartile</div>
              <RiskBars height={150} rows={(steps.quartiles ?? []).map((q: any, i: number) => ({ label: `${(q.median / 1000).toFixed(1)}k`, hr: q.hr, you: steps.quartile === i + 1 }))} />
            </div>
          </div>
        </MarkerCard>

        <MarkerCard m={rhr}>
          <div>
            <Legend className="mb-2" items={[{ label: "Monthly median", color: "var(--lime)" }, { label: "Typical adult (70 bpm)", color: "var(--chart-axis)", dashed: true }]} />
            <TrendLine data={rhr.series} unit="bpm" refLine={70} refLabel="Resting HR" domain={[(d: number) => Math.min(d - 3, 40), 75]} />
          </div>
        </MarkerCard>
      </div>

      <SectionTitle hint="Windred 2024 found regularity predicted mortality better than duration, so both are shown.">Sleep</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-2">
        <MarkerCard m={sleep}>
          <div>
            <Legend className="mb-2" items={[{ label: "Monthly median sleep", color: "var(--lime)" }, { label: "7–9 h", color: "var(--lime-dim)" }]} />
            <TrendLine data={sleep.series} unit="h" band={[7, 9]} refLabel="Sleep" digits={1} domain={[5, 10]} />
          </div>
        </MarkerCard>

        <MarkerCard m={reg}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-2 text-xs text-muted-foreground">Monthly SRI · dashed: cohort median 81</div>
              <TrendLine data={reg.series} unit="SRI" refLine={81} refLabel="SRI" height={150} domain={[40, 100]} />
            </div>
            <div>
              <div className="mb-2 text-xs text-muted-foreground">Windred 2024 hazard by SRI quintile (fully adjusted)</div>
              <RiskBars height={150} rows={(reg.quintiles ?? []).map((q: any, i: number) => ({ label: `Q${i + 1}`, hr: q.hr_full, you: reg.quintile === i + 1 }))} />
            </div>
          </div>
        </MarkerCard>
      </div>

      <SectionTitle>Short-term warning signs</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-2">
        <MarkerCard m={ill}>
          {ill.recent?.length ? (
            <div>
              <Legend className="mb-2" items={[
                { label: "Resting HR", color: "var(--lime)" },
                { label: "No tracked sleep (daytime estimate)", color: "var(--chart-axis)" },
                { label: `Your baseline ${ill.baseline} bpm`, color: "var(--chart-axis)", dashed: true },
                { label: `Alert line +${ill.threshold} (3-day avg)`, color: "var(--warning)", dashed: true },
              ]} />
              <ChartBox height={150}>
                <BarChart data={ill.recent} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => fmtDate(v, "day").split(" ").slice(0, 2).join(" ")} />
                  <YAxis {...axisProps} width={44} domain={[(d: number) => Math.floor(Math.min(d, ill.baseline) - 4), (d: number) => Math.ceil(Math.max(d, ill.baseline + ill.threshold) + 2)]} allowDecimals={false} />
                  <ReferenceLine y={ill.baseline} stroke="var(--chart-axis)" strokeDasharray="4 3" />
                  <ReferenceLine y={ill.baseline + ill.threshold} stroke="var(--warning)" strokeDasharray="4 3" strokeOpacity={0.8} />
                  <Tooltip cursor={{ fill: "var(--lime-soft)" }} content={tip((d: any) => ({
                    title: fmtDate(d.date, "day"),
                    rows: [
                      { label: "Resting HR", value: `${d.rhr} bpm`, color: d.slept ? "var(--lime)" : "var(--chart-axis)" },
                      { label: "vs baseline", value: `${d.rhr - ill.baseline > 0 ? "+" : ""}${(d.rhr - ill.baseline).toFixed(1)} bpm`, muted: true },
                    ],
                    footer: d.slept ? undefined : "No tracked sleep: Garmin estimated this from daytime HR, which runs high",
                  }))} />
                  <Bar dataKey="rhr" radius={[2, 2, 0, 0]} isAnimationActive={false}>
                    {ill.recent.map((r: any, i: number) => (
                      <Cell key={i} fill={!r.slept ? "var(--chart-axis)" : r.rhr >= ill.baseline + ill.threshold ? "var(--warning)" : "var(--lime)"} fillOpacity={r.slept ? 0.85 : 0.55} />
                    ))}
                  </Bar>
                </BarChart>
              </ChartBox>
              <p className="mt-2 text-[11px] text-muted-foreground">Your normal spread: ±{ill.sd} bpm. Alert line = 2 × spread ÷ √{ill.days}.</p>
            </div>
          ) : null}
        </MarkerCard>

        <Card>
          <CardHeader>
            <CardTitle>Left out on purpose</CardTitle>
            <CardDescription>Garmin numbers without good enough evidence, or that your watch doesn't record</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.not_used.map((n: any) => (
              <div key={n.metric} className="text-sm">
                <div className="font-medium">{n.metric}</div>
                <div className="text-xs leading-relaxed text-muted-foreground">{n.why}</div>
              </div>
            ))}
            <div className={cn("rounded-lg border border-dashed px-3 py-2 text-xs leading-relaxed text-muted-foreground")}>
              <span className="font-medium text-foreground/80">Why there's no single score · </span>
              The hazard ratios overlap: fit people walk more, sleep differently and have lower resting HR, so multiplying them would
              count the same benefit several times. Each study also adjusted for different things. Read each marker on its own.
            </div>
          </CardContent>
        </Card>
      </div>
      <IllnessHistory h={ill.history} />
    </div>
  );
}
