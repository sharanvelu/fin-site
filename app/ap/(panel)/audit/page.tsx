import type { Metadata } from "next";
import Link from "next/link";
import { AuditTable } from "@/components/AuditTable";
import { listAudit, type AuditFilter } from "@/lib/audit-store";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Audit log" };

type Search = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

const positiveInt = (v: string | undefined) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

function toFilter(search: Search): AuditFilter {
  const actor = one(search.actor);
  const outcome = one(search.outcome);
  return {
    actorType:
      actor === "client" || actor === "user" || actor === "anonymous"
        ? actor
        : null,
    outcome: outcome === "success" || outcome === "failure" ? outcome : null,
    action: one(search.action) ?? null,
    ip: one(search.ip) ?? null,
    apiClientId: positiveInt(one(search.client)),
    before: positiveInt(one(search.before)),
  };
}

const FIELD =
  "rounded-lg border border-border bg-bg-soft px-3 py-1.5 text-sm text-fg focus:border-accent focus:outline-none";

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  await requireAdmin();
  const search = await searchParams;
  const { entries, nextBefore } = await listAudit(toFilter(search), 50);

  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    const v = one(value);
    if (v && key !== "before") next.set(key, v);
  }
  if (nextBefore) next.set("before", nextBefore);

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-fg">Audit log</h1>
      <p className="mt-2 text-sm text-fg-muted">
        Every call to the registry&apos;s private API (failed authentication
        included) and every registry admin action.
      </p>

      <form className="mt-6 flex flex-wrap items-end gap-2">
        <select
          name="actor"
          defaultValue={one(search.actor) ?? ""}
          aria-label="Actor"
          className={FIELD}
        >
          <option value="">Any actor</option>
          <option value="client">API client</option>
          <option value="user">Panel user</option>
          <option value="anonymous">Anonymous</option>
        </select>
        <select
          name="outcome"
          defaultValue={one(search.outcome) ?? ""}
          aria-label="Outcome"
          className={FIELD}
        >
          <option value="">Any outcome</option>
          <option value="success">Success</option>
          <option value="failure">Failure</option>
        </select>
        <input
          name="action"
          defaultValue={one(search.action)}
          placeholder="action, e.g. version.publish"
          aria-label="Action"
          className={`${FIELD} w-60`}
        />
        <input
          name="ip"
          defaultValue={one(search.ip)}
          placeholder="IP"
          aria-label="IP"
          className={`${FIELD} w-36`}
        />
        {one(search.client) && (
          <input type="hidden" name="client" value={one(search.client)} />
        )}
        <button
          type="submit"
          className="rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-bg transition hover:bg-accent-strong"
        >
          Filter
        </button>
        <Link
          href="/ap/audit"
          className="px-2 py-1.5 text-sm text-fg-muted hover:text-accent"
        >
          Reset
        </Link>
      </form>

      <div className="mt-6">
        <AuditTable entries={entries} />
      </div>
      {nextBefore && (
        <div className="mt-4 text-right">
          <Link
            href={`/ap/audit?${next}`}
            className="text-sm text-accent hover:underline"
          >
            Older →
          </Link>
        </div>
      )}
    </>
  );
}
