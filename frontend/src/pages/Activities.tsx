import * as React from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorState, PageHeader, PageLoading } from "@/components/layout/bits";
import { RunTypeBadge } from "@/components/RunTypeBadge";
import { useApi } from "@/lib/api";
import { navigate } from "@/lib/router";
import { RUN_TYPES, RUN_TYPE_LABEL, fmtDate, fmtDuration, fmtKm, fmtNum, fmtPace } from "@/lib/format";

const ZONE_COLORS = ["#3f6212", "#4d7c0f", "#65a30d", "#a3e635", "#d9f99d"];
const PAGE = 40;

export function ZoneBar({ zones, className }: { zones?: number[] | null; className?: string }) {
  const tot = (zones ?? []).reduce((a, b) => a + b, 0);
  if (!zones || !tot) return <span className="text-xs text-muted-foreground">–</span>;
  return (
    <div className={`flex h-1.5 w-24 overflow-hidden rounded-full bg-secondary ${className ?? ""}`}>
      {zones.map((z, i) => (
        <div key={i} style={{ width: `${(z / tot) * 100}%`, background: ZONE_COLORS[i] }} />
      ))}
    </div>
  );
}

export default function Activities() {
  const [type, setType] = React.useState("all");
  const [q, setQ] = React.useState("");
  const [page, setPage] = React.useState(0);
  const { data, error, loading, reload } = useApi<any[]>(`/api/activities?limit=5000${type !== "all" ? `&type=${type}` : ""}`);

  React.useEffect(() => setPage(0), [type, q]);
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <PageLoading />;

  const filtered = data.filter((a) => !q || (a.name ?? "").toLowerCase().includes(q.toLowerCase()) || a.date.includes(q));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const rows = filtered.slice(page * PAGE, page * PAGE + PAGE);

  return (
    <div>
      <PageHeader
        eyebrow="Activities"
        title="Every session"
        description={`${filtered.length} activities · open one to see zones or fix its type`}
        actions={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="w-[220px] pl-8" placeholder="Search name or date" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All session types</SelectItem>
                {RUN_TYPES.map((t) => <SelectItem key={t} value={t}>{RUN_TYPE_LABEL[t]}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        }
      />
      <Card>
        <CardContent className="p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Distance</TableHead>
                <TableHead className="text-right">Time</TableHead>
                <TableHead className="text-right">Pace</TableHead>
                <TableHead className="text-right">Avg HR</TableHead>
                <TableHead className="text-right">Aerobic pace</TableHead>
                <TableHead className="text-right">Load</TableHead>
                <TableHead>Zones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((a) => (
                <TableRow key={a.id} className="cursor-pointer" onClick={() => navigate(`activities/${encodeURIComponent(a.id)}`)}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{fmtDate(a.date, "day")} {a.date.slice(0, 4)}</TableCell>
                  <TableCell className="max-w-[220px] truncate font-medium">{a.name || "Activity"}</TableCell>
                  <TableCell><RunTypeBadge type={a.run_type} /></TableCell>
                  <TableCell className="text-right">{fmtKm(a.distance_m, 2)}</TableCell>
                  <TableCell className="text-right">{fmtDuration(a.moving_s ?? a.duration_s)}</TableCell>
                  <TableCell className="text-right">{a.distance_m && (a.moving_s ?? a.duration_s) ? fmtPace(a.distance_m / (a.moving_s ?? a.duration_s), false) : "–"}</TableCell>
                  <TableCell className="text-right">{fmtNum(a.avg_hr, 0)}</TableCell>
                  <TableCell className="text-right text-primary">{a.band_speed ? fmtPace(a.band_speed, false) : <span className="text-muted-foreground">–</span>}</TableCell>
                  <TableCell className="text-right">{fmtNum(a.trimp, 0)}</TableCell>
                  <TableCell><ZoneBar zones={a.zones} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between px-3 py-3 text-xs text-muted-foreground">
            <span>Page {page + 1} of {pages}</span>
            <div className="flex gap-1">
              <Button variant="outline" size="icon" className="size-8" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft /></Button>
              <Button variant="outline" size="icon" className="size-8" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight /></Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
