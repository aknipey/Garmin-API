import { useEffect, useState } from "react";

export type Route = { page: string; param?: string; query: URLSearchParams };

function parse(): Route {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const [path, qs] = raw.split("?");
  const [page, param] = path.split("/");
  return { page: page || "overview", param: param ? decodeURIComponent(param) : undefined, query: new URLSearchParams(qs) };
}

export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function navigate(to: string) {
  window.location.hash = to.startsWith("#") ? to : `#/${to.replace(/^\//, "")}`;
}
