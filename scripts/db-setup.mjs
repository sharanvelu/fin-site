/**
 * One-time NeonDB setup for the feedback system and admin panel.
 *
 * Usage: npm run db:setup   (reads .env via node --env-file)
 *
 * Creates the feedback / users / admin_sessions tables and the plug registry
 * tables (plugs, plug_versions, api_clients, audit_logs) — idempotent; the DDL
 * lives in scripts/schema.mjs. Users
 * are created on first OIDC login; promote the first admin with SQL (printed
 * at the end).
 */
import { neon } from "@neondatabase/serverless";
import { STATEMENTS } from "./schema.mjs";

const { DATABASE_URL } = process.env;

if (!DATABASE_URL) {
  console.error("DATABASE_URL is not set — add it to .env first.");
  process.exit(1);
}

const sql = neon(DATABASE_URL);

for (const statement of STATEMENTS) {
  await sql.query(statement);
}
console.log(
  "Tables ready: feedback, users, admin_sessions, plugs, plug_versions, api_clients, audit_logs.",
);
console.log(
  "Sign in once via OIDC, then promote the first admin:\n" +
    "  UPDATE users SET role = 'admin' WHERE email = 'you@example.com';",
);
