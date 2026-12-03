import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { ChartBox, Legend, axisProps, gridProps, tip } from "./kit";
import { fmtDate, fmtNum } from "@/lib/format";

export type PmcRow = { date: string; load?: number; ctl: number; atl: number; tsb: number; projected?: boolean };

const tipFn = tip((d: PmcRow) => ({
  title: (
    <span>
      {fmtDate(d.date, "day")} {d.projected && <span className="ml-1 text-[10px] uppercase tracking-wider text-primary">projected</span>}
    </span>
  ),
  rows: [
    { label: "Fitness (CTL)", value: fmtNum(d.ctl, 1), color: "var(--lime)" },
    { label: "Fatigue (ATL)", value: fmtNum(d.atl, 1), color: "var(--rt-easy)" },
    { label: "Form (TSB)", value: fmtNum(d.tsb, 1), color: "var(--chart-ink)" },
    ...(d.load != null ? [{ label: "Day load (TRIMP)", value: fmtNum(d.load, 0), color: "var(--neutral-mark)" }] : []),
  ],
}));

export function PmcChart({ data, height = 240, showLoad = true, splitAt }: { data: PmcRow[]; height?: number; showLoad?: boolean; splitAt?: string }) {
  const tsbVals = data.map((d) => d.tsb);
  const max = Math.max(1, ...tsbVals);
  const min = Math.min(-1, ...tsbVals);
  const off = max / (max - min);
  const rows = data.map((d) => ({ ...d, ctlA: d.projected ? null : d.ctl, ctlP: d.projected || d.date === splitAt ? d.ctl : null, atlA: d.projected ? null : d.atl, atlP: d.projected || d.date === splitAt ? d.atl : null }));
  return (
    <div>
      <Legend
        className="mb-3"
        items={[
          { label: "Fitness (CTL, 42-day)", color: "var(--lime)" },
          { label: "Fatigue (ATL, 7-day)", color: "var(--rt-easy)" },
          ...(showLoad ? [{ label: "Daily load", color: "var(--neutral-mark)" }] : []),
          ...(splitAt ? [{ label: "Projection", color: "var(--chart-axis)", dashed: true }] : []),
        ]}
      />
      <ChartBox height={height}>
        <ComposedChart data={rows} margin={{ top: 4, right: 4, left: -18, bottom: 0 }} syncId="pmc" barCategoryGap={1}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => (data.length > 150 ? fmtDate(v, "month") : fmtDate(v, "day").split(" ").slice(1).join(" "))} minTickGap={48} />
          <YAxis {...axisProps} width={44} />
          <Tooltip content={tipFn} />
          {showLoad && <Bar dataKey="load" fill="var(--neutral-mark)" opacity={0.55} radius={[2, 2, 0, 0]} isAnimationActive={false} />}
          <Line dataKey="atlA" stroke="var(--rt-easy)" strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls={false} />
          <Line dataKey="ctlA" stroke="var(--lime)" strokeWidth={2.25} dot={false} isAnimationActive={false} connectNulls={false} />
          {splitAt && <Line dataKey="atlP" stroke="var(--rt-easy)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />}
          {splitAt && <Line dataKey="ctlP" stroke="var(--lime)" strokeWidth={2.25} strokeDasharray="5 3" dot={false} isAnimationActive={false} />}
          {splitAt && <ReferenceLine x={splitAt} stroke="var(--chart-axis)" strokeDasharray="2 3" label={{ value: "today", position: "insideTopRight", fill: "var(--chart-axis)", fontSize: 10 }} />}
        </ComposedChart>
      </ChartBox>
      <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
        <span>Form (TSB) = fitness − fatigue</span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1"><span className="size-2 rounded-[3px] bg-primary" /> fresh</span>
          <span className="flex items-center gap-1"><span className="size-2 rounded-[3px] bg-[var(--negative)]" /> fatigued</span>
        </span>
      </div>
      <ChartBox height={90}>
        <ComposedChart data={rows} margin={{ top: 4, right: 4, left: -18, bottom: 0 }} syncId="pmc">
          <defs>
            <linearGradient id="tsbFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset={0} stopColor="var(--lime)" stopOpacity={0.45} />
              <stop offset={off} stopColor="var(--lime)" stopOpacity={0.08} />
              <stop offset={off} stopColor="var(--negative)" stopOpacity={0.08} />
              <stop offset={1} stopColor="var(--negative)" stopOpacity={0.45} />
            </linearGradient>
            <linearGradient id="tsbStroke" x1="0" y1="0" x2="0" y2="1">
              <stop offset={off} stopColor="var(--lime)" />
              <stop offset={off} stopColor="var(--negative)" />
            </linearGradient>
          </defs>
          <XAxis dataKey="date" hide />
          <YAxis {...axisProps} width={44} />
          <ReferenceLine y={0} stroke="var(--chart-axis)" strokeOpacity={0.5} />
          <Tooltip content={tipFn} />
          <Area dataKey="tsb" type="monotone" stroke="url(#tsbStroke)" strokeWidth={1.5} fill="url(#tsbFill)" isAnimationActive={false} />
        </ComposedChart>
      </ChartBox>
    </div>
  );
}
