/**
 * Plug pages render a README (lib/markdown.ts → components/PlugDocs.tsx)
 * plus manifest sections, from registry data (lib/plug-page.ts mocked).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { PlugDocs } from "@/components/PlugDocs";
import { PlugPage, plugVersionHref } from "@/components/PlugPage";
import { parseMarkdown } from "@/lib/markdown";
import type { PlugManifest } from "@/lib/plug-registry";
import type { PlugPageData } from "@/lib/plug-page";
import type { VersionRow } from "@/lib/registry-store";

afterEach(cleanup);

/** The text of the Install section's code block (CodeBlock splits tokens). */
const installCommand = () =>
  document
    .querySelector("#install ~ div pre")
    ?.textContent?.replace(/^\$\s*/, "")
    .trim();

const README = `## Overview

MySQL **8** for local development. See [the guide](/docs/quickstart) or
[evil](javascript:alert(1)). <script>alert(1)</script>

## Usage

\`\`\`dotenv filename=.env
FIN_PLUGS=mysql
\`\`\`

## Connecting

| Property | Value |
| --- | --- |
| Host | \`fin_mysql\` |

> [!TIP] Credentials are fixed
> Shared across projects.
`;

const MANIFEST: PlugManifest = {
  schema: 1,
  name: "mysql",
  version: "8.4.3",
  type: "ASSET",
  description: "MySQL",
  env: [
    {
      name: "MYSQL_PORT",
      required: false,
      default: "3306",
      choices: null,
      type: "int",
      description: "Host port.",
    },
  ],
  commands: [{ name: "mysql", help: "Open a MySQL shell.", aliases: ["db"] }],
  containers: [
    {
      service: "mysql",
      container_name: "fin_mysql",
      image: "mysql:8.4.3",
      ports: ["3306:3306/tcp"],
      volumes: ["fin_mysql_data:/var/lib/mysql:rw"],
      web_port: null,
      workdir_mount: null,
    },
  ],
};

function row(version: string, extra: Partial<VersionRow> = {}): VersionRow {
  return {
    version,
    type: "ASSET",
    description: "Shared MySQL",
    yanked_at: null,
    yank_reason: null,
    docs_sha256: "a".repeat(64),
    ...extra,
  } as VersionRow;
}

function data(overrides: Partial<PlugPageData> = {}): PlugPageData {
  return {
    plug: { name: "mysql" } as PlugPageData["plug"],
    version: row("8.4.3"),
    latestVersion: "8.4.3",
    versions: [
      { version: "8.4.3", yanked: false },
      { version: "8.0.40", yanked: false },
    ],
    docs: {
      title: "MySQL",
      summary: "Shared MySQL database.",
      markdown: README,
      manifest: MANIFEST,
      docsSha256: "a".repeat(64),
      manifestSha256: "b".repeat(64),
    },
    docsVersion: null,
    ...overrides,
  };
}

describe("PlugDocs", () => {
  it("renders headings, links, code blocks, tables and callouts as text", () => {
    const { container } = render(<PlugDocs blocks={parseMarkdown(README)} />);
    expect(screen.getByRole("heading", { name: /Overview/ }).id).toBe(
      "overview",
    );
    expect(screen.getByRole("link", { name: "the guide" })).toHaveProperty(
      "href",
      expect.stringContaining("/docs/quickstart"),
    );
    expect(screen.queryByRole("link", { name: "evil" })).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(screen.getByText(".env")).toBeTruthy();
    expect(screen.getByText("fin_mysql").tagName).toBe("CODE");
    expect(screen.getByText("Credentials are fixed")).toBeTruthy();
  });
});

describe("PlugPage", () => {
  it("inserts the manifest sections after the README's first section", () => {
    render(<PlugPage data={data()} />);
    const ids = [...document.querySelectorAll("h2")].map((h) => h.id);
    expect(ids).toEqual([
      "install",
      "overview",
      "environment-variables",
      "commands",
      "containers",
      "usage",
      "connecting",
    ]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "MySQL plug",
    );
    expect(installCommand()).toBe("fin plugs install mysql");
    expect(screen.getByText("MYSQL_PORT")).toBeTruthy();
    expect(screen.getByText("alias: db")).toBeTruthy();
    expect(screen.getByText("mysql:8.4.3")).toBeTruthy();
  });

  it("links every version, the latest to the plug's own page", () => {
    render(<PlugPage data={data()} />);
    const nav = screen.getByRole("navigation", { name: "Plug versions" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/docs/plugs/mysql",
      "/docs/plugs/mysql/8.0.40",
    ]);
    expect(links[0].getAttribute("aria-current")).toBe("page");
    expect(plugVersionHref("mysql", "8.0.40", "8.4.3")).toBe(
      "/docs/plugs/mysql/8.0.40",
    );
  });

  it("shows an older version's install command and borrowed docs", () => {
    render(
      <PlugPage
        data={data({
          version: row("8.0.40", { docs_sha256: null }),
          docsVersion: "8.4.3",
        })}
      />,
    );
    expect(installCommand()).toBe("fin plugs install mysql --version=8.0.40");
    expect(
      screen.getByText("Showing the docs of a newer version"),
    ).toBeTruthy();
  });

  it("falls back to the registry description without any docs", () => {
    render(<PlugPage data={data({ docs: null })} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "mysql plug",
    );
    expect(screen.getByText("Shared MySQL")).toBeTruthy();
    expect(screen.getByText("No docs published yet")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Commands/ })).toBeNull();
  });

  it("warns on a yanked version", () => {
    render(
      <PlugPage
        data={data({
          version: row("8.0.40", {
            yanked_at: new Date(),
            yank_reason: "broken image",
          }),
        })}
      />,
    );
    expect(screen.getByText("8.0.40 was yanked")).toBeTruthy();
    expect(screen.getByText(/broken image/)).toBeTruthy();
  });
});

describe("loadPlugPage", () => {
  it("resolves latest, falls back to newer docs, and 404s unknown versions", async () => {
    vi.resetModules();
    const versions = [
      row("8.4.3", { docs_sha256: "a".repeat(64) }),
      row("8.0.40", { docs_sha256: null }),
    ];
    const readVersionDocs = vi.fn(async (_s, _p, v: VersionRow) => ({
      title: `MySQL ${v.version}`,
    }));
    const { RegistryError } = await import("@/lib/registry-errors");
    vi.doMock("@/lib/object-store", () => ({ objectStore: () => ({}) }));
    vi.doMock("@/lib/registry", () => ({
      readVersionDocs,
      getPlugDetail: async (name: string) => {
        if (name !== "mysql") throw new RegistryError(404, "not_found", "x");
        return { plug: { name }, versions, latestVersion: "8.4.3" };
      },
    }));
    const { loadPlugPage } = await import("@/lib/plug-page");

    const latest = await loadPlugPage("mysql", "latest");
    expect(latest?.version.version).toBe("8.4.3");
    expect(latest?.docsVersion).toBeNull();

    const old = await loadPlugPage("mysql", "8.0.40");
    expect(old?.docs?.title).toBe("MySQL 8.4.3");
    expect(old?.docsVersion).toBe("8.4.3");

    expect(await loadPlugPage("mysql", "1.0.0")).toBeNull();
    expect(await loadPlugPage("nope", "latest")).toBeNull();
    vi.doUnmock("@/lib/registry");
    vi.doUnmock("@/lib/object-store");
  });
});
