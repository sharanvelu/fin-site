/**
 * lib/plug-download.ts — the site downloads plug versions the way the fin
 * CLI installs them: JSON /source, sha256-verified.
 */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { fetchPlugSource, sourceApiUrl } from "@/lib/plug-download";

const SOURCE = 'class Plug:\n    name = "redis"\n    version = "8.12.2"\n';
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function respond(status: number, body: unknown) {
  return vi.fn(async () =>
    Response.json(body, { status }),
  ) as unknown as typeof fetch;
}

describe("plug download", () => {
  it("reads the JSON source endpoint", async () => {
    const fetchImpl = respond(200, {
      version: "8.12.2",
      sha256: sha(SOURCE),
      source: SOURCE,
    });
    await expect(
      fetchPlugSource("redis", "8.12.2", fetchImpl),
    ).resolves.toEqual({ version: "8.12.2", source: SOURCE });
    expect(vi.mocked(fetchImpl).mock.calls[0][0]).toBe(
      "/api/v1/plugs/redis/versions/8.12.2/source",
    );
  });

  it("refuses a source that does not match its sha256", async () => {
    const fetchImpl = respond(200, {
      sha256: sha(SOURCE),
      source: SOURCE + "# tampered",
    });
    await expect(fetchPlugSource("redis", "8.12.2", fetchImpl)).rejects.toThrow(
      "corrupt",
    );
  });

  it("surfaces the registry's error message", async () => {
    const fetchImpl = respond(404, {
      error: { code: "not_found", message: "Plug 'redis' has no version 9" },
    });
    await expect(fetchPlugSource("redis", "9", fetchImpl)).rejects.toThrow(
      "has no version 9",
    );
  });

  it("encodes path segments", () => {
    expect(sourceApiUrl("a b", "1.0")).toBe(
      "/api/v1/plugs/a%20b/versions/1.0/source",
    );
  });
});
