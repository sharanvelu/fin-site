import { Code, H2, P, RefTable } from "@/components/Prose";
import type { PlugManifest } from "@/lib/plug-registry";

/**
 * The generated part of a plug page, from the version's manifest (what
 * fin-plugs' scripts/plug_manifest.py read out of the plug itself): its
 * env vars, commands and containers. Always true to that exact version.
 */
export function PlugManifestSections({ manifest }: { manifest: PlugManifest }) {
  const { name, type } = manifest;
  return (
    <>
      {manifest.env.length > 0 && (
        <>
          <H2 id="environment-variables">Environment variables</H2>
          <P>
            Declared via the plug&apos;s <Code>env_spec()</Code> —{" "}
            <Code>fin up</Code> validates them and reports every problem at
            once.
          </P>
          <RefTable
            head={["Variable", "Required", "Default", "Meaning"]}
            rows={manifest.env.map((v) => [
              <Code key={v.name}>{v.name}</Code>,
              v.required ? "yes" : "no",
              v.default ? (
                <>
                  <Code>{v.default}</Code>
                  {v.choices && (
                    <span className="text-fg-faint">
                      {" "}
                      ({v.choices.join(", ")})
                    </span>
                  )}
                </>
              ) : v.choices ? (
                <span className="text-fg-faint">{v.choices.join(", ")}</span>
              ) : (
                <span className="text-fg-faint">—</span>
              ),
              v.description,
            ])}
          />
        </>
      )}

      {manifest.commands.length > 0 && (
        <>
          <H2 id="commands">Commands</H2>
          <P>
            Available when{" "}
            {type === "APP" ? (
              <>
                <Code>FIN_APP={name}</Code> (or <Code>{name}</Code> is in{" "}
                <Code>FIN_PLUGS</Code>)
              </>
            ) : (
              <>
                <Code>{name}</Code> is in <Code>FIN_PLUGS</Code> or enabled
                globally
              </>
            )}
            . Run any of them with <Code>--help</Code> for details.
          </P>
          <div className="my-5 overflow-hidden rounded-card border border-border">
            {manifest.commands.map((cmd, i) => (
              <div
                key={cmd.name}
                className={`flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4 ${
                  i !== 0 ? "border-t border-border-soft" : ""
                } hover:bg-panel/30`}
              >
                <div className="shrink-0 sm:w-64">
                  <code className="font-mono text-sm">
                    <span className="text-accent">fin {cmd.name}</span>
                  </code>
                  {cmd.aliases.length > 0 && (
                    <div className="mt-0.5 font-mono text-xs text-fg-faint">
                      alias: {cmd.aliases.join(", ")}
                    </div>
                  )}
                </div>
                <p className="text-sm leading-relaxed text-fg-muted">
                  {cmd.help}
                </p>
              </div>
            ))}
          </div>
        </>
      )}

      {manifest.containers.length > 0 && (
        <>
          <H2 id="containers">
            {manifest.containers.length === 1 ? "Container" : "Containers"}
          </H2>
          {manifest.containers.map((c) => (
            <RefTable
              key={`${c.service}-${c.container_name ?? ""}`}
              head={["Property", "Value"]}
              rows={[
                [
                  "Name",
                  c.container_name ? (
                    <Code key="name">{c.container_name}</Code>
                  ) : (
                    <span key="name">
                      per project (service <Code>{c.service}</Code>)
                    </span>
                  ),
                ],
                ["Image", <Code key="image">{c.image}</Code>],
                [
                  "Ports",
                  c.ports.length ? (
                    <div key="ports" className="space-y-1 font-mono text-xs">
                      {c.ports.map((p) => (
                        <div key={p}>{p}</div>
                      ))}
                    </div>
                  ) : (
                    <span key="ports" className="text-fg-faint">
                      —
                    </span>
                  ),
                ],
                [
                  "Volumes",
                  c.volumes.length ? (
                    <div key="vol" className="space-y-1 font-mono text-xs">
                      {c.volumes.map((v) => (
                        <div key={v}>{v}</div>
                      ))}
                    </div>
                  ) : (
                    <span key="vol" className="text-fg-faint">
                      —
                    </span>
                  ),
                ],
                ...(c.web_port
                  ? [["Web port", <Code key="web">{String(c.web_port)}</Code>]]
                  : []),
                ...(c.workdir_mount
                  ? [["Project mount", <Code key="wd">{c.workdir_mount}</Code>]]
                  : []),
              ]}
            />
          ))}
        </>
      )}
    </>
  );
}
