import { describe, expect, it } from "vitest";
import {
  checkDocs,
  checkManifest,
  checkPlugSource,
  docsKey,
  isPlugName,
  manifestKey,
  objectKey,
  parseFrontmatter,
  validateUploadFields,
  versionState,
} from "@/lib/plug-registry";
import { plugDocs, plugManifest } from "./registry-helpers";

const enc = (s: string) => new TextEncoder().encode(s);

const valid = {
  version: "8.12.2",
  type: "ASSET",
  description: "Shared Redis",
  commands: ['["shell","cli","cli"]'],
  sha256: "",
};

describe("plug registry model", () => {
  it.each(["redis", "opensearch-dashboards", "a1"])("accepts name %s", (n) =>
    expect(isPlugName(n)).toBe(true),
  );
  it.each(["Redis", "-redis", "redis-", "re_dis", "r", "../x", "redis.py"])(
    "rejects name %s",
    (n) => expect(isPlugName(n)).toBe(false),
  );

  it("validates upload fields and normalizes commands", () => {
    const result = validateUploadFields(valid);
    expect(result).toEqual({
      ok: true,
      fields: {
        version: "8.12.2",
        type: "ASSET",
        description: "Shared Redis",
        commands: ["cli", "shell"],
        sha256: undefined,
        backfill: false,
      },
    });
    expect(
      validateUploadFields({ ...valid, commands: ["shell", "cli"] }),
    ).toMatchObject({ ok: true, fields: { commands: ["cli", "shell"] } });
  });

  it.each([
    [null, false],
    ["", false],
    ["false", false],
    ["0", false],
    ["true", true],
    ["1", true],
  ])("reads backfill %j as %s", (backfill, expected) => {
    expect(validateUploadFields({ ...valid, backfill })).toMatchObject({
      ok: true,
      fields: { backfill: expected },
    });
  });

  it("rejects an invalid backfill flag", () => {
    expect(validateUploadFields({ ...valid, backfill: "yes" })).toMatchObject({
      ok: false,
      errors: { backfill: "must be true or false" },
    });
  });

  it("reports every invalid field at once", () => {
    const result = validateUploadFields({
      version: "v8",
      type: "NOPE",
      description: "",
      commands: ["[not json"],
      sha256: "xyz",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual([
        "commands",
        "description",
        "sha256",
        "type",
        "version",
      ]);
    }
  });

  it("checks the declared name and version", () => {
    const src =
      'class P(FinPlug):\n    name = "redis"\n    version = "8.12.2"\n';
    expect(checkPlugSource(src, "redis", "8.12.2")).toEqual([]);
    expect(checkPlugSource(src, "redis", "8.12.3")).toEqual([
      "file declares version '8.12.2', expected '8.12.3'",
    ]);
    expect(checkPlugSource("x = 1", "redis", "1.0")).toHaveLength(2);
  });

  it("keys objects by plug and version", () => {
    expect(objectKey("redis", "8.12.2-1")).toBe(
      "plugs/redis/8.12.2-1/redis.py",
    );
  });

  it("derives a version's display state", () => {
    const v = { id: 1, status: "published", yanked_at: null };
    expect(versionState(v, 1)).toBe("latest");
    expect(versionState(v, 2)).toBe("published");
    expect(versionState({ ...v, yanked_at: new Date() }, 2)).toBe("yanked");
    expect(versionState({ ...v, status: "pending" }, null)).toBe("pending");
  });

  it("keys docs and manifest next to the plug file", () => {
    expect(docsKey("redis", "8.12.2-1")).toBe("plugs/redis/8.12.2-1/README.md");
    expect(manifestKey("redis", "8.12.2-1")).toBe(
      "plugs/redis/8.12.2-1/manifest.json",
    );
  });

  describe("docs", () => {
    it("parses flat frontmatter and strips matching quotes", () => {
      const parsed = parseFrontmatter(
        '---\ntitle: "MySQL"\nsummary: It\'s a DB\n---\n## Body\n',
      );
      expect(parsed).toEqual({
        data: { title: "MySQL", summary: "It's a DB" },
        body: "## Body\n",
      });
      expect(parseFrontmatter("## no frontmatter")).toBeNull();
    });

    it("accepts a valid README", () => {
      const result = checkDocs(plugDocs());
      expect(result.problems).toEqual([]);
      expect(result.frontmatter).toEqual({
        title: "Redis",
        summary: "Redis for local development.",
      });
    });

    it("requires frontmatter with title and summary", () => {
      expect(checkDocs(enc("## Overview\n")).problems[0]).toMatch(
        /frontmatter/,
      );
      expect(checkDocs(enc("---\ntitle: X\n---\n")).problems).toEqual([
        expect.stringMatching(/summary is required/),
      ]);
    });

    it("rejects raw HTML and unclosed fences, allows them in code", () => {
      const ok = checkDocs(
        plugDocs(
          "X",
          "Run `fin plugs install <name>`.\n\n```html\n<div>\n```\n",
        ),
      );
      expect(ok.problems).toEqual([]);
      expect(
        checkDocs(plugDocs("X", "Hi <script>x</script>\n")).problems,
      ).toEqual([expect.stringMatching(/raw HTML/)]);
      expect(checkDocs(plugDocs("X", "<!-- note -->\n")).problems).toEqual([
        expect.stringMatching(/raw HTML/),
      ]);
      expect(checkDocs(plugDocs("X", "a < b and c > d\n")).problems).toEqual(
        [],
      );
      expect(checkDocs(plugDocs("X", "```\nnever closed\n")).problems).toEqual([
        expect.stringMatching(/never closed/),
      ]);
    });

    it("rejects invalid UTF-8", () => {
      expect(checkDocs(new Uint8Array([0xff, 0xfe])).problems).toEqual([
        "docs are not valid UTF-8",
      ]);
    });
  });

  describe("manifest", () => {
    it("accepts a generated manifest", () => {
      const result = checkManifest(
        plugManifest("redis", "8.12.2"),
        "redis",
        "8.12.2",
      );
      expect(result.problems).toEqual([]);
      expect(result.manifest?.containers[0].container_name).toBe("fin_redis");
    });

    it("must match the upload's name and version", () => {
      expect(
        checkManifest(plugManifest("redis", "8.12.2"), "valkey", "8.12.3")
          .problems,
      ).toEqual([
        "manifest name 'redis', expected 'valkey'",
        "manifest version '8.12.2', expected '8.12.3'",
      ]);
    });

    it("reports every malformed part at once", () => {
      const bad = plugManifest("redis", "1.0.0", {
        schema: 2,
        type: "OTHER",
        env: [{ name: "X" }],
        commands: "nope",
        containers: [{ service: "s", image: "i", ports: [1], volumes: [] }],
      });
      expect(checkManifest(bad, "redis", "1.0.0").problems).toEqual([
        "manifest schema must be 1",
        "manifest type must be one of APP, ASSET, GLOBAL",
        "manifest env[0] is malformed",
        "manifest commands must be an array of at most 200",
        "manifest containers[0] is malformed",
      ]);
      expect(checkManifest(enc("{"), "redis", "1.0.0").problems).toEqual([
        "manifest is not valid UTF-8 JSON",
      ]);
    });
  });
});
