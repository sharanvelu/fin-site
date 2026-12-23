// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MemoryStore,
  plugDocs,
  plugManifest,
  plugSource,
  testSql,
  type FakeSql,
} from "./registry-helpers";

const state = vi.hoisted(() => ({
  sql: null as unknown,
  store: null as unknown,
}));
vi.mock("@/lib/db", () => ({ db: () => state.sql }));
vi.mock("@/lib/object-store", () => ({ objectStore: () => state.store }));

const { createApiClient } = await import("@/lib/api-clients");
const listRoute = await import("@/app/api/v1/plugs/route");
const plugRoute = await import("@/app/api/v1/plugs/[name]/route");
const versionsRoute = await import("@/app/api/v1/plugs/[name]/versions/route");
const versionRoute =
  await import("@/app/api/v1/plugs/[name]/versions/[version]/route");
const downloadRoute =
  await import("@/app/api/v1/plugs/[name]/versions/[version]/download/route");
const fileRoute =
  await import("@/app/api/v1/plugs/[name]/versions/[version]/file/route");
const sourceRoute =
  await import("@/app/api/v1/plugs/[name]/versions/[version]/source/route");
const docsRoute =
  await import("@/app/api/v1/plugs/[name]/versions/[version]/docs/route");

const BASE = "https://fin.test";
const ctx = <T>(params: T) => ({ params: Promise.resolve(params) });

function upload(
  name: string,
  version: string,
  auth: string | null,
  overrides: Record<string, string> = {},
  ip = "203.0.113.7",
  parts: Partial<Record<"docs" | "manifest", File>> = {},
) {
  const form = new FormData();
  form.set("version", version);
  form.set("type", "ASSET");
  form.set("description", `Shared ${name}`);
  form.set("commands", JSON.stringify(["shell", "cli"]));
  form.set("file", new File([plugSource(name, version)], `${name}.py`));
  for (const [k, v] of Object.entries(overrides)) form.set(k, v);
  for (const [k, v] of Object.entries(parts)) if (v) form.set(k, v);
  const headers = new Headers({
    "x-forwarded-for": ip,
    "user-agent": "vitest",
  });
  if (auth) headers.set("authorization", auth);
  return new Request(`${BASE}/api/v1/plugs/${name}/versions`, {
    method: "POST",
    body: form,
    headers,
  });
}

