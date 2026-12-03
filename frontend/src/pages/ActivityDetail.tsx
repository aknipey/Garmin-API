import * as React from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceArea, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowLeft, Check, Clock, Flame, Gauge, HeartPulse, MapPin, TrendingUp, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { StatTile } from "@/components/layout/StatTile";
import { ChartBox, Legend, axisProps, gridProps, tip } from "@/components/charts/kit";
import { EmptyChart, ErrorState, PageLoading, Spinner } from "@/components/layout/bits";
import { api, invalidateCache, useApi } from "@/lib/api";
import { RUN_TYPES, RUN_TYPE_LABEL, fmtDate, fmtDuration, fmtDurLabel, fmtHM, fmtKm, fmtMinSec, fmtNum, fmtPace, secPerKm } from "@/lib/format";

const ZONE_COLORS = ["#3f6212", "#4d7c0f", "#65a30d", "#a3e635", "#d9f99d"];

export default function ActivityDetail({ id }: { id: string }) {
  const { data: a, error, loading, reload } = useApi<any>(`/api/activities/${encodeURIComponent(id)}`);
  const [saving, setSaving] = React.useState(false);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !a) return <PageLoading />;

  const pts = (a.stream ?? []).map((p: any) => ({ ...p, min: p.t / 60, pace: p.speed > 0.8 ? secPerKm(p.speed) : null, gapPace: p.gap > 0.8 ? secPerKm(p.gap) : null }));
  const paces = pts.map((p: any) => p.gapPace).filter(Boolean).sort((x: number, y: number) => x - y);
  const pLo = paces.length ? paces[Math.floor(paces.length * 0.02)] - 15 : 200;
  const pHi = paces.length ? paces[Math.floor(paces.length * 0.97)] + 20 : 600;
  const hasAlt = pts.some((p: any) => p.alt != null);
  const bounds: number[] = a.zone_bounds ?? [];
  const maxHr = a.max_hr ?? 200;
  const zoneEdges = [60, ...bounds, Math.max(maxHr + 5, (bounds[3] ?? 180) + 10)];
  const zones = (a.zones ?? [0, 0, 0, 0, 0]).map((s: number, i: number) => ({ zone: `Z${i + 1}`, seconds: s, i }));
  const totZ = zones.reduce((x: number, z: any) => x + z.seconds, 0) || 1;
  const moving = a.moving_s ?? a.duration_s;
  const mm = Object.entries(a.mean_max ?? {}).map(([d, v]) => ({ d: Number(d), v: v as number }));

  async function setType(t: string) {
    setSaving(true);
    try {
      await api(`/api/activities/${encodeURIComponent(id)}/type`, { method: "PUT", body: JSON.stringify({ run_type: t }) });
      invalidateCache();
      await reload();
    } finally {
      setSaving(false);
    }
  }

  const xTick = (v: number) => `${Math.round(v)}′`;

  return (
    <div>
      <Button variant="ghost" size="sm" className="-ml-2 mb-3 text-muted-foreground" onClick={() => window.history.back()}>
        <ArrowLeft /> Back
      </Button>
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">{fmtDate(a.date, "long")}{a.start_time && ` · ${a.start_time.slice(11, 16)}`}</div>
          <h1 className="text-2xl font-semibold tracking-tight">{a.name || "Activity"}</h1>
          <div className="mt-1 text-sm capitalize text-muted-foreground">{(a.sport ?? "").replace("_", " ")}</div>
        </div>
        <div className="flex items-center gap-2">
          {saving && <Spinner />}
          {a.run_type_manual && <Badge variant="outline">manual</Badge>}
          <Select value={a.run_type} onValueChange={setType}>
            <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {RUN_TYPES.map((t) => (
                <SelectItem key={t} value={t}>{RUN_TYPE_LABEL[t]}{t === a.run_type_auto ? " (auto)" : ""}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile icon={<MapPin />} label="Distance" value={fmtKm(a.distance_m, 2).replace(" km", "")} unit="km" />
        <StatTile icon={<Clock />} label="Moving time" value={fmtDuration(moving)} />
        <StatTile icon={<TrendingUp />} label="Avg pace" value={a.distance_m && moving ? fmtPace(a.distance_m / moving, false) : "–"} unit="/km" />
        <StatTile icon={<HeartPulse />} label="Avg / max HR" value={`${fmtNum(a.avg_hr, 0)}`} unit={`/ ${fmtNum(a.max_hr, 0)}`} />
        <StatTile icon={<Flame />} label="Load (TRIMP)" value={fmtNum(a.trimp, 0)} />
        <StatTile accent={!!a.band_speed} icon={<Gauge />} label="Aerobic pace" value={a.band_speed ? fmtPace(a.band_speed, false) : "–"} unit={a.band_speed ? "/km" : undefined}
          sub={a.decoupling != null ? `Decoupling ${a.decoupling.toFixed(1)}%` : a.band_seconds ? `${Math.round(a.band_seconds / 60)} min in band` : "Not enough time in band"} />
      </div>

      {a.race_checks && <RaceChecks checks={a.race_checks} maxHr={a.athlete_max_hr ?? 196} isRace={a.run_type_auto === "race"} />}

      {pts.length ? (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Heart rate, pace & elevation</CardTitle>
            <CardDescription>Hover any chart to compare the same moment across all three</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div>
              <Legend className="mb-2" items={[{ label: "Heart rate", color: "var(--negative)" }, ...ZONE_COLORS.map((c, i) => ({ label: `Z${i + 1}`, color: c, dot: true }))]} />
              <ChartBox height={170}>
                <LineChart data={pts} syncId="act" margin={{ top: 4, right: 4, left: -14, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  {zoneEdges.slice(0, 5).map((lo, i) => (
                    <ReferenceArea key={i} y1={lo} y2={zoneEdges[i + 1]} fill={ZONE_COLORS[i]} fillOpacity={0.07} ifOverflow="hidden" />
                  ))}
                  <XAxis dataKey="min" type="number" domain={["dataMin", "dataMax"]} {...axisProps} tickFormatter={xTick} hide />
                  <YAxis {...axisProps} width={48} domain={["dataMin - 5", "dataMax + 5"]} allowDecimals={false} />
                  <Tooltip content={tip((d: any) => ({ title: `${fmtDuration(d.t)} · ${(d.dist / 1000).toFixed(2)} km`, rows: [{ label: "Heart rate", value: d.hr ? `${d.hr} bpm` : "–", color: "var(--negative)" }] }))} />
                  <Line dataKey="hr" stroke="var(--negative)" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls />
                </LineChart>
              </ChartBox>
            </div>
            <div>
              <Legend className="mb-2" items={[{ label: "Grade-adjusted pace", color: "var(--lime)" }, { label: "Actual pace", color: "var(--chart-axis)" }]} />
              <ChartBox height={170}>
                <LineChart data={pts} syncId="act" margin={{ top: 4, right: 4, left: -14, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="min" type="number" domain={["dataMin", "dataMax"]} {...axisProps} tickFormatter={xTick} hide={hasAlt} />
                  <YAxis {...axisProps} width={48} reversed domain={[pLo, pHi]} allowDataOverflow tickFormatter={(v) => fmtMinSec(v)} />
                  <Tooltip content={tip((d: any) => ({
                    title: `${fmtDuration(d.t)} · ${(d.dist / 1000).toFixed(2)} km`,
                    rows: [
                      { label: "Grade-adjusted", value: d.gapPace ? `${fmtMinSec(d.gapPace)} /km` : "–", color: "var(--lime)" },
                      { label: "Actual", value: d.pace ? `${fmtMinSec(d.pace)} /km` : "–", color: "var(--chart-axis)" },
                      ...(d.cad ? [{ label: "Cadence", value: `${d.cad} spm`, muted: true }] : []),
                    ],
                  }))} />
                  <Line dataKey="pace" stroke="var(--chart-axis)" strokeWidth={1} strokeOpacity={0.7} dot={false} isAnimationActive={false} connectNulls />
                  <Line dataKey="gapPace" stroke="var(--lime)" strokeWidth={1.75} dot={false} isAnimationActive={false} connectNulls />
                </LineChart>
              </ChartBox>
            </div>
            {hasAlt && (
              <ChartBox height={110}>
                <AreaChart data={pts} syncId="act" margin={{ top: 4, right: 4, left: -14, bottom: 0 }}>
                  <defs>
                    <linearGradient id="altFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#8e968b" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#8e968b" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="min" type="number" domain={["dataMin", "dataMax"]} {...axisProps} tickFormatter={xTick} />
                  <YAxis {...axisProps} width={48} domain={["dataMin - 5", "dataMax + 5"]} tickFormatter={(v) => `${Math.round(v)}m`} />
                  <Tooltip content={tip((d: any) => ({ title: `${fmtDuration(d.t)} · ${(d.dist / 1000).toFixed(2)} km`, rows: [{ label: "Elevation", value: d.alt != null ? `${Math.round(d.alt)} m` : "–", color: "#8e968b" }] }))} />
                  <Area dataKey="alt" stroke="#8e968b" strokeWidth={1.25} fill="url(#altFill)" isAnimationActive={false} connectNulls />
                </AreaChart>
              </ChartBox>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="mt-4"><EmptyChart height={160}>No second-by-second data for this activity (summary only).</EmptyChart></div>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Time in zones</CardTitle>
            <CardDescription>Based on your zone settings</CardDescription>
          </CardHeader>
          <CardContent>
            <ChartBox height={200}>
              <BarChart data={zones} layout="vertical" margin={{ top: 0, right: 44, left: -16, bottom: 0 }} barCategoryGap={6}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="zone" {...axisProps} width={44} />
                <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={tip((d: any) => ({ title: d.zone, rows: [{ label: "Time", value: fmtHM(d.seconds / 60), color: ZONE_COLORS[d.i] }, { label: "Share", value: `${Math.round((d.seconds / totZ) * 100)}%` }] }))} />
                <Bar dataKey="seconds" radius={4} isAnimationActive={false} label={{ position: "right", fill: "var(--chart-ink)", fontSize: 11, formatter: (v: number) => `${Math.round((v / totZ) * 100)}%` }}>
                  {zones.map((z: any) => <Cell key={z.zone} fill={ZONE_COLORS[z.i]} />)}
                </Bar>
              </BarChart>
            </ChartBox>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Best efforts in this run</CardTitle>
            <CardDescription>Fastest segments by distance</CardDescription>
          </CardHeader>
          <CardContent className="p-2">
            {Object.keys(a.best_efforts ?? {}).length ? (
              <Table>
                <TableBody>
                  {Object.entries(a.best_efforts).map(([k, v]) => (
                    <TableRow key={k}>
                      <TableCell className="font-medium">{k}</TableCell>
                      <TableCell className="text-right font-semibold">{fmtDuration(v as number)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : <div className="p-4 text-xs text-muted-foreground">None</div>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Peak sustained pace</CardTitle>
            <CardDescription>Best average pace for each effort length in this run</CardDescription>
          </CardHeader>
          <CardContent className="p-2">
            {mm.length ? (
              <Table>
                <TableBody>
                  {mm.map(({ d, v }) => (
                    <TableRow key={d}>
                      <TableCell className="font-medium">{fmtDurLabel(d)}</TableCell>
                      <TableCell className="text-right font-semibold">{fmtPace(v)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : <div className="p-4 text-xs text-muted-foreground">None</div>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

type RaceCheck = { key: string; label: string; value: number; need: number; fmt: string; ok: boolean; below?: boolean };

function fmtCheck(c: { fmt: string }, v: number, maxHr: number) {
  switch (c.fmt) {
    case "pct_max": return `${Math.round(v * 100)}% max · ${Math.round(v * maxHr)} bpm`;
    case "pct": return `${Math.round(v * 100)}%`;
    case "ratio": return `${v >= 1 ? "+" : "−"}${Math.abs(Math.round((v - 1) * 100))}%`;
    case "cv": return v.toFixed(2);
    case "dur": return fmtDuration(v);
    default: return String(v);
  }
}

/** The sustained-effort race test, criterion by criterion. */
function RaceChecks({ checks, maxHr, isRace }: { checks: RaceCheck[]; maxHr: number; isRace: boolean }) {
  const passed = checks.filter((c) => c.ok).length;
  const all = passed === checks.length;
  if (!all && passed < checks.length - 2) return null; // clearly not a race effort; don't clutter easy runs
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Race effort check
          <Badge variant={all ? "default" : "outline"}>{passed}/{checks.length}</Badge>
        </CardTitle>
        <CardDescription>
          {all
            ? isRace ? "Heart rate stayed pinned near your ceiling the whole way, without the recovery dips of an interval session, so this is auto-labelled a race."
              : "Every criterion passes."
            : "Some race criteria fail. If it was a race, set the type to Race above."}
          {" "}The HR bar falls by about 3 points of max for each doubling of duration, because no one holds 88% of max for an hour.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableBody>
            {checks.map((c) => (
              <TableRow key={c.key}>
                <TableCell className="w-6 pr-0">
                  {c.ok ? <Check className="size-4 text-primary" aria-label="pass" /> : <X className="size-4 text-muted-foreground" aria-label="fail" />}
                </TableCell>
                <TableCell>{c.label}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{fmtCheck(c, c.value, maxHr)}</TableCell>
                <TableCell className="whitespace-nowrap text-right text-muted-foreground tabular-nums">
                  {c.below ? "under " : "needs "}{fmtCheck(c, c.need, maxHr)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
