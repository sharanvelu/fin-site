import Link from "next/link";
import { OutcomeBadge } from "@/components/RegistryBadge";
import type { AuditRow } from "@/lib/audit-store";
import { formatTimestamp } from "@/lib/feedback";

const TH = "px-4 py-2.5 font-semibold text-fg";
const TD = "px-4 py-2.5";

export function AuditTable({ entries }: { entries: AuditRow[] }) {
  if (!entries.length) {
    return (
      <p className="rounded-card border border-dashed border-border p-8 text-center text-sm text-fg-faint">
        No audit entries match.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-card border border-border">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-panel/60">
            <th className={TH}>When</th>
            <th className={TH}>Actor</th>
            <th className={TH}>Action</th>
            <th className={TH}>Target</th>
            <th className={TH}>Result</th>
            <th className={TH}>IP</th>
            <th className={`${TH} text-right`}>ms</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr
              key={e.id}
              className="border-b border-border-soft align-top last:border-0 hover:bg-panel/30"
            >
              <td
                className={`${TD} whitespace-nowrap font-mono text-xs text-fg-faint`}
              >
                {formatTimestamp(e.created_at)}
              </td>
              <td className={`${TD} text-xs`}>
                {e.actor_type === "client" && e.api_client_id ? (
                  <Link
                    href={`/ap/clients/${e.api_client_id}`}
                    className="text-accent hover:underline"
                  >
                    {e.client_name ?? e.actor_label}
                  </Link>
                ) : e.actor_type === "user" ? (
                  <span className="text-fg">
                    {e.user_name ?? e.actor_label}
                  </span>
                ) : (
                  <span className="font-mono text-fg-muted">
                    {e.actor_label ?? "anonymous"}
                  </span>
                )}
                <div className="text-fg-faint">{e.actor_type}</div>
              </td>
              <td className={`${TD} font-mono text-xs text-fg`}>{e.action}</td>
              <td className={`${TD} font-mono text-xs text-fg-muted`}>
                {e.target ?? "—"}
              </td>
              <td className={TD}>
                <OutcomeBadge outcome={e.outcome} status={e.status_code} />
                {e.metadata && Object.keys(e.metadata).length > 0 && (
                  <details className="mt-1 text-xs text-fg-faint">
                    <summary className="cursor-pointer hover:text-fg-muted">
                      details
                    </summary>
                    <pre className="mt-1 max-w-xs overflow-x-auto whitespace-pre-wrap break-all font-mono">
                      {JSON.stringify(e.metadata, null, 2)}
                    </pre>
                  </details>
                )}
              </td>
              <td className={`${TD} font-mono text-xs text-fg-muted`}>
                {e.ip ?? "—"}
              </td>
              <td
                className={`${TD} text-right font-mono text-xs text-fg-muted`}
              >
                {e.duration_ms ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
