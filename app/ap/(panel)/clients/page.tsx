import type { Metadata } from "next";
import Link from "next/link";
import { setApiClientRevokedAction } from "@/app/ap/registry-actions";
import { ApiClientForm } from "@/components/ApiClientForm";
import { listApiClients } from "@/lib/api-clients";
import { requireAdmin } from "@/lib/auth";
import { formatTimestamp } from "@/lib/feedback";

export const metadata: Metadata = { title: "API clients" };

const TH = "px-4 py-2.5 font-semibold text-fg";
const BUTTON =
  "rounded-lg border border-border px-2.5 py-1 text-xs text-fg-muted transition hover:border-accent hover:text-accent";

export default async function AdminClientsPage() {
  await requireAdmin();
  const clients = await listApiClients();

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-fg">API clients</h1>
      <p className="mt-2 text-sm text-fg-muted">
        Credentials for the registry&apos;s private publish API (HTTP Basic{" "}
        <code>client_id:client_secret</code>). Every call is audited.
      </p>

      <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          {clients.length === 0 ? (
            <p className="rounded-card border border-dashed border-border p-8 text-center text-sm text-fg-faint">
              No API clients yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-card border border-border">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-panel/60">
                    <th className={TH}>Name</th>
                    <th className={TH}>Client ID</th>
                    <th className={TH}>Last used</th>
                    <th className={TH}>Status</th>
                    <th className={TH}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {clients.map((c) => (
                    <tr
                      key={c.id}
                      className="border-b border-border-soft align-top last:border-0 hover:bg-panel/30"
                    >
                      <td className="px-4 py-2.5">
                        <Link
                          href={`/ap/clients/${c.id}`}
                          className="text-accent hover:underline"
                        >
                          {c.name}
                        </Link>
                        {c.description && (
                          <p className="text-xs text-fg-faint">
                            {c.description}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-fg-muted">
                        {c.client_id}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-fg-faint">
                        {c.last_used_at
                          ? formatTimestamp(c.last_used_at)
                          : "never"}
                        {c.last_used_ip && <div>{c.last_used_ip}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-fg-muted">
                        {c.revoked_at ? (
                          <span className="text-term-red">Revoked</span>
                        ) : (
                          "Active"
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <form action={setApiClientRevokedAction}>
                          <input type="hidden" name="id" value={c.id} />
                          <input
                            type="hidden"
                            name="revoke"
                            value={c.revoked_at ? "false" : "true"}
                          />
                          <button
                            type="submit"
                            className={
                              c.revoked_at
                                ? BUTTON
                                : `${BUTTON} hover:border-term-red hover:text-term-red`
                            }
                          >
                            {c.revoked_at ? "Restore" : "Revoke"}
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <aside className="rounded-card border border-border bg-panel p-4">
          <p className="mb-4 text-xs font-semibold uppercase tracking-wider text-fg-faint">
            New client
          </p>
          <ApiClientForm />
        </aside>
      </div>
    </>
  );
}
