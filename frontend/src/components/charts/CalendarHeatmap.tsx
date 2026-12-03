import * as React from "react";
import { TipCard } from "./kit";
import { RUN_TYPE_LABEL, fmtDate, parseDate } from "@/lib/format";

type Day = { date: string; km: number; load: number; types: string[] };

const STEPS = ["var(--secondary)", "#2f4a12", "#4d7c0f", "#76b414", "#a3e635", "#d9f99d"];

function level(km: number, load: number) {
  if (km <= 0 && load <= 0) return 0;
  if (km <= 0) return 1;
  if (km < 6) return 2;
  if (km < 11) return 3;
  if (km < 18) return 4;
  return 5;
}

export function CalendarHeatmap({ days }: { days: Day[] }) {
  const [hover, setHover] = React.useState<{ d: Day; x: number; y: number } | null>(null);
  const weeks: Day[][] = [];
  days.forEach((d, i) => {
    if (i % 7 === 0) weeks.push([]);
    weeks[weeks.length - 1].push(d);
  });
  const months: { idx: number; label: string }[] = [];
  weeks.forEach((w, i) => {
    const first = parseDate(w[0].date);
    if (i === 0 || first.getDate() <= 7) months.push({ idx: i, label: fmtDate(w[0].date, "month").split(" ")[0] });
  });
  const cell = 13,
    gap = 3;
  const wrapRef = React.useRef<HTMLDivElement>(null);
  return (
    <div className="relative" ref={wrapRef}>
      <div className="overflow-x-auto pb-1">
        <svg width={weeks.length * (cell + gap) + 28} height={7 * (cell + gap) + 20} className="block">
          {["Mon", "Wed", "Fri"].map((l, i) => (
            <text key={l} x={0} y={20 + (i * 2) * (cell + gap) + cell - 2} className="fill-[var(--chart-axis)] text-[10px]">
              {l}
            </text>
          ))}
          {months.map((m) => (
            <text key={m.idx} x={28 + m.idx * (cell + gap)} y={10} className="fill-[var(--chart-axis)] text-[10px]">
              {m.label}
            </text>
          ))}
          {weeks.map((w, wi) =>
            w.map((d, di) => (
              <rect
                key={d.date}
                x={28 + wi * (cell + gap)}
                y={18 + di * (cell + gap)}
                width={cell}
                height={cell}
                rx={3}
                fill={STEPS[level(d.km, d.load)]}
                className="cursor-pointer transition-opacity hover:opacity-80"
                stroke={hover?.d.date === d.date ? "var(--foreground)" : "none"}
                strokeWidth={1.5}
                onMouseEnter={(e) => {
                  const r = wrapRef.current!.getBoundingClientRect();
                  const t = (e.target as SVGRectElement).getBoundingClientRect();
                  setHover({ d, x: t.left - r.left + cell / 2, y: t.top - r.top });
                }}
                onMouseLeave={() => setHover(null)}
              />
            )),
          )}
        </svg>
      </div>
      <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
        Less
        {STEPS.map((c) => (
          <span key={c} className="inline-block size-[11px] rounded-[3px]" style={{ background: c }} />
        ))}
        More
      </div>
      {hover && (
        <div className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full" style={{ left: hover.x, top: hover.y - 6 }}>
          <TipCard
            title={fmtDate(hover.d.date, "long")}
            rows={[
              { label: "Running", value: `${hover.d.km.toFixed(1)} km` },
              { label: "Load", value: hover.d.load },
              ...(hover.d.types.length ? [{ label: "Sessions", value: hover.d.types.map((t) => RUN_TYPE_LABEL[t] ?? t).join(", ") }] : []),
            ]}
          />
        </div>
      )}
    </div>
  );
}
