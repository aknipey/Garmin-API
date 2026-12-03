import * as React from "react";
import { CheckCircle2, Circle, FileUp, KeyRound, RefreshCw, Save, History } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, Spinner } from "@/components/layout/bits";
import { StatusContext } from "@/lib/status";
import { api, invalidateCache } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

function Step({ done, title, children }: { done: boolean; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      {done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" />}
      <div>
        <div className={cn("text-sm font-medium", done && "text-muted-foreground")}>{title}</div>
        <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-foreground">{children}</code>;
}

const LABELS: Record<string, string> = {
  activities: "Activities", files: "Activity files", daily_summaries: "Daily summaries", stress: "Stress",
  body_battery: "Body Battery", sleep: "Sleep", vo2max: "VO2max",
};

type Job = { running?: boolean; phase?: string; detail?: string; done?: number | null; total?: number | null; error?: string; result?: Record<string, number>; log?: string[] };

export default function DataPage({ firstRun = false }: { firstRun?: boolean }) {
  const { status, reload } = React.useContext(StatusContext);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = React.useState<Record<string, any>>({});
  const [job, setJob] = React.useState<Job | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const g = status?.garmin ?? {};
  const s = status?.settings ?? {};
  const running = !!(job?.running ?? g.job?.running);

  // poll while a sync runs
  React.useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      try {
        const j = await api<Job>("/api/garmin/sync");
        setJob(j);
        if (!j.running) {
          clearInterval(t);
          invalidateCache();
          reload();
          setMsg(j.error ? { ok: false, text: `Sync failed: ${j.error}` } : { ok: true, text: "Sync complete. Every page is up to date." });
        }
      } catch {
        /* keep polling */
      }
    }, 1500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  React.useEffect(() => {
    if (status) {
      setForm({
        max_hr: s.max_hr_auto ? "" : s.max_hr,
        resting_hr: s.resting_hr_auto ? "" : s.resting_hr,
        band_lo: s.band_auto ? "" : s.band_lo,
        band_hi: s.band_auto ? "" : s.band_hi,
        elev_noise: s.elev_noise_auto ? "" : s.elev_noise,
        sex: s.sex,
        zone_method: s.zone_method,
        birth_year: s.birth_year ?? "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.settings]);

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setMsg(null);
    try {
      const text = await fn();
      setMsg({ ok: true, text });
      invalidateCache();
      reload();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  async function startSync(full: boolean) {
    setMsg(null);
    try {
      const r = await api(`/api/garmin/sync?full=${full}`, { method: "POST" });
      setJob({ ...(r.job ?? {}), running: true, phase: r.job?.phase ?? "Starting" });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  }

  const num = (v: any) => (v === "" || v == null ? null : Number(v));
  const shown: Job | undefined = job ?? g.job;
  const pct = shown?.total ? Math.round(((shown.done ?? 0) / shown.total) * 100) : null;
  const firstSync = !g.synced_through;

  return (
    <div>
      <PageHeader
        eyebrow={firstRun ? "Welcome to Pacelab" : "Data & settings"}
        title={firstRun ? "Connect your Garmin data" : "Data & settings"}
        description={firstRun ? "Pacelab reads your history straight from Garmin with your Personal API key. The first sync pulls everything." : "Sync, imports and physiology settings."}
      />

      {msg && (
        <div className={cn("mb-4 rounded-lg border px-4 py-3 text-sm", msg.ok ? "border-primary/30 bg-primary/10 text-primary" : "border-[var(--negative)]/30 bg-[var(--negative)]/10 text-[#f08a8a]")}>{msg.text}</div>
      )}

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className={cn("xl:col-span-3", running && "glow-lime")}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Garmin Personal API
              <Badge variant={g.synced_through ? "default" : "outline"}>{running ? "syncing" : g.synced_through ? "connected" : g.configured ? "ready" : "no key"}</Badge>
            </CardTitle>
            <CardDescription>Pulls activities (with full FIT files), daily summaries, sleep, stress, Body Battery and VO2max from your own account</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ol className="space-y-3.5">
              <Step done={!!g.configured} title="Add your Personal API key">
                Put your <Code>GCDC_…</Code> key in <Code>backend/.env</Code> as <Code>GARMIN_PERSONAL_API_KEY=…</Code> and restart the backend. The file is git-ignored. Keys come from{" "}
                <a className="text-primary hover:underline" href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noreferrer">Garmin Connect → Personal API tokens</a>
                {" "}and expire after 30 days to 1 year.
              </Step>
              <Step done={!!g.synced_through} title={firstSync ? "Run the first sync" : `Synced through ${fmtDate(g.synced_through)}`}>
                {firstSync
                  ? "The first sync fetches your whole history, including the original FIT file of every activity, so it can take a while. Later syncs only fetch what’s new."
                  : g.last_result?.at ? `Last sync ${g.last_result.at.replace("T", " ")}.` : "Sync again any time to pull new activities."}
              </Step>
            </ol>

            {shown && (running || shown.error) && (
              <div className="rounded-lg border bg-secondary/30 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-medium">
                    {running && <Spinner className="text-primary" />}
                    {shown.phase ?? "Working"}
                  </span>
                  <span className="tnum text-xs text-muted-foreground">
                    {shown.total ? `${shown.done ?? 0} / ${shown.total}` : shown.detail ?? ""}
                  </span>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
                  <div className={cn("h-full rounded-full bg-primary transition-all", pct == null && running && "w-1/3 animate-pulse")} style={pct != null ? { width: `${pct}%` } : undefined} />
                </div>
                {shown.error && <div className="mt-3 text-xs text-[#f08a8a]">{shown.error}</div>}
                {!!shown.log?.length && (
                  <details className="mt-3 text-xs text-muted-foreground">
                    <summary className="cursor-pointer">{shown.log.length} message(s)</summary>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px]">{shown.log.join("\n")}</pre>
                  </details>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t pt-5">
              <Button disabled={!g.configured || running} onClick={() => startSync(false)}>
                {running ? <Spinner /> : <RefreshCw />} {firstSync ? "Sync entire history" : "Sync now"}
              </Button>
              {!firstSync && (
                <Button variant="outline" disabled={!g.configured || running} onClick={() => startSync(true)}>
                  <History /> Full re-sync
                </Button>
              )}
              {!g.configured && (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><KeyRound className="size-3.5" /> Waiting for a key in backend/.env</span>
              )}
              {g.token_valid_until && <span className="ml-auto text-[11px] text-muted-foreground">Access token valid until {g.token_valid_until.replace("T", " ")}</span>}
            </div>

            {g.last_result?.counts && (
              <div className="flex flex-wrap gap-2">
                {Object.entries(g.last_result.counts as Record<string, number>).map(([k, v]) => (
                  <Badge key={k} variant={k.endsWith("_error") ? "critical" : "secondary"} className="tnum">
                    {k.endsWith("_error") ? `${LABELS[k.replace("_error", "")] ?? k}: failed` : `${LABELS[k] ?? k}: ${v}`}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Your data</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {[
                ["Activities", status?.counts.activities ?? 0],
                ["Runs", status?.counts.runs ?? 0],
                ["Days of health data", status?.counts.days ?? 0],
                ["Range", status?.range ? `${fmtDate(status.range[0])} – ${fmtDate(status.range[1])}` : "–"],
                ["Last update", status?.last_sync?.replace("T", " ") ?? "–"],
              ].map(([k, v]) => (
                <div key={k as string} className="flex justify-between border-b border-border/60 pb-2 last:border-0">
                  <span className="text-muted-foreground">{k}</span>
                  <span className="tnum font-medium">{v}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Import files instead</CardTitle>
              <CardDescription>Optional. Drop in <Code>.fit</Code> files or a Garmin data-export <Code>.zip</Code>, which also includes VO2max history.</CardDescription>
            </CardHeader>
            <CardContent>
              <input ref={fileRef} type="file" multiple accept=".fit,.zip,.json" className="hidden" onChange={(e) => {
                const files = e.target.files;
                if (!files?.length) return;
                run("fit", async () => {
                  const fd = new FormData();
                  Array.from(files).forEach((f) => fd.append("files", f));
                  const r = await api("/api/import/fit", { method: "POST", body: fd });
                  return `Imported ${r.imported} activities.`;
                });
                e.target.value = "";
              }} />
              <Button variant="outline" className="w-full" onClick={() => fileRef.current?.click()} disabled={!!busy}>
                {busy === "fit" ? <Spinner /> : <FileUp />} {busy === "fit" ? "Importing…" : "Choose files"}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Physiology settings</CardTitle>
          <CardDescription>Every zone, load and fitness metric depends on these. Leave a field blank to use the estimate from your data (shown as the placeholder).</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-8">
            <div className="space-y-1.5">
              <Label htmlFor="max_hr">Max heart rate</Label>
              <Input id="max_hr" type="number" placeholder={s.max_hr ? `auto: ${s.max_hr}` : ""} value={form.max_hr ?? ""} onChange={(e) => setForm({ ...form, max_hr: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rest">Resting heart rate</Label>
              <Input id="rest" type="number" placeholder={s.resting_hr ? `auto: ${s.resting_hr}` : ""} value={form.resting_hr ?? ""} onChange={(e) => setForm({ ...form, resting_hr: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="blo">Aerobic band low (bpm)</Label>
              <Input id="blo" type="number" placeholder={s.band_lo ? `auto: ${s.band_lo}` : ""} value={form.band_lo ?? ""} onChange={(e) => setForm({ ...form, band_lo: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bhi">Aerobic band high (bpm)</Label>
              <Input id="bhi" type="number" placeholder={s.band_hi ? `auto: ${s.band_hi}` : ""} value={form.band_hi ?? ""} onChange={(e) => setForm({ ...form, band_hi: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="noise">GPS climb noise (m/km)</Label>
              <Input id="noise" type="number" step="0.5" placeholder={s.elev_noise != null ? `auto: ${s.elev_noise}` : ""} value={form.elev_noise ?? ""} onChange={(e) => setForm({ ...form, elev_noise: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="by">Birth year</Label>
              <Input id="by" type="number" placeholder="for health norms" value={form.birth_year ?? ""} onChange={(e) => setForm({ ...form, birth_year: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Zone model</Label>
              <Select value={form.zone_method ?? "max"} onValueChange={(v) => setForm({ ...form, zone_method: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="max">% of max HR (Garmin default)</SelectItem>
                  <SelectItem value="hrr">% of HR reserve</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Sex (TRIMP &amp; health norms)</Label>
              <Select value={form.sex ?? "male"} onValueChange={(v) => setForm({ ...form, sex: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="male">Male coefficients</SelectItem>
                  <SelectItem value="female">Female coefficients</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button disabled={!!busy || running} onClick={() => run("settings", async () => {
              await api("/api/settings", { method: "PUT", body: JSON.stringify({
                max_hr: num(form.max_hr), resting_hr: num(form.resting_hr), band_lo: num(form.band_lo), band_hi: num(form.band_hi), elev_noise: num(form.elev_noise),
                sex: form.sex, zone_method: form.zone_method, birth_year: num(form.birth_year),
              }) });
              return "Settings saved and all metrics recomputed.";
            })}>
              {busy === "settings" ? <Spinner /> : <Save />} Save & recompute
            </Button>
            <span className="text-xs text-muted-foreground">
              Tip: the aerobic band should sit in your easy-run heart rate, usually about 70–78% of max. A narrow band, around 10 bpm, gives the cleanest trend.
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
