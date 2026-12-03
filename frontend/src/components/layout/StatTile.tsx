import * as React from "react";
import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { InfoTip } from "./bits";
import { cn } from "@/lib/utils";

export function StatTile({
  label,
  value,
  unit,
  sub,
  info,
  spark,
  sparkKey,
  sparkReversed,
  icon,
  accent,
  className,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  sub?: React.ReactNode;
  info?: React.ReactNode;
  spark?: any[];
  sparkKey?: string;
  sparkReversed?: boolean;
  icon?: React.ReactNode;
  accent?: boolean;
  className?: string;
  onClick?: () => void;
}) {
  const id = React.useId().replace(/:/g, "");
  return (
    <Card
      className={cn("relative overflow-hidden p-4", accent && "glow-lime", onClick && "cursor-pointer transition-colors hover:border-primary/40", className)}
      onClick={onClick}
      role={onClick ? "link" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => e.key === "Enter" && onClick() : undefined}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon && <span className="text-primary [&_svg]:size-3.5">{icon}</span>}
        {label}
        {info && <InfoTip>{info}</InfoTip>}
      </div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="tnum text-[26px] font-semibold leading-none tracking-tight">{value}</span>
        {unit && <span className="text-xs text-muted-foreground">{unit}</span>}
      </div>
      {sub && <div className="mt-1.5 text-xs text-muted-foreground">{sub}</div>}
      {spark && spark.length > 1 && sparkKey && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 opacity-80">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={spark} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--lime)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--lime)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <YAxis hide domain={["dataMin", "dataMax"]} reversed={sparkReversed} />
              <Area type="monotone" dataKey={sparkKey} stroke="var(--lime)" strokeOpacity={0.55} strokeWidth={1.5} fill={`url(#g${id})`} isAnimationActive={false} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}
