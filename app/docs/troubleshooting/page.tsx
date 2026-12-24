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

export const metadata: Metadata = {
  title: "Troubleshooting",
  description:
    "Common Fin errors and how to resolve them, plus the exit-code contract.",
};

export default function TroubleshootingPage() {
  return (
    <>
      <PageHeader
        title="Troubleshooting"
        lead="Common errors and how to resolve them. Fin never shows a raw traceback — every failure is a clean panel with a meaningful exit code."
      />

      <H2 id="docker">Could not connect to Docker</H2>
      <P>
        <Code>&quot;Could not connect to Docker. Is Docker running?&quot;</Code>{" "}
        — Fin auto-detects common Docker sockets (Docker Desktop, Colima,
        Rancher Desktop, Podman, and the standard{" "}
        <Code>/var/run/docker.sock</Code>). Start your Docker engine, or set{" "}
        <Code>DOCKER_HOST</Code> explicitly to defer to the Docker SDK&apos;s
        own handling. This is a <em>system</em> error and exits with code{" "}
        <Code>2</Code>.
      </P>

      <H2 id="fin-app">Missing FIN_APP</H2>
      <P>
        <Code>&quot;No primary app plug configured. Set FIN_APP …&quot;</Code> —{" "}
        <Code>fin up</Code> needs <Code>FIN_APP</Code> (or <Code>FIN_PLUG</Code>
        ) set in the project&apos;s <Code>.env</Code>.
      </P>

      <H2 id="plug-missing">Plugs not installed</H2>
      <P>
        <Code>fin up</Code> checks that the <Code>FIN_APP</Code> plug and every
        plug in <Code>FIN_PLUGS</Code> is installed before starting anything. If
        any are missing it warns{" "}
        <Code>&quot;These plugs are not installed: &lt;names&gt;&quot;</Code>{" "}
        and offers to install them from the plug registry (defaults to Yes) —
        accept and it installs them into <Code>~/.fin/plugs</Code> and
        continues. Decline and it aborts (exit code <Code>1</Code>) with a{" "}
        <Code>Plugs Not Installed</Code> panel listing the exact{" "}
        <Code>fin plugs install &lt;name&gt;</Code> commands to run manually.
      </P>
      <P>
        If a plug still fails to load after installing (e.g.{" "}
        <Code>
          &quot;App plug &apos;&lt;name&gt;&apos; is not installed.&quot;
        </Code>
        ), check <Code>fin plugs list</Code> and confirm the plug file exists in
        your plugs dir (<Code>~/.fin/plugs/&lt;name&gt;/&lt;name&gt;.py</Code>
        ).
      </P>

      <H2 id="registry">Could not reach the plug registry</H2>
      <P>
        <Code>fin plugs search</Code>, <Code>install</Code>, <Code>update</Code>
        , <Code>rollback --version</Code> and <Code>info</Code> (for another
        version, or a plug that isn&apos;t installed) talk to the plug registry
        at <Code>https://fin.sharan.dev</Code> (override with{" "}
        <Code>FIN_PLUGS_REGISTRY_URL</Code>). A <Code>Network Error</Code> panel
        means the registry could not be reached or answered with an HTTP error —
        check your connection and retry; HTTP <Code>429</Code> means too many
        requests, so wait a minute. Every download is verified against the
        version&apos;s sha256, and a mismatch is reported as a corrupt download
        rather than installed.
      </P>

      <H2 id="certificates">
        Certificate Error behind a corporate VPN or proxy
      </H2>
      <P>
        TLS-inspecting proxies (Zscaler, Netskope, …) re-sign HTTPS traffic with
        their own root CA. Fin checks the registry&apos;s certificate against
        your <strong>operating system&apos;s</strong> trust store — the Keychain
        on macOS, the certificate store on Windows, the system CA bundle on
        Linux — so if your browser trusts the proxy, Fin does too, with no
        setup.
      </P>
      <P>
        If you still see{" "}
        <Code>
          &quot;The plug registry … presented a certificate Fin does not
          trust&quot;
        </Code>
        , the proxy&apos;s CA isn&apos;t in the OS store. Save its root CA
        certificate (<Code>.crt</Code> or <Code>.pem</Code>) into{" "}
        <Code>~/.fin/certs</Code> and retry — Fin trusts those in addition to
        the OS store. The same folder is installed into opted-in app containers
        (<Code>install_certs=True</Code>, e.g. the Laravel plug) on every{" "}
        <Code>fin up</Code>, so code inside the container trusts the proxy too.
      </P>

      <H2 id="rollback">A plug update broke something</H2>
      <P>
        Every plug file that <Code>fin plugs update</Code>, <Code>install</Code>{" "}
        or <Code>rollback</Code> replaces is kept with its README in{" "}
        <Code>~/.fin/plug-history</Code> (the last 10 per plug). Run{" "}
        <Code>fin plugs rollback &lt;name&gt;</Code> to restore the previous
        file with its README — it works offline — or pin a registry version with{" "}
        <Code>fin plugs rollback &lt;name&gt; --version=X</Code>.{" "}
        <Code>fin plugs info &lt;name&gt;</Code> lists the versions kept.
      </P>

      <H2 id="dev-plugs">Development Plugs Directory</H2>
      <P>
        <Code>
          &quot;&lt;path&gt; is a symlink to &lt;checkout&gt; (a development
          checkout); Fin won&apos;t overwrite plug files there. Switch plug
          versions with git in that checkout instead.&quot;
        </Code>{" "}
        — <Code>fin plugs update</Code> and <Code>rollback</Code> refuse a plug
        linked in from a <Code>fin-plugs</Code> checkout (by{" "}
        <Code>scripts/dev_link.py</Code>), and refuse every plug while{" "}
        <Code>~/.fin/plugs</Code> itself is a symlink to one. Change the
        plug&apos;s version with git in the checkout, or run{" "}
        <Code>python3 scripts/dev_link.py --remove</Code> there and install from
        the registry. <Code>fin plugs update</Code> with no name just skips
        linked plugs.
      </P>

      <H2 id="no-plug-found">No loadable Fin plug found</H2>
      <P>
        <Code>
          &quot;No loadable Fin plug found in &lt;url&gt; (looked for
          &lt;name&gt;/&lt;name&gt;.py at the repo root and under plugs/).&quot;
        </Code>{" "}
        — <Code>fin plugs install &lt;git-url&gt;</Code> needs the repo to hold
        exactly one plug folder, <Code>&lt;name&gt;/&lt;name&gt;.py</Code> (with
        its <Code>README.md</Code>), at its root or under <Code>plugs/</Code>,
        and the plug&apos;s declared <Code>name</Code> must match the folder.
        Repos in the old flat layout get an <Code>Invalid Plug</Code> panel with
        the hint{" "}
        <Code>
          &quot;Flat &lt;name&gt;.py files are no longer supported: move the
          plug into its own folder, &lt;name&gt;/&lt;name&gt;.py.&quot;
        </Code>
      </P>

      <H2 id="flat-layout">Plug file in the old flat layout</H2>
      <P>
        <Code>
          &quot;Plug file ~/.fin/plugs/&lt;name&gt;.py is in the old flat layout
          but ~/.fin/plugs/&lt;name&gt; already exists — remove one of
          them.&quot;
        </Code>{" "}
        — on load, Fin moves flat <Code>~/.fin/plugs/&lt;name&gt;.py</Code>{" "}
        files from an older Fin into <Code>&lt;name&gt;/</Code> folders. If the
        folder already exists, the flat file is left in place with this warning;
        delete whichever copy you don&apos;t want.
      </P>

      <H2 id="image-pull">Image Pull Failed</H2>
      <P>
        <Code>fin up</Code> pulls every missing image concurrently before
        starting any container. If some pulls fail, the others still run to
        completion, and Fin then reports every failure at once in a single{" "}
        <Code>Image Pull Failed</Code> error that lists each bad image with its
        message. Check the image name and tag, and your network and registry
        access, then run <Code>fin up</Code> again — images that already pulled
        are not downloaded twice.
      </P>

      <H2 id="port">Port already in use</H2>
      <P>
        <Code>&quot;Port In Use&quot;</Code> — another process (often another
        local reverse proxy, or a system web server) is holding port{" "}
        <Code>80</Code>/<Code>443</Code>. Stop whatever is listening, or remove
        the conflicting container, then run <Code>fin up</Code> again. Fin
        cleans up the half-created container so retries start clean.
      </P>

      <H2 id="path">fin: command not found</H2>
      <P>
        The installer warns if its chosen bin directory isn&apos;t on your PATH.
        Add it — e.g.{" "}
        <Code>export PATH=&quot;$HOME/.local/bin:$PATH&quot;</Code>.
      </P>

      <H2 id="exit-codes">Exit codes</H2>
      <RefTable
        head={["Code", "Meaning"]}
        rows={[
          [<Code key="0">0</Code>, "Success"],
          [
            <Code key="1">1</Code>,
            "User error (bad input, missing env, not found)",
          ],
          [
            <Code key="2">2</Code>,
            "System / Docker error (daemon down, API failure)",
          ],
        ]}
      />

      <Callout kind="info" title="Still stuck?">
        Run any command with <Code>--help</Code> for usage details, or{" "}
        <Code>fin plugs list</Code> to confirm what&apos;s loaded.
      </Callout>

      <Pager prev={{ title: "Writing a plug", href: "/docs/writing-a-plug" }} />
    </>
  );
}
