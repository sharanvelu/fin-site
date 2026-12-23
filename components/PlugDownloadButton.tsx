"use client";

import { useState } from "react";
import { downloadPlugVersion } from "@/lib/plug-download";

/**
 * Downloads one plug version the way the fin CLI does (JSON source, sha256
 * checked, saved as `<name>.py`) — see lib/plug-download.ts.
 */
export function PlugDownloadButton({
  name,
  version,
  className,
  children,
}: {
  name: string;
  version: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [error, setError] = useState("");

  async function onClick() {
    setState("busy");
    try {
      await downloadPlugVersion(name, version);
      setState("idle");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("error");
    }
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={state === "busy"}
      aria-busy={state === "busy"}
      title={
        state === "error"
          ? `Download failed: ${error}`
          : `Download ${name}.py (${version})`
      }
      className={`${className ?? ""} ${state === "error" ? "text-term-red" : ""} disabled:cursor-wait disabled:opacity-60`}
    >
      {children ?? version}
    </button>
  );
}
