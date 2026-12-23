"use client";

import { useActionState } from "react";
import { createApiClientAction } from "@/app/ap/registry-actions";

const FIELD =
  "w-full rounded-lg border border-border bg-bg-soft px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none";
const LABEL =
  "mb-1.5 block text-xs font-semibold uppercase tracking-wider text-fg-faint";

/** Create an API client; the secret is shown exactly once. */
export function ApiClientForm() {
  const [state, action, pending] = useActionState(createApiClientAction, null);

  if (state && "clientSecret" in state) {
    return (
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-fg-muted">
          Created <span className="text-fg">{state.name}</span>. Copy the secret
          now: only its hash is stored, so it{" "}
          <strong className="text-fg">cannot be shown again</strong>.
        </p>
        <dl className="space-y-2 rounded-lg border border-border bg-bg-soft p-3 font-mono text-xs">
          <div>
            <dt className="text-fg-faint">client_id</dt>
            <dd className="select-all break-all text-term-cyan">
              {state.clientId}
            </dd>
          </div>
          <div>
            <dt className="text-fg-faint">client_secret</dt>
            <dd className="select-all break-all text-term-green">
              {state.clientSecret}
            </dd>
          </div>
        </dl>
        <p className="text-xs leading-relaxed text-fg-faint">
          For fin-plugs&apos; release workflow, store them as the repository
          secrets <code>FIN_REGISTRY_CLIENT_ID</code> and{" "}
          <code>FIN_REGISTRY_CLIENT_SECRET</code>.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className={LABEL}>Name</span>
        <input
          name="name"
          required
          maxLength={100}
          placeholder="github-actions"
          className={FIELD}
        />
      </label>
      <label className="block">
        <span className={LABEL}>Description</span>
        <input
          name="description"
          maxLength={500}
          placeholder="Publishes plug versions from fin-plugs master"
          className={FIELD}
        />
      </label>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:bg-accent-strong disabled:opacity-60"
        >
          {pending ? "Creating…" : "Create client"}
        </button>
        {state && "error" in state && (
          <span className="text-sm text-term-red">{state.error}</span>
        )}
      </div>
    </form>
  );
}