describe("registry API routes", () => {
  let sql: FakeSql;
  let store: MemoryStore;
  let auth: string;
  let clientRowId: number;

  beforeEach(async () => {
    sql = await testSql();
    store = new MemoryStore();
    state.sql = sql;
    state.store = store;
    const { client, clientSecret } = await createApiClient({
      name: "github",
      description: null,
      createdBy: null,
    });
    clientRowId = client.id;
    auth = `Basic ${Buffer.from(`${client.client_id}:${clientSecret}`).toString("base64")}`;
  });

  const audits = (action: string) =>
    sql.query("SELECT * FROM audit_logs WHERE action = $1 ORDER BY id", [
      action,
    ]) as Promise<Record<string, unknown>[]>;

  async function publish(name: string, version: string) {
    const res = await versionsRoute.POST(
      upload(name, version, auth),
      ctx({ name }),
    );
    expect(res.status).toBe(201);
    return res;
  }

  it("publishes with valid credentials and audits the call", async () => {
    const body = await (await publish("redis", "8.12.2")).json();
    expect(body).toMatchObject({
      status: "created",
      name: "redis",
      version: "8.12.2",
      commands: ["cli", "shell"],
      file: "redis.py",
      source_url: `${BASE}/api/v1/plugs/redis/versions/8.12.2/source`,
      file_url: `${BASE}/api/v1/plugs/redis/versions/8.12.2/file`,
      download_url: `${BASE}/api/v1/plugs/redis/versions/8.12.2/download`,
    });

    const [log] = await audits("version.publish");
    expect(log).toMatchObject({
      actor_type: "client",
      api_client_id: clientRowId,
      target: "redis@8.12.2",
      outcome: "success",
      status_code: 201,
      ip: "203.0.113.7",
      user_agent: "vitest",
    });

    const again = await versionsRoute.POST(
      upload("redis", "8.12.2", auth),
      ctx({ name: "redis" }),
    );
    expect(again.status).toBe(200);
    expect((await again.json()).status).toBe("unchanged");
  });

  it("answers 401 to missing or bad credentials, audits them, uploads nothing", async () => {
    const none = await versionsRoute.POST(
      upload("redis", "1.0", null),
      ctx({ name: "redis" }),
    );
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toContain("Basic");
    const bad = await versionsRoute.POST(
      upload(
        "redis",
        "1.0",
        `Basic ${Buffer.from("fpc_000000000000000000000000:x").toString("base64")}`,
      ),
      ctx({ name: "redis" }),
    );
    expect(bad.status).toBe(401);
    const failures = await audits("auth.failed");
    expect(failures).toHaveLength(2);
    expect(failures[1].actor_label).toBe("fpc_000000000000000000000000");
    expect(store.objects.size).toBe(0);
  });

  it("blocks an IP after repeated failed authentication", async () => {
    process.env.REGISTRY_AUTH_FAILURES_PER_IP = "3";
    try {
      for (let i = 0; i < 3; i++) {
        await versionsRoute.POST(
          upload("redis", "1.0", null, {}, "198.51.100.1"),
          ctx({ name: "redis" }),
        );
      }
      const blocked = await versionsRoute.POST(
        upload("redis", "1.0", auth, {}, "198.51.100.1"),
        ctx({ name: "redis" }),
      );
      expect(blocked.status).toBe(429);
      const other = await versionsRoute.POST(
        upload("redis", "1.0", auth, {}, "198.51.100.2"),
        ctx({ name: "redis" }),
      );
      expect(other.status).toBe(201);
    } finally {
      delete process.env.REGISTRY_AUTH_FAILURES_PER_IP;
    }
  });

  it("rate-limits a client", async () => {
    process.env.REGISTRY_CLIENT_REQUESTS_PER_MINUTE = "1";
    try {
      await publish("redis", "1.0");
      const limited = await versionsRoute.POST(
        upload("redis", "1.0", auth),
        ctx({ name: "redis" }),
      );
      expect(limited.status).toBe(429);
    } finally {
      delete process.env.REGISTRY_CLIENT_REQUESTS_PER_MINUTE;
    }
  });

  it("validates the upload and audits the failure", async () => {
    const res = await versionsRoute.POST(
      upload("redis", "8.12.2", auth, { version: "v8", type: "NOPE" }),
      ctx({ name: "redis" }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Object.keys(body.error.details)).toEqual(
      expect.arrayContaining(["version", "type"]),
    );
    const badName = await versionsRoute.POST(
      upload("Redis", "1.0", auth),
      ctx({ name: "Redis" }),
    );
    expect(badName.status).toBe(400);
    const [failure] = await audits("version.publish");
    expect(failure).toMatchObject({ outcome: "failure", status_code: 400 });
    expect(failure.metadata).toMatchObject({ error: "bad_request" });
  });

  it("serves list, plug, versions, one version and the download", async () => {
    await publish("redis", "8.12.2");
    await publish("redis", "8.12.3");

    const list = await (
      await listRoute.GET(new Request(`${BASE}/api/v1/plugs?q=red&type=asset`))
    ).json();
    expect(list.plugs).toEqual([
      expect.objectContaining({
        name: "redis",
        type: "ASSET",
        latest_version: "8.12.3",
      }),
    ]);

    const plugRes = await plugRoute.GET(
      new Request(`${BASE}/api/v1/plugs/redis`),
      ctx({ name: "redis" }),
    );
    expect(plugRes.headers.get("cache-control")).toContain("s-maxage");
    const plug = await plugRes.json();
    expect(plug.versions.map((v: { version: string }) => v.version)).toEqual([
      "8.12.3",
      "8.12.2",
    ]);

    const versions = await (
      await versionsRoute.GET(
        new Request(`${BASE}/api/v1/plugs/redis/versions`),
        ctx({ name: "redis" }),
      )
    ).json();
    expect(versions.latest_version).toBe("8.12.3");

    const latest = await (
      await versionRoute.GET(
        new Request(`${BASE}/x`),
        ctx({ name: "redis", version: "latest" }),
      )
    ).json();
    expect(latest).toMatchObject({ version: "8.12.3", yanked: false });
    expect(latest.sha256).toMatch(/^[0-9a-f]{64}$/);

    const download = await downloadRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "8.12.2" }),
    );
    expect(download.status).toBe(302);
    expect(download.headers.get("location")).toContain(
      "plugs/redis/8.12.2/redis.py",
    );
    expect(download.headers.get("x-plug-version")).toBe("8.12.2");

    expect(plug.versions[0].file_url).toBe(
      `${BASE}/api/v1/plugs/redis/versions/8.12.3/file`,
    );

    const missing = await plugRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "nope" }),
    );
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe("not_found");
  });

  it("serves the plug file from this origin, verified and immutable", async () => {
    await publish("redis", "8.12.2");
    await publish("redis", "8.12.3");

    const file = await fileRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "8.12.2" }),
    );
    expect(file.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(
      plugSource("redis", "8.12.2"),
    );
    expect(file.headers.get("content-type")).toContain("text/plain");
    expect(file.headers.get("content-disposition")).toContain("inline");
    expect(file.headers.get("cache-control")).toContain("immutable");
    expect(file.headers.get("x-plug-version")).toBe("8.12.2");
    const sha = file.headers.get("x-plug-sha256");
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    expect(file.headers.get("etag")).toBe(`"${sha}"`);

    const latest = await fileRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "latest" }),
    );
    expect(latest.status).toBe(302);
    expect(latest.headers.get("location")).toBe(
      `${BASE}/api/v1/plugs/redis/versions/8.12.3/file`,
    );
    expect(latest.headers.get("cache-control")).not.toContain("immutable");

    const missing = await fileRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "9.9.9" }),
    );
    expect(missing.status).toBe(404);
  });

  it("refuses to serve a stored file that no longer matches its sha256", async () => {
    await publish("redis", "8.12.2");
    const [key] = store.objects.keys();
    store.objects.get(key)!.body = plugSource("redis", "8.12.2", " # changed");

    const res = await fileRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "8.12.2" }),
    );
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("integrity");
  });

  it("serves the plug source inside JSON, verified and immutable", async () => {
    await publish("redis", "8.12.2");
    await publish("redis", "8.12.3");

    const res = await sourceRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "8.12.2" }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toContain("immutable");
    const body = await res.json();
    expect(body).toMatchObject({ name: "redis", version: "8.12.2" });
    expect(body.source).toBe(
      new TextDecoder().decode(plugSource("redis", "8.12.2")),
    );
    expect(body.sha256).toBe(res.headers.get("x-plug-sha256"));

    const latest = await sourceRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "latest" }),
    );
    expect(latest.status).toBe(302);
    expect(latest.headers.get("location")).toBe(
      `${BASE}/api/v1/plugs/redis/versions/8.12.3/source`,
    );

    const [key] = [...store.objects.keys()].filter((k) => k.includes("8.12.2"));
    store.objects.get(key)!.body = plugSource("redis", "8.12.2", " # changed");
    const corrupt = await sourceRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "8.12.2" }),
    );
    expect(corrupt.status).toBe(500);
  });

  const docsParts = (name: string, version: string) => ({
    docs: new File([plugDocs()], "README.md"),
    manifest: new File([plugManifest(name, version)], "manifest.json"),
  });

  it("publishes docs with a version and serves them as immutable JSON", async () => {
    const res = await versionsRoute.POST(
      upload(
        "redis",
        "8.12.2",
        auth,
        {},
        undefined,
        docsParts("redis", "8.12.2"),
      ),
      ctx({ name: "redis" }),
    );
    expect(res.status).toBe(201);
    const published = await res.json();
    expect(published.docs_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(published.docs_url).toBe(
      `${BASE}/api/v1/plugs/redis/versions/8.12.2/docs`,
    );
    const [log] = await audits("version.publish");
    expect(log.metadata).toMatchObject({ docs_sha256: published.docs_sha256 });

    const docs = await docsRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "8.12.2" }),
    );
    expect(docs.status).toBe(200);
    expect(docs.headers.get("cache-control")).toContain("immutable");
    expect(await docs.json()).toMatchObject({
      name: "redis",
      version: "8.12.2",
      title: "Redis",
      summary: "Redis for local development.",
      markdown: "## Overview\n\nA cache.\n",
      manifest: { schema: 1, name: "redis" },
      docs_sha256: published.docs_sha256,
    });

    const latest = await docsRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "latest" }),
    );
    expect(latest.status).toBe(302);
    expect(latest.headers.get("location")).toBe(
      `${BASE}/api/v1/plugs/redis/versions/8.12.2/docs`,
    );
  });

  it("answers no_docs for a version published without docs", async () => {
    const body = await (await publish("redis", "8.12.2")).json();
    expect(body).toMatchObject({ docs_sha256: null, docs_url: null });
    const res = await docsRoute.GET(
      new Request(`${BASE}/x`),
      ctx({ name: "redis", version: "8.12.2" }),
    );
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("no_docs");
  });

  it("requires docs and manifest together, correctly named", async () => {
    const { docs, manifest } = docsParts("redis", "8.12.2");
    for (const parts of [
      { docs },
      { manifest },
      { docs: new File([plugDocs()], "docs.md"), manifest },
    ]) {
      const res = await versionsRoute.POST(
        upload("redis", "8.12.2", auth, {}, undefined, parts),
        ctx({ name: "redis" }),
      );
      expect(res.status).toBe(400);
    }
    expect(store.objects.size).toBe(0);
  });
});
