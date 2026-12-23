"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PlugDownloadButton } from "@/components/PlugDownloadButton";

/**
 * Every plug in the registry with its installable versions, read from the
 * public API (`GET /api/v1/plugs`, then `GET /api/v1/plugs/{name}` per plug).
 *
 * Lazy: nothing is fetched until the list nears the viewport, so the docs
 * page itself stays static and fast. Each version downloads the way the fin
 * CLI installs it (lib/plug-download.ts).
 */

type Summary = {
  name: string;
  type: string;
  description: string;
  commands: string[];
  latest_version: string | null;
};

type Row = Summary & { versions: string[] | null; versionsError?: boolean };

type State =
  | { status: "idle" | "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: Row[] };

async function getJson<T>(url: string, fetchImpl: typeof fetch): Promise<T> {
  const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return (await res.json()) as T;
}

export function RegistryPlugList({
  documented = [],
  fetchImpl = fetch,
}: {
  /** Plugs with a docs page at /docs/plugs/<name>. */
  documented?: string[];
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>({ status: "idle" });
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const { plugs } = await getJson<{ plugs: Summary[] }>(
        "/api/v1/plugs",
        fetchImpl,
      );
      const rows: Row[] = plugs.map((p) => ({ ...p, versions: null }));
      setState({ status: "ready", rows });
      // Versions per plug, in parallel; each row fills in as it arrives.
      await Promise.all(
        plugs.map(async (plug, index) => {
          let update: Partial<Row>;
          try {
            const detail = await getJson<{ versions: { version: string }[] }>(
              `/api/v1/plugs/${encodeURIComponent(plug.name)}`,
              fetchImpl,
            );
            update = { versions: detail.versions.map((v) => v.version) };
          } catch {
            update = { versions: [], versionsError: true };
          }
          setState((current) =>
            current.status === "ready"
              ? {
                  status: "ready",
                  rows: current.rows.map((row, i) =>
                    i === index ? { ...row, ...update } : row,
                  ),
                }
              : current,
          );
        }),
      );
    } catch (e) {
      setState({
        status: "error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }, [fetchImpl]);

  useEffect(() => {
    const node = ref.current;
    if (!node || state.status !== "idle") return;
    if (typeof IntersectionObserver === "undefined") {
      // No lazy loading without IntersectionObserver: load on the next tick.
      const timer = setTimeout(() => void load(), 0);
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          void load();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [load, state.status]);

  const q = query.trim().toLowerCase();
  const rows =
    state.status === "ready"
      ? state.rows.filter(
          (r) =>
            !q ||
            [r.name, r.type, r.description, ...r.commands]
              .join(" ")
              .toLowerCase()
              .includes(q),
        )
      : [];

  return (
    <div ref={ref} className="my-6" aria-busy={state.status !== "ready"}>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search plugs by name, type, or command…"
        aria-label="Search plugs"
        disabled={state.status !== "ready"}
        className="mb-3 w-full rounded-lg border border-border bg-panel/50 px-4 py-2 font-mono text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none disabled:opacity-60"
      />
      <div className="overflow-x-auto rounded-card border border-border">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-panel/60">
              <th className="px-4 py-2.5 font-semibold text-fg">Plug</th>
              <th className="px-4 py-2.5 font-semibold text-fg">Type</th>
              <th className="px-4 py-2.5 font-semibold text-fg">Description</th>
              <th className="px-4 py-2.5 font-semibold text-fg">Versions</th>
            </tr>
          </thead>
          <tbody>
            {(state.status === "idle" || state.status === "loading") &&
              [0, 1, 2].map((i) => (
                <tr
                  key={i}
                  className="border-b border-border-soft last:border-0"
                >
                  <td colSpan={4} className="px-4 py-3">
                    <div className="h-4 w-2/3 animate-pulse rounded bg-panel" />
                  </td>
                </tr>
              ))}
            {state.status === "error" && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-fg-faint">
                  Couldn&apos;t load the plug registry ({state.message}).{" "}
                  <button
                    type="button"
                    onClick={() => void load()}
                    className="text-accent hover:underline"
                  >
                    Retry
                  </button>
                </td>
              </tr>
            )}
            {rows.map((p) => (
              <tr
                key={p.name}
                className="border-b border-border-soft last:border-0 hover:bg-panel/30"
              >
                <td className="px-4 py-2.5 align-top">
                  {documented.includes(p.name) ? (
                    <Link
                      href={`/docs/plugs/${p.name}`}
                      className="font-mono text-accent hover:underline"
                    >
                      {p.name}
                    </Link>
                  ) : (
                    <span className="font-mono text-fg">{p.name}</span>
                  )}
                </td>
                <td className="px-4 py-2.5 align-top">
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-xs ${
                      p.type === "APP"
                        ? "border-accent/30 bg-accent/10 text-accent"
                        : p.type === "ASSET"
                          ? "border-term-green/30 bg-term-green/10 text-term-green"
                          : "border-term-yellow/30 bg-term-yellow/10 text-term-yellow"
                    }`}
                  >
                    {p.type}
                  </span>
                </td>
                <td className="px-4 py-2.5 align-top text-fg-muted">
                  {p.description}
                </td>
                <td className="px-4 py-2.5 align-top">
                  {p.versions === null ? (
                    <div className="h-4 w-24 animate-pulse rounded bg-panel" />
                  ) : p.versionsError ? (
                    <span className="font-mono text-xs text-fg-faint">
                      {p.latest_version ?? "—"}
                    </span>
                  ) : (
                    <ul
                      className="flex flex-wrap gap-1.5"
                      aria-label={`${p.name} versions`}
                    >
                      {p.versions.map((v) => (
                        <li key={v}>
                          <PlugDownloadButton
                            name={p.name}
                            version={v}
                            className={`rounded border px-1.5 py-0.5 font-mono text-xs transition hover:border-accent hover:text-accent ${
                              v === p.latest_version
                                ? "border-accent/40 text-fg"
                                : "border-border text-fg-muted"
                            }`}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
              </tr>
            ))}
            {state.status === "ready" && rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-fg-faint">
                  {q
                    ? `No plugs match "${query}".`
                    : "No plugs are published yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {state.status === "ready" && (
        <p className="mt-2 text-xs text-fg-faint">
          Click a version to download it; install it with{" "}
          <code className="font-mono">
            fin plugs install &lt;name&gt; --version=X
          </code>
          .
        </p>
      )}
    </div>
  );
}
