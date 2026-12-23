import type { Metadata } from "next";
import Link from "next/link";
import { Pill } from "@/components/RegistryBadge";
import { requireUser } from "@/lib/auth";
import { formatTimestamp } from "@/lib/feedback";
import { listPlugsForAdmin } from "@/lib/registry-store";
import { canManagePlugs } from "@/lib/roles";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Plugs" };

const TH = "px-4 py-2.5 font-semibold text-fg";

export default async function AdminPlugsPage() {
  const user = await requireUser();
  if (!canManagePlugs(user.role)) redirect("/ap");
  const plugs = await listPlugsForAdmin();

  return (
    <>
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-fg">Plugs</h1>
        <p className="font-mono text-sm text-fg-faint">
          {plugs.length} {plugs.length === 1 ? "plug" : "plugs"}
        </p>
      </div>
      <p className="mt-2 text-sm text-fg-muted">
        Every plug in the registry. fin-plugs&apos; release workflow publishes
        new versions; yank a broken one from its page.
      </p>

      {plugs.length === 0 ? (
        <p className="mt-8 rounded-card border border-dashed border-border p-8 text-center text-sm text-fg-faint">
          No plugs yet. They appear when the release workflow publishes the
          first version.
        </p>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-card border border-border">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-panel/60">
                <th className={TH}>Plug</th>
                <th className={TH}>Type</th>
                <th className={TH}>Description</th>
                <th className={TH}>Versions</th>
                <th className={TH}>Last published</th>
              </tr>
            </thead>
            <tbody>
              {plugs.map((plug) => (
                <tr
                  key={plug.id}
                  className="border-b border-border-soft align-top last:border-0 hover:bg-panel/30"
                >
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/ap/plugs/${plug.name}`}
                      className="font-mono text-accent hover:underline"
                    >
                      {plug.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-fg-muted">
                    {plug.type}
                  </td>
                  <td className="px-4 py-2.5 text-fg-muted">
                    {plug.description}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <Pill className="border-term-cyan/40 bg-term-cyan/10 text-term-cyan">
                        {plug.published} published
                      </Pill>
                      {plug.yanked > 0 && (
                        <Pill className="border-term-yellow/40 bg-term-yellow/10 text-term-yellow">
                          {plug.yanked} yanked
                        </Pill>
                      )}
                      {plug.pending > 0 && (
                        <Pill className="border-term-red/40 bg-term-red/10 text-term-red">
                          {plug.pending} pending
                        </Pill>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-fg-faint">
                    {plug.last_published_at
                      ? formatTimestamp(plug.last_published_at)
                      : "never"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
