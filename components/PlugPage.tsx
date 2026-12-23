import Link from "next/link";
import { CodeBlock } from "@/components/CodeBlock";
import { PlugDocs } from "@/components/PlugDocs";
import { PlugManifestSections } from "@/components/PlugManifestSections";
import { Callout, Code, H2, P, PageHeader, Pager } from "@/components/Prose";
import { parseMarkdown, splitForManifest } from "@/lib/markdown";
import type { PlugPageData } from "@/lib/plug-page";

/** Where each version's page lives; the latest is the plug's own page. */
export function plugVersionHref(
  name: string,
  version: string,
  latest: string | null,
) {
  return version === latest
    ? `/docs/plugs/${name}`
    : `/docs/plugs/${name}/${version}`;
}

const TYPE_BADGE: Record<string, string> = {
  APP: "border-accent/30 bg-accent/10 text-accent",
  ASSET: "border-term-green/30 bg-term-green/10 text-term-green",
  GLOBAL: "border-term-yellow/30 bg-term-yellow/10 text-term-yellow",
};

/** A plug's docs page for one version, rendered from the registry. */
export function PlugPage({ data }: { data: PlugPageData }) {
  const { plug, version, latestVersion, versions, docs, docsVersion } = data;
  const isLatest = version.version === latestVersion;
  const blocks = docs ? parseMarkdown(docs.markdown) : [];
  const [before, after] = splitForManifest(blocks);
  const install = isLatest
    ? `fin plugs install ${plug.name}`
    : `fin plugs install ${plug.name} --version=${version.version}`;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span
          className={`rounded border px-1.5 py-0.5 font-mono text-xs ${TYPE_BADGE[version.type] ?? TYPE_BADGE.GLOBAL}`}
        >
          {version.type}
        </span>
        <span className="font-mono text-xs text-fg-faint">
          v{version.version}
          {isLatest && " · latest"}
        </span>
      </div>
      <PageHeader
        title={`${docs?.title ?? plug.name} plug`}
        lead={docs?.summary ?? version.description}
      />

      {versions.length > 1 && (
        <nav
          aria-label="Plug versions"
          className="-mt-4 mb-8 flex flex-wrap items-center gap-1.5"
        >
          <span className="mr-1 text-xs text-fg-faint">Versions:</span>
          {versions.map((v) => {
            const current = v.version === version.version;
            return (
              <Link
                key={v.version}
                href={plugVersionHref(plug.name, v.version, latestVersion)}
                aria-current={current ? "page" : undefined}
                className={`rounded border px-1.5 py-0.5 font-mono text-xs transition ${
                  current
                    ? "border-accent/40 bg-accent/10 text-accent"
                    : "border-border text-fg-muted hover:border-accent hover:text-accent"
                }`}
              >
                {v.version}
              </Link>
            );
          })}
        </nav>
      )}

      {version.yanked_at && (
        <Callout kind="warn" title={`${version.version} was yanked`}>
          {version.yank_reason ?? "It no longer installs by default."} Pinned
          installs keep working.
        </Callout>
      )}
      {docs && docsVersion && (
        <Callout kind="info" title="Showing the docs of a newer version">
          Docs were not published with {version.version}; this page shows the
          docs of {docsVersion}, the nearest newer version. Its install command,
          environment variables and containers may differ.
        </Callout>
      )}

      <H2 id="install">Install</H2>
      <CodeBlock lang="bash" prompt code={install} />
      <P>
        Or skip the manual step — <Code>fin up</Code> offers to install any plug
        your <Code>.env</Code> references (<Code>FIN_APP</Code> /{" "}
        <Code>FIN_PLUGS</Code>) that isn&apos;t installed yet.
      </P>

      {docs ? (
        <>
          <PlugDocs blocks={before} />
          <PlugManifestSections manifest={docs.manifest} />
          <PlugDocs blocks={after} />
        </>
      ) : (
        <Callout kind="info" title="No docs published yet">
          This version was published without docs. Run{" "}
          <Code>fin plugs info {plug.name}</Code> after installing it to see its
          commands.
        </Callout>
      )}

      <Pager
        prev={{ title: "Plugs", href: "/docs/plugs" }}
        next={{ title: "Commands", href: "/docs/commands" }}
      />
    </>
  );
}
