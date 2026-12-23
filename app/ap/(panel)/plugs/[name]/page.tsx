import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { setVersionYankedAction } from "@/app/ap/registry-actions";
import { PlugDownloadButton } from "@/components/PlugDownloadButton";
import { PlugMetadataForm } from "@/components/PlugMetadataForm";
import { VersionStateBadge } from "@/components/RegistryBadge";
import { requireUser } from "@/lib/auth";
import { formatTimestamp } from "@/lib/feedback";
import { isPlugName, versionState } from "@/lib/plug-registry";
import { getPlugForAdmin } from "@/lib/registry";
import { RegistryError } from "@/lib/registry-errors";
import { canManagePlugs } from "@/lib/roles";

export const metadata: Metadata = { title: "Plug" };

const TH = "px-4 py-2.5 font-semibold text-fg";
const BUTTON =
  "rounded-lg border border-border px-2.5 py-1 text-xs text-fg-muted transition hover:border-accent hover:text-accent";

async function load(name: string) {
  try {
    return await getPlugForAdmin(name);
  } catch (error) {
    if (error instanceof RegistryError && error.status === 404) notFound();
    throw error;
  }
}

export default async function AdminPlugPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  if (!isPlugName(name)) notFound();
  const user = await requireUser();
  if (!canManagePlugs(user.role)) redirect("/ap");

  const { plug, versions } = await load(name);
  const latest =
    versions.find((v) => v.status === "published" && !v.yanked_at) ?? null;

  return (
    <>
      <Link
        href="/ap/plugs"
        className="text-sm text-fg-muted transition hover:text-accent"
      >
        ← Back to plugs
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-bold tracking-tight text-fg">
          {plug.name}
        </h1>
        <span className="font-mono text-xs text-fg-faint">{plug.type}</span>
      </div>
      <p className="mt-2 text-sm text-fg-muted">
        Latest installable version:{" "}
        <span className="font-mono text-fg">{latest?.version ?? "none"}</span>
        {" · "}
        <a
          href={`/api/v1/plugs/${plug.name}?include_yanked=1`}
          className="text-accent hover:underline"
        >
          JSON
        </a>
      </p>

      <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <div className="overflow-x-auto rounded-card border border-border">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-panel/60">
                  <th className={TH}>Version</th>
                  <th className={TH}>State</th>
                  <th className={TH}>Published</th>
                  <th className={TH}>sha256</th>
                  <th className={TH}>Docs</th>
                  <th className={TH}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((v) => (
                  <tr
                    key={v.id}
                    className="border-b border-border-soft align-top last:border-0 hover:bg-panel/30"
                  >
                    <td className="px-4 py-2.5 font-mono text-fg">
                      {v.status === "published" ? (
                        <PlugDownloadButton
                          name={plug.name}
                          version={v.version}
                          className="font-mono hover:text-accent hover:underline"
                        />
                      ) : (
                        v.version
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <VersionStateBadge
                        state={versionState(v, latest?.id ?? null)}
                      />
                      {v.yank_reason && (
                        <p className="mt-1 max-w-56 text-xs text-fg-faint">
                          {v.yank_reason}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-fg-faint">
                      {formatTimestamp(v.published_at ?? v.created_at)}
                    </td>
                    <td
                      className="px-4 py-2.5 font-mono text-xs text-fg-faint"
                      title={v.sha256}
                    >
                      {v.sha256.slice(0, 12)}…
                    </td>
                    <td
                      className="px-4 py-2.5 font-mono text-xs"
                      title={v.docs_sha256 ?? "published without docs"}
                    >
                      {v.docs_sha256 ? (
                        <span className="text-term-green">✓</span>
                      ) : (
                        <span className="text-fg-faint">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {v.status === "published" && (
                        <form
                          action={setVersionYankedAction}
                          className="flex flex-wrap gap-1.5"
                        >
                          <input type="hidden" name="name" value={plug.name} />
                          <input
                            type="hidden"
                            name="version"
                            value={v.version}
                          />
                          <input
                            type="hidden"
                            name="yank"
                            value={v.yanked_at ? "false" : "true"}
                          />
                          {!v.yanked_at && (
                            <input
                              name="reason"
                              placeholder="Reason (optional)"
                              aria-label={`Reason for yanking ${v.version}`}
                              className="w-36 rounded-lg border border-border bg-bg-soft px-2 py-1 text-xs text-fg focus:border-accent focus:outline-none"
                            />
                          )}
                          <button
                            type="submit"
                            className={
                              v.yanked_at
                                ? BUTTON
                                : `${BUTTON} hover:border-term-yellow hover:text-term-yellow`
                            }
                          >
                            {v.yanked_at ? "Unyank" : "Yank"}
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-fg-faint">
            A yanked version disappears from search, version lists and{" "}
            <code>latest</code>, but an exact <code>--version</code> install
            still resolves it. Published versions are immutable and cannot be
            deleted.
          </p>
        </div>

        <aside className="rounded-card border border-border bg-panel p-4">
          <p className="mb-4 text-xs font-semibold uppercase tracking-wider text-fg-faint">
            Metadata
          </p>
          <PlugMetadataForm
            name={plug.name}
            description={plug.description}
            type={plug.type}
          />
          <dl className="mt-6 space-y-1 border-t border-border-soft pt-4 text-xs text-fg-faint">
            <div>
              Commands:{" "}
              <span className="font-mono text-fg-muted">
                {plug.commands.length ? plug.commands.join(", ") : "none"}
              </span>
            </div>
            <div>
              Updated{" "}
              <span className="font-mono">
                {formatTimestamp(plug.updated_at)}
              </span>
            </div>
          </dl>
        </aside>
      </div>
    </>
  );
}
