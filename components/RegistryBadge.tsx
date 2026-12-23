import { VERSION_STATE_META, type VersionState } from "@/lib/plug-registry";

/** Small pill in the same shape as StatusBadge / RoleBadge. */
export function Pill({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${className}`}
    >
      {children}
    </span>
  );
}

export function VersionStateBadge({ state }: { state: VersionState }) {
  const meta = VERSION_STATE_META[state];
  return <Pill className={meta.badge}>{meta.label}</Pill>;
}

export function OutcomeBadge({
  outcome,
  status,
}: {
  outcome: "success" | "failure";
  status: number | null;
}) {
  return (
    <Pill
      className={
        outcome === "success"
          ? "border-term-green/40 bg-term-green/10 text-term-green"
          : "border-term-red/40 bg-term-red/10 text-term-red"
      }
    >
      {status ?? outcome}
    </Pill>
  );
}
