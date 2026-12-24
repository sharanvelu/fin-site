import type { Metadata } from "next";
import {
  PageHeader,
  H2,
  P,
  Code,
  Callout,
  Pager,
  RefTable,
} from "@/components/Prose";
import { CodeBlock } from "@/components/CodeBlock";
import { RegistryPlugList } from "@/components/RegistryPlugList";

export const metadata: Metadata = {
  title: "Plugs",
  description:
    "Fin's plugin system — App, Asset, and Global plugs, and how they're discovered.",
};

export default function PlugsPage() {
  return (
    <>
      <PageHeader
        title="Plugs"
        lead="A plug is a single Python file that extends Fin, kept in its own folder with its README. Plugs describe containers and contribute commands — but they never touch Docker themselves."
      />

      <H2 id="types">The three plug types</H2>
      <RefTable
        head={["Type", "Role"]}
        rows={[
          [
            <Code key="app">APP</Code>,
            "A runnable application (Laravel, Django, …). Provides the primary container spec and app-specific commands.",
          ],
          [
            <Code key="asset">ASSET</Code>,
            "A shared auxiliary service (MySQL, Redis, Postgres, …) reused across projects.",
          ],
          [
            <Code key="global">GLOBAL</Code>,
            "Commands available everywhere, not tied to a project.",
          ],
        ]}
      />

      <H2 id="layout">Directory layout</H2>
      <P>
        Each plug lives in its own folder under the plugs directory, named after
        the plug — the plug&apos;s type comes from the class&apos;s{" "}
        <Code>plug_type</Code> attribute, not from where the folder sits:
      </P>
      <CodeBlock
        code={`<PLUGS_DIR>/
  <name>/
    <name>.py                 # one FinPlug subclass; folder == file == plug name
    README.md                 # the plug's docs (fin plugs info)`}
      />
      <P>
        <Code>PLUGS_DIR</Code> is fixed at <Code>~/.fin/plugs</Code> (it moves
        with <Code>FIN_DATA_DIR</Code>). The loader imports each file by path,
        finds the single class that subclasses <Code>FinPlug</Code> (
        <strong>only</strong> <Code>FinPlug</Code> subclasses count),
        instantiates it, and calls <Code>setup()</Code>. A bad plug logs a
        warning and is skipped — it never crashes Fin. Only{" "}
        <Code>&lt;name&gt;/&lt;name&gt;.py</Code> is imported; a folder without
        it is skipped with a warning. Flat <Code>&lt;name&gt;.py</Code> files
        left by an older Fin are moved into their folders automatically on the
        next load.
      </P>

      <Callout kind="tip" title="Plugs are declarative">
        A plug returns <Code>ContainerSpec</Code> / <Code>PlugCommand</Code>{" "}
        objects and asks <Code>PlugContext</Code> to exec inside a running
        container — it must never call Docker itself. Fin&apos;s orchestrator is
        the sole code path that touches the daemon.
      </Callout>

      <H2 id="bundled">Catalog plugs</H2>
      <P>
        Plugs are <strong>not</strong> embedded in the <Code>fin</Code> binary —
        they stay as plain <Code>.py</Code> files loaded at runtime, installed
        with their README into a folder per plug under <Code>~/.fin/plugs</Code>{" "}
        from the <strong>plug registry</strong>, where the{" "}
        <Code>fin-plugs</Code> repo publishes every plug version.{" "}
        <Code>fin plugs search</Code> and{" "}
        <Code>fin plugs install &lt;name&gt;</Code> use the registry&apos;s
        public API over plain HTTPS, and every download is checked against the
        version&apos;s published sha256. Asset plugs carry the version of the
        image they run (<Code>postgres</Code> 19.0, 18.7, 17.12, 16.16), so{" "}
        <Code>--version=X</Code> picks the database version you need. Every
        available plug and version is{" "}
        <a href="#available" className="text-accent hover:underline">
          listed at the bottom of this page
        </a>
        .
      </P>

      <H2 id="managing">Managing plugs</H2>
      <CodeBlock
        lang="bash"
        prompt
        code={`fin plugs list                 # installed plugs, versions and commands
fin plugs info laravel         # docs, plus path and kept versions
fin plugs search <query>       # search the plug registry (with versions)
fin plugs install <name>       # install the latest (or a git URL)
fin plugs install postgres --version=17.12   # install a specific version
fin plugs update [name]        # update to the latest (or --version=X)
fin plugs rollback <name>      # restore the plug (and README) an update replaced
fin plugs uninstall <name>     # remove an installed plug`}
      />
      <P>
        A local SQLite index at <Code>~/.fin/registry.db</Code> caches
        installed-plug metadata for fast lookups; it refreshes automatically
        whenever you list plugs. Every plug file that an install, update or
        rollback replaces is kept with its README in{" "}
        <Code>~/.fin/plug-history</Code> (the last 10 per plug), so{" "}
        <Code>fin plugs rollback</Code> works offline and for git-installed
        plugs too.
      </P>
      <P>
        <Code>fin plugs info &lt;name&gt;</Code> reads the installed
        version&apos;s README from the plug&apos;s folder, with the env-var,
        command and container tables built from the installed plug, so it works
        offline; <Code>--version=X</Code> or a plug that isn&apos;t installed is
        read from the registry. <Code>fin plugs install &lt;git-url&gt;</Code>{" "}
        expects the same layout: the repo must hold exactly one plug folder,{" "}
        <Code>&lt;name&gt;/&lt;name&gt;.py</Code> at its root or under{" "}
        <Code>plugs/</Code>, and the README beside it is installed too.
      </P>

      <Callout kind="tip" title="fin up installs missing plugs for you">
        Before starting anything, <Code>fin up</Code> checks that the{" "}
        <Code>FIN_APP</Code> plug and every plug in <Code>FIN_PLUGS</Code> is
        installed. If any are missing it offers to install them from the
        registry (defaults to Yes) and then continues — decline and it aborts,
        listing the exact <Code>fin plugs install &lt;name&gt;</Code> commands
        to run yourself.
      </Callout>

      <H2 id="available">Available plugs</H2>
      <P>
        Every plug in the registry with its installable versions (newest first),
        loaded live from the public API (<Code>GET /api/v1/plugs</Code>). Click
        a version to download that plug file, or a plug&apos;s name for its docs
        — commands, env vars, containers and connection details, for every
        published version, straight from the registry.
      </P>
      <RegistryPlugList />

      <Pager
        prev={{ title: "How it works", href: "/docs/how-it-works" }}
        next={{ title: "Environment variables", href: "/docs/environment" }}
      />
    </>
  );
}
