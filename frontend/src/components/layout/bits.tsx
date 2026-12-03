import * as React from "react";
import { AlertTriangle, Info, Loader2 } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        {eyebrow && <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function InfoTip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label="More info" className={cn("inline-flex text-muted-foreground/70 hover:text-foreground cursor-help", className)}>
          <Info className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent>{children}</TooltipContent>
    </Tooltip>
  );
}

export function Delta({ value, suffix = "", digits = 1, goodWhen = "up", className }: { value?: number | null; suffix?: string; digits?: number; goodWhen?: "up" | "down"; className?: string }) {
  if (value == null || !isFinite(value)) return <span className="text-muted-foreground">–</span>;
  const good = goodWhen === "up" ? value > 0 : value < 0;
  const neutral = Math.abs(value) < Math.pow(10, -digits) / 2;
  return (
    <span className={cn("tnum text-xs font-medium", neutral ? "text-muted-foreground" : good ? "text-primary" : "text-[#f08a8a]", className)}>
      {value > 0 ? "▲" : value < 0 ? "▼" : "•"} {Math.abs(value).toFixed(digits)}
      {suffix}
    </span>
  );
}

export function LoadingBlock({ height = 260 }: { height?: number }) {
  return (
    <div className="space-y-3">
      <Skeleton className="h-4 w-40" />
      <Skeleton style={{ height }} className="w-full" />
    </div>
  );
}

export function PageLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-7 w-64" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-80" />
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-10 text-center">
      <AlertTriangle className="size-6 text-warning" />
      <div className="text-sm font-medium">Couldn’t load this view</div>
      <div className="max-w-md text-xs text-muted-foreground">{message}. Is the backend running on port 8000?</div>
      {onRetry && (
        <button className="text-xs text-primary hover:underline cursor-pointer" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyChart({ children, height = 200 }: { children: React.ReactNode; height?: number }) {
  return (
    <div className="flex items-center justify-center rounded-lg border border-dashed text-center text-xs text-muted-foreground" style={{ height }}>
      <div className="max-w-xs px-6">{children}</div>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin", className)} />;
}

export function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="mb-3 mt-10 flex items-center gap-2 first:mt-0">
      <h2 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{children}</h2>
      {hint && <InfoTip>{hint}</InfoTip>}
      <div className="ml-2 h-px flex-1 bg-border" />
    </div>
  );
}
