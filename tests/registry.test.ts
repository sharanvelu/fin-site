// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fields,
  MemoryStore,
  plugDocs,
  plugManifest,
  plugSource,
  testSql,
  type FakeSql,
} from "./registry-helpers";

const state = vi.hoisted(() => ({ sql: null as unknown }));
vi.mock("@/lib/db", () => ({ db: () => state.sql }));

const registry = await import("@/lib/registry");
const store_ = await import("@/lib/registry-store");
const clients = await import("@/lib/api-clients");
const auditStore = await import("@/lib/audit-store");
const { RegistryError } = await import("@/lib/registry-errors");

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RegistryError) return error;
    throw error;
  }
  throw new Error("expected a RegistryError");
}

describe("registry (PGlite)", () => {
  let sql: FakeSql;
  let store: MemoryStore;

  beforeEach(async () => {
    sql = await testSql();
    state.sql = sql;
    store = new MemoryStore();
  });

  const publish = (
    name: string,
    version: string,
    overrides: Parameters<typeof fields>[1] = {},
    file = plugSource(name, version),
  ) =>
    registry.publishVersion(
      store,
      name,
      fields(version, overrides),
      file,
      null,
    );

  describe("publishing", () => {
    it("creates the plug, uploads the file, and publishes", async () => {
      const result = await publish("redis", "8.12.2", { commands: ["cli"] });
      expect(result.status).toBe("created");
      expect(result.version.status).toBe("published");
      expect(result.plug).toMatchObject({
        name: "redis",
        description: "test 8.12.2",
        commands: ["cli"],
      });
      expect(store.objects.get("plugs/redis/8.12.2/redis.py")?.sha256).toBe(
        result.version.sha256,
      );
    });

    it("treats identical re-uploads as a no-op", async () => {
      await publish("redis", "8.12.2");
      expect((await publish("redis", "8.12.2")).status).toBe("unchanged");
    });

    it("rejects changed bytes for a published version", async () => {
      await publish("redis", "8.12.2");
      const error = await rejection(
        publish("redis", "8.12.2", {}, plugSource("redis", "8.12.2", " # x")),
      );
      expect(error.status).toBe(409);
    });

    it("rejects a version lower than the newest published one", async () => {
      await publish("redis", "8.12.2-1");
      const error = await rejection(publish("redis", "8.12.2"));
      expect(error.status).toBe(409);
      expect(error.message).toContain("lower than the released 8.12.2-1");
    });

    it("backfills an older version without moving latest or metadata", async () => {
      await publish("redis", "8.12.2", { description: "newest" });
      const result = await publish("redis", "7.4.12", {
        description: "older",
        backfill: true,
      });
      expect(result.status).toBe("created");
      expect((await store_.findPlug("redis"))?.description).toBe("newest");
      const detail = await registry.getPlugDetail("redis", false);
      expect(detail.latestVersion).toBe("8.12.2");
      expect(detail.versions.map((v) => v.version)).toEqual([
        "8.12.2",
        "7.4.12",
      ]);
      expect(
        (await publish("redis", "7.4.12", { backfill: true })).status,
      ).toBe("unchanged");
      const changed = await rejection(
        publish(
          "redis",
          "7.4.12",
          { backfill: true },
          plugSource("redis", "7.4.12", " # x"),
        ),
      );
      expect(changed.status).toBe(409);
    });

    it("rejects files that declare another name or version, or a wrong sha256", async () => {
      expect(
        (
          await rejection(
            publish("redis", "1.1", {}, plugSource("redis", "1.0")),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await rejection(
            publish("redis", "1.0", {}, plugSource("mysql", "1.0")),
          )
        ).status,
      ).toBe(400);
      expect(
        (await rejection(publish("redis", "1.0", { sha256: "0".repeat(64) })))
          .status,
      ).toBe(400);
    });

    it("keeps a version pending when the upload fails; a retry publishes it", async () => {
      store.failNextPut = true;
      await expect(publish("redis", "8.12.2")).rejects.toThrow("unavailable");
      await expect(
        registry.getVersionDetail("redis", "8.12.2"),
      ).rejects.toMatchObject({ status: 404 });
      expect(await store_.listInstallablePlugs({})).toEqual([]);

      expect((await publish("redis", "8.12.2")).status).toBe("created");
      expect(
        (await registry.getVersionDetail("redis", "8.12.2")).version.status,
      ).toBe("published");
    });

    it("refreshes plug metadata only from the newest version", async () => {
      await publish("redis", "8.12.3", { description: "newest" });
      await publish("redis", "8.12.3-1", { description: "newer" });
      expect((await store_.findPlug("redis"))?.description).toBe("newer");
      await registry.editPlugMetadata("redis", {
        type: "ASSET",
        description: "Edited by an admin",
      });
      expect((await store_.findPlug("redis"))?.description).toBe(
        "Edited by an admin",
      );
    });
  });

  describe("docs", () => {
    const withDocs = (
      name: string,
      version: string,
      readme = plugDocs(),
      manifest = plugManifest(name, version),
    ) =>
      registry.publishVersion(
        store,
        name,
        fields(version),
        plugSource(name, version),
        null,
        { readme, manifest },
      );

    it("stores README and manifest next to the file, with their sha256s", async () => {
      const result = await withDocs("redis", "8.12.2");
      expect(result.status).toBe("created");
      expect(result.version).toMatchObject({
        docs_key: "plugs/redis/8.12.2/README.md",
        manifest_key: "plugs/redis/8.12.2/manifest.json",
        docs_size: plugDocs().byteLength,
      });
      expect(store.objects.get("plugs/redis/8.12.2/README.md")?.sha256).toBe(
        result.version.docs_sha256,
      );
      expect(
        store.objects.get("plugs/redis/8.12.2/manifest.json")?.sha256,
      ).toBe(result.version.manifest_sha256);

      const docs = await registry.readVersionDocs(
        store,
        result.plug,
        result.version,
      );
      expect(docs).toMatchObject({
        title: "Redis",
        summary: "Redis for local development.",
        markdown: "## Overview\n\nA cache.\n",
        manifest: { name: "redis", version: "8.12.2" },
      });
    });

    it("is immutable with the version", async () => {
      await withDocs("redis", "8.12.2");
      // Identical README: unchanged, even when the manifest was regenerated.
      const again = await withDocs(
        "redis",
        "8.12.2",
        plugDocs(),
        plugManifest("redis", "8.12.2", { description: "regenerated" }),
      );
      expect(again.status).toBe("unchanged");
      const stored = await registry.readVersionDocs(
        store,
        again.plug,
        again.version,
      );
      expect(stored?.manifest.description).toBe("test plug");

      const changed = await rejection(
        withDocs("redis", "8.12.2", plugDocs("Redis", "## Changed\n")),
      );
      expect(changed.status).toBe(409);
      expect(changed.message).toMatch(/different docs/);

      const dropped = await rejection(publish("redis", "8.12.2"));
      expect(dropped.status).toBe(409);
    });

    it("never adds docs to a version published without them", async () => {
      await publish("redis", "8.12.2");
      const error = await rejection(withDocs("redis", "8.12.2"));
      expect(error.status).toBe(409);
      expect(error.message).toMatch(/published without docs/);
      const { plug, version } = await registry.getVersionDetail(
        "redis",
        "8.12.2",
      );
      expect(await registry.readVersionDocs(store, plug, version)).toBeNull();
    });

    it("rejects invalid docs or a mismatched manifest before storing anything", async () => {
      const bad = await rejection(
        withDocs(
          "redis",
          "8.12.2",
          new TextEncoder().encode("no frontmatter"),
          plugManifest("redis", "9.0.0"),
        ),
      );
      expect(bad.status).toBe(400);
      expect(bad.details).toEqual([
        expect.stringMatching(/frontmatter/),
        "manifest version '9.0.0', expected '8.12.2'",
      ]);
      expect(store.objects.size).toBe(0);
    });

    it("refuses to read docs whose stored bytes changed", async () => {
      const result = await withDocs("redis", "8.12.2");
      store.objects.get("plugs/redis/8.12.2/README.md")!.body = plugDocs("X");
      const error = await rejection(
        registry.readVersionDocs(store, result.plug, result.version),
      );
      expect(error.status).toBe(500);
      expect(error.code).toBe("integrity");
    });
  });

  describe("reading", () => {
    it("orders versions newest first and resolves latest", async () => {
      for (const v of ["8.12.2", "8.12.2-1", "8.12.10"]) {
        await publish("redis", v);
      }
      const detail = await registry.getPlugDetail("redis", false);
      expect(detail.versions.map((v) => v.version)).toEqual([
        "8.12.10",
        "8.12.2-1",
        "8.12.2",
      ]);
      expect(detail.latestVersion).toBe("8.12.10");
      expect(
        (await registry.getVersionDetail("redis", "latest")).version.version,
      ).toBe("8.12.10");
    });

    it("hides yanked versions from lists and latest, keeps exact lookups", async () => {
      await publish("redis", "8.12.2");
      await publish("redis", "8.12.3");
      await registry.yankVersion("redis", "8.12.3", true, "broken");

      expect(
        (await registry.getVersionDetail("redis", "latest")).version.version,
      ).toBe("8.12.2");
      expect(
        (await registry.getPlugDetail("redis", false)).versions.map(
          (v) => v.version,
        ),
      ).toEqual(["8.12.2"]);
      expect(
        (await registry.getPlugDetail("redis", true)).versions,
      ).toHaveLength(2);
      expect(
        (await registry.getVersionDetail("redis", "8.12.3")).version
          .yank_reason,
      ).toBe("broken");
      expect((await store_.listInstallablePlugs({}))[0].latest_version).toBe(
        "8.12.2",
      );
      // A yanked version still counts: versions only go up.
      expect((await rejection(publish("redis", "8.12.2-1"))).status).toBe(409);

      await registry.yankVersion("redis", "8.12.3", false, null);
      expect(
        (await registry.getVersionDetail("redis", "latest")).version.version,
      ).toBe("8.12.3");
    });

    it("searches by name/description and filters by type", async () => {
      await publish("redis", "8.12.2", { description: "Shared Redis cache" });
      await publish("laravel", "1.0.0", {
        type: "APP",
        description: "PHP runtime",
      });
      const names = async (
        opts: Parameters<typeof store_.listInstallablePlugs>[0],
      ) => (await store_.listInstallablePlugs(opts)).map((p) => p.name);
      expect(await names({})).toEqual(["laravel", "redis"]);
      expect(await names({ q: "cache" })).toEqual(["redis"]);
      expect(await names({ q: "LARA" })).toEqual(["laravel"]);
      expect(await names({ type: "APP" })).toEqual(["laravel"]);
      expect(await names({ q: "%" })).toEqual([]);
    });

    it("404s unknown plugs and versions", async () => {
      await expect(registry.getPlugDetail("nope", false)).rejects.toMatchObject(
        { status: 404 },
      );
      await expect(registry.getPlugDetail("../x", false)).rejects.toMatchObject(
        { status: 404 },
      );
      await publish("redis", "1.0");
      await expect(
        registry.getVersionDetail("redis", "2.0"),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        registry.getVersionDetail("redis", "bogus"),
      ).rejects.toMatchObject({ status: 404 });
    });

    it("counts versions for the admin list", async () => {
      await publish("redis", "1.0");
      await publish("redis", "1.1");
      await registry.yankVersion("redis", "1.0", true, null);
      store.failNextPut = true;
      await publish("redis", "1.2").catch(() => {});
      const [row] = await store_.listPlugsForAdmin();
      expect(row).toMatchObject({ published: 2, yanked: 1, pending: 1 });
    });
  });

  describe("API clients", () => {
    const basic = (id: string, secret: string) =>
      `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;

    it("stores only a hash and authenticates the secret", async () => {
      const { client, clientSecret } = await clients.createApiClient({
        name: "ci",
        description: null,
        createdBy: null,
      });
      expect(client.client_id).toMatch(/^fpc_[0-9a-f]{24}$/);
      expect(client.secret_hash).not.toContain(clientSecret);
      const ok = await clients.authenticateClient(
        basic(client.client_id, clientSecret),
      );
      expect(ok.ok && ok.client.id).toBe(client.id);
    });

    it("rejects wrong, unknown, malformed, missing and revoked credentials", async () => {
      const { client, clientSecret } = await clients.createApiClient({
        name: "ci",
        description: null,
        createdBy: null,
      });
      const auth = clients.authenticateClient;
      expect(await auth(basic(client.client_id, "nope"))).toMatchObject({
        ok: false,
        reason: "invalid",
      });
      expect(
        await auth(basic("fpc_000000000000000000000000", clientSecret)),
      ).toMatchObject({ ok: false, reason: "invalid" });
      expect(await auth("Bearer x")).toMatchObject({ reason: "malformed" });
      expect(await auth(null)).toMatchObject({ reason: "missing" });
      await clients.setApiClientRevoked(client.id, true);
      expect(await auth(basic(client.client_id, clientSecret))).toMatchObject({
        reason: "revoked",
      });
    });

    it("parses basic auth with colons in the secret", () => {
      expect(clients.parseBasicAuth(basic("fpc_x", "a:b"))).toEqual({
        clientId: "fpc_x",
        secret: "a:b",
      });
      expect(clients.parseBasicAuth("Basic !!!")).toBeNull();
    });
  });

  describe("audit", () => {
    it("records, filters, paginates and aggregates per client", async () => {
      const { client } = await clients.createApiClient({
        name: "ci",
        description: null,
        createdBy: null,
      });
      for (let i = 0; i < 3; i++) {
        await auditStore.recordAudit({
          actorType: "client",
          apiClientId: client.id,
          action: "version.publish",
          outcome: i === 0 ? "failure" : "success",
          statusCode: i === 0 ? 409 : 201,
          ip: `203.0.113.${i % 2}`,
          durationMs: 10 * (i + 1),
          metadata: { i },
        });
      }
      await auditStore.recordAudit({
        actorType: "anonymous",
        action: "auth.failed",
        outcome: "failure",
        ip: "198.51.100.1",
      });

      expect(await auditStore.countRecent({ apiClientId: client.id }, 60)).toBe(
        3,
      );
      expect(
        await auditStore.countRecent(
          { ip: "198.51.100.1", action: "auth.failed" },
          600,
        ),
      ).toBe(1);

      const page = await auditStore.listAudit({}, 2);
      expect(page.entries).toHaveLength(2);
      expect(page.entries[0].action).toBe("auth.failed");
      const rest = await auditStore.listAudit(
        { before: Number(page.nextBefore) },
        10,
      );
      expect(rest.entries).toHaveLength(2);
      expect(rest.nextBefore).toBeNull();
      expect(
        (
          await auditStore.listAudit({
            outcome: "failure",
            actorType: "client",
          })
        ).entries,
      ).toHaveLength(1);
      expect(
        (await auditStore.listAudit({ apiClientId: client.id })).entries[0]
          .client_name,
      ).toBe("ci");

      const stats = await auditStore.clientStats(client.id);
      expect(stats.totals).toMatchObject({
        last_hour: 3,
        total: 3,
        failures: 1,
        avg_ms: 20,
        distinct_ips: 2,
      });
      expect(stats.byAction).toEqual(
        expect.arrayContaining([
          { action: "version.publish", outcome: "success", n: 2 },
          { action: "version.publish", outcome: "failure", n: 1 },
        ]),
      );
      expect(stats.ips).toHaveLength(2);
      expect(stats.daily).toHaveLength(1);
    });
  });
});
