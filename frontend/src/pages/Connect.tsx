import * as React from "react";
import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getServer, setServer } from "@/lib/api";

/** iOS app only: where the Pacelab backend lives. Shown on first launch and whenever it can't be reached. */
export default function Connect({ error, onConnected }: { error?: string | null; onConnected: () => void }) {
  const [url, setUrl] = React.useState(getServer() || "https://");
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(getServer() ? error ?? null : null);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    const base = url.trim().replace(/\/+$/, "");
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`${base}/api/status`);
      if (!res.ok) throw new Error(`Server answered ${res.status}`);
      await res.json();
      setServer(base);
      onConnected();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-6 pt-[env(safe-area-inset-top)]">
      <form onSubmit={connect} className="w-full max-w-sm space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Activity className="size-5" strokeWidth={2.5} />
          </div>
          <div>
            <div className="text-lg font-semibold tracking-tight">Connect to Pacelab</div>
            <div className="text-xs text-muted-foreground">Your backend's address</div>
          </div>
        </div>
        <Input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://my-pc.tailnet.ts.net"
          className="h-11 text-base"
        />
        {msg && <div className="text-sm text-destructive">Couldn't reach it: {msg}</div>}
        <Button type="submit" className="h-11 w-full" disabled={busy}>
          {busy ? "Connecting…" : "Connect"}
        </Button>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Run <span className="font-mono">npm run serve</span> on your computer and share it to your phone with Tailscale. The
          address is the one <span className="font-mono">tailscale serve</span> prints.
        </p>
      </form>
    </div>
  );
}
