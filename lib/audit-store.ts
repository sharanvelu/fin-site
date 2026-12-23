/**
 * Audit trail of the plug registry (server-only): every private-API call —
 * including failed authentication — and every registry admin action. The
 * same table drives rate limiting and the per-client usage stats.
 */
import { db } from "./db";

export type ActorType = "client" | "user" | "anonymous";
export type Outcome = "success" | "failure";

export type AuditEntry = {
  actorType: ActorType;
  apiClientId?: number | null;
  userId?: number | null;
  actorLabel?: string | null;
  action: string;
  target?: string | null;
  outcome: Outcome;
  statusCode?: number | null;
  method?: string | null;
  path?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  durationMs?: number | null;
  metadata?: Record<string, unknown> | null;
};

export type AuditRow = {
  id: string;
  created_at: Date;
  actor_type: ActorType;
  api_client_id: number | null;
  user_id: string | null;
  actor_label: string | null;
  action: string;
  target: string | null;
  outcome: Outcome;
  status_code: number | null;
  method: string | null;
  path: string | null;
  ip: string | null;
  user_agent: string | null;
  duration_ms: number | null;
  metadata: Record<string, unknown> | null;
  client_name: string | null;
  user_name: string | null;
};

/** Append an entry. Never throws: auditing must not break the request. */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    await db()`
      INSERT INTO audit_logs (
        actor_type, api_client_id, user_id, actor_label, action, target,
        outcome, status_code, method, path, ip, user_agent, duration_ms, metadata
      ) VALUES (
        ${entry.actorType}, ${entry.apiClientId ?? null}, ${entry.userId ?? null},
        ${entry.actorLabel ?? null}, ${entry.action}, ${entry.target ?? null},
        ${entry.outcome}, ${entry.statusCode ?? null}, ${entry.method ?? null},
        ${entry.path ?? null}, ${entry.ip ?? null}, ${entry.userAgent ?? null},
        ${entry.durationMs ?? null},
        ${entry.metadata ? JSON.stringify(entry.metadata) : null}::jsonb
      )
    `;
  } catch (error) {
    console.error("audit log write failed", error);
  }
}

/** Matching entries in the last `windowSeconds`. */
export async function countRecent(
  filter: { apiClientId?: number; ip?: string; action?: string },
  windowSeconds: number,
): Promise<number> {
  const rows = (await db()`
    SELECT count(*)::int AS n FROM audit_logs
    WHERE created_at >= now() - make_interval(secs => ${windowSeconds})
      AND (${filter.apiClientId ?? null}::int IS NULL OR api_client_id = ${filter.apiClientId ?? null})
      AND (${filter.ip ?? null}::text IS NULL OR ip = ${filter.ip ?? null})
      AND (${filter.action ?? null}::text IS NULL OR action = ${filter.action ?? null})
  `) as { n: number }[];
  return rows[0]?.n ?? 0;
}

export type AuditFilter = {
  apiClientId?: number | null;
  actorType?: ActorType | null;
  action?: string | null;
  outcome?: Outcome | null;
  ip?: string | null;
  /** Keyset pagination: entries with id < before. */
  before?: number | null;
};

export async function listAudit(
  filter: AuditFilter,
  limit = 50,
): Promise<{ entries: AuditRow[]; nextBefore: string | null }> {
  const f = {
    client: filter.apiClientId ?? null,
    actor: filter.actorType ?? null,
    action: filter.action ?? null,
    outcome: filter.outcome ?? null,
    ip: filter.ip ?? null,
    before: filter.before ?? null,
  };
  const rows = (await db()`
    SELECT a.*, c.name AS client_name, COALESCE(u.name, u.email) AS user_name
    FROM audit_logs a
    LEFT JOIN api_clients c ON c.id = a.api_client_id
    LEFT JOIN users u ON u.id = a.user_id
    WHERE (${f.client}::int IS NULL OR a.api_client_id = ${f.client})
      AND (${f.actor}::text IS NULL OR a.actor_type = ${f.actor})
      AND (${f.action}::text IS NULL OR a.action = ${f.action})
      AND (${f.outcome}::text IS NULL OR a.outcome = ${f.outcome})
      AND (${f.ip}::text IS NULL OR a.ip = ${f.ip})
      AND (${f.before}::bigint IS NULL OR a.id < ${f.before})
    ORDER BY a.id DESC
    LIMIT ${limit + 1}
  `) as AuditRow[];
  const entries = rows.slice(0, limit);
  return {
    entries,
    nextBefore: rows.length > limit ? String(entries[limit - 1].id) : null,
  };
}

export type ClientStats = {
  totals: {
    last_hour: number;
    last_day: number;
    last_week: number;
    total: number;
    failures: number;
    avg_ms: number | null;
    p95_ms: number | null;
    distinct_ips: number;
    last_seen: Date | null;
  };
  byAction: { action: string; outcome: Outcome; n: number }[];
  ips: { ip: string | null; n: number; last_seen: Date }[];
  daily: { day: string; n: number }[];
};

/** Usage frequency and health of one API client. */
export async function clientStats(apiClientId: number): Promise<ClientStats> {
  const sql = db();
  const [totals, byAction, ips, daily] = (await sql.transaction([
    sql`
      SELECT
        count(*) FILTER (WHERE created_at >= now() - interval '1 hour')::int AS last_hour,
        count(*) FILTER (WHERE created_at >= now() - interval '1 day')::int AS last_day,
        count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS last_week,
        count(*)::int AS total,
        count(*) FILTER (WHERE outcome = 'failure')::int AS failures,
        round(avg(duration_ms))::int AS avg_ms,
        (percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_ms))::int AS p95_ms,
        count(DISTINCT ip)::int AS distinct_ips,
        max(created_at) AS last_seen
      FROM audit_logs WHERE api_client_id = ${apiClientId}
    `,
    sql`
      SELECT action, outcome, count(*)::int AS n
      FROM audit_logs WHERE api_client_id = ${apiClientId}
      GROUP BY action, outcome ORDER BY n DESC
    `,
    sql`
      SELECT ip, count(*)::int AS n, max(created_at) AS last_seen
      FROM audit_logs WHERE api_client_id = ${apiClientId}
      GROUP BY ip ORDER BY max(created_at) DESC LIMIT 20
    `,
    sql`
      SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS n
      FROM audit_logs
      WHERE api_client_id = ${apiClientId} AND created_at >= now() - interval '14 days'
      GROUP BY 1 ORDER BY 1
    `,
  ])) as [
    ClientStats["totals"][],
    ClientStats["byAction"],
    ClientStats["ips"],
    ClientStats["daily"],
  ];
  return { totals: totals[0], byAction, ips, daily };
}
