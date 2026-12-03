import { RUN_TYPE_COLOR, RUN_TYPE_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

export function RunTypeBadge({ type, className }: { type?: string | null; className?: string }) {
  const t = type ?? "easy";
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-md border bg-secondary/50 px-2 py-0.5 text-[11px] font-medium text-foreground/90", className)}>
      <span className="size-2 rounded-full" style={{ background: RUN_TYPE_COLOR[t] ?? "var(--neutral-mark)" }} />
      {RUN_TYPE_LABEL[t] ?? t}
    </span>
  );
}
