/**
 * Test doubles for the registry: an in-process Postgres (PGlite) behind a
 * stand-in for the Neon tagged-template client (`db()` from lib/db.ts), with
 * the real schema from scripts/schema.mjs applied, and an in-memory object
 * store. Use from test files that set `// @vitest-environment node`.
 */
import { PGlite } from "@electric-sql/pglite";
import type { ObjectStore } from "@/lib/object-store";
import { STATEMENTS } from "@/scripts/schema.mjs";

/** Neon sends JS arrays as Postgres array literals; mirror that. */
function toParam(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) =>
      item === null
        ? "NULL"
        : typeof item === "number"
          ? String(item)
          : `"${String(item).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`,
    );
    return `{${items.join(",")}}`;
  }
  if (value instanceof Date) return value.toISOString();
  return value;
}

type Query = PromiseLike<unknown[]> & { text: string; params: unknown[] };

export type FakeSql = ((
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Query) & {
  transaction: (queries: Query[]) => Promise<unknown[][]>;
  query: (text: string, params?: unknown[]) => Promise<unknown[]>;
  pg: PGlite;
};

export async function testSql(): Promise<FakeSql> {
  const pg = new PGlite();
  for (const statement of STATEMENTS) await pg.exec(statement);

  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.reduce(
      (acc, part, i) => acc + part + (i < values.length ? `$${i + 1}` : ""),
      "",
    );
    const params = values.map(toParam);
    return {
      text,
      params,
      then(onFulfilled, onRejected) {
        return pg
          .query(text, params)
          .then((r) => r.rows)
          .then(onFulfilled, onRejected);
      },
    } as Query;
  }) as FakeSql;
  sql.transaction = (queries) =>
    pg.transaction(async (tx) => {
      const out: unknown[][] = [];
      for (const q of queries)
        out.push((await tx.query(q.text, q.params)).rows);
      return out;
    });
  sql.query = async (text, params = []) =>
    (await pg.query(text, params.map(toParam))).rows;
  sql.pg = pg;
  return sql;
}

export class MemoryStore implements ObjectStore {
  objects = new Map<string, { body: Uint8Array; sha256: string }>();
  failNextPut = false;

  async put(key: string, body: Uint8Array, sha256: string) {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error("object store unavailable");
    }
    this.objects.set(key, { body, sha256 });
  }

  async get(key: string) {
    const object = this.objects.get(key);
    if (!object) throw new Error(`no object ${key}`);
    return object.body;
  }

  async presignGet(key: string, ttl: number, filename: string) {
    return `https://storage.test/${key}?ttl=${ttl}&filename=${filename}`;
  }
}

/** A minimal plug source declaring `name` and `version`. */
export function plugSource(name: string, version: string, extra = "") {
  return new TextEncoder().encode(
    [
      "from fincli.plugs.base import FinPlug, PlugType",
      "",
      "",
      "class Plug(FinPlug):",
      `    name = "${name}"`,
      `    version = "${version}"`,
      "    plug_type = PlugType.ASSET",
      `    description = "test plug"${extra}`,
      "",
    ].join("\n"),
  );
}

export function fields(
  version: string,
  overrides: Partial<{
    type: "APP" | "ASSET" | "GLOBAL";
    description: string;
    commands: string[];
    sha256: string;
    backfill: boolean;
  }> = {},
) {
  return {
    version,
    type: "ASSET" as const,
    description: `test ${version}`,
    commands: [] as string[],
    backfill: false,
    ...overrides,
  };
}

/** A valid plug README (frontmatter + a little Markdown). */
export function plugDocs(title = "Redis", body = "## Overview\n\nA cache.\n") {
  return new TextEncoder().encode(
    `---\ntitle: ${title}\nsummary: ${title} for local development.\n---\n${body}`,
  );
}

/** A valid generated manifest for `name` + `version` (schema 1). */
export function plugManifest(
  name: string,
  version: string,
  overrides: Record<string, unknown> = {},
) {
  return new TextEncoder().encode(
    JSON.stringify({
      schema: 1,
      name,
      version,
      type: "ASSET",
      description: "test plug",
      env: [
        {
          name: "REDIS_PORT",
          required: false,
          default: "6379",
          choices: null,
          type: "int",
          description: "Host port.",
        },
      ],
      commands: [{ name: "redis-cli", help: "Open a shell.", aliases: [] }],
      containers: [
        {
          service: "redis",
          container_name: "fin_redis",
          image: `redis:${version}-alpine`,
          ports: ["6379:6379/tcp"],
          volumes: ["fin_redis_data:/data:rw"],
          web_port: null,
          workdir_mount: null,
        },
      ],
      ...overrides,
    }),
  );
}
