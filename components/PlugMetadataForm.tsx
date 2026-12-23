"use client";

import { useActionState } from "react";
import { updatePlugMetadataAction } from "@/app/ap/registry-actions";
import { MAX_DESCRIPTION, PLUG_TYPES } from "@/lib/plug-registry";

const FIELD =
  "w-full rounded-lg border border-border bg-bg-soft px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none";
const LABEL =
  "mb-1.5 block text-xs font-semibold uppercase tracking-wider text-fg-faint";

export function PlugMetadataForm({
  name,
  description,
  type,
}: {
  name: string;
  description: string;
  type: string;
}) {
  const [state, action, pending] = useActionState(
    updatePlugMetadataAction,
    null,
  );
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="name" value={name} />
      <label className="block">
        <span className={LABEL}>Description</span>
        <textarea
          name="description"
          defaultValue={description}
          rows={3}
          maxLength={MAX_DESCRIPTION}
          required
          className={FIELD}
        />
      </label>
      <label className="block">
        <span className={LABEL}>Type</span>
        <select name="type" defaultValue={type} className={FIELD}>
          {PLUG_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:bg-accent-strong disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        {state?.ok && (
          <span className="text-sm text-term-green">{state.ok}</span>
        )}
        {state?.error && (
          <span className="text-sm text-term-red">{state.error}</span>
        )}
      </div>
      <p className="text-xs leading-relaxed text-fg-faint">
        The next published version replaces these with the values GitHub sends.
      </p>
    </form>
  );
}
