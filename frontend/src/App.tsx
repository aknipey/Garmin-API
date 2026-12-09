import * as React from "react";
import { Activity, CalendarDays, Database, Flame, FlaskConical, HeartPulse, LayoutDashboard, ShieldPlus, ListChecks, Timer, TrendingUp } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getServer, isNative, useApi } from "@/lib/api";
import { navigate, useRoute } from "@/lib/router";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { StatusContext, type Status } from "@/lib/status";
import Overview from "@/pages/Overview";
import Fitness from "@/pages/Fitness";
import Training from "@/pages/Training";
import Recovery from "@/pages/Recovery";
import Insights from "@/pages/Insights";
import Activities from "@/pages/Activities";
import ActivityDetail from "@/pages/ActivityDetail";
import DataPage from "@/pages/Data";
import Race from "@/pages/Race";
import Plan from "@/pages/Plan";
import Health from "@/pages/Health";
import Connect from "@/pages/Connect";

const NAV = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "insights", label: "What works", icon: FlaskConical, badge: "Lab" },
  { key: "fitness", label: "Fitness", icon: TrendingUp },
  { key: "training", label: "Training", icon: Flame },
  { key: "plan", label: "Plan", icon: CalendarDays },
  { key: "race", label: "Race predictor", icon: Timer },
  { key: "recovery", label: "Recovery", icon: HeartPulse },
  { key: "health", label: "Health", icon: ShieldPlus, badge: "Research" },
  { key: "activities", label: "Activities", icon: ListChecks },
  { key: "data", label: "Data & settings", icon: Database },
];

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground shadow-[0_0_24px_-4px_rgb(163_230_53/0.6)]">
        <Activity className="size-[18px]" strokeWidth={2.5} />
      </div>
      <div className="leading-tight">
        <div className="text-[15px] font-semibold tracking-tight">Pacelab</div>
        <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Training insights</div>
      </div>
    </div>
  );
}

export default function App() {
  const route = useRoute();
  const [server, setServerState] = React.useState(getServer);
  const needsServer = isNative && !server;
  const { data: status, error: statusError, reload } = useApi<Status>(needsServer ? null : "/api/status");
  const page = route.page;

  if (isNative && (needsServer || (statusError && !status))) {
    return <Connect error={statusError} onConnected={() => {
      setServerState(getServer());
      reload();
    }} />;
  }

  let content: React.ReactNode;
  if (status && !status.has_data && page !== "data") {
    content = <DataPage firstRun />;
  } else {
    switch (page) {
      case "fitness":
        content = <Fitness />;
        break;
      case "training":
        content = <Training />;
        break;
      case "plan":
        content = <Plan />;
        break;
      case "race":
        content = <Race />;
        break;
      case "recovery":
        content = <Recovery />;
        break;
      case "health":
        content = <Health />;
        break;
      case "insights":
        content = <Insights />;
        break;
      case "activities":
        content = route.param ? <ActivityDetail id={route.param} /> : <Activities />;
        break;
      case "data":
        content = <DataPage />;
        break;
      default:
        content = <Overview />;
    }
  }

  return (
    <TooltipProvider delayDuration={150}>
      <StatusContext.Provider value={{ status, reload }}>
        <div className="min-h-screen lg:pl-[248px]">
          {/* Sidebar */}
          <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r bg-sidebar px-4 py-5 lg:flex">
            <Logo />
            <nav className="mt-8 flex flex-col gap-0.5">
              {NAV.map((n) => {
                const active = page === n.key || (page === "" && n.key === "overview");
                return (
                  <button
                    key={n.key}
                    onClick={() => navigate(n.key)}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors cursor-pointer",
                      active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                    )}
                  >
                    {active && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" />}
                    <n.icon className={cn("size-4", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
                    {n.label}
                    {n.badge && (
                      <span className="ml-auto rounded bg-primary/15 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-primary">{n.badge}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="mt-auto rounded-lg border bg-card/60 p-3 text-xs">
              <div className="flex items-center gap-2">
                <span className={cn("size-2 rounded-full", status?.garmin?.synced_through ? "bg-primary" : "bg-muted-foreground/50")} />
                <span className="font-medium">{status?.garmin?.synced_through ? "Garmin connected" : status?.has_data ? "Local data" : "No data yet"}</span>
              </div>
              <div className="mt-1.5 text-muted-foreground">
                {status?.counts?.activities ?? 0} activities
                {status?.range && (
                  <>
                    <br />
                    {fmtDate(status.range[0], "month")} – {fmtDate(status.range[1], "month")}
                  </>
                )}
              </div>
              <div className="mt-2 text-[10px] text-muted-foreground/70">Forerunner 45 profile · HR, pace, sleep, stress, Body Battery</div>
            </div>
          </aside>

          {/* Mobile top bar */}
          <header className="sticky top-0 z-30 border-b bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden">
            <div className="flex items-center justify-between px-4 py-3">
              <Logo />
            </div>
            <nav className="flex gap-1 overflow-x-auto px-3 pb-2">
              {NAV.map((n) => (
                <button
                  key={n.key}
                  onClick={() => navigate(n.key)}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer",
                    page === n.key ? "bg-accent text-foreground" : "text-muted-foreground",
                  )}
                >
                  <n.icon className={cn("size-3.5", page === n.key && "text-primary")} />
                  {n.label}
                </button>
              ))}
            </nav>
          </header>

          <main className="mx-auto max-w-[1360px] px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-8 md:py-8">{content}</main>
        </div>
      </StatusContext.Provider>
    </TooltipProvider>
  );
}
