import { describe, expect, it } from "vitest";
import {
  checkPlugSource,
  isPlugName,
  objectKey,
  validateUploadFields,
  versionState,
} from "@/lib/plug-registry";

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
});
