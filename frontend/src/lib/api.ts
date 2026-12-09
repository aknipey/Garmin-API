import { useCallback, useEffect, useRef, useState } from "react";

const cache = new Map<string, unknown>();

/** True inside the iOS app (Capacitor). The web build talks to its own origin instead. */
export const isNative = !!(window as any).Capacitor?.isNativePlatform?.();

const SERVER_KEY = "pacelab.server";

/** Backend address the iOS app calls, e.g. https://my-pc.tailnet.ts.net. Empty means same origin. */
export function getServer(): string {
  return isNative ? (localStorage.getItem(SERVER_KEY) ?? "") : "";
}

export function setServer(url: string) {
  localStorage.setItem(SERVER_KEY, url.trim().replace(/\/+$/, ""));
  cache.clear();
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(getServer() + path, {
    ...init,
    headers: init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json", ...init?.headers } : init?.headers,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = j.detail ?? msg;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, String(msg));
  }
  return res.json();
}

export function invalidateCache() {
  cache.clear();
}

/** GET with an in-memory cache so tab switches are instant; `reload` refetches. */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | undefined>(() => (path ? (cache.get(path) as T) : undefined));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!data);
  const latest = useRef(path);

  const load = useCallback(
    async (force = false) => {
      if (!path) return;
      latest.current = path;
      if (!force && cache.has(path)) {
        setData(cache.get(path) as T);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const d = await api<T>(path);
        cache.set(path, d);
        if (latest.current === path) setData(d);
      } catch (e) {
        if (latest.current === path) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (latest.current === path) setLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, loading, reload: () => load(true) };
}
