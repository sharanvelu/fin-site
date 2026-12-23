import { describe, expect, it } from "vitest";
import {
  compareVersions,
  isVersion,
  parseVersion,
  sortVersionsDesc,
} from "@/lib/plug-versions";

describe("plug versions (mirrors fin-plugs scripts/plug_versions.py)", () => {
  it.each(["1.0.0", "8.12.2", "8.12.2-1", "19.0", "2026.12.7", "1"])(
    "accepts %s",
    (v) => expect(isVersion(v)).toBe(true),
  );

  it.each(["", "v1.0.0", "1.0.0-0", "1.0.0-rc1", "1..0", "latest", " 1.0"])(
    "rejects %j",
    (v) => expect(isVersion(v)).toBe(false),
  );

  it("parses base and revision", () => {
    expect(parseVersion("8.12.2-3")).toEqual({ base: [8, 12, 2], revision: 3 });
    expect(parseVersion("19.0")).toEqual({ base: [19, 0], revision: 0 });
  });

  it("orders numerically, then by revision", () => {
    expect(compareVersions("8.12.2", "8.12.2-1")).toBeLessThan(0);
    expect(compareVersions("8.12.2-1", "8.12.3")).toBeLessThan(0);
    expect(compareVersions("8.12.10", "8.12.9")).toBeGreaterThan(0);
    expect(compareVersions("8.12", "8.12.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });

  it("sorts newest first", () => {
    expect(
      sortVersionsDesc(["8.12.2", "8.12.10", "8.12.2-1", "7.4.0"]),
    ).toEqual(["8.12.10", "8.12.2-1", "8.12.2", "7.4.0"]);
  });
});
