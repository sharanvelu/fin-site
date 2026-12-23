import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuditTable } from "@/components/AuditTable";
import { OutcomeBadge } from "@/components/RegistryBadge";
import { getApiClient } from "@/lib/api-clients";
import { clientStats, listAudit } from "@/lib/audit-store";
import { requireAdmin } from "@/lib/auth";
import { formatTimestamp } from "@/lib/feedback";

export const metadata: Metadata = { title: "API client" };

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-card border border-border bg-panel px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-fg-faint">
        {label}
      </p>
      <p className="mt-1 font-mono text-lg text-fg">{value}</p>
    </div>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-card border border-border bg-panel p-4">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-fg-faint">
        {title}
      </p>
      {children}
    </section>
  );
}

export default async function AdminClientPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const clientId = Number(id);
  if (!Number.isInteger(clientId) || clientId <= 0) notFound();
  await requireAdmin();

  const client = await getApiClient(clientId);
  if (!client) notFound();
  const [{ totals, byAction, ips, daily }, { entries }] = await Promise.all([
    clientStats(clientId),
    listAudit({ apiClientId: clientId }, 25),
  ]);
  const peak = Math.max(1, ...daily.map((d) => d.n));
  const failureRate = totals.total
    ? Math.round((totals.failures / totals.total) * 100)
    : 0;

  return (
    <>
      <Link
        href="/ap/clients"
        className="text-sm text-fg-muted transition hover:text-accent"
      >
        ← Back to API clients
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-fg">
          {client.name}
        </h1>
        {client.revoked_at ? (
          <span className="text-sm text-term-red">Revoked</span>
        ) : (
          <span className="text-sm text-term-green">Active</span>
        )}
      </div>
      <p className="mt-2 text-sm text-fg-muted">
        <span className="font-mono">{client.client_id}</span> · created{" "}
        <span className="font-mono text-xs">
          {formatTimestamp(client.created_at)}
        </span>
        {client.description && <> · {client.description}</>}
      </p>

      <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Last hour" value={totals.last_hour} />
        <Stat label="Last 24h" value={totals.last_day} />
        <Stat label="Last 7 days" value={totals.last_week} />
        <Stat label="All time" value={totals.total} />
        <Stat label="Failures" value={`${totals.failures} (${failureRate}%)`} />
        <Stat label="Avg ms" value={totals.avg_ms ?? "—"} />
        <Stat label="p95 ms" value={totals.p95_ms ?? "—"} />
        <Stat label="Source IPs" value={totals.distinct_ips} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title="Requests per day (14 days)">
          {daily.length ? (
            <ul className="space-y-1.5">
              {daily.map((d) => (
                <li key={d.day} className="flex items-center gap-2 text-xs">
                  <span className="w-20 font-mono text-fg-faint">{d.day}</span>
                  <span className="h-2 flex-1">
                    <span
                      className="block h-2 rounded-sm bg-accent"
                      style={{ width: `${(d.n / peak) * 100}%` }}
                    />
                  </span>
                  <span className="w-8 text-right font-mono text-fg-muted">
                    {d.n}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-fg-faint">
              No requests in the last 14 days.
            </p>
          )}
        </Panel>
        <Panel title="By action">
          {byAction.length ? (
            <ul className="space-y-1.5 text-sm">
              {byAction.map((a) => (
                <li
                  key={`${a.action}-${a.outcome}`}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="font-mono text-xs text-fg">{a.action}</span>
                  <span className="flex items-center gap-2">
                    <OutcomeBadge outcome={a.outcome} status={null} />
                    <span className="w-8 text-right font-mono text-xs text-fg-muted">
                      {a.n}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-fg-faint">Never used.</p>
          )}
        </Panel>
        <Panel title="Source IPs">
          {ips.length ? (
            <ul className="space-y-1.5 text-xs">
              {ips.map((row) => (
                <li
                  key={row.ip ?? "unknown"}
                  className="flex justify-between gap-2"
                >
                  <span className="font-mono text-fg">
                    {row.ip ?? "unknown"}
                  </span>
                  <span className="font-mono text-fg-faint">
                    {row.n}× · {formatTimestamp(row.last_seen)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-fg-faint">Never used.</p>
          )}
        </Panel>
      </div>

      <div className="mt-8 flex items-baseline justify-between">
        <h2 className="text-lg font-semibold text-fg">Recent activity</h2>
        <Link
          href={`/ap/audit?client=${client.id}`}
          className="text-sm text-accent hover:underline"
        >
          Full log →
        </Link>
      </div>
      <div className="mt-3">
        <AuditTable entries={entries} />
      </div>
    </>
  );
}
