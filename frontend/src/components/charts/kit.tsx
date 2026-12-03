import * as React from "react";
import { ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";

export const axisProps = {
  tickLine: false,
  axisLine: false,
  tick: { fill: "var(--chart-axis)", fontSize: 11 },
} as const;

export const gridProps = { vertical: false, strokeDasharray: "0", stroke: "var(--chart-grid)" } as const;

export function ChartBox({ height = 260, children, className }: { height?: number; children: React.ReactElement; className?: string }) {
  return (
    <div className={cn("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

export type TipRow = { label: string; value: React.ReactNode; color?: string; muted?: boolean };

export function TipCard({ title, rows, footer }: { title?: React.ReactNode; rows: TipRow[]; footer?: React.ReactNode }) {
  return (
    <div className="min-w-[180px] rounded-lg border bg-popover/95 px-3 py-2.5 text-xs shadow-2xl backdrop-blur">
      {title && <div className="mb-1.5 font-medium text-foreground">{title}</div>}
      <div className="space-y-1">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <span className={cn("flex items-center gap-1.5", r.muted ? "text-muted-foreground/70" : "text-muted-foreground")}>
              {r.color && <span className="inline-block size-2 rounded-[3px]" style={{ background: r.color }} />}
              {r.label}
            </span>
            <span className="tnum font-medium text-foreground">{r.value}</span>
          </div>
        ))}
      </div>
      {footer && <div className="mt-2 border-t pt-1.5 text-muted-foreground">{footer}</div>}
    </div>
  );
}

/** Recharts tooltip `content` adapter: build rows from the hovered datum. */
export function tip(build: (d: any, payload: any[]) => { title?: React.ReactNode; rows: TipRow[]; footer?: React.ReactNode } | null) {
  return ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const res = build(payload[0].payload, payload);
    return res ? <TipCard {...res} /> : null;
  };
}

export function Legend({ items, className }: { items: { label: string; color: string; dashed?: boolean; dot?: boolean }[]; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground", className)}>
      {items.map((it) => (
        <span key={it.label} className="flex items-center gap-1.5">
          {it.dot ? (
            <span className="inline-block size-2 rounded-full" style={{ background: it.color }} />
          ) : it.dashed ? (
            <span className="inline-block h-0 w-3.5 border-t-2 border-dashed" style={{ borderColor: it.color }} />
          ) : (
            <span className="inline-block h-[3px] w-3.5 rounded-full" style={{ background: it.color }} />
          )}
          {it.label}
        </span>
      ))}
    </div>
  );
}

export function SwatchLegend({ items, className }: { items: { label: string; color: string }[]; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-muted-foreground", className)}>
      {items.map((it) => (
        <span key={it.label} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-[3px]" style={{ background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}
